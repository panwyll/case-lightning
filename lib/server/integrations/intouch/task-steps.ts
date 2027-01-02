/**
 * A firm's own tasks in its case system (InTouch, Clio, Actionstep, LEAP) and the steps they stand for
 * (docs/spec/case-systems.md). The steps themselves are engine/case-system-steps.ts; this is the firm's mapping of its
 * task names to them (Integrations → Task Mapping), used both ways once an admin has approved it:
 *
 *   - a step done in CONVEYi ticks the firm's task or tasks for it (writeback.ts);
 *   - a task ticked there shows on the case here (task-ticks.ts).
 *
 * The map is step → exact task names, one to a line (a firm often has one task for each search), or 'none'. A step the
 * map says nothing about falls back to the first open task whose name reads as it; never one mapped to another step, and
 * never a guess when nothing reads as it.
 */
import type { NoteCommand } from '../../engine/types';
import { CASE_SYSTEM_STEPS, type CaseSystemStep } from '../../engine/case-system-steps';
import type { MatterState, SearchType } from '../../engine/types';
export { stepOf, TASK_EVENT_TYPES } from '../../engine/case-system-steps';

export type TaskStep = CaseSystemStep;
export const TASK_STEPS = CASE_SYSTEM_STEPS;

/** A task as any case system lists it. */
export interface CaseTask { id: string; name: string; completed: boolean }

const norm = (x: string) => x.trim().toLowerCase();
/** The task names a step is mapped to; null where the map says nothing about it. */
export const namesFor = (map: Record<string, string>, key: string): string[] | null => (map[key] == null ? null : map[key] === 'none' ? [] : map[key].split('\n').map((x) => x.trim()).filter(Boolean));

