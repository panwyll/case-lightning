/** Microsoft sign-in tokens are kept encrypted (lib/server/crypto.ts sealToken), and one kept before that still reads. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a token is sealed with the app key and opens again; an old plain one reads as it is', async () => {
  process.env.APP_ENCRYPTION_KEY ||= 'test-key-for-sealing';
  const { sealToken, openToken } = await import('../../../lib/server/crypto');
  const sealed = sealToken('eyJ0eXAi.secret.token')!;
  assert.match(sealed, /^enc:/);
  assert.ok(!sealed.includes('secret'), 'nothing of the token shows');
  assert.equal(openToken(sealed), 'eyJ0eXAi.secret.token');
  assert.equal(openToken('eyJ0eXAi.plain.token'), 'eyJ0eXAi.plain.token', 'kept before sealing');
  assert.equal(sealToken(null), null);
  assert.equal(openToken(null), null);
});
