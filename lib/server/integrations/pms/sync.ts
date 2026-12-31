/**
 * Clio or Actionstep → CONVEYi, and back: the sync shared by every case system with an OAuth API.
 *
 * Pure orchestration over three ports (the system's API, a mirror store, the engine), so the whole flow is tested
 * against each vendor's mock:
 *
 *   matter (open or pending, conveyancing)  ──► mirror matter row ──► enrolled at once (placed from its files if under way)
 *   its contacts and relationships          ──► matter_contact rows (roles read from the firm's own words)
 *   each document on the matter             ──► document row with its bytes ──► the ordinary ingest path
 *   a matter closed there                   ──► a task here for a person: completed, or fallen through?
 *   the engine's record                     ──► notes, documents, emails and decision tasks back (writeback.ts)
 *
 * Built for many firms with many cases. The limit that matters is the system's own (Clio: about 50 requests a minute
 * for each firm at peak), so: changed documents are read for the whole firm at once where the system can
 * (`listChangedDocuments`), and each case's files are listed in full only once; and a pass has a deadline. Out of time,
 * it keeps its place (the page of matters it had reached) and the next run carries on.
 *
 * Polling with a watermark, because both systems filter matters by when they changed. Idempotent: every fact is keyed on
 * the system's own id in pms_applied, so nothing lands twice however often it runs.
 *
 * Nothing here decides anything about the conveyance. The engine does that from the documents, and a person approves.
 */
import type { EngineService } from '../../engine/service';
import { routeClassification, runAction } from '../../engine/ingest';
import { SYSTEM } from '../../engine/types';
import { hintFor, notForTheReader } from '../intouch/sync';
import { isConveyancing } from './mapping';
import { writeBackToPms, type PmsWritebackStore } from './writeback';
import { PmsError } from './types';
import type { PmsApi, PmsDocument, PmsMatter, PmsParty, PmsStaff, PmsSyncSummary, PmsSystemKey } from './types';

export interface PmsMirrorRef {
  matterId: string;
  externalId: string;
}

/** Where a firm's sync has got to between runs. */
export interface PmsProgress {
  /** The next page of matters, when the last run stopped part-way through them. */
  mattersCursor: string | null;
  /** When that read of the matters began: the watermark once it is finished. */
  mattersCursorFrom: string | null;
  /** The firm-wide watermark for changed documents. */
  documentsSince: string | null;
}

export interface PmsMirrorStore {
  /** Upsert the matter row (or link a case already found in the mailbox). Enrols a new one. */
  upsertMatter(tenantId: string, system: PmsSystemKey, m: PmsMatter, extras: { assignedTo: string | null; createdBy: string | null; clientNames: string[]; label: string }): Promise<{ matterId: string; created: boolean; linked: boolean }>;
  matterByExternalId(tenantId: string, system: PmsSystemKey, externalId: string): Promise<PmsMirrorRef | null>;
  upsertContacts(tenantId: string, system: PmsSystemKey, matterId: string, parties: PmsParty[]): Promise<void>;
  /** Mirror a document with its bytes (`fetchBytes` is called only for a new one). */
  upsertDocument(tenantId: string, system: PmsSystemKey, matterId: string, d: PmsDocument, fetchBytes: () => Promise<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>): Promise<{ documentId: string; created: boolean }>;
  staffToUser(tenantId: string, staff: PmsStaff | null): Promise<string | null>;
  seen(tenantId: string, system: PmsSystemKey, kind: 'document' | 'status_in', externalId: string): Promise<boolean>;
  markSeen(tenantId: string, system: PmsSystemKey, matterId: string | null, kind: 'document' | 'status_in', externalId: string, detail?: string | null): Promise<void>;
  mattersWatermark(tenantId: string, system: PmsSystemKey): Promise<string | null>;
  setMattersWatermark(tenantId: string, system: PmsSystemKey, iso: string): Promise<void>;
  progress(tenantId: string, system: PmsSystemKey): Promise<PmsProgress>;
  saveProgress(tenantId: string, system: PmsSystemKey, p: Partial<PmsProgress>): Promise<void>;
  /** The open matters whose files have all been listed once: from then on only changed documents are asked for. */
  filesListed(tenantId: string, system: PmsSystemKey): Promise<Set<string>>;
  markFilesListed(tenantId: string, system: PmsSystemKey, matterId: string, externalId: string): Promise<void>;
  /** Every open mirrored matter. */
  mirrors(tenantId: string, system: PmsSystemKey): Promise<PmsMirrorRef[]>;
  /** The practice areas (action types) the firm counts as conveyancing; empty to read them by name. */
  practiceAreas(tenantId: string, system: PmsSystemKey): Promise<string[]>;
  recordSync(tenantId: string, system: PmsSystemKey, summary: PmsSyncSummary): Promise<void>;
  writeback?: PmsWritebackStore;
}

