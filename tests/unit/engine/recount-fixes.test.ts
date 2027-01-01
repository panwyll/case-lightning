/** What the recount against outside sources found wrong (docs/eventualities/README.md). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientSdltFacts, chargeableConsideration, deriveSdltBasis, noReturnReason } from '../../../lib/server/engine/sdlt-facts';
import { auctionCompletionDue } from '../../../lib/server/engine/dates';
import { profileFor } from '../../../lib/server/engine/transactions';
import { clientPortalView } from '../../../lib/server/engine/client-portal';
import { decide, scenarioCase, type Command } from '../../../lib/server/engine/machine';
import { applyEvent } from '../../../lib/server/engine/projection';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';

const USER = 'user:11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-10-03T10:00:00Z');
const buy = { ...initialState('t', 'm'), transactionType: 'freehold_purchase', purchasePricePennies: 30_000_000 } as MatterState;
const fold = (s: MatterState, c: Record<string, unknown>) => { let n = 0; return decide(s, { actor: USER, ...c } as unknown as Command, { now: NOW }).events.map((e) => ({ ...e, id: `e${++n}`, seq: n, tenantId: 't', matterId: 'm', createdAt: NOW.toISOString() }) as unknown as EngineEvent).reduce(applyEvent, s); };

test('a small share inherited in the last three years is ignored, when the client says so', () => {
  const a = { mainResidence: true, anyEverOwned: true, anyOwnsOther: true };
  assert.equal(deriveSdltBasis(clientSdltFacts(buy, { ...a, inheritedShare: true }, null), buy).basis.additionalProperty, false);
  assert.equal(deriveSdltBasis(clientSdltFacts(buy, { ...a, inheritedShare: false }, null), buy).basis.additionalProperty, true);
});

test('into the client\'s own company: taxed on the market value, and a return is due', () => {
  const toe = { ...buy, transactionType: 'transfer_of_equity', purchasePricePennies: null, sdltFacts: { connectedMarketValuePennies: 40_000_000 } } as unknown as MatterState;
  assert.equal(chargeableConsideration(toe), 40_000_000);
  assert.equal(noReturnReason(toe), null);
  const unsaid = { ...toe, sdltFacts: null, issues: { a: { event: 'sc:transfer_to_company' } } } as unknown as MatterState;
  assert.equal(noReturnReason(unsaid), null, 'not offered as a gift before the value is in');
  assert.match(noReturnReason({ ...unsaid, issues: {} } as MatterState)!, /gift/);
});

test('adding to a share of the home they live in is not a higher-rates purchase; for a company it is', () => {
  const f = { anyOwnsOther: true, anyEverOwned: true, mainResidence: true, addingToOwnHome: true };
  assert.equal(deriveSdltBasis(f, buy).basis.additionalProperty, false);
  assert.equal(deriveSdltBasis(f, { ...buy, shapes: ['company_buyer'] } as MatterState).basis.additionalProperty, true);
});

test('an auction completes on the date its conditions gave', () => {
  const s = { ...buy, shapes: ['auction'], exchange: { ...buy.exchange, exchangedAt: '2026-10-01T12:00:00Z', completionDate: '2026-12-01' } } as MatterState;
  assert.equal(auctionCompletionDue(s), '2026-12-01');
});

test('advice on its own has no title and no registration, for us or for the client', () => {
  const s = fold(initialState('t', 'm') as MatterState, { type: 'enrol', transactionType: 'deed_registration', deedJob: 'independent_advice', hasLender: false });
  assert.equal(profileFor(s).registration, 'none');
  assert.notEqual(s.title.status, 'awaiting');
  assert.ok(!clientPortalView(s, NOW).journey.some((j) => j.key === 'registration'));
});

const open = (s: MatterState) => Object.values(s.issues).find((i) => i.status === 'open')!;
test('an issue keeps every date by name, shows the earliest, and moves on when one is dealt with', () => {
  let s = fold(initialState('t', 'm') as MatterState, { type: 'enrol', transactionType: 'deed_registration', deedJob: 'lease_extension', hasLender: false });
  const id = open(s).id;
  const set = (x: Record<string, unknown>) => { s = fold(s, { type: 'update_issue', issueId: id, status: 'open', ...x }); };
  set({ resolveBy: '2027-06-01', dateLabel: 'Last Day To Apply To The Tribunal' });
  set({ resolveBy: '2026-12-10', dateLabel: 'Counter-Notice Due' });
  assert.equal(s.issues[id].resolveBy, '2026-12-10');
  set({ dateMet: 'Counter-Notice Due' });
  assert.equal(s.issues[id].resolveBy, '2027-06-01');
  set({ resolveBy: '2027-05-20' });
  assert.deepEqual(s.issues[id].dates!.filter((d) => !d.met), [{ label: 'Last Day To Apply To The Tribunal', on: '2027-05-20', met: false }]);
  assert.throws(() => set({ dateMet: 'Something Else' }), /not on this issue/);
});

test('a scheme\'s own time runs from the day given, not the day it was recorded', () => {
  const s = fold({ ...buy, enrolled: true, stage: 'pre_contract' } as MatterState, { type: 'record_scenario', scenario: 'valuation_challenge', detail: 'Too high', from: '2026-09-01' });
  assert.equal(open(s).resolveBy, '2026-11-30');
});

test('a transfer to the client\'s own company is charged at the higher rates on the market value', () => {
  const toe = { ...buy, transactionType: 'transfer_of_equity', purchasePricePennies: null } as unknown as MatterState;
  assert.equal(deriveSdltBasis({ connectedMarketValuePennies: 30_000_000 }, toe).basis.additionalProperty, true);
});

test('our own notice to complete is offered only after exchange', () => {
  assert.throws(() => fold({ ...buy, enrolled: true } as MatterState, { type: 'record_scenario', scenario: 'late_completion_notice', detail: 'Late' }), /not exchanged/);
});

test('a lease extension, or a remortgage whose title is not read yet, can meet a lease\'s problems; a freehold cannot', () => {
  const own = { ...buy, transactionType: 'remortgage' } as MatterState;
  assert.equal(scenarioCase(own).leasehold, true);
  assert.equal(scenarioCase({ ...own, title: { ...own.title, facts: { tenure: 'freehold' } } } as unknown as MatterState).leasehold, false);
  assert.equal(scenarioCase(buy).leasehold, false);
});
