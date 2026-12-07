import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature, config } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { writeAudit } from '@/lib/server/audit';
import { UPDATE_TEMPLATE, disconnectWhatsApp, saveWhatsAppConnection, templateStatuses, webhookUrlFor, whatsappConnection } from '@/lib/server/comms/whatsapp-firm';
import { STAFF_ALERT_TEMPLATE, SUMMARY_TEMPLATE } from '@/lib/server/comms/staff-whatsapp';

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
      // The deployment's own number (WHATSAPP_* in the environment), used when the firm has connected none of its own.
      deploymentNumber: !c && !!config.whatsappPhoneNumberId && !!config.whatsappAccessToken,
      connection: c ? {
        status: c.status, statusDetail: c.statusDetail, phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, displayPhone: c.displayPhone, verifiedName: c.verifiedName,
        templateStatus: c.templateStatus, connectedAt: c.connectedAt,
        // The webhook's details are the admin's to paste into Meta; nobody else needs them.
        webhookUrl: admin ? webhookUrlFor(user.tenantId) : null, verifyToken: admin ? c.verifyToken : null,
      } : null,
      template: { name: UPDATE_TEMPLATE.name, body: UPDATE_TEMPLATE.body },
      // Every template, for clients and for the firm's own people, with where each stands at Meta.
      templates: await (async () => {
        const st = c ? await templateStatuses(user.tenantId) : {};
        return [
          { name: UPDATE_TEMPLATE.name, label: 'Client Update', body: UPDATE_TEMPLATE.body.replace('{{1}}', 'Sam').replace('{{2}}', 'purchase of 12 High Street'), status: st[UPDATE_TEMPLATE.name] ?? null },
          { name: STAFF_ALERT_TEMPLATE.name, label: 'Staff Alert', body: STAFF_ALERT_TEMPLATE.body.replace('{{1}}', STAFF_ALERT_TEMPLATE.example[0]).replace('{{2}}', STAFF_ALERT_TEMPLATE.example[1]), status: st[STAFF_ALERT_TEMPLATE.name] ?? null },
          { name: SUMMARY_TEMPLATE.name, label: 'Summary Ready', body: SUMMARY_TEMPLATE.body.replace('{{1}}', SUMMARY_TEMPLATE.example[0]).replace('{{2}}', SUMMARY_TEMPLATE.example[1]), status: st[SUMMARY_TEMPLATE.name] ?? null },
        ];
      })(),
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
