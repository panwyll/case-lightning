import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { UPDATE_TEMPLATE, disconnectWhatsApp, saveWhatsAppConnection, webhookUrlFor, whatsappConnection } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const adminOnly = (role: string) => {
  if (role !== 'ADMIN') throw Object.assign(new Error('Only an admin connects WhatsApp.'), { status: 403 });
};

/** The firm's WhatsApp: the number, whether it is connected, the webhook to give Meta, and the update template's standing. */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const c = await whatsappConnection(user.tenantId);
    const admin = user.role === 'ADMIN';
    return ok({
      canManage: admin,
      connection: c ? {
        status: c.status, statusDetail: c.statusDetail, phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, displayPhone: c.displayPhone, verifiedName: c.verifiedName,
        templateStatus: c.templateStatus, connectedAt: c.connectedAt,
        // The webhook's details are the admin's to paste into Meta; nobody else needs them.
        webhookUrl: admin ? webhookUrlFor(user.tenantId) : null, verifyToken: admin ? c.verifyToken : null,
      } : null,
      template: { name: UPDATE_TEMPLATE.name, body: UPDATE_TEMPLATE.body },
    });
  } catch (error) {
    return fail(error);
  }
}

/** Connect (or update) the firm's number. Meta is asked for the number with the token given before anything is saved. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    adminOnly(user.role);
    const body = z.object({
      phoneNumberId: z.string().trim().regex(/^\d{6,30}$/, 'The Phone Number ID is the long number Meta shows under the phone number, digits only.'),
      wabaId: z.string().trim().regex(/^\d{6,30}$/, 'The WhatsApp Business Account ID is digits only.'),
      accessToken: z.string().trim().max(2000).nullish(),
      appSecret: z.string().trim().max(200).nullish(),
    }).parse(await req.json());
    const c = await saveWhatsAppConnection(user.tenantId, body);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'WHATSAPP_CONNECTED', actionStatus: 'SUCCESS', payload: { phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, displayPhone: c.displayPhone } }).catch(() => {});
    return ok({ displayPhone: c.displayPhone, verifiedName: c.verifiedName, templateStatus: c.templateStatus });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    adminOnly(user.role);
    await disconnectWhatsApp(user.tenantId);
    await writeAudit({ tenantId: user.tenantId, actorUserId: user.userId, actionType: 'WHATSAPP_DISCONNECTED', actionStatus: 'SUCCESS', payload: {} }).catch(() => {});
    return ok({ disconnected: true });
  } catch (error) {
    return fail(error);
  }
}
