/**
 * What a person just did, as one thing that can be undone (docs/spec/undo.md, migration 158). A route wraps its engine
 * call in `personAction`: every event appended and every message held while it runs, and in the follow-on work it
 * defers, belongs to it. Before migration 158 there is nothing to keep it in, and the work runs as it always did.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type pg from 'pg';
import { query, queryOne, runAsSystem, runOutsideAutomation } from '../db';
import { withDeferredEffects } from './defer';

export interface ActionScope { id: string; tenantId: string; matterId: string }
const scope = new AsyncLocalStorage<ActionScope>();
export const currentAction = (): ActionScope | null => scope.getStore() ?? null;

/** Run as the app itself, whatever role the engine's effects are under. */
const asApp = <T>(fn: () => Promise<T>) => runOutsideAutomation(() => runAsSystem(fn));
type Schedule = (work: () => Promise<void>) => void;

export async function personAction<T>(a: { tenantId: string; matterId: string; userId: string; title: string }, schedule: Schedule, fn: () => Promise<T>): Promise<T> {
  const made = await asApp(() => queryOne<{ id: string }>(`insert into person_action (tenant_id, matter_id, user_id, title) values ($1,$2,$3,$4) returning id`, [a.tenantId, a.matterId, a.userId, a.title.slice(0, 200)])).catch(() => null);
  if (!made) return withDeferredEffects(schedule, fn);
  const mine: ActionScope = { id: made.id, tenantId: a.tenantId, matterId: a.matterId };
  let open = 1;
  // Settled once the click and everything it set off have finished; one that recorded and queued nothing is not kept.
  const settle = async () => {
    if ((open -= 1) > 0) return;
    await asApp(async () => {
      const gone = await query(`delete from person_action p where id = $1 and event_ids = '{}' and not exists (select 1 from outbound_hold h where h.action_id = p.id) returning id`, [mine.id]);
      if (!gone.length) await query(`update person_action set done_at = now() where id = $1`, [mine.id]);
    }).catch((err) => console.warn('[undo] could not settle the action', (err as Error).message));
  };
  const later: Schedule = (work) => {
    open += 1;
    schedule(() => scope.run(mine, async () => { try { await work(); } finally { await settle(); } }));
  };
  try {
    return await scope.run(mine, () => withDeferredEffects(later, fn));
  } finally {
    await settle();
  }
}

/** The events just appended belong to the action running (same transaction, so a rollback takes both). */
export async function claimEvents(client: pg.PoolClient, matterId: string, ids: string[]): Promise<void> {
  const a = currentAction();
  if (!a || !ids.length) return;
  if (a.matterId === matterId) await client.query(`update person_action set event_ids = event_ids || $2::uuid[] where id = $1`, [a.id, ids]);
  else await client.query(`update person_action set blocked = 'It changed a linked case too.' where id = $1`, [a.id]);
}
