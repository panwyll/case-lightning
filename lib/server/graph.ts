/**
 * Microsoft Graph access for the signed-in user (delegated). Everything the
 * product touches on the user side lives here: reading the current Outlook
 * thread, creating draft-only replies, and the per-case OneDrive folder. No send
 * endpoint exists by design.
 */
import { noEmDash } from './text';
import { openToken, sealToken } from './crypto';
import { isStandInEmail, realEmail } from '../contact-email';
import { Client, GraphError, ResponseType } from '@microsoft/microsoft-graph-client';
import { queryOne, query } from './db';
import { tenantSelfAddresses } from './matching';
import { refreshAccessToken } from './oauth';
import { config } from './config';
import { devMailboxClient, devMailboxOn } from './dev-mailbox';

/** Said wherever a mailbox is needed and none is connected: what is wrong and what to do. Matched by MAILBOX_NOT_CONNECTED. */
export const MAILBOX_NOT_CONNECTED_MESSAGE = 'Your Microsoft 365 mailbox is not connected. Connect it from the Email page (Connect Microsoft 365), then try again.';

interface UserTokenRow {
  id: string;
  graph_access_token: string | null;
  graph_refresh_token: string | null;
  token_expires_at: string | null;
}

async function ensureAccessToken(userId: string): Promise<string> {
  const row = await queryOne<UserTokenRow>(
    `select id, graph_access_token, graph_refresh_token, token_expires_at from app_user where id = $1`,
    [userId]
  );
  if (row) { row.graph_access_token = openToken(row.graph_access_token); row.graph_refresh_token = openToken(row.graph_refresh_token); }
  if (!row || !row.graph_access_token) {
    throw new Error(MAILBOX_NOT_CONNECTED_MESSAGE);
  }

  const expires = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
  if (Date.now() + 60_000 < expires) {
    return row.graph_access_token;
  }
  if (!row.graph_refresh_token) {
    throw new Error('Refresh token missing; reconnect required');
  }

  const refreshed = await refreshAccessToken(row.graph_refresh_token);
  const newExpires = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
  await query(
    `update app_user set graph_access_token = $1, graph_refresh_token = $2, token_expires_at = $3 where id = $4`,
    [sealToken(refreshed.access_token), sealToken(refreshed.refresh_token ?? row.graph_refresh_token), newExpires, userId]
  );
  return refreshed.access_token;
}

export async function graphClientForUser(userId: string): Promise<Client> {
  // Local development without a connected mailbox: the stand-in mailbox (dev-mailbox.ts) answers instead.
  if (devMailboxOn() && !(await queryOne<{ t: string | null }>(`select graph_access_token as t from app_user where id = $1`, [userId]))?.t) return devMailboxClient(userId);
  const token = await ensureAccessToken(userId);
  return Client.init({ authProvider: (done) => done(null, token) });
}

function encodePath(p: string): string {
  if (p.includes('..')) throw new Error('Invalid path');
  return p.split('/').map(encodeURIComponent).join('/');
}

/**
 * Turn a thrown Graph error into a human-readable message. The SDK's GraphError
 * leaves `.message` EMPTY when Graph replies with a body-less error (e.g. a bare
 * `401` with `Content-Length: 0`, which is exactly what mailbox endpoints return
 * for an account with no accessible Exchange mailbox). Without this, such
 * failures surface to the user as a blank string. We fall back to the HTTP
 * status (and `code`/`body` when present) so the cause is never invisible.
 */
export function describeGraphError(error: unknown): string {
  if (error instanceof GraphError) {
    const detail = error.message || (typeof error.body === 'string' ? error.body : '') || error.code || '';
    const status = error.statusCode && error.statusCode > 0 ? ` (HTTP ${error.statusCode})` : '';
    if (error.statusCode === 401) {
      return `Microsoft Graph denied access to the mailbox${status}. This account has no Graph-readable Outlook/Exchange mailbox. Onboarding needs a licensed mailbox it can read.`;
    }
    // OneDrive/SharePoint provisioning (the matter folder) fails when
    // the tenant has no SharePoint Online licence — Graph returns a 400 whose body
    // says "Tenant does not have a SPO license." Give the same actionable hint.
    if (/SPO license|SharePoint/i.test(detail)) {
      return `Couldn't provision the case's OneDrive folder${status}. This account's tenant has no SharePoint Online / OneDrive licence, which CaseLightning needs to store case files.`;
    }
    return `Microsoft Graph request failed${status}${detail ? `: ${detail}` : '.'}`;
  }
  if (error instanceof Error) return error.message || error.name || 'Unknown error';
  return String(error) || 'Unknown error';
}

// ── Mail ──────────────────────────────────────────────────────────────────

export async function listThreadMessages(
  userId: string,
  conversationId: string,
  opts?: { textBodies?: boolean }
): Promise<any[]> {
  const client = await graphClientForUser(userId);
  // Graph rejects $filter on conversationId combined with $orderby on a different
  // property ("The restriction or sort order is too complex"), so fetch filtered
  // and sort chronologically in memory instead.
  let req = client
    .api('/me/messages')
    .filter(`conversationId eq '${conversationId.replace(/'/g, "''")}'`)
    .select(
      'id,subject,body,from,toRecipients,ccRecipients,sentDateTime,receivedDateTime,conversationId,internetMessageId,categories,hasAttachments' +
        (opts?.textBodies ? ',webLink' : '')
    )
    .top(200);
  // Plain-text bodies for surfaces that render the message (the web app's Emails tab):
  // Graph converts HTML server-side, so no third-party HTML ever reaches our DOM.
  if (opts?.textBodies) req = req.header('Prefer', 'outlook.body-content-type="text"');
  const result = await req.get();
  const messages = (result.value ?? []) as any[];
  return messages.sort((a, b) => {
    const ta = new Date(a.receivedDateTime ?? a.sentDateTime ?? 0).getTime();
    const tb = new Date(b.receivedDateTime ?? b.sentDateTime ?? 0).getTime();
    return ta - tb;
  });
}

