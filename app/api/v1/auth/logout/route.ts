import { NextRequest, NextResponse } from 'next/server';
import { config } from '@/lib/server/config';
import { SESSION_COOKIE, revokeSession } from '@/lib/server/session';
import { paths } from '@/lib/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Sign out: the session is ended on the server (a copy of the cookie stops working too) and the cookie cleared. GET
 * bounces to the web app's sign-in gate (a link the user can click); POST just clears and returns ok (the taskpane
 * calls this, then clears its bearer token and drops to the Connect screen). We deliberately do NOT redirect into a
 * fresh OAuth flow: signing out should land on "sign in", not re-log-in.
 */
async function clear(req: NextRequest, res: NextResponse): Promise<NextResponse> {
  const auth = req.headers.get('authorization');
  const token = req.cookies.get(SESSION_COOKIE)?.value ?? (auth?.startsWith('Bearer ') ? auth.slice(7) : null);
  await revokeSession(token).catch((err) => console.error('[logout] session not revoked', (err as Error).message));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

export async function GET(req: NextRequest) {
  return clear(req, NextResponse.redirect(`${config.appUrl.replace(/\/$/, '')}${paths.signIn}`));
}

export async function POST(req: NextRequest) {
  return clear(req, NextResponse.json({ ok: true }));
}
