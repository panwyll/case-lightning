/**
 * The filing queue's storage (migration 081). Three writers, two readers.
 *
 * Writers: the Graph notification handler enqueues every inbound message it cannot file
 * on a trusted link; sweepInbox() pages the mailbox to fill the backlog and to catch what
 * a lapsed subscription missed; link-thread and not-a-case resolve rows by conversation.
 * Readers: readQueue() for the Email page, queueCounts() for the sidebar badge. Both are
 * plain table reads — no Graph call, no model call, no matching at read time.
 *
 * What a row carries is decided ONCE at enqueue: the sender check, the best case matches
 * (deterministic matching), and whether it is bulk mail. Case cards and the words
 * explaining a match are computed at read time because cases change under the queue.
 */
import { query, queryOne } from '../db';
import { getMessage, listInboxMessages } from '../graph';
import { isForwarded, matchMessage, type Candidate as MatchCandidate } from '../matching';
import { checkSender, type SenderCheck, type KnownParties } from './sender-check';
import { knownParties } from './known-parties';
import { bulkReason, readablePreview } from './bulk';

export interface QueueUser {
  userId: string;
  tenantId: string;
}

/** Rows a single read returns; the page asks for more with a cursor. */
export const QUEUE_PAGE = 50;
/** Inbox pages (of 25) the one-off backlog sweep will read — about a day and a half of a busy mailbox. */
const BACKLOG_PAGES = 12;

type GraphMessage = Record<string, any>;

function senderOf(m: GraphMessage, known: KnownParties): SenderCheck {
  return checkSender(
    {
      fromName: m.from?.emailAddress?.name ?? null,
      fromAddress: m.from?.emailAddress?.address ?? null,
      replyTo: (m.replyTo ?? []).map((r: { emailAddress?: { address?: string } }) => r.emailAddress?.address).filter(Boolean),
      headers: Array.isArray(m.internetMessageHeaders) ? m.internetMessageHeaders : null,
    },
    known
  );
}

/** Which conversations in a set are already on a case or set aside. */
async function alreadyHandled(tenantId: string, conversationIds: string[]): Promise<Set<string>> {
  if (!conversationIds.length) return new Set();
  const [filed, aside] = await Promise.all([
    query<{ graph_conversation_id: string }>(
      `select graph_conversation_id from email_thread where tenant_id = $1 and graph_conversation_id = any($2::text[])`,
      [tenantId, conversationIds]
    ).catch(() => []),
    query<{ graph_conversation_id: string }>(
      `select graph_conversation_id from email_not_filed where tenant_id = $1 and graph_conversation_id = any($2::text[])`,
      [tenantId, conversationIds]
    ).catch(() => []),
  ]);
  return new Set([...filed, ...aside].map((r) => r.graph_conversation_id));
}

/**
 * Put one inbound message on the queue. Idempotent on (tenant, message id). Pass the
 * triage's candidates and classification when you have them so the matching and the
 * "is this about a property at all" verdict are not recomputed.
 */
