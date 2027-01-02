/**
 * Two minutes between a send and it going (docs/spec/undo.md, migration 158). The engine's emails and WhatsApp messages
 * are queued here by the adapters (adapters.ts) and go when due: the minute cron, or sooner, whoever next looks at the
 * sidebar. A message a person is waiting for this second (a file's password, an answer to a client who is typing) goes
 * at once: `sendNow`. Before migration 158 everything goes at once.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type pg from 'pg';
import { config } from '../config';
import { query, queryOne, runAsSystem, runOutsideAutomation } from '../db';
import { currentAction } from '../engine/person-action';
import type { MailAttachment } from './client-comms';

export type HoldKind = 'mailbox' | 'email' | 'whatsapp' | 'whatsapp_nudge' | 'whatsapp_reply';
export interface Outgoing {
  kind: HoldKind;
  tenantId: string | null;
  matterId?: string | null;
  fromUser: string | null;
  to: string[];
  subject: string | null;
  payload: Record<string, unknown>;
  attachments?: MailAttachment[];
}
export interface HeldRow { id: string; tenant_id: string; matter_id: string | null; kind: HoldKind; from_user: string | null; recipients: string[]; subject: string | null; payload: Record<string, unknown>; attachment_names: Array<{ name: string; contentType: string }>; attachment_bytes: Buffer[] }

const seconds = () => { const n = Number(process.env.OUTBOUND_HOLD_SECONDS ?? 120); return Number.isFinite(n) && n >= 0 ? n : 120; };
const asApp = <T>(fn: () => Promise<T>) => runOutsideAutomation(() => runAsSystem(fn));
const now = new AsyncLocalStorage<true>();
export const sendNow = <T>(fn: () => Promise<T>): Promise<T> => now.run(true, fn);

const PREFIX = 'held:';
export const heldId = (ref: string | null | undefined): string | null => (ref?.startsWith(PREFIX) ? ref.slice(PREFIX.length) : null);
/** How a message just handed over reads on the case's record: HELD until it has gone. */
export const statusOf = (ref: string | null | undefined, status: string): string => (status === 'SENT' && heldId(ref) ? 'HELD' : status);

/** Queue it; the reference it is known by, or null when it must go at once. */
export async function holdOutgoing(m: Outgoing): Promise<string | null> {
  if (now.getStore() || !config.databaseUrl) return null;
  const a = currentAction();
  if (seconds() === 0) {
    if (a) await asApp(() => query(`update person_action set blocked = 'Its message has gone.' where id = $1`, [a.id]));
    return null;
  }
  const files = m.attachments ?? [];
  try {
    const r = await asApp(() => queryOne<{ id: string }>(
      `insert into outbound_hold (tenant_id, matter_id, action_id, kind, from_user, recipients, subject, payload, attachment_names, attachment_bytes, release_at)
       select t.id, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::bytea[], now() + make_interval(secs => $11)
         from tenant t where t.id = coalesce($1::uuid, (select tenant_id from app_user where id = $5::uuid)) returning id`,
      [m.tenantId ?? a?.tenantId ?? null, m.matterId ?? a?.matterId ?? null, a?.id ?? null, m.kind, m.fromUser, m.to, m.subject, JSON.stringify(m.payload), JSON.stringify(files.map((f) => ({ name: f.name, contentType: f.contentType }))), files.map((f) => f.bytes), seconds()]));
    return r ? `${PREFIX}${r.id}` : null;
  } catch (err) {
    if ((err as { code?: string }).code === '42P01') return null;
    throw err;
  }
}

/** The case a queued message is on, known once it is written on the case's record. */
export async function placeHeld(ref: string | null, matterId: string | null): Promise<void> {
  const id = heldId(ref);
  if (id && matterId) await asApp(() => query(`update outbound_hold set matter_id = $2 where id = $1 and matter_id is null`, [id, matterId])).catch(() => {});
}

const COLS = 'id, tenant_id, matter_id, kind, from_user, recipients, subject, payload, attachment_names, attachment_bytes';
/** One that was being sent when its server stopped may or may not have gone: it is never sent twice, a person is told. */
const LOST = 'It may not have gone: check Sent Items before you send it again.';

export interface ReleaseDeps { deliver: (row: HeldRow) => Promise<{ messageId: string | null }>; failed: (row: HeldRow, err: Error) => Promise<void>; /** After it went and its record was updated. */ sent?: (row: HeldRow, messageId: string | null) => Promise<void> }

