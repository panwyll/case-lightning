/**
 * Onboarding importer: discover the cases already in flight in a user's mailbox
 * and (after the user confirms) provision them as real matters.
 *
 * This is the inverse of matching.ts. The matching engine scores an incoming
 * email against EXISTING matters; here there are no matters yet, so we discover
 * them bottom-up: stage the backlog → cluster it into candidate cases by hard
 * structural signals (shared postcode, shared participants) → ask the AI to
 * confirm each cluster is a conveyancing matter and extract its details → on
 * confirmation, reuse createMatter()/extractFacts() to provision exactly as the
 * interactive flow does.
 *
 * The job advances one bounded slice per `advanceJob` call so no request
 * approaches the serverless timeout. State machine:
 *   SCANNING → CLUSTERING → PROPOSING → AWAITING_REVIEW
 *     → (confirm) → PROVISIONING → COMPLETED
 */
import { saveEmailAttachmentsToMatter } from './files';
import { query, queryOne } from './db';
import { listMailSince, listThreadMessages, describeGraphError } from './graph';
import { extractFirmRef, extractPostcodes, isNoiseAddress } from './matching';
import { findSameCase, type CaseFacts } from './case-match';
import { openCases, type OpenCase } from './case-candidates';
import { proposeMatter, extractFacts, upsertChunks } from './ai';
import { createMatter } from './matter';
import { seedTasksFromOutstanding } from './tasks';
import { flushUnsyncedTasksToTodo } from './todo';
import { resetTrace, traceString, timed } from './optrace';
import { matterRefFrom, fallbackMatterRef } from '../ref-name';
import { threadToText } from './text';
import { writeAudit } from './audit';
import type { SessionUser } from './types';

export interface OnboardingJob {
  id: string;
  tenant_id: string;
  user_id: string;
  status: string;
  lookback_months: number | null;
  since: string | null;
  scan_cursor: string | null;
  messages_scanned: number;
  threads_found: number;
  cases_proposed: number;
  cases_onboarded: number;
  error: string | null;
}

interface CaseRow {
  id: string;
  cluster_key: string;
  proposed_matter_ref: string | null;
  property_address: string | null;
  buyer_names: string[];
  seller_names: string[];
  counterparty_solicitor: string | null;
  counterparty_agent: string | null;
  conversation_ids: string[];
  edits: Record<string, unknown> | null;
  matched_matter_id?: string | null;
}

/**
 * Whether migration 145 (onboarding_case.matched_matter_id) has run. Until it has, the scan works as before: it just
 * cannot remember a match, so every case found is offered as new.
 */
let hasMatchColumn = true;
let MATCH_COL = ', matched_matter_id';
async function checkMatchColumn(): Promise<void> {
  const r = await queryOne<{ ok: boolean }>(
    `select exists(select 1 from information_schema.columns where table_name = 'onboarding_case' and column_name = 'matched_matter_id') as ok`
  ).catch(() => null);
  hasMatchColumn = r?.ok !== false;
  MATCH_COL = hasMatchColumn ? ', matched_matter_id' : '';
}

// Safety bounds so a noisy / huge mailbox stays cheap and timeout-safe.
const MESSAGE_CAP = 30000;       // staged messages per job (premium deep scans)
const SCAN_PAGE_SIZE = 100;      // Graph page size while staging the backlog
const SCAN_SLICE_MS = 12000;     // wall-clock budget per scan slice; we drain as
                                 // many Graph pages as fit, so a 20k-mail backlog
                                 // stages in a handful of slices, not hundreds.
const PROPOSE_BATCH = 8;         // clusters considered per slice
const PROPOSE_CONCURRENCY = 4;   // proposeMatter (LLM) calls run in parallel, ≤ db pool
const PROPOSE_SLICE_MS = 20000;  // wall-clock budget per propose slice — kept well under the 50s
                                 // slice backstop so one more LLM wave can't overshoot it;
                                 // unproposed clusters simply carry to the next /process call.
const PROVISION_FETCH = 6;       // approved cases shelled per slice (drained under the time budget)
const PROVISION_ENRICH_FETCH = 3; // shelled cases enriched (AI) per slice — heavier, so fewer
const PROVISION_SLICE_MS = 20000; // wall-clock budget per provision slice — each matter is heavy
                                  // (OneDrive folder + thread fetch + LLM extract),
                                  // so we do them one at a time until this deadline (well under the
                                  // 50s backstop) and let the client loop for the rest.
