/**
 * WhatsApp within Meta's rules (lib/server/comms/client-comms.ts deliver, lib/server/comms/whatsapp-firm.ts): free text
 * only within 24 hours of the client's last message; outside it, an approved template tells them there is an update,
 * the message waits for their reply, and email carries it meanwhile. A client who wrote on WhatsApp is answered there.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProductionClientComms, type CommsDeps, type MatterContactInfo } from '../../../lib/server/comms/client-comms';
import { WhatsAppClient, metaError, parseWebhook } from '../../../lib/server/comms/whatsapp';

function deps(info: Partial<MatterContactInfo>, wa: { open: boolean; template: boolean }, email = true) {
  const sent = { text: [] as string[], nudges: [] as string[][], held: [] as string[], email: [] as string[] };
  const d: CommsDeps = {
    contactInfo: async () => ({ matterRef: 'M-1', propertyAddress: '12 High Street, Leeds', firmName: 'Firm LLP', feeEarnerName: 'Jo', feeEarnerUserId: 'u1', clientFirstName: 'Ann', clientEmail: email ? 'ann@example.com' : null, clientPhone: '447700900123', clientWhatsAppOptIn: true, contacts: {}, completionDate: null, transaction: 'purchase', ...info }),
    whatsapp: {
      sendText: async (_to, body) => { sent.text.push(body); return { messageId: 'wa-text' }; },
      available: async () => true,
      windowOpen: async () => wa.open,
      nudge: async (_t, _to, params) => { if (!wa.template) return null; sent.nudges.push(params); return { messageId: 'wa-nudge' }; },
      hold: async (_t, _m, _to, body) => { sent.held.push(body); },
    },
    email: null,
    mailbox: email ? { send: async (_u, to) => { sent.email.push([to].flat().join(', ')); return { messageId: 'gm-1' }; }, draft: async () => ({ messageId: null }) } : null,
    log: async () => {},
    routeToHuman: async () => {},
    matterForAddress: async () => null,
    tenantForAddress: async () => null,
    chaseMode: 'send',
  };
  return { comms: new ProductionClientComms(d), sent };
}
const update = (c: ProductionClientComms) => c.sendStatusUpdate({ tenantId: 't1', matterId: 'm1', template: 'exchanged', context: { payload: { completionDate: '2026-11-27' } } });

test('inside the 24 hours: a short version on WhatsApp, and the whole message by email', async () => {
  const { comms, sent } = deps({}, { open: true, template: true });
  await update(comms);
  assert.equal(sent.text.length, 1);
  assert.doesNotMatch(sent.text[0], /^Hello/m, 'no greeting on WhatsApp');
  assert.equal(sent.email.length, 1, 'the email carries the whole message');
});

test('a client who wrote on WhatsApp is answered there, opted in or not', async () => {
  const { comms, sent } = deps({ clientWhatsAppOptIn: false }, { open: true, template: false });
  await update(comms);
  assert.equal(sent.text.length, 1);
});

test('with no email address, WhatsApp carries the whole message', async () => {
  const { comms, sent } = deps({}, { open: true, template: true }, false);
  assert.equal((await update(comms)).channel, 'whatsapp');
  assert.match(sent.text[0], /^Hello/m, 'the whole message, greeting and all');
});

test('outside the 24 hours: the template tells them, the message waits for their reply, and email carries it', async () => {
  const { comms, sent } = deps({}, { open: false, template: true });
  const r = await update(comms);
  assert.equal(r.channel, 'email', 'the email is the delivery');
  assert.equal(sent.text.length, 0, 'no free text outside the window: Meta would refuse it');
  assert.deepEqual(sent.nudges[0], ['Ann', 'purchase of 12 High Street']);
  assert.equal(sent.held.length, 1, 'held for their reply');
});

test('outside the 24 hours with no email: the template and the held message are the delivery', async () => {
  const { comms, sent } = deps({}, { open: false, template: true }, false);
  const r = await update(comms);
  assert.equal(r.channel, 'whatsapp');
  assert.equal(r.messageId, 'wa-nudge');
  assert.equal(sent.held.length, 1);
});

test('outside the 24 hours with no approved template and no email, nothing pretends to send', async () => {
  const { comms } = deps({}, { open: false, template: false }, false);
  await assert.rejects(update(comms), /No client channel/);
});

test('not opted in and not written to us: email only, nothing on WhatsApp', async () => {
  const { comms, sent } = deps({ clientWhatsAppOptIn: false }, { open: false, template: true });
  assert.equal((await update(comms)).channel, 'email');
  assert.equal(sent.nudges.length + sent.text.length + sent.held.length, 0);
});

test('the webhook reads words, photos, documents and delivery failures, and which number it was for', () => {
  const payload = { entry: [{ changes: [{ value: {
    metadata: { phone_number_id: '555' },
    contacts: [{ wa_id: '447700900123', profile: { name: 'Ann' } }],
    messages: [
      { from: '447700900123', id: 'w1', timestamp: '1', type: 'text', text: { body: 'Any news?' } },
      { from: '447700900123', id: 'w2', timestamp: '2', type: 'image', image: { id: 'm-img', mime_type: 'image/jpeg', caption: 'My passport' } },
      { from: '447700900123', id: 'w3', timestamp: '3', type: 'document', document: { id: 'm-doc', mime_type: 'application/pdf', filename: 'Mortgage offer.pdf' } },
      { from: '447700900123', id: 'w4', timestamp: '4', type: 'sticker', sticker: { id: 's' } },
    ],
    statuses: [{ id: 'wamid.out', status: 'failed', recipient_id: '447700900123', errors: [{ code: 131047, title: 'Re-engagement message' }] }],
  } }] }] };
  const { messages, statuses } = parseWebhook(payload);
  assert.equal(messages.length, 3, 'a sticker is nothing to file');
  assert.equal(messages[0].text, 'Any news?');
  assert.equal(messages[0].toPhoneNumberId, '555');
  assert.deepEqual(messages[1].media, { id: 'm-img', mimeType: 'image/jpeg', fileName: null });
  assert.equal(messages[1].text, 'My passport');
  assert.equal(messages[2].media?.fileName, 'Mortgage offer.pdf');
  assert.equal(statuses[0].status, 'failed');
  assert.match(statuses[0].error ?? '', /Re-engagement message \(code 131047\)/);
});

test("Meta's errors are given in its own words", () => {
  assert.equal(metaError(400, JSON.stringify({ error: { message: 'Invalid parameter', code: 100, error_data: { details: 'Template name does not exist' } } })), 'WhatsApp said: Template name does not exist (code 100)');
  assert.match(metaError(500, 'oops'), /refused it \(500\)/);
});

test('a template is submitted as a utility template with its example, and a file is fetched with the token', async () => {
  const calls: Array<{ url: string; init: { method: string; headers: Record<string, string>; body?: string } }> = [];
  const wa = new WhatsAppClient({ phoneNumberId: '555', accessToken: 'tok' }, async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/message_templates')) return { status: 200, text: async () => JSON.stringify({ id: 't', status: 'PENDING' }) };
    if (url.endsWith('/m-doc')) return { status: 200, text: async () => JSON.stringify({ url: 'https://lookaside.example/m-doc', mime_type: 'application/pdf' }) };
    return { status: 200, text: async () => '%PDF-1.4' };
  });
  const t = await wa.createTemplate('999', { name: 'conveyi_case_update', language: 'en_GB', body: 'Hello {{1}}, about {{2}}.', example: ['Sam', 'x'] });
  assert.equal(t.status, 'PENDING');
  const sentTemplate = JSON.parse(calls[0].init.body!);
  assert.equal(sentTemplate.category, 'UTILITY');
  assert.deepEqual(sentTemplate.components[0].example.body_text, [['Sam', 'x']]);
  const f = await wa.downloadMedia('m-doc');
  assert.equal(f.mimeType, 'application/pdf');
  assert.equal(calls.at(-1)!.url, 'https://lookaside.example/m-doc');
  assert.equal(calls.at(-1)!.init.headers.authorization, 'Bearer tok');
});

test('a voice note is read as a file to transcribe, with the number it came to', () => {
  const { messages } = parseWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '555' }, messages: [{ from: '447700900123', id: 'v1', timestamp: '1', type: 'audio', audio: { id: 'm-voice', mime_type: 'audio/ogg; codecs=opus' } }] } }] }] });
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].media, { id: 'm-voice', mimeType: 'audio/ogg; codecs=opus', fileName: null });
  assert.equal(messages[0].text, '');
});

test('the WhatsApp version: subject, the opening point, the links and any bank warning; no greeting or signature', async () => {
  const { chatVersion } = await import('../../../lib/server/comms/chat-version');
  const body = 'Hello Olivia,\n\nBefore we can exchange contracts on 21 Ashgrove Road we must verify where the money for the purchase is coming from. This is a legal requirement for every purchase, not a reflection on you. It applies to everyone we act for.\n\nPlease complete our secure proof-of-funds form: https://example.test/pof/abc\n\nIt asks where each part of the money comes from and lets you attach statements.\n\nNever send money to bank details you receive by email, even if the email appears to come from us.\n\nPeter Anwyll\nAnwyll & Co';
  const t = chatVersion({ subject: 'Your purchase of 21 Ashgrove Road — proof of funds', body, signer: 'Peter Anwyll', firm: 'Anwyll & Co', property: '21 Ashgrove Road' });
  assert.match(t, /^\*Proof of funds\*/, 'the topic, not the subject: they know what they are buying');
  assert.doesNotMatch(t, /Ashgrove|full details/);
  assert.match(t, /https:\/\/example\.test\/pof\/abc/);
  assert.match(t, /Never send money to bank details/);
  assert.doesNotMatch(t, /Hello Olivia|Peter Anwyll|lets you attach/);
  assert.ok(t.length < body.length);
});

