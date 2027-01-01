/** What the process research (1 January 2027) proved wrong, kept right: certificate timing, same-day completion, stale K16s, the hammer, completion on notice, unregistered land, ending a contract. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, stageBlockers, certificateOfTitleUnmet, lenderChecksUnmet, type Command } from '../../../lib/server/engine/machine';
import { dueSteps } from '../../../lib/server/engine/due';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';
import { applyEvent } from '../../../lib/server/engine/projection';
import { USER } from './helpers';

const NOW = new Date('2026-10-05T10:00:00Z');
let n = 0;
const go = (s: MatterState, c: Record<string, unknown>, now = NOW): MatterState => decide(s, { actor: USER, ...c } as unknown as Command, { now }).events.map((e) => ({ ...e, id: `e${++n}`, seq: n, tenantId: 't', matterId: 'm', createdAt: now.toISOString() }) as unknown as EngineEvent).reduce(applyEvent, s);
const start = (tt: string, x: Record<string, unknown> = {}) => go(initialState('t', 'm'), { type: 'enrol', transactionType: tt, partyNames: ['Asha Patel'], requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: [], ...x });
const keys = (s: MatterState, now = NOW) => dueSteps(s, now).map((d) => d.key);
const lent = (x: Partial<MatterState>): MatterState => ({ ...start('freehold_purchase', { hasLender: true }), ...x });
const ready = { deeds: { mortgageDeedAt: NOW.toISOString(), transferDeedAt: null, deedOfTrustAt: null, certificateOfTitleAt: null } as never, mortgage: { ...initialState('t', 'm').mortgage, status: 'cleared' } as never };
const pre = (k16: string) => ({ bankruptcySearchAt: k16, bankruptcySubjects: ['Asha Patel'], prioritySearchAt: NOW.toISOString(), prioritySearchExpiresAt: '2026-12-20', insuranceConfirmedAt: NOW.toISOString() }) as never;

test('the certificate of title does not wait for the client\'s balance', () => {
  assert.deepEqual(certificateOfTitleUnmet(lent({ ...ready, preCompletion: pre(NOW.toISOString()) }), NOW), []);
});

test('a bankruptcy search is checked again at completion, and asked for again when the date moves past it', () => {
  const s = lent({ ...ready, stage: 'pre_completion', preCompletion: pre('2026-09-01T10:00:00Z'), exchange: { conditionsMet: true, exchangedAt: '2026-08-20T10:00:00Z', completionDate: '2026-10-09' } });
  assert.match(lenderChecksUnmet(s, NOW).join(' '), /over 15 working days old/);
  assert.ok(keys({ ...s, deeds: { ...s.deeds, certificateOfTitleAt: '2026-09-02T10:00:00Z' } }).includes('bankruptcy_search'));
  // One that will run out before completion is not asked for until a fresh one would last.
  const far = { ...s, preCompletion: pre('2026-10-01T10:00:00Z'), exchange: { ...s.exchange, completionDate: '2026-12-04' } };
  assert.ok(!keys(far).includes('bankruptcy_search'));
});

test('exchanging and completing the same day: the money and the certificate come first', () => {
  const s = lent({ ...ready, stage: 'pre_exchange', targetExchangeDate: '2026-10-09', targetCompletionDate: '2026-10-09', preCompletion: pre(NOW.toISOString()) });
  assert.ok(keys(s).includes('completion_statement') && keys(s).includes('certificate_of_title'));
  const st = go(s, { type: 'completion_statement_generated', balancePennies: 1000000 });
  assert.ok(keys(st).includes('funds_request'));
  assert.ok(!keys({ ...s, targetCompletionDate: '2026-10-23' }).includes('completion_statement'), 'not on an ordinary case');
});

test('sold at the hammer before the usual steps: exchanged that day, 20 working days, and the case moves', () => {
  const s = { ...start('freehold_purchase', { hasLender: false, shapes: ['auction'] }), stage: 'pre_contract' } as MatterState;
  assert.ok(keys(s).includes('auction_result'));
  const won = go(s, { type: 'auction_result', result: 'hammer', on: '2026-10-02', depositPennies: 3000000 });
  assert.equal(won.exchange.completionDate, '2026-10-30');
  assert.equal(won.deposit.amountPennies, 3000000);
  // Past the steps that come before exchange; what completion needs (the title read) is what it waits for now.
  assert.equal(won.stage, 'contract_review');
  assert.deepEqual(stageBlockers(won), ['title awaiting']);
  assert.ok(Object.values(won.issues).some((i) => i.event === 'auction_won'));
  const lost = go(s, { type: 'auction_result', result: 'not_sold', on: '2026-10-02' });
  assert.equal(lost.exchange.exchangedAt, null);
  assert.ok(Object.values(lost.issues).some((i) => i.event === 'auction_not_sold'));
  assert.throws(() => go(s, { type: 'auction_result', result: 'hammer', on: '2026-11-02' }), /not happened yet/);
});

test('a new build exchanges on notice, with no invented date', () => {
  const s = { ...start('freehold_purchase', { hasLender: false, shapes: ['new_build'] }), stage: 'exchanged', exchange: { conditionsMet: true, exchangedAt: '2026-10-01T10:00:00Z', completionDate: null, onNotice: true } } as MatterState;
  assert.ok(keys(s).includes('completion_notice'));
  assert.ok(!keys(s).includes('completion_statement') && !keys(s).includes('priority_search'));
  const dated = go(s, { type: 'change_completion_date', completionDate: '2026-10-20', reason: "The developer's notice" });
  assert.ok(!keys(dated).includes('completion_notice') && keys(dated).includes('completion_statement'));
});

test('unregistered land: a K15 and first registration, not an OS1 and an AP1', () => {
  const s = lent({ stage: 'pre_completion', title: { ...initialState('t', 'm').title, status: 'cleared', facts: { unregistered: true } } as never, exchange: { conditionsMet: true, exchangedAt: '2026-10-01T10:00:00Z', completionDate: '2026-10-20' } });
  assert.match(dueSteps(s, NOW).find((d) => d.key === 'priority_search')!.title, /K15/);
  assert.match(lenderChecksUnmet(s, NOW).join(' '), /K15/);
});

test('a binding contract ends only on a ground, and walking away is not one', () => {
  const s = lent({ stage: 'pre_completion', exchange: { conditionsMet: true, exchangedAt: '2026-10-01T10:00:00Z', completionDate: '2026-10-20' } });
  assert.throws(() => go(s, { type: 'abandon_matter', reason: 'client_withdrew', detail: 'Changed their mind' }), /binding contract/);
  assert.throws(() => go(s, { type: 'abandon_matter', reason: 'rescinded', ground: 'notice_expired', detail: 'x' }), /expired notice/);
  assert.ok(go(s, { type: 'abandon_matter', reason: 'rescinded', ground: 'deposit_unpaid', detail: 'The deposit cheque bounced; the seller ended the contract.' }).abandoned);
  assert.ok(go(s, { type: 'abandon_matter', reason: 'conflict', detail: 'We stop acting' }).abandoned);
});

test('a transfer of equity with a new mortgage runs the lender\'s steps and redeems the old one', () => {
  const s = { ...start('transfer_of_equity', { hasLender: true, hasExistingMortgage: true, considerationPennies: 5_000_000 }), stage: 'pre_completion' } as MatterState;
  assert.equal(s.redemption.status, 'not_started');
  const b = stageBlockers(s).join(' | ');
  for (const want of [/mortgage deed/, /certificate of title/, /K16/, /advance not received/, /transfer deed/]) assert.match(b, want);
  assert.doesNotMatch(stageBlockers({ ...start('transfer_of_equity', { hasLender: false, hasExistingMortgage: true }), stage: 'pre_completion' } as MatterState).join(' '), /mortgage deed/);
});
