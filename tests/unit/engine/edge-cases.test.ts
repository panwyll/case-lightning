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
  assert.ok(issueSteps(toMortgage.kind, 'buyer', toMortgage.event).some((x) => x.label === 'Request Lender And Broker Details'));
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
  const exchanged = { ...s, stage: 'pre_completion' as const, title: { ...s.title, documentId: 'doc-1' }, exchange: { ...s.exchange, exchangedAt: '2026-09-20T10:00:00Z', completionDate: '2026-10-20' }, reportOnTitle: { ...s.reportOnTitle, status: 'sent' as const } };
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
    [{ type: 'record_deal_event', event: 'sitting_tenant', detail: 'An AST runs to March' }, 'sitting_tenant', /Record Property Vacant/],
    [{ type: 'record_deal_event', event: 'contract_race', detail: 'Seller sent contracts to two buyers' }, 'contract_race', /Race Terms/],
    [{ type: 'record_deal_event', event: 'separate_lender_solicitor', detail: 'Not on the Barclays panel' }, 'separate_lender_solicitor', /Lender's Solicitor/],
    [{ type: 'record_property_event', event: 'spray_foam', detail: 'Survey found foam in the loft' }, 'spray_foam', /Installation Details/],
    [{ type: 'record_property_event', event: 'non_standard_construction', detail: 'PRC house' }, 'non_standard_construction', /Query Construction/],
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
    caution: 'title_restriction', caution_sale: 'title_restriction', charging_order: 'title_restriction', charging_order_sale: 'title_restriction', form_ll: 'title_restriction', form_ll_sale: 'title_restriction', form_a_sale: 'title_restriction',
    home_rights: 'title_defect', home_rights_sale: 'title_defect', unilateral_notice: 'title_defect', court_order: 'title_restriction', restriction_consent: 'title_restriction', restriction_consent_sale: 'title_restriction',
    option_preemption: 'third_party_encumbrance', s157_resale: 'third_party_encumbrance', overage: 'third_party_encumbrance', chancel: 'search_adverse_entry', mines_minerals: 'third_party_encumbrance', positive_covenant: 'restrictive_covenant',
    common_land: 'search_adverse_entry', right_of_way: 'search_adverse_entry', coastal_erosion: 'environmental_risk', compulsory_purchase: 'search_adverse_entry',
    proprietor_dissolved: 'title_defect', separate_title: 'title_defect', party_wall: 'third_party_encumbrance', ransom_strip: 'missing_easement', cross_border: 'sdlt_basis',
    event_fee: 'lease_defect', reversionary_lease: 'lease_defect', lease_extension_notice: 'short_lease', freeholder_dissolved: 'lease_defect', lease_breach: 'lease_defect', enfranchisement_in_progress: 'lease_defect', lease_plan_mismatch: 'lease_defect',
    bsa_non_qualifying: 'building_safety', bsa_landlord_certificate: 'building_safety', bsa_remediation: 'building_safety', bsa_higher_risk: 'building_safety', ews1: 'building_safety',
    raac_hac: 'survey_defect', mundic: 'survey_defect', knotweed: 'survey_defect', subsidence: 'survey_defect', green_deal: 'survey_defect', failed_insulation: 'survey_defect', oil_tank: 'environmental_risk', septic_discharge: 'environmental_risk',
    mining: 'environmental_risk', contaminated_land: 'environmental_risk', flood_risk: 'environmental_risk', planning_enforcement: 'planning_permission_missing', build_over: 'search_adverse_entry', unadopted_road: 'missing_easement',
    care_charge: 'title_defect', short_sale: 'client_change',
    'shape:park_home': 'third_party_consent', 'shape:discount_sale': 'shared_ownership_terms', 'shape:retirement': 'lease_defect', 'shape:islamic_finance': 'lender_approval', 'shape:guarantor': 'client_change', 'shape:family_assist': 'second_charge_consent', 'shape:bridging': 'second_charge_consent', 'shape:hmo': 'buy_to_let_conditions', 'shape:holiday_let': 'buy_to_let_conditions',
    occupancy_tie: 'search_adverse_entry', planning_designation: 'search_adverse_entry', ground_rent_2022: 'ground_rent_issue', first_refusal: 'third_party_encumbrance', rights_of_light: 'third_party_encumbrance',
  };
  for (const [event, kind] of Object.entries(kindOf)) {
    const allowed = ISSUE_KIND_SPEC[kind].resolutions;
    for (const st of issueSteps(kind, 'buyer', event)) if (st.kind === 'outcome') assert.ok(allowed.includes(st.resolution), `${event}: ${st.label} (${st.resolution}) is not a ${kind} resolution`);
  }
});

test('the readers catch a 2022-Act ground rent, a freehold with flats let, and an occupancy tie', async () => {
  const { leaseFindings, titleFindings, searchFindings } = await import('../../../lib/server/engine/findings');
  const ctx = { side: 'buyer' as const, hasLender: true };
  assert.ok(leaseFindings([], { leaseDate: '2023-04-01', groundRentPenniesPa: 25_000 }, ctx).some((f) => f.code === 'GROUND_RENT_ACT_2022'));
  assert.ok(!leaseFindings([], { leaseDate: '2019-04-01', groundRentPenniesPa: 25_000 }, ctx).some((f) => f.code === 'GROUND_RENT_ACT_2022'));
  const lets = title({ notices: [{ code: 'N1', text: 'Lease of Flat 1 dated 1 May 1990', register: 'C' }, { code: 'N2', text: 'Lease of Flat 2 dated 1 May 1990', register: 'C' }] });
  assert.ok(titleFindings(lets, ctx).some((f) => f.code === 'LTA1987_FIRST_REFUSAL'));
  const tie = searchFindings({ searchType: 'LOCAL', flags: [{ code: 'AGRICULTURAL_OCCUPANCY', severity: 'high', description: 'Condition 3 restricts occupation to agricultural workers' }] } as never, ctx);
  assert.equal(tie[0]?.gate, 'exchange');
  const a4 = searchFindings({ searchType: 'LOCAL', flags: [{ code: 'ARTICLE_4_DIRECTION', severity: 'medium', description: 'Article 4 direction removing permitted development' }] } as never, ctx);
  assert.equal(a4[0]?.gate, 'none', 'an Article 4 direction is advice, not a hold');
});

