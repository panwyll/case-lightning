/** The steps from offer to completion that carry a document or a figure: none is offered, sent or approved without it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCompletionStatement } from '@/lib/server/engine/completion-statement';
import { contractMismatches } from '@/lib/server/engine/contract-terms';
import { dueSteps } from '@/lib/server/engine/due';
import { prepareForm } from '@/lib/server/engine/form-prep';
import { registryFee } from '@/lib/server/engine/land-registry-fee';
import { decide, type Command } from '@/lib/server/engine/machine';
import { applyEvent } from '@/lib/server/engine/projection';
import { onSale, trustChecks, trustDeedProblem, trustDeedText, trustShares, type TrustDeedTerms } from '@/lib/server/engine/trust-deed';
import { deedsReadyToSign, initialState, type EngineEvent, type MatterState } from '@/lib/server/engine/types';
import { MATTER, TENANT, USER, offerClear, titleClear } from './helpers';

const NOW = new Date('2026-11-02T10:00:00Z');
let seq = 0;
const fold = (s: MatterState, cmd: Record<string, unknown>): MatterState => decide(s, { actor: USER, ...cmd } as unknown as Command, { now: NOW }).events
  .map((e) => ({ ...e, id: `e${++seq}`, seq, tenantId: TENANT, matterId: MATTER, createdAt: NOW.toISOString(), sourceDocumentId: e.sourceDocumentId ?? null } as unknown as EngineEvent)).reduce(applyEvent, s);
const i0 = initialState(TENANT, MATTER);
const base = (x: Partial<MatterState> = {}): MatterState => ({ ...i0, enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_exchange', parties: 2, partyNames: ['Asha Patel', 'Ben Carter'], hasLender: true, purchasePricePennies: 40_000_000, title: { ...i0.title, status: 'cleared', facts: titleClear() }, mortgage: { ...i0.mortgage, status: 'cleared', facts: { ...offerClear(), amountPennies: 30_000_000 } }, ...x });
const keys = (s: MatterState) => dueSteps(s, NOW).map((d) => d.key);

test('a mortgage deed is not ready to sign until the lender has sent it; filing it is the task', () => {
  const s = base();
  assert.ok(keys(s).includes('lender_instructions'));
  assert.ok(!deedsReadyToSign(s).includes('mortgage_deed'));
  const filed = fold(s, { type: 'lender_instructions_received', documentId: 'deed-1', accountNumber: 'R-12', noticeDays: 7, certificateVia: 'lms' });
  assert.ok(!keys(filed).includes('lender_instructions'));
  assert.ok(deedsReadyToSign(filed).includes('mortgage_deed'));
  assert.equal(filed.lenderInstructions?.noticeDays, 7);
  assert.throws(() => fold(s, { type: 'lender_instructions_received' }), /./, 'nothing to file');
});

test('a contract that gives another title number is a mismatch, and is not approved without saying how it was settled', () => {
  const s = base({ readiness: { ...i0.readiness, contractDocumentId: 'c1' }, contractTerms: { documentId: 'c1', titleNumber: 'ZZ999', pricePennies: 40_000_000, sellers: [], buyers: ['Asha Patel', 'Ben Carter'] } });
  assert.deepEqual(contractMismatches(s).map((m) => m.term), ['Title Number']);
  assert.match(dueSteps(s, NOW).find((d) => d.key === 'contract_approve')!.title, /title number/);
  assert.throws(() => fold(s, { type: 'contract_approved' }), /title number as ZZ999; the case has AB123456/);
  assert.ok(fold(s, { type: 'contract_approved', note: 'Amended contract agreed by letter' }).readiness.contractApprovedAt);
});

const even = (model: TrustDeedTerms['model'], a: number, b: number, ratio: [number, number] | null = null, mortgageTreatment: TrustDeedTerms['mortgageTreatment'] = 'EQUAL'): TrustDeedTerms => ({ model, contributions: [{ party: 'Asha Patel', pennies: a }, { party: 'Ben Carter', pennies: b }], ratioPercent: ratio ? { 'Asha Patel': ratio[0], 'Ben Carter': ratio[1] } : null, mortgageTreatment });
const facts = { property: '1 Test St', titleNumber: 'AB123456', firmName: 'Test LLP' };
test('declaration of trust: shares and a worked sale, for each agreement', () => {
  const s = base();
  // £400,000 with £300,000 borrowed equally: £80,000 and £20,000 put in.
  assert.deepEqual(trustShares(s, even('CONTRIBUTION', 8_000_000, 2_000_000)).map((x) => x.shareBp), [5750, 4250], '(80 + 150) / 400 and (20 + 150) / 400');
  // Sold at £500,000: £200,000 left after the mortgage; £80,000 and £20,000 back first, the other £100,000 halved.
  assert.deepEqual(onSale(s, even('RING_FENCE', 8_000_000, 2_000_000, [50, 50]), 50_000_000).map((x) => x.pennies), [13_000_000, 7_000_000]);
  assert.deepEqual(onSale(s, even('FIXED', 8_000_000, 2_000_000, [60, 40]), 50_000_000).map((x) => x.pennies), [12_000_000, 8_000_000]);
  for (const t of [even('FIXED', 1, 1, [60, 40]), even('RING_FENCE', 8_000_000, 2_000_000, [50, 50]), even('CONTRIBUTION', 8_000_000, 2_000_000), even('FLOATING', 8_000_000, 2_000_000)]) for (const v of [20_000_000, 30_000_000, 40_000_001, 55_555_555]) {
    const got = onSale(s, t, v).reduce((a, x) => a + x.pennies, 0);
    assert.ok(Math.abs(got - (v - 30_000_000)) <= 1 || v <= 30_000_000, `${t.model} at ${v}: ${got}`);
  }
  assert.equal(trustDeedProblem(s, even('FIXED', 1, 1, [70, 20]), facts), 'The percentages must add up to 100%.');
  assert.equal(trustChecks(s, even('CONTRIBUTION', 1_000_000, 2_000_000))[0].state, 'flag', '£330,000 does not pay a £400,000 price');
  const text = trustDeedText(s, even('RING_FENCE', 8_000_000, 2_000_000, [50, 50]), facts).join('\n');
  for (const x of ['£80,000', '£20,000', '£400,000', '£300,000', 'AB123456', 'Form A']) assert.ok(text.includes(x), x);
  assert.ok(!/undefined|NaN|null|—/.test(text));
});

test('a search is ordered, then its result is recorded', () => {
  const s = base({ stage: 'pre_completion', exchange: { ...i0.exchange, exchangedAt: NOW.toISOString(), completionDate: '2026-11-16' } });
  assert.ok(keys(s).includes('priority_search') && keys(s).includes('bankruptcy_search'));
  const ordered = fold(fold(s, { type: 'order_completion_search', search: 'os1', via: 'hmlr_portal' }), { type: 'order_completion_search', search: 'k16', via: 'search_provider', reference: 'K-1' });
  assert.ok(keys(ordered).includes('priority_search_result') && keys(ordered).includes('bankruptcy_search_result'));
  assert.ok(!keys(ordered).includes('priority_search') && !keys(ordered).includes('bankruptcy_search'));
  const form = prepareForm('order_completion_search', { state: s, subject: 'os1', matter: { address: '1 Test St', clients: [], sellers: [], lender: null }, docs: [], otherSolicitor: null, agent: null, now: NOW });
  assert.equal(form.title, 'Priority Search (OS1)');
  assert.equal(form.rows.find((r) => r.label === 'Applicant')?.value, offerClear().lender, 'the lender applies where there is one');
});

test('neither search is offered until it would last to completion, and one that will run out first is renewed', () => {
  const at = (on: string, x: Partial<MatterState['preCompletion']> = {}) => keys(base({ stage: 'pre_completion', exchange: { ...i0.exchange, exchangedAt: NOW.toISOString(), completionDate: on }, preCompletion: { ...i0.preCompletion, ...x } })).filter((k) => /_search/.test(k));
  assert.deepEqual(at('2026-12-18'), [], '34 working days off');
  assert.deepEqual(at('2026-11-27'), ['priority_search'], '19 off: the bankruptcy search lasts 15');
  assert.deepEqual(at('2026-11-20'), ['bankruptcy_search', 'priority_search']);
  assert.deepEqual(at('2026-11-20', { bankruptcySearchAt: NOW.toISOString(), prioritySearchAt: NOW.toISOString(), prioritySearchExpiresAt: '2026-11-18' }), ['priority_search'], 'ends before completion');
});

test('the finished statement has the person\'s figures, no draft wording, and a balance that adds up', () => {
  const s = base({ exchange: { ...i0.exchange, completionDate: '2026-11-16' } });
  const args = { state: s, side: 'buyer' as const, register: [], record: { propertyAddress: '1 Test St', purchasePricePennies: 40_000_000, buyerNames: ['Asha Patel'], sellerNames: [] } };
  const draft = buildCompletionStatement(args);
  assert.ok(draft.lines.every((l) => l.key) && new Set(draft.lines.map((l) => l.key)).size === draft.lines.length);
  const fee = draft.lines.find((l) => /land registry/i.test(l.label))!;
  assert.equal(fee.suggested, 15_000, '£200,001 to £500,000, a transfer of the whole');
  const figures = Object.fromEntries(draft.lines.map((l) => [l.key!, l.pennies ?? l.suggested ?? 12_345]));
  const done = buildCompletionStatement({ ...args, final: { figures, extra: [{ label: 'Key deposit', pennies: 5_000, sign: -1 }] } });
  assert.equal(done.balancePennies, draft.lines.reduce((a, l) => a + l.sign * figures[l.key!], 0) - 5_000);
  assert.ok(!/draft|to confirm|estimate/i.test(done.text), done.text);
  assert.match(done.text, /Less key deposit/);
});

test('registry fee follows the scale', () => {
  const s = base();
  assert.deepEqual([8_000_000, 8_000_001, 20_000_000, 50_000_000, 100_000_000, 100_000_001].map((p) => registryFee(s, p)?.pennies), [2_000, 4_000, 10_000, 15_000, 29_500, 50_000]);
});
