import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { saveStaffWhatsApp, staffWhatsApp } from '@/lib/server/comms/staff-whatsapp';
import { whatsappFor } from '@/lib/server/comms/whatsapp-firm';
import { query } from '@/lib/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Your own WhatsApp: your mobile, urgent alerts on your cases, drafts to approve with buttons, and (admins) the firm's daily or weekly summary. */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const mine = await staffWhatsApp(user);
    const wa = await whatsappFor(user.tenantId).catch(() => null);
    // The firm's people, to choose whose cases to hear about.
    const team = (await query<{ id: string; name: string | null; email: string }>(`select id, display_name as name, email from app_user where tenant_id = $1 and access_removed_at is null and id <> $2 order by coalesce(display_name, email)`, [user.tenantId, user.userId]).catch(() => [])).map((p) => ({ id: p.id, name: p.name?.trim() || p.email }));
    return ok({ ...(mine ?? { phone: null, alerts: false, summary: 'off', drafts: false, alertLevel: 'critical', alertScope: 'mine', alertPeople: [], confirmed: false, confirmCode: null }), available: !!wa, canSummary: user.role === 'ADMIN', firmNumber: wa?.connection?.displayPhone ?? null, ready: !!mine, team });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const b = z.object({ phone: z.string().max(40).nullable(), alerts: z.boolean(), summary: z.enum(['off', 'daily', 'weekly']), drafts: z.boolean().optional(), alertLevel: z.enum(['critical', 'delayed']).optional(), alertScope: z.enum(['mine', 'people', 'all']).optional(), alertPeople: z.array(z.string().uuid()).max(200).optional() }).parse(await req.json());
    await saveStaffWhatsApp(user, b).catch((e: Error & { status?: number }) => {
      if (e.status) throw e;
      throw Object.assign(new Error(`Could not save (has migration 147 been run?): ${e.message}`), { status: 500 });
    });
    return ok(await staffWhatsApp(user));
  } catch (error) {
    return fail(error);
  }
}
