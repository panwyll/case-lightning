import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { queryOne } from '@/lib/server/db';
import { inTouchClient } from '@/lib/server/integrations/intouch/adapters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Check the data markers typed for Create Cases In InTouch against one of the firm's real InTouch matters, read with
 * InTouch's documented fields read (GET /matters/{guid}?fields=…). Each marker comes back with what it holds on that
 * matter, or as not found, so an admin knows a marker is right before a case is created with it. Reads only. Admin only.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin checks how cases are created in InTouch.'), { status: 403 });
    const { markers } = z.object({ markers: z.array(z.string().trim().min(1).max(120)).max(20) }).parse(await req.json());
    const unique = [...new Set(markers)];
    const m = await queryOne<{ intouch_case_id: string; reference: string | null }>(
      `select intouch_case_id, matter_ref as reference from matter
        where tenant_id = $1 and intouch_case_id is not null order by coalesce(updated_at, created_at) desc limit 1`,
      [user.tenantId]
    );
    if (!m) throw Object.assign(new Error('No InTouch case has come across yet. Click Sync Now, then check again.'), { status: 409 });
    const api = await inTouchClient(user.tenantId);
    const found = await api.matterFields(m.intouch_case_id, unique);
    return ok({ matter: m.reference, results: unique.map((k) => ({ marker: k, found: k in found, value: found[k]?.value ?? null })) });
  } catch (error) {
    return fail(error);
  }
}
