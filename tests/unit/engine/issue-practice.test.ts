/**
 * An issue's letters go to the person a conveyancer would write to, and say what they would say
 * (docs/spec/issues.md "The right person is asked"): each rule here was once broken by a step that worked.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS_WITH_STEPS, ISSUE_KINDS, ISSUE_KIND_SPEC, SELLERS_LENDER, asksIfProceeding, issueSteps, type IssueKind, type IssueStep, type StepSide } from '../../../lib/server/engine/issues';
import { scenarioOf } from '../../../lib/server/engine/case-scenarios';
import { partyEventConsequences } from '../../../lib/server/engine/people';
import { initialState, type MatterState } from '../../../lib/server/engine/types';

type Message = Extract<IssueStep, { kind: 'message' }>;
const offered = (e: string, side: StepSide) => (e.startsWith('sc:') ? scenarioOf(e.slice(3))!.sides.includes(side) : e.startsWith('job:') ? side === 'owner' : side === 'seller' || !/_missed_sale$|_lender_sale$/.test(e));
/** Every kind and every event, as it is offered on this side. */
const everything = (side: StepSide): Array<[string, IssueStep[]]> => [
  ...ISSUE_KINDS.map((k): [string, IssueStep[]] => [k, issueSteps(k, side)]),
  ...EVENTS_WITH_STEPS.filter((e) => offered(e, side)).map((e): [string, IssueStep[]] => [e, issueSteps(e.startsWith('sc:') ? scenarioOf(e.slice(3))!.kind : 'other', side, e)]),
];
const messages = (steps: IssueStep[], to?: string) => steps.filter((x): x is Message => x.kind === 'message' && (!to || x.to === to));
const scenario = (id: string, side: StepSide) => issueSteps(scenarioOf(id)!.kind, side, `sc:${id}`);
const said = (steps: IssueStep[], to?: string) => messages(steps, to).map((x) => `${x.label} ${x.purpose} ${x.sentence}`).join('\n');

test('a seller\'s own lender is written to only about being repaid', () => {
  const bad = everything('seller').filter(([name, steps]) => messages(steps, 'lender').length && !SELLERS_LENDER.has(name)).map(([name]) => name);
  assert.deepEqual(bad, []);
  for (const e of SELLERS_LENDER) assert.ok(messages(issueSteps('other', 'seller', e), 'lender').length, `${e}: still reaches the lender`);
});

test('the buyer\'s mortgage, on a sale, is asked about through the buyer\'s solicitor', () => {
  const kinds: IssueKind[] = ['mortgage_offer_outstanding', 'mortgage_condition_outstanding', 'mortgage_offer_expiring', 'mortgage_offer_expired', 'mortgage_offer_expiry_unknown', 'mortgage_at_risk', 'valuation_issue', 'lender_approval', 'lender_funds_delayed'];
  for (const k of kinds) {
    const steps = issueSteps(k, 'seller');
    assert.ok(messages(steps, 'seller_solicitor').length, `${k}: their solicitor is asked`);
    assert.ok(!/your (mortgage|broker)/i.test(said(steps, 'client')), `${k}: our seller is not told it is their mortgage`);
  }
});

test('acting for the buyer, nothing tells an agent to hold or release keys; the seller\'s solicitor is asked', () => {
  const bad = everything('buyer').filter(([, steps]) => messages(steps, 'estate_agent').some((x) => /\bkeys?\b/i.test(x.sentence) || /release|hold the/i.test(x.label))).map(([name]) => name);
  assert.deepEqual(bad, []);
  assert.match(said(issueSteps('completion_failure', 'buyer', 'keys_not_released'), 'seller_solicitor'), /authorise release of the keys/);
  // Selling, the keys are ours to hold back.
  assert.match(said(issueSteps('completion_failure', 'seller', 'completion_missed'), 'estate_agent'), /do not release the keys/);
});