/**
 * One page of the user's mail at or after `sinceIso` (null = no lower bound),
 * spanning all folders so we capture both received and sent mail (counterparties
 * live in sent items). Pass back the returned `nextLink` to fetch the next page.
 * Light projection only — used to discover existing cases during onboarding.
 */
export async function listMailSince(
  userId: string,
  sinceIso: string | null,
  nextLink?: string | null,
  top = 100
): Promise<{ messages: any[]; nextLink: string | null }> {
  const client = await graphClientForUser(userId);
  let result: any;
  try {
    if (nextLink) {
      result = await client.api(nextLink).get();
    } else {
      let req = client
        .api('/me/messages')
        .select('id,subject,from,toRecipients,ccRecipients,conversationId,receivedDateTime,bodyPreview,hasAttachments')
        .top(top)
        .orderby('receivedDateTime desc');
      // `sinceIso` may arrive as a Date (pg parses timestamptz columns into Date
      // objects) — coerce to strict ISO 8601, which is what the OData filter needs.
      if (sinceIso) req = req.filter(`receivedDateTime ge ${new Date(sinceIso).toISOString()}`);
      result = await req.get();
    }
  } catch (error) {
    // Mailbox endpoints answer with a body-less 401 for accounts that have no
    // accessible Exchange mailbox (guest/unlicensed tenants). Re-throw with a
    // legible message so callers don't store/show an empty error string.
    throw new Error(describeGraphError(error));
  }
  return { messages: result.value ?? [], nextLink: result['@odata.nextLink'] ?? null };
}

/**
 * One page of a folder (Sent Items or the Inbox) between two times, for the workload baseline
 * (docs/workload-baseline.md). `uniqueBody` is only the part each message added, so a quoted
 * thread below a reply is never counted as written; it is read for classifying and not kept.
 * `createdDateTime` on a sent message is when its draft was started.
 */
export async function listFolderWindow(
  userId: string,
  folder: 'sentitems' | 'inbox',
  sinceIso: string,
  untilIso: string,
  nextLink?: string | null,
  top = 50
): Promise<{ messages: any[]; nextLink: string | null }> {
  const client = await graphClientForUser(userId);
  try {
    // With CONVEYi's own stamp where the mailbox will give it (so its email is set aside), else without.
    const page = (withOrigin: boolean) => {
      const q = client
        .api(`/me/mailFolders('${folder}')/messages`)
        .header('Prefer', 'outlook.body-content-type="text"')
        .select('id,subject,from,toRecipients,ccRecipients,conversationId,createdDateTime,sentDateTime,receivedDateTime,hasAttachments,isDraft,uniqueBody')
        .filter(`receivedDateTime ge ${new Date(sinceIso).toISOString()} and receivedDateTime lt ${new Date(untilIso).toISOString()}`)
        .orderby('receivedDateTime desc')
        .top(top);
      return (withOrigin ? q.expand(ORIGIN_EXPAND) : q).get();
    };
    const result: any = nextLink
      ? await client.api(nextLink).header('Prefer', 'outlook.body-content-type="text"').get()
      : await page(true).catch(() => page(false));
    return { messages: result.value ?? [], nextLink: result['@odata.nextLink'] ?? null };
  } catch (error) {
    throw new Error(describeGraphError(error));
  }
}

/** One message as its writer sees it, for checking its category: who, when, what this message added, and a link to open it in Outlook. */
export async function getMessageForCheck(userId: string, messageId: string): Promise<{ subject: string; people: string; sentAt: string | null; text: string; webLink: string | null } | null> {
  const client = await graphClientForUser(userId);
  try {
    const m: any = await client
      .api(`/me/messages/${encodeURIComponent(messageId)}`)
      .header('Prefer', 'outlook.body-content-type="text"')
      .select('subject,from,toRecipients,ccRecipients,sentDateTime,receivedDateTime,uniqueBody,webLink')
      .get();
    const who = (xs: any[] | undefined) => (xs ?? []).map((r) => r.emailAddress?.name || r.emailAddress?.address).filter(Boolean).join(', ');
    return { subject: m.subject ?? '', people: who([...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])]) || who([m.from]), sentAt: m.sentDateTime ?? m.receivedDateTime ?? null, text: (m.uniqueBody?.content ?? '').trim(), webLink: m.webLink ?? null };
  } catch (error) {
    const msg = describeGraphError(error);
    if (/not ?found|ErrorItemNotFound|404/i.test(msg)) return null;
    throw new Error(msg);
  }
}

/**
 * One page of the user's INBOX, newest first — the web portal's mail list.
 *
 * Deliberately a light projection (no bodies): the list renders from cached assist
 * results, and the body is only fetched when a message is actually opened. Pass the
 * returned `nextLink` back to page. Graph hands back REST ids here, so they feed our
 * other helpers (and the /assist route) directly — no EWS conversion, unlike the
 * add-in path.
 */
