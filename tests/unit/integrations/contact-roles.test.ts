/**
 * Contacts that come from a case system: the other side's solicitor lands in the role the chases write to, and someone
 * with no address on file is never written to at a made-up one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStandInEmail, realEmail, standInEmail } from '../../../lib/contact-email';
import { CONTACT_ROLE as PMS } from '../../../lib/server/integrations/pms/adapters';
import { CONTACT_ROLE as INTOUCH } from '../../../lib/server/integrations/intouch/adapters';
import { contactRoleOf } from '../../../lib/server/integrations/leap/mapping';

test("every case system files the other side's solicitor as OTHER_SIDE, the role chases and requests go to", () => {
  assert.equal(PMS.other_side_solicitor, 'OTHER_SIDE');
  assert.equal(INTOUCH.other_side_solicitor, 'OTHER_SIDE');
  assert.equal(contactRoleOf('other_side_solicitor'), 'OTHER_SIDE');
});

test('the other party themself is never filed as their solicitor', () => {
  assert.notEqual(PMS.other_side, 'OTHER_SIDE');
  assert.notEqual(INTOUCH.other_side, 'OTHER_SIDE');
});

test('a contact with no address has a stand-in key no one can own, and it is never read as an address', () => {
  for (const system of ['clio', 'actionstep', 'intouch', 'leap']) {
    const key = standInEmail(system, '903');
    assert.match(key, /\.invalid$/);
    assert.equal(realEmail(key), null);
  }
  for (const old of ['903@clio.party', '4@actionstep.party', '7@intouch.party', 'x@leap.card']) assert.ok(isStandInEmail(old), old);
});

test('a real address is left alone', () => {
  assert.equal(realEmail(' conveyancing@bricks.example '), 'conveyancing@bricks.example');
  assert.equal(realEmail('info@garden.party'), 'info@garden.party');
  assert.equal(realEmail(''), null);
  assert.equal(realEmail(null), null);
});