export interface PmsSyncDeps {
  api: PmsApi;
  store: PmsMirrorStore;
  engine: EngineService;
  /** "Clio", "Actionstep": in every line a person reads. */
  label: string;
  /** Whose name a task is filed under when no fee earner is matched. */
  systemUserId: string | null;
  log: (msg: string, detail?: unknown) => void;
  now?: () => Date;
  /** Read a mirrored document as a mail attachment is read (the classifier, then the engine). Without it, its name's hint. */
  ingest?: (tenantId: string, matterId: string, documentId: string) => Promise<unknown>;
}

export const emptySummary = (at: Date): PmsSyncSummary => ({ at: at.toISOString(), matters: 0, created: 0, linked: 0, skipped: 0, ended: 0, parties: 0, documents: 0, documentsOut: 0, notesOut: 0, emailsOut: 0, tasksOut: 0, errors: [] });

/** Matters to a page: each is one more request (its parties), and the place is kept between pages. */
const MATTERS_PAGE = 50;
/** A document that keeps failing holds the documents' watermark back this long, then is left behind. */
const GIVE_UP_MS = 24 * 3_600_000;

/** Over the system's rate limit even after waiting: stop, and carry on at the next run. */
const overLimit = (err: unknown): boolean => err instanceof PmsError && err.status === 429;

/**
 * One sync pass for a firm. `mattersOnly`: the first read straight after Connect, so the firm sees its cases at once;
 * their documents follow on the next scheduled sync. `full`: every matter again, from the first. `deadline` (epoch ms):
 * stop cleanly by then, keeping the place.
 */
export async function syncPms(deps: PmsSyncDeps, tenantId: string, opts: { full?: boolean; mattersOnly?: boolean; deadline?: number } = {}): Promise<PmsSyncSummary> {
  const now = deps.now ?? (() => new Date());
  const out = emptySummary(now());
  const system = deps.api.system;
  const started = now().toISOString();
  const late = () => opts.deadline !== undefined && now().getTime() >= opts.deadline;
  const progress = await deps.store.progress(tenantId, system);
  // From before the first read, so nothing added while the cases are coming across is missed.
  if (deps.api.listChangedDocuments && !progress.documentsSince) await deps.store.saveProgress(tenantId, system, { documentsSince: started });

  const finished =
    (await syncMatters(deps, tenantId, { full: !!opts.full, started, progress, late }, out)) &&
    (opts.mattersOnly || ((await syncFiles(deps, tenantId, { started, since: progress.documentsSince, late }, out)) && (await syncWriteback(deps, tenantId, late, out))));
  if (!finished) out.unfinished = true;
  await deps.store.recordSync(tenantId, system, out);
  return out;
}

/** The matters changed since the last pass, or the rest of a pass that ran out of time. False: stopped part-way. */
async function syncMatters(deps: PmsSyncDeps, tenantId: string, o: { full: boolean; started: string; progress: PmsProgress; late: () => boolean }, out: PmsSyncSummary): Promise<boolean> {
  const system = deps.api.system;
  const chosen = await deps.store.practiceAreas(tenantId, system);
  const since = o.full ? null : await deps.store.mattersWatermark(tenantId, system);
  let cursor = o.full ? null : o.progress.mattersCursor;
  let from = cursor ? o.progress.mattersCursorFrom ?? o.started : o.started;
  for (let first = true; ; first = false) {
    if (o.late()) return false;
    let page;
    try {
      page = await deps.api.listMatters({ updatedSince: since, cursor, limit: MATTERS_PAGE });
    } catch (err) {
      if (overLimit(err)) return false;
      // A kept place the system no longer honours: start this read again.
      if (!first || !cursor || !(err instanceof PmsError) || err.retryable || err.status === 401) throw err;
      cursor = null;
      from = o.started;
      continue;
    }
    for (const m of page.items) {
      if (o.late()) return false;
      try {
        await syncOneMatter(deps, tenantId, m, chosen, out);
      } catch (err) {
        if (overLimit(err)) return false;
        out.errors.push(`matter ${m.number || m.id}: ${(err as Error).message}`);
      }
    }
    cursor = page.next;
    if (!cursor) break;
    await deps.store.saveProgress(tenantId, system, { mattersCursor: cursor, mattersCursorFrom: from });
  }
  await deps.store.setMattersWatermark(tenantId, system, from);
  await deps.store.saveProgress(tenantId, system, { mattersCursor: null, mattersCursorFrom: null });
  return true;
}