export async function listInboxMessages(
  userId: string,
  opts?: { top?: number; nextLink?: string | null; search?: string | null; withBody?: boolean; /** Received in [after, before): one stretch of the inbox's history. */ window?: { after: string; before: string } | null }
): Promise<{ messages: any[]; nextLink: string | null }> {
  const client = await graphClientForUser(userId);
  // `withBody` adds the whole body as plain text (Graph converts it), for matching on more
  // than the 255-character preview, and the headers and Reply-To, for the sender checks
  // (mail/sender-check.ts). The caller keeps all of it server-side.
  const base = 'id,subject,from,toRecipients,receivedDateTime,bodyPreview,conversationId,hasAttachments,isRead,categories,webLink';
  const textBody = (r: any) => (opts?.withBody ? r.header('Prefer', 'outlook.body-content-type="text"') : r);
  const read = async (select: string) => {
    if (opts?.nextLink) {
      const page = await textBody(client.api(opts.nextLink)).get();
      return { messages: page.value ?? [], nextLink: page['@odata.nextLink'] ?? null };
    }
    let req = textBody(client.api("/me/mailFolders('inbox')/messages").select(select).top(opts?.top ?? 40));
    // $search and $orderby are mutually exclusive in Graph — search returns by relevance.
    if (opts?.search) req = req.search(`"${opts.search.replace(/"/g, '')}"`);
    else {
      // A filter and an order on the same property is one Graph accepts.
      if (opts?.window) req = req.filter(`receivedDateTime ge ${new Date(opts.window.after).toISOString()} and receivedDateTime lt ${new Date(opts.window.before).toISOString()}`);
      req = req.orderby('receivedDateTime desc');
    }
    const page = await req.get();
    return { messages: page.value ?? [], nextLink: page['@odata.nextLink'] ?? null };
  };
  try {
    if (!opts?.withBody) return await read(base);
    try {
      return await read(`${base},body,replyTo,internetMessageHeaders`);
    } catch {
      // A mailbox that will not list headers still gets its queue; the senders then read
      // as unverified rather than checked.
      return await read(`${base},body,replyTo`);
    }
  } catch (error) {
    // Same body-less 401 case as listMailSince: no accessible Exchange mailbox.
    throw new Error(describeGraphError(error));
  }
}

export async function listMessageAttachments(userId: string, messageId: string): Promise<any[]> {
  const client = await graphClientForUser(userId);
  const result = await client.api(`/me/messages/${messageId}/attachments`).get();
  const list: any[] = result.value ?? [];
  // A large file comes back in the list without its bytes: fetch those one at a time, raw,
  // so a 12 MB survey is filed like a one-page letter instead of being skipped.
  for (const a of list) {
    // An email attached inside the email: its raw MIME, so the files inside it can be filed too.
    if (a['@odata.type'] === '#microsoft.graph.itemAttachment' && a.id) {
      try {
        const raw = await client.api(`/me/messages/${messageId}/attachments/${a.id}/$value`).responseType(ResponseType.ARRAYBUFFER).get();
        if (raw) { a.contentBytes = Buffer.from(raw as ArrayBuffer).toString('base64'); a.contentType = 'message/rfc822'; }
      } catch (e) {
        a.fetchError = (e as Error).message;
      }
      continue;
    }
    if (a.contentBytes || a['@odata.type'] !== '#microsoft.graph.fileAttachment' || !a.id) continue;
    try {
      const raw = await client.api(`/me/messages/${messageId}/attachments/${a.id}/$value`).responseType(ResponseType.ARRAYBUFFER).get();
      if (raw) a.contentBytes = Buffer.from(raw as ArrayBuffer).toString('base64');
    } catch (e) {
      a.fetchError = (e as Error).message;
    }
  }
  return list;
}

/** Attachment metadata only (no bytes) — used to list reviewable files cheaply. */
export async function listMessageAttachmentsMeta(userId: string, messageId: string): Promise<any[]> {
  const client = await graphClientForUser(userId);
  const result = await client
    .api(`/me/messages/${messageId}/attachments`)
    .select('id,name,contentType,size,isInline')
    .get();
  return (result.value ?? []).filter((a: any) => !a.isInline);
}

