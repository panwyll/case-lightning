/**
 * Tasks the firm ticks in InTouch, read through its approved task mapping (sync.ts applyCaseTasks): while a case is being
 * placed they preselect the checklist a person confirms; on a live case, the firm's own acts become lines to approve.
 * Nothing is recorded as done on a tick alone, and nothing is read before the mapping is approved.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvedStepForTask, lineForTick, mappingApproved, placementStepsFor } from '../../../lib/server/integrations/intouch/task-steps';
import { applyCaseTasks, type InTouchSyncDeps } from '../../../lib/server/integrations/intouch/sync';
import { placementChecklist } from '../../../lib/server/engine/placement';
import { harness, TENANT, MATTER, USER } from '../engine/helpers';
import type { InTouchSyncSummary } from '../../../lib/server/integrations/intouch/types';

const APPROVED = { __approvedAt: '2026-11-30T09:00:00Z', searches_ordered: 'Stage 2: LA docs requested', searches_back: 'Stage 3: LA docs back', contract_pack: 'Pack out', exchanged: 'Exchanged', id_check: 'Client verified' };

test('the mapping is used only once approved, and only by the exact task name', () => {
  assert.equal(mappingApproved({ searches_ordered: 'Order searches' }), false);
  assert.equal(approvedStepForTask('Stage 2: LA docs requested', { searches_ordered: 'Stage 2: LA docs requested' }), null, 'not approved');
  assert.equal(approvedStepForTask('stage 2: la docs requested', APPROVED)?.key, 'searches_ordered');
  assert.equal(approvedStepForTask('Order searches', APPROVED), null, 'never by its wording alone');
});

test('a tick on a live case is a line only for the firm\'s own acts the case does not show yet', () => {
  const buyer = { transactionType: 'freehold_purchase', requiredSearches: ['CON29'], searches: {}, enquiries: {} };
  assert.equal(lineForTick('searches_ordered', buyer)?.command.type, 'record_firm_act');
  assert.equal(lineForTick('searches_ordered', { ...buyer, searches: { CON29: { status: 'ordered' } } }), null, 'already on order');
  assert.equal(lineForTick('contract_pack', buyer), null, 'the buyer sends no pack');
  assert.equal(lineForTick('id_check', buyer), null, 'a check is never taken from a tick');
  assert.equal(lineForTick('exchanged', buyer)?.command.type, 'record_exchange');
  assert.deepEqual(placementStepsFor('searches_back', buyer), ['search:CON29']);
  assert.deepEqual(placementStepsFor('searches_ordered', buyer), [], 'not a checklist step');
});

function deps(h: ReturnType<typeof harness>, tasks: Array<{ id: string; name: string; completed: boolean }>, map: Record<string, string>) {
  const seen = new Set<string>();
  return {
    deps: {
      api: { tasks: async () => tasks } as never,
      store: {
        writeback: { writebackOptions: async () => ({ documents: false, notes: false, taskMap: map }) },
        seen: async (_t: string, kind: string, id: string) => seen.has(`${kind}:${id}`),
        markSeen: async (_t: string, _m: string, kind: string, id: string) => { seen.add(`${kind}:${id}`); },
      } as never,
      engine: h.svc,
      systemUserId: USER,
      log: () => {},
    } satisfies InTouchSyncDeps,
    seen,
  };
}
const empty = (): InTouchSyncSummary => ({ cases: 0, created: 0, parties: 0, documents: 0, milestones: 0, skipped: 0, errors: [] });
const ref = { matterId: MATTER, intouchCaseId: 'C1', lastMilestone: null };

test('while a case is placed, ticked tasks preselect its checklist; nothing is recorded until a person confirms', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: ['CON29'], placing: 'Taken on from InTouch part-way through' });
  const d = deps(h, [{ id: 'k1', name: 'Client verified', completed: true }, { id: 'k2', name: 'Stage 3: LA docs back', completed: true }, { id: 'k3', name: 'Exchanged', completed: false }], APPROVED);
  const out = empty();
  await applyCaseTasks(d.deps, TENANT, ref, out);
  const s = await h.svc.getState(TENANT, MATTER);
  const list = placementChecklist(s);
  assert.match(list.find((x) => x.step === 'id_check')?.reported ?? '', /InTouch: Client verified/);
  assert.match(list.find((x) => x.step === 'search:CON29')?.reported ?? '', /Stage 3/);
  assert.equal(s.idCheck.status, 'not_started', 'a tick records nothing on its own');
  assert.equal(out.tasksIn, 2);
  // Read once: a second sync adds nothing.
  await applyCaseTasks(d.deps, TENANT, ref, out);
  assert.equal(out.tasksIn, 2);
  // The person confirms (the form sends what is ticked, preselected ones included): then it is done.
  await h.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: ['id_check'] });
  assert.equal((await h.svc.getState(TENANT, MATTER)).idCheck.status, 'reviewed');
});

test('on a live case, a tick for the firm\'s own act is a line a person approves', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', hasLender: false, requiredSearches: [] });
  const d = deps(h, [{ id: 'k4', name: 'Pack out', completed: true }, { id: 'k5', name: 'Client verified', completed: true }], APPROVED);
  await applyCaseTasks(d.deps, TENANT, ref, empty());
  const s = await h.svc.getState(TENANT, MATTER);
  const note = Object.values(s.notes).at(-1)!;
  assert.equal(note.actions.filter((a) => a.command).length, 1, 'the pack only: the ID check is never taken from a tick');
  assert.equal((note.actions[0].command as { act: string }).act, 'contract_pack_sent');
  assert.ok(note.decisionEventId, 'a person approves it');
  assert.equal(s.contractPack.sentAt, null, 'nothing recorded yet');
  await h.svc.openDecisionSource(TENANT, MATTER, note.decisionEventId!, USER);
  await h.svc.resolveDecision(TENANT, MATTER, note.decisionEventId!, USER, 'approve');
  assert.ok((await h.svc.getState(TENANT, MATTER)).contractPack.sentAt, 'recorded once approved');
});

test('before the mapping is approved, ticked tasks are not read at all', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', hasLender: false, requiredSearches: [] });
  const { __approvedAt: _a, ...unapproved } = APPROVED;
  const d = deps(h, [{ id: 'k4', name: 'Pack out', completed: true }], unapproved);
  const out = empty();
  await applyCaseTasks(d.deps, TENANT, ref, out);
  assert.equal(Object.keys((await h.svc.getState(TENANT, MATTER)).notes).length, 0);
  assert.equal(d.seen.size, 0, 'left unread, so they are read once it is approved');
});
