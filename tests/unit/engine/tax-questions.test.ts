/** The tax questions go to the client, who answers in their portal: a send, a chased wait, and the answers recording themselves. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER } from './helpers';
import { dueSteps } from '../../../lib/server/engine/due';
import { EXTERNAL } from '../../../lib/server/engine/types';

for (const [transactionType, kind, record] of [
  ['freehold_purchase', 'sdlt', { type: 'record_sdlt_facts', mainResidence: true, anyEverOwned: false }],
  ['freehold_sale', 'cgt', { type: 'record_cgt_facts', mainResidenceThroughout: true, ukResident: true }],
] as const) {
  test(`${kind}: send the questions, wait for the client, their answers close it`, async () => {
    const h = harness();
    await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType, hasLender: false, requiredSearches: [] } as never);
    let s = await h.svc.getState(TENANT, MATTER);
    assert.ok(dueSteps(s).some((d) => d.key === 'tax_questions'), 'the send is a task');
    await h.svc.requestTaxAnswers(TENANT, MATTER, USER);
    s = await h.svc.getState(TENANT, MATTER);
    assert.ok(!dueSteps(s).some((d) => d.key === 'tax_questions'), 'sent: no longer a task');
    assert.ok(s.waits.some((w) => w.key === 'tax_answers' && w.subject === kind && !w.closedAt), 'a wait on the client, chased');
    const sent = (h.ports.clientComms as unknown as { sent: Array<{ template: string }> }).sent.map((m) => m.template);
    assert.ok(sent.includes(kind === 'sdlt' ? 'tax_questions_request' : 'tax_questions_request_cgt'), 'the message went');
    await h.svc.run(TENANT, MATTER, { ...record, actor: EXTERNAL } as never);
    s = await h.svc.getState(TENANT, MATTER);
    assert.ok(s.waits.some((w) => w.key === 'tax_answers' && w.closedAt), 'answered in the portal: the wait closes');
  });
}
