import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { requireWriter } from '@/lib/server/engine/http';
import { ok, fail } from '@/lib/server/http';
import { actionMatter, undoAction } from '@/lib/server/activity';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Undo a person's action: its waiting messages are cancelled and the case goes back to before it. 409 with the reason when it cannot be. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    requireWriter(user);
    const { id } = z.object({ id: z.string().uuid() }).parse(await params);
    const matterId = await actionMatter(user.tenantId, id);
    if (!matterId) return fail(Object.assign(new Error('That action is not here.'), { status: 404 }));
    await assertMatterAccess(user, matterId);
    await undoAction(user, id);
    await writeAudit({ tenantId: user.tenantId, matterId, actorUserId: user.userId, actionType: 'ENGINE_ACTION_UNDONE', actionStatus: 'SUCCESS', payload: { actionId: id } }).catch(() => {});
    return ok({ undone: true });
  } catch (error) {
    return fail(error);
  }
}
