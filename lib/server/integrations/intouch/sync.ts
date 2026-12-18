/**
 * InTouch → CONVEYi, and back.
 *
 * Pure orchestration over three ports — the InTouch API, a mirror store (Postgres in
 * production, memory in tests) and the engine — so the whole flow is unit-tested against
 * MockInTouch:
 *
 *   InTouch case (instructed / active)  ──► mirror matter row ──► enrol in the engine
 *   the matter's primary client         ──► a matter_contact row
 *   each file in the matter's folder    ──► document row ──► the ordinary ingest path
 *     (the ID report and completed TA6/TA7/TA10 arrive this way: InTouch's API has no
 *      identity-check or form-answer resource, so they are read like any document)
 *   the engine's lifecycle              ──► the matching InTouch task completed (the client portal)
 *
 * Two triggers feed the same functions — webhooks (InTouch tells us: Form Completion,
 * Matter State Change, Task State Change) and polling with a watermark (we ask what
 * changed) — because the webhooks only cover some of what a client produces, and their
 * payload does not reliably say which case it is about. Both are idempotent: every upsert is keyed
 * on the InTouch id, and every engine command is one the machine would accept by hand.
 *
 * What this file will NOT do: decide anything. An identity check that comes back "refer"
 * does not become a judgement here — it becomes the same flagged decision a conveyancer
 * would get from any other provider, and a person resolves it.
 */
import { writeBackToInTouch, type InTouchWritebackStore } from './writeback';
import type { EngineService } from '../../engine/service';
import { routeClassification, runAction } from '../../engine/ingest';
import type { InTouchApi } from './client';
import type { DocumentClassification } from '../../engine/ports';
import type { InTouchCase, InTouchDocument, InTouchParty, InTouchSyncReview, InTouchSyncSummary, InTouchWebhookEvent } from './types';
import { milestoneFor } from './mapping';
import { approvedStepForTask, lineForTick, mappingApproved, placementStepsFor } from './task-steps';
import { SYSTEM, type TransactionType } from '../../engine/types';
import type { InTouchMilestone } from './endpoints';

export interface InTouchMirrorRef {
  matterId: string;
  intouchCaseId: string;
  /** The last milestone we pushed, so we never push the same one twice. */
  lastMilestone: string | null;
}

export interface InTouchMirrorStore {
  /** Upsert the matter row from InTouch's view of it. Returns whether we just created it. */
  upsertMatter(tenantId: string, c: InTouchCase, extras: { assignedTo: string | null; createdBy: string | null; clientNames?: string[] }): Promise<{ matterId: string; created: boolean }>;
  matterByCaseId(tenantId: string, intouchCaseId: string): Promise<InTouchMirrorRef | null>;
  /**
   * The one open InTouch-mirrored matter of this firm with a contact at this email, or
   * null when there is none OR more than one. Never a guess across several.
   */
  matterByContactEmail(tenantId: string, email: string): Promise<InTouchMirrorRef | null>;
  upsertContacts(tenantId: string, matterId: string, parties: InTouchParty[]): Promise<void>;
  /** Mirror a document. `fetchBytes` is called only when this store keeps bytes locally. */
  upsertDocument(tenantId: string, matterId: string, d: InTouchDocument, fetchBytes: () => Promise<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>): Promise<{ documentId: string; created: boolean }>;
  /** Our user for InTouch's fee earner (matched by email), or null. */
  feeEarnerToUser(tenantId: string, fe: InTouchCase['feeEarner']): Promise<string | null>;
  /** Has this InTouch fact already been applied? Keyed on the InTouch resource id. */
  seen(tenantId: string, kind: 'identity_check' | 'form' | 'document' | 'milestone' | 'task_in' | 'status_in', externalId: string): Promise<boolean>;
  markSeen(tenantId: string, matterId: string, kind: 'identity_check' | 'form' | 'document' | 'milestone' | 'task_in' | 'status_in', externalId: string, detail?: string | null): Promise<void>;
  setMilestone(tenantId: string, matterId: string, milestone: string): Promise<void>;
  casesWatermark(tenantId: string): Promise<string | null>;
  setCasesWatermark(tenantId: string, iso: string): Promise<void>;
  /** Every mirrored case the engine has enrolled — polled on every sync, changed or not. */
  mirrors(tenantId: string): Promise<InTouchMirrorRef[]>;
  recordSync(tenantId: string, detail: InTouchSyncSummary): Promise<void>;
  milestonesEnabled(tenantId: string): Promise<boolean>;
  /** Write-back (writeback.ts); absent where the store cannot (older test stores). */
  writeback?: InTouchWritebackStore;
}