/** The step a task's name reads as: the most particular one that fits. */
export function stepByName(name: string): TaskStep | null {
  const fits = TASK_STEPS.filter((s) => s.words.test(name) && !(s.not && s.not.test(name)));
  // "Draft transfer approved" is the approval, "mortgage deed signed" the deed: a step named after more of the words wins.
  const score = (s: TaskStep) => (name.match(s.words)?.[0].length ?? 0);
  return fits.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** The searches a task names ("Order drainage search"); empty where it is about all of them. */
const SEARCH_WORDS: Array<[RegExp, SearchType[]]> = [
  [/\bllc ?1\b/i, ['LLC1']], [/\bcon ?29\b/i, ['CON29']], [/\blocal\b/i, ['LLC1', 'CON29']], [/\b(water|drainage)\b/i, ['DRAINAGE_WATER']], [/\benviro/i, ['ENVIRONMENTAL']],
  [/\bchancel/i, ['CHANCEL']], [/\b(coal|mining|tin|brine)\b/i, ['MINING']], [/\bflood/i, ['FLOOD']], [/\bhighways?\b/i, ['HIGHWAYS']], [/\bplanning\b/i, ['PLANNING']],
];
export const searchesNamed = (name: string): SearchType[] => [...new Set(SEARCH_WORDS.filter(([r]) => r.test(name)).flatMap(([, t]) => t))];

/**
 * The open tasks a step completes: every one the firm mapped to it, else the first open task whose name reads as the
 * step. Empty when nothing fits: nothing is completed on a guess.
 */
export function tasksForStep(step: TaskStep, tasks: CaseTask[], map: Record<string, string> = {}): CaseTask[] {
  const open = tasks.filter((t) => !t.completed && t.name);
  const chosen = namesFor(map, step.key);
  if (chosen) return open.filter((t) => chosen.some((c) => norm(c) === norm(t.name)));
  const taken = new Set(TASK_STEPS.flatMap((s) => namesFor(map, s.key) ?? []).map(norm));
  const t = open.find((x) => !taken.has(norm(x.name)) && step.words.test(x.name) && !(step.not && step.not.test(x.name)));
  return t ? [t] : [];
}
export const taskForStep = (step: TaskStep, tasks: CaseTask[], map: Record<string, string> = {}): CaseTask | null => tasksForStep(step, tasks, map)[0] ?? null;

const SEARCH_STEPS = new Set(['searches_ordered', 'searches_back']);
/** Whether the case is far enough for this task to be ticked: a task for one search needs that search, a task for them all needs them all. */
export function stepReady(step: TaskStep, task: CaseTask, s: MatterState): boolean {
  const only = SEARCH_STEPS.has(step.key) ? searchesNamed(task.name) : [];
  if (only.length) return only.every((t) => { const st = s.searches?.[t]?.status; return !!st && (step.key === 'searches_ordered' || ['cleared', 'reviewed', 'resolved'].includes(st)); });
  return !step.whole || step.whole(s);
}

// ───────────── the mapping, approved; and InTouch → CONVEYi ─────────────

/**
 * A firm's task mapping is used in either direction only once an admin has approved it (Integrations → InTouch → Task
 * Mapping). Approval stores every step's task by name (or 'none'), with who approved it and when, in the same map.
 */
export const APPROVED_AT = '__approvedAt';
export const APPROVED_BY = '__approvedBy';
export const mappingApproved = (map: Record<string, string> | null | undefined): boolean => !!map?.[APPROVED_AT];

/** The step a task stands for, by the approved mapping only (an exact name, ignoring case). Never by its wording alone. */
export function approvedStepForTask(taskName: string, map: Record<string, string> | null | undefined): TaskStep | null {
  if (!mappingApproved(map)) return null;
  const name = taskName.trim().toLowerCase();
  return TASK_STEPS.find((s) => (namesFor(map!, s.key) ?? []).some((v) => norm(v) === name)) ?? null;
}

/** What the case needs to know about a step, for the two ways a ticked InTouch task is used. */
interface CaseFacts {
  transactionType?: string | null;
  requiredSearches?: readonly string[] | null;
  searches?: Record<string, unknown> | null;
  enquiries?: Record<string, unknown> | null;
  contractPack?: { sentAt?: string | null } | null;
  reportOnTitle?: { status?: string | null } | null;
  postCompletion?: { sdltSubmittedAt?: string | null; ap1SubmittedAt?: string | null } | null;
  exchange?: { exchangedAt?: string | null } | null;
  completion?: { confirmedAt?: string | null } | null;
}

/**
 * While a case is being placed: the checklist steps (placement.ts) a ticked InTouch task shows done. They are preselected
 * for the person confirming where the case is, never recorded on their own. Steps with no checklist step give nothing.
 */
export function placementStepsFor(stepKey: string, s: CaseFacts): string[] {
  switch (stepKey) {
    case 'id_check': return ['id_check'];
    case 'source_of_funds': return ['proof_of_funds'];
    case 'title': return ['title'];
    case 'searches_back': return (s.requiredSearches ?? []).map((t) => `search:${t}`);
    case 'property_forms': return ['property_forms'];
    case 'contract_pack': return ['contract_pack'];
    case 'enquiries_answered': return ['enquiries'];
    case 'mortgage_offer': return ['mortgage'];
    case 'report_on_title': return ['report_on_title'];
    case 'deposit': return ['deposit'];
    default: return [];
  }
}

/**
 * On a live case: a ticked InTouch task for one of the firm's own acts becomes a line a person approves (the same lines its
 * sent email gives, notes.ts record_firm_act), unless the case already shows it done. Checks (ID, title, search results,
 * forms, the offer) are never taken from a tick: they come from the documents.
 */
export function lineForTick(stepKey: string, s: CaseFacts, source = 'InTouch'): { command: NoteCommand; summary: string } | null {
  const seller = (s.transactionType ?? '').endsWith('_sale');
  switch (stepKey) {
    case 'searches_ordered': {
      const req = s.requiredSearches ?? [];
      if (!req.length || req.every((t) => !!s.searches?.[t])) return null;
      return { command: { type: 'record_firm_act', act: 'searches_ordered', detail: source }, summary: 'The searches have been ordered' };
    }
    case 'enquiries_raised':
      return Object.keys(s.enquiries ?? {}).length ? null : { command: { type: 'record_firm_act', act: 'enquiries_raised', detail: null }, summary: "Enquiries have been raised with the seller's solicitor" };
    case 'contract_pack':
      return !seller || s.contractPack?.sentAt ? null : { command: { type: 'record_firm_act', act: 'contract_pack_sent', detail: null }, summary: "The contract pack has gone to the buyer's solicitor" };
    case 'report_on_title':
      return seller || s.reportOnTitle?.status === 'sent' ? null : { command: { type: 'record_firm_act', act: 'report_on_title_sent', detail: null }, summary: 'The report on title has gone to the client' };
    case 'sdlt':
      return s.postCompletion?.sdltSubmittedAt ? null : { command: { type: 'record_firm_act', act: 'sdlt_submitted', detail: null }, summary: 'The SDLT return has been submitted' };
    case 'registration_submitted':
      return s.postCompletion?.ap1SubmittedAt ? null : { command: { type: 'record_firm_act', act: 'ap1_submitted', detail: null }, summary: 'The application to register has been lodged' };
    case 'exchanged':
      return s.exchange?.exchangedAt ? null : { command: { type: 'record_exchange', completionDate: null }, summary: 'Contracts are exchanged' };
    case 'completed':
      return s.completion?.confirmedAt ? null : { command: { type: 'record_completion' }, summary: 'Completion has taken place' };
    default:
      return null;
  }
}
