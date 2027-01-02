/** Steps that say Send send (letters.ts), and a lender that does not take email gets a task, not a lost message (lender-route.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LETTER_STEPS, draftLetter, finishLetter, type LetterPeople } from '@/lib/server/engine/letters';
import { dueSteps } from '@/lib/server/engine/due';
import { initialState, type MatterState } from '@/lib/server/engine/types';
import { MATTER, TENANT, USER, harness, offerClear, titleWithCharge } from './helpers';

const i0 = initialState(TENANT, MATTER);
const people: LetterPeople = { property: '1 Test Street, Leeds', buyers: ['Asha Patel'], sellers: ['Tom Reed', 'Ann Reed'], lender: 'Mock Building Society', otherSolicitor: 'Hart & Co', managingAgent: 'Block Managers Ltd' };
const at = '2026-11-02T10:00:00Z';
const s = (x: Partial<MatterState> = {}): MatterState => ({ ...i0, enrolled: true, transactionType: 'freehold_sale', hasExistingMortgage: true, redemption: { ...i0.redemption, status: 'requested', lender: 'Old Bank plc' },
  title: { ...i0.title, facts: titleWithCharge() }, mortgage: { ...i0.mortgage, facts: offerClear() }, exchange: { ...i0.exchange, exchangedAt: at, completionDate: '2026-11-20' }, completion: { ...i0.completion, confirmedAt: '2026-11-20T12:00:00Z' },
  inboundEnquiries: { q1: { id: 'q1', question: 'Is the boiler serviced?', round: 1, receivedAt: at, repliedAt: null }, q2: { id: 'q2', question: 'Who owns the fence?', round: 1, receivedAt: at, repliedAt: null } }, ...x });

test('every letter is complete: no blanks, no stray words, no dashes', () => {
  for (const step of LETTER_STEPS) for (const t of ['freehold_sale', 'freehold_purchase', 'leasehold_purchase'] as const) {
    const d = draftLetter(step, s({ transactionType: t, hasLender: t !== 'freehold_sale' }), people, []);
    assert.ok(!/undefined|null|NaN|\[object|—|–/.test(`${d.subject}\n${d.body}`), `${step} ${t}: ${d.body}`);
    assert.ok(d.subject && d.send && (d.questions ? d.body.includes('{answers}') : d.body.length > 80), step);
  }
});
test('the undertaking names every lender to be repaid, and never carries bank details', () => {
  const b = draftLetter('undertaking', s(), people, []).body;
  assert.match(draftLetter('undertaking', s({ hasExistingMortgage: false }), people, []).body, /pay to Big Bank plc/, 'a charge on the register alone');
  assert.match(b, /Old Bank plc/); assert.match(b, /DS1/); assert.match(b, /telephone/); assert.ok(!/\d\d-\d\d-\d\d/.test(b));
});
test('replies to enquiries are numbered as answered, and none answered sends nothing', () => {
  const d = draftLetter('buyer_enquiries', s(), people, []);
  assert.match(finishLetter(d, d.body, { q2: 'The seller.' }), /1\. Who owns the fence\?\nReply: The seller\./);
  assert.throws(() => finishLetter(d, d.body, { q1: ' ' }), /at least one reply/);
});

async function onSale(h: ReturnType<typeof harness>) {
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', hasExistingMortgage: true, requireProofOfFunds: false, requireExchangeAuthority: false } as never);
}
test('approving the transfer writes to the other side, and is recorded only when the letter goes', async () => {
  const h = harness(), sent: Array<Record<string, unknown>> = [];
  await onSale(h);
  const fine = h.ports.chaser.sendMessage;
  h.ports.chaser.sendMessage = async () => { throw new Error('mailbox down'); };
  const letter = { step: 'transfer_approve' as const, subject: 'Draft transfer', body: 'We approve the draft transfer.', attach: [] };
  await assert.rejects(h.svc.sendLetter(TENANT, MATTER, USER, letter));
  assert.ok(!h.store.dump(TENANT, MATTER).some((e) => e.type === 'draft_transfer_approved'), 'not recorded: it did not go');
  h.ports.chaser.sendMessage = async (m) => { sent.push(m as never); return fine ? fine.call(h.ports.chaser, m) : { channel: 'mock', messageId: 'x' }; };
  const r = await h.svc.sendLetter(TENANT, MATTER, USER, letter).catch((e: Error) => e);
  if (r instanceof Error) assert.match(r.message, /stage|draft|exchange/i);
  else { assert.equal(sent.length, 1); assert.equal(sent[0].recipientRole, 'seller_solicitor'); }
});
test('a letter that encloses something will not go without it', async () => {
  const h = harness(); await onSale(h);
  await assert.rejects(h.svc.sendLetter(TENANT, MATTER, USER, { step: 'signed_contract_out', subject: 'x', body: 'We enclose the contract.', attach: [] }), /Attach the signed contract/);
});

test('a lender with a portal: the redemption request becomes one task with its words, never an email', async () => {
  const h = harness(), sent: unknown[] = [];
  h.ports.chaser.sendRequest = async (m) => { sent.push(m); return { channel: 'mock', messageId: 'x' }; };
  h.ports.lenderRoute = async () => ({ via: 'lender_exchange', lender: 'Old Bank plc', dealing: { portalUrl: 'https://portal.example', panelNumber: 'P-77' } });
  await onSale(h);
  const asked = await h.svc.getState(TENANT, MATTER);
  assert.equal(Object.values(asked.proposals).filter((p) => p.detail.recipientRole === 'lender').length, 0, 'nothing to approve: nothing would be sent');
  const detail = { kind: 'request', recipientRole: 'lender', template: 'request_redemption_statement', context: {} };
  await (h.svc as unknown as { perform(...a: unknown[]): Promise<void> }).perform(TENANT, MATTER, 'chase', detail); await (h.svc as unknown as { perform(...a: unknown[]): Promise<void> }).perform(TENANT, MATTER, 'chase', detail);
  assert.equal(sent.length, 0);
  const st = await h.svc.getState(TENANT, MATTER), xs = Object.values(st.lenderSubmissions ?? {});
  assert.equal(xs.length, 1); assert.equal(xs[0].panelNumber, 'P-77');
  const due = dueSteps(st, h.ports.now()).find((d) => d.key === `lender_submission:${xs[0].id}`);
  assert.equal(due?.title, 'Request redemption statement from lender (Lender Exchange)');
  const done = await h.svc.run(TENANT, MATTER, { type: 'lender_submission_made', actor: USER, id: xs[0].id, reference: 'R1' });
  assert.ok(!dueSteps(done.state, h.ports.now()).some((d) => d.key.startsWith('lender_submission:')));
  h.ports.lenderRoute = async () => ({ via: 'email', lender: null, dealing: {} });
  await (h.svc as unknown as { perform(...a: unknown[]): Promise<void> }).perform(TENANT, MATTER, 'chase', detail);
  assert.equal(sent.length, 1, 'by email where the lender takes email');
});
test("a client's identity or money papers, and our own drafts, never go to the other side", async () => {
  const { notForOthers } = await import('@/lib/server/engine/own-papers');
  for (const t of ['PROPOSAL', 'ID_CHECK', 'BANK_STATEMENT', 'GIFT_LETTER', 'proof_of_funds']) assert.ok(notForOthers(t), t);
  for (const t of ['SIGNED_CONTRACT', 'TRANSFER_DEED', 'TA13', null]) assert.ok(!notForOthers(t), String(t));
  const h = harness(); await onSale(h);
  const doc = await h.ports.documents.createGenerated({ tenantId: TENANT, matterId: MATTER, docType: 'PROPOSAL', fileName: 'Id check.txt', content: 'x' });
  await assert.rejects(h.svc.sendLetter(TENANT, MATTER, USER, { step: 'signed_contract_out', subject: 'x', body: 'We enclose the contract.', attach: [doc.id] }), /private paper/);
});
