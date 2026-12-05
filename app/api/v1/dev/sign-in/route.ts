import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { localOnly, hostedDemo } from '@/lib/server/local-demo';
import { queryOne } from '@/lib/server/db';
import { SESSION_COOKIE, signSession } from '@/lib/server/session';
import { paths } from '@/lib/paths';
import { resetDemo } from '@/lib/server/demo-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// An empty demo database is filled before signing in (lib/server/demo-reset.ts): about two minutes.
export const maxDuration = 800;

/**
 * Demo only: sign in as someone in the demo firm (scripts/dev-db.sh) without Microsoft or an emailed link. ?as=email
 * picks the person (default: the admin); ?next= where to land. On this machine, open; on the hosted dev server
 * (docs/dev-server.md), only with ?key= matching CONVEYI_DEMO_KEY. Does not exist anywhere else.
 */
function keyMatches(given: string | null): boolean {
  const want = process.env.CONVEYI_DEMO_KEY ?? '';
  if (want.length < 24 || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  if (!localOnly()) return new NextResponse('Not found.', { status: 404 });
  if (hostedDemo() && !keyMatches(req.nextUrl.searchParams.get('key'))) return new NextResponse('Not found.', { status: 404 });
  const as = req.nextUrl.searchParams.get('as');
  const find = () => queryOne<{ id: string }>(
    as ? `select id from app_user where lower(email) = lower($1)` : `select u.id from app_user u join tenant t on t.id = u.tenant_id where t.name = 'Anwyll & Co (Demo)' and u.role = 'ADMIN' limit 1`,
    as ? [as] : []
  );
  // No demo firm yet (a new or wiped demo database): build it first, as the Reseed button would.
  if (!(await queryOne(`select 1 from tenant where name = 'Anwyll & Co (Demo)'`))) await resetDemo();
  const user = await find();
  if (!user) return new NextResponse('No such person in the local database. Run npm run dev:db first.', { status: 404 });
  const next = req.nextUrl.searchParams.get('next') ?? paths.tasks;
  const res = NextResponse.redirect(new URL(next.startsWith('/') ? next : paths.tasks, req.nextUrl.origin));
  res.cookies.set(SESSION_COOKIE, await signSession(user.id), { path: '/', httpOnly: true, sameSite: 'lax', secure: req.nextUrl.protocol === 'https:', maxAge: 60 * 60 * 24 * 7 });
  return res;
}