test('our own client\'s delay is asked of our client; the other side is given our timescale, not asked for theirs', () => {
  for (const [kind, side] of [['buyer_delay', 'buyer'], ['seller_delay', 'seller']] as const) {
    const steps = issueSteps(kind, side);
    assert.equal(messages(steps)[0].to, 'client', `${kind} (${side})`);
    assert.doesNotMatch(said(steps, 'seller_solicitor'), /your client's timescale to exchange/);
  }
  for (const [kind, side] of [['seller_delay', 'buyer'], ['buyer_delay', 'seller']] as const) assert.match(said(issueSteps(kind, side), 'seller_solicitor'), /your client's timescale to exchange/);
});

test('whether the other side is asked if they are proceeding depends on whose position is in doubt', () => {
  const clients = ['Asha Patel', 'Ben Carter'];
  assert.ok(asksIfProceeding({ kind: 'transaction_at_risk' }, clients));
  assert.ok(asksIfProceeding({ kind: 'transaction_at_risk', party: 'Chris Lee' }, clients));
  assert.ok(!asksIfProceeding({ kind: 'transaction_at_risk', party: ' asha patel ' }, clients), 'our own client');
  for (const event of ['uncontactable', 'contract_race', 'sc:client_having_doubts', 'sc:change_property', 'sc:other_side_withdrew']) assert.ok(!asksIfProceeding({ kind: 'transaction_at_risk', event }, clients), event);
  assert.ok(!asksIfProceeding({ kind: 'seller_delay' }, clients));
  const s = { ...initialState('t', 'm'), partyNames: clients } as MatterState;
  const [lost] = partyEventConsequences(s, { event: 'uncontactable', party: 'Asha Patel', hasAttorney: null }, 'buyer');
  assert.ok(!asksIfProceeding({ ...lost, party: 'Asha Patel' }, clients), 'a client we cannot reach');
});

test('our client\'s doubts are put to our client, and the other side is told only that we await instructions', () => {
  for (const side of ['buyer', 'seller'] as const) {
    const steps = scenario('client_having_doubts', side);
    assert.equal(messages(steps)[0].to, 'client');
    assert.doesNotMatch(messages(steps, 'seller_solicitor').map((x) => x.sentence).join(), /your client|doubt|second thoughts|may not/i);
    assert.equal(messages(steps, 'estate_agent').length, 0);
  }
  assert.deepEqual(messages(scenario('client_having_doubts', 'owner')).map((x) => x.to), ['client']);
});

test('a valuation or a late offer goes to the client and their broker; an extension can be asked of either', () => {
  for (const side of ['buyer', 'owner'] as const) {
    for (const k of ['valuation_issue', 'mortgage_offer_outstanding'] as const) {
      assert.equal(messages(issueSteps(k, side), 'lender').length, 0, `${k} (${side})`);
      assert.match(said(issueSteps(k, side), 'client'), /broker/);
    }
    for (const k of ['mortgage_offer_expiring', 'mortgage_offer_expired'] as const) assert.deepEqual(messages(issueSteps(k, side)).map((x) => x.to), ['client', 'lender'], `${k} (${side})`);
  }
});

test('a document signed wrongly goes back to whoever signed it, undated', () => {
  const steps = issueSteps('document_execution_problem', 'buyer');
  assert.deepEqual(messages(steps).map((x) => x.to), ['client', 'seller_solicitor']);
  assert.match(said(steps, 'client'), /leave the date blank/);
  assert.doesNotMatch(said(steps, 'client'), /dated/);
});

test('a company is asked only for what is not public', () => {
  const steps = issueSteps('company_buyer_checks', 'buyer');
  assert.ok(steps.some((x) => x.kind === 'action' && /Companies House/.test(x.label)));
  assert.doesNotMatch(messages(steps, 'client')[0].sentence, /certificate of incorporation|articles|register of/i);
});

test('the lender hears about incentives and letting terms only after the papers are checked', () => {
  for (const k of ['new_build_pack', 'buy_to_let_conditions'] as const) {
    const steps = issueSteps(k, 'buyer');
    const checked = steps.findIndex((x) => x.kind === 'action' && /Compared|Checked/.test(x.label)), told = steps.findIndex((x) => x.kind === 'message' && x.to === 'lender');
    assert.ok(checked >= 0 && checked < told, k);
  }
  assert.equal(messages(issueSteps('new_build_pack', 'buyer'))[0].to, 'seller_solicitor', 'the developer completes the form');
});

test('a second lender is not written to as if it were the first', () => {
  for (const side of ['buyer', 'seller', 'owner'] as const) assert.equal(messages(issueSteps('second_charge_consent', side), 'lender').length, 0, side);
});

test('a missing discharge is the seller\'s solicitor\'s to get for a buyer, and the lender\'s for whoever owed it', () => {
  assert.deepEqual(messages(scenario('discharge_lost', 'buyer')).map((x) => x.to), ['seller_solicitor']);
  assert.match(said(scenario('discharge_lost', 'buyer')), /undertook/);
  assert.deepEqual(messages(scenario('discharge_lost', 'seller')).map((x) => x.to), ['lender', 'seller_solicitor']);
  assert.doesNotMatch(said(scenario('discharge_lost', 'seller'), 'seller_solicitor'), /proof of payment/);
  assert.deepEqual(messages(scenario('discharge_lost', 'owner')).map((x) => x.to), ['lender']);
});

test('each side of a scenario is asked what only it can answer', () => {
  // A right over our seller's own land: our client has the agreement.
  assert.equal(messages(scenario('control_rights', 'seller'))[0].to, 'client');
  assert.doesNotMatch(said(scenario('control_rights', 'seller'), 'seller_solicitor'), /send us/);
  // A lease at its end: the right to a new one is the seller's.
  assert.equal(messages(scenario('short_or_expired_lease', 'buyer'))[0].to, 'seller_solicitor');
  assert.doesNotMatch(said(scenario('short_or_expired_lease', 'buyer'), 'client'), /your right/);
  // A mistake in the seller's title: the seller corrects it.
  assert.equal(messages(scenario('title_mistake', 'buyer'))[0].to, 'seller_solicitor');
  assert.doesNotMatch(said(scenario('title_mistake', 'buyer'), 'client'), /We are asking HM Land Registry/);
  assert.equal(messages(scenario('trustees_selling', 'buyer'))[0].to, 'seller_solicitor');
  // The housing provider is the seller's to deal with.
  assert.equal(messages(scenario('staircase_and_sell', 'buyer'), 'managing_agent').length, 0);
  // A seller is not told what they pay, nor about the buyers' tax.
  assert.doesNotMatch(said(scenario('foreign_price', 'seller'), 'client'), /you pay|tax/i);
  assert.doesNotMatch(said(scenario('sub_sale', 'seller'), 'client'), /tax/i);
});

test('a request for personal data is acknowledged to our client only if they made it', () => {
  const steps = scenario('subject_access', 'buyer');
  assert.match(steps[0].label, /^Record Requester's Identity$/);
  assert.match(messages(steps, 'client')[0].label, /^Acknowledge Client's Request$/);
  assert.ok(steps.some((x) => x.kind === 'action' && /To Third Party$/.test(x.label)));
});

test('every issue can still be settled from its own steps, on every side, with outcomes of its kind', () => {
  const bad: string[] = [];
  for (const side of ['buyer', 'seller', 'owner'] as const) {
    for (const e of EVENTS_WITH_STEPS.filter((x) => x.startsWith('sc:') && offered(x, side))) {
      const kind = scenarioOf(e.slice(3))!.kind, steps = issueSteps(kind, side, e);
      if (!steps.some((x) => x.kind === 'outcome' || (x.kind === 'action' && x.resolves))) bad.push(`${e} (${side}): nothing settles it`);
      for (const x of steps) if (x.kind === 'outcome' && !ISSUE_KIND_SPEC[kind].resolutions.includes(x.resolution)) bad.push(`${e} (${side}): ${x.label}`);
    }
    for (const k of ISSUE_KINDS) for (const x of issueSteps(k, side)) if (x.kind === 'outcome' && !ISSUE_KIND_SPEC[k].resolutions.includes(x.resolution)) bad.push(`${k} (${side}): ${x.label}`);
  }
  assert.deepEqual(bad, []);
});
