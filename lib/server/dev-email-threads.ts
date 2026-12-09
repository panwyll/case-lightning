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
import { chatVersion } from './comms/chat-version';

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
  /** The addresses, lower case, for seeing the case as one of the people on it. */
  fromKey?: string | null;
  toKeys?: string[];
  subject: string | null;
  body: string;
  attachments: string[];
  /** Each attachment's file on the case, where one has that name (by attachment name): what the sidebar links to. */
  files?: Record<string, string>;
  /** Sent from CONVEYi, or filed to the case from someone's mailbox. */
  how: 'sent' | 'filed';
}
/** Someone outside the firm on the case's emails: whose eyes the conversation can be read through. */
export interface Participant { address: string; name: string; role: string | null }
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
    out.push({ id: `d:${s.id}`, at: iso(s.at), who: 'firm', fromName: s.from_name ?? s.from_email ?? 'The firm', fromAddress: s.from_email, role: 'Fee earner', to: to.map((a) => nameOf(a, null)), fromKey: null, toKeys: to.map(lc), subject: s.subject, body: s.body ?? '', attachments: list(s.attachments), how: 'sent' });
  }
  for (const l of logged) {
    const at = iso(l.at);
    if (l.direction === 'OUT') {
      if (out.some((m) => m.how === 'sent' && sameSend(m, { subject: l.subject, at }))) continue;
      out.push({ id: `c:${l.id}`, at, who: 'firm', fromName: 'The firm', fromAddress: null, role: 'Fee earner', to: list(l.address).map((a) => nameOf(a, null)), fromKey: null, toKeys: list(l.address).map(lc), subject: l.subject, body: l.body, attachments: [], how: 'sent' });
    } else {
      out.push({ id: `c:${l.id}`, at, who: 'other', fromName: nameOf(l.address, null), fromAddress: l.address, role: who.get(lc(l.address))?.role ?? 'Client', to: [], fromKey: lc(l.address), toKeys: [], subject: l.subject, body: l.body, attachments: [], how: 'filed' });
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
    out.push({ id: `f:${f.id}`, at, who: firm ? 'firm' : 'other', fromName: p?.name ?? f.from_name ?? f.from_address ?? 'Unknown', fromAddress: f.from_address, role: p?.role ?? null, to: list(f.to_list).map((a) => nameOf(a, null)), fromKey: firm ? null : lc(f.from_address), toKeys: list(f.to_list).map(lc), subject: f.subject, body: f.body ?? '', attachments: [], how: firm ? 'sent' : 'filed' });
  }
  // Each attachment linked to its file on the case, by name.
  const names = [...new Set(out.flatMap((m) => m.attachments))];
  if (matterId && names.length) {
    const docs = await query<{ id: string; file_name: string }>(`select id, file_name from document where tenant_id = $1 and matter_id = $2 and file_name = any($3::text[]) order by created_at desc`, [tenantId, matterId, names]).catch(() => []);
    const byName = new Map<string, string>();
    for (const d of docs) if (!byName.has(d.file_name)) byName.set(d.file_name, d.id);
    for (const m of out) { const f = Object.fromEntries(m.attachments.filter((a) => byName.has(a)).map((a) => [a, byName.get(a)!])); if (Object.keys(f).length) m.files = f; }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-300);
}

const PERSONAL = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|aol|btinternet|sky|clientmail)\./i;
/** A name for an address nobody on the case is recorded under: the firm's name from its domain, else the address. */
const nameFromAddress = (a: string): string => {
  const domain = a.split('@')[1] ?? '';
  if (!domain || PERSONAL.test(domain)) return a;
  return domain.split('.')[0].split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};

