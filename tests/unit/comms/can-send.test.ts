import test from 'node:test';
import assert from 'node:assert/strict';
import { explainSendError } from '@/lib/server/comms/errors';
import { recipientOf } from '@/lib/server/comms/can-send';

test('a client with no address is asked for an address, never told to reconnect the mailbox', () => {
  const r = explainSendError(new Error('No client channel available (no opted-in WhatsApp number and no email address).'));
  assert.doesNotMatch(r.reason, /mailbox/i);
  assert.match(explainSendError(new Error('No email sender configured.')).reason, /mailbox/i);
});

test('who a message is for, before it is approved', () => {
  assert.equal(recipientOf('client_update', { template: 'searches_ordered' }), 'client');
  assert.equal(recipientOf('client_update', { kind: 'id_check_request' }), null);
  assert.equal(recipientOf('chase', { recipientRole: 'lender' }), 'lender');
  assert.equal(recipientOf('counterparty_update', { to: 'estate_agent' }), 'estate_agent');
  // Written to someone it names itself: not ours to judge.
  assert.equal(recipientOf('chase', { recipientRole: 'client', party: 'donor-1' }), null);
  assert.equal(recipientOf('search_order', { searchType: 'LLC1' }), null);
});
