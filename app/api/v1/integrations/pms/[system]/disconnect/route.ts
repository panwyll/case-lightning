import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { disconnectPms } from '@/lib/server/integrations/pms/adapters';
import { systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Stop reading from and writing to the system, at once. The cases and files already here stay: they are the firm's own
 * case file, and they link up again if the firm connects again.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireRole(['ADMIN']);
    await disconnectPms(user.tenantId, system);
    await writeAudit({ tenantId: user.tenantId, matterId: null, actorUserId: user.userId, actionType: `${system.toUpperCase()}_DISCONNECTED`, actionStatus: 'SUCCESS', payload: {} }).catch(() => {});
    return ok({ disconnected: true });
  } catch (error) {
    return fail(error);
  }
}
