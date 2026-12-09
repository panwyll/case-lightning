/**
 * Demo servers only: a case's emails as one conversation, for the Emails sidebar (app/shared/DevEmailSidebar.tsx).
 * Everything the firm sent on the case and everything filed to it, oldest first, read from where each already lives:
 *
 *   sent       dev_mail (what the stand-in mailbox "sent", 150), and client_message for a send it holds that the
 *              stand-in mailbox did not see (a message from before 150, or one the seed wrote)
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

/** A sandbox outbox file is a header block (To, Subject, At…), a blank line, then the email. */
const outboxBody = (content: string | null): string => {
  // The copy's own header lines (SANDBOX OUTBOX, To, Subject, Status, At), up to the first blank line, are not the email.
  const lines = (content ?? '').split('\n');
  let i = 0;
  while (i < lines.length && /^(SANDBOX OUTBOX|To:|Cc:|From:|Subject:|Status:|At:|Date:)/.test(lines[i])) i++;
  return (i > 0 && lines[i] === '' ? lines.slice(i + 1) : lines).join('\n').trim();
};

/** One query per source, for one case (matterId), for the emails on no case (null), or for every case (undefined). */
async function sources(tenantId: string, matterId: string | null | undefined) {
  const scope = (col: string) => (matterId === undefined ? 'true' : matterId === null ? `${col} is null` : `${col} = $2`);
  const args = matterId ? [tenantId, matterId] : [tenantId];
  const sent: Sent[] = await query<Sent>(
    `select d.id, d.matter_id, d.sent_at as at, d.subject, d.body, d.to_list, d.attachments, u.display_name as from_name, u.email as from_email
       from dev_mail d left join app_user u on u.id = d.from_user_id
      where d.tenant_id = $1 and ${scope('d.matter_id')} order by d.sent_at desc limit 500`,
    args
  ).catch(() => []);
  // What a sandbox case "sent" (every demo case is one: the scenario runner builds them): the sandbox files each email on
  // the case (engine/sandbox.ts SANDBOX_EMAIL) instead of handing it to a mailbox, so dev_mail never sees it.
  const outbox = (await query<Sent & { content: string | null }>(
    `select d.id::text as id, d.matter_id, coalesce((d.extracted_facts->>'at')::timestamptz, d.created_at) as at, d.extracted_facts->>'subject' as subject,
            d.extracted_facts->>'content' as content, null::text as body, to_jsonb(string_to_array(coalesce(d.extracted_facts->>'to', ''), ', ')) as to_list,
            '[]'::jsonb as attachments, u.display_name as from_name, u.email as from_email
       from document d left join app_user u on u.id = d.created_by
      where d.tenant_id = $1 and d.doc_type = 'SANDBOX_EMAIL' and coalesce(d.extracted_facts->>'status', 'SENT') = 'SENT' and ${scope('d.matter_id')}
      order by 3 desc limit 500`,
    args
  ).catch(() => [])).map((o) => ({ ...o, body: outboxBody(o.content) }));
  sent.push(...outbox);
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

// ───────────── The client's WhatsApp, for the WhatsApp sidebar ─────────────

type WaRow = { id: string; matter_id: string | null; at: Date; direction: 'IN' | 'OUT'; subject: string | null; body: string | null; content?: string | null; channel: 'whatsapp' | 'email' };

/**
 * What the client has on their phone: the case's WhatsApp messages, and every email that went to the client or came from
 * them, as WhatsApp would carry it (the demo client has agreed to updates on WhatsApp, so whatever reaches them by email
 * reaches them here too). The firm on the right, the client on the left. On no case: nothing (a client is always on one).
 */
async function waSources(tenantId: string, matterId: string | undefined): Promise<WaRow[]> {
  const scope = (col: string) => (matterId === undefined ? 'true' : `${col} = $2`);
  const args = matterId ? [tenantId, matterId] : [tenantId];
  const logged = await query<WaRow>(
    `select id::text, matter_id, created_at as at, direction, subject, body, channel from client_message
      where tenant_id = $1 and ${scope('matter_id')} and channel in ('whatsapp', 'email') and (direction = 'IN' or status like 'SENT%')
        and coalesce(template, '') <> 'conveyi_case_update'
      order by created_at desc limit 500`,
    args
  ).catch(() => [] as WaRow[]);
  // The 'there is an update' template is how the real WhatsApp reaches someone outside Meta's 24 hours; here the message
  // itself is shown (the email copy below), not the note about the template.
  const outbox = await query<WaRow>(
    `select d.id::text, d.matter_id, coalesce((d.extracted_facts->>'at')::timestamptz, d.created_at) as at, 'OUT' as direction,
            d.extracted_facts->>'subject' as subject, null::text as body, d.extracted_facts->>'content' as content, 'email' as channel
       from document d
      where d.tenant_id = $1 and d.doc_type = 'SANDBOX_EMAIL' and coalesce(d.extracted_facts->>'status', 'SENT') = 'SENT' and ${scope('d.matter_id')}
        and exists (select 1 from matter_contact c where c.matter_id = d.matter_id and c.role = 'CLIENT' and c.email is not null
                    and position(lower(c.email) in lower(coalesce(d.extracted_facts->>'to', ''))) > 0)
      order by 3 desc limit 500`,
    args
  ).catch(() => [] as WaRow[]);
  return [...outbox.map((o) => ({ ...o, body: outboxBody(o.content ?? null) })), ...logged];
}

/** An email as a WhatsApp message: the text without the sign-off block (the subject is shown as its heading). */
const asChat = (body: string, firm: string): string => {
  const lines = body.replace(/\n(?:Kind regards|Best regards|Regards|Yours sincerely|Many thanks),?[\s\S]*$/i, '').split('\n');
  // The signature block: the signer's name, then the firm's name and its details.
  const at = lines.findIndex((l) => l.trim() === firm);
  if (at > 0) return lines.slice(0, lines[at - 1].trim() && lines[at - 1].length < 40 ? at - 1 : at).join('\n').trim();
  return lines.join('\n').trim();
};

export async function waThreadMessages(tenantId: string, matterId: string): Promise<ThreadMessage[]> {
  const [rows, firm, client] = await Promise.all([
    waSources(tenantId, matterId),
    query<{ name: string }>(`select name from tenant where id = $1`, [tenantId]).then((r) => r[0]?.name ?? 'The firm').catch(() => 'The firm'),
    query<{ name: string | null }>(`select name from matter_contact where tenant_id = $1 and matter_id = $2 and role = 'CLIENT' order by name limit 1`, [tenantId, matterId]).then((r) => r[0]?.name ?? 'Client').catch(() => 'Client'),
  ]);
  const out: ThreadMessage[] = [];
  for (const r of rows.sort((a, b) => iso(a.at).localeCompare(iso(b.at)))) {
    const at = iso(r.at);
    const body = r.channel === 'email' ? asChat(r.body ?? '', firm) : (r.body ?? '');
    // The same email kept twice (the sandbox copy and the client log): one is enough.
    if (r.channel === 'email' && out.some((m) => m.who === (r.direction === 'OUT' ? 'firm' : 'other') && m.subject === r.subject && Math.abs(Date.parse(m.at) - Date.parse(at)) < 10 * 60_000)) continue;
    out.push({ id: `w:${r.channel}:${r.id}`, at, who: r.direction === 'OUT' ? 'firm' : 'other', fromName: r.direction === 'OUT' ? firm : client, fromAddress: null, role: null, to: [], subject: r.subject, body, attachments: [], how: 'sent' });
  }
  return out.slice(-300);
}

export async function waThreadList(tenantId: string): Promise<ThreadSummary[]> {
  const rows = await waSources(tenantId, undefined);
  const by = new Map<string, ThreadSummary>();
  for (const r of rows) {
    if (!r.matter_id) continue;
    const at = iso(r.at);
    const t = by.get(r.matter_id) ?? { matterId: r.matter_id, ref: null, address: null, count: 0, lastAt: at, lastFrom: '', lastSubject: null };
    t.count += 1;
    if (at >= t.lastAt) Object.assign(t, { lastAt: at, lastSubject: r.subject });
    by.set(r.matter_id, t);
  }
  const ids = [...by.keys()];
  if (ids.length) {
    // Open cases only: a closed case's client has long stopped messaging (and the demo's 800 closed history cases would bury the live ones).
    const ms = await query<{ id: string; matter_ref: string; property_address: string | null }>(`select id, matter_ref, property_address from matter where tenant_id = $1 and id = any($2::uuid[]) and coalesce(status, 'OPEN') <> 'CLOSED'`, [tenantId, ids]).catch(() => []);
    const open = new Set(ms.map((m) => m.id));
    for (const id of ids) if (!open.has(id)) by.delete(id);
    for (const m of ms) Object.assign(by.get(m.id)!, { ref: m.matter_ref, address: m.property_address });
  }
  return [...by.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
