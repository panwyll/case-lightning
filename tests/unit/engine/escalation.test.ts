/** A timer's alert opens the work that answers it, is named for it, and is gone the moment that work is done. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { escalationSettled, escalationTarget, escalationTitle } from '../../../lib/server/engine/escalation';
import { initialState, type DecisionState, type MatterState } from '../../../lib/server/engine/types';
import { matterWork } from '../../../lib/server/engine/work';

const NOW = new Date('2027-01-04T10:00:00Z');
const wait = { key: 'funds', subject: 'client', openedAt: '2026-12-01T10:00:00Z', openedBySeq: 1, closedAt: null as string | null, chasesSentAt: ['2026-12-10T10:00:00Z', '2026-12-17T10:00:00Z'], lastChasedBy: null as string | null, escalations: [{ eventId: 'e1', raisedAt: '2026-12-20T10:00:00Z', resolvedAt: null }] };
const alert = (subject: string, more: Record<string, unknown> = {}) => ({ eventId: 'e1', kind: 'escalation', subject, status: 'pending', raisedAt: '2026-12-20T10:00:00Z', createdAt: '2026-12-20T10:00:00Z', summary: '', options: [], openedBy: [], ...more }) as unknown as DecisionState;
const on = (more: Record<string, unknown> = {}) => ({ ...initialState('t', 'm'), enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_completion', partyNames: ['Olivia Bennett'], ...more }) as MatterState;

test('a late wait names who is late and with what, and opens that wait', () => {
  const s = on({ waits: [wait] }), d = alert('funds:client');
  assert.match(escalationTitle(s, d)!, /^Overdue from client: completion money/);
  assert.deepEqual(escalationTarget(s, d, NOW), { type: 'wait', id: 'funds:client' });
  assert.equal(escalationSettled(s, d), false);
  assert.equal(escalationSettled(on({ waits: [{ ...wait, closedAt: '2027-01-02T10:00:00Z' }] }), d), true);
  assert.equal(escalationSettled(on({ waits: [{ ...wait, lastChasedBy: 'Alex', chasesSentAt: [...wait.chasesSentAt, '2027-01-02T10:00:00Z'] }] }), d), true);
});

test('a date opens the step that meets it, or the letter when there is none', () => {
  const s = on({ hasLender: true });
  const offer = alert('deadline:mortgage_offer_expiry:2027-01-20');
  const t = escalationTarget(s, offer, NOW);
  assert.ok(t && t.type === 'letter' && t.to === 'lender' && /20 January 2027/.test(t.body), JSON.stringify(t));
  assert.doesNotMatch(escalationTitle(s, offer)!, /\d{4}-\d{2}|_/);
});

test('a person\'s own escalation is left to the person it was put to', () => {
  const d = alert('title', { origin: { kind: 'title' } });
  assert.equal(escalationTitle(on(), d), null);
  assert.equal(escalationTarget(on(), d, NOW), null);
});

test('an issue nobody has moved is that issue on the list, marked late, never a second row', () => {
  const issue = { id: 'ISS-1', kind: 'boundary_discrepancy', title: 'Fence line differs from plan', detail: null, gate: 'exchange', status: 'open', severity: 'warning', raisedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', responsible: 'conveyancer', log: [], enquiryIds: [], updates: [], dates: [], workstreams: ['title'], threatens: ['exchange'], recommendedActions: [], actions: [] };
  const s = on({ stage: 'pre_contract', issues: { 'ISS-1': issue }, decisions: { e1: alert('issue:ISS-1:stale:2026-12-01') } });
  assert.deepEqual(escalationTarget(s, s.decisions.e1, NOW), { type: 'issue', id: 'ISS-1' });
  const rows = matterWork(s, NOW).items.filter((i) => i.ref.id === 'ISS-1' || i.ref.id === 'e1');
  assert.deepEqual(rows.map((r) => r.ref.type), ['issue']);
  // A report to the lender about another issue carries that issue's id, colon and all.
  const own = on({ stage: 'pre_contract', hasLender: true, issues: { 'ISS-1:lender': { ...issue, id: 'ISS-1:lender', kind: 'lender_approval', title: 'Report to lender: retention agreed' } }, decisions: { e1: alert('issue:ISS-1:lender:stale:2026-12-01') } });
  assert.deepEqual(escalationTarget(own, own.decisions.e1, NOW), { type: 'issue', id: 'ISS-1:lender' });
});