/** Who sent the message with this Internet Message-ID, if it is in this mailbox (any folder); null when it is not. */
export async function senderOfMessageId(userId: string, internetMessageId: string): Promise<string | null> {
  const client = await graphClientForUser(userId);
  const id = internetMessageId.replace(/'/g, "''");
  const r = await client.api('/me/messages').filter(`internetMessageId eq '${id}'`).select('from').top(1).get();
  const m = (r.value ?? [])[0];
  return m ? String(m.from?.emailAddress?.address ?? '').toLowerCase() || null : null;
}

/** A single attachment WITH its bytes (contentBytes, base64) for review. */
export async function getMessageAttachment(userId: string, messageId: string, attachmentId: string): Promise<any> {
  const client = await graphClientForUser(userId);
  return client.api(`/me/messages/${messageId}/attachments/${attachmentId}`).get();
}

/** Download the raw bytes of a OneDrive item (a doc already saved to the matter). */
export async function downloadDriveItem(userId: string, itemId: string): Promise<Buffer> {
  const client = await graphClientForUser(userId);
  const stream = await client.api(`/me/drive/items/${itemId}/content`).getStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function getMessage(userId: string, messageId: string): Promise<any> {
  const client = await graphClientForUser(userId);
  // uniqueBody is the part of a reply that is new in this message: the quoted history is left out by Exchange itself.
  const base = 'id,subject,body,uniqueBody,bodyPreview,from,toRecipients,ccRecipients,createdDateTime,sentDateTime,receivedDateTime,internetMessageId,conversationId,hasAttachments,replyTo,webLink';
  // The headers carry the sender-authentication verdict (mail/sender-check.ts). A mailbox
  // that will not return them still gets its message; the sender then reads as unverified.
  try {
    return await client.api(`/me/messages/${messageId}`).select(`${base},internetMessageHeaders`).expand(ORIGIN_EXPAND).get();
  } catch {
    return client.api(`/me/messages/${messageId}`).select(base).expand(ORIGIN_EXPAND).get().catch(() => client.api(`/me/messages/${messageId}`).select(base).get());
  }
}

/**
 * Creates a draft REPLY in Outlook (via Graph createReply, so it threads with the
 * original conversation and pre-fills the right recipients) and patches in our
 * drafted body. Never sends.
 *
 * We deliberately keep Outlook's native "RE: …" subject — overwriting it with a
 * fresh subject makes Outlook treat the draft as a brand-new email rather than a
 * reply. We only append the matter's case-ref token (for matching) when given.
 */
/**
 * Send an EXISTING draft from the user's mailbox — the human has reviewed it in the
 * web app and clicked Send. Refuses anything that isn't a draft, so a stale id can
 * never re-send a live message.
 */
export async function sendDraftMessage(userId: string, messageId: string): Promise<{ subject: string | null }> {
  const client = await graphClientForUser(userId);
  const msg = await client.api(`/me/messages/${messageId}`).select('isDraft,subject').get();
  if (!msg?.isDraft) throw new Error('That message is no longer a draft. It may already have been sent.');
  await client.api(`/me/messages/${messageId}/send`).post({});
  return { subject: msg.subject ?? null };
}

/**
 * A hidden Outlook property on every message CONVEYi writes in someone's mailbox, so its own email is never counted as
 * the person's work (epa/live.ts): 'sent' when CONVEYi sent it, 'draft' when it wrote a draft a person may send.
 */
export const CONVEYI_ORIGIN = 'String {6F2C9A41-3B7D-4E58-9C1A-2D5E8B7F0C34} Name ConveyiOrigin';
const stamp = (value: 'sent' | 'draft') => ({ singleValueExtendedProperties: [{ id: CONVEYI_ORIGIN, value }] });
/** Expand that reads the stamp back with a message. */
export const ORIGIN_EXPAND = `singleValueExtendedProperties($filter=id eq '${CONVEYI_ORIGIN}')`;
/** Whether CONVEYi wrote this message: sent it, wrote the draft a person sent, or neither. */
export function conveyiOrigin(m: any): 'sent' | 'draft' | null {
  const v = ((m?.singleValueExtendedProperties ?? []) as Array<{ id?: string; value?: string }>).find((p) => String(p.id ?? '').toLowerCase().endsWith('name conveyiorigin'))?.value;
  return v === 'sent' || v === 'draft' ? v : null;
}

export async function createReplyDraft(
  userId: string,
  messageId: string,
  bodyHtml: string,
  opts: { appendToken?: string; skipBodyIfExists?: boolean } = {}
): Promise<{ id: string; subject: string; webLink: string | null; reused: boolean }> {
  const client = await graphClientForUser(userId);

  // Reuse an existing reply draft in this conversation rather than piling up a new
  // draft every time the user re-runs the reply action. We only adopt a draft whose
  // subject is a reply ("RE: …") so we never clobber a forward/new-message draft.
  let draft: { id: string; subject?: string; webLink?: string | null } | null = null;
  let src: any = null;
  try {
    src = await client.api(`/me/messages/${messageId}`).select('conversationId,from,toRecipients,ccRecipients').get();
    const conversationId: string | undefined = src?.conversationId;
    if (conversationId) {
      const res = await client
        .api('/me/messages')
        .filter(`conversationId eq '${conversationId.replace(/'/g, "''")}'`)
        .select('id,subject,isDraft,webLink,createdDateTime')
        .top(50)
        .get();
      const time = (m: any) => new Date(m.createdDateTime ?? 0).getTime();
      draft =
        ((res.value ?? []) as any[])
          .filter((m) => m.isDraft && /^\s*re\s*:/i.test(m.subject ?? ''))
          .sort((a, b) => time(b) - time(a))[0] ?? null;
    }
  } catch {
    // Best-effort dedup — fall through to creating a fresh reply.
  }

  // A reply draft already exists and the caller only wants one to EXIST (the auto
  // draft-on-open) — leave it, and any edits the user made, untouched. Don't rewrite,
  // don't claim we generated anything.
  if (draft && opts.skipBodyIfExists) {
    return { id: draft.id, subject: draft.subject ?? '', webLink: draft.webLink ?? null, reused: true };
  }

  const reply = draft ?? (await client.api(`/me/messages/${messageId}/createReply`).post({ comment: '' }));
  // A draft made through Graph gets no Outlook signature: the app's own goes under the words (once).
  let signed = bodyHtml;
  try {
    const t = await queryOne<{ tenant_id: string }>(`select tenant_id from app_user where id = $1`, [userId]);
    if (t && !bodyHtml.includes('data-conveyi-signature')) {
      const { signatureFor } = await import('./signature');
      const sig = await signatureFor(t.tenant_id, userId);
      if (sig.text) signed = `${bodyHtml}<div data-conveyi-signature="1">${sig.html}</div>`;
    }
  } catch { /* the words go without a signature rather than not at all */ }
  const updateBody: Record<string, unknown> = {
    body: { contentType: 'HTML', content: noEmDash(signed) },
    ...stamp('draft'),
  };

  // Recipient safety net: Graph's createReply addresses the reply to the SENDER of the source
  // message. For a chase, the source is our OWN last outbound email — so the reply would be
  // addressed straight back to us (emailing ourselves). If the source was sent by this mailbox,
  // redirect the reply to the original recipients (the people we actually need to chase).
  try {
    const owner = await queryOne<{ tenant_id: string }>(`select tenant_id from app_user where id = $1`, [userId]);
    const self = owner ? await tenantSelfAddresses(owner.tenant_id) : null;
    const dom = (a: string) => (a.includes('@') ? a.split('@')[1] : '');
    const isSelf = (a: string) => !!a && !!self && (self.emails.has(a) || self.domains.has(dom(a)));
    const fromAddr = String(src?.from?.emailAddress?.address ?? '').toLowerCase();
    if (self && isSelf(fromAddr)) {
      const notSelf = (arr: any[]) =>
        (arr ?? []).filter((r: any) => !isSelf(String(r?.emailAddress?.address ?? '').toLowerCase()));
      const to = notSelf(src?.toRecipients);
      const cc = notSelf(src?.ccRecipients);
      if (to.length) updateBody.toRecipients = to;
      if (cc.length) updateBody.ccRecipients = cc;
    }
  } catch {
    /* best-effort recipient correction — never block the draft */
  }
  let subject: string = reply.subject ?? '';
  if (opts.appendToken && !subject.includes(`[#${opts.appendToken}]`)) {
    subject = `${subject} [#${opts.appendToken}]`;
    updateBody.subject = subject;
  }
  await client.api(`/me/messages/${reply.id}`).patch(updateBody);
  return { id: reply.id, subject, webLink: reply.webLink ?? null, reused: Boolean(draft) };
}

/** Add a file as an attachment to a message; uses an upload session for >3 MB. */
const ATTACH_SIMPLE_MAX = 3 * 1024 * 1024;
export async function addAttachmentToMessage(
  userId: string,
  messageId: string,
  name: string,
  bytes: Buffer,
  contentType?: string
): Promise<void> {
  const client = await graphClientForUser(userId);
  const ct = contentType || 'application/octet-stream';
  if (bytes.length <= ATTACH_SIMPLE_MAX) {
    await client.api(`/me/messages/${messageId}/attachments`).post({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name,
      contentBytes: bytes.toString('base64'),
      contentType: ct,
    });
    return;
  }
  // Large attachment → chunked upload session.
  const session = await client.api(`/me/messages/${messageId}/attachments/createUploadSession`).post({
    AttachmentItem: { attachmentType: 'file', name, size: bytes.length, contentType: ct },
  });
  const uploadUrl = session.uploadUrl as string;
  const CHUNK = 4 * 1024 * 1024;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, bytes.length);
    const slice = bytes.subarray(start, end);
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${start}-${end - 1}/${bytes.length}` },
      body: new Uint8Array(slice),
    });
    if (!res.ok && res.status !== 200 && res.status !== 201) {
      throw new Error(`Attachment upload failed (HTTP ${res.status}).`);
    }
  }
}

/**
 * Attach a OneDrive file to a reply on a thread. If a draft reply already exists
 * in the conversation it's reused; otherwise a reply is created to the most recent
 * message. Returns the draft's webLink and whether an existing draft was reused.
 */
export async function attachFileToThreadReply(
  userId: string,
  conversationId: string,
  fileItemId: string,
  fileName: string,
  contentType?: string | null
): Promise<{ webLink: string | null; reused: boolean }> {
  const client = await graphClientForUser(userId);
  const res = await client
    .api('/me/messages')
    .filter(`conversationId eq '${conversationId.replace(/'/g, "''")}'`)
    .select('id,isDraft,receivedDateTime,sentDateTime,webLink')
    .top(200)
    .get();
  const msgs = (res.value ?? []) as any[];
  const time = (m: any) => new Date(m.receivedDateTime ?? m.sentDateTime ?? 0).getTime();
  const draft = msgs.filter((m) => m.isDraft).sort((a, b) => time(b) - time(a))[0];
  const latest = msgs.filter((m) => !m.isDraft).sort((a, b) => time(b) - time(a))[0];

  let draftId: string;
  let webLink: string | null;
  let reused = false;
  if (draft) {
    draftId = draft.id;
    webLink = draft.webLink ?? null;
    reused = true;
  } else {
    if (!latest) throw new Error('There’s no email in this thread to reply to.');
    const created = await client.api(`/me/messages/${latest.id}/createReply`).post({ comment: '' });
    draftId = created.id;
    webLink = created.webLink ?? null;
  }

  const bytes = await downloadDriveItem(userId, fileItemId);
  await addAttachmentToMessage(userId, draftId, fileName, bytes, contentType ?? undefined);
  return { webLink, reused };
}

