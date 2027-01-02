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
 * Polling with a watermark, because both systems filter matters by when they changed. Idempotent: every fact is keyed on
 * the system's own id in pms_applied, so nothing lands twice however often it runs.
 *
 * Nothing here decides anything about the conveyance. The engine does that from the documents, and a person approves.
 */
import type { EngineService } from '../../engine/service';
import { routeClassification, runAction } from '../../engine/ingest';
import { SYSTEM } from '../../engine/types';
import { hintFor, notForTheReader } from '../intouch/sync';
import { mappingApproved } from '../intouch/task-steps';
import { applyTicks } from '../task-ticks';
import { isConveyancing } from './mapping';
import { writeBackToPms, type PmsWritebackStore } from './writeback';
import type { PmsApi, PmsDocument, PmsMatter, PmsParty, PmsStaff, PmsSyncSummary, PmsSystemKey } from './types';

export interface PmsMirrorRef {
  matterId: string;
  externalId: string;
}

export interface PmsMirrorStore {
  /** Upsert the matter row (or link a case already found in the mailbox). Enrols a new one. */
  upsertMatter(tenantId: string, system: PmsSystemKey, m: PmsMatter, extras: { assignedTo: string | null; createdBy: string | null; clientNames: string[]; label: string }): Promise<{ matterId: string; created: boolean; linked: boolean }>;
  matterByExternalId(tenantId: string, system: PmsSystemKey, externalId: string): Promise<PmsMirrorRef | null>;
  upsertContacts(tenantId: string, system: PmsSystemKey, matterId: string, parties: PmsParty[]): Promise<void>;
  /** Mirror a document with its bytes (`fetchBytes` is called only for a new one). */
  upsertDocument(tenantId: string, system: PmsSystemKey, matterId: string, d: PmsDocument, fetchBytes: () => Promise<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>): Promise<{ documentId: string; created: boolean }>;
  staffToUser(tenantId: string, staff: PmsStaff | null): Promise<string | null>;
  seen(tenantId: string, system: PmsSystemKey, kind: 'document' | 'status_in' | 'task_in', externalId: string): Promise<boolean>;
  markSeen(tenantId: string, system: PmsSystemKey, matterId: string | null, kind: 'document' | 'status_in' | 'task_in', externalId: string, detail?: string | null): Promise<void>;
  /** A task unticked there: read again if it is ticked again. */
  forget?(tenantId: string, system: PmsSystemKey, kind: 'task_in', externalId: string): Promise<void>;
  mattersWatermark(tenantId: string, system: PmsSystemKey): Promise<string | null>;
  setMattersWatermark(tenantId: string, system: PmsSystemKey, iso: string): Promise<void>;
  /** Every open mirrored matter: their documents are read on every sync, whether the matter changed or not. */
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

/**
 * One sync pass for a firm. `mattersOnly`: the first read straight after Connect, so the firm sees its cases at once;
 * their documents follow on the next scheduled sync.
 */
export async function syncPms(deps: PmsSyncDeps, tenantId: string, opts: { full?: boolean; mattersOnly?: boolean } = {}): Promise<PmsSyncSummary> {
  const now = deps.now ?? (() => new Date());
  const out = emptySummary(now());
  const system = deps.api.system;
  const since = opts.full ? null : await deps.store.mattersWatermark(tenantId, system);
  const started = now().toISOString();
  const chosen = await deps.store.practiceAreas(tenantId, system);

  let cursor: string | null = null;
  do {
    const page = await deps.api.listMatters({ updatedSince: since, cursor, limit: 100 });
    cursor = page.next;
    for (const m of page.items) {
      try {
        await syncOneMatter(deps, tenantId, m, chosen, out);
      } catch (err) {
        out.errors.push(`matter ${m.number || m.id}: ${(err as Error).message}`);
      }
    }
  } while (cursor);

  for (const ref of opts.mattersOnly ? [] : await deps.store.mirrors(tenantId, system)) {
    try {
      await syncDocuments(deps, tenantId, ref, out);
      await syncTasks(deps, tenantId, ref, out);
      await pushWriteback(deps, tenantId, ref, out);
    } catch (err) {
      out.errors.push(`matter ${ref.externalId}: ${(err as Error).message}`);
    }
  }

  await deps.store.setMattersWatermark(tenantId, system, started);
  await deps.store.recordSync(tenantId, system, out);
  return out;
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
  const parties = await deps.api.matterParties(m.id).catch((err) => { out.errors.push(`parties of ${m.number}: ${(err as Error).message}`); return [] as PmsParty[]; });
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
export async function syncDocuments(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, out: PmsSyncSummary): Promise<void> {
  const system = deps.api.system;
  const fresh: PmsDocument[] = [];
  let cursor: string | null = null;
  do {
    const page = await deps.api.listDocuments(ref.externalId, { cursor, limit: 100 });
    cursor = page.next;
    for (const d of page.items) if (!(await deps.store.seen(tenantId, system, 'document', d.id))) fresh.push(d);
  } while (cursor);
  fresh.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  for (const d of fresh) {
    try {
      const { documentId, created } = await deps.store.upsertDocument(tenantId, system, ref.matterId, d, () => deps.api.downloadDocument(d.id));
      // One we wrote there ourselves is already here: stamped, never read again.
      if (created) await read(deps, tenantId, ref.matterId, documentId, d, out);
      await deps.store.markSeen(tenantId, system, ref.matterId, 'document', d.id, d.folder);
      if (created) out.documents += 1;
    } catch (err) {
      out.errors.push(`document ${d.name}: ${(err as Error).message}`);
    }
  }
}

/** The tasks the firm has ticked there, each read once onto the case through its approved task mapping (../task-ticks.ts). Tasks CONVEYi made there are decided here, never by ticking them. */
export async function syncTasks(deps: PmsSyncDeps, tenantId: string, ref: PmsMirrorRef, out: PmsSyncSummary): Promise<void> {
  const system = deps.api.system, store = deps.store;
  const map = (await store.writeback?.taskMap?.(tenantId, system)) ?? {};
  if (!mappingApproved(map)) return;
  const tasks = (await deps.api.listTasks(ref.externalId)).filter((t) => !/^CONVEYi:/.test(t.name));
  out.tasksIn = (out.tasksIn ?? 0) + await applyTicks({
    engine: deps.engine, systemUserId: deps.systemUserId, source: deps.label, log: deps.log,
    store: {
      seen: (id) => store.seen(tenantId, system, 'task_in', id),
      markSeen: (id, name) => store.markSeen(tenantId, system, ref.matterId, 'task_in', id, name),
      forget: async (id) => { await store.forget?.(tenantId, system, 'task_in', id); },
    },
  }, tenantId, ref.matterId, tasks, map);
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
