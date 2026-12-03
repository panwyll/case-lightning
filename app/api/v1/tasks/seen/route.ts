import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { markTaskSeen } from '@/lib/server/task-dismissal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * A task clicked on the Tasks list ({matterId, ref}): it stops showing as new for this person. Only this person's own
 * marker is written and nothing about the case is read or changed, so there is no case access check to pay for.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const body = z.object({ matterId: z.string().uuid(), ref: z.string().min(3).max(200) }).parse(await req.json());
    await markTaskSeen(user, body.matterId, body.ref);
    return ok({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