export interface InTouchSyncDeps {
  api: InTouchApi;
  store: InTouchMirrorStore;
  engine: EngineService;
  /** Whose name new matters are created under when InTouch has no matching fee earner. */
  systemUserId: string | null;
  log: (msg: string, detail?: unknown) => void;
  now?: () => Date;
  /** Read a mirrored document the way a mail attachment is read (the classifier, then the engine). Without it, the file name's hint. */
  ingest?: (tenantId: string, matterId: string, documentId: string) => Promise<unknown>;
}

/**
 * Did the machine refuse this because it does not belong on this matter, rather than
 * because something went wrong? That is a skip, not an error: a firm's sync summary
 * should go red for faults, not for the engine doing its job.
 */
function notApplicable(err: unknown): boolean {
  const m = err instanceof Error ? err.message : '';
  return /does not apply|is only valid at|not enrolled|manual handling/i.test(m);
}

const empty = (): InTouchSyncSummary => ({ cases: 0, created: 0, parties: 0, documents: 0, milestones: 0, skipped: 0, errors: [] });

/** A case worth mirroring: the client has actually instructed the firm. A quote has not. */
export function isEnrollableCase(c: InTouchCase): boolean {
  return c.status === 'instructed' || c.status === 'active';
}

/** The transaction the engine runs for an InTouch matter, from its template and tenure; null where InTouch does not say. */
export function transactionTypeFor(c: Pick<InTouchCase, 'side' | 'tenure'>): TransactionType | null {
  const lease = c.tenure === 'leasehold';
  switch (c.side) {
    case 'purchase': return lease ? 'leasehold_purchase' : 'freehold_purchase';
    case 'sale': return lease ? 'leasehold_sale' : 'freehold_sale';
    case 'remortgage': return 'remortgage';
    case 'transfer': return 'transfer_of_equity';
    default: return null;
  }
}

/**
 * A matter mirrored here that InTouch now shows ended. InTouch is the record: cancelled there is abandoned here, by the
 * engine (record_cancelled_elsewhere), so nothing is chased on a deal that has gone; once contracts are exchanged that is
 * never done on the case system's word, and a person is told instead. Completed there is a line for a person to approve
 * (Record Completion), because completion starts the SDLT and registration deadlines and asks for its facts. Each once.
 */
