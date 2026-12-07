import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { connectEmbedded } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What Meta's Connect WhatsApp popup returned (Embedded Signup): its one-off code and the number the firm chose. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin connects WhatsApp.'), { status: 403 });
    const body = z.object({
      code: z.string().trim().min(1).max(4000),
      phoneNumberId: z.string().trim().regex(/^\d{6,30}$/, 'Meta gave no phone number. Try Connect WhatsApp again.'),
      wabaId: z.string().trim().regex(/^\d{6,30}$/, 'Meta gave no WhatsApp account. Try Connect WhatsApp again.'),
    }).parse(await req.json());
    const c = await connectEmbedded(user.tenantId, body).catch(async (err: Error) => {
      await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'WHATSAPP_CONNECTED', actionStatus: 'FAILED', payload: { via: 'embedded_signup', phoneNumberId: body.phoneNumberId, wabaId: body.wabaId, error: err.message.slice(0, 300) } }).catch(() => {});
      throw err;
    });
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'WHATSAPP_CONNECTED', actionStatus: 'SUCCESS', payload: { via: 'embedded_signup', phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, displayPhone: c.displayPhone } }).catch(() => {});
    return ok({ status: c.status, displayPhone: c.displayPhone, verifiedName: c.verifiedName });
  } catch (error) {
    return fail(error);
  }
}
