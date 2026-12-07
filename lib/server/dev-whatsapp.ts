/**
 * Local development only: a stand-in for Meta's WhatsApp Cloud API, so WhatsApp can be clicked through on localhost and
 * shown in demos (the phone at /dev/whatsapp). It answers the calls lib/server/comms/whatsapp.ts makes:
 *
 *   • a message sent (text or template) is accepted and given an id; nothing leaves this machine. What was sent is on
 *     the case's message history as usual (client_message), which is what the phone shows;
 *   • the number is the demo firm's own, and every template reads Approved;
 *   • Connect WhatsApp (Meta's popup) is accepted: the account subscribed to, the number registered.
 *
 * On only when the local-only conveniences are (lib/server/local-demo.ts): a deployed app never uses it.
 */
import crypto from 'node:crypto';
import { localOnly } from './local-demo';
import type { WhatsAppTransport } from './comms/whatsapp';

export const devWhatsAppOn = (): boolean => localOnly();

/** The demo firm's WhatsApp number, as Meta would show it. */
export const DEV_FIRM_NUMBER = '+44 113 496 0100';

const reply = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) });

export const devWhatsAppTransport: WhatsAppTransport = async (url, init) => {
  const u = new URL(url);
  if (init.method === 'POST' && u.pathname.endsWith('/messages')) return reply(200, { messages: [{ id: `dev-wa-${crypto.randomUUID()}` }] });
  if (u.pathname.endsWith('/message_templates')) {
    if (init.method === 'POST') return reply(200, { id: `dev-tpl-${crypto.randomUUID()}`, status: 'APPROVED' });
    const name = u.searchParams.get('name');
    return reply(200, { data: name ? [{ name, status: 'APPROVED', language: 'en_GB' }] : [] });
  }
  // Connect WhatsApp (Meta's popup): the firm's account subscribed to, and its number registered.
  if (init.method === 'POST' && (u.pathname.endsWith('/subscribed_apps') || u.pathname.endsWith('/register'))) return reply(200, { success: true });
  if (init.method === 'GET' && u.searchParams.get('fields')?.includes('display_phone_number')) {
    return reply(200, { display_phone_number: DEV_FIRM_NUMBER, verified_name: 'Anwyll & Co', quality_rating: 'GREEN' });
  }
  return reply(404, { error: { message: `The local stand-in does not answer ${init.method} ${u.pathname}` } });
};
