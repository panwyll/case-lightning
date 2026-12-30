import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { runAsAutomation } from '@/lib/server/db';
import { pmsConnection, runPmsSync } from '@/lib/server/integrations/pms/adapters';
import { systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Sync Now (admins): every matter, its parties and documents, and write-back, at once rather than at the next run. */
export async function POST(_req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireRole(['ADMIN']);
    const c = await pmsConnection(user.tenantId, system);
    if (c?.status !== 'CONNECTED') throw Object.assign(new Error('Connect it first.'), { status: 409 });
    const summary = await runAsAutomation(() => runPmsSync(user.tenantId, system, { full: true }));
    return ok({ summary });
  } catch (error) {
    return fail(error);
  }
}