export async function applyCaseEnded(deps: InTouchSyncDeps, tenantId: string, c: InTouchCase, out: InTouchSyncSummary): Promise<void> {
  if (c.status !== 'cancelled' && c.status !== 'completed') return;
  const ref = await deps.store.matterByCaseId(tenantId, c.id);
  if (!ref) return; // never mirrored: an old matter, nothing to do
  const key = `${c.id}:${c.status}`;
  if (await deps.store.seen(tenantId, 'status_in', key)) return;
  const s = await deps.engine.getState(tenantId, ref.matterId);
  if (!s.enrolled || s.abandoned || s.completion.confirmedAt) {
    await deps.store.markSeen(tenantId, ref.matterId, 'status_in', key, c.status);
    return;
  }
  if (c.status === 'cancelled') {
    if (!s.exchange.exchangedAt) {
      await deps.engine.run(tenantId, ref.matterId, { type: 'record_cancelled_elsewhere', actor: SYSTEM, source: 'InTouch', detail: `matter ${c.reference || c.id}` });
    } else {
      // Exchanged: a contract that ends needs a person (rescission, a notice to complete). Automation stops meanwhile.
      if (!s.manualHandling.required) await deps.engine.run(tenantId, ref.matterId, { type: 'mark_manual_handling', actor: SYSTEM, reason: 'InTouch shows this matter cancelled after exchange', detail: 'Check the position with the other side. Abandon the case here only once the contract has ended.' });
      await deps.engine.run(tenantId, ref.matterId, { type: 'raise_issue', actor: SYSTEM, kind: 'other', title: 'Cancelled in InTouch after exchange', detail: `InTouch shows matter ${c.reference || c.id} cancelled, but contracts are exchanged here. Confirm the position with the other side's solicitor.`, gate: 'completion', event: 'cancelled_after_exchange' }).catch((err) => deps.log('cancelled-after-exchange issue not raised', err));
    }
  } else {
    if (!deps.systemUserId) return; // the line needs someone to file it under: tried again next sync
    await deps.engine.recordCaseSystemTicks(tenantId, ref.matterId, { actor: deps.systemUserId, source: 'InTouch', lines: [{ task: 'Matter completed', summary: 'Completion has taken place', command: { type: 'record_completion' } }] });
  }
  await deps.store.markSeen(tenantId, ref.matterId, 'status_in', key, c.status);
}

/**
 * A sale and purchase is one matter in InTouch and two cases here. The purchase mirrors; InTouch does not give the sale's
 * address, so the sale is opened or linked by a person from the case's Chain card, and a task says so (it holds exchange,
 * as the client's sale does).
 */
async function askForTheSale(deps: InTouchSyncDeps, tenantId: string, matterId: string, c: InTouchCase): Promise<void> {
  if (!c.saleAndPurchase) return;
  await deps.engine.run(tenantId, matterId, {
    type: 'raise_issue', actor: SYSTEM, kind: 'chain_dependency', title: "Sale and purchase: link the client's sale",
    detail: `InTouch holds ${c.reference || 'this matter'} as one sale and purchase, so only the purchase came across. Open the client's sale from the Chain card on this case (or link it if it is already here), so the two move together.`,
    gate: 'exchange',
  }).catch((err) => deps.log('sale and purchase task not raised', err));
}

/** What each listed matter was read as, tallied in the firm's own words for the InTouch page (InTouchSyncReview). */
function reviewer() {
  const states = new Map<string, { readAs: InTouchCase['status']; count: number }>();
  const templates = new Map<string, { readAs: string; count: number }>();
  const unassigned = new Map<string, number>();
  const bump = <T extends { count: number }>(m: Map<string, T>, k: string, init: Omit<T, 'count'>) => { const x = m.get(k); if (x) x.count += 1; else m.set(k, { ...init, count: 1 } as T); };
  return {
    matter(c: InTouchCase) {
      bump(states, c.stateText?.trim() || '(No State)', { readAs: c.status });
      const t = transactionTypeFor(c);
      bump(templates, c.templateText?.trim() || '(No Template)', { readAs: c.saleAndPurchase ? 'sale_and_purchase' : t ?? 'unknown' });
    },
    unassigned(name: string | null | undefined) { const n = name?.trim(); if (n) unassigned.set(n, (unassigned.get(n) ?? 0) + 1); },
    done(): InTouchSyncReview {
      const list = <T extends { count: number }>(m: Map<string, T>) => [...m].map(([text, v]) => ({ text, ...v })).sort((a, b) => b.count - a.count).slice(0, 40);
      return { states: list(states), templates: list(templates), unassigned: [...unassigned].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 40) };
    },
  };
}

/**
 * One full sync pass for a firm. Safe to run on a schedule and after a webhook. `casesOnly` reads the matter list and
 * stops there: the first sync straight after Connect, so the firm sees its cases in a minute, with their files following
 * on the folder poll and the daily sync.
 */