/** Send what is due, each once: a row is claimed before it is sent, and never goes back to waiting. */
export async function releaseDue(deps: ReleaseDeps, opts: { tenantId?: string | null; limit?: number } = {}): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  const lost = await asApp(() => query<HeldRow>(`update outbound_hold set status = 'failed', finished_at = now(), error = $1 where status = 'sending' and claimed_at < now() - interval '10 minutes' returning ${COLS}`, [LOST]));
  for (const row of lost) { out.failed += 1; await fail(row, new Error(LOST), deps); }
  for (let i = 0; i < (opts.limit ?? 25); i++) {
    const row = await asApp(() => queryOne<HeldRow>(
      `update outbound_hold set status = 'sending', claimed_at = now()
        where id = (select id from outbound_hold where status = 'held' and release_at <= now() and ($1::uuid is null or tenant_id = $1::uuid) order by release_at, created_at limit 1 for update skip locked)
        returning ${COLS}`, [opts.tenantId ?? null]));
    if (!row) break;
    let sent: { messageId: string | null };
    try { sent = await deps.deliver(row); }
    catch (err) { out.failed += 1; await fail(row, err as Error, deps); continue; }
    out.sent += 1;
    await asApp(async () => {
      await query(`update outbound_hold set status = 'sent', finished_at = now(), provider_ref = $2, payload = '{}', attachment_bytes = '{}' where id = $1`, [row.id, sent.messageId]);
      await query(`update client_message set status = 'SENT', provider_ref = $2 where provider_ref = $1`, [PREFIX + row.id, sent.messageId]);
    }).catch((err) => console.warn('[held send] sent, but its record was not updated', (err as Error).message));
    await deps.sent?.(row, sent.messageId).catch((err) => console.warn('[held send] sent, but not filed on the case system', (err as Error).message));
  }
  return out;
}

async function fail(row: HeldRow, err: Error, deps: ReleaseDeps): Promise<void> {
  await asApp(async () => {
    await query(`update outbound_hold set status = 'failed', finished_at = now(), error = $2 where id = $1`, [row.id, err.message.slice(0, 1000)]);
    await query(`update client_message set status = $2 where provider_ref = $1`, [PREFIX + row.id, `FAILED: ${err.message}`.slice(0, 500)]);
  }).catch(() => {});
  await deps.failed(row, err).catch((e) => console.warn('[held send] the failure could not be put on the case', (e as Error).message));
}

/** A failed one put back to go now (Try Again on its task). Never one that may have gone. */
export async function retryHeld(id: string): Promise<boolean> {
  const r = await asApp(() => query(`update outbound_hold set status = 'held', release_at = now(), error = null, finished_at = null, claimed_at = null where id = $1 and status = 'failed' returning id`, [id]));
  if (r.length) await asApp(() => query(`update client_message set status = 'HELD' where provider_ref = $1`, [PREFIX + id]));
  return r.length > 0;
}
export const heldOutcome = (id: string) => asApp(() => queryOne<{ status: string; error: string | null }>(`select status, error from outbound_hold where id = $1`, [id]));

/** Take back every message of an action, inside the caller's transaction. False when any has gone or is going. */
export async function cancelHeld(client: pg.PoolClient, actionId: string): Promise<boolean> {
  const rows = (await client.query<{ id: string; status: string }>(`select id, status from outbound_hold where action_id = $1 for update`, [actionId])).rows;
  if (rows.some((r) => r.status !== 'held' && r.status !== 'cancelled')) return false;
  if (!rows.length) return true;
  const ids = rows.map((r) => r.id);
  await client.query(`update outbound_hold set status = 'cancelled', finished_at = now(), payload = '{}', attachment_bytes = '{}' where id = any($1::uuid[])`, [ids]);
  await client.query(`update client_message set status = 'UNDONE' where provider_ref = any($1::text[])`, [ids.map((i) => PREFIX + i)]);
  return true;
}

let last = 0;
/** Send what is due for whoever is looking (the sidebar, the activity list): at most every few seconds, never in their way. */
export async function releaseSoon(tenantId: string): Promise<void> {
  if (Date.now() - last < 5000) return;
  last = Date.now();
  await releaseNow({ tenantId, limit: 10 }).catch((err) => { if ((err as { code?: string }).code !== '42P01') console.warn('[held send] release failed', (err as Error).message); });
}
export async function releaseNow(opts: { tenantId?: string | null; limit?: number } = {}): Promise<{ sent: number; failed: number }> {
  const { deliverHeld } = await import('./adapters');
  return releaseDue({
    deliver: deliverHeld,
    sent: async (row, messageId) => {
      if (!row.matter_id || !messageId || (row.kind !== 'mailbox' && row.kind !== 'email')) return;
      const { leapFileSent } = await import('../integrations/leap/adapters');
      await leapFileSent(row.tenant_id, row.matter_id, PREFIX + row.id, messageId);
    },
    failed: async (row, err) => {
      if (!row.matter_id) return;
      const { engine } = await import('../engine/adapters');
      await engine().recordHeldSendFailure(row.tenant_id, row.matter_id, { id: row.id, to: row.recipients.join(', '), subject: row.subject }, err);
    },
  }, opts);
}
