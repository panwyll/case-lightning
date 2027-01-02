/** The Activity list and its Undo (docs/spec/undo.md, migration 158). */
import { query, runAsSystem, transaction } from './db';
import { onlyVisible } from './access';
import { engine } from './engine/adapters';
import { actionRefusal, type ActionRow } from './engine/undo';
import { cancelHeld } from './comms/outbound-hold';
import type { SessionUser } from './types';

export interface Activity { id: string; matterId: string; matterRef: string | null; address: string | null; clients: string[]; title: string; who: string; at: string; /** Who its messages are to, and their subjects. */ to: string[]; subjects: string[]; sendsAt: string | null; messages: number; state: 'waiting' | 'sent' | 'failed' | 'done' | 'undone'; canUndo: boolean; why: string | null }
type Row = { id: string; matter_id: string; matter_ref: string | null; property_address: string | null; clients: string[] | null; title: string; who: string | null; created_at: Date; done_at: Date | null; undone_at: Date | null; blocked: string | null; event_ids: string[]; latest: boolean; holds: string[] | null; release_at: Date | null; types: string[] | null; recipients: string[] | null; subjects: string[] | null };

const SELECT = `select p.id, p.matter_id, m.matter_ref, m.property_address, case when m.transaction_type::text like '%sale%' then m.seller_names else m.buyer_names end as clients, p.title, coalesce(u.display_name, u.email) as who, p.created_at, p.done_at, p.undone_at, p.blocked, p.event_ids,
       not exists (select 1 from person_action q where q.matter_id = p.matter_id and q.undone_at is null and q.created_at > p.created_at and (q.event_ids <> '{}' or exists (select 1 from outbound_hold h2 where h2.action_id = q.id))) as latest,
       (select array_agg(h.status) from outbound_hold h where h.action_id = p.id) as holds,
       (select max(h.release_at) from outbound_hold h where h.action_id = p.id and h.status = 'held') as release_at,
       (select array_agg(distinct x) from outbound_hold h, unnest(h.recipients) x where h.action_id = p.id) as recipients,
       (select array_agg(distinct h.subject) from outbound_hold h where h.action_id = p.id and h.subject is not null) as subjects,
       (select array_agg(distinct concat_ws('|', e.type::text, e.payload->>'provider')) from matter_event e where e.id = any(p.event_ids)) as types
  from person_action p join matter m on m.id = p.matter_id left join app_user u on u.id = p.user_id`;

const facts = (r: Row): ActionRow => ({ createdAt: r.created_at, doneAt: r.done_at, undoneAt: r.undone_at, blocked: r.blocked, latest: r.latest, holds: r.holds ?? [], types: r.types ?? [] });

export type ActivityState = Activity['state'];
export interface ActivityFilter { matterId?: string | null; who?: string | null; state?: ActivityState | null; q?: string | null; /** Older than this (the last one shown). */ before?: string | null }
const PAGE = 60;
/** A send that failed before it was ever queued: the engine logged it on this action. */
const BROKE = `exists (select 1 from matter_event e where e.id = any(p.event_ids) and e.type = 'action_failed')`;
const holds = (status: string) => `exists (select 1 from outbound_hold h where h.action_id = p.id and h.status in (${status}))`;
/** The same reading of an action's state as below, for the database to filter on. */
const IN_STATE: Record<ActivityState, string> = {
  undone: 'p.undone_at is not null',
  failed: `p.undone_at is null and (${holds(`'failed'`)} or ${BROKE})`,
  waiting: `p.undone_at is null and not ${BROKE} and not ${holds(`'failed'`)} and ${holds(`'held','sending'`)}`,
  sent: `p.undone_at is null and not ${BROKE} and not ${holds(`'failed','held','sending'`)} and exists (select 1 from outbound_hold h where h.action_id = p.id)`,
  done: `p.undone_at is null and not ${BROKE} and not exists (select 1 from outbound_hold h where h.action_id = p.id)`,
};

