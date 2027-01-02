/**
 * CONVEYi → Clio or Actionstep: write-back, so the firm's own case system stays its record. Four things, each off until
 * the firm turns it on (pms_connection):
 *
 *   - documents: what CONVEYi files on a mirrored case (letters it generated, emails filed, the client's uploads to our
 *     forms) goes onto the matter there. Never drafts, internal working papers or raw bank data. Each is stamped with
 *     the system's id for it, so the next sync never mirrors it back;
 *   - notes: one line on the matter for each significant thing the engine records (stage moves, searches ordered,
 *     chases, client updates, enquiries, issues, exchange, completion);
 *   - emails: every email CONVEYi sent on the case, filed on the matter as it went;
 *   - tasks: a decision waiting for a person here is a task on the matter there, for the fee earner, with the link to
 *     decide it; once decided here, the task is completed there. Deciding is never done by ticking the task.
 *
 * Only for a case the engine runs, never in shadow mode; once each (keyed in pms_applied); a failure stops that kind for
 * this pass and the next sync tries again.
 */
import { mappingApproved, TASK_EVENT_TYPES } from '../intouch/task-steps';
import { tickOff } from '../task-ticks';
import { INTOUCH_NOTE, NOT_SENT_TO_INTOUCH } from '../intouch/writeback';
import { surfacedDecisions, type EngineEvent, type MatterState } from '../../engine/types';
import { plainLine } from './mapping';
import type { PmsApi, PmsSystemKey } from './types';

export interface PmsWritebackOptions { documents: boolean; notes: boolean; emails: boolean; tasks: boolean }

export interface PmsWritebackStore {
  options(tenantId: string, system: PmsSystemKey): Promise<PmsWritebackOptions>;
  outgoingDocuments(tenantId: string, matterId: string): Promise<Array<{ id: string; fileName: string; docType: string | null }>>;
  documentBytes(tenantId: string, documentId: string): Promise<{ name: string; bytes: Buffer; contentType: string } | null>;
  /** Our document now exists there as `externalId`. */
  documentSent(tenantId: string, system: PmsSystemKey, matterId: string, documentId: string, externalId: string): Promise<void>;
  unnotedEvents(tenantId: string, system: PmsSystemKey, matterId: string, types: string[], kind?: 'note_out' | 'step_out'): Promise<EngineEvent[]>;
  outgoingEmails(tenantId: string, system: PmsSystemKey, matterId: string): Promise<Array<{ id: string; at: string; subject: string; text: string; to: string | null; from: string | null }>>;
  /** What the firm's own tasks mean here, approved (../intouch/task-steps.ts). */
  taskMap?(tenantId: string, system: PmsSystemKey): Promise<Record<string, string>>;
  /** Decisions already made a task there, with the task's id, and whether it has been completed. */
  decisionTasks(tenantId: string, system: PmsSystemKey, matterId: string): Promise<Array<{ eventId: string; taskId: string; done: boolean }>>;
  mark(tenantId: string, system: PmsSystemKey, matterId: string, kind: 'note_out' | 'email_out' | 'task_out' | 'task_done' | 'step_out' | 'task_in', externalId: string, detail?: string | null): Promise<void>;
  /** The fee earner's id in the system, to give the task to; null to leave it unassigned. */
  assigneeFor(tenantId: string, system: PmsSystemKey, matterId: string): Promise<string | null>;
  decisionLink(eventId: string): string;
}

export interface PmsWritebackResult { documents: number; notes: number; emails: number; tasks: number }

const kindLabel = (k: string) => k.replace(/_/g, ' ');

