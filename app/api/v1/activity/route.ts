import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { activityPeople, listActivity } from '@/lib/server/activity';
import { releaseSoon } from '@/lib/server/comms/outbound-hold';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What people have done lately, on every case this person may open (or one, ?matter=), newest first. */
export async function GET(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const p = Object.fromEntries([...req.nextUrl.searchParams].filter(([, v]) => v));
    const f = z.object({ matter: z.string().uuid().optional(), who: z.string().uuid().optional(), state: z.enum(['waiting', 'sent', 'failed', 'done', 'undone']).optional(), q: z.string().max(120).optional(), before: z.string().datetime().optional() }).parse(p);
    const matterId = f.matter ?? null;
    if (matterId) await assertMatterAccess(user, matterId);
    after(() => releaseSoon(user.tenantId));
    const [list, people] = await Promise.all([listActivity(user, { matterId, who: f.who, state: f.state, q: f.q, before: f.before }), f.before ? [] : activityPeople(user.tenantId)]);
    return ok({ ...list, people });
  } catch (error) {
    return fail(error);
  }
}
