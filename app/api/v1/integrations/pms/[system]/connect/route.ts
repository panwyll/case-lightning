import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { assertFeature, config } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { fail } from '@/lib/server/http';
import { encryptSecret } from '@/lib/server/crypto';
import { authorizeUrl } from '@/lib/server/integrations/pms/http';
import { pmsOAuthConfig, pmsStandIn } from '@/lib/server/integrations/pms/systems';
import { assertAvailable, oauthCookie, oauthCookiePath, systemParam } from '@/lib/server/integrations/pms/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Start connecting Clio or Actionstep (admins): off to the system to allow CONVEYi in, with a one-time state that rides
 * back in an encrypted, short-lived cookie. On the demo, the stand-in allows it at once.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ system: string }> }) {
  try {
    assertFeature('db');
    const system = await systemParam(params);
    assertAvailable(system);
    const user = await requireRole(['ADMIN']);
    const state = crypto.randomBytes(24).toString('base64url');
    const cfg = pmsOAuthConfig(system);
    const target = pmsStandIn(system)
      ? `${config.appUrl}${oauthCookiePath(system)}/callback?code=good-code&state=${encodeURIComponent(state)}`
      : authorizeUrl(cfg, state);
    const res = NextResponse.redirect(target, 302);
    res.cookies.set(oauthCookie(system), encryptSecret(JSON.stringify({ state, tenantId: user.tenantId, userId: user.userId, at: Date.now() })), { httpOnly: true, sameSite: 'lax', secure: config.appUrl.startsWith('https'), path: oauthCookiePath(system), maxAge: 600 });
    return res;
  } catch (error) {
    return fail(error);
  }
}
