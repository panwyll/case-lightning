import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { actionMatter, activityMessages } from '@/lib/server/activity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The messages one action sent, as they went. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { id } = z.object({ id: z.string().uuid() }).parse(await params);
    const matterId = await actionMatter(user.tenantId, id);
    if (!matterId) return fail(Object.assign(new Error('That action is not here.'), { status: 404 }));
    await assertMatterAccess(user, matterId);
    return ok({ messages: await activityMessages(user.tenantId, id) });
  } catch (error) {
    return fail(error);
  }
}
