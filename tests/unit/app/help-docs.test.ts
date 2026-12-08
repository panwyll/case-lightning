/** The helper's knowledge (lib/server/help/docs.ts): a firm gets the product's docs, never the internal ones. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { helpDocs } from '../../../lib/server/help/docs';

test('the customers\' set is the product docs and nothing internal', () => {
  const { files, text } = helpDocs('customers');
  for (const want of ['whatsapp.md', 'email-filing.md', 'intouch-integration.md', 'spec/tasks.md', 'proof-of-funds.md']) assert.ok(files.includes(want), want);
  for (const f of files) assert.doesNotMatch(f, /^(security|sales|marketing|demo)\/|dev-server|local-dev|go-live|pilot|architecture-review|APPSOURCE|workload-baseline|epa-ux/, f);
  assert.doesNotMatch(text, /cyber essentials audit|Mac firewall|Open actions/i);
});

test('every doc listed for customers is there to read', () => {
  const { files } = helpDocs('customers');
  assert.ok(files.length >= 35, `only ${files.length} found`);
});

test('the developer\'s set is every doc, the internal ones too', () => {
  const { files } = helpDocs('everything');
  assert.ok(files.some((f) => f.startsWith('security/')));
  assert.ok(files.length > helpDocs('customers').files.length);
});
