/** The steps in the order, and to the people, a conveyancer works: who drafts, who is asked, and when. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { depositAsked, draftTransferGaps, draftTransferProblem, draftTransferText } from '../../../lib/server/engine/draft-transfer';
import { forLender } from '../../../lib/server/comms/client-comms';
import { deedsToSign } from '../../../lib/server/engine/types';
import { chaseContent } from '../../../lib/server/engine/chase-content';
import { project } from '../../../lib/server/engine/projection';

const initialState = (id: string) => project('t1', id, []);

const state = (over: Record<string, unknown> = {}) => ({ ...initialState('m1'), transactionType: 'freehold_purchase', purchasePricePennies: 38_500_000, ...over }) as never;
const caseOf = { propertyAddress: '22 Ashgrove Road, Leeds', firmName: 'Firm LLP', buyerNames: ['Priya Shah'], sellerNames: ['Alan Moss'] };

test('the draft transfer is filled in from the title, then the case, and one buyer does not sign it', () => {
  const lines = draftTransferText(state({ title: { ...(initialState('m1').title), facts: { titleNumber: 'WYK123', proprietors: ['Alan John Moss'] } } }), caseOf);
  const text = lines.join('\n');
  assert.deepEqual(draftTransferGaps(lines), []);
  assert.match(text, /WYK123/); assert.match(text, /Transferor: Alan John Moss/); assert.match(text, /Transferee for entry in the register: Priya Shah/); assert.match(text, /£385,000/);
  assert.match(text, /Signed as a deed by Alan John Moss/);
  assert.doesNotMatch(text, /Signed as a deed by Priya Shah/);
});

test('covenants on the title: the buyer gives the seller an indemnity for them, so signs the transfer too', () => {
  const s = state({ title: { ...(initialState('m1').title), facts: { titleNumber: 'WYK123', proprietors: ['Alan Moss'], covenants: [{ code: 'C1', text: 'No trade or business' }] } } });
  const text = draftTransferText(s, caseOf).join('\n');
  assert.match(text, /by way of indemnity only/); assert.match(text, /Signed as a deed by Priya Shah/);
  assert.ok(deedsToSign(s).includes('transfer'));
  assert.ok(!deedsToSign(state()).includes('transfer'), 'no covenants, one buyer: only the seller signs');
});

test('a draft with a blank never goes, and the reason says what to do', () => {
  const gaps = draftTransferGaps(draftTransferText(state({ title: { ...(initialState('m1').title), facts: { proprietors: ['A'] } } }), { ...caseOf, propertyAddress: null }));
  assert.deepEqual(gaps, ['title number', 'property']);
  assert.match(draftTransferProblem(gaps), /title number or property .*Already Sent/);
});

test('the deposit asked for is the contract\'s figure, a tenth where it is silent, and never guessed at auction', () => {
  assert.equal(depositAsked(state()), ' (normally 10% of the price: £38,500)');
  assert.equal(depositAsked(state({ deposit: { ...(initialState('m1').deposit), contractPennies: 1_925_000 } })), ' of £19,250');
  assert.equal(depositAsked(state({ shapes: ['auction'] })), '');
});

test('on a remortgage the lender being paid off gets the redemption and discharge letters, and the new lender never does', () => {
  const info = (transaction: string, contacts: Record<string, { email: string; name: null }>) => ({ transaction, contacts }) as never;
  const both = { lender: { email: 'new@x.example', name: null }, existing_lender: { email: 'old@x.example', name: null } };
  for (const t of ['request_redemption_statement', 'chase_redemption_statement', 'request_discharge', 'chase_discharge']) {
    assert.equal(forLender(info('remortgage', both), t).contacts.lender?.email, 'old@x.example', t);
    assert.equal(forLender(info('remortgage', { lender: both.lender }), t).contacts.lender, undefined, `${t}: nobody, rather than the wrong lender`);
    assert.equal(forLender(info('sale', { lender: both.lender }), t).contacts.lender?.email, 'new@x.example', `${t}: a sale has one lender`);
  }
  assert.equal(forLender(info('remortgage', both), 'lender_report').contacts.lender?.email, 'new@x.example');
});

test('the chase for the completion questions says what is needed', () => {
  const r = chaseContent(state(), 'completion_information', '', {} as never) as { resend: string };
  assert.match(r.resend, /undertaking/); assert.match(r.resend, /TR1/); assert.match(r.resend, /keys/);
});

test('our own client\'s doubts stay with us: no message to the other side or the agent; somebody else pulling out is asked about', async () => {
  const { senderPolicy } = await import('../../../lib/server/engine/notes');
  const { whoNeedsToHear } = await import('../../../lib/server/engine/recipients');
  const from = { relation: 'client', name: 'Priya Shah', address: 'priya@x.example' } as never;
  const line = (quote: string) => ({ id: 'A1', kind: 'issue', summary: 'The transaction may be falling through', quote, confidence: 0.75, command: { type: 'raise_issue', kind: 'transaction_at_risk', title: quote, detail: null, gate: 'exchange' } }) as never;
  const told = (quote: string) => { const lines = senderPolicy({ kind: 'email', from } as never, line(quote)); return { event: (lines[0].command as { event?: string }).event ?? null, to: whoNeedsToHear(from, lines as never).map((r) => r.to) }; };
  assert.deepEqual(told('We no longer want to go ahead with this.'), { event: 'sc:client_having_doubts', to: ['client'] });
  const theirs = told('The seller has pulled out.');
  assert.equal(theirs.event, null); assert.ok(theirs.to.includes('seller_solicitor'));
});
