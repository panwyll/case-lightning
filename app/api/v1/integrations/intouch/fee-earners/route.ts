import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query, queryOne, runAsAutomation, runAsSystem } from '@/lib/server/db';
import { writeAudit } from '@/lib/server/audit';
import { syncInTouch } from '@/lib/server/integrations/intouch/sync';
import { inTouchSyncDeps } from '@/lib/server/integrations/intouch/adapters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Who an InTouch fee earner is here, where InTouch spells the name differently from the person's name in CONVEYi
 * (migration 153 fee_earner_map). Their cases are then assigned on a re-read of the matter list, run after the reply.
 * `userId: null` forgets the pairing. Admin only, audited.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin matches InTouch fee earners.'), { status: 403 });
    const { name, userId } = z.object({ name: z.string().trim().min(1).max(200), userId: z.string().uuid().nullable() }).parse(await req.json());
    const key = name.replace(/\s+/g, ' ').toLowerCase();
    if (userId) {
      const person = await queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and id = $2 and access_removed_at is null`, [user.tenantId, userId]);
      if (!person) throw Object.assign(new Error('That person is not at your firm.'), { status: 400 });
    }
    await runAsSystem(() => query(
      userId
        ? `update intouch_connection set fee_earner_map = coalesce(fee_earner_map, '{}'::jsonb) || jsonb_build_object($2::text, $3::text), updated_at = now() where tenant_id = $1`
        : `update intouch_connection set fee_earner_map = coalesce(fee_earner_map, '{}'::jsonb) - $2::text, updated_at = now() where tenant_id = $1`,
      userId ? [user.tenantId, key, userId] : [user.tenantId, key]
    ));
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'INTOUCH_FEE_EARNER_MATCHED', actionStatus: 'SUCCESS', payload: { name, userId } }).catch(() => {});
    const tenant = user.tenantId;
    after(async () => {
      try {
        const deps = await inTouchSyncDeps(tenant);
        await runAsAutomation(() => syncInTouch(deps, tenant, { full: true, casesOnly: true }));
      } catch (err) {
        console.warn('[intouch] re-read after fee earner match failed', err instanceof Error ? err.message : err);
      }
    });
    return ok({ name, userId });
  } catch (error) {
    return fail(error);
  }
}