/**
 * Creates a draft FORWARD of a message to a colleague (via Graph createForward, so
 * the original thread is carried along) with an optional instruction comment.
 * Used by Delegate. Never sends.
 */
export async function createForwardDraft(
  userId: string,
  messageId: string,
  toEmail: string,
  comment = ''
): Promise<{ id: string; subject: string; webLink: string | null }> {
  const client = await graphClientForUser(userId);
  const draft = await client.api(`/me/messages/${messageId}/createForward`).post({
    comment,
    toRecipients: [{ emailAddress: { address: toEmail } }],
  });
  await client.api(`/me/messages/${draft.id}`).patch(stamp('draft')).catch(() => {});
  return { id: draft.id, subject: draft.subject ?? '', webLink: draft.webLink ?? null };
}

/** Creates a standalone draft email (not a reply) — draft-only, never sent. */
export async function createDraftMessage(
  userId: string,
  subject: string,
  bodyHtml: string,
  toRecipients: string[] = []
): Promise<any> {
  const client = await graphClientForUser(userId);
  return client.api('/me/messages').post({
    subject: noEmDash(subject, ': '),
    body: { contentType: 'HTML', content: noEmDash(bodyHtml) },
    toRecipients: toRecipients.filter((a) => realEmail(a)).map((address) => ({ emailAddress: { address } })),
    ...stamp('draft'),
  });
}

/** The last check before Outlook: a contact with no address on file is never written to (contact-email.ts). */
function assertSendable(to: string | string[]): void {
  if ((Array.isArray(to) ? to : [to]).some((a) => isStandInEmail(a))) throw new Error('No email address on file for this contact. Add it to the case contacts, then try again.');
}

export async function setMessageCategory(userId: string, messageId: string, category: string): Promise<void> {
  const client = await graphClientForUser(userId);
  await client.api(`/me/messages/${messageId}`).patch({ categories: [category] });
}

/** Send an email immediately on the user's behalf (no draft). Used for team invites. */
/**
 * Send from the user's mailbox in a way we can find afterwards: create the draft (Graph assigns
 * the Internet Message-ID at that point), send it, and hand back that id. Sent Items keeps it,
 * so the CRM write-back can fetch the exact message as it went.
 */
export async function sendMailTracked(userId: string, to: string | string[], subject: string, bodyHtml: string, attachments: Array<{ name: string; bytes: Buffer; contentType: string }> = []): Promise<{ internetMessageId: string | null }> {
  assertSendable(to);
  const client = await graphClientForUser(userId);
  const draft = await client.api('/me/messages').post({ subject: noEmDash(subject, ': '), body: { contentType: 'HTML', content: noEmDash(bodyHtml) }, toRecipients: (Array.isArray(to) ? to : [to]).map((address) => ({ emailAddress: { address } })), ...stamp('sent') });
  const id = String(draft?.id ?? '');
  for (const a of attachments) await addAttachmentToMessage(userId, id, a.name, a.bytes, a.contentType);
  let internetMessageId: string | null = draft?.internetMessageId ?? null;
  if (!internetMessageId && id) internetMessageId = (await client.api(`/me/messages/${id}`).select('internetMessageId').get().catch(() => null))?.internetMessageId ?? null;
  await client.api(`/me/messages/${id}/send`).post({});
  return { internetMessageId };
}

