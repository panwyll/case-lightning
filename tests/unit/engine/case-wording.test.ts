/** What the walk found by reading, kept found: each form fits its kind of case, no sentence has a hole in it, no update contradicts itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPLETION_CONTRACTS, assertCompletion, contractFor, contractsFor } from '../../../lib/server/engine/completion';
import { DEED_JOBS } from '../../../lib/server/engine/deed-jobs';
import { EVENTS_WITH_STEPS, ISSUE_KINDS, issueSteps } from '../../../lib/server/engine/issues';
import { initialState, type MatterState } from '../../../lib/server/engine/types';
import { composeNews, nextStepFor } from '../../../lib/server/engine/waiting-message';
import { ruleForWait, DEFAULT_SLA } from '../../../lib/server/engine/sla';
import { messageProblem } from '../../../lib/server/comms/templates';
import { caseBrief } from '../../../lib/server/engine/brief';

const NOW = new Date('2027-01-04T10:00:00Z');
const on = (more: Record<string, unknown>): MatterState => ({ ...initialState('t', 'm'), enrolled: true, transactionType: 'freehold_purchase', partyNames: ['Olivia Bennett'], ...more }) as MatterState;
const ticks = (s: MatterState) => (contractFor('completion_confirmed', s)!.checklist ?? []).map((c) => c.label).join(', ');

test('completion asks only for what happens on that kind of case', () => {
  assert.match(ticks(on({})), /Seller's Solicitor.*Keys|Keys.*Seller's Solicitor/);
  assert.equal(ticks(on({ transactionType: 'freehold_sale' })), "Completion Money Received From Buyer's Solicitor, Keys Released");
  assert.equal(ticks(on({ transactionType: 'remortgage' })), 'Mortgage Advance Received');
  for (const id of Object.keys(DEED_JOBS)) assert.doesNotMatch(ticks(on({ transactionType: 'transfer_of_equity', deedJob: id })), /Keys|Seller's Solicitor/, id);
});

test('the lodging form names the form being lodged, and the check asks for what the screen asked for', () => {
  for (const [id, job] of Object.entries(DEED_JOBS)) {
    const label = contractFor('ap1_submitted', on({ transactionType: 'transfer_of_equity', deedJob: id }))!.label;
    if ((job as { form: string | null }).form && (job as { form: string | null }).form !== 'AP1') assert.match(label, new RegExp((job as { form: string }).form.split(' ')[0]), id);
  }
  const sale = on({ transactionType: 'freehold_sale' });
  assert.ok(!contractsFor(sale).contracts_exchanged!.fields!.some((f) => f.key === 'depositRoute'));
  assert.doesNotThrow(() => assertCompletion('completion_confirmed', { completion: { checklist: { monies_in: true, keys: true } } }, [], false, sale));
  assert.throws(() => assertCompletion('completion_confirmed', { completion: { checklist: { monies_sent: true, keys: true } } }, [], false, sale));
  assert.ok(COMPLETION_CONTRACTS.completion_confirmed);
});

test('every step says what is to be recorded, never that it was done', () => {
  const past = /^(Agreed|Answered|Applied|Apportioned|Asked|Assigned|Calculated|Chased|Checked|Compared|Confirmed|Contacted|Found|Froze|Gave|Held|Identified|Included|Lodged|Made|Notified|Obtained|Ordered|Paid|Phoned|Planned|Prepared|Received|Refused|Registered|Released|Reported|Requested|Resent|Saw|Sent|Served|Signed|Submitted|Told|Tried|Verified) /;
  const bad = new Set<string>();
  for (const side of ['buyer', 'seller', 'owner'] as const) {
    for (const k of ISSUE_KINDS) for (const x of issueSteps(k, side)) if (past.test(x.label)) bad.add(x.label);
    for (const e of EVENTS_WITH_STEPS) for (const x of issueSteps('other', side, e)) if (past.test(x.label)) bad.add(`${e}: ${x.label}`);
  }
  assert.deepEqual([...bad], []);
});

test('a sentence with a date or a name missing is never sent', () => {
  const body = (x: string) => ({ subject: 'Your purchase', body: `Hello Olivia,\n\n${x}\n\nPlease contact us with any questions about this.` });
  for (const x of ['Completion is set for  and we have not received the balance.', 'Completion is scheduled for .', 'The keys can be collected from .']) assert.ok(messageProblem(body(x)), x);
  for (const x of ['Completion is set for 15 January 2027 and we have not received the balance.', 'The report you asked for, and the plan, are attached.']) assert.equal(messageProblem(body(x)), null, x);
});

test('an ISA bonus is chased as an ISA bonus, the balance as the balance', () => {
  const t = (subject: string) => ruleForWait(on({}), { key: 'funds', subject } as never, DEFAULT_SLA.funds).template;
  assert.equal(t('isa_provider'), 'chase_isa_funds');
  assert.equal(t('client'), 'chase_client_funds');
});

test('what comes next never waits for what is done, and gives no date gone by', () => {
  const s = on({ stage: 'instruction', idCheck: { ...initialState('t', 'm').idCheck, status: 'cleared' }, proofOfFunds: { ...initialState('t', 'm').proofOfFunds, status: 'reviewed', resolution: 'approve' }, targetExchangeDate: '2026-12-01' });
  assert.doesNotMatch(nextStepFor(s, NOW), /check|December/);
  assert.match(nextStepFor({ ...s, targetExchangeDate: '2027-02-01' }, NOW), /1 February/);
  assert.match(nextStepFor(on({ stage: 'instruction' }), NOW), /identity and source-of-funds checks are/);
  const held = on({ stage: 'pre_contract', requiredSearches: ['CON29M'], searches: { CON29M: { status: 'cleared' } }, title: { ...initialState('t', 'm').title, documentId: 'd' } });
  assert.doesNotMatch(nextStepFor(held, NOW), /search results|contract papers/);
  const item = (template: string, context: Record<string, unknown>) => ({ template, context, key: template, at: '2027-01-03T10:00:00Z' });
  const news = composeNews({ ...held, stage: 'contract_review' } as MatterState, [item('searches_ordered', { searches: ['CON29M'] }), item('progress_update', { eventType: 'stage_advanced', done: 'investigations complete', doneLine: 'Our investigation is complete.' })], NOW);
  assert.doesNotMatch(JSON.stringify(news.context), /ordered/);
});

test('a sale is waiting for the buyer\'s solicitor, a deed for the solicitor it is made with', () => {
  const wait = [{ key: 'enquiry', subject: 'E1', openedAt: '2026-12-10T10:00:00Z', closedAt: null, chasesSentAt: [], openedBySeq: 1, escalations: [] }];
  const who = (more: Record<string, unknown>) => JSON.stringify(caseBrief(on({ stage: 'pre_contract', waits: wait, ...more }), NOW).waiting);
  assert.doesNotMatch(who({ transactionType: 'freehold_sale' }), /seller's solicitor/);
  assert.doesNotMatch(who({ transactionType: 'transfer_of_equity', deedJob: 'lease_extension' }), /seller's solicitor/);
});