export async function syncInTouch(deps: InTouchSyncDeps, tenantId: string, opts: { full?: boolean; casesOnly?: boolean } = {}): Promise<InTouchSyncSummary> {
  const out = empty();
  const seen = reviewer();
  const now = deps.now ?? (() => new Date());
  const since = opts.full ? null : await deps.store.casesWatermark(tenantId);
  const started = now().toISOString();

  // 1. Cases that are new or have changed.
  let cursor: string | null = null;
  do {
    const page = await deps.api.listCases({ cursor, updatedSince: since, limit: 100 });
    cursor = page.next;
    for (const c of page.items) {
      seen.matter(c);
      try {
        if (!isEnrollableCase(c)) {
          // Ended in InTouch: a case mirrored here follows it (applyCaseEnded); one never mirrored is left alone.
          await applyCaseEnded(deps, tenantId, c, out).catch((err) => out.errors.push(`case ${c.id}: ${(err as Error).message}`));
          out.skipped += 1;
          continue;
        }
        out.cases += 1;
        const assignedTo = await deps.store.feeEarnerToUser(tenantId, c.feeEarner);
        if (!assignedTo) seen.unassigned(c.feeEarner?.name ?? c.feeEarner?.email);
        // The parties first: the clients' names tell a case already found in the mailbox from a neighbour's.
        const parties = await deps.api.caseParties(c.id);
        const clientNames = parties.filter((p) => p.role === 'client' || p.role === 'joint_client').map((p) => p.name).filter(Boolean);
        const { matterId, created } = await deps.store.upsertMatter(tenantId, c, { assignedTo, createdBy: assignedTo ?? deps.systemUserId, clientNames });
        if (created) { out.created += 1; await askForTheSale(deps, tenantId, matterId, c); }
        if (parties.length) {
          await deps.store.upsertContacts(tenantId, matterId, parties);
          out.parties += parties.length;
        }
      } catch (err) {
        out.errors.push(`case ${c.id}: ${(err as Error).message}`);
      }
    }
  } while (cursor);

  out.review = seen.done();

  // 2. Everything the client produced, on every mirrored case — not only the changed ones.
  //    A form completed at 2am on a case whose header never changed still has to land.
  for (const ref of opts.casesOnly ? [] : await deps.store.mirrors(tenantId)) {
    try {
      await applyCaseFacts(deps, tenantId, ref, out);
      await applyCaseTasks(deps, tenantId, ref, out);
      if (await deps.store.milestonesEnabled(tenantId)) await pushMilestone(deps, tenantId, ref, out);
      await pushWriteback(deps, tenantId, ref, out);
    } catch (err) {
      out.errors.push(`case ${ref.intouchCaseId}: ${(err as Error).message}`);
    }
  }

  await deps.store.setCasesWatermark(tenantId, started);
  await deps.store.recordSync(tenantId, out);
  return out;
}

/** Every file in the matter's folder, mirrored and read. Idempotent per InTouch id. */
export async function applyCaseFacts(deps: InTouchSyncDeps, tenantId: string, ref: InTouchMirrorRef, out: InTouchSyncSummary, opts: { newestOnly?: boolean } = {}): Promise<void> {
  // ── every file in the matter's folder: the ID report, completed forms, the client's uploads ──
  // Oldest first, so a case read from its history reaches each step in the order it happened.
  const fresh: InTouchDocument[] = [];
  let cursor: string | null = null;
  do {
    // The frequent poll reads the newest page only; the daily sync, the whole folder.
    const page = await deps.api.listDocuments(ref.intouchCaseId, opts.newestOnly ? { limit: 50, newestFirst: true } : { cursor, limit: 100 });
    cursor = page.next;
    for (const d of page.items) {
      if (await deps.store.seen(tenantId, 'document', d.id)) continue;
      // What we filed there ourselves (write-back labels it CONVEYi) is never mirrored back.
      if ((d.category ?? '').toLowerCase() === 'conveyi') continue;
      fresh.push(d);
    }
  } while (cursor);
  fresh.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const d of fresh) {
    try {
      const documentId = await mirrorDocument(deps, tenantId, ref, d);
      if (!documentId) continue;
      // The ordinary ingest path decides what the document is, as for a mail attachment; the engine's own state
      // still vetoes it. Failure is recorded, never fatal.
      if (deps.ingest) {
        if (!notForTheReader(d)) await deps.ingest(tenantId, ref.matterId, documentId).catch((err) => out.errors.push(`document ${d.id}: ${(err as Error).message}`));
      } else {
        const hint = hintFor(d);
        if (hint) {
          const state = await deps.engine.getState(tenantId, ref.matterId);
          const action = routeClassification(state, hint);
          await runAction(deps.engine, tenantId, ref.matterId, documentId, action).catch((err) => out.errors.push(`document ${d.id}: ${(err as Error).message}`));
        }
      }
      await deps.store.markSeen(tenantId, ref.matterId, 'document', d.id, d.category);
      out.documents += 1;
    } catch (err) {
      out.errors.push(`document ${d.id}: ${(err as Error).message}`);
    }
  }
}

