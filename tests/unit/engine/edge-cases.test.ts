/**
 * Unusual turns a case takes after it has started, each ending in real steps rather than a halt:
 * the funding switching, the title read again after the report or after exchange, unregistered land.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER } from './helpers';
import { decide } from '../../../lib/server/engine/machine';
import { issueSteps } from '../../../lib/server/engine/issues';
import type { TitleFacts } from '../../../lib/server/engine/types';

const title = (extra: Partial<TitleFacts> = {}): TitleFacts => ({ titleNumber: 'AB12345', tenure: 'freehold', restrictions: [], charges: [], covenants: [], confidence: 0.95, ...extra });

test('cash to mortgage and back: each switch raises an issue whose steps reach the lender and the other side', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: [] });
  let r = await h.svc.run(TENANT, MATTER, { type: 'set_funding', actor: USER, hasLender: true, reason: 'Now borrowing from Nationwide' });
  const toMortgage = Object.values(r.state.issues).find((i) => i.event === 'funding_to_mortgage')!;
  assert.ok(toMortgage, 'an issue for the switch');
  assert.equal(r.state.mortgage.status, 'awaiting');
  assert.ok(issueSteps(toMortgage.kind, 'buyer', toMortgage.event).some((x) => x.label === 'Ask For The Lender And Broker'));
  r = await h.svc.run(TENANT, MATTER, { type: 'set_funding', actor: USER, hasLender: false, reason: 'Mortgage declined; parents paying' });
  const toCash = Object.values(r.state.issues).find((i) => i.event === 'funding_to_cash')!;
  assert.ok(issueSteps(toCash.kind, 'buyer', toCash.event).some((x) => x.kind === 'message' && x.to === 'lender'));
});

test('unregistered land: the issue carries the epitome steps for the side we act for', () => {
  assert.ok(issueSteps('title_defect', 'buyer', 'unregistered_land').some((x) => /K15/.test(x.label)));
  assert.ok(issueSteps('title_defect', 'seller', 'unregistered_land_sale').some((x) => /Original Deeds/.test(x.label)));
});

test('the title read again after exchange is an issue holding completion, not a refusal', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: [] });
  const s = await h.svc.getState(TENANT, MATTER);
  const exchanged = { ...s, stage: 'pre_completion' as const, exchange: { ...s.exchange, exchangedAt: '2026-09-20T10:00:00Z', completionDate: '2026-10-20' }, reportOnTitle: { ...s.reportOnTitle, status: 'sent' as const } };
  const { events } = decide(exchanged, { type: 'title_extracted', actor: USER, documentId: 'doc-2', facts: title({ restrictions: [{ code: 'RX1', text: 'A new restriction', register: 'B' }] }), extractor: 'mock' }, { now: new Date('2026-10-01T10:00:00Z') });
  const raised = events.find((e) => e.type === 'issue_raised')!.payload as { gate: string; event: string; sourceDocumentId: string };
  assert.equal(raised.gate, 'completion');
  assert.equal(raised.event, 'late_title_information');
  assert.equal(raised.sourceDocumentId, 'doc-2');
  assert.ok(!events.some((e) => e.type === 'title_extracted'), 'the exchanged title stands');
});
