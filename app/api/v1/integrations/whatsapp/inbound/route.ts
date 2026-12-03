import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { fileInbound, setAsideInbound, waitingInbound } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Messages from numbers on no case (or on several), waiting for a person. */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    return ok({ messages: await waitingInbound(user.tenantId) });
  } catch (error) {
    return fail(error);
  }
}

/** File one on a case (read as if it had arrived there), or set it aside. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const body = z.object({ id: z.string().uuid(), matterId: z.string().uuid().nullish(), setAside: z.boolean().optional() }).parse(await req.json());
    if (body.setAside) {
      await setAsideInbound(user.tenantId, body.id);
      return ok({ setAside: true });
    }
    if (!body.matterId) throw Object.assign(new Error('Choose the case it belongs to.'), { status: 400 });
    await assertMatterAccess(user, body.matterId);
    await fileInbound(user.tenantId, body.id, body.matterId);
    return ok({ filed: true });
  } catch (error) {
    return fail(error);
  }
}
