import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query, queryOne } from '@/lib/server/db';
import { localOnly } from '@/lib/server/local-demo';
import { normaliseE164 } from '@/lib/server/comms/whatsapp';
import { receiveInbound, whatsappFor } from '@/lib/server/comms/whatsapp-firm';
import { sendSummaryNow } from '@/lib/server/comms/staff-whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Person = { phone: string; name: string; who: string; kind: 'client' | 'staff'; userId: string | null; note: string | null };

/**
 * Local only: the demo phone (/dev/whatsapp). The firm's clients and people who have WhatsApp numbers, and each one's
 * conversation with the firm's number; a message typed here arrives as Meta would deliver it (receiveInbound), so what
 * CONVEYi does with it is exactly what it does live. Nothing is sent anywhere (lib/server/dev-whatsapp.ts).
 */
export async function GET(req: NextRequest) {
  try {
    if (!localOnly()) return new NextResponse('Not found.', { status: 404 });
    const user = await requireUser();
    const wa = await whatsappFor(user.tenantId);
    const clients = await query<{ phone: string; name: string | null; matter_ref: string | null; address: string | null; opt_in: boolean }>(
      `select c.phone, c.name, m.matter_ref, m.property_address as address, coalesce(c.whatsapp_opt_in, false) as opt_in
         from matter_contact c join matter m on m.id = c.matter_id
        where c.tenant_id = $1 and c.role = 'CLIENT' and c.phone is not null and coalesce(m.status, 'OPEN') not in ('MERGED', 'CLOSED') and coalesce(m.sandbox, false) = false
        order by m.matter_ref`,
      [user.tenantId]
    );
    const staff = await query<{ id: string; phone: string; name: string | null; email: string; role: string; confirmed: boolean; alerts: boolean; summary: string }>(
      `select id, whatsapp_phone as phone, display_name as name, email, role, whatsapp_confirmed_at is not null as confirmed, whatsapp_alerts as alerts, whatsapp_summary as summary
         from app_user where tenant_id = $1 and whatsapp_phone is not null and access_removed_at is null order by display_name`,
      [user.tenantId]
    );
    const people: Person[] = [
      ...staff.map((s) => ({ phone: normaliseE164(s.phone), name: s.name ?? s.email, who: s.role === 'ADMIN' ? 'Admin' : 'Fee Earner', kind: 'staff' as const, userId: s.id, note: !s.confirmed ? 'Not Confirmed' : [s.alerts ? 'Alerts' : null, s.summary !== 'off' ? `${s.summary === 'daily' ? 'Daily' : 'Weekly'} Summary` : null].filter(Boolean).join(' · ') || null })),
      ...clients.map((c) => ({ phone: normaliseE164(c.phone), name: c.name ?? 'Client', who: [c.matter_ref, c.address?.split(',')[0]].filter(Boolean).join(', '), kind: 'client' as const, userId: null, note: c.opt_in ? 'Updates On WhatsApp' : null })),
    ];
    const phone = req.nextUrl.searchParams.get('phone');
    const thread = phone
      ? await query<{ id: string; direction: string; body: string; template: string | null; status: string; at: Date }>(
          `select id, direction, body, template, status, created_at as at from client_message
            where tenant_id = $1 and channel = 'whatsapp' and regexp_replace(coalesce(address, ''), '\\D', '', 'g') = $2
            order by created_at asc, direction desc limit 300`,
          [user.tenantId, normaliseE164(phone)]
        )
      : [];
    return ok({ connected: !!wa, firmNumber: wa?.connection?.displayPhone ?? null, people, thread: thread.map((m) => ({ ...m, at: m.at.toISOString() })) });
  } catch (error) {
    return fail(error);
  }
}

const body = z.union([
  z.object({ phone: z.string().min(6).max(30), text: z.string().min(1).max(2000), name: z.string().max(120).nullish() }),
  z.object({ phone: z.string().min(6).max(30), action: z.literal('summary') }),
]);

export async function POST(req: NextRequest) {
  try {
    if (!localOnly()) return new NextResponse('Not found.', { status: 404 });
    const user = await requireUser();
    const b = body.parse(await req.json());
    const wa = await whatsappFor(user.tenantId);
    if (!wa) throw Object.assign(new Error('WhatsApp is not connected for this firm. Run npm run dev:db.'), { status: 400 });
    const phone = normaliseE164(b.phone);
    if ('action' in b) {
      const who = await queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and whatsapp_phone = $2`, [user.tenantId, phone]);
      if (!who) throw Object.assign(new Error('That is not one of the firm\'s people.'), { status: 400 });
      await sendSummaryNow(user.tenantId, who.id);
      return ok({ done: 'summary' });
    }
    // As Meta delivers it: the same path a real message takes, awaited so the phone shows the answer when it returns.
    const outcome = await receiveInbound(user.tenantId, {
      from: phone, messageId: `dev-in-${crypto.randomUUID()}`, text: b.text, timestamp: String(Math.floor(Date.now() / 1000)),
      profileName: b.name ?? null, toPhoneNumberId: wa.connection?.phoneNumberId ?? null, media: null,
    }, wa.client);
    return ok({ outcome });
  } catch (error) {
    return fail(error);
  }
}
