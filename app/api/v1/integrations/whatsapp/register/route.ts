import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { registerFirmNumber } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Register the number connected through Meta's popup again: with the number's existing two-step PIN when it has one. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin connects WhatsApp.'), { status: 403 });
    const { pin } = z.object({ pin: z.string().trim().regex(/^\d{6}$/, 'The two-step PIN is six digits.').nullish() }).parse(await req.json().catch(() => ({})));
    const c = await registerFirmNumber(user.tenantId, pin ?? null);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'WHATSAPP_CONNECTED', actionStatus: 'SUCCESS', payload: { via: 'embedded_signup_register', phoneNumberId: c.phoneNumberId, displayPhone: c.displayPhone } }).catch(() => {});
    return ok({ status: c.status, displayPhone: c.displayPhone });
  } catch (error) {
    return fail(error);
  }
}