/** The sent message, by Internet Message-ID, as MIME (.eml) — what a CRM files as correspondence. */
export async function getSentMessageMime(userId: string, internetMessageId: string): Promise<{ bytes: Buffer; subject: string | null } | null> {
  const client = await graphClientForUser(userId);
  const found = await client.api('/me/messages').filter(`internetMessageId eq '${internetMessageId.replace(/'/g, "''")}'`).select('id,subject').top(1).get().catch(() => null);
  const m = found?.value?.[0];
  if (!m?.id) return null;
  const raw = await client.api(`/me/messages/${m.id}/$value`).responseType(ResponseType.ARRAYBUFFER).get().catch(() => null);
  if (!raw) return null;
  return { bytes: Buffer.from(raw as ArrayBuffer), subject: m.subject ?? null };
}

export async function sendMail(userId: string, to: string, subject: string, bodyHtml: string): Promise<void> {
  assertSendable(to);
  const client = await graphClientForUser(userId);
  await client.api('/me/sendMail').post({
    message: {
      subject: noEmDash(subject, ': '),
      body: { contentType: 'HTML', content: noEmDash(bodyHtml) },
      toRecipients: [{ emailAddress: { address: to } }],
      ...stamp('sent'),
    },
    saveToSentItems: true,
  });
}

/**
 * Sets (or refreshes) an Outlook follow-up flag with a due date on a message. Once set,
 * the message surfaces natively in Outlook's To-Do bar, the Flagged view and Microsoft
 * To-Do's "My Day" — the surfaces an add-in can't open itself but CAN populate. Used by
 * the chase sweep to nudge the user about a thread that's gone quiet. Best-effort.
 */
export async function setFollowUpFlag(userId: string, messageId: string, dueDate?: Date): Promise<void> {
  const client = await graphClientForUser(userId);
  const when = (dueDate ?? new Date()).toISOString().slice(0, 19);
  await client.api(`/me/messages/${messageId}`).patch({
    flag: {
      flagStatus: 'flagged',
      startDateTime: { dateTime: when, timeZone: 'UTC' },
      dueDateTime: { dateTime: when, timeZone: 'UTC' },
    },
  });
}

// ── Per-matter mail folders ──────────────────────────────────────────────────

/**
 * Ensures an Inbox subfolder with the given display name exists, returning its id.
 * Idempotent: reuses an existing child folder of the same name rather than making
 * a duplicate. Used to give each matter its own Inbox subfolder.
 */
export async function ensureInboxSubfolder(userId: string, displayName: string): Promise<string> {
  const client = await graphClientForUser(userId);
  // Looked up by name, not by paging: a fee earner with hundreds of case folders still finds theirs.
  const existing = await client
    .api(`/me/mailFolders/inbox/childFolders`)
    .filter(`displayName eq '${displayName.replace(/'/g, "''")}'`)
    .select('id,displayName')
    .get();
  const match = (existing.value ?? []).find((f: any) => f.displayName === displayName);
  if (match) return match.id;
  const created = await client.api(`/me/mailFolders/inbox/childFolders`).post({ displayName });
  return created.id;
}

/**
 * Moves a message into a folder. Returns the moved message's NEW id (Graph assigns
 * a fresh id on move). Categories travel with the message. Best-effort caller.
 */
export async function moveMessageToFolder(userId: string, messageId: string, destinationId: string): Promise<string> {
  const client = await graphClientForUser(userId);
  const moved = await client.api(`/me/messages/${messageId}/move`).post({ destinationId });
  return moved?.id ?? messageId;
}

// ── Outlook category tags ────────────────────────────────────────────────────

// A small palette of Graph category colour presets we cycle through.
const CATEGORY_COLORS = ['preset0', 'preset5', 'preset8', 'preset3', 'preset10', 'preset6'];

/**
 * Ensures a named Outlook category exists in the user's master list (coloured).
 * Pass an explicit Graph preset (e.g. 'preset0' = red) to pin the colour;
 * otherwise a stable colour is derived from the name so a given matter/label
 * always shows the same colour in the message list.
 */
