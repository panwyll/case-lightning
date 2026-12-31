import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeAddress } from '../../../lib/address';
import { matterRefFrom } from '../../../lib/ref-name';

/** New Case (NewMatter.tsx) builds the reference from the address without its country, which is filled in before anything is typed. */
test('a new case is not called ENGLAND before an address is typed', () => {
  const ref = (a: { building?: string; street?: string; town?: string; postcode?: string }) => matterRefFrom({ buyerNames: ['Jane Smith'], propertyAddress: composeAddress({ building: '', street: '', town: '', postcode: '', ...a, country: '' }) });
  assert.equal(ref({}), 'SMITH');
  assert.equal(ref({ building: '14', street: 'Oak Street', postcode: 'SW1A 1AA' }), 'SMITH-SW1A');
});
