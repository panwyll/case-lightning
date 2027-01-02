import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole, requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query } from '@/lib/server/db';
import { writeAudit } from '@/lib/server/audit';
import { inTouchClient, inTouchConnection, setInTouchConnectionMeta } from '@/lib/server/integrations/intouch/adapters';
import { approvedMap, CASES_READ, taskMapView, taskNames } from '@/lib/server/integrations/task-map';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Task Mapping (Integrations → InTouch): the firm's InTouch tasks and the step each means here (integrations/task-map.ts). */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const conn = await inTouchConnection(user.tenantId);
    if (conn?.status !== 'CONNECTED') return ok({ connected: false, tasks: [], steps: [], approved: null });
    const cases = await query<{ id: string }>(`select id from (select id, at, row_number() over (partition by kind order by at desc nulls last) as n from (select m.intouch_case_id as id, m.intouch_synced_at as at, coalesce(e.state->>'transactionType', '') as kind from matter m left join matter_engine_state e on e.matter_id = m.id where m.tenant_id = $1 and m.intouch_case_id is not null) x) y order by n, at desc nulls last limit $2`, [user.tenantId, CASES_READ]);
    const api = await inTouchClient(user.tenantId);
    return ok(await taskMapView(user, await taskNames(cases.map((c) => c.id), (id) => api.tasks(id)), conn.taskMap ?? {}));
  } catch (e) {
    return fail(e);
  }
}

/** Approve the mapping. From then on a step done in CONVEYi ticks its task (when task write-back is on), and a task ticked in InTouch shows on the case. Admin only, audited. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const body = z.object({ tasks: z.record(z.string().trim().min(1).max(200), z.string().max(60)) }).parse(await req.json());
    const map = approvedMap(body.tasks, user.displayName || user.email);
    await setInTouchConnectionMeta(user.tenantId, { taskMap: map });
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'INTOUCH_TASK_MAP_APPROVED', actionStatus: 'SUCCESS', payload: map }).catch(() => {});
    return ok({ approved: { at: map.__approvedAt, by: map.__approvedBy } });
  } catch (e) {
    return fail(e);
  }
}
