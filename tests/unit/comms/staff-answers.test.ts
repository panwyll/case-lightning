/**
 * The firm's people asking on WhatsApp (lib/server/comms/staff-answers.ts): management get the firm (summary, workload
 * by person, what is at risk, what completes soon), anyone else only their own cases, in fixed words from the queue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barOf, staffAnswer, staffHelp, staffIntent } from '../../../lib/server/comms/staff-answers';

const now = new Date('2026-12-09T09:00:00Z');
const health = (band: string, headline: string | null = null) => ({ band, headline, why: [], suggested: null, reasonCount: 0, counts: {}, pace: {} }) as never;
const PEOPLE = [{ id: 'u1', name: 'Peter Anwyll' }, { id: 'u2', name: 'Sarah Cole' }];
const rows = [
  { matterRef: 'CL-1', propertyAddress: '1 High St, Leeds', health: health('critical', 'Changed bank details to check'), completedAt: null, openedAt: '2026-11-01', targetCompletionDate: '2026-12-15', targetExchangeDate: null, assignedTo: 'u1', pendingCount: 3 },
  { matterRef: 'CL-2', propertyAddress: '2 High St, Leeds', health: health('normal'), completedAt: null, openedAt: '2026-11-02', targetCompletionDate: null, targetExchangeDate: null, assignedTo: 'u2', pendingCount: 1 },
  { matterRef: 'CL-3', propertyAddress: '3 High St, Leeds', health: health('delayed', 'Searches late'), completedAt: null, openedAt: '2026-11-03', targetCompletionDate: null, targetExchangeDate: null, assignedTo: 'u2', pendingCount: 0 },
  { matterRef: 'CL-4', propertyAddress: '4 High St, Leeds', health: health('normal'), completedAt: '2026-12-05T10:00:00Z', openedAt: '2026-09-01', targetCompletionDate: null, targetExchangeDate: null, assignedTo: 'u1', pendingCount: 0 },
];
const ask = (text: string) => staffIntent(text, ['Peter Anwyll', 'Peter', 'Sarah Cole', 'Sarah']);

test('what a manager or fee earner is asking', () => {
  assert.deepEqual(ask("What's the workload like?"), { intent: 'workload' });
  assert.deepEqual(ask('How is Sarah doing?'), { intent: 'person', person: 'Sarah' });
  assert.deepEqual(ask('Anything at risk?'), { intent: 'at_risk' });
  assert.deepEqual(ask('What completes this week?'), { intent: 'completions' });
  assert.deepEqual(ask('Summary please'), { intent: 'summary' });
  assert.deepEqual(ask("What's on my list?"), { intent: 'mine' });
  assert.equal(ask('Can you book me a table?'), null);
});

test('management see the firm: workload by person, risk, completions', () => {
  const base = { admin: true, me: PEOPLE[0], people: PEOPLE, rows, now };
  const w = staffAnswer({ ...base, intent: 'workload' });
  assert.match(w, /\*Sarah Cole\* · 2 cases · 1 task\n🟧🟧🟧🟧🟧🟩🟩🟩🟩🟩\n🟧 1 · 🟩 1/, 'ten squares in proportion, the worst first');
  assert.match(w, /\*Peter Anwyll\* · 1 case · 3 tasks\n🟥{10}\n🟥 1/u);
  assert.match(w, /🟥 Critical/);
  assert.match(staffAnswer({ ...base, intent: 'person', person: 'Sarah' }), /🟧 CL-3, 3 High St — Searches late/);
  const risk = staffAnswer({ ...base, intent: 'at_risk' });
  assert.ok(risk.indexOf('CL-1') < risk.indexOf('CL-3'), 'Critical first');
  const c = staffAnswer({ ...base, intent: 'completions' });
  assert.match(c, /Completed\* · 1 in the last 7 days/);
  assert.match(c, /🟥 Tue 15 Dec · CL-1, 1 High St/);
  assert.match(staffAnswer({ ...base, intent: 'summary' }), /Where the firm stands\* · 3 live cases\n\n🟥+🟧+🟩+\n🟥 1 · 🟧 1 · 🟩 1/u);
});

test('anyone else sees only their own cases, never a colleague\'s', () => {
  const base = { admin: false, me: PEOPLE[1], people: PEOPLE, rows, now };
  assert.match(staffAnswer({ ...base, intent: 'mine' }), /Your cases\* · 2 live · 1 task waiting/);
  assert.doesNotMatch(staffAnswer({ ...base, intent: 'at_risk' }), /CL-1/);
  assert.equal(staffAnswer({ ...base, intent: 'person', person: 'Peter' }), staffHelp(false));
  assert.match(staffAnswer({ ...base, intent: 'workload' }), /Your cases\* · 2 live/);
});

test('the bar is ten squares in proportion whatever the caseload, and a lone Critical keeps its square', () => {
  const many = [...Array(3).fill('critical'), ...Array(40).fill('delayed'), ...Array(57).fill('attention'), ...Array(150).fill('normal')];
  const [squares, counts] = barOf(many as never).split('\n');
  assert.equal([...squares].length, 10);
  assert.equal(counts, '🟥 3 · 🟧 40 · 🟨 57 · 🟩 150');
  assert.ok(squares.startsWith('🟥'), 'three Critical in 250 still shows');
  assert.equal([...barOf(['critical', ...Array(299).fill('normal')] as never).split('\n')[0]].filter((c) => c === '🟥').length, 1);
});
