import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole, requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query } from '@/lib/server/db';
import { writeAudit } from '@/lib/server/audit';
import { pmsApi, pmsConnection, setPmsTaskMap } from '@/lib/server/integrations/pms/adapters';
import { systemParam } from '@/lib/server/integrations/pms/route-helpers';
import { approvedMap, CASES_READ, taskMapView, taskNames } from '@/lib/server/integrations/task-map';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Task Mapping for Clio and Actionstep: the firm's tasks there and the step each means here (integrations/task-map.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireUser();
    const conn = await pmsConnection(user.tenantId, system);
    if (conn?.status !== 'CONNECTED') return ok({ connected: false, tasks: [], steps: [], approved: null });
    const cases = await query<{ id: string }>(`select pms_matter_id as id from matter where tenant_id = $1 and pms_system = $2 and pms_matter_id is not null order by pms_synced_at desc nulls last limit $3`, [user.tenantId, system, CASES_READ]);
    const api = pmsApi(user.tenantId, system);
    return ok(await taskMapView(user, await taskNames(cases.map((c) => c.id), (id) => api.listTasks(id)), conn.taskMap));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireRole(['ADMIN']);
    const body = z.object({ tasks: z.record(z.string().trim().min(1).max(200), z.string().max(60)) }).parse(await req.json());
    const map = approvedMap(body.tasks, user.displayName || user.email);
    await setPmsTaskMap(user.tenantId, system, map);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: `${system.toUpperCase()}_TASK_MAP_APPROVED`, actionStatus: 'SUCCESS', payload: map }).catch(() => {});
    return ok({ approved: { at: map.__approvedAt, by: map.__approvedBy } });
  } catch (e) {
    return fail(e);
  }
}