/** What people have done, newest first: every case this person may open, or one. `more` is where the next page starts. */
export async function listActivity(user: SessionUser, f: ActivityFilter = {}): Promise<{ items: Activity[]; more: string | null }> {
  const words = (f.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 8).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  const rows = await query<Row>(`${SELECT} where p.tenant_id = $1 and ($2::uuid is null or p.matter_id = $2::uuid) and ($3::uuid is null or p.user_id = $3::uuid) and ($4::timestamptz is null or p.created_at < $4::timestamptz)
      and (p.event_ids <> '{}' or exists (select 1 from outbound_hold h where h.action_id = p.id))
      ${f.state ? `and ${IN_STATE[f.state]}` : ''}
      and not exists (select 1 from unnest($5::text[]) w where not (concat_ws(' ', p.title, m.property_address, m.matter_ref, array_to_string(m.buyer_names, ' '), array_to_string(m.seller_names, ' '), u.display_name) ilike w
        or exists (select 1 from outbound_hold h where h.action_id = p.id and concat_ws(' ', h.subject, array_to_string(h.recipients, ' ')) ilike w)))
      order by p.created_at desc limit ${PAGE}`, [user.tenantId, f.matterId ?? null, f.who ?? null, f.before ?? null, words])
    .catch((err) => { if ((err as { code?: string }).code === '42P01') return [] as Row[]; throw err; });
  const now = new Date();
  const seen = await onlyVisible(user, rows.map((r) => ({ matterId: r.matter_id, r })));
  const items = seen.map(({ r }): Activity => {
    const why = actionRefusal(facts(r), now), h = r.holds ?? [];
    return { id: r.id, matterId: r.matter_id, matterRef: r.matter_ref, address: r.property_address, clients: r.clients ?? [], title: r.title, who: r.who ?? 'A colleague', at: r.created_at.toISOString(), sendsAt: r.release_at?.toISOString() ?? null, messages: h.length, to: r.recipients ?? [], subjects: r.subjects ?? [],
      state: r.undone_at ? 'undone' : h.includes('failed') || (r.types ?? []).some((t) => t.startsWith('action_failed')) ? 'failed' : h.includes('held') || h.includes('sending') ? 'waiting' : h.length ? 'sent' : 'done', canUndo: !why, why };
  });
  return { items, more: rows.length === PAGE ? rows[rows.length - 1].created_at.toISOString() : null };
}

/** Who has done something lately: the names to filter by. */
export async function activityPeople(tenantId: string): Promise<Array<{ id: string; name: string }>> {
  return query<{ id: string; name: string }>(`select u.id, coalesce(u.display_name, u.email) as name from app_user u where u.tenant_id = $1 and exists (select 1 from person_action p where p.user_id = u.id) order by 2`, [tenantId]).catch(() => []);
}

/** How many messages are still waiting to go: the number beside Activity. */
export async function sendingCount(user: SessionUser): Promise<number> {
  const rows = await query<{ matter_id: string }>(`select distinct p.id, p.matter_id from person_action p join outbound_hold h on h.action_id = p.id where p.tenant_id = $1 and p.user_id = $2 and p.undone_at is null and h.status in ('held','sending')`, [user.tenantId, user.userId]).catch(() => []);
  return rows.length;
}

export interface ActivityMessage { id: string; to: string[]; channel: 'Email' | 'WhatsApp'; subject: string | null; body: string | null; attachments: string[]; status: string; at: string | null; error: string | null }
/** The messages an action sent, as they went. */
export async function activityMessages(tenantId: string, id: string): Promise<ActivityMessage[]> {
  const rows = await query<{ id: string; recipients: string[]; kind: string; subject: string | null; body: string | null; attachment_names: unknown; status: string; finished_at: Date | null; error: string | null }>(
    `select h.id, h.recipients, h.kind, h.subject, h.attachment_names, h.status, h.finished_at, h.error,
       (select c.body from client_message c where c.tenant_id = h.tenant_id and c.matter_id = h.matter_id and (c.provider_ref = 'held:' || h.id or (h.provider_ref is not null and c.provider_ref = h.provider_ref)) order by c.created_at desc limit 1) as body
     from outbound_hold h where h.tenant_id = $1 and h.action_id = $2 order by h.created_at`, [tenantId, id]);
  return rows.map((r) => ({ id: r.id, to: r.recipients, channel: r.kind.startsWith('whatsapp') ? 'WhatsApp' : 'Email', subject: r.subject, body: r.body, attachments: (Array.isArray(r.attachment_names) ? r.attachment_names : []).map((a) => (typeof a === 'string' ? a : String((a as { name?: string }).name ?? ''))).filter(Boolean), status: r.status, at: r.finished_at?.toISOString() ?? null, error: r.error }));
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
