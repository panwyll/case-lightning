import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { pofFormPreview } from '@/lib/server/comms/send-preview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The proof-of-funds form's fields for its preview on the Tasks list (/pof/preview?m=…&src=…): signed in, nothing issued. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId } = z.object({ matterId: z.string().uuid() }).parse(await params);
    await assertMatterAccess(user, matterId);
    const src = z.string().regex(/^(decision|step):.{1,120}$/).parse(req.nextUrl.searchParams.get('src') ?? '');
    const [kind, id] = [src.slice(0, src.indexOf(':')), src.slice(src.indexOf(':') + 1)];
    return ok(await pofFormPreview(user.tenantId, matterId, kind === 'decision' ? { decision: id } : { step: id }));
  } catch (error) {
    return fail(error);
  }
}