const MIN_CONFIDENCE = 0.4;      // below this the AI proposal is treated as noise
const THREADS_PER_CASE = 3;      // conversations pulled for fact extraction (kept low so the
                                 // enrich slice's thread fetches + AI extract stay under the cap)


/** Lookback cutoff. null months = unlimited (premium only — gated by the caller). */
export function sinceForLookback(months: number | null): string | null {
  if (months === null) return null;
  return new Date(Date.now() - months * 30 * 24 * 60 * 60 * 1000).toISOString();
}

// ── Job lookup ────────────────────────────────────────────────────────────────

const JOB_COLUMNS =
  'id, tenant_id, user_id, status, lookback_months, since, scan_cursor, messages_scanned, threads_found, cases_proposed, cases_onboarded, error';

export async function getActiveJob(userId: string): Promise<OnboardingJob | null> {
  return queryOne<OnboardingJob>(
    `select ${JOB_COLUMNS} from onboarding_job
     where user_id = $1 and status not in ('COMPLETED','FAILED','CANCELLED')
     order by created_at desc limit 1`,
    [userId]
  );
}

export async function getLatestJob(userId: string): Promise<OnboardingJob | null> {
  return queryOne<OnboardingJob>(
    `select ${JOB_COLUMNS} from onboarding_job where user_id = $1 order by created_at desc limit 1`,
    [userId]
  );
}

async function reloadJob(jobId: string): Promise<OnboardingJob | null> {
  return queryOne<OnboardingJob>(`select ${JOB_COLUMNS} from onboarding_job where id = $1`, [jobId]);
}

// ── Step 1: scan ───────────────────────────────────────────────────────────────

/** Stage one Graph page in a single multi-row INSERT (vs. one round-trip each). */
async function stageMessages(user: SessionUser, jobId: string, messages: any[], own: string): Promise<void> {
  const placeholders: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  for (const m of messages) {
    const from = m.from?.emailAddress?.address?.toLowerCase() ?? null;
    const recipients = [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])]
      .map((r: any) => r.emailAddress?.address?.toLowerCase())
      .filter(Boolean) as string[];
    const participants = Array.from(new Set([from, ...recipients].filter((x): x is string => !!x && x !== own)));
    const postcodes = extractPostcodes(`${m.subject ?? ''} ${m.bodyPreview ?? ''}`);

    placeholders.push(
      `($${p + 1},$${p + 2},$${p + 3},$${p + 4},$${p + 5},$${p + 6},$${p + 7},$${p + 8},$${p + 9},$${p + 10},$${p + 11})`
    );
    values.push(
      jobId,
      user.tenantId,
      m.id,
      m.conversationId ?? null,
      (m.subject ?? '').slice(0, 400),
      from,
      participants,
      m.receivedDateTime ?? null,
      (m.bodyPreview ?? '').slice(0, 600),
      postcodes,
      Boolean(m.hasAttachments)
    );
    p += 11;
  }
  if (!placeholders.length) return;
  await query(
    `insert into onboarding_message
      (job_id, tenant_id, graph_message_id, graph_conversation_id, subject, from_address, participants, received_at, body_preview, postcodes, has_attachments)
     values ${placeholders.join(',')}
     on conflict (job_id, graph_message_id) do nothing`,
    values
  );
}

async function scanPage(user: SessionUser, job: OnboardingJob): Promise<void> {
  if (job.messages_scanned >= MESSAGE_CAP) {
    await query(`update onboarding_job set status = 'CLUSTERING', updated_at = now() where id = $1`, [job.id]);
    return;
  }

  const own = user.email.toLowerCase();
  const deadline = Date.now() + SCAN_SLICE_MS;
  let cursor = job.scan_cursor; // Graph @odata.nextLink; null on the first slice
  let scanned = job.messages_scanned;

  // Drain pages until the slice budget is spent, the cap is hit, or mail runs out.
  // Pulling many pages per HTTP slice (instead of one) is the main scan speed-up.
  do {
    const { messages, nextLink } = await listMailSince(user.userId, job.since, cursor, SCAN_PAGE_SIZE);
    await stageMessages(user, job.id, messages, own);
    scanned += messages.length;
    cursor = nextLink;
  } while (cursor && scanned < MESSAGE_CAP && Date.now() < deadline);

  const done = !cursor || scanned >= MESSAGE_CAP;
  await query(
    `update onboarding_job set messages_scanned = $1, scan_cursor = $2, status = $3, updated_at = now() where id = $4`,
    [scanned, cursor, done ? 'CLUSTERING' : 'SCANNING', job.id]
  );
}

