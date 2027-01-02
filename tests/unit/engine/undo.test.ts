/** Undo (docs/spec/undo.md): the log keeps what happened, the case reads as if it had not, and what cannot be taken back says why. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EngineService } from '../../../lib/server/engine/service';
import { MemoryEventStore } from '../../../lib/server/engine/store';
import { mockPorts } from '../../../lib/server/engine/mocks';
import { DEFAULT_LEVELS, type MatterState } from '../../../lib/server/engine/types';
import { actionRefusal, undoRefusal, type ActionRow } from '../../../lib/server/engine/undo';
import { undoneIds } from '../../../lib/server/engine/undone';
import { TENANT, MATTER, USER } from './helpers';

const now = new Date('2026-09-14T09:00:00Z');
const plain = (s: MatterState) => { const { lastSeq: _l, updatedAt: _u, ...rest } = JSON.parse(JSON.stringify(s)) as Record<string, unknown>; return rest; };

async function opened() {
  const svc = new EngineService(new MemoryEventStore(DEFAULT_LEVELS), mockPorts(now));
  await svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_purchase', hasLender: true, requiredSearches: ['LLC1'] } as never);
  return svc;
}
const ids = async (svc: EngineService, from: number) => (await svc.listEvents(TENANT, MATTER)).filter((e) => e.seq > from).map((e) => e.id);

test('a decision undone leaves the case as it was before it, with everything still on the log', async () => {
  const svc = await opened();
  const before = await svc.getState(TENANT, MATTER), seq = before.lastSeq;
  const d = Object.values(before.decisions).find((x) => x.status === 'pending' && x.kind === 'proposal')!;
  await svc.resolveDecision(TENANT, MATTER, d.eventId, USER, 'reject', 'Not yet', null, null as never);
  assert.notEqual((await svc.getState(TENANT, MATTER)).decisions[d.eventId].status, 'pending');
  const mine = await ids(svc, seq);
  await svc.undoEvents(TENANT, MATTER, { actionId: 'a1', title: 'Rejected', eventIds: mine, actor: USER });
  assert.deepEqual(plain(await svc.getState(TENANT, MATTER)), plain(before));
  const log = await svc.listEvents(TENANT, MATTER);
  assert.ok(mine.every((id) => log.some((e) => e.id === id)), 'append-only');
  assert.equal(log.at(-1)!.type, 'action_undone');
  // Another server, holding the state from before the undo, arrives at the same place.
  assert.deepEqual([...undoneIds(log)].sort(), [...mine].sort());
  await assert.rejects(svc.undoEvents(TENANT, MATTER, { actionId: 'a1', title: 'Rejected', eventIds: mine, actor: USER }), /Already undone/);
  // And the decision can be taken again.
  await svc.resolveDecision(TENANT, MATTER, d.eventId, USER, 'reject', 'Still not', null, null as never);
});

test('an undo that is itself undone takes nothing back', () => {
  const log = [{ id: 'a', seq: 1, type: 'x', payload: {} }, { id: 'b', seq: 2, type: 'manual_step_undone', payload: { completionEventId: 'a' } }, { id: 'c', seq: 3, type: 'action_undone', payload: { eventIds: ['b'] } }];
  assert.deepEqual([...undoneIds(log)], ['b']);
});

test('what cannot be undone says why', () => {
  const row = (o: Partial<ActionRow>): ActionRow => ({ createdAt: new Date(+now - 60_000), doneAt: now, undoneAt: null, blocked: null, latest: true, holds: [], types: ['note_recorded'], ...o });
  const old = new Date(+now - 2 * 3_600_000);
  assert.equal(actionRefusal(row({}), now), null);
  assert.equal(actionRefusal(row({ holds: ['held', 'held'] }), now), null);
  assert.equal(actionRefusal(row({ holds: ['held'], createdAt: old }), now), null, 'still waiting to go, however old');
  assert.match(actionRefusal(row({ holds: ['held', 'sent'] }), now)!, /has gone/);
  assert.match(actionRefusal(row({ holds: ['sending'] }), now)!, /has gone/);
  assert.match(actionRefusal(row({ createdAt: old }), now)!, /hour/);
  assert.match(actionRefusal(row({ latest: false }), now)!, /after it/);
  assert.match(actionRefusal(row({ undoneAt: now }), now)!, /Already/);
  assert.match(actionRefusal(row({ doneAt: null }), now)!, /processed/);
  // A crash part way through never marks it finished: Undo still opens before the two minutes are up.
  assert.equal(actionRefusal(row({ doneAt: null, createdAt: new Date(+now - 80_000), holds: ['held'] }), now), null);
  assert.match(actionRefusal(row({ types: ['bank_details_verified'] }), now)!, /bank details/);
  assert.match(actionRefusal(row({ types: ['search_ordered|infotrack'] }), now)!, /provider/);
  assert.equal(actionRefusal(row({ types: ['id_check_requested|mock-id-provider (stub for AML/ID #4)'] }), now), null);
  const e = (id: string, type: string, causedByEventId: string | null = null) => ({ id, seq: 1, type, payload: {}, causedByEventId }) as never;
  assert.match(undoRefusal([e('a', 'bank_details_verified')], ['a'])!, /bank details/);
  assert.match(undoRefusal([e('a', 'note_recorded'), e('b', 'note_extracted', 'a')], ['a'])!, /moved on/);
  assert.equal(undoRefusal([e('a', 'note_recorded')], ['a']), null);
});