/** Everyone outside the firm on these emails, the client first, so the case can be read as any of them would see it. */
export async function threadParticipants(tenantId: string, matterId: string, messages: ThreadMessage[]): Promise<Participant[]> {
  const who = await people(tenantId, matterId);
  // Who an address is when nobody recorded it: told from the firm's name, and which side we act for.
  const tx = (await query<{ transaction_type: string | null }>(`select transaction_type from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]).catch(() => []))[0]?.transaction_type ?? '';
  const otherSide = /sale/.test(tx) ? "Buyer's solicitors" : "Seller's solicitors";
  const guess = (a: string): string | null => {
    const d = (a.split('@')[1] ?? '').toLowerCase();
    if (/law|legal|solicitor|conveyanc|llp/.test(d)) return otherSide;
    if (/building-?society|bank|mortgage|lend|finance|northgate/.test(d) || /^completions@/.test(a)) return 'Lender';
    if (/estate|agent|homes|propert|lettings|hunters|sales@/.test(d) || /^sales@/.test(a)) return 'Estate agent';
    if (/search/.test(d)) return 'Searches';
    return null;
  };
  const seen = new Map<string, Participant>();
  for (const m of messages) for (const k of [m.fromKey, ...(m.toKeys ?? [])]) {
    if (!k || !k.includes('@') || who.get(k)?.firm || seen.has(k)) continue;
    const p = who.get(k);
    seen.set(k, { address: k, name: p?.name ?? nameFromAddress(k), role: p?.role ?? guess(k) });
  }
  const rank = (p: Participant) => (p.role === 'Client' ? 0 : /solicitor/i.test(p.role ?? '') ? 1 : 2);
  return [...seen.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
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
    const ms = await query<{ id: string; matter_ref: string; property_address: string | null; sandbox: boolean | null }>(`select id, matter_ref, property_address, sandbox from matter where tenant_id = $1 and id = any($2::uuid[])`, [tenantId, ids]).catch(() => []);
    for (const m of ms) Object.assign(by.get(m.id)!, { ref: m.matter_ref, address: m.property_address });
    // Scenario-library cases (sandbox) are not the demo's: only the cases a presenter works.
    for (const m of ms) if (m.sandbox) by.delete(m.id);
  }
  // Every open case is on the list by name, emails or not, so the page's case can always be picked.
  const open = await query<{ id: string; matter_ref: string; property_address: string | null }>(
    `select id, matter_ref, property_address from matter where tenant_id = $1 and coalesce(status, 'OPEN') = 'OPEN' and not coalesce(sandbox, false) and matter_ref not like 'HIST%' limit 500`, [tenantId]
  ).catch(() => []);
  for (const m of open) if (!by.has(m.id)) by.set(m.id, { matterId: m.id, ref: m.matter_ref, address: m.property_address, count: 0, lastAt: new Date(0).toISOString(), lastFrom: '', lastSubject: null });
  return [...by.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

// ───────────── The client's emails, for the WhatsApp phone ─────────────

/** An email as a WhatsApp message: the text without the sign-off block (the subject is shown as its heading). */
const asChat = (body: string, firm: string): string => {
  const lines = body.replace(/\n(?:Kind regards|Best regards|Regards|Yours sincerely|Many thanks),?[\s\S]*$/i, '').split('\n');
  // The signature block: the signer's name, then the firm's name and its details.
  const at = lines.findIndex((l) => l.trim() === firm);
  if (at > 0) return lines.slice(0, lines[at - 1].trim() && lines[at - 1].length < 40 ? at - 1 : at).join('\n').trim();
  return lines.join('\n').trim();
};

export interface ChatEmail { id: string; direction: 'IN' | 'OUT'; subject: string | null; body: string; at: string }

/**
 * Every email that went to the case's client or came from them, as their phone would carry it on WhatsApp: whatever
 * reaches a client by email reaches them on WhatsApp too, so the demo phone shows both. OUT is the firm's, IN the client's.
 */
export async function clientEmailsAsChat(tenantId: string, matterId: string): Promise<ChatEmail[]> {
  type Row = { id: string; at: Date; direction: 'IN' | 'OUT'; subject: string | null; body: string | null; content?: string | null };
  const [logged, outbox, firm] = await Promise.all([
    query<Row>(
      `select id::text, created_at as at, direction, subject, body from client_message
        where tenant_id = $1 and matter_id = $2 and channel = 'email' and (direction = 'IN' or status like 'SENT%')
          -- Only the client's own: what went to the other side or the agent is logged here too, and is not theirs to see.
          and exists (select 1 from matter_contact c where c.matter_id = client_message.matter_id and c.role = 'CLIENT' and c.email is not null
                      and position(lower(c.email) in lower(coalesce(client_message.address, ''))) > 0)
        order by created_at desc limit 300`, [tenantId, matterId]).catch(() => [] as Row[]),
    query<Row>(
      `select d.id::text, coalesce((d.extracted_facts->>'at')::timestamptz, d.created_at) as at, 'OUT' as direction,
              d.extracted_facts->>'subject' as subject, null::text as body, d.extracted_facts->>'content' as content
         from document d
        where d.tenant_id = $1 and d.matter_id = $2 and d.doc_type = 'SANDBOX_EMAIL' and coalesce(d.extracted_facts->>'status', 'SENT') = 'SENT'
          and exists (select 1 from matter_contact c where c.matter_id = d.matter_id and c.role = 'CLIENT' and c.email is not null
                      and position(lower(c.email) in lower(coalesce(d.extracted_facts->>'to', ''))) > 0)
        order by 2 desc limit 300`, [tenantId, matterId]).catch(() => [] as Row[]),
    query<{ name: string }>(`select name from tenant where id = $1`, [tenantId]).then((r) => r[0]?.name ?? 'The firm').catch(() => 'The firm'),
  ]);
  const property = (await query<{ property_address: string | null }>(`select property_address from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]).catch(() => []))[0]?.property_address ?? null;
  const out: ChatEmail[] = [];
  const rows = [...outbox.map((o) => ({ ...o, body: outboxBody(o.content ?? null) })), ...logged].sort((a, b) => iso(a.at).localeCompare(iso(b.at)));
  for (const r of rows) {
    const at = iso(r.at);
    // The same email kept twice (the sandbox copy and the client log): one is enough.
    if (out.some((m) => m.direction === r.direction && m.subject === r.subject && Math.abs(Date.parse(m.at) - Date.parse(at)) < 10 * 60_000)) continue;
    // What the firm sent goes to WhatsApp as its short version (chat-version.ts), as a live send would; the client's own emails as written.
    if (r.direction === 'OUT') { out.push({ id: `e:${r.id}`, direction: r.direction, subject: null, body: chatVersion({ subject: r.subject, body: r.body ?? '', firm, property }), at }); continue; }
    out.push({ id: `e:${r.id}`, direction: r.direction, subject: r.subject, body: asChat(r.body ?? '', firm), at });
  }
  return out;
}