test('the WhatsApp version drops a signature it knows only the firm of', async () => {
  const { chatVersion } = await import('../../../lib/server/comms/chat-version');
  const t = chatVersion({ subject: 'S', body: 'Hello Olivia,\n\nWe have sent our questions. We will chase if they are slow.\nPeter Anwyll\nAnwyll & Co (Demo)\n1 Park Row', firm: 'Anwyll & Co (Demo)' });
  assert.doesNotMatch(t, /Peter Anwyll|Park Row/);
  assert.match(t, /We will chase if they are slow\./);
});

test('the WhatsApp version: the portal is one word and the link, and nothing says the email has more', async () => {
  const { chatVersion } = await import('../../../lib/server/comms/chat-version');
  const t = chatVersion({ subject: 'Your purchase of 22 Ashgrove Road, Leeds LS6 2QE — searches ordered', property: '22 Ashgrove Road, Leeds LS6 2QE', firm: 'Anwyll & Co',
    body: 'Hello Olivia,\n\nWe have ordered the local search (CON29) and the drainage search for 22 Ashgrove Road, Leeds LS6 2QE. These usually take two to three weeks.\n\nYour portal:\nhttps://example.test/portal/abc\n\nAnwyll & Co' });
  assert.equal(t, '*Searches ordered*\n\nWe have ordered the local search (CON29) and the drainage search. These usually take two to three weeks.\n\nPortal: https://example.test/portal/abc');
});
