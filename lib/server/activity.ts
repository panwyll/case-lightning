/** The Activity list and its Undo (docs/spec/undo.md, migration 158). */
import { query, runAsSystem, transaction } from './db';
import { onlyVisible } from './access';
import { engine } from './engine/adapters';
import { actionRefusal, type ActionRow } from './engine/undo';
import { cancelHeld } from './comms/outbound-hold';
import type { SessionUser } from './types';

export interface Activity { id: string; matterId: string; matterRef: string | null; address: string | null; title: string; who: string; at: string; sendsAt: string | null; messages: number; state: 'waiting' | 'sent' | 'failed' | 'done' | 'undone'; canUndo: boolean; why: string | null }
type Row = { id: string; matter_id: string; matter_ref: string | null; property_address: string | null; title: string; who: string | null; created_at: Date; done_at: Date | null; undone_at: Date | null; blocked: string | null; event_ids: string[]; latest: boolean; holds: string[] | null; release_at: Date | null; types: string[] | null };

const SELECT = `select p.id, p.matter_id, m.matter_ref, m.property_address, p.title, coalesce(u.display_name, u.email) as who, p.created_at, p.done_at, p.undone_at, p.blocked, p.event_ids,
       not exists (select 1 from person_action q where q.matter_id = p.matter_id and q.undone_at is null and q.created_at > p.created_at and (q.event_ids <> '{}' or exists (select 1 from outbound_hold h2 where h2.action_id = q.id))) as latest,
       (select array_agg(h.status) from outbound_hold h where h.action_id = p.id) as holds,
       (select max(h.release_at) from outbound_hold h where h.action_id = p.id and h.status = 'held') as release_at,
       (select array_agg(distinct concat_ws('|', e.type::text, e.payload->>'provider')) from matter_event e where e.id = any(p.event_ids)) as types
  from person_action p join matter m on m.id = p.matter_id left join app_user u on u.id = p.user_id`;

const facts = (r: Row): ActionRow => ({ createdAt: r.created_at, doneAt: r.done_at, undoneAt: r.undone_at, blocked: r.blocked, latest: r.latest, holds: r.holds ?? [], types: r.types ?? [] });

export async function listActivity(user: SessionUser, matterId: string | null): Promise<Activity[]> {
  const rows = await query<Row>(`${SELECT} where p.tenant_id = $1 and ($2::uuid is null or p.matter_id = $2::uuid) and p.created_at > now() - interval '14 days'
      and (p.event_ids <> '{}' or exists (select 1 from outbound_hold h where h.action_id = p.id)) order by p.created_at desc limit 80`, [user.tenantId, matterId])
    .catch((err) => { if ((err as { code?: string }).code === '42P01') return [] as Row[]; throw err; });
  const now = new Date();
  const seen = await onlyVisible(user, rows.map((r) => ({ matterId: r.matter_id, r })));
  return seen.map(({ r }) => {
    const why = actionRefusal(facts(r), now), h = r.holds ?? [];
    return { id: r.id, matterId: r.matter_id, matterRef: r.matter_ref, address: r.property_address, title: r.title, who: r.who ?? 'A colleague', at: r.created_at.toISOString(), sendsAt: r.release_at?.toISOString() ?? null, messages: h.length,
      state: r.undone_at ? 'undone' : h.includes('failed') ? 'failed' : h.includes('held') || h.includes('sending') ? 'waiting' : h.length ? 'sent' : 'done', canUndo: !why, why };
  });
}

export async function actionMatter(tenantId: string, id: string): Promise<string | null> {
  return (await query<{ matter_id: string }>(`select matter_id from person_action where id = $1 and tenant_id = $2`, [id, tenantId]))[0]?.matter_id ?? null;
}

const refuse = (why: string): never => { throw Object.assign(new Error(why), { status: 409 }); };

/** Take it back: its messages first (none has gone, or nothing is undone), then its events. */
export async function undoAction(user: SessionUser, id: string): Promise<void> {
  const a = await runAsSystem(() => transaction(async (client) => {
    const locked = (await client.query<{ matter_id: string }>(`select matter_id from person_action where id = $1 and tenant_id = $2 for update`, [id, user.tenantId])).rows[0];
    if (!locked) throw Object.assign(new Error('That action is not here.'), { status: 404 });
    const r = (await client.query<Row>(`${SELECT} where p.id = $1`, [id])).rows[0];
    const why = actionRefusal(facts(r), new Date());
    if (why) refuse(why);
    // Written to the firm's own case system already: taking it back here would leave the two apart.
    for (const t of ['intouch_applied', 'pms_applied'] as const) {
      const there = (await client.query<{ ok: string | null }>(`select to_regclass($1)::text as ok`, [t])).rows[0]?.ok;
      if (there && (await client.query(`select 1 from ${t} where tenant_id = $1 and external_id = any($2::text[]) limit 1`, [user.tenantId, r.event_ids])).rowCount) refuse('Already written to your case system.');
    }
    if ((await client.query<{ ok: string | null }>(`select to_regclass('leap_writeback')::text as ok`)).rows[0]?.ok && (await client.query(`select 1 from leap_writeback where event_id::text = any($1::text[]) and status <> 'FAILED' limit 1`, [r.event_ids])).rowCount) refuse('Already written to your case system.');
    if (r.event_ids.length) {
      const { undoRefusal } = await import('./engine/undo');
      const no = undoRefusal(await engine().listEvents(user.tenantId, r.matter_id), r.event_ids);
      if (no) refuse(no);
    }
    if (!(await cancelHeld(client, id))) refuse('Its message has gone.');
    await client.query(`update person_action set undone_at = now(), undone_by = $2 where id = $1`, [id, user.userId]);
    return r;
  }));
  if (!a.event_ids.length) return;
  try {
    await engine().undoEvents(user.tenantId, a.matter_id, { actionId: id, title: a.title, eventIds: a.event_ids, actor: user.userId });
  } catch (err) {
    // The messages stay cancelled (never sent against an undo the person asked for); the action can be undone again.
    await runAsSystem(() => query(`update person_action set undone_at = null, undone_by = null where id = $1`, [id])).catch(() => {});
    throw err;
  }
}
