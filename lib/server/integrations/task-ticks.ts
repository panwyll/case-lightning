/**
 * The tasks a firm ticks in its own case system, read onto the case (docs/spec/case-systems.md). Shared by InTouch, Clio,
 * Actionstep and LEAP: each hands over its tasks for a matter and where it keeps what it has read.
 *
 *   - while a case is being placed: they preselect the checklist a person confirms;
 *   - something ordered there (searches, K16, OS1, through InfoTrack inside the case system): recorded here as ordered
 *     there, so nobody orders it twice and its result is what the case waits for;
 *   - a step on the Tasks list: its row says it is ticked there, and opens the form that records it;
 *   - something the case is waiting for: its chase stops, and a task asks for the paper or the record (due.ts);
 *   - an act of the firm's own with no row yet: a line a person approves;
 *   - anything else, mapped or not: on the case's activity, so nothing ticked disappears.
 *
 * A tick never records a check, a signature, money or a date as done. Unticked there: taken off here. What CONVEYi ticked
 * itself is marked as read by the write-back, so it never comes back as the firm's.
 */
import type { EngineService } from '../engine/service';
import { SYSTEM, type EngineEvent, type MatterState, type SearchType } from '../engine/types';
import { dueSteps } from '../engine/due';
import { requestOf, tickForRow } from '../engine/case-system-steps';
import { approvedStepForTask, lineForTick, mappingApproved, namesFor, placementStepsFor, searchesNamed, stepOf, stepReady, tasksForStep, type CaseTask } from './intouch/task-steps';

export interface TickStore {
  seen(taskId: string): Promise<boolean>;
  markSeen(taskId: string, name: string): Promise<void>;
  /** Unticked there: read again if it is ticked again. */
  forget?(taskId: string): Promise<void>;
}

const skippable = (err: unknown): boolean => /does not apply|is only valid at|not enrolled|manual handling/i.test(err instanceof Error ? err.message : '');

/** What was ordered there, by the step and the task's own name. */
function ordersFor(stepKey: string, name: string, s: MatterState): { searches: SearchType[]; completion: Array<'os1' | 'k16'> } {
  if (stepKey === 'searches_ordered') {
    const named = searchesNamed(name);
    return { searches: (named.length ? named : s.requiredSearches).filter((t) => !s.searches[t]), completion: [] };
  }
  const ordered = s.preCompletion.ordered ?? {};
  const both = stepKey === 'priority_search' && /pre[- ]?completion/i.test(name) && !/\b(os1|os2)\b/i.test(name);
  const want = stepKey === 'bankruptcy_search' ? ['k16' as const] : stepKey === 'priority_search' ? (both && s.hasLender ? ['os1' as const, 'k16' as const] : ['os1' as const]) : [];
  return { searches: [], completion: want.filter((k) => !ordered[k] && !(k === 'os1' ? s.preCompletion.prioritySearchAt : s.preCompletion.bankruptcySearchAt)) };
}

