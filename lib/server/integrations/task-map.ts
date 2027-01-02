/**
 * Task Mapping (Integrations → InTouch, Clio, Actionstep): the firm's own task names, read from its most recent cases,
 * and the step each means here. Shown as the firm knows them: its tasks down the side, one choice each, so several tasks
 * can mean one step (a task for each search) and a task that means nothing here is seen to. Nothing uses it until an admin
 * approves it (intouch/task-steps.ts mappingApproved).
 */
import { suggestTaskSteps } from '../ai';
import { APPROVED_AT, APPROVED_BY, mappingApproved, namesFor, stepByName, TASK_STEPS } from './intouch/task-steps';

/** The tasks an admin has said mean no step here, one to a line: kept so a task new since then shows as new. */
export const NO_STEP = '__none';

export interface TaskMapView {
  connected: boolean;
  tasks: Array<{ name: string; step: string | null; source: 'approved' | 'wording' | 'ai' | 'none' | 'new' }>;
  steps: Array<{ key: string; label: string; phase: string }>;
  approved: { at: string; by: string | null } | null;
}

/** Cases whose task lists are read for the firm's own task names: enough to see its whole workflow. */
export const CASES_READ = 25;

export async function taskNames(caseIds: string[], read: (id: string) => Promise<Array<{ name: string }>>): Promise<string[]> {
  const names = new Map<string, string>();
  for (let i = 0; i < caseIds.length; i += 5) {
    const lists = await Promise.all(caseIds.slice(i, i + 5).map((c) => read(c).catch(() => [])));
    for (const list of lists) for (const t of list) { const n = t.name?.trim(); if (n && !/^CONVEYi:/.test(n) && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), n); }
  }
  return [...names.values()];
}

export async function taskMapView(user: { userId: string; tenantId: string }, names: string[], map: Record<string, string>): Promise<TaskMapView> {
  const approved = mappingApproved(map) ? { at: map[APPROVED_AT], by: map[APPROVED_BY] ?? null } : null;
  const chosen = new Map<string, string>();
  for (const s of TASK_STEPS) for (const n of namesFor(map, s.key) ?? []) chosen.set(n.toLowerCase(), s.key);
  const none = new Set((map[NO_STEP] ?? '').split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean));
  const here = new Set(names.map((n) => n.toLowerCase()));
  // One already approved and not on the cases just read is still the firm's.
  const all = [...names, ...TASK_STEPS.flatMap((s) => namesFor(map, s.key) ?? []).filter((n) => !here.has(n.toLowerCase()))];
  const rows: TaskMapView['tasks'] = all.map((name) => {
    const k = name.toLowerCase();
    if (chosen.has(k)) return { name, step: chosen.get(k)!, source: 'approved' as const };
    if (none.has(k)) return { name, step: null, source: 'approved' as const };
    const s = stepByName(name);
    return { name, step: s?.key ?? null, source: approved && map[NO_STEP] != null ? ('new' as const) : s ? ('wording' as const) : ('none' as const) };
  });
  const spare = rows.filter((r) => !r.step && r.source !== 'approved').slice(0, 200);
  if (spare.length) {
    const read = await suggestTaskSteps({ ...user, names: spare.map((r) => r.name), steps: TASK_STEPS.map((s) => ({ key: s.key, label: s.label })) }).catch(() => []);
    for (const r of read) { const row = rows.find((x) => x.name === r.name); if (row && !row.step) { row.step = r.step; if (row.source === 'none') row.source = 'ai'; } }
  }
  const at = new Map(TASK_STEPS.map((s, i) => [s.key, i]));
  rows.sort((a, b) => (a.step ? at.get(a.step)! : 999) - (b.step ? at.get(b.step)! : 999) || a.name.localeCompare(b.name));
  return { connected: true, tasks: rows, steps: TASK_STEPS.map((s) => ({ key: s.key, label: s.label, phase: s.phase })), approved };
}

/** The approved mapping as it is kept: every step's task names (or none), the tasks that mean nothing here, and who approved it. */
export function approvedMap(tasks: Record<string, string>, by: string, now = new Date()): Record<string, string> {
  const keys = new Set(TASK_STEPS.map((s) => s.key));
  const map: Record<string, string> = {};
  for (const [name, step] of Object.entries(tasks)) {
    const n = name.trim();
    if (!n) continue;
    if (step !== 'none' && !keys.has(step)) throw Object.assign(new Error(`"${step}" is not a step.`), { status: 400 });
    const k = step === 'none' ? NO_STEP : step;
    map[k] = map[k] ? `${map[k]}\n${n}` : n;
  }
  for (const s of TASK_STEPS) map[s.key] ??= 'none';
  map[NO_STEP] ??= '';
  map[APPROVED_AT] = now.toISOString();
  map[APPROVED_BY] = by;
  return map;
}