test('a search finding carries its own steps through the machine (the code is searchType:CODE)', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: ['LOCAL'] } as never);
  const s0 = await h.svc.getState(TENANT, MATTER);
  const s = { ...s0, searches: { ...s0.searches, LOCAL: { searchType: 'LOCAL', cycle: 1, status: 'returned', orderedAt: '2026-09-01T00:00:00Z', returnedAt: '2026-09-20T00:00:00Z', documentId: 'doc-9', facts: null, flags: [], decisionEventId: null, resolution: null } } } as never;
  const { events } = decide(s, { type: 'search_extracted', actor: USER, searchType: 'LOCAL', documentId: 'doc-9', extractor: 'mock', facts: { searchType: 'LOCAL', flags: [{ code: 'LISTED_BUILDING', severity: 'medium', description: 'Grade II listed' }], confidence: 0.95 } } as never, { now: new Date('2026-10-01T10:00:00Z') });
  const raised = events.filter((e) => e.type === 'issue_raised').map((e) => e.payload as { event?: string });
  assert.ok(raised.some((p) => p.event === 'listed_building'), JSON.stringify(events.map((e) => e.type)));
});

test('every new property event raises an issue carrying its own steps', async () => {
  const events = ['lease_extension_notice', 'freeholder_dissolved', 'lease_breach', 'enfranchisement_in_progress', 'lease_plan_mismatch', 'bsa_non_qualifying', 'bsa_landlord_certificate', 'bsa_remediation', 'bsa_higher_risk', 'ews1', 'raac_hac', 'mundic', 'knotweed', 'subsidence', 'green_deal', 'failed_insulation', 'oil_tank', 'septic_discharge', 'care_charge', 'short_sale', 'proprietor_dissolved', 'separate_title', 'party_wall', 'ransom_strip', 'cross_border', 'rights_of_light'];
  for (const event of events) {
    const h = harness();
    await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: [] });
    const r = await h.svc.run(TENANT, MATTER, { type: 'record_property_event', actor: USER, event, detail: 'Recorded in a test' } as never);
    const i = Object.values(r.state.issues).find((x) => x.event === event);
    assert.ok(i, `${event}: an issue carrying the event`);
    assert.ok(issueSteps(i!.kind, 'buyer', i!.event).some((x) => x.kind === 'outcome' || x.kind === 'action'), `${event}: an outcome or action`);
  }
});

test('every new shape raises its checklist with its own steps', async () => {
  const { SHAPE_SPEC } = await import('../../../lib/server/engine/shapes');
  for (const shape of ['park_home', 'discount_sale', 'retirement', 'islamic_finance', 'guarantor', 'family_assist', 'bridging', 'hmo', 'holiday_let'] as const) {
    const h = harness();
    await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: [] });
    const r = await h.svc.run(TENANT, MATTER, { type: 'add_shape', actor: USER, shape } as never);
    const i = Object.values(r.state.issues).find((x) => x.event === `shape:${shape}`);
    assert.ok(i && i.kind === SHAPE_SPEC[shape].issue.kind, `${shape}: its issue`);
  }
});

test('the register and lease readers catch the research cases, each with its steps on the right side', async () => {
  const { titleFindings, leaseFindings } = await import('../../../lib/server/engine/findings');
  const ctx = { side: 'buyer' as const, hasLender: true };
  const codes = (t: TitleFacts) => titleFindings(t, ctx).map((f) => f.code.split(':')[0]);
  const r = (text: string) => title({ restrictions: [{ code: 'R9', text, register: 'B' }] });
  assert.ok(codes(r('Caution against first registration in favour of Acme Ltd')).includes('CAUTION'));
  assert.ok(codes(r('No disposition of the registered estate is to be registered without notice to Bank plc in whose favour a charging order was made')).includes('CHARGING_ORDER'));
  assert.ok(codes(r('No disposition by the proprietor is to be registered unless accompanied by a certificate by a conveyancer that the conveyancer is satisfied that the person who executed the document is the same person as the proprietor')).includes('FORM_LL'));
  assert.ok(codes(r('No disposition without a certificate that section 157 Housing Act 1985 has been complied with')).includes('S157'));
  assert.ok(codes(title({ charges: [{ code: 'C2', text: 'Overage deed dated 1 May 2001 in favour of Farmer Giles', register: 'C' }] })).includes('OVERAGE'));
  assert.ok(leaseFindings([], { clauses: [{ code: 'L1', topic: 'alienation', text: 'On any assignment the tenant shall pay an event fee of 1% of the sale price for each year of occupation' }] }, ctx).some((f) => f.code === 'EVENT_FEE'));
  assert.ok(leaseFindings([], { leaseDate: '1990-01-01', termStartDate: '2015-01-01' }, ctx).some((f) => f.code === 'REVERSIONARY_LEASE'));
  // Selling, a Form A restriction gets the second-trustee steps put to our client.
  assert.ok(issueSteps('title_restriction', 'seller', 'form_a_sale').some((x) => /Second Trustee/.test(x.label)));
});