export async function enqueueMessage(
  user: QueueUser,
  m: GraphMessage,
  opts: { candidates?: MatchCandidate[]; sender?: SenderCheck; caseMail?: 'yes' | 'no' | null; caseMailWhat?: string | null; known?: KnownParties; /** Why it was not filed on its conversation's link: it is queued even though the conversation is on a case. */ held?: string | null } = {}
): Promise<boolean> {
  if (!m?.id) return false;
  const conversationId: string | null = m.conversationId ?? null;
  // A conversation already on a case is not queued again, unless this message was held back from it (a forward, another case named): then a person decides.
  if (conversationId && !opts.held && !isForwarded(m as never) && (await alreadyHandled(user.tenantId, [conversationId])).has(conversationId)) return false;

  const known = opts.known ?? (await knownParties(user.tenantId));
  const sender = opts.sender ?? senderOf(m, known);
  const fromAddress: string | null = m.from?.emailAddress?.address ?? null;
  const candidates =
    opts.candidates ??
    (await matchMessage(
      user.tenantId,
      {
        conversationId: m.conversationId,
        fromAddress: fromAddress ?? undefined,
        recipientAddresses: (m.toRecipients ?? []).map((r: { emailAddress?: { address?: string } }) => r.emailAddress?.address).filter(Boolean),
        subject: m.subject ?? '',
        bodyText: String(m.body?.content ?? m.bodyPreview ?? '').slice(0, 20_000),
      },
      { distrustSender: sender.verdict === 'suspicious' }
    ).catch(() => []));
  const top3 = candidates.slice(0, 3);

  // The AI's read of the email, when the caller didn't pass it: the triage row already paid for.
  let aiNot: string | null = null;
  if (opts.caseMail === 'no') aiNot = opts.caseMailWhat || 'not about a property transaction';
  else if (opts.caseMail === undefined) {
    const t = await queryOne<{ case_mail: string | null; what: string | null }>(
      `select classification->>'caseMail' as case_mail, classification->>'caseMailWhat' as what
         from email_triage where tenant_id = $1 and graph_message_id = $2 order by created_at desc limit 1`,
      [user.tenantId, m.id]
    ).catch(() => null);
    if (t?.case_mail === 'no') aiNot = t.what || 'not about a property transaction';
  }
  const headers = Array.isArray(m.internetMessageHeaders) ? m.internetMessageHeaders : null;
  const bulk = bulkReason({ headers, fromAddress }) ?? aiNot;
  const notCaseMail = bulk && !top3.some((c) => c.band === 'AUTO' || c.band === 'STRONG') ? bulk : null;
  const { preview, forwardedFrom } = readablePreview(m.body?.content, m.bodyPreview ?? '');

  const row = await queryOne<{ id: string }>(
    `insert into email_queue
       (tenant_id, mailbox_user_id, graph_message_id, graph_conversation_id, subject, from_name, from_address,
        received_at, body_preview, forwarded_from, has_attachments, web_link, not_case_mail, sender, candidates)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb)
     on conflict (tenant_id, graph_message_id) do nothing
     returning id`,
    [
      user.tenantId,
      user.userId,
      m.id,
      conversationId,
      m.subject ?? null,
      m.from?.emailAddress?.name ?? null,
      fromAddress,
      m.receivedDateTime ?? null,
      preview,
      /^\s*(fw|fwd)\s*:/i.test(m.subject ?? '') ? forwardedFrom : null,
      !!m.hasAttachments,
      m.webLink ?? null,
      notCaseMail,
      JSON.stringify(notCaseMail ? { verdict: sender.verdict === 'suspicious' ? 'unverified' : sender.verdict, warnings: [] } : sender),
      JSON.stringify(top3),
    ]
  );
  return !!row;
}

/**
 * Page the inbox and enqueue what is not on the queue yet. `pages` inbox pages of 25,
 * newest first; stops early on a page that added nothing once the backlog is in.
 */
export async function sweepInbox(user: QueueUser, opts: { pages: number; stopWhenNothingNew?: boolean; window?: { after: string; before: string } | null }): Promise<number> {
  let nextLink: string | null = null;
  let added = 0;
  const known = await knownParties(user.tenantId);
  for (let p = 0; p < opts.pages; p++) {
    const page: { messages: GraphMessage[]; nextLink: string | null } = await listInboxMessages(user.userId, { top: 25, nextLink, withBody: true, window: opts.window ?? null });
    const messages = page.messages;
    if (!messages.length) break;
    const ids = messages.map((m) => m.id as string);
    const seen = new Set(
      (
        await query<{ graph_message_id: string }>(
          `select graph_message_id from email_queue where tenant_id = $1 and graph_message_id = any($2::text[])`,
          [user.tenantId, ids]
        )
      ).map((r) => r.graph_message_id)
    );
    const handled = await alreadyHandled(user.tenantId, [...new Set(messages.map((m) => m.conversationId).filter(Boolean))] as string[]);
    const selfAddr = await selfAddress(user.userId);
    let addedThisPage = 0;
    for (const m of messages) {
      if (seen.has(m.id)) continue;
      // Already on a case: not for the filing queue. But a reply the new-mail notification never processed is filed now, as it would have been.
      if (m.conversationId && handled.has(m.conversationId)) { await fileMissedReply(user, m).catch((e) => console.warn('[queue] missed reply could not be filed', (e as Error).message)); continue; }
      // The mailbox owner's own sent mail cc'd back in is not something to file from here.
      if (selfAddr && (m.from?.emailAddress?.address ?? '').toLowerCase() === selfAddr) continue;
      if (await enqueueMessage(user, m, { known }).catch(() => false)) addedThisPage++;
    }
    added += addedThisPage;
    if (opts.stopWhenNothingNew && addedThisPage === 0) break;
    nextLink = page.nextLink;
    if (!nextLink) break;
  }
  return added;
}

/**
 * A message on a conversation that is on a case, sitting in the inbox, that the notification
 * never handled (no triage record): a lapsed subscription or a failed notification. Filed to its
 * case the same way (mail/auto-file.ts). A message under two minutes old is left for the
 * notification, which may still be on it.
 */
