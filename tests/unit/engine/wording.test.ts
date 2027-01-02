import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ACKS, CHASES, CLIENT_UPDATES, PARTY_NOTICES } from '../../../lib/server/comms/templates';
import { enquiryTopic } from '../../../lib/server/engine/proposal-words';

/** docs/spec/wording.md: emails state the fact and what is needed, and a task title is a fixed form. */
const CHAT = /good news|congratulations|\bjust\b|\bquick\b|to hand\b|talk it through|right now|at the moment|nothing (?:more )?is needed|for every client|for everyone|your own advice|so you do not have to|we would rather|than find out|on purpose|how is the .{1,20} going|a little more|a few minutes|ten minutes|come back to us|have been through|straight away|let us know/i;

test('no email template is chatty, pads or justifies itself', () => {
  for (const t of Object.values({ ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS })) {
    const hit = CHAT.exec(`${t.subject}\n${t.body}`);
    assert.equal(hit, null, `${t.key}: "${hit?.[0]}"`);
  }
});

test('step titles are verb and object, with no articles', () => {
  const src = fs.readFileSync('lib/server/engine/due.ts', 'utf8');
  // Every string on a step's title, up to its detail or date.
  const titles = src.split('title: ').slice(1).flatMap((x) => [...x.slice(0, 500).split(/, (?:detail|dueDate|\.\.\.)|\}\)/)[0].matchAll(/'([^'\n]{12,})'|"([^"\n]{12,})"|`([^`\n]{12,})`/g)].map((m) => m[1] ?? m[2] ?? m[3])).filter((t) => /^[A-Z]/.test(t));
  assert.ok(titles.length > 40, `${titles.length}`);
  for (const t of titles) assert.doesNotMatch(t.replace(/\$\{[^}]*\}/g, ''), /\b(the|our|their|your|it is|whether)\b/i, t);
});

test("an enquiry's title is its subject", () => {
  assert.equal(enquiryTopic('Please confirm who maintains the rear boundary fence.'), 'rear boundary fence');
  assert.equal(enquiryTopic('Please provide the boiler service history and provide the certificate.'), 'boiler service history');
  assert.equal(enquiryTopic('Boundary ownership'), 'boundary ownership');
});
