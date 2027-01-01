import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENTS_WITH_STEPS, issueSteps } from '@/lib/server/engine/issues';

const machine = readFileSync(new URL('../../../lib/server/engine/machine.ts', import.meta.url), 'utf8');

test('an issue the engine raises with an event has steps of its own', () => {
  const events = [...machine.matchAll(/withEvent\('([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(events.length > 10);
  for (const e of new Set(events)) assert.ok(EVENTS_WITH_STEPS.includes(e), `${e}: no steps of its own`);
});

test('a priority search, an uncovered charge or a wrong register is never answered with an indemnity policy', () => {
  for (const e of ['os1_again', 'os1_new_entry', 'charges_uncovered', 'redeem_direct', 'register_wrong']) {
    const labels = issueSteps('title_defect', 'buyer', e).map((s) => s.label);
    assert.ok(labels.length >= 2, e);
    assert.ok(!labels.some((l) => /indemnity/i.test(l)), `${e}: ${labels.join(', ')}`);
  }
});
