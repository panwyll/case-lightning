/**
 * Sends previewed before they go (engine/send-preview.ts, docs/spec/ui.md): a send carrying a form or a document says what
 * goes with it; a plain message does not open a preview.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, type MatterState } from '../../../lib/server/engine/types';
import { sendPlan, sendsFormOrDocument } from '../../../lib/server/engine/send-preview';
import { TENANT, MATTER } from './helpers';

const withProposal = (action: string, detail: Record<string, unknown>): MatterState => {
  const s = initialState(TENANT, MATTER);
  s.proposals['evt-1'] = { eventId: 'evt-1', action, detail, status: 'pending', proposedAt: '2026-10-01T10:00:00Z', dedupKey: 'k' } as never;
  return s;
};

test('the proof-of-funds form, the ID check, a signing pack and attached files are previewed; a plain update is not', () => {
  assert.deepEqual(sendPlan(withProposal('client_update', { kind: 'proof_of_funds_request' }), { decision: 'evt-1' })?.items.map((i) => i.kind), ['form']);
  assert.deepEqual(sendPlan(withProposal('client_update', { kind: 'id_check_request', provider: 'thirdfort' }), { decision: 'evt-1' })?.items.map((i) => i.kind), ['external']);
  assert.deepEqual(sendPlan(withProposal('client_update', { kind: 'signing_pack', documents: ['contract', 'transfer'] }), { decision: 'evt-1' })?.items.map((i) => i.kind === 'deed' && i.deed), ['contract', 'transfer']);
  assert.deepEqual(sendPlan(withProposal('client_update', { template: 'file_copy', attachFileIds: ['d1'], attachFileNames: ['Local search.pdf'] }), { decision: 'evt-1' })?.items, [{ kind: 'document', label: 'Local search.pdf', documentId: 'd1', fileName: 'Local search.pdf' }]);
  assert.equal(sendPlan(withProposal('client_update', { template: 'completion_statement', attachDocumentId: 'cs1' }), { decision: 'evt-1' })?.items[0].kind, 'client_copy');
  assert.equal(sendPlan(withProposal('client_update', { template: 'property_forms_request' }), { decision: 'evt-1' }), null);
  assert.equal(sendPlan(withProposal('chase', { template: 'chase_search', recipientRole: 'search_provider' }), { decision: 'evt-1' }), null);
  assert.equal(sendsFormOrDocument('client_update', { kind: 'proof_of_funds_request' }), true);
  assert.equal(sendsFormOrDocument('acknowledgement', { recipientRole: 'client' }), false);
});

test('steps: the proof-of-funds form, the report on title and a held-back send preview; recording steps do not', () => {
  const s = withProposal('client_update', { kind: 'signing_pack', documents: ['transfer'] });
  assert.equal(sendPlan(s, { step: 'proof_of_funds_request' })?.items[0].kind, 'form');
  assert.equal(sendPlan(s, { step: 'proof_of_funds_followup' })?.detail.followUpOf != null, true);
  assert.equal(sendPlan(s, { step: 'report_on_title_send' })?.action, 'report_on_title');
  assert.equal(sendPlan(s, { step: 'resend:evt-1' })?.items[0].kind, 'deed');
  assert.equal(sendPlan(s, { step: 'final_bill' }), null);
  assert.equal(sendPlan(s, { step: 'ap1' }), null);
});

test('a deed already signed does not go again, and an approved proposal is no longer previewed', () => {
  const s = withProposal('client_update', { kind: 'signing_pack', documents: ['contract', 'transfer'] });
  s.deeds.transferDeedAt = '2026-10-02T10:00:00Z';
  assert.deepEqual(sendPlan(s, { decision: 'evt-1' })?.items.map((i) => i.label), ['Contract']);
  (s.proposals['evt-1'] as { status: string }).status = 'approved';
  assert.equal(sendPlan(s, { decision: 'evt-1' }), null);
});