async function fileMissedReply(user: QueueUser, m: GraphMessage): Promise<boolean> {
  if (!m.id || !m.conversationId) return false;
  if (m.receivedDateTime && Date.now() - new Date(m.receivedDateTime).getTime() < 2 * 60_000) return false;
  const thread = await queryOne<{ matter_id: string }>(`select matter_id from email_thread where tenant_id = $1 and graph_conversation_id = $2 order by created_at desc limit 1`, [user.tenantId, m.conversationId]).catch(() => null);
  if (!thread?.matter_id) return false; // set aside, not on a case
  const triaged = await queryOne<{ id: string }>(`select id from email_triage where tenant_id = $1 and graph_message_id = $2 limit 1`, [user.tenantId, m.id]).catch(() => null);
  if (triaged) return false;
  // The sweep reads a lighter message; the filing wants the whole body.
  const full = await getMessage(user.userId, m.id).catch(() => m);
  // On a filed conversation, but naming a different case: left in the queue for a person, as the notification would.
  const { matchMessage, messageSignals, linkedFilingHeld } = await import('../matching');
  const candidates = await matchMessage(user.tenantId, messageSignals(full)).catch(() => []);
  const linked = candidates.find((c) => c.matterId === thread.matter_id) ?? { matterId: thread.matter_id, matterRef: '', propertyAddress: '', score: 0, band: 'NONE' as const, signals: [] };
  const { senderOfMessageId } = await import('../graph');
  const held = await linkedFilingHeld(user.tenantId, linked, candidates, full as never, (id) => senderOfMessageId(user.userId, id));
  if (held) {
    await enqueueMessage(user, full as never, { candidates, held }).catch(() => false);
    // Recorded, so the next sweep leaves it to the person rather than weighing it again.
    await query(`insert into email_triage (tenant_id, graph_message_id, graph_conversation_id, matched_matter_id, confidence, band, classification, candidates) values ($1,$2,$3,null,0,'WEAK',$4::jsonb,'[]'::jsonb)`, [user.tenantId, m.id, m.conversationId, JSON.stringify({ intent: 'OTHER', needsAttention: true, urgency: 'MEDIUM', reason: `On a filed conversation, but ${held}: left for a person.` })]).catch(() => {});
    return false;
  }
  const { autoFileToCase } = await import('./auto-file');
  await autoFileToCase(user as never, full, thread.matter_id);
  // Recorded, so the next sweep does not file it again.
  await query(`insert into email_triage (tenant_id, graph_message_id, graph_conversation_id, matched_matter_id, confidence, band, classification, candidates) values ($1,$2,$3,$4,1,'AUTO',$5::jsonb,'[]'::jsonb)`, [user.tenantId, m.id, m.conversationId, thread.matter_id, JSON.stringify({ intent: 'OTHER', needsAttention: true, urgency: 'MEDIUM', reason: 'Filed by the inbox sweep: the new-mail notification missed it' })]).catch((e) => console.warn('[queue] could not record the swept reply', (e as Error).message));
  return true;
}

async function selfAddress(userId: string): Promise<string> {
  const r = await queryOne<{ email: string | null }>(`select email from app_user where id = $1`, [userId]).catch(() => null);
  return (r?.email ?? '').toLowerCase();
}

/**
 * Keep the queue honest on each page load: the one-off backlog sweep the first time a
 * mailbox is seen, then one page of the newest mail every time — the subscription should
 * have delivered it, but a lapsed subscription must not mean a silent hole.
 */
