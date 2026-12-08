/**
 * Local development only: a stand-in mailbox for a person with no Microsoft 365 connected, so the Email page, filing
 * and sending can be clicked through on localhost (scripts/dev-demo-emails.ts seeds its mail). It answers the same
 * Graph calls graph.ts makes, from the database and memory:
 *
 *   • a message is the email_queue row (inbox) or email_message row (filed or sent) with that id;
 *   • a thread is every such row on the conversation;
 *   • its attachments are the files in .dev-mailbox/attachments/<message id>/ (written by the local seed, gitignored);
 *   • drafts, sends, categories, folders and moves are accepted and kept in memory; a send is logged, never delivered;
 *   • OneDrive files are kept in memory, so a file written can be read back until the dev server restarts.
 *
 * On only under `next dev` against a database on this machine, and only for someone with no Graph token, so a
 * developer who has connected their real mailbox still sees it.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import nodePath from 'node:path';
import os from 'node:os';
import type { Client } from '@microsoft/microsoft-graph-client';
import { localOnly } from './local-demo';
import { query, queryOne, runAsSystem } from './db';
import { htmlToText } from './text';

export function devMailboxOn(): boolean {
  return localOnly();
}

type Store = { drafts: Map<string, Record<string, unknown>>; files: Map<string, { id: string; name: string; bytes: Buffer }>; sent: Array<{ to: unknown; subject: unknown; at: string }> };
const g = globalThis as unknown as { __devMailbox?: Store };
const store: Store = (g.__devMailbox ??= { drafts: new Map(), files: new Map(), sent: [] });
/** A rebuild of the local database (npm run dev:db) touches .dev-mailbox/reset-at: drafts and files made since are forgotten. */
/** Where .dev-mailbox lives: the project on this machine; the writable temp folder on the hosted dev server. */
export const mailboxRoot = (): string => (process.env.VERCEL ? os.tmpdir() : process.cwd());
const resetAt = (): number => { try { return fs.statSync(nodePath.join(mailboxRoot(), '.dev-mailbox', 'reset-at')).mtimeMs; } catch { return 0; } };
let resetSeen = resetAt();
function forgetIfReset(): void {
  const at = resetAt();
  if (at === resetSeen) return;
  store.drafts.clear(); store.files.clear(); store.sent.length = 0;
  resetSeen = at;
}

/** The files attached to a stand-in email: one folder per message id, the file name as the attachment id. */
const ATTACHMENTS = nodePath.join(mailboxRoot(), '.dev-mailbox', 'attachments');
/** The hosted dev server starts with an empty temp folder: the demo's attachments are written there on first use. */
let attachmentsReady: Promise<void> | null = null;
function ensureAttachments(): Promise<void> {
  if (!process.env.VERCEL || fs.existsSync(ATTACHMENTS)) return Promise.resolve();
  const step = 'demo-attachments'; // a local (gitignored) file: resolved when it runs, so a build without it still builds
  attachmentsReady ??= import(`../../scripts/dev-${step}.ts`)
    .then((m: { writeAttachments: (root: string) => number }) => { m.writeAttachments(mailboxRoot()); })
    .catch(() => { attachmentsReady = null; });
  return attachmentsReady;
}
const TYPES: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
function attachmentsOf(messageId: string, withBytes: boolean) {
  const dir = nodePath.join(ATTACHMENTS, messageId.replace(/[^\w.-]/g, '_'));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((n) => !n.startsWith('.')).sort(); } catch { return []; }
  return names.map((name) => {
    const file = nodePath.join(dir, name);
    const size = fs.statSync(file).size;
    return { '@odata.type': '#microsoft.graph.fileAttachment', id: name, name, contentType: TYPES[nodePath.extname(name).toLowerCase()] ?? 'application/octet-stream', size, isInline: false, ...(withBytes ? { contentBytes: fs.readFileSync(file).toString('base64') } : {}) };
  });
}

const notFound = (what: string) => Object.assign(new Error(`${what} is not in the local stand-in mailbox.`), { statusCode: 404, code: 'ErrorItemNotFound' });
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

type Row = { id: string; conversation_id: string | null; subject: string | null; from_name: string | null; from_address: string | null; to_list: unknown; at: Date | null; body: string | null; sent: boolean };

