/**
 * The same conveyance read from two sources (the firm's case system and its mailbox) is one case: never made twice, and
 * never two cases merged on a guess (lib/server/case-match.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSameCase, nameKeys, sameCase } from '../../../lib/server/case-match';

const intouch = { id: 'it', address: '12 High Street, Leeds', postcode: 'LS1 1AA', names: ['Jo Bloggs', 'Sam Bloggs'], refs: ['ABC/1234'] };

test('the same property written two ways is the same case', () => {
  assert.equal(sameCase(intouch, { address: '12 High St, Leeds LS1 1AA', names: [] }), 'same', 'postcode and house');
  assert.equal(sameCase(intouch, { address: '12 High Street', names: ['Mrs J Bloggs'] }), 'same', 'street and a client');
  assert.equal(sameCase(intouch, { address: 'Leeds LS11AA', names: ['Mr S. Bloggs'] }), 'same', 'postcode and a client');
  assert.equal(sameCase(intouch, { address: null, refs: ['abc-1234'] }), 'same', "the firm's reference");
});

test('a neighbour, another flat or another postcode is a different case', () => {
  assert.equal(sameCase(intouch, { address: '14 High Street, Leeds LS1 1AA', names: ['Jo Bloggs'] }), 'different', 'another house');
  assert.equal(sameCase(intouch, { address: '12 High Street, York YO1 7HH', names: ['Jo Bloggs'] }), 'different', 'another postcode');
  assert.equal(
    sameCase({ address: 'Flat 2, 9 Arthur Road, London N7 6DS' }, { address: 'Flat 3, 9 Arthur Road, London N7 6DS' }),
    'different',
    'another flat in the building'
  );
  assert.equal(sameCase(intouch, { address: '3 Mill Lane, Otley', names: ['Jo Bloggs'] }), 'different', 'a name alone is nothing');
});

test('the postcode or the street with nothing else is for a person to decide', () => {
  assert.equal(sameCase(intouch, { address: 'Leeds LS1 1AA', names: ['Priya Shah'] }), 'maybe');
  assert.equal(sameCase(intouch, { address: '12 High Street', names: [] }), 'maybe');
  assert.equal(sameCase(intouch, { address: '40 Low Road, Leeds LS2 2BB', refs: ['ABC/1234'] }), 'maybe', 'a reference against a different postcode');
});

test('one sure match links; two sure matches are no answer', () => {
  const twin = { ...intouch, id: 'it2', refs: [] };
  const found = { address: '12 High St, Leeds LS1 1AA', names: ['Jo Bloggs'] };
  assert.equal(findSameCase(found, [intouch]).same?.id, 'it');
  const two = findSameCase(found, [intouch, twin]);
  assert.equal(two.same, null);
  assert.equal(two.maybe.length, 2);
});

test('names reduce to surnames, and a company to its name', () => {
  assert.deepEqual([...nameKeys(['Mr J Bloggs & Mrs A Smith-Jones'])].sort(), ['bloggs', 'smith-jones']);
  assert.ok(nameKeys(['Mr J Bloggs and Mrs A Smith']).has('smith'));
  assert.ok(nameKeys(['Acme Properties Ltd']).has('acme'));
});