export async function sweepForRead(user: QueueUser, opts: { throttleMs?: number } = {}): Promise<void> {
  const s = await queryOne<{ full_swept_at: string | null; recent_swept_at: string | null }>(
    `select full_swept_at, recent_swept_at from email_queue_sweep where tenant_id = $1 and user_id = $2`,
    [user.tenantId, user.userId]
  ).catch(() => null);
  if (!s?.full_swept_at) {
    // What the firm chose for its past email when it set up (setup page): from now on only, or the last two weeks to
    // file by hand. The two weeks come in a day at a time, on the Email page only, so no load waits on all of it.
    const history = await emailHistoryChoice(user.tenantId);
    if (history === 'forward') {
      // From now on: no backlog. New mail reaches the queue through the new-mail notification and the sweeps after this.
      await markSwept(user);
      return;
    }
    if (history === 'two_weeks') {
      if (opts.throttleMs) { await sweepInbox(user, { pages: 1 }); return; } // the badge: just the newest page
      if (await sweepHistory(user)) await markSwept(user);
      return;
    }
    await sweepInbox(user, { pages: BACKLOG_PAGES });
    await query(
      `insert into email_queue_sweep (tenant_id, user_id, full_swept_at, recent_swept_at) values ($1,$2,now(),now())
       on conflict (tenant_id, user_id) do update set full_swept_at = now(), recent_swept_at = now()`,
      [user.tenantId, user.userId]
    );
    return;
  }
  // The badge asks on every shell load; one Graph page every few minutes is plenty there.
  if (opts.throttleMs && s.recent_swept_at && Date.now() - new Date(s.recent_swept_at).getTime() < opts.throttleMs) return;
  // A firm using its email from now on never has mail from before it chose brought in by the newest-page sweep.
  const forward = (await emailHistoryChoice(user.tenantId)) === 'forward';
  await sweepInbox(user, { pages: 1, window: forward ? { after: new Date(s.full_swept_at).toISOString(), before: new Date(Date.now() + 60_000).toISOString() } : null });
  await query(`update email_queue_sweep set recent_swept_at = now() where tenant_id = $1 and user_id = $2`, [user.tenantId, user.userId]);
}

/** How much past email the firm brings into the queue: none (from now on), two weeks to file by hand, or the usual backlog. */
async function emailHistoryChoice(tenantId: string): Promise<'forward' | 'two_weeks' | null> {
  const r = await queryOne<{ s: Record<string, boolean> | null }>(`select onboarding_state as s from tenant where id = $1`, [tenantId]).catch(() => null);
  if (r?.s?.emailHistory) return 'two_weeks';
  if (r?.s?.emailForward) return 'forward';
  return null;
}

async function markSwept(user: QueueUser): Promise<void> {
  await query(
    `insert into email_queue_sweep (tenant_id, user_id, full_swept_at, recent_swept_at) values ($1,$2,now(),now())
     on conflict (tenant_id, user_id) do update set full_swept_at = now(), recent_swept_at = now()`,
    [user.tenantId, user.userId]
  );
}

/** How far back "file the last two weeks by hand" goes. */
export const HISTORY_DAYS = 14;

/**
 * The last two weeks of the inbox into the queue, newest day first, a day per step and a few seconds per call; where it
 * got to is kept (email_queue_sweep.history_until, migration 145), so each visit to the Email page carries on. True once
 * it reaches two weeks back. Before the migration there is nowhere to keep the place: the usual backlog is read instead.
 */
async function sweepHistory(user: QueueUser): Promise<boolean> {
  const row = await queryOne<{ history_until: Date | null }>(`select history_until from email_queue_sweep where tenant_id = $1 and user_id = $2`, [user.tenantId, user.userId]).catch(() => undefined);
  if (row === undefined) { await sweepInbox(user, { pages: BACKLOG_PAGES }); return true; }
  const floor = Date.now() - HISTORY_DAYS * 86_400_000;
  let until = row?.history_until ? new Date(row.history_until).getTime() : Date.now() + 60_000;
  const started = Date.now();
  while (until > floor && Date.now() - started < 8_000) {
    const after = Math.max(floor, until - 86_400_000);
    await sweepInbox(user, { pages: 20, window: { after: new Date(after).toISOString(), before: new Date(until).toISOString() } });
    until = after;
    await query(
      `insert into email_queue_sweep (tenant_id, user_id, history_until, recent_swept_at) values ($1,$2,$3,now())
       on conflict (tenant_id, user_id) do update set history_until = $3, recent_swept_at = now()`,
      [user.tenantId, user.userId, new Date(until).toISOString()]
    );
  }
  return until <= floor;
}

/** Whether this mailbox's two weeks of history are still coming in (the Email page says so). */
export async function historyPending(user: QueueUser): Promise<boolean> {
  if ((await emailHistoryChoice(user.tenantId)) !== 'two_weeks') return false;
  const r = await queryOne<{ full_swept_at: Date | null }>(`select full_swept_at from email_queue_sweep where tenant_id = $1 and user_id = $2`, [user.tenantId, user.userId]).catch(() => null);
  return !r?.full_swept_at;
}

/** A thread went on a case, or was set aside: its rows leave the queue. */
export async function resolveConversation(
  tenantId: string,
  conversationId: string,
  resolution: 'FILED' | 'SET_ASIDE',
  matterId: string | null = null
): Promise<void> {
  await query(
    `update email_queue set resolved_at = now(), resolution = $3, resolved_matter_id = $4
      where tenant_id = $1 and graph_conversation_id = $2 and resolved_at is null`,
    [tenantId, conversationId, resolution, matterId]
  );
}

