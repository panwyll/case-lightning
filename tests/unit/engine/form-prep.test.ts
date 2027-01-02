/** Record forms: what each opens with, and that a signed paper is compared with the case, the mismatch first. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareForm, type PrepInput } from '../../../lib/server/engine/form-prep';
import { paper, keptReading, type PaperReading } from '../../../lib/server/engine/paper-reading';
import { COMPLETION_CONTRACTS, assertCompletion } from '../../../lib/server/engine/completion';
import { initialState } from '../../../lib/server/engine/types';

const LENDER = 'Northgate Building Society';
const input = (docs: Array<[string, string, unknown]> = [], more: Record<string, unknown> = {}): PrepInput => ({
  state: { ...initialState('t', 'm'), enrolled: true, transactionType: 'freehold_purchase', hasLender: true, partyNames: ['Olivia Bennett'], purchasePricePennies: 38_500_000, targetCompletionDate: '2027-01-15', title: { status: 'reviewed', documentId: 'old', decisionEventId: null, lease: null, facts: { titleNumber: 'WYK812045', tenure: 'freehold', charges: [{ code: 'C1', text: 'REGISTERED CHARGE in favour of Pennine Bank plc' }], restrictions: [], covenants: [], confidence: 1 } }, ...more } as unknown as PrepInput['state'],
  matter: { address: '31 Ashgrove Road, Leeds', clients: ['Olivia Bennett'], sellers: ['Margaret Hollis'], lender: LENDER },
  docs: docs.map(([id, docType, facts], n) => ({ id, docType, facts, createdAt: `2027-01-0${n + 1}T09:00:00Z` })),
  otherSolicitor: 'Kirkstall Law LLP', agent: null, now: new Date('2027-01-02T10:00:00Z'),
});
const deed = (p: Partial<PaperReading> = {}) => ({ paper: paper({ signatures: [{ name: 'Olivia Bennett', signed: true }], witnesses: [{ name: 'Helen Marsh', address: '20 Headingley Lane' }], titleNumber: 'WYK812045', pricePennies: 38_500_000, ...p }) });

test('a signed transfer: who signed, the witness and the price come from the scan', () => {
  const f = prepareForm('transfer_deed_executed', input([['d', 'TRANSFER_DEED', deed()]]));
  assert.deepEqual([f.documentId, f.reading, f.signed, f.witness], ['d', 'read', ['Olivia Bennett'], 'Helen Marsh, 20 Headingley Lane']);
  assert.ok(f.rows.every((r) => r.state !== 'flag'));
});
test('what is missing or does not match comes first', () => {
  const f = prepareForm('transfer_deed_executed', input([['d', 'TRANSFER_DEED', deed({ signatures: [{ name: 'Olivia Bennett', signed: false }], witnesses: [], pricePennies: 38_000_000, date: '2027-01-01' })]]));
  assert.deepEqual(f.rows.filter((r) => r.state === 'flag').map((r) => r.label), ['Olivia Bennett', 'Witness', 'Date', 'Price']);
  assert.equal(f.rows[0].state, 'flag');
  assert.deepEqual(f.signed, []);
});
test('not read: nothing is filled in from the scan, and it says so', () => {
  const f = prepareForm('mortgage_deed_executed', input([['d', 'MORTGAGE_DEED', null]]));
  assert.deepEqual([f.reading, f.signed, f.witness, f.signatories], ['unread', [], null, ['Olivia Bennett']]);
  assert.equal(keptReading({ paper: { legible: false } }), null);
});
test('exchange: Formula B, now, the agreed date and the other side; the unconfirmed insurance is flagged', () => {
  const f = prepareForm('contracts_exchanged', input([], { deposit: { received: true, at: '2027-01-01', amountPennies: 1_925_000, contractPennies: 1_925_000 } }));
  assert.deepEqual([f.values.formula, f.values.completionDate, f.values.spokeWith, f.values.exchangedAt], ['B', '2027-01-15', 'Kirkstall Law LLP', '2027-01-02T10:00:00.000Z']);
  assert.deepEqual(f.settled, ['deposit_held']);
  assert.ok(f.rows.some((r) => r.label === 'Buildings Insurance' && r.state === 'flag'));
});
test('the new register: the right owner and lender pass; the seller\'s charge left on is flagged, and never the old register read as the new one', () => {
  const reg = (charges: string[]) => ({ titleNumber: 'WYK812045', proprietors: ['OLIVIA ROSE BENNETT'], pricePaidPennies: 38_500_000, restrictions: [], charges: charges.map((x) => ({ code: 'C', text: `REGISTERED CHARGE dated 1 January 2027. PROPRIETOR: ${x} of Leeds.` })) });
  assert.equal(prepareForm('register_checked', input([['old', 'TITLE', reg([])]])).documentId, null);
  assert.ok(prepareForm('register_checked', input([['n', 'OFFICIAL_COPY', reg([LENDER])]])).rows.every((r) => r.state !== 'flag'));
  const bad = prepareForm('register_checked', input([['n', 'OFFICIAL_COPY', reg(['PENNINE BANK PLC'])]]));
  assert.deepEqual(bad.rows.filter((r) => r.state === 'flag').map((r) => r.label), ['Charge', "Seller's Charge"]);
  assert.match(String(bad.values.note), /Still Registered/);
});
test('every form opens without a document, and its labels are short, in Title Case and free of the old wording', () => {
  for (const [cmd, c] of Object.entries(COMPLETION_CONTRACTS)) {
    assert.doesNotThrow(() => prepareForm(cmd, input()), cmd);
    const labels = [c!.label, c!.submit, c!.documentLabel, ...(c!.fields ?? []).map((f) => f.label), ...(c!.checklist ?? []).map((x) => x.label)].filter((x): x is string => !!x);
    for (const l of labels) {
      assert.ok(!/wet-ink|independent adult|comma-separated|^Who |^What the|^I have/i.test(l), `${cmd}: ${l}`);
      for (const w of l.split(/[\s-]+/)) assert.ok(!/^[a-z]/.test(w) || /^(operative|e|plc)$/.test(w), `${cmd}: "${l}" is not in Title Case`);
    }
  }
});
test('the server still refuses a deed without its evidence', () => {
  assert.throws(() => assertCompletion('transfer_deed_executed', { completion: {} }), /signed transfer \(TR1\), signed by, confirm: witnessed, confirm: signed original received/);
});
