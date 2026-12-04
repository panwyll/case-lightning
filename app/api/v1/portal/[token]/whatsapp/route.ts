import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { openPortal, portalAccess, portalCookieName } from '@/lib/server/client-portal';
import { isDevPortal } from '@/lib/server/dev-portal';
import { portalWhatsApp, setClientWhatsApp } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The client turns WhatsApp updates on or off from their portal (lib/server/comms/whatsapp-firm.ts setClientWhatsApp).
 * Turning them on needs their mobile and their agreement: Meta asks a business to have it before it writes first.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const body = z.object({ on: z.boolean(), phone: z.string().trim().max(20).nullish(), agree: z.boolean().optional() }).parse(await req.json());
    if (body.on && !body.agree) throw Object.assign(new Error('Tick the box to agree to updates on WhatsApp.'), { status: 400 });
    if (isDevPortal(token)) return ok({ available: true, on: body.on, phoneEnd: body.on ? (body.phone ?? '').replace(/\D/g, '').slice(-4) || null : null, firmNumber: '+44 113 496 0000' });
    const row = await openPortal(token);
    if (!row) throw Object.assign(new Error('This link no longer works.'), { status: 410 });
    if (!portalAccess(row.id, (await cookies()).get(portalCookieName(row.id))?.value)) throw Object.assign(new Error('Enter the code first.'), { status: 401 });
    const now = await portalWhatsApp(row.tenant_id, row.matter_id);
    if (!now.available) throw Object.assign(new Error('Updates on WhatsApp are not available from us yet.'), { status: 409 });
    await setClientWhatsApp(row.tenant_id, row.matter_id, { on: body.on, phone: body.phone });
    return ok(await portalWhatsApp(row.tenant_id, row.matter_id));
  } catch (error) {
    return fail(error);
  }
}
