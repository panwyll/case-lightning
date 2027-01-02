import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { registryCertificate, registryConnection } from '@/lib/server/integrations/hmlr-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    return ok({ connection: await registryConnection(user.tenantId), ready: !!registryCertificate(), canManage: user.role === 'ADMIN' });
  } catch (error) {
    return fail(error);
  }
}
