/** What a case still owes once it has ended: it stays on the Tasks list until the money, the bill and the register are done. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER } from './helpers';
import { dueSteps } from '../../../lib/server/engine/due';
import { finishedAt, heldTooLong, recordsKept } from '../../../lib/server/engine/ending';
import { moneyOf } from '../../../lib/server/engine/money';
import { applyEvent } from '../../../lib/server/engine/projection';
import { decide, type Command } from '../../../lib/server/engine/machine';
import { EXTERNAL, initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';

const enrol = async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_purchase', hasLender: false, requiredSearches: [] } as never);
  const run = (c: unknown) => h.svc.run(TENANT, MATTER, { actor: USER, ...(c as object) } as never);
  const state = () => h.svc.getState(TENANT, MATTER);
  return { h, run, state };
};
/** A case with the client's deposit in, decided and folded as the service does. */
let seq = 0;
const NOW = new Date('2026-10-01T10:00:00Z');
function step(s: MatterState, cmd: Record<string, unknown>): MatterState {
  const { events } = decide(s, { actor: USER, ...cmd } as unknown as Command, { now: NOW });
  return events.map((e) => ({ ...e, id: `e${++seq}`, seq, tenantId: TENANT, matterId: MATTER, createdAt: NOW.toISOString(), sourceDocumentId: e.sourceDocumentId ?? null } as unknown as EngineEvent)).reduce(applyEvent, s);
}
const withDeposit = (pennies: number): MatterState => { const s = initialState(TENANT, MATTER); return { ...s, enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_exchange', deposit: { ...s.deposit, received: true, at: NOW.toISOString(), amountPennies: pennies, contractPennies: pennies } }; };
const keys = (s: Parameters<typeof dueSteps>[0], now?: Date) => dueSteps(s, now).map((d) => d.key);

test("an abandoned case: the bill comes out of the client's money, then the rest goes back, then it leaves the list", () => {
  let s = step(withDeposit(1_000_000), { type: 'abandon_matter', reason: 'client_withdrew', detail: null });
  assert.equal(finishedAt(s), null, 'still on the list');
  assert.ok(keys(s, NOW).includes('abortive_bill') && keys(s, NOW).some((k) => k.startsWith('refund:')));
  s = step(s, { type: 'final_bill_delivered', amountPennies: 40_000 });
  assert.equal(moneyOf(s).refunds[0].amountPennies, 960_000);
  s = step(s, { type: 'refund_paid', refundId: moneyOf(s).refunds[0].id, reference: 'FPS-1' });
  assert.deepEqual(keys(s, NOW), []);
  assert.ok(finishedAt(s), 'nothing owed: finished');
});

test("a bill for more than is held settles the client's refund and leaves the ISA manager's whole", () => {
  const start = withDeposit(30_000);
  let s = step({ ...start, money: { ...start.money, received: { isa_provider: 100_000 } } }, { type: 'abandon_matter', reason: 'client_withdrew', detail: null });
  s = step(s, { type: 'final_bill_delivered', amountPennies: 40_000 });
  const open = moneyOf(s).refunds.filter((r) => !r.paidAt);
  assert.deepEqual(open.map((r) => [r.toRole, r.amountPennies]), [['isa_provider', 100_000]]);
  assert.equal(finishedAt(s), null);
});

test('records come back when their date passes, can be kept longer with a reason, and go once destroyed', async () => {
  const { run, state } = await enrol();
  await run({ type: 'abandon_matter', reason: 'client_withdrew', detail: null });
  await run({ type: 'final_bill_delivered', amountPennies: 0 });
  const s = await state();
  const [cdd, file] = recordsKept(s);
  assert.equal(cdd.what, 'cdd'); assert.equal(file.what, 'file');
  assert.deepEqual(keys(s), [], 'nothing until then');
  assert.deepEqual(keys(s, new Date(`${cdd.on}T12:00:00Z`)), ['destroy_records:cdd']);
  assert.deepEqual(keys(s, new Date(`${file.on}T12:00:00Z`)), ['destroy_records:cdd', 'destroy_records:file']);
  await assert.rejects(run({ type: 'records_destroyed', what: 'cdd' }), /kept until/);
  await run({ type: 'records_kept_longer', what: 'cdd', until: '2099-01-01', reason: 'A claim' });
  assert.equal((await state()).retention?.cddUntil, '2099-01-01');
});

test('client money that sits for six months is asked about, and again on the date given', () => {
  const s = withDeposit(1_000_000);
  const later = new Date(Date.parse(s.deposit.at!) + 200 * 86_400_000);
  assert.equal(heldTooLong(s, new Date(Date.parse(s.deposit.at!) + 100 * 86_400_000)), null);
  assert.equal(heldTooLong(s, later)?.pennies, 1_000_000);
  assert.ok(keys(s, later).includes('held_money'));
  assert.ok(!keys({ ...s, moneyReview: { reason: 'x', reviewOn: '2099-01-01', at: '' } }, later).includes('held_money'));
});

test('terms: sent, waited for, agreed by the client; the case is never held up by them', async () => {
  const { h, run, state } = await enrol();
  assert.ok(keys(await state()).includes('client_terms'));
  await h.svc.requestTerms(TENANT, MATTER, USER);
  let s = await state();
  assert.ok(!keys(s).includes('client_terms'));
  assert.ok(s.waits.some((w) => w.key === 'terms' && !w.closedAt));
  await h.svc.run(TENANT, MATTER, { type: 'terms_agreed', actor: EXTERNAL, how: 'portal', startNow: true } as never);
  s = await state();
  assert.equal(s.terms?.how, 'portal');
  assert.ok(s.waits.every((w) => w.key !== 'terms' || w.closedAt));
  await assert.rejects(run({ type: 'terms_agreed', how: 'signed' }), /already agreed/);
});
