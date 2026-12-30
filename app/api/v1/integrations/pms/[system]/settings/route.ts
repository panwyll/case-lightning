import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { pmsConnection, setPmsConnectionMeta } from '@/lib/server/integrations/pms/adapters';
import { systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  practiceAreas: z.array(z.string().min(1).max(64)).max(100).optional(),
  writeback: z.object({ documents: z.boolean(), notes: z.boolean(), emails: z.boolean(), tasks: z.boolean() }).partial().optional(),
  createCases: z.boolean().optional(),
});

/** An admin chooses which practice areas are conveyancing, what is written back, and whether new cases are opened there. */
export async function POST(req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireRole(['ADMIN']);
    const body = Body.parse(await req.json());
    const c = await pmsConnection(user.tenantId, system);
    if (c?.status !== 'CONNECTED') throw Object.assign(new Error('Connect it first.'), { status: 409 });
    await setPmsConnectionMeta(user.tenantId, system, body);
    await writeAudit({ tenantId: user.tenantId, matterId: null, actorUserId: user.userId, actionType: `${system.toUpperCase()}_SETTINGS`, actionStatus: 'SUCCESS', payload: body }).catch(() => {});
    return ok({ connection: await pmsConnection(user.tenantId, system) });
  } catch (error) {
    return fail(error);
  }
}
