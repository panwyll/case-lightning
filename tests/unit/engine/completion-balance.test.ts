import test from 'node:test';
import assert from 'node:assert/strict';
import { completionBalance, completionWorking } from '../../../lib/server/engine/completion-balance';

test('the completion payment is the price less what has already gone, and says how it was worked out', () => {
  const s = { purchasePricePennies: 38_500_000, deposit: { received: true, amountPennies: 3_850_000, contractPennies: 1_925_000 }, payments: [{ purpose: 'deposit', amountPennies: 1_925_000 }], issues: {} };
  assert.equal(completionBalance(s), 36_575_000);
  assert.equal(completionWorking(s), '£385,000 price less £19,250 deposit');
  const held = { ...s, reservationFeePennies: 50_000, issues: { a: { status: 'resolved', resolution: 'retention_agreed', costPennies: 500_000 }, b: { status: 'open', costPennies: 900_000 } } };
  assert.equal(completionBalance(held), 36_025_000);
  assert.equal(completionWorking(held), '£385,000 price less £19,250 deposit and £500 reservation fee and £5,000 retention');
});
test('no figure is offered when the price or the deposit is not known', () => {
  assert.equal(completionBalance({ purchasePricePennies: null, deposit: { contractPennies: 1 } }), null);
  assert.equal(completionBalance({ purchasePricePennies: 100, deposit: { received: false } }), null);
});