export async function applyTicks(d: { engine: EngineService; systemUserId: string | null; source: string; store: TickStore; log: (m: string, x?: unknown) => void }, tenantId: string, matterId: string, tasks: CaseTask[], map: Record<string, string>): Promise<number> {
  // Nothing is read until an admin has approved what the firm's tasks mean.
  if (!mappingApproved(map)) return 0;
  const state = await d.engine.getState(tenantId, matterId);
  if (!state.enrolled) return 0;
  const fresh: Array<{ id: string; name: string; step: string | null }> = [];
  for (const t of tasks) {
    if (!t.completed || !t.name?.trim() || (await d.store.seen(t.id))) continue;
    fresh.push({ id: t.id, name: t.name.trim(), step: approvedStepForTask(t.name, map)?.key ?? null });
  }
  const open = new Set(tasks.filter((t) => !t.completed).map((t) => t.id));
  const unticked = Object.keys(state.caseTicks ?? {}).filter((id) => open.has(id));
  if (!fresh.length && !unticked.length) return 0;
  const run = async (cmd: Parameters<EngineService['run']>[2]) => {
    try { await d.engine.run(tenantId, matterId, cmd); } catch (err) { if (!skippable(err)) d.log(`a task ticked in ${d.source} could not be recorded`, err); }
  };
  await d.engine.run(tenantId, matterId, { type: 'case_tasks_ticked', actor: SYSTEM, source: d.source, ticked: fresh.map((t) => ({ taskId: t.id, task: t.name, step: t.step })), unticked });
  for (const id of unticked) await d.store.forget?.(id);

  if (state.placement?.status === 'placing') {
    const steps = fresh.flatMap((t) => (t.step ? placementStepsFor(t.step, state).map((step) => ({ step, label: t.name })) : []));
    if (steps.length) await run({ type: 'report_steps_done', actor: SYSTEM, source: d.source, steps });
  } else {
    for (const t of fresh) {
      if (!t.step) continue;
      const o = ordersFor(t.step, t.name, await d.engine.getState(tenantId, matterId));
      for (const searchType of o.searches) await run({ type: 'record_search_ordered', actor: SYSTEM, searchType, provider: d.source, reference: null });
      for (const search of o.completion) await run({ type: 'order_completion_search', actor: SYSTEM, search, via: 'case_system', reference: null });
    }
    // One task for each thing: a tick with its own row on the Tasks list shows there, and only one without is a line to approve.
    const now = await d.engine.getState(tenantId, matterId);
    const rows = new Set([...dueSteps(now, new Date()).map((x) => tickForRow(now, { due: x.key })?.taskId), ...Object.values(now.decisions).filter((x) => x.status === 'pending').map((x) => tickForRow(now, { decision: x.kind, request: x.kind === 'proposal' ? requestOf(now, x.eventId) : undefined })?.taskId)]);
    const lines = fresh.flatMap((t) => { const l = t.step && !rows.has(t.id) ? lineForTick(t.step, now, d.source) : null; return l ? [{ task: t.name, ...l }] : []; });
    if (lines.length && d.systemUserId) await d.engine.recordCaseSystemTicks(tenantId, matterId, { actor: d.systemUserId, source: d.source, lines });
  }
  for (const t of fresh) await d.store.markSeen(t.id, t.name);
  return fresh.length;
}

/**
 * The other way: a step done here ticks the firm's own task or tasks for it there, so nobody ticks it off twice. `events`
 * are those that can finish a step and have not been looked at; the matter's tasks are read once, and only when there is
 * something to tick. One task for all the searches (or enquiries) waits for the last of them; a task for one search, for
 * that one. Returns how many were ticked.
 */
export async function tickOff(d: { tasks(): Promise<CaseTask[]>; complete(taskId: string): Promise<void>; /** This event needs nothing more there. */ done(eventId: string): Promise<void>; /** Ours, not the firm's: never read back as a task they ticked. */ ticked?(taskId: string, name: string): Promise<void>; source: string; log: (m: string, x?: unknown) => void }, state: MatterState, events: EngineEvent[], map: Record<string, string>): Promise<number> {
  if (!mappingApproved(map)) return 0;
  let n = 0;
  let tasks: CaseTask[] | null = null;
  for (const e of events) {
    const step = stepOf(e.type, e.payload as Record<string, unknown>);
    try {
      if (step) {
        const own = (namesFor(map, step.key) ?? []).some((x) => searchesNamed(x).length);
        if (step.whole && !own && !step.whole(state)) continue;
        tasks ??= await d.tasks();
        const mine = tasksForStep(step, tasks, map);
        const ready = mine.filter((t) => stepReady(step, t, state));
        for (const t of ready) {
          await d.complete(t.id);
          t.completed = true;
          await d.ticked?.(t.id, t.name);
          n += 1;
        }
        if (ready.length < mine.length) continue;
      }
      await d.done(e.id);
    } catch (err) { d.log(`task for event ${e.id} not completed in ${d.source} (retried next sync)`, err); break; }
  }
  return n;
}
