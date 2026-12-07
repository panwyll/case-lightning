import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { UPDATE_TEMPLATE, whatsappFor, windowOpen } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * A test message to a number (the admin's own phone). Meta allows free text only to someone who wrote to the number in
 * the last 24 hours, so: message the firm's number from your phone first, then send the test. With the template
 * approved, a number that has not written gets the template instead.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin sends a test.'), { status: 403 });
    const { to } = z.object({ to: z.string().trim().min(8).max(20) }).parse(await req.json());
    const wa = await whatsappFor(user.tenantId);
    if (!wa) throw Object.assign(new Error('Connect WhatsApp first.'), { status: 400 });
    if (await windowOpen(user.tenantId, to)) {
      const r = await wa.client.sendText(to, 'This is a test from CONVEYi. WhatsApp is connected.');
      return ok({ sent: 'text', messageId: r.messageId });
    }
    if (wa.connection?.templateStatus === 'APPROVED') {
      const r = await wa.client.sendTemplate(to, UPDATE_TEMPLATE.name, ['there', 'test from CONVEYi'], UPDATE_TEMPLATE.language);
      return ok({ sent: 'template', messageId: r.messageId });
    }
    // The deployment's own number (WHATSAPP_* in the environment, no firm connection): Meta's test numbers come with
    // its hello_world template already approved, so a test reaches a phone on the number's recipient list.
    if (!wa.connection) {
      const r = await wa.client.sendTemplate(to, 'hello_world', [], 'en_US');
      return ok({ sent: 'template', messageId: r.messageId });
    }
    throw Object.assign(new Error('Send a WhatsApp message to your firm\'s number from that phone first. Meta only lets a business message someone who has written to it in the last 24 hours, until the update template is approved.'), { status: 409 });
  } catch (error) {
    return fail(error);
  }
}
