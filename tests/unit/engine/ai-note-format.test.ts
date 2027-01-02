/** The email reader's answer format: small enough for the model to accept, and turned back into the engine's own commands. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod/v4';
import { AI_FORMATS, noteCommand } from '../../../lib/server/engine/ai';
import { documentAsked, missedByAi } from '../../../lib/server/engine/notes';

test('the note format has no branches per command: a union of commands was refused by the model as too large', () => {
  const json = JSON.stringify(z.toJSONSchema(Object.entries(AI_FORMATS).find(([k]) => /note/i.test(k))![1] as unknown as z.ZodType));
  assert.ok(json.length < 4000, `${json.length} characters`);
  assert.ok(!/anyOf|oneOf/.test(json));
});

test('a named command and its fields become the engine command', () => {
  assert.deepEqual(noteCommand('record_chain_consent', [{ name: 'given', value: 'true' }]), { type: 'record_chain_consent', given: true });
  assert.equal((noteCommand('record_price_change', [{ name: 'toPennies', value: '29,500,000' }, { name: 'reason', value: 'agreed' }]) as { toPennies: number }).toPennies, 29_500_000);
  assert.equal(noteCommand('client_decision_recorded', [{ name: 'decision', value: 'pursue' }], 'x'), null);
  assert.equal((noteCommand('client_decision_recorded', [{ name: 'subject', value: 'further_investigation' }, { name: 'decision', value: 'pursue' }], 'Client wants the specialist in') as { note: string }).note, 'Client wants the specialist in');
  assert.equal((noteCommand('ask_client', [{ name: 'request', value: '1. Insured' }]) as { asked: boolean }).asked, true);
  assert.equal(noteCommand('none', []), null);
});

test('sending a document is not asking for one', () => {
  assert.equal(documentAsked('I attach my council tax bill.'), null);
  assert.ok(documentAsked('Could you send me my survey?'));
});

test('a question the AI left out is added; one it read is not repeated', async () => {
  const input = { text: 'When is it safe to give notice on our flat?', kind: 'email', from: { address: 'a@b.c', name: 'A', relation: 'client' }, now: '2027-01-02T09:00:00Z' } as never;
  assert.equal((await missedByAi(input, [])).filter((d) => d.kind === 'question').length, 1);
  assert.equal((await missedByAi(input, [{ kind: 'question', summary: 'q', quote: 'When is it safe to give notice on our flat?', confidence: 1, command: null }] as never)).length, 0);
});
