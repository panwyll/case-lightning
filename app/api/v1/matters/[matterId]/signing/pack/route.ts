import { assertEntitled } from '@/lib/server/plan';
import { NextRequest, after } from 'next/server';
import { personAction } from '@/lib/server/engine/person-action';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** A person sends (or re-sends) the client's signing pack now. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    // A suspended firm (unpaid past its grace) can read its cases but not act on them.
    await assertEntitled(user.tenantId);
    const { matterId } = z.object({ matterId: z.string().uuid() }).parse(await params);
    await assertMatterAccess(user, matterId);
    const r = await personAction({ tenantId: user.tenantId, matterId, userId: user.userId, title: 'Send Signing Pack' }, (work) => after(work), () => engine().sendSigningPack(user.tenantId, matterId));
    return ok({ ok: true, signing: r.state.signing });
  } catch (error) {
    return fail(error);
  }
}