export async function ensureMasterCategory(userId: string, displayName: string, color?: string): Promise<void> {
  const client = await graphClientForUser(userId);
  const chosen = color ?? CATEGORY_COLORS[Math.abs(hash(displayName)) % CATEGORY_COLORS.length];
  const findByName = async () =>
    ((await client.api('/me/outlook/masterCategories').get()).value ?? []).find(
      (c: any) => c.displayName === displayName
    );
  // Pin the colour on an existing category if it's drifted (e.g. it was created
  // colourless by Outlook auto-creating it on a message patch, or by an older build).
  const pin = async (cat: { id: string; color?: string }) => {
    if (cat.color !== chosen) await client.api(`/me/outlook/masterCategories/${cat.id}`).patch({ color: chosen });
  };
  try {
    const found = await findByName();
    if (found) {
      await pin(found);
      return;
    }
    try {
      await client.api('/me/outlook/masterCategories').post({ displayName, color: chosen });
    } catch {
      // Race: a concurrent triage (or Outlook auto-creating it from a message
      // patch) made the category first — usually colourless. Re-fetch and pin
      // the colour so it doesn't stay grey.
      const made = await findByName();
      if (made) await pin(made);
    }
  } catch {
    /* category APIs can fail on some mailbox types — tagging is best-effort */
  }
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** Adds categories to a message, merging with any already present (no clobber). */
export async function addMessageCategories(userId: string, messageId: string, toAdd: string[]): Promise<void> {
  const client = await graphClientForUser(userId);
  const msg = await client.api(`/me/messages/${messageId}`).select('categories').get();
  const merged = Array.from(new Set([...(msg.categories ?? []), ...toAdd]));
  await client.api(`/me/messages/${messageId}`).patch({ categories: merged });
}

// ── Change-notification subscriptions (auto-triage on arrival) ────────────────

// Mail folders we watch for change notifications. Inbox catches what arrives; sent
// items catches what the fee earner sends — which never lands in the inbox, so
// without this second subscription the firm's own outbound correspondence never
// reaches the shared case record in real time.
export const INBOX_RESOURCE = "/me/mailFolders('inbox')/messages";
export const SENTITEMS_RESOURCE = "/me/mailFolders('sentitems')/messages";

/**
 * The user's most recent SENT messages, full bodies — for learning their writing
 * voice. Sent Items only, newest first, plain-text bodies (Graph converts HTML).
 */
export async function listRecentSent(userId: string, top = 20): Promise<any[]> {
  const client = await graphClientForUser(userId);
  const res = await client
    .api("/me/mailFolders('sentitems')/messages")
    .select('subject,body,bodyPreview,toRecipients,sentDateTime')
    .top(top)
    .orderby('sentDateTime desc')
    .header('Prefer', 'outlook.body-content-type="text"')
    .get();
  return (res.value ?? []) as any[];
}

export async function createMailSubscription(
  userId: string,
  resource: string,
  notificationUrl: string,
  clientState: string,
  expiresAt: string
): Promise<{ id: string; resource: string; expirationDateTime: string }> {
  const client = await graphClientForUser(userId);
  return client.api('/subscriptions').post({
    changeType: 'created',
    notificationUrl,
    resource,
    expirationDateTime: expiresAt,
    clientState,
  });
}

/** @deprecated use createMailSubscription(userId, INBOX_RESOURCE, …) */
export async function createInboxSubscription(
  userId: string,
  notificationUrl: string,
  clientState: string,
  expiresAt: string
): Promise<{ id: string; resource: string; expirationDateTime: string }> {
  return createMailSubscription(userId, INBOX_RESOURCE, notificationUrl, clientState, expiresAt);
}

export async function renewSubscription(userId: string, subscriptionId: string, expiresAt: string): Promise<void> {
  const client = await graphClientForUser(userId);
  await client.api(`/subscriptions/${subscriptionId}`).patch({ expirationDateTime: expiresAt });
}

export async function deleteSubscription(userId: string, subscriptionId: string): Promise<void> {
  const client = await graphClientForUser(userId);
  await client.api(`/subscriptions/${subscriptionId}`).delete();
}

/**
 * Creates a reply draft, sets its body, and SENDS it. This is the only code path
 * that sends mail and is reachable ONLY through an enabled, risk-accepted SEND
 * auto-rule (and the tenant kill-switches) — never from the interactive flow.
 */
// NOTE: there is deliberately no "create and send immediately" helper. Every
// outbound email goes through scheduleSend → processDueSends so it lands in the
// one send queue with a cancellable grace window (see scheduledSend.ts).

// ── OneDrive (per-case knowledge base) ──────────────────────────────────────

/** Ensures the matter folder exists under the OneDrive root; returns the driveItem. */
export async function ensureMatterFolder(userId: string, folderPath: string): Promise<any> {
  const client = await graphClientForUser(userId);
  try {
    return await client.api(`/me/drive/root:/${encodePath(folderPath)}`).get();
  } catch {
    // Create the (possibly nested) folder under its parent.
    const parts = folderPath.split('/');
    const name = parts.pop()!;
    const parentPath = parts.join('/');
    const parentEndpoint = parentPath
      ? `/me/drive/root:/${encodePath(parentPath)}:/children`
      : '/me/drive/root/children';
    return client.api(parentEndpoint).post({
      name,
      folder: {},
      '@microsoft.graph.conflictBehavior': 'replace',
    });
  }
}

export async function uploadToMatterFolder(
  userId: string,
  folderPath: string,
  fileName: string,
  content: Buffer | ArrayBuffer
): Promise<any> {
  const client = await graphClientForUser(userId);
  const endpoint = `/me/drive/root:/${encodePath(`${folderPath}/${fileName}`)}:/content`;
  return client.api(endpoint).put(content);
}

/** Documents the app files for a matter live in a "Case Knowledge Base" subfolder so the
 *  matter root stays tidy (correspondence etc. sit at the top). */
export const CASE_KB_FOLDER = 'Case Knowledge Base';
export function matterKbPath(folderPath: string): string {
  return `${folderPath}/${CASE_KB_FOLDER}`;
}
/** Upload a file into the matter's Case Knowledge Base subfolder, creating it if missing. */
export async function uploadToMatterKb(userId: string, folderPath: string, fileName: string, content: Buffer | ArrayBuffer): Promise<any> {
  const kb = matterKbPath(folderPath);
  await ensureMatterFolder(userId, kb).catch(() => {});
  return uploadToMatterFolder(userId, kb, fileName, content);
}

/** Delete a OneDrive item by id (used to clean up a file mistakenly filed to the wrong matter). */
export async function deleteDriveItem(userId: string, itemId: string): Promise<void> {
  const client = await graphClientForUser(userId);
  await client.api(`/me/drive/items/${itemId}`).delete();
}

export async function listMatterFiles(userId: string, folderPath: string): Promise<any[]> {
  const client = await graphClientForUser(userId);
  const result = await client.api(`/me/drive/root:/${encodePath(folderPath)}:/children`).get();
  return result.value ?? [];
}

// ── OneDrive files ──────────────────────────────────────────────────────────

/** Uploads (creates or overwrites) a file at a OneDrive path; returns the driveItem. */
export async function putDriveFile(userId: string, path: string, content: Buffer): Promise<any> {
  const client = await graphClientForUser(userId);
  return client.api(`/me/drive/root:/${encodePath(path)}:/content`).put(content);
}

/** Gets a file's driveItem (incl. webUrl) by path, or null if it doesn't exist. */
export async function getDriveItemByPath(userId: string, path: string): Promise<any | null> {
  const client = await graphClientForUser(userId);
  try {
    return await client.api(`/me/drive/root:/${encodePath(path)}`).get();
  } catch {
    return null;
  }
}

/** Deletes a file by OneDrive path. Returns true if it existed and was removed. */
export async function deleteDriveItemByPath(userId: string, path: string): Promise<boolean> {
  const client = await graphClientForUser(userId);
  try {
    await client.api(`/me/drive/root:/${encodePath(path)}`).delete();
    return true;
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 404) return false;
    throw error;
  }
}