/** New documents on every open case. False: stopped part-way (what was read is kept; the rest follows). */
async function syncFiles(deps: PmsSyncDeps, tenantId: string, o: { started: string; since: string | null; late: () => boolean }, out: PmsSyncSummary): Promise<boolean> {
  const system = deps.api.system;
  const refs = await deps.store.mirrors(tenantId, system);
  const listChanged = deps.api.listChangedDocuments?.bind(deps.api);

  if (!listChanged) {
    // No firm-wide list there: each case is asked, from a different one each run, so that none is always last.
    const at = refs.length ? Math.floor(Date.parse(o.started) / 60_000) % refs.length : 0;
    for (const ref of [...refs.slice(at), ...refs.slice(0, at)]) if (!(await caseFiles(deps, tenantId, ref, o.late, out)).done) return false;
    return true;
  }

  const listed = await deps.store.filesListed(tenantId, system);
  if (o.since) {
    const byId = new Map(refs.map((r) => [r.externalId, r]));
    let failed = 0;
    let cursor: string | null = null;
    do {
      if (o.late()) return false;
      try {
        const page: { items: PmsDocument[]; next: string | null } = await listChanged({ updatedSince: o.since, cursor, limit: 200 });
        cursor = page.next;
        for (const d of page.items) {
          const ref = byId.get(d.matterId);
          if (!ref || !listed.has(ref.externalId) || (await deps.store.seen(tenantId, system, 'document', d.id))) continue;
          if (o.late()) return false;
          if (!(await mirrorDocument(deps, tenantId, ref, d, out))) failed += 1;
        }
      } catch (err) {
        if (overLimit(err)) return false;
        throw err;
      }
    } while (cursor);
    if (!failed || Date.parse(o.started) - Date.parse(o.since) > GIVE_UP_MS) await deps.store.saveProgress(tenantId, system, { documentsSince: o.started });
  }

  for (const ref of refs) {
    if (listed.has(ref.externalId)) continue;
    const r = await caseFiles(deps, tenantId, ref, o.late, out);
    if (!r.done) return false;
    if (!r.failed) await deps.store.markFilesListed(tenantId, system, ref.matterId, ref.externalId);
  }
  return true;
}

/** One case's files, all of them. A failure on one case never stops the rest. */
async function caseFiles(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, late: () => boolean, out: PmsSyncSummary): Promise<{ done: boolean; failed: number }> {
  if (late()) return { done: false, failed: 0 };
  try {
    return await syncDocuments(deps, tenantId, ref, out, late);
  } catch (err) {
    if (overLimit(err)) return { done: false, failed: 0 };
    out.errors.push(`matter ${ref.externalId}: ${(err as Error).message}`);
    return { done: true, failed: 1 };
  }
}

/** What the firm has turned on, for every open case: catches up anything not sent as it happened. */
async function syncWriteback(deps: PmsSyncDeps, tenantId: string, late: () => boolean, out: PmsSyncSummary): Promise<boolean> {
  const on = await deps.store.writeback?.options(tenantId, deps.api.system);
  if (!on || !(on.documents || on.notes || on.emails || on.tasks)) return true;
  for (const ref of await deps.store.mirrors(tenantId, deps.api.system)) {
    if (late()) return false;
    try {
      await pushWriteback(deps, tenantId, ref, out);
    } catch (err) {
      out.errors.push(`matter ${ref.externalId}: ${(err as Error).message}`);
    }
  }
  return true;
}

/** Mirror one matter: the row, its parties; a closed one is put to a person. Idempotent. */
export async function syncOneMatter(deps: PmsSyncDeps, tenantId: string, m: PmsMatter, chosen: string[], out: PmsSyncSummary): Promise<{ matterId: string | null }> {
  const system = deps.api.system;
  if (!isConveyancing(m, chosen)) {
    out.skipped += 1;
    return { matterId: null };
  }
  if (m.status === 'closed') {
    await applyClosed(deps, tenantId, m, out);
    return { matterId: null };
  }
  out.matters += 1;
  // The parties first: the clients' names tell a case already found in the mailbox from a neighbour's.
  const parties = await deps.api.matterParties(m.id, m.client).catch((err) => { if (overLimit(err)) throw err; out.errors.push(`parties of ${m.number}: ${(err as Error).message}`); return [] as PmsParty[]; });
  const clientNames = [...new Set([...m.clientNames, ...parties.filter((p) => p.role === 'client').map((p) => p.name)].filter(Boolean))];
  const assignedTo = await deps.store.staffToUser(tenantId, m.responsible);
  const r = await deps.store.upsertMatter(tenantId, system, m, { assignedTo, createdBy: assignedTo ?? deps.systemUserId, clientNames, label: deps.label });
  if (r.created) out.created += 1;
  if (r.linked) out.linked += 1;
  if (parties.length) {
    await deps.store.upsertContacts(tenantId, system, r.matterId, parties);
    out.parties += parties.length;
  }
  return { matterId: r.matterId };
}