/** Undo a set-aside: the thread returns to the queue. */
export async function reopenConversation(tenantId: string, conversationId: string): Promise<void> {
  await query(
    `update email_queue set resolved_at = null, resolution = null, resolved_matter_id = null
      where tenant_id = $1 and graph_conversation_id = $2 and resolution = 'SET_ASIDE'`,
    [tenantId, conversationId]
  );
}

export interface QueueRow {
  id: string;
  graph_message_id: string;
  graph_conversation_id: string | null;
  subject: string | null;
  from_name: string | null;
  from_address: string | null;
  received_at: string | null;
  body_preview: string | null;
  forwarded_from: string | null;
  has_attachments: boolean;
  web_link: string | null;
  not_case_mail: string | null;
  sender: { verdict: 'ok' | 'unverified' | 'suspicious'; warnings: string[] };
  candidates: MatchCandidate[];
}

/** One page of open rows, newest first. `cursor` is the last row's received_at|id. */
export async function readQueue(user: QueueUser, opts: { cursor?: string | null; limit?: number } = {}): Promise<{ rows: QueueRow[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? QUEUE_PAGE, 5), 200);
  const [cAt, cId] = opts.cursor ? opts.cursor.split('|') : [null, null];
  const rows = await query<QueueRow>(
    `select id, graph_message_id, graph_conversation_id, subject, from_name, from_address, received_at, body_preview,
            forwarded_from, has_attachments, web_link, not_case_mail, sender, candidates
       from email_queue
      where tenant_id = $1 and mailbox_user_id = $2 and resolved_at is null
        and ($3::timestamptz is null or (received_at, id) < ($3::timestamptz, $4::uuid))
      order by received_at desc, id desc
      limit $5`,
    [user.tenantId, user.userId, cAt, cId, limit + 1]
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { rows: page, nextCursor: rows.length > limit && last ? `${last.received_at}|${last.id}` : null };
}

/** The badge and the header: case mail to file, and bulk set apart. */
export async function queueCounts(user: QueueUser): Promise<{ toFile: number; bulk: number }> {
  const r = await queryOne<{ to_file: number; bulk: number }>(
    `select count(*) filter (where not_case_mail is null)::int as to_file,
            count(*) filter (where not_case_mail is not null)::int as bulk
       from email_queue where tenant_id = $1 and mailbox_user_id = $2 and resolved_at is null`,
    [user.tenantId, user.userId]
  );
  return { toFile: r?.to_file ?? 0, bulk: r?.bulk ?? 0 };
}

/**
 * A person has just said who an address is on a case: emails from it still waiting to be filed
 * are checked again. A name clash with someone else on file no longer counts against a vouched
 * address, and the sender counts towards matching once more. (What the receiving server said
 * about the email, a forgery or a look-alike domain, is kept.)
 */
export async function recheckSenderAddress(tenantId: string, address: string): Promise<number> {
  const from = address.trim().toLowerCase();
  const rows = await query<{ id: string; subject: string | null; body_preview: string | null; graph_conversation_id: string | null; sender: SenderCheck | null }>(
    `select id, subject, body_preview, graph_conversation_id, sender from email_queue where tenant_id = $1 and lower(from_address) = $2 and resolved_at is null`,
    [tenantId, from]
  ).catch(() => []);
  if (!rows.length) return 0;
  const known = await knownParties(tenantId);
  if (!known.contacts.some((c) => c.confirmed && c.email.toLowerCase() === from)) return 0;
  let n = 0;
  for (const r of rows) {
    const warnings = (r.sender?.warnings ?? []).filter((w) => !/^Signed "/.test(w));
    const sender: SenderCheck = { verdict: warnings.length ? 'suspicious' : r.sender?.verdict === 'ok' ? 'ok' : 'unverified', warnings };
    const candidates = await matchMessage(tenantId, { conversationId: r.graph_conversation_id ?? undefined, fromAddress: from, recipientAddresses: [], subject: r.subject ?? '', bodyText: r.body_preview ?? '' }, { distrustSender: sender.verdict === 'suspicious' }).catch(() => null);
    await query(`update email_queue set sender = $2::jsonb${candidates ? ', candidates = $3::jsonb' : ''} where id = $1`, candidates ? [r.id, JSON.stringify(sender), JSON.stringify(candidates.slice(0, 3))] : [r.id, JSON.stringify(sender)]);
    n += 1;
  }
  return n;
}
