import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { markRegistry } from '@/lib/server/integrations/hmlr-orders';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** New orders stop at once; results of orders already placed are still collected, since they are paid for. */
export async function POST() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin disconnects HM Land Registry.'), { status: 403 });
    await markRegistry(user.tenantId, 'DISCONNECTED', null);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'LAND_REGISTRY_DISCONNECTED', actionStatus: 'SUCCESS', payload: {} }).catch(() => {});
    return ok({ connected: false });
  } catch (error) {
    return fail(error);
  }
}
