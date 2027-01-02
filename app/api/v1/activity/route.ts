import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { listActivity } from '@/lib/server/activity';
import { releaseSoon } from '@/lib/server/comms/outbound-hold';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What people have done lately, on every case this person may open (or one, ?matter=), newest first. */
export async function GET(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const matterId = z.string().uuid().nullable().parse(req.nextUrl.searchParams.get('matter'));
    if (matterId) await assertMatterAccess(user, matterId);
    after(() => releaseSoon(user.tenantId));
    return ok({ items: await listActivity(user, matterId) });
  } catch (error) {
    return fail(error);
  }
}
