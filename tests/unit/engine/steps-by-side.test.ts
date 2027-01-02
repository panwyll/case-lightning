/**
 * Whoever we act for, an issue's steps are theirs (docs/spec/issues.md "Next steps"): a seller is never sent the
 * buyer's letter, a remortgage never asks a seller anything, and our own client is never asked what only the other
 * side can answer. Every kind and every recorded event, on every side.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS_WITH_STEPS, ISSUE_KINDS, ISSUE_KIND_SPEC, issueSteps, type IssueStep, type StepSide } from '../../../lib/server/engine/issues';
import { scenarioOf } from '../../../lib/server/engine/case-scenarios';
import { deedJob } from '../../../lib/server/engine/deed-jobs';
import { SHAPE_SPEC } from '../../../lib/server/engine/shapes';
import { templateIssueMessage } from '../../../lib/server/engine/reply';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';
import { decide, type Command } from '../../../lib/server/engine/machine';
import { applyEvent } from '../../../lib/server/engine/projection';
import { USER } from './helpers';

/** A scenario or a deed job is only ever raised on the sides it names (case-scenarios.ts, deed-jobs.ts). */
const offered = (e: string, side: StepSide) => (e.startsWith('sc:') ? scenarioOf(e.slice(3))!.sides.includes(side) : e.startsWith('job:') ? side === 'owner' : true);
const SIDES: StepSide[] = ['buyer', 'seller', 'owner'];
/** Events and kinds that only ever come up for a buyer: never offered on another side (CaseQuickActions, the readers). */
const BUYER_EVENTS = new Set(['charges_uncovered', 'separate_lender_solicitor', 'searches_declined', 'seller_unconfirmed', 'keys_not_released', 'funding_to_mortgage', 'funding_to_cash', 'forms_points', 'contract_race', 'gift_lost', 'planning_designation', 'coastal_erosion', 'compulsory_purchase', 'mining', 'contaminated_land', 'flood_risk', 'cross_border', 'occupier_ours', 'restriction_consent', 'shape:holiday_let']);
const BUYER_KINDS = new Set(Object.values(SHAPE_SPEC).filter((s) => s.sides.every((x) => x === 'buyer')).map((s) => s.issue.kind));
const PURCHASE_KINDS = new Set([...BUYER_KINDS, 'sdlt_basis', 'isa_bonus', 'search_delayed', 'search_out_of_date', 'survey_further_investigation', 'survey_report_outstanding', 'seller_identity_risk', 'mortgagee_sale', 'source_of_funds', 'mortgage_offer_outstanding', 'mortgage_offer_expired', 'mortgage_offer_expiring', 'mortgage_at_risk']);
const text = (x: IssueStep) => (x.kind === 'message' ? `${x.label} ${x.purpose} ${x.sentence}` : x.label);

test('a seller is never sent the buyer\'s letters', () => {
  const bad: string[] = [];
  const look = (name: string, steps: IssueStep[]) => {
    for (const x of steps) {
      if (x.kind === 'action' && /raise_enquiry|request_proof_of_funds/.test(x.command)) bad.push(`${name}: ${x.label}`);
      if (x.kind !== 'message') continue;
      if (x.to === 'seller_solicitor' && /\b(ask|please) the seller'?s? solicitor|the seller's|whether your client will (remove|replace)|your client owns/i.test(text(x))) bad.push(`${name}: asks the buyer's solicitor the seller's question: ${x.label}`);
      if (x.to === 'client' && /\byour (purchase|surveyor)\b|you are bound when the hammer falls|ask the seller'?s?\b|the seller'?s? solicitor/i.test(text(x))) bad.push(`${name}: the buyer's words to our seller: ${x.label}`);
    }
  };
  for (const k of ISSUE_KINDS) if (!PURCHASE_KINDS.has(k)) look(k, issueSteps(k, 'seller'));
  for (const e of EVENTS_WITH_STEPS) if (!BUYER_EVENTS.has(e) && offered(e, 'seller')) look(e, issueSteps('other', 'seller', e));
  assert.deepEqual(bad, []);
});

test('a remortgage or transfer has no seller: nothing is asked of one, no enquiry, no price', () => {
  const bad: string[] = [];
  const look = (name: string, steps: IssueStep[]) => { for (const x of steps) if ((x.kind === 'message' && (x.to === 'seller_solicitor' || x.to === 'estate_agent')) || (x.kind === 'action' && x.command === 'raise_enquiry') || (x.kind === 'outcome' && x.resolution === 'price_reduced')) bad.push(`${name}: ${x.label}`); };
  for (const k of ISSUE_KINDS) look(k, issueSteps(k, 'owner'));
  // A deed with a landlord, a neighbour or a tenant on the other end is written to their solicitor.
  for (const e of EVENTS_WITH_STEPS) if (offered(e, 'owner') && !(e.startsWith('job:') && deedJob(e.slice(4))!.other)) look(e, issueSteps('other', 'owner', e));
  assert.deepEqual(bad, []);
});