/**
 * The tasks the firm has ticked in InTouch, read through its approved task mapping (task-steps.ts), each once. While the
 * case is being placed they preselect the checklist a person confirms (report_steps_done); on a live case, a tick for one
 * of the firm's own acts the case does not show yet (searches ordered, the pack or the report sent, exchange) becomes a
 * line a person approves. Nothing is recorded as done on a tick alone, and checks are never taken from one. Ticks
 * CONVEYi made itself (write-back) are already done here, so they give nothing.
 */
export async function applyCaseTasks(deps: InTouchSyncDeps, tenantId: string, ref: InTouchMirrorRef, out: InTouchSyncSummary): Promise<void> {
  const map = deps.store.writeback ? (await deps.store.writeback.writebackOptions(tenantId)).taskMap ?? {} : {};
  if (!mappingApproved(map)) return;
  const ticked: Array<{ id: string; name: string; stepKey: string | null }> = [];
  for (const t of await deps.api.tasks(ref.intouchCaseId)) {
    if (!t.completed || !t.name?.trim()) continue;
    if (await deps.store.seen(tenantId, 'task_in', t.id)) continue;
    ticked.push({ id: t.id, name: t.name.trim(), stepKey: approvedStepForTask(t.name, map)?.key ?? null });
  }
  if (!ticked.length) return;
  const state = await deps.engine.getState(tenantId, ref.matterId);
  if (!state.enrolled) return;
  try {
    if (state.placement?.status === 'placing') {
      const steps = ticked.flatMap((t) => (t.stepKey ? placementStepsFor(t.stepKey, state).map((step) => ({ step, label: t.name })) : []));
      if (steps.length) await deps.engine.run(tenantId, ref.matterId, { type: 'report_steps_done', actor: SYSTEM, source: 'InTouch', steps });
    } else {
      const lines = ticked.flatMap((t) => { const l = t.stepKey ? lineForTick(t.stepKey, state) : null; return l ? [{ task: t.name, ...l }] : []; });
      if (lines.length && deps.systemUserId) await deps.engine.recordCaseSystemTicks(tenantId, ref.matterId, { actor: deps.systemUserId, source: 'InTouch', lines });
      else if (lines.length) return; // nobody to file the note under yet: read again on the next sync
    }
  } catch (err) {
    if (!notApplicable(err)) throw err;
  }
  for (const t of ticked) await deps.store.markSeen(tenantId, ref.matterId, 'task_in', t.id, t.name);
  out.tasksIn = (out.tasksIn ?? 0) + ticked.length;
}

/**
 * Filed but never routed: source-of-funds reports and bank statements are proof-of-funds evidence, which has its own
 * reviewed flow; routed, a Thirdfort source-of-funds report could be taken for the ID check.
 */
export function notForTheReader(d: InTouchDocument): boolean {
  const c = `${d.category ?? ''} ${d.fileName}`.toLowerCase();
  return /source[\s_-]?of[\s_-]?(funds|wealth)|\bsof\b|\bsow\b|bank[\s_-]?statement|\bstatement\b/.test(c);
}

