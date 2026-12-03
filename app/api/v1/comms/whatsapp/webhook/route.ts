import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { parseWebhook, type WhatsAppClient } from '@/lib/server/comms/whatsapp';
import { whatsappClient, commsDeps } from '@/lib/server/comms/adapters';
import { clientOf, connectionByVerifyToken, receiveInbound, recordStatus, whatsappConnection } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300; // a photo of a document is read once it is filed

const firmOf = (req: NextRequest): string | null => {
  const f = req.nextUrl.searchParams.get('firm');
  return f && z.string().uuid().safeParse(f).success ? f : null;
};

/** Meta's subscription handshake: the firm's own verify token (or the deployment's, for its one number). */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const firm = firmOf(req);
  if (firm) {
    const c = await connectionByVerifyToken(firm, p.get('hub.verify_token') ?? '');
    if (!c || p.get('hub.mode') !== 'subscribe' || !p.get('hub.challenge')) return fail(Object.assign(new Error('Verification failed.'), { status: 403 }));
    return new NextResponse(p.get('hub.challenge'), { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  const wa = whatsappClient();
  if (!wa) return fail(Object.assign(new Error('WhatsApp is not configured.'), { status: 503 }));
  const challenge = wa.verifyChallenge({ mode: p.get('hub.mode'), token: p.get('hub.verify_token'), challenge: p.get('hub.challenge') });
  if (!challenge) return fail(Object.assign(new Error('Verification failed.'), { status: 403 }));
  return new NextResponse(challenge, { status: 200, headers: { 'content-type': 'text/plain' } });
}

/**
 * What clients send, and Meta's delivery reports (lib/server/comms/whatsapp-firm.ts). The raw body is checked against
 * the firm's app secret before anything is read. Each message is kept once and filed to the case its number is on, read
 * as an email is (a task, with a reply for a person to approve); a number on no case waits on the WhatsApp page. Meta
 * is answered at once and the filing runs after, so a slow read never makes Meta send it again.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('db');
    const raw = await req.text();
    const firm = firmOf(req);
    let client: WhatsAppClient | null = null;
    let phoneNumberId: string | null = null;
    if (firm) {
      const c = await whatsappConnection(firm);
      if (!c || c.status !== 'CONNECTED') return fail(Object.assign(new Error('WhatsApp is not connected for this firm.'), { status: 404 }));
      client = clientOf(c);
      phoneNumberId = c.phoneNumberId;
    } else {
      client = whatsappClient();
      if (!client) return fail(Object.assign(new Error('WhatsApp is not configured.'), { status: 503 }));
    }
    if (!client.verifySignature(raw, req.headers.get('x-hub-signature-256'))) return fail(Object.assign(new Error('Invalid signature.'), { status: 401 }));
    const { messages, statuses } = parseWebhook(JSON.parse(raw));
    const wa = client;
    after(async () => {
      for (const m of messages) {
        // Only what was sent to this firm's number.
        if (phoneNumberId && m.toPhoneNumberId && m.toPhoneNumberId !== phoneNumberId) continue;
        try {
          const tenantId = firm ?? (await commsDeps().tenantForAddress(m.from));
          if (!tenantId) continue; // the deployment's one number, from someone on no firm's case: never engaged
          await receiveInbound(tenantId, m, wa);
        } catch (err) {
          console.error('[whatsapp] message not filed', m.messageId, (err as Error).message);
        }
      }
      if (firm) for (const s of statuses) await recordStatus(firm, s).catch(() => {});
    });
    return ok({ received: messages.length, statuses: statuses.length });
  } catch (error) {
    return fail(error);
  }
}
