/**
 * Demo servers only: a case's emails as one conversation, for the Emails sidebar (app/shared/DevEmailSidebar.tsx).
 * Everything the firm sent on the case and everything filed to it, oldest first, read from where each already lives:
 *
 *   sent       dev_mail (what the stand-in mailbox "sent", 150), and client_message for a send it holds that the
 *              stand-in mailbox did not see (a message from before 149, or one the seed wrote)
 *   received   email_message and email_queue rows filed to the case, and client_message for a client's email reply
 *
 * Emails sent on no case are their own conversation ("Not on a case"). Nothing here is shown on prod: the route checks
 * localOnly().
 */
import { query } from './db';

export type MailWho = 'firm' | 'other';
export interface ThreadMessage {
  id: string;
  at: string;
  who: MailWho;
  fromName: string;
  fromAddress: string | null;
  /** Client, Seller's solicitor, Fee earner, and so on: what the person is on this case. */
  role: string | null;
  to: string[];
  subject: string | null;
  body: string;
  attachments: string[];
  /** Sent from CONVEYi, or filed to the case from someone's mailbox. */
  how: 'sent' | 'filed';
}
export interface ThreadSummary { matterId: string | null; ref: string | null; address: string | null; count: number; lastAt: string; lastFrom: string; lastSubject: string | null }

const ROLE_LABEL: Record<string, string> = {
  CLIENT: 'Client', OTHER_SIDE: 'Other side', SELLER_SOLICITOR: "Seller's solicitor", BUYER_SOLICITOR: "Buyer's solicitor", AGENT: 'Estate agent',
  ESTATE_AGENT: 'Estate agent', LENDER: 'Lender', BROKER: 'Broker', SEARCH_PROVIDER: 'Searches', SURVEYOR: 'Surveyor',
};
const roleLabel = (r: string | null): string | null => (!r || r === 'UNKNOWN' ? null : ROLE_LABEL[r] ?? r.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const lc = (a: string | null | undefined) => (a ?? '').trim().toLowerCase();
const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : new Date(0).toISOString());
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String((x as { address?: string })?.address ?? x ?? '')).filter(Boolean) : typeof v === 'string' && v ? v.split(/\s*,\s*/) : []);

type Sent = { id: string; matter_id: string | null; at: Date; subject: string | null; body: string | null; to_list: unknown; attachments: unknown; from_name: string | null; from_email: string | null };
type Logged = { id: string; matter_id: string | null; at: Date; direction: 'IN' | 'OUT'; address: string | null; subject: string | null; body: string; status: string };
type Filed = { id: string; matter_id: string | null; at: Date; subject: string | null; body: string | null; from_name: string | null; from_address: string | null; to_list: unknown; sent: boolean };

/** One query per source, for one case (matterId), for the emails on no case (null), or for every case (undefined). */
async function sources(tenantId: string, matterId: string | null | undefined) {
  const scope = (col: string) => (matterId === undefined ? 'true' : matterId === null ? `${col} is null` : `${col} = $2`);
  const args = matterId ? [tenantId, matterId] : [tenantId];
  const sent = await query<Sent>(
    `select d.id, d.matter_id, d.sent_at as at, d.subject, d.body, d.to_list, d.attachments, u.display_name as from_name, u.email as from_email
       from dev_mail d left join app_user u on u.id = d.from_user_id
      where d.tenant_id = $1 and ${scope('d.matter_id')} order by d.sent_at desc limit 500`,
    args
  ).catch(() => []);
  // A message to a client, and a client's email reply. On no case: never (client_message always has a case or is the bot's).
  const logged = matterId === null ? [] : await query<Logged>(
    `select id, matter_id, created_at as at, direction, address, subject, body, status from client_message
      where tenant_id = $1 and ${scope('matter_id')} and channel = 'email' and (direction = 'IN' or status = 'SENT') order by created_at desc limit 500`,
    args
  ).catch(() => []);
  const filed = matterId === null ? [] : [
    ...(await query<Filed>(
      `select coalesce(m.graph_message_id, m.id::text) as id, m.matter_id, coalesce(m.sent_at, m.received_at, m.created_at) as at, t.subject, m.body_text as body,
              null as from_name, m.sender as from_address, m.recipients as to_list, m.sent_at is not null as sent
         from email_message m left join email_thread t on t.id = m.thread_id
        where m.tenant_id = $1 and ${scope('m.matter_id')} order by 3 desc limit 500`,
      args
    ).catch(() => [])),
    ...(await query<Filed>(
      `select q.graph_message_id as id, coalesce(q.resolved_matter_id, t.matter_id) as matter_id, q.received_at as at, q.subject, q.body_preview as body,
              q.from_name, q.from_address, jsonb_build_array(u.email) as to_list, false as sent
         from email_queue q
         left join email_thread t on t.tenant_id = q.tenant_id and t.graph_conversation_id = q.graph_conversation_id
         left join app_user u on u.id = q.mailbox_user_id
        where q.tenant_id = $1 and q.resolution = 'FILED' and ${scope('coalesce(q.resolved_matter_id, t.matter_id)')}
        order by q.received_at desc limit 500`,
      args
    ).catch(() => [])),
  ];
  return { sent, logged, filed };
}