// ── Step 2: cluster ─────────────────────────────────────────────────────────────

class DSU {
  private parent = new Map<string, string>();
  add(x: string) {
    if (!this.parent.has(x)) this.parent.set(x, x);
  }
  find(x: string): string {
    this.add(x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

async function clusterJob(job: OnboardingJob): Promise<void> {
  const msgs = await query<{
    graph_message_id: string;
    graph_conversation_id: string | null;
    participants: string[];
    postcodes: string[];
  }>(
    `select graph_message_id, graph_conversation_id, participants, postcodes from onboarding_message where job_id = $1`,
    [job.id]
  );

  const threadKey = (m: { graph_conversation_id: string | null; graph_message_id: string }) =>
    m.graph_conversation_id || m.graph_message_id;

  const dsu = new DSU();
  const threadParticipants = new Map<string, Set<string>>();
  const threadPostcodes = new Map<string, Set<string>>();
  const threadKeys = new Set<string>();

  for (const m of msgs) {
    const tk = threadKey(m);
    threadKeys.add(tk);
    dsu.add(tk);
    const ps = threadParticipants.get(tk) ?? new Set<string>();
    for (const p of m.participants ?? []) if (!isNoiseAddress(p)) ps.add(p.toLowerCase());
    threadParticipants.set(tk, ps);
    const pc = threadPostcodes.get(tk) ?? new Set<string>();
    for (const p of m.postcodes ?? []) pc.add(p.toUpperCase());
    threadPostcodes.set(tk, pc);
  }

  // Merge threads sharing a property postcode (the strongest conveyancing signal).
  const byPostcode = new Map<string, string[]>();
  for (const [tk, pcs] of threadPostcodes) {
    for (const pc of pcs) {
      const list = byPostcode.get(pc) ?? [];
      list.push(tk);
      byPostcode.set(pc, list);
    }
  }
  for (const list of byPostcode.values()) for (let i = 1; i < list.length; i++) dsu.union(list[0], list[i]);

  // Merge threads sharing ≥2 external participants (same people, same deal).
  const byPair = new Map<string, string[]>();
  for (const [tk, ps] of threadParticipants) {
    const arr = [...ps].sort();
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const key = `${arr[i]}|${arr[j]}`;
        const list = byPair.get(key) ?? [];
        list.push(tk);
        byPair.set(key, list);
      }
    }
  }
  for (const list of byPair.values()) for (let i = 1; i < list.length; i++) dsu.union(list[0], list[i]);

  // Assign stable cluster keys and write them back in one UPDATE per cluster.
  const rootToCluster = new Map<string, string>();
  let n = 0;
  const byCluster = new Map<string, string[]>();
  for (const m of msgs) {
    const root = dsu.find(threadKey(m));
    let ck = rootToCluster.get(root);
    if (!ck) {
      ck = `c${++n}`;
      rootToCluster.set(root, ck);
    }
    const ids = byCluster.get(ck) ?? [];
    ids.push(m.graph_message_id);
    byCluster.set(ck, ids);
  }
  for (const [ck, ids] of byCluster) {
    await query(`update onboarding_message set cluster_key = $1 where job_id = $2 and graph_message_id = any($3)`, [
      ck,
      job.id,
      ids,
    ]);
  }

  await query(`update onboarding_job set status = 'PROPOSING', threads_found = $1, updated_at = now() where id = $2`, [
    threadKeys.size,
    job.id,
  ]);
}

// ── Step 3: propose ──────────────────────────────────────────────────────────────

function buildDigest(
  msgs: Array<{ subject: string | null; from_address: string | null; participants: string[]; body_preview: string | null; received_at: string | Date | null }>
): string {
  const parts = msgs.slice(0, 40).map((m) => {
    // pg returns timestamptz columns as Date objects, so coerce before slicing —
    // calling .slice() on a Date throws and (until now) silently killed the proposal.
    const when = m.received_at ? new Date(m.received_at).toISOString().slice(0, 10) : '';
    return `[${when}] from ${m.from_address ?? 'unknown'} | to ${(m.participants ?? []).join(', ')}\nSubject: ${m.subject ?? ''}\n${m.body_preview ?? ''}`;
  });
  return parts.join('\n---\n').slice(0, 8000);
}

/** What a proposed case says about itself, for matching against the firm's cases: the firm's reference is read off the
 *  mail ("our ref" on what the firm sent, "your ref" on what it received), the postcode from the address or the thread. */
export function clusterFacts(
  p: { propertyAddress?: string | null; buyerNames?: string[] | null; sellerNames?: string[] | null },
  msgs: Array<{ subject: string | null; from_address: string | null; body_preview: string | null; postcodes?: string[] | null }>,
  own: string
): CaseFacts {
  const refs = new Set<string>();
  for (const m of msgs) {
    const r = extractFirmRef(`${m.subject ?? ''}\n${m.body_preview ?? ''}`, { outbound: (m.from_address ?? '').toLowerCase() === own });
    if (r) refs.add(r);
  }
  const threadPostcodes = new Set(msgs.flatMap((m) => m.postcodes ?? []));
  return {
    address: p.propertyAddress ?? null,
    // The thread's postcode only when it names one property: a chain's threads carry the other one too.
    postcode: threadPostcodes.size === 1 ? [...threadPostcodes][0] : null,
    names: [...(p.buyerNames ?? []), ...(p.sellerNames ?? [])],
    refs: [...refs],
  };
}

async function proposeNextClusters(user: SessionUser, job: OnboardingJob): Promise<void> {
  const clusters = await query<{ cluster_key: string; cnt: number; convs: string[] | null }>(
    `select cluster_key,
            count(*)::int as cnt,
            array_agg(distinct graph_conversation_id) filter (where graph_conversation_id is not null) as convs
     from onboarding_message
     where job_id = $1 and cluster_key is not null
       and cluster_key not in (select cluster_key from onboarding_case where job_id = $1)
     group by cluster_key
     order by count(*) desc
     limit $2`,
    [job.id, PROPOSE_BATCH]
  );

  if (!clusters.length) {
    await query(`update onboarding_job set status = 'AWAITING_REVIEW', updated_at = now() where id = $1`, [job.id]);
    return;
  }

  const own = user.email.toLowerCase();
  // The firm's cases already here (from its case system, or an earlier scan): a cluster that is one of them is matched
  // to it rather than proposed as a new case.
  const existing = await openCases(user.tenantId).catch(() => [] as OpenCase[]);

  // The per-cluster proposal is dominated by one LLM round-trip, so run a bounded
  // number of clusters in parallel rather than strictly one after another.
  const deadline = Date.now() + PROPOSE_SLICE_MS;
  for (let i = 0; i < clusters.length; i += PROPOSE_CONCURRENCY) {
    await Promise.all(clusters.slice(i, i + PROPOSE_CONCURRENCY).map((c) => proposeCluster(user, job, c, own, existing)));
    if (Date.now() > deadline) break; // remaining clusters carry to the next slice
  }
}

async function proposeCluster(
  user: SessionUser,
  job: OnboardingJob,
  c: { cluster_key: string; cnt: number; convs: string[] | null },
  own: string,
  existing: OpenCase[] = []
): Promise<void> {
  {
    const msgs = await query<{
      subject: string | null;
      from_address: string | null;
      participants: string[];
      body_preview: string | null;
      received_at: string | null;
      postcodes: string[];
    }>(
      `select subject, from_address, participants, body_preview, received_at, postcodes
       from onboarding_message where job_id = $1 and cluster_key = $2 order by received_at asc limit 40`,
      [job.id, c.cluster_key]
    );

    const convs = (c.convs ?? []).filter(Boolean);

    // Deterministic noise gate BEFORE spending an AI call. A real conveyancing
    // matter resembles correspondence about a property/person — not a one-shot
    // marketing blast. We only look harder when the cluster has:
    //   • a property postcode AND a human (non-bulk) counterparty, OR
    //   • a message the user actually sent (you don't reply to a Nike promo), OR
    //   • a substantive multi-message thread with a human counterparty.
    const userReplied = msgs.some((m) => (m.from_address ?? '').toLowerCase() === own);
    const hasPostcode = msgs.some((m) => (m.postcodes ?? []).length > 0);
    const hasHuman = msgs.some((m) =>
      [m.from_address, ...(m.participants ?? [])]
        .filter(Boolean)
        .some((a) => (a as string).toLowerCase() !== own && !isNoiseAddress(a))
    );
    const worthProposing = (hasPostcode && hasHuman) || userReplied || (msgs.length >= 3 && hasHuman);

    if (!worthProposing) {
      await query(
        `insert into onboarding_case
          (job_id, tenant_id, cluster_key, confidence, rationale, thread_count, message_count, conversation_ids, status)
         values ($1,$2,$3,$4,$5,$6,$7,$8,'REJECTED')
         on conflict (job_id, cluster_key) do nothing`,
        [
          job.id,
          user.tenantId,
          c.cluster_key,
          null,
          'Skipped — looks like automated or marketing mail (no property reference, no reply, not a real thread).',
          Math.max(1, new Set(convs).size),
          c.cnt,
          convs,
        ]
      );
      return;
    }

    let proposal: Awaited<ReturnType<typeof proposeMatter>> | null = null;
    let proposeError: string | null = null;
    try {
      proposal = await proposeMatter({ userId: user.userId, tenantId: user.tenantId, threadDigest: buildDigest(msgs) });
    } catch (error) {
      // Don't mask an AI failure as "not a conveyancing matter" — capture it so a
      // systemic problem (bad key/model, rate limit) is visible instead of 0 cases.
      proposeError = describeGraphError(error);
    }

    const isCase = !!proposal && proposal.isConveyancingCase && (proposal.confidence ?? 0) >= MIN_CONFIDENCE;
    const rationale = proposal?.rationale ?? (proposeError ? `AI proposal failed — ${proposeError}` : 'Not recognised as a conveyancing case.');
    // Already one of the firm's cases? Matched only when sure (case-match.ts); a maybe is left for the person to judge.
    const matched = isCase ? findSameCase(clusterFacts(proposal!, msgs, own), existing).same : null;

    await query(
      `insert into onboarding_case
        (job_id, tenant_id, cluster_key, proposed_matter_ref, property_address, buyer_names, seller_names,
         counterparty_solicitor, counterparty_agent, confidence, rationale, thread_count, message_count, conversation_ids, status${hasMatchColumn ? ', matched_matter_id' : ''})
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15${hasMatchColumn ? ',$16' : ''})
       on conflict (job_id, cluster_key) do nothing`,
      [
        job.id,
        user.tenantId,
        c.cluster_key,
        isCase
          ? matterRefFrom({
              buyerNames: proposal!.buyerNames,
              sellerNames: proposal!.sellerNames,
              propertyAddress: proposal!.propertyAddress,
            }) || fallbackMatterRef()
          : null,
        isCase ? proposal!.propertyAddress || null : null,
        isCase ? proposal!.buyerNames ?? [] : [],
        isCase ? proposal!.sellerNames ?? [] : [],
        isCase ? proposal!.counterpartySolicitor || null : null,
        isCase ? proposal!.counterpartyAgent || null : null,
        proposal?.confidence ?? null,
        rationale,
        Math.max(1, new Set(convs).size),
        c.cnt,
        convs,
        isCase ? 'PROPOSED' : 'REJECTED',
        ...(hasMatchColumn ? [matched?.id ?? null] : []),
      ]
    );

    if (isCase) {
      await query(`update onboarding_job set cases_proposed = cases_proposed + 1, updated_at = now() where id = $1`, [job.id]);
    }
  }
}

// ── Step 4: provision ────────────────────────────────────────────────────────────

// Phase A helper — create the email_thread links for a matter. No message fetch, so it's fast
// and belongs in the lightweight "shell" pass.
async function linkThreads(user: SessionUser, matterId: string, c: CaseRow): Promise<void> {
  const convs = (c.conversation_ids ?? []).filter(Boolean).slice(0, THREADS_PER_CASE);
  for (const conv of convs) {
    await query(
      `insert into email_thread (tenant_id, matter_id, graph_thread_id, graph_conversation_id, subject)
       values ($1,$2,$3,$4,$5) on conflict (tenant_id, graph_thread_id) do nothing`,
      [user.tenantId, matterId, conv, conv, null]
    );
  }
}

// Phase B helper — the AI-heavy enrichment: pull the thread messages, run ONE extract, then
// write the summary, seed tasks and timeline. Runs in its own slice so it never stacks on top
// of the shell's Graph provisioning (folder), which is what blew past the 50s cap.
async function enrichMatter(user: SessionUser, matterId: string, c: CaseRow): Promise<string> {
  const convs = (c.conversation_ids ?? []).filter(Boolean).slice(0, THREADS_PER_CASE);
  const allMessages: any[] = [];
  for (let i = 0; i < convs.length; i++) {
    try {
      allMessages.push(...(await timed(`listThreadMessages#${i}`, () => listThreadMessages(user.userId, convs[i]))));
    } catch {
      /* a thread may have been moved/deleted since the scan — skip it */
    }
  }
  if (!allMessages.length) return `no messages fetched from ${convs.length} thread(s)`;

  // Cap the extract input so the single Groq/Anthropic call stays fast enough to finish well
  // within the enrich slice's 30s AI timeout — 8k chars is enough signal for a back-fill summary.
  const text = threadToText(allMessages).slice(0, 8000);
  const existing = await queryOne<{ facts: Record<string, unknown> }>(
    `select facts from matter_summary where matter_id = $1 and tenant_id = $2`,
    [matterId, user.tenantId]
  );
  const extracted = await timed('extractFacts', () =>
    extractFacts({
      userId: user.userId,
      tenantId: user.tenantId,
      matterId,
      threadText: text,
      existingFacts: existing?.facts ?? {},
    })
  );

  await query(
    `update matter_summary set facts = $1::jsonb, outstanding_items = $2::jsonb, risks = $3::jsonb,
            awaiting = $6::jsonb, updated_at = now()
     where matter_id = $4 and tenant_id = $5`,
    [JSON.stringify(extracted.facts), JSON.stringify(extracted.outstanding), JSON.stringify(extracted.risks), matterId, user.tenantId, JSON.stringify(extracted.awaiting ?? [])]
  ).catch(async () =>
    query(
      `update matter_summary set facts = $1::jsonb, outstanding_items = $2::jsonb, risks = $3::jsonb, updated_at = now()
       where matter_id = $4 and tenant_id = $5`,
      [JSON.stringify(extracted.facts), JSON.stringify(extracted.outstanding), JSON.stringify(extracted.risks), matterId, user.tenantId]
    )
  );
  // Turn the outstanding items the extractor just produced into real, actionable tasks on the
  // matter — so an imported case lands with its to-do list already populated. Reuses the
  // extraction above (no extra AI), batch-inserts, and never blocks provisioning.
  // A case that came from the case system already has its tasks there and in the engine: its email adds no more.
  const seeded = c.matched_matter_id ? 0 : await seedTasksFromOutstanding(user, matterId, extracted.outstanding, { max: 8 }).catch(() => 0);
  for (const item of extracted.timeline) {
    await query(
      `insert into matter_timeline_event (tenant_id, matter_id, event_type, title, details, source_ref)
       values ($1,$2,'EMAIL',$3,$4,$5::jsonb)`,
      [user.tenantId, matterId, item.title, item.details, JSON.stringify({ source: 'onboarding' })]
    );
  }
  await timed('upsertChunks', () => upsertChunks({ tenantId: user.tenantId, matterId, sourceKind: 'EMAIL', text, metadata: { source: 'onboarding' } }));
  // The extracted data lives in matter_summary, the timeline and the seeded tasks.
  // A case found under way is placed from its history: the documents its emails carried (searches, the offer, forms)
  // are filed oldest first and read by the engine, which moves it on without sending anything. Bounded to the slice.
  let filed = 0;
  const started = Date.now();
  const withFiles = allMessages.filter((m) => m?.hasAttachments).sort((a, b) => String(a.receivedDateTime ?? '').localeCompare(String(b.receivedDateTime ?? '')));
  for (const m of withFiles.slice(0, 12)) {
    if (Date.now() - started > 20_000) break;
    filed += await saveEmailAttachmentsToMatter(user, matterId, m.id, m.subject).catch(() => 0);
  }
  return `${extracted.outstanding.length} outstanding → ${seeded} task(s) · ${extracted.timeline.length} timeline · ${allMessages.length} msg(s) · ${filed} file(s)`;
}

// Provision APPROVED cases in TWO bounded phases so no single slice does too much:
//   A) shell   — create the matter (OneDrive folder) + thread links. Graph only.
//   B) enrich  — fetch the threads + one AI extract → summary/tasks/timeline. AI only.
// A case is "shelled" once it has a matter_id; enrichment then flips it to ONBOARDED. Splitting
// the heavy Graph work from the heavy AI work is what keeps every slice under Vercel's 60s cap.
async function provisionNextApproved(user: SessionUser, job: OnboardingJob): Promise<void> {
  const deadline = Date.now() + PROVISION_SLICE_MS;

  // ── Phase A: shells for APPROVED cases that don't have a matter yet ──
  const toShell = await query<CaseRow>(
    `select id, cluster_key, proposed_matter_ref, property_address, buyer_names, seller_names,
            counterparty_solicitor, counterparty_agent, conversation_ids, edits${MATCH_COL}
     from onboarding_case
     where job_id = $1 and status = 'APPROVED' and matter_id is null
     order by created_at asc limit $2`,
    [job.id, PROVISION_FETCH]
  );
  if (toShell.length) {
    for (const c of toShell) {
      try {
        const edits = (c.edits ?? {}) as Record<string, any>;
        const propertyAddress = String(edits.propertyAddress ?? c.property_address ?? '').trim();
        if (!propertyAddress) throw new Error('No property address to provision.');
        const matterRef = String(edits.matterRef ?? c.proposed_matter_ref ?? '').trim();
        // Already one of the firm's cases (matched at the scan, else the same address written the same way): its emails
        // are filed to that case, and nothing new is made.
        const dup = c.matched_matter_id
          ? await queryOne<{ id: string }>(`select id from matter where id = $1 and tenant_id = $2 and status <> 'MERGED'`, [c.matched_matter_id, user.tenantId])
          : await queryOne<{ id: string }>(
              `select id from matter where tenant_id = $1 and lower(property_address) = lower($2) and status <> 'MERGED' limit 1`,
              [user.tenantId, propertyAddress]
            );
        let matterId: string;
        if (dup) {
          matterId = dup.id;
          // The email fills what the case system left blank (the other side's solicitor, the agent); never overwrites it.
          await query(
            `update matter set counterparty_solicitor = coalesce(counterparty_solicitor, $3), counterparty_agent = coalesce(counterparty_agent, $4), updated_at = now()
              where id = $1 and tenant_id = $2`,
            [matterId, user.tenantId, c.counterparty_solicitor ?? null, c.counterparty_agent ?? null]
          ).catch(() => {});
        } else {
          const created = await timed('createMatter', () =>
            createMatter(user, {
              matterRef,
              propertyAddress,
              buyerNames: (edits.buyerNames as string[]) ?? c.buyer_names ?? [],
              sellerNames: (edits.sellerNames as string[]) ?? c.seller_names ?? [],
              counterpartySolicitor: c.counterparty_solicitor ?? undefined,
              counterpartyAgent: c.counterparty_agent ?? undefined,
              // Found in the mailbox already under way: placed from its emails before anything is sent.
              placing: 'Found under way in the mailbox at onboarding',
            })
          );
          matterId = created.id;
        }
        await timed('linkThreads', () => linkThreads(user, matterId, c));
        // Record the matter but keep status APPROVED — Phase B flips it to ONBOARDED once the
        // AI enrichment has run. matter_id being set is what marks a case as "shelled".
        await query(`update onboarding_case set matter_id = $1, updated_at = now() where id = $2`, [matterId, c.id]);
      } catch (error) {
        const message = describeGraphError(error);
        await query(`update onboarding_case set status = 'FAILED', error = $1, updated_at = now() where id = $2`, [message.slice(0, 500), c.id]);
      }
      if (Date.now() > deadline) break;
    }
    return; // remaining shells / the enrich phase run on the next /process call
  }

  // ── Phase B: enrich shelled cases (have a matter, not yet ONBOARDED) ──
  const toEnrich = await query<CaseRow & { matter_id: string }>(
    `select id, cluster_key, proposed_matter_ref, property_address, buyer_names, seller_names,
            counterparty_solicitor, counterparty_agent, conversation_ids, edits, matter_id${MATCH_COL}
     from onboarding_case
     where job_id = $1 and status = 'APPROVED' and matter_id is not null
     order by created_at asc limit $2`,
    [job.id, PROVISION_ENRICH_FETCH]
  );
  if (toEnrich.length) {
    for (const c of toEnrich) {
      try {
        // Capture the enrich summary (tasks seeded / outstanding / msgs) so "no tasks" is
        // diagnosable — it's written to the case error field and shown on the done screen.
        const summary = await enrichMatter(user, c.matter_id, c);
        await query(`update onboarding_case set status = 'ONBOARDED', error = $1, updated_at = now() where id = $2`, [`enriched: ${summary}`.slice(0, 500), c.id]);
        await query(`update onboarding_job set cases_onboarded = cases_onboarded + 1, updated_at = now() where id = $1`, [job.id]);
        await writeAudit({
          tenantId: user.tenantId,
          matterId: c.matter_id,
          actorUserId: user.userId,
          actionType: 'ONBOARDING_CASE_PROVISIONED',
          actionStatus: 'SUCCESS',
          payload: { caseId: c.id, clusterKey: c.cluster_key, summary },
        });
      } catch (error) {
        // The matter shell already exists — complete the case anyway so the import finishes
        // rather than looping on a matter whose extract keeps failing; record the enrich error.
        const message = describeGraphError(error);
        await query(`update onboarding_case set status = 'ONBOARDED', error = $1, updated_at = now() where id = $2`, [`enrich failed: ${message}`.slice(0, 500), c.id]);
        await query(`update onboarding_job set cases_onboarded = cases_onboarded + 1, updated_at = now() where id = $1`, [job.id]);
      }
      if (Date.now() > deadline) break;
    }
    return;
  }

  // ── Phase C: nothing approved left — flush To Do and finish ──
  await flushUnsyncedTasksToTodo(user).catch(() => {});
  await query(`update onboarding_job set status = 'COMPLETED', completed_at = now(), updated_at = now() where id = $1`, [job.id]);
}

// ── Orchestrator ────────────────────────────────────────────────────────────────

/** Advance a job by exactly one bounded slice and return its fresh state. */
export async function advanceJob(user: SessionUser, job: OnboardingJob): Promise<OnboardingJob> {
  resetTrace();
  await checkMatchColumn();
  try {
    const slice = (async () => {
      switch (job.status) {
        case 'SCANNING':
          await scanPage(user, job);
          break;
        case 'CLUSTERING':
          await clusterJob(job);
          break;
        case 'PROPOSING':
          await proposeNextClusters(user, job);
          break;
        case 'PROVISIONING':
          await provisionNextApproved(user, job);
          break;
        default:
          break; // AWAITING_REVIEW / terminal — nothing to do
      }
    })();
    // Hard backstop under Vercel's 60s cap: a single Graph/AI call with no timeout of its
    // own would otherwise hang the whole function → a raw 504. Racing the slice means we
    // return a clean, staged error (which stage failed) instead, and the job can be resumed.
    await Promise.race([
      slice,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`The ${job.status.toLowerCase()} step ran past 50s and was stopped — slow call: ${traceString()}`)), 50_000)
      ),
    ]);
  } catch (error) {
    // Attach the op trace so the failure names the exact slow/hung call, not just the stage.
    const message = `${describeGraphError(error)} — ops: ${traceString()}`;
    await query(`update onboarding_job set status = 'FAILED', error = $1, updated_at = now() where id = $2`, [message.slice(0, 900), job.id]);
  }
  return (await reloadJob(job.id))!;
}

/** Statuses the orchestrator can advance on its own (vs. waiting on the user). */
export function isAutoAdvanceable(status: string): boolean {
  return ['SCANNING', 'CLUSTERING', 'PROPOSING', 'PROVISIONING'].includes(status);
}
