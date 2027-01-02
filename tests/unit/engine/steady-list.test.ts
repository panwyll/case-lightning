import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admit, hold, tidy, type Mark } from '@/app/shared/engine/steady';

type T = { id: string; like: string; what?: string };
const k = (t: T) => t.id, l = (t: T) => t.like;
const marks = (o: Record<string, [string, boolean]> = {}) => new Map<string, Mark>(Object.entries(o).map(([id, [word, busy]]) => [id, { word, busy, at: 1000 }]));
const a = { id: 'a', like: '1:Client Update' }, b = { id: 'b', like: '1:Sign-Off' }, c = { id: 'c', like: '2:Chaser' };
const say = (r: ReturnType<typeof hold<T>>) => r.rows.map((x) => `${x.key}${x.gone ? `(${x.gone.word})` : ''}`);

test('a task sent stays in its place and says so; the rest do not move, whatever order the server now puts them in', () => {
  const first = tidy([a, b, c], k, marks(), 1000);
  assert.deepEqual(say(hold(first.rows, [a, b, c], k, l, marks({ b: ['Sending…', true] }))), ['a', 'b(Sending…)', 'c']);
  assert.deepEqual(say(hold(first.rows, [c, a], k, l, marks({ b: ['Sent', false] }))), ['a', 'b(Sent)', 'c']);
});
test('a new task waits to be let in, and is there once the list is tidied', () => {
  const first = tidy([a, b], k, marks(), 1000), d = { id: 'd', like: '1:Chaser' };
  const held = hold(first.rows, [d, a], k, l, marks({ b: ['Sent', false] }));
  assert.deepEqual(say(held), ['a', 'b(Sent)']);
  assert.equal(held.held, 1);
  assert.deepEqual(say(tidy([d, a, b], k, marks({ b: ['Sent', false] }), 2000)), ['d', 'a'], 'what was sent does not come back on a slow reload');
});
test('an update written again with more in it takes the place of the one it replaces', () => {
  const first = tidy([a, b], k, marks(), 1000), a2 = { id: 'a2', like: '1:Client Update', what: 'both' };
  const r = hold(first.rows, [a2], k, l, marks({ b: ['Done', false] }));
  assert.deepEqual(say(r), ['a2', 'b(Done)']);
  assert.equal(r.held, 0);
});
test('one that has gone for another reason says so where it was', () => {
  assert.deepEqual(say(hold(tidy([a, c], k, marks(), 1).rows, [c], k, l, marks())), ['a(Cleared)', 'c']);
});
test('a refused action gives the row back', () => {
  const sending = hold(tidy([a], k, marks(), 1).rows, [a], k, l, marks({ a: ['Sending…', true] }));
  assert.deepEqual(say(hold(sending.rows, [a], k, l, marks())), ['a']);
});
test('letting new ones in takes nothing away and moves nothing: a finished task stays as its one line', () => {
  const first = tidy([a, b, c], k, marks(), 1000), d = { id: 'd', like: '1:Chaser' };
  const done = marks({ b: ['Sent', false] });
  const held = hold(first.rows, [a, d, c], k, l, done, 2000);
  assert.deepEqual(say(admit(held.rows, [a, d, c], k, done)), ['a', 'd', 'b(Sent)', 'c']);
  assert.equal(admit(held.rows, [a, d, c], k, done).held, 0);
});
test('a finished task is not replaced by a different one, and one still asked for long after comes back in its place', () => {
  const first = tidy([a, b], k, marks(), 1000), other = { id: 'x', like: '1:Sign-Off' };
  assert.deepEqual(say(hold(first.rows, [a, other], k, () => null, marks())), ['a', 'b(Cleared)']);
  assert.deepEqual(say(hold(first.rows, [a, b], k, l, marks({ b: ['Done', false] }), 1000 + 200_000)), ['a', 'b']);
});
