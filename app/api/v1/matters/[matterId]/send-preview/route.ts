import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { sendPreview } from '@/lib/server/comms/send-preview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * What a send from the Tasks list would carry, before it goes (`?decision=<eventId>` a proposal, `?step=<key>` a due step):
 * the covering message exactly as it would go and the form or documents with it. Nothing is sent.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId } = z.object({ matterId: z.string().uuid() }).parse(await params);
    await assertMatterAccess(user, matterId);
    const q = z.object({ decision: z.string().uuid().nullish(), step: z.string().min(1).max(120).nullish() }).parse({ decision: req.nextUrl.searchParams.get('decision'), step: req.nextUrl.searchParams.get('step') });
    const target = q.decision ? { decision: q.decision } : q.step ? { step: q.step } : null;
    if (!target) return fail(Object.assign(new Error('Say which task: decision or step.'), { status: 400 }));
    const preview = await sendPreview(user.tenantId, matterId, target);
    if (!preview) return fail(Object.assign(new Error('This task sends no form or document.'), { status: 404 }));
    return ok({ preview });
  } catch (error) {
    return fail(error);
  }
}
