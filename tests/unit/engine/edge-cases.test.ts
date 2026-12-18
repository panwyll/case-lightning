/**
 * Unusual turns a case takes after it has started, each ending in real steps rather than a halt:
 * the funding switching, the title read again after the report or after exchange, unregistered land.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER } from './helpers';
import { decide } from '../../../lib/server/engine/machine';
import { issueSteps, ISSUE_KIND_SPEC } from '../../../lib/server/engine/issues';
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

test('recorded deal and property events raise issues with their own steps, side by side', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: [] });
  const cases: Array<[Record<string, unknown>, string, RegExp]> = [
    [{ type: 'record_deal_event', event: 'sitting_tenant', detail: 'An AST runs to March' }, 'sitting_tenant', /Checked Empty/],
    [{ type: 'record_deal_event', event: 'contract_race', detail: 'Seller sent contracts to two buyers' }, 'contract_race', /Wasted Costs/],
    [{ type: 'record_deal_event', event: 'separate_lender_solicitor', detail: 'Not on the Barclays panel' }, 'separate_lender_solicitor', /Who Acts For You/],
    [{ type: 'record_property_event', event: 'spray_foam', detail: 'Survey found foam in the loft' }, 'spray_foam', /Installation Details/],
    [{ type: 'record_property_event', event: 'non_standard_construction', detail: 'PRC house' }, 'non_standard_construction', /How It Is Built/],
    [{ type: 'record_property_event', event: 'adverse_possession', detail: 'Garden strip' }, 'adverse_possession', /Statutory Declaration/],
    [{ type: 'record_property_event', event: 'searches_declined', detail: 'Client wants speed' }, 'searches_declined', /No-Search Indemnity/],
  ];
  for (const [cmd, event, step] of cases) {
    const r = await h.svc.run(TENANT, MATTER, { actor: USER, ...cmd } as never);
    const i = Object.values(r.state.issues).find((x) => x.event === event);
    assert.ok(i, `${event}: an issue carrying the event`);
    assert.ok(issueSteps(i!.kind, 'buyer', i!.event).some((x) => step.test(x.label)), `${event}: its own steps`);
  }
});

test('a listed building read on the search carries its own steps, never an indemnity', async () => {
  const steps = issueSteps('planning_permission_missing', 'buyer', 'listed_building');
  assert.ok(!steps.some((x) => x.kind === 'outcome' && x.resolution === 'indemnity_policy'));
  assert.ok(steps.some((x) => /Listed Building Consents/.test(x.label)));
});

test('a contract race on a sale asks the client for consent to disclose it', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', hasLender: false, requiredSearches: [] } as never);
  const r = await h.svc.run(TENANT, MATTER, { type: 'record_deal_event', actor: USER, event: 'contract_race', detail: 'Two buyers' });
  const i = Object.values(r.state.issues).find((x) => x.event === 'contract_race_sale');
  assert.ok(i && issueSteps(i.kind, 'seller', i.event).some((x) => /Consent To Disclose/.test(x.label)));
});

test('every outcome on these event steps is one the issue they ride on can be resolved with', () => {
  const kindOf: Record<string, Parameters<typeof issueSteps>[0]> = {
    sitting_tenant: 'third_party_encumbrance', sitting_tenant_sale: 'third_party_encumbrance', contract_race: 'transaction_at_risk', contract_race_sale: 'transaction_at_risk',
    separate_lender_solicitor: 'lender_approval', adverse_possession: 'title_defect', deeds_lost: 'title_defect', searches_declined: 'search_adverse_entry',
    landlord_missing: 'lease_defect', spray_foam: 'survey_defect', non_standard_construction: 'survey_defect', ap1_cancelled: 'title_defect',
    listed_building: 'planning_permission_missing', private_drainage: 'search_adverse_entry', rentcharge: 'third_party_encumbrance', estate_charge: 'third_party_encumbrance',
    possessory_title: 'title_defect', 'shape:overseas_entity': 'company_buyer_checks', 'shape:client_abroad': 'aml_kyc_problem',
  };
  for (const [event, kind] of Object.entries(kindOf)) {
    const allowed = ISSUE_KIND_SPEC[kind].resolutions;
    for (const st of issueSteps(kind, 'buyer', event)) if (st.kind === 'outcome') assert.ok(allowed.includes(st.resolution), `${event}: ${st.label} (${st.resolution}) is not a ${kind} resolution`);
  }
});
