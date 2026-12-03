import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { keepApart, sameCasePairs } from '@/lib/server/case-candidates';
import { mergeMatters } from '@/lib/server/merge';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Same case? Cases from the firm's case system and cases found in its mailbox that might be one case (case-match.ts
 * "maybe"): never merged on a guess, so a person decides. Admin only: a merge cannot be undone from the app.
 */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const pairs = await sameCasePairs(user.tenantId);
    return ok({
      pairs: pairs.map((p) => ({
        keep: { id: p.keep.id, ref: p.keep.matterRef, address: p.keep.address ?? null, names: p.keep.names ?? [] },
        other: { id: p.other.id, ref: p.other.matterRef, address: p.other.address ?? null, names: p.other.names ?? [] },
      })),
    });
  } catch (error) {
    return fail(error);
  }
}

/** Merge the case found here into the one from the case system (that one is the record), or keep the two apart. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const body = z.object({ keepId: z.string().uuid(), otherId: z.string().uuid(), action: z.enum(['merge', 'apart']) }).parse(await req.json());
    const pair = (await sameCasePairs(user.tenantId)).find((p) => p.keep.id === body.keepId && p.other.id === body.otherId);
    if (!pair) throw Object.assign(new Error('Those two cases are no longer waiting to be compared.'), { status: 404 });
    if (body.action === 'merge') {
      const r = await mergeMatters(user, body.keepId, body.otherId);
      return ok({ merged: r });
    }
    await keepApart(user.tenantId, body.keepId, body.otherId);
    await writeAudit({ tenantId: user.tenantId, matterId: body.otherId, actorUserId: user.userId, actionType: 'SAME_CASE_KEPT_APART', actionStatus: 'SUCCESS', payload: body }).catch(() => {});
    return ok({ apart: true });
  } catch (error) {
    return fail(error);
  }
}