/**
 * A mirrored matter the firm has closed there. A closed matter does not say whether it completed or fell through, so
 * nothing is recorded on its word: a person is asked, once, to record the completion or abandon the case here.
 */
export async function applyClosed(deps: PmsSyncDeps, tenantId: string, m: PmsMatter, out: PmsSyncSummary): Promise<void> {
  const system = deps.api.system;
  const ref = await deps.store.matterByExternalId(tenantId, system, m.id);
  if (!ref) { out.skipped += 1; return; } // never mirrored: an old matter, nothing to do
  const key = `${m.id}:closed`;
  if (await deps.store.seen(tenantId, system, 'status_in', key)) return;
  const s = await deps.engine.getState(tenantId, ref.matterId);
  if (s.enrolled && !s.abandoned && !s.completion.confirmedAt) {
    await deps.engine.run(tenantId, ref.matterId, {
      type: 'raise_issue', actor: SYSTEM, kind: 'other', gate: 'none',
      title: `Closed in ${deps.label}`,
      detail: `${deps.label} shows matter ${m.number || m.id} closed. If it completed, record the completion here. If it fell through, abandon the case here so nothing more is chased.`,
    });
  }
  await deps.store.markSeen(tenantId, system, ref.matterId, 'status_in', key, 'closed');
  out.ended += 1;
}

/** Every document on the matter not yet here, oldest first, mirrored with its bytes and read. */
export async function syncDocuments(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, out: PmsSyncSummary, late: () => boolean = () => false): Promise<{ done: boolean; failed: number }> {
  const system = deps.api.system;
  const fresh: PmsDocument[] = [];
  let cursor: string | null = null;
  do {
    const page = await deps.api.listDocuments(ref.externalId, { cursor, limit: 100 });
    cursor = page.next;
    for (const d of page.items) if (!(await deps.store.seen(tenantId, system, 'document', d.id))) fresh.push(d);
  } while (cursor);
  fresh.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  let failed = 0;
  for (const d of fresh) {
    if (late()) return { done: false, failed };
    if (!(await mirrorDocument(deps, tenantId, ref, d, out))) failed += 1;
  }
  return { done: true, failed };
}

/** One document, with its bytes, read once. False: it failed, and is tried again. Over the rate limit, it throws. */
async function mirrorDocument(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, d: PmsDocument, out: PmsSyncSummary): Promise<boolean> {
  const system = deps.api.system;
  try {
    const { documentId, created } = await deps.store.upsertDocument(tenantId, system, ref.matterId, d, () => deps.api.downloadDocument(d.id));
    // One we wrote there ourselves is already here: stamped, never read again.
    if (created) await read(deps, tenantId, ref.matterId, documentId, d, out);
    await deps.store.markSeen(tenantId, system, ref.matterId, 'document', d.id, d.folder);
    if (created) out.documents += 1;
    return true;
  } catch (err) {
    if (overLimit(err)) throw err;
    out.errors.push(`document ${d.name}: ${(err as Error).message}`);
    return false;
  }
}

async function read(deps: PmsSyncDeps, tenantId: string, matterId: string, documentId: string, d: PmsDocument, out: PmsSyncSummary): Promise<void> {
  const like: Parameters<typeof hintFor>[0] = { id: d.id, caseId: '', fileName: d.name, category: d.folder, mimeType: d.mimeType, sizeBytes: d.sizeBytes, uploadedBy: 'unknown', createdAt: d.createdAt };
  if (notForTheReader(like)) return;
  if (deps.ingest) {
    await deps.ingest(tenantId, matterId, documentId).catch((err) => out.errors.push(`document ${d.name}: ${(err as Error).message}`));
    return;
  }
  const hint = hintFor(like);
  if (!hint) return;
  const state = await deps.engine.getState(tenantId, matterId);
  if (!state.enrolled) return;
  await runAction(deps.engine, tenantId, matterId, documentId, routeClassification(state, { ...hint, reason: `${deps.label} folder or file name` })).catch((err) => out.errors.push(`document ${d.name}: ${(err as Error).message}`));
}

async function pushWriteback(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, out: PmsSyncSummary): Promise<void> {
  if (!deps.store.writeback) return;
  const state = await deps.engine.getState(tenantId, ref.matterId).catch(() => null);
  const r = await writeBackToPms(deps.api, deps.store.writeback, tenantId, ref, state, deps.log);
  out.documentsOut += r.documents;
  out.notesOut += r.notes;
  out.emailsOut += r.emails;
  out.tasksOut += r.tasks;
}