async function messageRows(where: 'id' | 'conversation', value: string): Promise<Row[]> {
  const col = where === 'id' ? 'graph_message_id' : 'graph_conversation_id';
  const inbox = await query<Row>(
    `select q.graph_message_id as id, q.graph_conversation_id as conversation_id, q.subject, q.from_name, q.from_address, jsonb_build_array(u.email) as to_list, q.received_at as at, q.body_preview as body, false as sent
       from email_queue q left join app_user u on u.id = q.mailbox_user_id where q.${col} = $1`,
    [value]
  ).catch(() => []);
  const filed = await query<Row>(
    `select m.graph_message_id as id, t.graph_conversation_id as conversation_id, t.subject, null as from_name, m.sender as from_address, m.recipients as to_list, coalesce(m.sent_at, m.received_at) as at, m.body_text as body, m.sent_at is not null as sent
       from email_message m join email_thread t on t.id = m.thread_id where ${where === 'id' ? 'm.graph_message_id' : 't.graph_conversation_id'} = $1`,
    [value]
  ).catch(() => []);
  const seen = new Set<string>();
  return [...inbox, ...filed].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

function asMessage(r: Row) {
  const addr = (a: unknown, name?: string | null) => ({ emailAddress: { name: name ?? null, address: String(a ?? '') } });
  const at = r.at ? new Date(r.at).toISOString() : new Date().toISOString();
  const body = r.body ?? '';
  return {
    id: r.id, conversationId: r.conversation_id ?? r.id, subject: r.subject, bodyPreview: body.slice(0, 255),
    body: { contentType: 'text', content: body }, uniqueBody: { contentType: 'text', content: body },
    from: addr(r.from_address, r.from_name), sender: addr(r.from_address, r.from_name), replyTo: [],
    toRecipients: (Array.isArray(r.to_list) ? r.to_list : []).map((a) => addr(a)), ccRecipients: [],
    receivedDateTime: at, sentDateTime: at, createdDateTime: at, internetMessageId: `<${r.id}@dev-mailbox.local>`,
    hasAttachments: attachmentsOf(r.id, false).length > 0, isRead: false, isDraft: false, categories: [], webLink: null, internetMessageHeaders: [], parentFolderId: r.sent ? 'sentitems' : 'inbox',
  };
}

const addresses = (list: unknown): string[] =>
  (Array.isArray(list) ? list : []).map((r) => String((r as { emailAddress?: { address?: string } })?.emailAddress?.address ?? r ?? '')).filter(Boolean);

/**
 * A send, kept for the demo's Emails sidebar (dev_mail, migration 150). The case it belongs to: the conversation's case,
 * else a case reference the email names, else the one open case its recipients are on. A sent email is never delivered.
 */
async function keepSent(userId: string | null, msg: Record<string, unknown> | undefined): Promise<void> {
  if (!msg) return;
  const to = addresses(msg.toRecipients), cc = addresses(msg.ccRecipients);
  const subject = String(msg.subject ?? '');
  const content = (msg.body as { content?: string } | undefined)?.content ?? '';
  const text = htmlToText(content);
  const conversationId = typeof msg.conversationId === 'string' ? msg.conversationId : null;
  const attachments = Array.isArray(msg.__attachments) ? msg.__attachments : [];
  await runAsSystem(async () => {
    const tenantId = userId ? (await queryOne<{ tenant_id: string }>(`select tenant_id from app_user where id = $1`, [userId]))?.tenant_id ?? null : null;
    let matterId: string | null = null;
    if (tenantId && conversationId) matterId = (await queryOne<{ matter_id: string }>(`select matter_id from email_thread where tenant_id = $1 and graph_conversation_id = $2 limit 1`, [tenantId, conversationId]))?.matter_id ?? null;
    if (tenantId && !matterId) {
      const refs = [...new Set(`${subject}\n${text}`.match(/\b[A-Z]{2,6}-\d{2,6}\b/g) ?? [])];
      if (refs.length) matterId = (await queryOne<{ id: string }>(`select id from matter where tenant_id = $1 and matter_ref = any($2::text[]) order by created_at desc limit 1`, [tenantId, refs]))?.id ?? null;
    }
    if (tenantId && !matterId && to.length) {
      const on = await query<{ matter_id: string }>(
        `select distinct c.matter_id from matter_contact c join matter m on m.id = c.matter_id
          where c.tenant_id = $1 and lower(c.email) = any($2::text[]) and coalesce(m.status, 'OPEN') = 'OPEN'`,
        [tenantId, to.map((a) => a.toLowerCase())]
      );
      if (on.length === 1) matterId = on[0].matter_id;
    }
    await query(
      `insert into dev_mail (tenant_id, matter_id, from_user_id, to_list, cc_list, subject, body, conversation_id, attachments) values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9::jsonb)`,
      [tenantId, matterId, userId, JSON.stringify(to), JSON.stringify(cc), subject, text, conversationId, JSON.stringify(attachments)]
    );
  }).catch((err) => console.warn('[dev mailbox] send not kept for the Emails sidebar:', (err as Error).message));
}

async function handle(method: string, rawPath: string, opts: { filter: string | null }, body: unknown, userId: string | null): Promise<unknown> {
  forgetIfReset();
  await ensureAttachments();
  const path = rawPath.replace(/^https?:\/\/[^/]+\/v1\.0/, '').split('?')[0].replace(/mailFolders\('([^']+)'\)/, 'mailFolders/$1');
  const parts = path.split('/').filter(Boolean); // e.g. me, messages, {id}, attachments

  if (method === 'POST' && /\/sendMail$/.test(path)) {
    const msg = (body as { message?: { subject?: unknown; toRecipients?: unknown } })?.message;
    store.sent.push({ to: msg?.toRecipients, subject: msg?.subject, at: new Date().toISOString() });
    console.log(`[dev mailbox] sent (not delivered): "${String(msg?.subject ?? '')}"`);
    await keepSent(userId, msg as Record<string, unknown> | undefined);
    return undefined;
  }

  // Mail
  // Folders: none exist until made; a made one is accepted and holds nothing.
  if (parts[0] === 'me' && parts[1] === 'mailFolders' && !parts.includes('messages')) {
    if (method === 'GET') return /childFolders$/.test(path) ? { value: [] } : { id: parts[2] ?? 'inbox', displayName: parts[2] ?? 'Inbox' };
    return { id: newId('dev-folder'), displayName: (body as { displayName?: string })?.displayName ?? '' };
  }
  if (parts[0] === 'me' && (parts[1] === 'messages' || parts[1] === 'mailFolders')) {
    const msgAt = parts.indexOf('messages');
    const id = parts[msgAt + 1] ? decodeURIComponent(parts[msgAt + 1]) : null;
    const rest = parts.slice(msgAt + 2);
    if (method === 'GET' && !id) {
      const conv = opts.filter?.match(/conversationId eq '((?:[^']|'')+)'/)?.[1]?.replace(/''/g, "'");
      const rows = conv ? await messageRows('conversation', conv) : [];
      return { value: [...rows.map(asMessage), ...[...store.drafts.values()].filter((d) => conv && d.conversationId === conv)] };
    }
    if (method === 'POST' && !id) { const d = { ...(body as object), id: newId('dev-draft'), isDraft: true, webLink: null }; store.drafts.set(d.id, d); return d; }
    if (!id) return method === 'GET' ? { value: [] } : { id: newId('dev-folder'), displayName: (body as { displayName?: string })?.displayName ?? '' };
    if (rest[0] === 'attachments') {
      if (method !== 'GET') {
        const d = store.drafts.get(id);
        const name = (body as { name?: string } | null)?.name;
        if (d && name) d.__attachments = [...(Array.isArray(d.__attachments) ? d.__attachments : []), name];
        return { id: newId('dev-attachment') };
      }
      if (!rest[1]) return { value: attachmentsOf(id, true) };
      const a = attachmentsOf(id, true).find((x) => x.id === decodeURIComponent(rest[1]));
      if (!a) throw notFound('That attachment');
      return rest[2] === '$value' ? Buffer.from(a.contentBytes!, 'base64') : a;
    }
    if (method === 'POST' && /^(createReply|createReplyAll|createForward)$/.test(rest[0] ?? '')) {
      const orig = store.drafts.get(id) ?? (await messageRows('id', id)).map(asMessage)[0];
      if (!orig) throw notFound('That email');
      const d = { ...orig, id: newId('dev-draft'), subject: `${rest[0] === 'createForward' ? 'FW' : 'RE'}: ${orig.subject ?? ''}`, isDraft: true, body: { contentType: 'html', content: '' } };
      store.drafts.set(d.id, d);
      return d;
    }
    if (method === 'POST' && rest[0] === 'send') {
      const d = store.drafts.get(id);
      if (!d) throw notFound('That draft');
      store.drafts.delete(id);
      store.sent.push({ to: d.toRecipients, subject: d.subject, at: new Date().toISOString() });
      console.log(`[dev mailbox] sent (not delivered): "${String(d.subject ?? '')}"`);
      await keepSent(userId, d);
      return undefined;
    }
    if (method === 'POST' && (rest[0] === 'move' || rest[0] === 'copy')) return { id };
    if (method === 'GET') {
      const draft = store.drafts.get(id);
      if (draft) return draft;
      const row = (await messageRows('id', id))[0];
      if (!row) throw notFound('That email');
      return asMessage(row);
    }
    if (method === 'PATCH') { const d = store.drafts.get(id); if (d) { Object.assign(d, body); return d; } return { id, ...(body as object) }; }
    if (method === 'DELETE') { store.drafts.delete(id); return undefined; }
    return { id };
  }

  // OneDrive: files kept in memory by path and id.
  if (parts[0] === 'me' && parts[1] === 'drive') {
    const byPath = path.match(/root:\/(.+?)(?::\/(content|children))?:?$/);
    const filePath = byPath ? decodeURIComponent(byPath[1]).replace(/:$/, '') : null;
    const itemId = parts[2] === 'items' ? parts[3] : null;
    const file = filePath ? store.files.get(filePath) : itemId ? [...store.files.values()].find((f) => f.id === itemId) : undefined;
    const meta = (f: { id: string; name: string; bytes: Buffer }) => ({ id: f.id, name: f.name, size: f.bytes.length, webUrl: null, file: {} });
    if (method === 'PUT' && filePath) {
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body instanceof ArrayBuffer ? new Uint8Array(body) : String(body ?? ''));
      const f = { id: store.files.get(filePath)?.id ?? newId('dev-item'), name: filePath.split('/').pop() ?? filePath, bytes };
      store.files.set(filePath, f);
      return meta(f);
    }
    if (method === 'DELETE') { if (!file) throw notFound('That file'); for (const [k, v] of store.files) if (v.id === file.id) store.files.delete(k); return undefined; }
    if (method === 'GET' && /\/children$/.test(path)) return { value: [...store.files.entries()].filter(([k]) => filePath && k.startsWith(`${filePath}/`)).map(([, f]) => meta(f)) };
    if (method === 'GET' && /content$/.test(path)) { if (!file) throw notFound('That file'); return file.bytes; }
    if (method === 'GET') { if (file) return meta(file); if (filePath && [...store.files.keys()].some((k) => k.startsWith(`${filePath}/`))) return { id: newId('dev-folder'), name: filePath, folder: {} }; throw notFound('That file'); }
    if (method === 'POST' || method === 'PATCH') return { id: newId('dev-folder'), name: (body as { name?: string })?.name ?? '', folder: {} };
    return undefined;
  }

  // Everything else (categories, subscriptions, To Do, Teams): accepted, nothing kept.
  return method === 'GET' ? { value: [] } : method === 'DELETE' ? undefined : { id: newId('dev'), ...(body && typeof body === 'object' ? body : {}) };
}

/** A Graph client over the stand-in mailbox: the request builder answers every chained call graph.ts uses. */
export function devMailboxClient(userId: string | null = null): Client {
  const request = (path: string) => {
    const opts = { filter: null as string | null };
    const run = (method: string, body?: unknown) => handle(method, path, opts, body, userId);
    const self: Record<string, unknown> = {
      get: () => run('GET'), post: (b: unknown) => run('POST', b), patch: (b: unknown) => run('PATCH', b), put: (b: unknown) => run('PUT', b),
      delete: () => run('DELETE'), del: () => run('DELETE'),
      getStream: async () => { const r = await run('GET'); const { Readable } = await import('node:stream'); return Readable.from([Buffer.isBuffer(r) ? r : Buffer.from(String(r ?? ''))]); },
      filter: (f: string) => { opts.filter = f; return builder; },
    };
    // select, expand, top, orderby, header, responseType, query, search, count, skip, version: chained and ignored.
    const builder: unknown = new Proxy(self, { get: (t, k: string) => (k in t ? t[k] : () => builder) });
    return builder;
  };
  return { api: (path: string) => request(path) } as unknown as Client;
}