test('no side is left without a way to settle it', () => {
  const bad: string[] = [];
  for (const side of SIDES) {
    for (const k of ISSUE_KINDS) { if (['file_locked', 'send_failed'].includes(k) || (side === 'owner' && /^enquiry_/.test(k)) || ISSUE_KIND_SPEC[k].context) continue; const st = issueSteps(k, side); if (!st.some((x) => x.kind === 'outcome' || x.kind === 'action')) bad.push(`${k} (${side})`); }
    for (const e of EVENTS_WITH_STEPS) { if (!offered(e, side)) continue; const st = issueSteps('other', side, e); if (!st.some((x) => x.kind === 'outcome' || x.kind === 'action')) bad.push(`${e} (${side})`); const ids = st.map((x) => x.id); if (new Set(ids).size !== ids.length) bad.push(`${e} (${side}): two steps share an id`); }
  }
  assert.deepEqual(bad, []);
});

test('the other side\'s death, incapacity or insolvency is asked of their solicitor, not our client', () => {
  for (const e of ['died_other', 'capacity_other', 'insolvent_other']) {
    const asks = issueSteps('probate_issue', 'buyer', e).filter((x) => x.kind === 'message' && /^(Ask|Request|Query|Confirm)/.test(x.label));
    assert.ok(asks.length && asks.every((x) => x.kind === 'message' && x.to === 'seller_solicitor'), e);
  }
});

test('the letter about the property forms lists every point', () => {
  const step = issueSteps('disclosure_concern', 'buyer', 'forms_points')[0];
  assert.ok(step.kind === 'message');
  const body = templateIssueMessage({ ...initialState('t', 'm'), transactionType: 'freehold_purchase' }, 'seller_solicitor', { sentence: step.sentence, issueTitle: 'Forms', detail: '1. TA6: an extension without consent (p.4)\n   Ask for the paperwork.\n2. TA6: the property has flooded\n   Ask when.', firstName: null, property: '1 High Street' });
  assert.match(body, /1\. TA6: an extension without consent\n2\. TA6: the property has flooded/);
  assert.doesNotMatch(body, /Ask for the paperwork|\{points\}/);
});

/** Every event a person can record, through the machine, on a purchase, a sale and a remortgage, about our client and about the other side. */
test('every recorded event raises an issue whose outcomes it can be closed with, on every side', () => {
  const PARTY = ['died', 'capacity_lost', 'bankrupt', 'instructing_for_client', 'confidence', 'refuses_to_sign', 'capacity_doubt', 'cdd_refused', 'complaint', 'withhold_from_lender', 'gift_withdrawn', 'uncontactable', 'moving_firm', 'ceasing_to_act', 'donor_died', 'gift_donor_died', 'company_insolvent', 'sanctions_designated', 'fee_dispute', 'third_party_payment', 'cash_paid_in', 'contributions_changed'];
  const PROPERTY = EVENTS_WITH_STEPS.filter((e) => !/_sale$|^shape:|^sc:|^job:/.test(e));
  const base = { ...initialState('t', 'm'), enrolled: true, partyNames: ['Asha Patel', 'Ben Carter'], parties: 2, purchasePricePennies: 30_000_000, stage: 'pre_exchange' } as MatterState;
  const cases: Array<[StepSide, MatterState]> = [['buyer', { ...base, transactionType: 'leasehold_purchase', hasLender: true }], ['seller', { ...base, transactionType: 'leasehold_sale', hasLender: false, hasExistingMortgage: true }], ['owner', { ...base, transactionType: 'remortgage', hasLender: true, hasExistingMortgage: true }]];
  const bad: string[] = []; let raised = 0;
  for (const [side, s] of cases) {
    const cmds = [...PARTY.flatMap((event) => ['Asha Patel', 'Someone Else'].map((party) => ({ type: 'record_party_event', event, party }))), ...PROPERTY.map((event) => ({ type: 'record_property_event', event, detail: 'Recorded in a test' })), ...['contract_race', 'sitting_tenant', 'separate_lender_solicitor', 'incentive', 'deposit_direct', 'nominee', 'buy_out', 'renegotiated', 'lockout', 'reservation'].map((event) => ({ type: 'record_deal_event', event, detail: 'Recorded in a test' })), ...Object.keys(SHAPE_SPEC).filter((x) => SHAPE_SPEC[x as never as keyof typeof SHAPE_SPEC].sides.includes(side)).map((shape) => ({ type: 'add_shape', shape }))];
    for (const c of cmds) {
      let after: MatterState;
      try { let n = 0; after = decide(s, { actor: USER, ...c } as unknown as Command, { now: new Date('2026-10-03T10:00:00Z') }).events.map((e) => ({ ...e, id: `e${++n}`, seq: n, tenantId: 't', matterId: 'm', createdAt: '2026-10-03T10:00:00Z' }) as unknown as EngineEvent).reduce(applyEvent, s); } catch { continue; }
      for (const i of Object.values(after.issues)) {
        raised++;
        const name = `${side} ${JSON.stringify(c)} → ${i.kind}`;
        const steps = issueSteps(i.kind, side, i.event);
        if (!ISSUE_KIND_SPEC[i.kind].context && !steps.some((x) => x.kind === 'outcome' || x.kind === 'action')) bad.push(`${name}: nothing to do`);
        for (const x of steps) if (x.kind === 'outcome' && !ISSUE_KIND_SPEC[i.kind].resolutions.includes(x.resolution)) bad.push(`${name}: ${x.label} (${x.resolution}) is not one of its outcomes`);
      }
    }
  }
  assert.ok(raised > 150, `${raised} issues raised`);
  assert.deepEqual(bad, []);
});
