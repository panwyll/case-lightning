/** On-screen counts read as English (lib/plural.ts): never "3 entrys" or "1 queries". */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { count, plural } from '@/lib/plural';

test('plurals follow English: -y to -ies, -s/-ch to -es, irregulars, the head noun of a phrase', () => {
  const cases: Array<[string, string]> = [
    ['entry', 'entries'], ['query', 'queries'], ['day', 'days'], ['search', 'searches'], ['box', 'boxes'], ['point', 'points'],
    ['person', 'people'], ['working day', 'working days'], ['special condition', 'special conditions'], ['point of law', 'points of law'],
    ['PSC', 'PSCs'], ['Entry', 'Entries'], ['enquiry', 'enquiries'], ['charge', 'charges'], ['analysis', 'analyses'],
  ];
  for (const [one, many] of cases) assert.equal(plural(one), many, one);
});

test('a count picks one or many', () => {
  assert.equal(count(1, 'query'), '1 query');
  assert.equal(count(3, 'entry'), '3 entries');
  assert.equal(count(0, 'point'), '0 points');
  assert.equal(count(2, 'person'), '2 people');
});
