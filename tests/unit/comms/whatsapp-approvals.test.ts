/**
 * Approving drafts on WhatsApp (lib/server/comms/staff-approvals.ts): the draft fits Meta's 1024 characters with the
 * case and who it goes to, the buttons carry what to do and which decision, only standard drafts go, and a tap comes
 * back from Meta's webhook with the button's id.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvableOnWhatsApp, draftButtons, draftText, parseDraftButton } from '../../../lib/server/comms/staff-approvals';
import { WhatsAppClient, parseWebhook } from '../../../lib/server/comms/whatsapp';

const ID = '7c2a9f1e-1b2c-4d3e-8f90-1234567890ab';

test('a draft reads as the case, who it is to, and the words, within 1024 characters', () => {
  const t = draftText({ caseLabel: 'CL-2501, 21 Ashgrove Road', preview: { kind: 'message', to: 'The client', subject: 'Your proof of funds', body: 'Hello Olivia,\n\nPlease complete the form.' }, link: 'https://x/d/1' });
  assert.equal(t, 'CL-2501, 21 Ashgrove Road\n*Draft to the client*: Your proof of funds\n\nHello Olivia,\n\nPlease complete the form.');
  const long = draftText({ caseLabel: 'CL-2501', preview: { kind: 'message', to: 'The client', subject: 'S', body: 'word '.repeat(400) }, link: 'https://x/d/1' });
  assert.ok(long.length <= 1024, `${long.length}`);
  assert.match(long, /…\n\nRead it all: https:\/\/x\/d\/1$/);
  const action = draftText({ caseLabel: 'CL-2501', preview: { kind: 'action', title: 'Ask the ID provider to run the check.', lines: ['It costs a fee.'] }, link: 'l' });
  assert.equal(action, 'CL-2501\n*Ask the ID provider to run the check*\n\nIt costs a fee.');
});

test('the buttons carry the decision; only well-formed ids are acted on', () => {
  const b = draftButtons(ID);
  assert.deepEqual(b.map((x) => x.title), ['Send', "Don't Send", 'Later']);
  assert.ok(b.every((x) => x.title.length <= 20 && x.id.length <= 256));
  assert.deepEqual(parseDraftButton(b[0].id), { op: 'ap', eventId: ID });
  assert.deepEqual(parseDraftButton(b[1].id), { op: 'rj', eventId: ID });
  assert.equal(parseDraftButton('cv:ap:not-a-uuid'), null);
  assert.equal(parseDraftButton(null), null);
});

test('only standard drafts: words a model wrote open to review instead', () => {
  assert.equal(approvableOnWhatsApp('proposal:client_update'), true);
  assert.equal(approvableOnWhatsApp('proposal:enquiry_draft'), false);
  assert.equal(approvableOnWhatsApp('proposal:survey_advice'), false);
  assert.equal(approvableOnWhatsApp('report_on_title'), false);
});

test('buttons go as an interactive message, and a tap comes back with its id', async () => {
  let sent: Record<string, any> | null = null;
  const c = new WhatsAppClient({ phoneNumberId: '555', accessToken: 't' } as never, async (_url, init) => { sent = JSON.parse(init.body ?? '{}'); return { status: 200, text: async () => '{"messages":[{"id":"wamid.1"}]}' }; });
  const r = await c.sendButtons('07700900123', 'Body', draftButtons(ID));
  assert.equal(r.messageId, 'wamid.1');
  assert.equal(sent!.type, 'interactive');
  assert.equal(sent!.interactive.type, 'button');
  assert.equal(sent!.interactive.action.buttons.length, 3);
  assert.deepEqual(sent!.interactive.action.buttons[0], { type: 'reply', reply: { id: `cv:ap:${ID}`, title: 'Send' } });
  const { messages } = parseWebhook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '555' }, messages: [{ from: '447700900501', id: 'b1', timestamp: '1', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: `cv:ap:${ID}`, title: 'Send' } } }] } }] }] });
  assert.equal(messages[0].buttonId, `cv:ap:${ID}`);
  assert.equal(messages[0].text, 'Send');
});
