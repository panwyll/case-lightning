import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { fail } from '@/lib/server/http';
import { askHelp, questionsThisHour, HELP_PER_HOUR } from '@/lib/server/help/chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

const body = z.object({
  turns: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(8000) })).min(1).max(40),
  page: z.string().max(300).nullish(),
});

/** The in-app helper (lib/server/help/chat.ts): a question about CONVEYi, the answer streamed back as plain text. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const b = body.parse(await req.json());
    if ((await questionsThisHour(user.tenantId, user.userId)) >= HELP_PER_HOUR) {
      throw Object.assign(new Error(`That is ${HELP_PER_HOUR} questions this hour. The helper is free again shortly, or use Help & Support in the menu.`), { status: 429 });
    }
    const stream = await askHelp({ tenantId: user.tenantId, userId: user.userId, user, turns: b.turns, page: b.page ?? null });
    return new NextResponse(stream, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  } catch (error) {
    return fail(error);
  }
}
