import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutDeleted } from '@/lib/deleted-tasks';

const t = (matterId: string, type: string, id: string) => ({ matterId, ref: { type, id } });

test('a deleted task leaves the list while the case has anything else moving', () => {
  const items = [t('A', 'step', 'sdlt'), t('A', 'wait', 'seller_discharge'), t('B', 'step', 'ap1'), t('B', 'step', 'sdlt')];
  const out = withoutDeleted(items, new Set(['A|step:sdlt', 'B|step:sdlt']));
  assert.deepEqual(out.map((i) => `${i.matterId}:${i.ref.id}`), ['A:seller_discharge', 'B:ap1']);
});

test('deleting the last thing on a live case brings back the steps it still needs, marked; deleted messages stay deleted', () => {
  const out = withoutDeleted([t('A', 'step', 'sdlt'), t('A', 'decision', 'e1')], new Set(['A|step:sdlt', 'A|decision:e1']));
  assert.deepEqual(out.map((i) => [i.ref.id, i.stillNeeded]), [['sdlt', true]]);
});
