/**
 * Attach and Open In Outlook on an email's task (DecisionPanel MailTools): what the person chose rides on the approval to
 * the send (machine.ts howOf → action_approved detail.edited), where comms/send-how.ts reads it. The words are unchanged.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../../../lib/server/engine/machine';
import { project } from '../../../lib/server/engine/projection';
import { initialState, type EngineEvent } from '../../../lib/server/engine/types';
import { sendHow, sendHowOf, withSendHow } from '../../../lib/server/comms/send-how';
import { FIXTURE_LEVELS, TENANT, MATTER, USER } from './helpers';

const now = new Date('2026-09-14T09:00:00Z');
const DOC = '11111111-1111-4111-8111-111111111111';

function withProposal() {
  let log: EngineEvent[] = [];
  const add = (events: Array<Omit<EngineEvent, 'id' | 'tenantId' | 'matterId' | 'seq' | 'createdAt'>>) => {
    log = [...log, ...events.map((e, i) => ({ ...e, id: `e${log.length + i + 1}`, tenantId: TENANT, matterId: MATTER, seq: log.length + i + 1, createdAt: now.toISOString() }) as EngineEvent)];
    return project(TENANT, MATTER, log);
  };
  let state = add(decide(initialState(TENANT, MATTER), { type: 'enrol', actor: USER, requireProofOfFunds: false, requireExchangeAuthority: false, hasLender: false }, { now, levels: FIXTURE_LEVELS }).events);
  state = add([{ type: 'action_proposed', actor: 'system', payload: { action: 'client_update', subject: 'client_update:test', detail: { template: 'searches_ordered', context: {} }, dedupKey: 'test', decision: { kind: 'proposal', summary: 'CLIENT UPDATE\n\nTo: the client', sourceDocumentId: DOC, citations: [], options: ['approve', 'reject'] } }, sourceDocumentId: DOC } as never]);
  const d = Object.values(state.decisions).find((x) => x.kind === 'proposal' && x.status === 'pending')!;
  return { state, d };
}

test('files chosen and Open In Outlook go with the approval, the words as they were', () => {
  const { state, d } = withProposal();
  const { events } = decide(state, { type: 'resolve_decision', userId: USER, decisionEventId: d.eventId, option: 'approve', edited: { attach: [DOC, DOC], outlook: true } }, { now, levels: FIXTURE_LEVELS });
  const approved = events.find((e) => e.type === 'action_approved')!;
  const detail = (approved.payload as { detail: Record<string, unknown> }).detail;
  assert.deepEqual(detail.edited, { subject: null, body: null, attach: [DOC], outlook: true });
  assert.deepEqual(sendHowOf(detail), { attach: [DOC], outlook: true });
});

test('a plain approval carries nothing extra', () => {
  const { state, d } = withProposal();
  const { events } = decide(state, { type: 'resolve_decision', userId: USER, decisionEventId: d.eventId, option: 'approve' }, { now, levels: FIXTURE_LEVELS });
  const detail = (events.find((e) => e.type === 'action_approved')!.payload as { detail: Record<string, unknown> }).detail;
  assert.equal(detail.edited, undefined);
  assert.equal(sendHowOf(detail), null);
});

test('the choice is there for the one send it was made for, and gone after', async () => {
  assert.equal(sendHow(), undefined);
  const seen = await withSendHow({ tenantId: TENANT, attach: [DOC], outlook: true }, async () => {
    await new Promise((r) => setTimeout(r, 5));
    return sendHow();
  });
  assert.deepEqual(seen, { tenantId: TENANT, attach: [DOC], outlook: true });
  assert.equal(sendHow(), undefined);
});

test('a note reply carries its own choice (sendHow on the message)', () => {
  assert.deepEqual(sendHowOf({ sendHow: { attach: [DOC], outlook: false } }), { attach: [DOC], outlook: false });
  assert.equal(sendHowOf({ edited: { subject: 'x', body: 'y' } }), null);
});
