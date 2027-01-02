import test from 'node:test';
import assert from 'node:assert/strict';
import { settledElsewhere } from '../../../app/shared/engine/settled';
const err = (m: string, status: number) => Object.assign(new Error(m), { status });
test('a send refused is never taken for one already done', () => {
  assert.equal(settledElsewhere(err('Decision already approved.', 409)), true);
  assert.equal(settledElsewhere(err('Not sent. The contract is not on the case yet, so the pack cannot go.', 409)), false);
  assert.equal(settledElsewhere(err('Completion has already been confirmed.', 409)), false);
});
