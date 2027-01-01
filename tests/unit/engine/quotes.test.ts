/** A quote's sums, what stops one going out, and what its email says. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteEmail, quoteProblem, quoteTax, quoteTotals, type QuoteInput } from '../../../lib/quotes';

const q = (over: Partial<QuoteInput> = {}): QuoteInput => ({ clientName: 'Priya Shah', clientEmail: 'priya@example.com', clientPhone: null, propertyAddress: '4 Oak Street, Leeds LS1 1AA', kind: 'purchase', pricePennies: 30_000_000, facts: { mortgage: true }, lines: [{ label: 'Legal Fee', pennies: 100_000, type: 'fee', vat: true }, { label: 'Searches', pennies: 25_000, type: 'cost', vat: false }, { label: 'Bank Transfer', pennies: 3_000, type: 'cost', vat: true }], ...over });

test('VAT falls only on the lines that carry it', () => assert.deepEqual(quoteTotals(q().lines), { fees: 100_000, costs: 28_000, vat: 20_600, total: 148_600 }));
test('the tax is the purchase\'s own: SDLT, first-time relief, LTT in Wales, none on a sale', () => {
  assert.equal(quoteTax('purchase', 30_000_000, {}), 500_000);
  assert.equal(quoteTax('purchase', 30_000_000, { firstTime: true }), 0);
  assert.notEqual(quoteTax('purchase', 30_000_000, { wales: true }), 500_000);
  assert.equal(quoteTax('sale', 30_000_000, {}), null);
});
test('a quote with no fee, no price or an empty line does not go out', () => {
  assert.equal(quoteProblem(q()), null);
  assert.match(quoteProblem(q({ lines: [] }))!, /fee/);
  assert.match(quoteProblem(q({ pricePennies: null }))!, /price/);
  assert.match(quoteProblem(q({ lines: [...q().lines, { label: '', pennies: 0, type: 'cost', vat: false }] }))!, /name and a sum/);
});
test('the email carries every line, the total, and what the client typed is escaped', () => {
  const m = quoteEmail(q({ clientName: '<b>Priya</b>' }), { name: 'A Solicitor', firm: 'Firm & Co' }, '2026-11-01');
  for (const x of ['Legal Fee', 'Searches', '£1,486.00', '£5,000.00', '1 November 2026', 'Firm &amp; Co', '&lt;b&gt;']) assert.ok(m.html.includes(x), x);
  assert.ok(!m.html.includes('<b>Priya'));
});
