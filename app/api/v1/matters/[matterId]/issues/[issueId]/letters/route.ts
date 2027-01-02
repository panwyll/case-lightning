import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';
import { issueLetters } from '@/lib/server/engine/issue-letters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What has been sent about an issue, as it went. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ matterId: string; issueId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId, issueId } = z.object({ matterId: z.string().uuid(), issueId: z.string().min(1).max(60) }).parse(await params);
    await assertMatterAccess(user, matterId);
    return ok({ letters: await issueLetters(user.tenantId, await engine().getState(user.tenantId, matterId), issueId) });
  } catch (error) {
    return fail(error);
  }
}