/** Who each address is on the case (its contacts) and in the firm (its people). */
async function people(tenantId: string, matterId: string | null) {
  const map = new Map<string, { name: string | null; role: string | null; firm: boolean }>();
  const staff = await query<{ email: string; display_name: string | null; role: string }>(`select email, display_name, role from app_user where tenant_id = $1`, [tenantId]).catch(() => []);
  for (const u of staff) map.set(lc(u.email), { name: u.display_name, role: 'Fee earner', firm: true });
  if (matterId) {
    const contacts = await query<{ email: string | null; name: string | null; role: string | null }>(`select email, name, role from matter_contact where tenant_id = $1 and matter_id = $2`, [tenantId, matterId]).catch(() => []);
    for (const c of contacts) if (c.email && !map.has(lc(c.email))) map.set(lc(c.email), { name: c.name, role: roleLabel(c.role), firm: false });
  }
  return map;
}

/** The same email kept twice (the stand-in mailbox and the client log): one is enough. */
const sameSend = (a: { subject: string | null; at: string }, b: { subject: string | null; at: string }) =>
  lc(a.subject) === lc(b.subject) && Math.abs(Date.parse(a.at) - Date.parse(b.at)) < 10 * 60_000;

export async function threadMessages(tenantId: string, matterId: string | null): Promise<ThreadMessage[]> {
  const [{ sent, logged, filed }, who] = await Promise.all([sources(tenantId, matterId), people(tenantId, matterId)]);
  const nameOf = (address: string | null, fallback: string | null) => who.get(lc(address))?.name ?? fallback ?? address ?? 'Unknown';
  const out: ThreadMessage[] = [];
  for (const s of sent) {
    const to = list(s.to_list);
    out.push({ id: `d:${s.id}`, at: iso(s.at), who: 'firm', fromName: s.from_name ?? s.from_email ?? 'The firm', fromAddress: s.from_email, role: 'Fee earner', to: to.map((a) => nameOf(a, null)), subject: s.subject, body: s.body ?? '', attachments: list(s.attachments), how: 'sent' });
  }
  for (const l of logged) {
    const at = iso(l.at);
    if (l.direction === 'OUT') {
      if (out.some((m) => m.how === 'sent' && sameSend(m, { subject: l.subject, at }))) continue;
      out.push({ id: `c:${l.id}`, at, who: 'firm', fromName: 'The firm', fromAddress: null, role: 'Fee earner', to: list(l.address).map((a) => nameOf(a, null)), subject: l.subject, body: l.body, attachments: [], how: 'sent' });
    } else {
      out.push({ id: `c:${l.id}`, at, who: 'other', fromName: nameOf(l.address, null), fromAddress: l.address, role: who.get(lc(l.address))?.role ?? 'Client', to: [], subject: l.subject, body: l.body, attachments: [], how: 'filed' });
    }
  }
  const seen = new Set<string>();
  for (const f of filed) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    const p = who.get(lc(f.from_address));
    const firm = f.sent || !!p?.firm;
    const at = iso(f.at);
    if (firm && out.some((m) => m.how === 'sent' && sameSend(m, { subject: f.subject, at }))) continue;
    out.push({ id: `f:${f.id}`, at, who: firm ? 'firm' : 'other', fromName: p?.name ?? f.from_name ?? f.from_address ?? 'Unknown', fromAddress: f.from_address, role: p?.role ?? null, to: list(f.to_list).map((a) => nameOf(a, null)), subject: f.subject, body: f.body ?? '', attachments: [], how: firm ? 'sent' : 'filed' });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-300);
}

/** Every case with an email on it, the latest first, and the emails sent on no case. */
export async function threadList(tenantId: string): Promise<ThreadSummary[]> {
  const { sent, logged, filed } = await sources(tenantId, undefined);
  const rows: Array<{ matterId: string | null; at: string; from: string; subject: string | null }> = [
    ...sent.map((s) => ({ matterId: s.matter_id, at: iso(s.at), from: s.from_name ?? s.from_email ?? 'The firm', subject: s.subject })),
    ...logged.filter((l) => l.direction === 'IN').map((l) => ({ matterId: l.matter_id, at: iso(l.at), from: l.address ?? 'Client', subject: l.subject })),
    ...filed.map((f) => ({ matterId: f.matter_id, at: iso(f.at), from: f.from_name ?? f.from_address ?? 'Unknown', subject: f.subject })),
  ];
  const by = new Map<string, ThreadSummary>();
  for (const r of rows) {
    const key = r.matterId ?? '';
    const t = by.get(key) ?? { matterId: r.matterId, ref: null, address: null, count: 0, lastAt: r.at, lastFrom: r.from, lastSubject: r.subject };
    t.count += 1;
    if (r.at >= t.lastAt) Object.assign(t, { lastAt: r.at, lastFrom: r.from, lastSubject: r.subject });
    by.set(key, t);
  }
  const ids = [...by.keys()].filter(Boolean);
  if (ids.length) {
    const ms = await query<{ id: string; matter_ref: string; property_address: string | null }>(`select id, matter_ref, property_address from matter where tenant_id = $1 and id = any($2::uuid[])`, [tenantId, ids]).catch(() => []);
    for (const m of ms) Object.assign(by.get(m.id)!, { ref: m.matter_ref, address: m.property_address });
  }
  return [...by.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
