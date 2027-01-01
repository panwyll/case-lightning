import { NextRequest } from 'next/server';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { requireUser } from '@/lib/server/session';
import { closeQuote, followUpQuote, previewFollowUp } from '@/lib/server/quotes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('follow_up') }), z.object({ do: z.literal('preview_follow_up') }),
  z.object({ do: z.literal('decline'), reason: z.string().trim().min(1, 'Say why.').max(300) }),
  z.object({ do: z.literal('accept'), matterId: z.string().uuid() }),
]);

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const b = Body.parse(await req.json());
    if (b.do === 'preview_follow_up') return ok(await previewFollowUp(user, id));
    return ok({ quote: b.do === 'follow_up' ? await followUpQuote(user, id) : await closeQuote(user, id, b.do === 'accept' ? { matterId: b.matterId } : { reason: b.reason }) });
  } catch (error) { return fail(error); }
}
