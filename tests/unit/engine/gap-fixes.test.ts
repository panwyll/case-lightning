/** What the January 2027 recount found wrong: each stays fixed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TENANT, MATTER, USER } from './helpers';
import { dueSteps } from '../../../lib/server/engine/due';
import { heldOnAbandon, interestDue, refundedAlready } from '../../../lib/server/engine/money';
import { chargeableConsideration } from '../../../lib/server/engine/sdlt-facts';
import { deadlineActions } from '../../../lib/server/engine/sla';
import { applyEvent } from '../../../lib/server/engine/projection';
import { closeProblem, decide, stageBlockers, type Command } from '../../../lib/server/engine/machine';
import { computeLtt } from '../../../lib/server/engine/sdlt';
import { propertyFormsIssues } from '../../../lib/server/engine/property-forms';
import { profileFor } from '../../../lib/server/engine/transactions';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';

let seq = 0;
const at = (d: string) => new Date(`${d}T10:00:00Z`);
function step(s: MatterState, cmd: Record<string, unknown>, now = at('2026-10-01')): MatterState {
  const { events } = decide(s, { actor: USER, ...cmd } as unknown as Command, { now });
  return events.map((e) => ({ ...e, id: `e${++seq}`, seq, tenantId: TENANT, matterId: MATTER, createdAt: now.toISOString(), sourceDocumentId: e.sourceDocumentId ?? null } as unknown as EngineEvent)).reduce(applyEvent, s);
}
const exchanged = (): MatterState => { const s = initialState(TENANT, MATTER); return { ...s, enrolled: true, transactionType: 'freehold_purchase', purchasePricePennies: 30_000_000, stage: 'pre_completion', exchange: { ...s.exchange, exchangedAt: '2026-09-01T10:00:00Z', completionDate: '2026-09-15' }, noticeToComplete: { servedBy: 'buyer', servedAt: '2026-09-16T10:00:00Z', expiresAt: '2026-10-01', eventId: 'n1' } } as MatterState; };
const end = { type: 'abandon_matter', reason: 'rescinded', ground: 'notice_expired', detail: 'Not completed; deposit returned' };

test('a notice to complete runs to the end of its last day', () => {
  assert.throws(() => step(exchanged(), end, at('2026-10-01')), /expired notice/);
  assert.ok(step(exchanged(), end, at('2026-10-02')).abandoned);
});

test('an issue that ends the case on an expired notice needs one that has expired', () => {
  const s = step(exchanged(), { type: 'record_scenario', scenario: 'notice_expired', detail: 'The seller has not completed' });
  const fatal = { type: 'mark_issue_fatal', issueId: Object.values(s.issues).find((i) => i.event === 'sc:notice_expired')!.id, reason: 'Not completed', ground: 'notice_expired' };
  assert.throws(() => step(s, fatal, at('2026-10-01')), /expired notice/);
  assert.ok(step(s, fatal, at('2026-10-02')).abandoned);
});

test('a date that only falls due after completion outlives the issue it was set on; others end with it', () => {
  let s = step({ ...exchanged(), stage: 'pre_exchange', exchange: initialState(TENANT, MATTER).exchange } as MatterState, { type: 'record_scenario', scenario: 'radon_noise', detail: 'Radon area' });
  const i = Object.values(s.issues).find((x) => x.event === 'sc:radon_noise')!;
  s = step(s, { type: 'update_issue', issueId: i.id, status: 'negotiating', resolveBy: '2027-02-01', dateLabel: 'Three-Month Radon Test Result Due' });
  s = step(s, { type: 'update_issue', issueId: i.id, status: 'negotiating', resolveBy: '2026-10-20', dateLabel: 'Answer Due' });
  s = step(s, { type: 'resolve_issue', issueId: i.id, resolution: 'accepted_as_is', note: 'Retention agreed', details: { advised: true } });
  const open = Object.values(s.issues).filter((x) => x.status === 'open');
  assert.deepEqual(open.map((x) => x.resolveBy), ['2027-02-01']);
});

test('a park home is not land: no priority search, no tax, no registration, and the file closes', () => {
  const s = { ...exchanged(), shapes: ['park_home'] } as MatterState;
  assert.equal(profileFor(s).registration, 'none');
  assert.equal(chargeableConsideration(s), 0);
  assert.ok(!stageBlockers(s).some((b) => /priority search/.test(b)));
  const done = { ...s, stage: 'completed', completion: { ...s.completion, confirmedAt: '2026-09-15T12:00:00Z' } } as MatterState;
  assert.ok(!stageBlockers(done).some((b) => /SDLT|AP1/.test(b)));
  assert.ok(!dueSteps(done, at('2026-10-01')).some((d) => /^(sdlt|ap1|priority_search|register_check)/.test(d.key)));
  assert.doesNotMatch(closeProblem(done) ?? '', /[Rr]egist/);
  for (const on of ['2026-09-20', '2026-10-20']) assert.ok(!deadlineActions(done, at(on)).some((d) => /sdlt/.test(JSON.stringify(d))), 'no tax is called due or late');
});

test('Wales: the relief for two homes is worked out beside the higher rates, and planning keeps four years', () => {
  const e = computeLtt(60_000_000, { firstTimeBuyer: false, additionalProperty: true, nonUkResident: false, wales: true });
  const figure = Number(e.notes.find((n) => /multiple dwellings relief/.test(n))!.match(/£([\d,]+)\.$/)![1].replace(/,/g, ''));
  const half = computeLtt(30_000_000, { firstTimeBuyer: false, additionalProperty: true, nonUkResident: false, wales: true }, true).totalPennies / 100;
  assert.equal(figure, half * 2); assert.ok(figure < e.totalPennies / 100);
  const forms = { answers: { alterations: 'Rear extension', alterationsConsented: false, alterationsYear: String(new Date().getUTCFullYear() - 5) } } as never;
  const dated = (wales: boolean) => propertyFormsIssues(forms, 'buyer', { wales }).find((i) => i.flag.code === 'TA6_PLANNING_DATED')!.detail;
  assert.match(dated(true), /in Wales, 4 years/);
});

test('a new-build purchase asks for the certificates that go with registration once it completes', () => {
  const s = { ...exchanged(), shapes: ['new_build'] } as MatterState;
  const done = { ...s, stage: 'completed', completion: { ...s.completion, confirmedAt: '2026-09-30T12:00:00Z' } } as MatterState;
  const t = step(done, { type: 'sdlt_submitted', reference: 'SDLT-1' });
  assert.ok(Object.values(t.issues).some((i) => i.event === 'sc:new_build_registration'));
});

test('client money held too long goes back where it came from, and does not count as in hand again', () => {
  const s = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_exchange', deposit: { received: true, at: '2026-01-05T10:00:00Z', amountPennies: 3_000_000 } } as MatterState;
  const now = at('2026-10-01');
  assert.ok(dueSteps(s, now).some((d) => d.key === 'held_money'));
  const back = step(s, { type: 'return_client_money' }, now);
  const keys = dueSteps(back, now).map((d) => d.key);
  assert.ok(keys.some((k) => k.startsWith('refund:')) && !keys.includes('held_money'));
  assert.equal(back.money!.refunds[0].amountPennies, 3_000_000); assert.equal(back.deposit.received, false);
  const again = step(back, { type: 'deposit_received', amountPennies: 3_000_000 }, at('2026-10-20'));
  assert.ok(!dueSteps(again, at('2026-11-20')).some((d) => d.key === 'held_money'), 'six months runs from the new money');
});

test('held money sent back is never sent twice, wiped or left looking like funds in hand', () => {
  const now = at('2026-10-01');
  const base = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_exchange' } as MatterState;
  const receipts = [{ at: '2026-01-05T10:00:00Z', amountPennies: 1_200_000, purpose: 'completion' }] as never;
  const over = { id: 'RF-1', toRole: 'client', to: null, amountPennies: 200_000, reason: 'Overpaid', dueAt: '2026-01-06T10:00:00Z', paidAt: '2026-01-07T10:00:00Z', reference: 'x' };
  const s = { ...base, receipts, money: { requested: {}, received: { client: 1_200_000 }, uncleared: [], statementBalancePennies: null, refunds: [over] }, completion: { ...base.completion, receivedFrom: ['client'], fundsReceivedAt: '2026-01-05T10:00:00Z' } } as unknown as MatterState;
  assert.equal(heldOnAbandon(s)[0].amountPennies, 1_000_000, 'ending the case does not return the overpayment again');
  const back = step(s, { type: 'return_client_money' }, now);
  assert.deepEqual(back.money!.refunds.map((r) => r.amountPennies), [200_000, 1_000_000]);
  assert.equal(back.completion.fundsReceivedAt, null); assert.equal(heldOnAbandon(back).length, 0);
  assert.equal(interestDue(back, at('2027-10-01')), interestDue(back, now), 'interest stops when it goes back');
  assert.throws(() => step({ ...s, money: { ...s.money!, received: { client: 1_200_000, incoming_owner: 500_000 } } } as MatterState, { type: 'return_client_money' }, now), /another party/);
  assert.throws(() => step({ ...s, deposit: { received: true, at: '2026-01-05T10:00:00Z', amountPennies: null } } as unknown as MatterState, { type: 'return_client_money' }, now), /no amount/);
  assert.throws(() => step({ ...s, payments: [{ payeeKind: 'search_provider', amountPennies: 100 }] } as unknown as MatterState, { type: 'return_client_money' }, now), /already been authorised/);
});

test('after money goes back: refunds are not ours to spend, a new overpayment is caught, and the deposit can be asked for again', () => {
  const now = at('2026-10-01');
  const base = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_exchange', readiness: { contractApprovedAt: '2026-01-04T10:00:00Z', signedContractHeldAt: null }, deposit: { received: true, at: '2026-01-05T10:00:00Z', amountPennies: 3_000_000 } } as unknown as MatterState;
  const back = step(base, { type: 'return_client_money' }, now);
  const keys = (x: MatterState) => dueSteps(x, now).map((d) => d.key);
  assert.ok(keys(back).includes('deposit_again'));
  assert.ok(!keys({ ...back, clientUpdateLastSentAt: { deposit_request: '2026-10-02T10:00:00Z' } } as MatterState).includes('deposit_again'));
  assert.equal(refundedAlready(back), 0);
  const over = { id: 'RF-1', toRole: 'client', to: null, amountPennies: 200_000, reason: 'Overpaid', dueAt: '2026-01-06T10:00:00Z', paidAt: null, reference: null };
  const paid = { ...base, stage: 'pre_completion', deposit: { received: false, at: null }, money: { requested: {}, received: { client: 1_200_000 }, uncleared: [], statementBalancePennies: null, refunds: [over] }, bankDetails: { b: { id: 'b', payeeKind: 'seller_solicitor', status: 'verified', verifiedAt: '2026-01-01T00:00:00Z', verifiedBy: USER } } } as unknown as MatterState;
  const pay = (amountPennies: number) => step(paid, { type: 'payment_authorised', payeeKind: 'seller_solicitor', bankDetailsId: 'b', purpose: 'completion_monies', amountPennies }, now);
  assert.throws(() => pay(1_200_000), /more than the money held/);
  assert.equal(pay(1_000_000).payments.length, 1);
  const fresh = { ...paid, exchange: { ...base.exchange, exchangedAt: '2026-09-01T10:00:00Z', completionDate: '2026-10-09' }, moneyWentBack: { at: '2026-08-01T10:00:00Z' }, waits: [{ key: 'funds', subject: 'client', openedAt: '2026-09-02T10:00:00Z', closedAt: null }], completion: { ...base.completion, receivedFrom: [], fundsRequestedAt: '2026-09-02T10:00:00Z' }, money: { requested: { client: 1_000_000 }, received: {}, uncleared: [], statementBalancePennies: null, refunds: [{ ...over, settled: true }] } } as unknown as MatterState;
  const got = step(fresh, { type: 'funds_received', fromRole: 'client', amountPennies: 1_200_000 }, now);
  assert.equal(got.money!.refunds.filter((r) => !r.settled)[0]?.amountPennies, 200_000);
});

test("the client's extra for the lender's fee is used when the lender pays short, and completion can be paid", () => {
  const now = at('2026-10-01');
  const base = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_purchase', hasLender: true, purchasePricePennies: 30_000_000, stage: 'pre_completion' } as unknown as MatterState;
  const wait = (subject: string) => ({ key: 'funds', subject, openedAt: '2026-09-20T10:00:00Z', openedBySeq: 1, closedAt: null, chasesSentAt: [], escalations: [] });
  const s = { ...base, exchange: { ...base.exchange, exchangedAt: '2026-09-01T10:00:00Z', completionDate: '2026-10-09' }, waits: [wait('client'), wait('lender')], money: { requested: { client: 10_000_000, lender: 20_000_000 }, received: {}, uncleared: [], statementBalancePennies: null, refunds: [] }, bankDetails: { b: { id: 'b', payeeKind: 'seller_solicitor', status: 'verified', verifiedAt: '2026-01-01T00:00:00Z', verifiedBy: USER } } } as unknown as MatterState;
  const extra = step(s, { type: 'funds_received', fromRole: 'client', amountPennies: 10_004_000 }, now);
  assert.equal(extra.money!.refunds[0]?.amountPennies, 4_000);
  const short = step(extra, { type: 'funds_received', fromRole: 'lender', amountPennies: 19_996_000 }, now);
  assert.equal(short.money!.refunds[0].amountPennies, 0); assert.ok(short.money!.refunds[0].paidAt);
  assert.equal(step(short, { type: 'payment_authorised', payeeKind: 'seller_solicitor', bankDetailsId: 'b', purpose: 'completion_monies', amountPennies: 30_000_000 }, now).payments.length, 1);
});