/**
 * Tell the client portal where the case actually is.
 *
 * One way, and only forward: the engine is the truth, and a client who sees a case go
 * backwards loses confidence in everything else on the page. Nothing is pushed twice.
 */
export async function pushMilestone(deps: InTouchSyncDeps, tenantId: string, ref: InTouchMirrorRef, out: InTouchSyncSummary): Promise<void> {
  const view = await deps.engine.getState(tenantId, ref.matterId).catch(() => null);
  if (!view) return;
  // A matter the engine has not been asked to run knows nothing about where the case is,
  // and a matter the firm is still watching in shadow mode is not speaking yet. Neither
  // has any business telling a client anything.
  if (!view.enrolled || view.shadowMode) return;
  const { lifecycle } = await import('../../engine/graph');
  let m = milestoneFor(lifecycle(view));
  // The engine has no "reporting" phase — sending the report on title is a fact, not a
  // stage. It is the single most reassuring thing a client can see, so it wins over the
  // phase it happened in.
  if (m === 'enquiries_raised' && view.reportOnTitle?.sentAt) m = 'report_sent';
  if (!m) return;
  if (ref.lastMilestone === m) return;
  if (!isForward(ref.lastMilestone, m)) return;
  await deps.api.pushMilestone(ref.intouchCaseId, m);
  await deps.store.setMilestone(tenantId, ref.matterId, m);
  out.milestones += 1;
}

const ORDER: InTouchMilestone[] = ['instructed', 'searches_ordered', 'enquiries_raised', 'report_sent', 'ready_to_exchange', 'exchanged', 'completed'];
export function isForward(from: string | null, to: InTouchMilestone): boolean {
  if (!from) return true;
  const a = ORDER.indexOf(from as InTouchMilestone);
  const b = ORDER.indexOf(to);
  return b > a;
}

/**
 * A webhook is a POINTER. Re-read the case from InTouch; never trust the body.
 *
 *   matter_state_change           → mirror the matter and its parties, then its facts
 *   form_completion, task_state_change → the facts of the mirrored matter
 *
 * InTouch does not document a case id in the payload. When there is none, the person who
 * triggered it ("triggered.by.email") finds the matter — but only if they are a contact
 * on exactly ONE open InTouch-mirrored matter of this firm. Anything else is skipped and
 * the 15-minute poll picks it up. That is safe because nothing is taken from the body:
 * the worst a wrong pointer could do is re-read that matter's own InTouch data.
 */
export async function applyWebhook(deps: InTouchSyncDeps, tenantId: string, event: InTouchWebhookEvent): Promise<InTouchSyncSummary> {
  const out = empty();
  const known = event.type === 'matter_state_change' || event.type === 'form_completion' || event.type === 'task_state_change';
  if (!known) {
    out.skipped += 1;
    return out;
  }

  let ref: InTouchMirrorRef | null = null;
  let caseId = event.caseId;
  if (!caseId && event.triggeredByEmail) {
    ref = await deps.store.matterByContactEmail(tenantId, event.triggeredByEmail);
    caseId = ref?.intouchCaseId ?? null;
  }
  if (!caseId) {
    out.skipped += 1;
    return out;
  }

  if (event.type === 'matter_state_change') {
    const c = await deps.api.getCase(caseId);
    if (!c || !isEnrollableCase(c)) {
      if (c) await applyCaseEnded(deps, tenantId, c, out).catch((err) => out.errors.push(`case ${c.id}: ${(err as Error).message}`));
      out.skipped += 1;
      return out;
    }
    const assignedTo = await deps.store.feeEarnerToUser(tenantId, c.feeEarner);
    const { created, matterId: upserted } = await deps.store.upsertMatter(tenantId, c, { assignedTo, createdBy: assignedTo ?? deps.systemUserId });
    out.cases += 1;
    if (created) { out.created += 1; await askForTheSale(deps, tenantId, upserted, c); }
    ref = await deps.store.matterByCaseId(tenantId, c.id);
    if (!ref) return out;
    const parties = await deps.api.caseParties(c.id);
    if (parties.length) {
      await deps.store.upsertContacts(tenantId, ref.matterId, parties);
      out.parties += parties.length;
    }
  }

  ref ??= await deps.store.matterByCaseId(tenantId, caseId);
  if (!ref) {
    // The case is not mirrored yet — the next sync will pick it up.
    out.skipped += 1;
    return out;
  }
  await applyCaseFacts(deps, tenantId, ref, out);
  await applyCaseTasks(deps, tenantId, ref, out);
  if (await deps.store.milestonesEnabled(tenantId)) await pushMilestone(deps, tenantId, ref, out);
  await pushWriteback(deps, tenantId, ref, out);
  return out;
}