export async function writeBackToPms(api: PmsApi, store: PmsWritebackStore, tenantId: string, ref: { matterId: string; externalId: string }, state: MatterState | null, log: (m: string, d?: unknown) => void): Promise<PmsWritebackResult> {
  const out: PmsWritebackResult = { documents: 0, notes: 0, emails: 0, tasks: 0 };
  if (!state || !state.enrolled || state.shadowMode) return out;
  const system = api.system;
  const opts = await store.options(tenantId, system);

  if (opts.documents) {
    for (const d of (await store.outgoingDocuments(tenantId, ref.matterId)).filter((x) => !NOT_SENT_TO_INTOUCH.has(x.docType ?? ''))) {
      const file = await store.documentBytes(tenantId, d.id).catch(() => null);
      if (!file) continue;
      try {
        const { id } = await api.uploadDocument(ref.externalId, { fileName: file.name || d.fileName, mimeType: file.contentType, bytes: file.bytes });
        await store.documentSent(tenantId, system, ref.matterId, d.id, id);
        out.documents += 1;
      } catch (err) { log(`document ${d.id} not sent (tried again next sync)`, err); break; }
    }
  }

  if (opts.notes) {
    for (const e of await store.unnotedEvents(tenantId, system, ref.matterId, Object.keys(INTOUCH_NOTE))) {
      const line = INTOUCH_NOTE[e.type]?.(e.payload as Record<string, unknown>);
      if (!line) { await store.mark(tenantId, system, ref.matterId, 'note_out', e.id); continue; }
      try {
        const n = await api.addNote(ref.externalId, { subject: `CONVEYi: ${plainLine(line).slice(0, 80)}`, body: `${plainLine(line)}\n\nRecorded by CONVEYi on ${e.createdAt.slice(0, 16).replace('T', ' ')}.` });
        await store.mark(tenantId, system, ref.matterId, 'note_out', e.id, n.id);
        out.notes += 1;
      } catch (err) { log(`note for event ${e.id} not sent (tried again next sync)`, err); break; }
    }
  }

  if (opts.emails) {
    for (const m of await store.outgoingEmails(tenantId, system, ref.matterId)) {
      try {
        const r = await api.fileEmail(ref.externalId, { subject: m.subject || '(no subject)', body: m.text, to: m.to, from: m.from, at: m.at });
        await store.mark(tenantId, system, ref.matterId, 'email_out', m.id, r.id);
        out.emails += 1;
      } catch (err) { log(`email ${m.id} not filed (tried again next sync)`, err); break; }
    }
  }

  if (opts.tasks) {
    const open = new Map(surfacedDecisions(state).filter((d) => d.kind !== 'auto_clear').map((d) => [d.eventId, d]));
    const tasked = await store.decisionTasks(tenantId, system, ref.matterId);
    const has = new Set(tasked.map((t) => t.eventId));
    try {
      // Decided here since: the task there is done.
      for (const t of tasked) {
        if (t.done || open.has(t.eventId)) continue;
        await api.completeTask(t.taskId);
        await store.mark(tenantId, system, ref.matterId, 'task_done', t.eventId, t.taskId);
        out.tasks += 1;
      }
      // Waiting for a person: a task for the fee earner.
      let assignee: string | null | undefined;
      for (const d of open.values()) {
        if (has.has(d.eventId)) continue;
        assignee ??= await store.assigneeFor(tenantId, system, ref.matterId).catch(() => null);
        const subject = d.subject ? `: ${String(d.subject).replace(/^[a-z_]+:/, '')}` : '';
        const summary = (d.summary ?? '').split('\n').find((l) => l.trim())?.trim() ?? '';
        const t = await api.createTask(ref.externalId, {
          name: plainLine(`CONVEYi: decide ${kindLabel(d.kind)}${subject}`).slice(0, 120),
          description: plainLine(`${summary}\n\nThe source and the options are in CONVEYi. Decide it there and this task is completed for you:\n${store.decisionLink(d.eventId)}`),
          assigneeId: assignee ?? null,
        });
        await store.mark(tenantId, system, ref.matterId, 'task_out', d.eventId, t.id);
        out.tasks += 1;
      }
    } catch (err) { log('decision task not written (tried again next sync)', err); }
  }
  // A step done here ticks the firm's own task for it, once an admin has approved what its tasks mean.
  const map = opts.tasks ? (await store.taskMap?.(tenantId, system)) ?? {} : {};
  if (mappingApproved(map)) {
    out.tasks += await tickOff({
      tasks: async () => (await api.listTasks(ref.externalId)).filter((t) => !/^CONVEYi:/.test(t.name)),
      complete: (id) => api.completeTask(id),
      done: (id) => store.mark(tenantId, system, ref.matterId, 'step_out', id),
      ticked: (id, name) => store.mark(tenantId, system, ref.matterId, 'task_in', id, `CONVEYi: ${name}`),
      source: api.system, log,
    }, state, await store.unnotedEvents(tenantId, system, ref.matterId, TASK_EVENT_TYPES, 'step_out'), map);
  }
  return out;
}
