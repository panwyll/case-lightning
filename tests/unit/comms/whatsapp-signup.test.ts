import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppClient, exchangeSignupCode, type WhatsAppTransport } from '../../../lib/server/comms/whatsapp';

/** Meta's Embedded Signup calls, as its Tech Provider onboarding and webhook override pages give them. */
function recorder(reply: unknown = { success: true }, status = 200) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = [];
  const transport: WhatsAppTransport = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    return { status, text: async () => JSON.stringify(reply) };
  };
  return { calls, transport };
}

test('the popup\'s code is exchanged server to server for the firm\'s business token', async () => {
  const r = recorder({ access_token: 'biz-token', token_type: 'bearer' });
  const token = await exchangeSignupCode({ appId: '118', appSecret: 's3cret', code: 'one-off' }, r.transport);
  assert.equal(token, 'biz-token');
  const u = new URL(r.calls[0].url);
  assert.equal(r.calls[0].method, 'GET');
  assert.equal(u.pathname, '/v21.0/oauth/access_token');
  assert.deepEqual([u.searchParams.get('client_id'), u.searchParams.get('client_secret'), u.searchParams.get('code')], ['118', 's3cret', 'one-off']);
});

test('a refused code, or no token, is an error in Meta\'s words', async () => {
  await assert.rejects(exchangeSignupCode({ appId: '1', appSecret: 's', code: 'old' }, recorder({ error: { message: 'This authorization code has expired.' } }, 400).transport), /expired/);
  await assert.rejects(exchangeSignupCode({ appId: '1', appSecret: 's', code: 'x' }, recorder({}).transport), /no token/);
});

test('the firm\'s account is subscribed with its own webhook address, and the number registered with a PIN', async () => {
  const r = recorder();
  const c = new WhatsAppClient({ phoneNumberId: '555', accessToken: 'biz-token' }, r.transport);
  await c.subscribeApp('777', { uri: 'https://app.example/api/v1/comms/whatsapp/webhook?firm=f1', verifyToken: 'vt' });
  await c.registerNumber('123456');
  assert.equal(r.calls[0].method, 'POST');
  assert.match(r.calls[0].url, /\/777\/subscribed_apps$/);
  assert.equal(r.calls[0].headers.authorization, 'Bearer biz-token');
  assert.deepEqual(r.calls[0].body, { override_callback_uri: 'https://app.example/api/v1/comms/whatsapp/webhook?firm=f1', verify_token: 'vt' });
  assert.match(r.calls[1].url, /\/555\/register$/);
  assert.deepEqual(r.calls[1].body, { messaging_product: 'whatsapp', pin: '123456' });
});

test('a registration Meta refuses throws, so the connection waits for the PIN', async () => {
  const c = new WhatsAppClient({ phoneNumberId: '555', accessToken: 't' }, recorder({ error: { message: 'Two step verification PIN mismatch' } }, 400).transport);
  await assert.rejects(c.registerNumber('000000'), /PIN mismatch/);
});