/** Documents and notes back to InTouch, when the firm has them on (writeback.ts). */
async function pushWriteback(deps: InTouchSyncDeps, tenantId: string, ref: InTouchMirrorRef, out: InTouchSyncSummary): Promise<void> {
  if (!deps.store.writeback) return;
  const state = await deps.engine.getState(tenantId, ref.matterId).catch(() => null);
  const r = await writeBackToInTouch(deps.api, deps.store.writeback, tenantId, ref, state, deps.log);
  out.documentsOut = (out.documentsOut ?? 0) + r.documents;
  out.notesOut = (out.notesOut ?? 0) + r.notes;
}

// ───────────────────────────── helpers ─────────────────────────────

async function mirrorDocument(deps: InTouchSyncDeps, tenantId: string, ref: InTouchMirrorRef, d: InTouchDocument): Promise<string | null> {
  const { documentId: id } = await deps.store.upsertDocument(tenantId, ref.matterId, { ...d, caseId: ref.intouchCaseId }, () => deps.api.downloadDocument(d.id, ref.intouchCaseId));
  return id;
}

/**
 * InTouch's category → what the ingest pipeline should try to make of the document.
 * Only confident, unambiguous categories get a hint; everything else is filed and left
 * for the classifier or a person.
 */
export function hintFor(d: InTouchDocument): DocumentClassification | null {
  const c = `${d.category ?? ''} ${d.fileName}`.toLowerCase();
  const base = { searchType: null, enquiryReferences: [], titleNumber: null, lender: null, confidence: 0.75, reason: `InTouch category "${d.category ?? 'none'}", file "${d.fileName}"` };
  // A Thirdfort source-of-funds report is not the ID check: it is filed for the proof-of-funds review, never routed as one.
  if (/source[\s_-]?of[\s_-]?(funds|wealth)|\bsof\b|\bsow\b/.test(c)) return null;
  if (/id[\s_-]?report|identity|aml|kyc|thirdfort/.test(c)) return { ...base, role: 'id_check' };
  // A completed property information form, filed as a PDF in the matter's folder.
  if (/\bta[\s_-]?(6|7|10)\b|property[\s_-]?information|leasehold[\s_-]?information|fittings[\s_-]?(and|&)?[\s_-]?contents/.test(c)) return { ...base, role: 'property_forms' };
  if (/mortgage[\s_-]?offer|offer[\s_-]?of[\s_-]?loan/.test(c)) return { ...base, role: 'mortgage_offer' };
  if (/con29/.test(c)) return { ...base, role: 'search', searchType: 'CON29' };
  if (/llc1|local[\s_-]?authority/.test(c)) return { ...base, role: 'search', searchType: 'LLC1' };
  if (/water|drainage/.test(c)) return { ...base, role: 'search', searchType: 'DRAINAGE_WATER' };
  if (/environmental/.test(c)) return { ...base, role: 'search', searchType: 'ENVIRONMENTAL' };
  if (/title|register|official[\s_-]?copy/.test(c)) return { ...base, role: 'title' };
  if (/survey|valuation|homebuyer/.test(c)) return { ...base, role: 'survey' };
  if (/management[\s_-]?pack|lpe1/.test(c)) return { ...base, role: 'management_pack' };
  // A bank statement is proof-of-funds evidence, which has its own reviewed flow — it is
  // filed here and never routed as though the engine had asked for it.
  return null;
}
