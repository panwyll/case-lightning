import { NextRequest, NextResponse, after } from 'next/server';
import { cookies } from 'next/headers';
import { assertFeature, config } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { fail } from '@/lib/server/http';
import { decryptSecret } from '@/lib/server/crypto';
import { query, runAsAutomation, runAsSystem } from '@/lib/server/db';
import { writeAudit } from '@/lib/server/audit';
import { paths } from '@/lib/paths';
import { OAuthHttp } from '@/lib/server/integrations/pms/http';
import { PgPmsTokenStore, pmsApi, pmsConnection, runPmsSync, setPmsConnectionMeta } from '@/lib/server/integrations/pms/adapters';
import { likelyConveyancingAreas } from '@/lib/server/integrations/pms/mapping';
import { PMS_LABEL, pmsOAuthConfig, pmsStandIn, standIn } from '@/lib/server/integrations/pms/systems';
import { assertAvailable, oauthCookie, oauthCookiePath, systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * The system sends the admin back here with a code. Swap it for tokens, record who connected, suggest which practice
 * areas are conveyancing, and bring the cases across (their documents follow on the next sync).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    assertAvailable(system);
    const user = await requireRole(['ADMIN']);
    const label = PMS_LABEL[system];
    const raw = (await cookies()).get(oauthCookie(system))?.value;
    if (!raw) throw Object.assign(new Error(`Connecting ${label} did not start from this browser. Start again from Tools.`), { status: 400 });
    const st = JSON.parse(decryptSecret(raw)) as { state: string; tenantId: string; userId: string; at: number };
    const q = req.nextUrl.searchParams;
    if (q.get('error')) throw Object.assign(new Error(`${label} did not allow the connection: ${q.get('error_description') ?? q.get('error')}`), { status: 400 });
    if (q.get('state') !== st.state || st.tenantId !== user.tenantId || Date.now() - st.at > 600_000) throw Object.assign(new Error(`That ${label} sign-in has expired. Start again from Tools.`), { status: 400 });
    const code = q.get('code');
    if (!code) throw Object.assign(new Error(`${label} sent no sign-in code.`), { status: 400 });

    const transport = pmsStandIn(system) ? standIn(system).transport : undefined;
    await new OAuthHttp(pmsOAuthConfig(system), user.tenantId, new PgPmsTokenStore(), transport).exchangeCode(code);
    const api = pmsApi(user.tenantId, system);
    const me = await api.account().catch(() => null);
    const before = await pmsConnection(user.tenantId, system);
    // First connection: the areas whose names say conveyancing, for the admin to check.
    const areas = before?.practiceAreas.length ? undefined : likelyConveyancingAreas(await api.practiceAreas().catch(() => []));
    await setPmsConnectionMeta(user.tenantId, system, { accountId: me?.id ?? null, accountName: me?.name ?? me?.user?.name ?? null, connectedBy: user.userId, practiceAreas: areas });
    await writeAudit({ tenantId: user.tenantId, matterId: null, actorUserId: user.userId, actionType: `${system.toUpperCase()}_CONNECTED`, actionStatus: 'SUCCESS', payload: { account: me?.name ?? null } }).catch(() => {});
    // after(): the host stops a function once it has answered, so work left running is cut off part-way.
    const tenant = user.tenantId;
    after(async () => {
      try {
        await runAsAutomation(() => runPmsSync(tenant, system, { full: true, mattersOnly: true }));
      } catch (err) {
        console.warn(`[${system}] first sync failed`, (err as Error).message);
        await runAsSystem(() => query(`update pms_connection set status_detail = $3, updated_at = now() where tenant_id = $1 and system = $2`, [tenant, system, 'Connected, but the first read of your matters did not finish. Click Sync Now to try again.'])).catch(() => {});
      }
    });
    const res = NextResponse.redirect(`${config.appUrl}${paths.integrations}/${system}?connected=1`, 302);
    res.cookies.set(oauthCookie(system), '', { maxAge: 0, path: oauthCookiePath(system) });
    return res;
  } catch (error) {
    return fail(error);
  }
}
