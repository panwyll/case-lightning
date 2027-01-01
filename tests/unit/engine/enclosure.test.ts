import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimsEnclosure } from '@/lib/enclosure';
import { SCENARIOS } from '@/lib/server/engine/case-scenarios';

test('a letter that says something comes with it is known for one', () => {
  for (const t of ['We enclose the draft deed and plan.', 'I enclose the cancellation form for your information.', 'Please find attached the lease.', 'Please complete and sign the enclosed deed.', 'We act for the landlord and enclose the draft lease.', 'The transfer is attached.', "I've attached the plan."]) assert.equal(claimsEnclosure(t), true, t);
});
test('asking for a document, or land that is enclosed, is not an enclosure', () => {
  for (const t of ['Please attach the plan when you reply.', 'Could you enclose a copy?', 'They have used and enclosed the land for 12 years.', 'How was the land enclosed?', 'The enclosed land is at the rear.', 'The garage is attached to the house.', 'Please send us the draft lease.']) assert.equal(claimsEnclosure(t), false, t);
});
test('the scenario letters that enclose something are these, and the form asks for the file', () => {
  const bad: string[] = [];
  for (const [id, sc] of Object.entries(SCENARIOS)) for (const list of Object.values((sc as { steps: Record<string, Array<{ kind: string; label: string; sentence?: string }>> }).steps)) for (const x of list ?? []) if (x.kind === 'message' && claimsEnclosure(x.sentence ?? '')) bad.push(`${id}: ${x.label}`);
  assert.deepEqual(bad.sort(), ['abortive_costs: Send The Bill And Say What Is Returned', 'contents_dispute: Send The Amended List', 'developer_client: Send The Standard Pack', 'permitted_development: Send What We Have', 'plot_finished: Serve Notice That The Plot Is Finished', 'register_new_charge: Tell The Lender', 'sale_of_part: Ask The Lender To Release It', 'unpaid_transfer: Ask For A Declaration Of Solvency']);
});
