import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query } from '@/lib/server/db';
import { suggestTaskSteps } from '@/lib/server/ai';
import { writeAudit } from '@/lib/server/audit';
import { inTouchClient, inTouchConnection, setInTouchConnectionMeta } from '@/lib/server/integrations/intouch/adapters';
import { APPROVED_AT, APPROVED_BY, mappingApproved, TASK_STEPS, taskForStep } from '@/lib/server/integrations/intouch/task-steps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Cases whose task lists are read for the firm's own task names: enough to see its whole workflow. */
const CASES_READ = 25;

/**
 * Task Mapping (Integrations → InTouch): each CONVEYi step, the firm's own InTouch task names (read from its most
 * recently synced cases), and a suggested task for each step: the firm's choice, else the task whose name reads as the
 * step, else the AI's reading of the names (until approved). Nothing uses the mapping until an admin approves it.
 */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const conn = await inTouchConnection(user.tenantId);
    if (conn?.status !== 'CONNECTED') return ok({ connected: false, steps: [], names: [], map: {}, approved: null });
    const cases = await query<{ intouch_case_id: string }>(
      `select intouch_case_id from matter where tenant_id = $1 and intouch_case_id is not null order by intouch_synced_at desc nulls last limit $2`, [user.tenantId, CASES_READ]
    );
    const api = await inTouchClient(user.tenantId);
    const names = new Set<string>();
    for (let i = 0; i < cases.length; i += 5) {
      const lists = await Promise.all(cases.slice(i, i + 5).map((c) => api.tasks(c.intouch_case_id).catch(() => [])));
      for (const list of lists) for (const t of list) if (t.name?.trim()) names.add(t.name.trim());
    }
    const all = [...names].sort((a, b) => a.localeCompare(b));
    const map = conn.taskMap ?? {};
    const approved = mappingApproved(map) ? { at: map[APPROVED_AT], by: map[APPROVED_BY] ?? null } : null;
    // What each step would complete by the words alone, against an open copy of every task.
    const open = all.map((name, i) => ({ id: String(i), name, completed: false }));
    const byName = new Map(TASK_STEPS.map((s) => [s.key, taskForStep(s, open)?.name ?? null] as const));
    // Steps no task reads as: the AI reads the names left over, once, before the mapping is approved.
    const ai = new Map<string, string>();
    const unmatched = TASK_STEPS.filter((s) => !map[s.key] && !byName.get(s.key));
    const taken = new Set([...byName.values()].filter(Boolean) as string[]);
    const spare = all.filter((n) => !taken.has(n));
    if (!approved && unmatched.length && spare.length) {
      const read = await suggestTaskSteps({ userId: user.userId, tenantId: user.tenantId, names: spare.slice(0, 200), steps: unmatched.map((s) => ({ key: s.key, label: s.label })) }).catch(() => []);
      for (const r of read) if (!ai.has(r.step)) ai.set(r.step, r.name);
    }
    return ok({
      connected: true,
      names: all,
      map: Object.fromEntries(Object.entries(map).filter(([k]) => !k.startsWith('__'))),
      approved,
      steps: TASK_STEPS.map((s) => ({ key: s.key, label: s.label, byName: byName.get(s.key) ?? null, ai: ai.get(s.key) ?? null })),
    });
  } catch (e) {
    return fail(e);
  }
}

/**
 * Approve the mapping: every step's InTouch task by name, or "none". From then on a step done in CONVEYi ticks its task
 * (when task write-back is on), and a task ticked in InTouch tells CONVEYi (sync.ts applyCaseTasks). Admin only, audited.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin approves the task mapping.'), { status: 403 });
    const body = z.object({ map: z.record(z.string().max(60), z.string().trim().min(1).max(200)) }).parse(await req.json());
    const keys = new Set(TASK_STEPS.map((s) => s.key));
    const map: Record<string, string> = {};
    for (const s of TASK_STEPS) map[s.key] = body.map[s.key] ?? 'none';
    for (const k of Object.keys(body.map)) if (!keys.has(k)) throw Object.assign(new Error(`"${k}" is not a step.`), { status: 400 });
    // One task cannot stand for two steps: a tick would mean two different things.
    const used = Object.entries(map).filter(([, v]) => v !== 'none').map(([, v]) => v.toLowerCase());
    const twice = used.find((v, i) => used.indexOf(v) !== i);
    if (twice) throw Object.assign(new Error(`"${twice}" is mapped to two steps. Pick one.`), { status: 400 });
    map[APPROVED_AT] = new Date().toISOString();
    map[APPROVED_BY] = user.displayName || user.email;
    await setInTouchConnectionMeta(user.tenantId, { taskMap: map });
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'INTOUCH_TASK_MAP_APPROVED', actionStatus: 'SUCCESS', payload: map }).catch(() => {});
    return ok({ approved: { at: map[APPROVED_AT], by: map[APPROVED_BY] } });
  } catch (e) {
    return fail(e);
  }
}
