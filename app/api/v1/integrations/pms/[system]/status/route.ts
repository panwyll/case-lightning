import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query } from '@/lib/server/db';
import { pmsApi, pmsConnection } from '@/lib/server/integrations/pms/adapters';
import { PMS_AREA_WORD, PMS_LABEL, pmsAvailable, pmsStandIn } from '@/lib/server/integrations/pms/systems';
import { systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What the settings page shows: whether it can be connected, the connection, the firm's areas, and what has come across. */
export async function GET(_req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    const user = await requireUser();
    const connection = await pmsConnection(user.tenantId, system);
    const connected = connection?.status === 'CONNECTED';
    const areas = connected ? await pmsApi(user.tenantId, system).practiceAreas().catch(() => null) : null;
    const [counts] = await query<{ cases: string; documents: string }>(
      `select (select count(*) from matter where tenant_id = $1 and pms_system = $2 and pms_matter_id is not null and status <> 'MERGED')::text as cases,
              (select count(*) from pms_applied where tenant_id = $1 and system = $2 and kind = 'document')::text as documents`,
      [user.tenantId, system]
    ).catch(() => [{ cases: '0', documents: '0' }]);
    return ok({
      system,
      label: PMS_LABEL[system],
      areaWord: PMS_AREA_WORD[system],
      configured: pmsAvailable(system),
      standIn: pmsStandIn(system),
      canManage: user.role === 'ADMIN',
      connection,
      areas,
      counts: { cases: Number(counts.cases), documents: Number(counts.documents) },
    });
  } catch (error) {
    return fail(error);
  }
}
