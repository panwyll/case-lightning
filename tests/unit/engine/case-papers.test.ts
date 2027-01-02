/** Papers drawn up from the case (case-papers.ts), the lender panel check, and a lender reminded on its portal. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billTotals, filledIn, paperGaps, paperLines, preparePaper, type PaperFacts } from '../../../lib/server/engine/case-papers';
import { dueSteps } from '../../../lib/server/engine/due';
import { identityProblem, isNiNumber } from '../../../lib/tax-questions';
import { MATTER, TENANT, USER, harness } from './helpers';

const facts = (x: Partial<PaperFacts> = {}): PaperFacts => ({ property: '4 Mill Lane, Leeds LS1 1AA', reference: 'AB/12', buyers: ['Jo Hart', 'Sam Hart'], sellers: ['Lee Cole'], firm: { name: 'Firm LLP', address: '1 High Street, Leeds', phone: '0113 000 0000', email: null, vatNumber: '123 4567 89' }, other: { name: 'Other LLP', address: null, email: null }, lender: 'Test Bank', born: { 'Jo Hart': '1990-02-03' }, niNumber: 'AB123456C', held: [], previous: null, ...x });
const values = (d: ReturnType<typeof preparePaper>, x: Record<string, string> = {}) => ({ ...filledIn(d), ...x });
const key = (s: never, at?: Date) => dueSteps(s, at ?? new Date()).map((d) => d.key);

async function purchase() {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_purchase', hasLender: true, partyNames: ['Jo Hart', 'Sam Hart'] } as never);
  return h;
}

test('the SDLT return is filled in from the case, with the tax worked out, and refuses while an answer HMRC needs is blank', async () => {
  const h = await purchase(), s = { ...(await h.svc.getState(TENANT, MATTER)), purchasePricePennies: 30_000_000 };
  const d = preparePaper('sdlt_return', s, facts()), v = filledIn(d);
  assert.equal(v.q10, '300000.00'); assert.equal(v.q14, '5000.00'); assert.equal(v.q49, 'AB123456C'); assert.equal(v.q49b, '1990-02-03');
  assert.equal(v.buyer1_surname, 'Hart'); assert.equal(v.buyer2_first, 'Sam');
  assert.ok(paperGaps(d, v).includes('Local Authority Number'));
  assert.ok(paperGaps(d, { ...v, q14: 'nil' }).includes('Tax Due'), 'a figure that cannot be read is a gap');
  await assert.rejects(() => h.svc.makePaper(TENANT, MATTER, USER, 'sdlt_return', v), /Enter /);
});

test('an answer a person changed stands when the paper is drawn up again, unless the case has moved', async () => {
  const h = await purchase(), s = { ...(await h.svc.getState(TENANT, MATTER)), purchasePricePennies: 30_000_000 };
  const filled = filledIn(preparePaper('sdlt_return', s, facts()));
  const previous = { values: { ...filled, q29: '4720', q14: '4000.00' }, filled };
  const again = filledIn(preparePaper('sdlt_return', s, facts({ previous })));
  assert.equal(again.q29, '4720'); assert.equal(again.q14, '4000.00');
  const moved = filledIn(preparePaper('sdlt_return', { ...s, purchasePricePennies: 40_000_000 }, facts({ previous })));
  assert.equal(moved.q10, '400000.00'); assert.equal(moved.q14, '10000.00', 'the new price, not the old correction');
});

test('the bill adds up, and says what is due which way', async () => {
  const t = billTotals({ fee_legal: '1,000.00', vat: '200', out_0: '45.50', received: '1300' });
  assert.deepEqual([t.totalPennies, t.balancePennies], [124_550, -5_450]);
  const s = await (await purchase()).svc.getState(TENANT, MATTER), d = preparePaper('final_bill', s, facts());
  const lines = paperLines(d, values(d, { fee_legal: '1000', vat: '200', out_0: '', received: '0' }), facts());
  assert.ok(lines.includes('Total: £1,200.00')); assert.ok(lines.includes('Balance due from you: £1,200.00'));
});

test('a sale: the draft contract is prepared on the case, and the contract pack takes it', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', partyNames: ['Lee Cole'] } as never);
  let s = await h.svc.getState(TENANT, MATTER);
  const { draft } = await h.svc.casePaper(TENANT, MATTER, 'sale_contract');
  await h.svc.makePaper(TENANT, MATTER, USER, 'sale_contract', { ...filledIn(draft), price: '300000', deposit: '30000', buyer: 'Jo Hart', seller: 'Lee Cole', seller_address: '4 Mill Lane', property: '4 Mill Lane', title_number: 'WYK1' });
  s = await h.svc.getState(TENANT, MATTER);
  assert.equal(s.readiness.contractDocumentId, s.papers?.sale_contract.documentId);
  assert.ok(!key(s as never).includes('draft_contract'));
  const text = paperLines(draft, { ...filledIn(draft), price: '300000', deposit: '30000', seller: 'A', buyer: 'B' }, facts()).join('\n');
  assert.match(text, /Balance: £270,000.00/); assert.doesNotMatch(text, /undefined|\u2014/);
});

test("the firm's place on the lender's panel is asked once; not on it asks for the lender's own solicitor", async () => {
  const h = await purchase();
  assert.ok(key(await h.svc.getState(TENANT, MATTER) as never).includes('lender_panel'));
  await h.svc.checkPanel(TENANT, MATTER, USER, { lender: 'Test Bank', onPanel: false });
  const s = await h.svc.getState(TENANT, MATTER);
  assert.ok(!key(s as never).includes('lender_panel'));
  assert.equal(Object.values(s.issues).find((i) => i.title.startsWith('Separate representation'))?.gate, 'completion');
});

test('a report entered on the portal and not answered is chased every five working days until the question is settled', async () => {
  const h = await purchase(), base = await h.svc.getState(TENANT, MATTER);
  const title = 'Report to lender: gifted deposit', x = { id: 'L1', title, via: 'lender_portal', lender: 'Test Bank', portalUrl: null, panelNumber: null, phone: null, subject: title, body: title, at: '2026-03-02T09:00:00Z', doneAt: '2026-03-02T09:00:00Z', reference: null };
  const on = (issue: string, more = {}) => ({ ...base, lenderSubmissions: { L1: { ...x, ...more } }, issues: { I1: { id: 'I1', title, kind: 'lender_approval', status: issue, severity: 'warning' } } }) as never;
  const has = (s: never, d: string) => key(s, new Date(d)).includes('lender_chase:L1');
  assert.equal(has(on('open'), '2026-03-05T09:00:00Z'), false); assert.equal(has(on('open'), '2026-03-10T09:00:00Z'), true);
  assert.equal(has(on('open', { chasedAt: '2026-03-10T09:00:00Z' }), '2026-03-12T09:00:00Z'), false);
  const named = { ...(on('open') as object), issues: { I1: { id: 'I1', title: 'Gifted deposit', kind: 'lender_approval', status: 'open', severity: 'warning' } } } as never;
  assert.equal(has(named, '2026-03-10T09:00:00Z'), true);
  assert.equal(has(on('resolved'), '2026-03-20T09:00:00Z'), false);
});

test('a National Insurance number is checked, and the three identity answers go together or not at all', () => {
  assert.ok(isNiNumber('ab 12 34 56 c')); assert.ok(!isNiNumber('TN123456A')); assert.ok(!isNiNumber('AB12345C'));
  assert.equal(identityProblem({}), null); assert.match(identityProblem({ name: 'Jo Hart' })!, /all three/);
  assert.equal(identityProblem({ name: 'Jo Hart', niNumber: 'AB123456C', born: '1990-02-03' }), null);
});