/** Downloads a file's bytes by OneDrive path, or null if it doesn't exist yet. */
export async function getDriveFileByPath(userId: string, path: string): Promise<Buffer | null> {
  const client = await graphClientForUser(userId);
  try {
    const stream = await client.api(`/me/drive/root:/${encodePath(path)}:/content`).getStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  } catch {
    return null; // not found yet (first build) or unreadable — caller treats as "no edits"
  }
}

// ── Microsoft To Do (the native-task sync spoke) ────────────────────────────
// Per-user personal mailbox surface; see docs/two-way-sync-design.md. All best-
// effort: no Tasks.ReadWrite consent → these throw/return null and the caller no-ops.

/** Find (or create) the user's "CONVEYi" To Do list; returns its id. */
export async function ensureTodoList(userId: string, name = 'CONVEYi'): Promise<string | null> {
  try {
    const client = await graphClientForUser(userId);
    const res = await client.api('/me/todo/lists').get();
    const found = ((res.value ?? []) as any[]).find((l) => l.displayName === name);
    if (found) return found.id as string;
    const created = await client.api('/me/todo/lists').post({ displayName: name });
    return (created?.id as string) ?? null;
  } catch {
    return null;
  }
}

const TODO_STATUS: Record<string, string> = { DONE: 'completed', IN_PROGRESS: 'inProgress', NOTED: 'notStarted', OPEN: 'notStarted' };

/** Create or update a To Do task; returns its id (null on failure). */
export async function upsertTodoTask(
  userId: string,
  listId: string,
  input: { title: string; status: string; due?: string | null },
  existingId?: string | null
): Promise<string | null> {
  try {
    const client = await graphClientForUser(userId);
    const body: any = { title: input.title, status: TODO_STATUS[input.status] ?? 'notStarted' };
    if (input.due) body.dueDateTime = { dateTime: `${input.due}T00:00:00.000`, timeZone: 'UTC' };
    if (existingId) {
      const r = await client.api(`/me/todo/lists/${listId}/tasks/${existingId}`).patch(body);
      return (r?.id as string) ?? existingId;
    }
    const r = await client.api(`/me/todo/lists/${listId}/tasks`).post(body);
    return (r?.id as string) ?? null;
  } catch {
    return null;
  }
}

/** Delta of a To Do list since `deltaLink` (full sync if none). Returns changed tasks + next deltaLink. */
export async function todoListDelta(
  userId: string,
  listId: string,
  deltaLink?: string | null
): Promise<{ tasks: any[]; deltaLink: string | null }> {
  const tasks: any[] = [];
  try {
    const client = await graphClientForUser(userId);
    let url = deltaLink || `/me/todo/lists/${listId}/tasks/delta`;
    for (let i = 0; i < 20; i++) {
      const res: any = await client.api(url).get();
      tasks.push(...((res.value ?? []) as any[]));
      if (res['@odata.nextLink']) {
        url = res['@odata.nextLink'];
        continue;
      }
      return { tasks, deltaLink: (res['@odata.deltaLink'] as string) ?? null };
    }
    return { tasks, deltaLink: null };
  } catch {
    return { tasks, deltaLink: null };
  }
}

// ── Teams ───────────────────────────────────────────────────────────────────

export async function postTeamsSummary(
  userId: string,
  teamId: string,
  channelId: string,
  html: string
): Promise<any> {
  const client = await graphClientForUser(userId);
  return client.api(`/teams/${teamId}/channels/${channelId}/messages`).post({
    body: { contentType: 'html', content: html },
  });
}


/**
 * Move every message of a conversation out of one folder into another in the mailbox owner's
 * Outlook (well-known names: 'inbox', 'archive'). Used so the inbox matches the Email tab:
 * mail filed to a case, or set aside, leaves the inbox; undoing puts it back. Returns how many moved.
 */
export async function moveConversation(userId: string, conversationId: string, from: string, to: string, opts: { markRead?: boolean } = {}): Promise<number> {
  const client = await graphClientForUser(userId);
  const safe = conversationId.replace(/'/g, "''");
  const res = await client.api(`/me/mailFolders/${/^[a-z]+$/.test(from) ? `('${from}')` : from}/messages`.replace('/(', '(')).filter(`conversationId eq '${safe}'`).select('id').top(50).get();
  let moved = 0;
  for (const m of (res.value ?? []) as Array<{ id: string }>) {
    try {
      // Filed means dealt with: it leaves the inbox read, so the unread count means what is still to do.
      if (opts.markRead) await client.api(`/me/messages/${m.id}`).patch({ isRead: true }).catch(() => {});
      await client.api(`/me/messages/${m.id}/move`).post({ destinationId: to });
      moved += 1;
    } catch (e) {
      console.warn('[graph] could not move a message', (e as Error).message);
    }
  }
  return moved;
}


/** Move a whole mail folder (a finished case's) into another, e.g. the Archive folder. */
export async function moveMailFolder(userId: string, folderId: string, destination: string): Promise<string> {
  const client = await graphClientForUser(userId);
  const moved = await client.api(`/me/mailFolders/${folderId}/move`).post({ destinationId: destination });
  return moved?.id ?? folderId;
}
