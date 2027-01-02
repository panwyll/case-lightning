import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { HmlrError } from '@/lib/server/integrations/hmlr';
import { markRegistry, registryAccount, registryClient, saveRegistryAccount } from '@/lib/server/integrations/hmlr-orders';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The firm's own Business Gateway sign-in: saved (encrypted), then proved without ordering anything. Admin only: it spends the firm's money. */
export async function POST(req: NextRequest) {
  let tenantId: string | null = null;
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin connects HM Land Registry.'), { status: 403 });
    const body = z.object({ username: z.string().trim().max(100).default(''), password: z.string().max(200).default('') }).parse(await req.json().catch(() => ({})));
    const saved = await registryAccount(user.tenantId);
    const account = { username: body.username || saved?.username || '', password: body.password || saved?.password || '' };
    if (!account.username || !account.password) throw Object.assign(new Error('Enter the user ID and password.'), { status: 400 });
    const client = registryClient(account);
    await saveRegistryAccount(user.tenantId, account);
    tenantId = user.tenantId;
    await client.check();
    await markRegistry(user.tenantId, 'CONNECTED', null, user.userId);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'LAND_REGISTRY_CONNECTED', actionStatus: 'SUCCESS', payload: {} }).catch(() => {});
    return ok({ connected: true });
  } catch (error) {
    if (tenantId && error instanceof HmlrError) {
      await markRegistry(tenantId, 'ERROR', error.message).catch(() => {});
      return fail(Object.assign(new Error(error.message), { status: 502 }));
    }
    return fail(error);
  }
}
