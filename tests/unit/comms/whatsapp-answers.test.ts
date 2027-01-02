/**
 * WhatsApp (docs/whatsapp.md): what CONVEYi answers a client itself, what goes to their fee earner, and what the firm's
 * own people are told urgently.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIntent, answerClient, type AnswerContext } from '../../../lib/server/comms/client-answers';
import { urgentAlerts, workingDaysUntil, composeSummary, summaryDue } from '../../../lib/server/comms/staff-whatsapp';
import { clientPortalView } from '../../../lib/server/engine/client-portal';
import { caseBrief, clientStatusAnswer } from '../../../lib/server/engine/brief';
import { harness, TENANT, MATTER, USER } from '../engine/helpers';

test('plain questions are recognised; advice, meaning, money, documents\' contents and problems go to a person', () => {
  const plain: Array<[string, string]> = [
    ['Hi, any update?', 'status'],
    ['Where are we with everything?', 'status'],
    ['How long do searches usually take?', 'timing'],
    ['When will we exchange, where are we at?', 'timing'],
    ['Do you need anything from me?', 'waiting_on_me'],
    ['Is there anything I need to do?', 'waiting_on_me'],
    ['Can you send me a copy of the report again please', 'files'],
    ['Where can I find the completion statement?', 'files'],
  ];
  for (const [text, want] of plain) assert.equal(clientIntent(text), want, text);
  const person = [
    'Should we go ahead given the survey?',
    'What does the restrictive covenant mean for us?',
    'Is it normal for the report to say that?',
    'Can you check the contract you sent is right?',
    'How much is the stamp duty?',
    'We are worried about the boundary',
    'I want to make a complaint',
    'Can we pull out?',
    'Our bank details have changed',
    'Send me the contract and tell me what clause 4 means',
    'Thanks!',
  ];
  for (const text of person) assert.equal(clientIntent(text), null, text);
});

async function caseWithTasks() {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: ['LLC1'], requireProofOfFunds: true, requireExchangeAuthority: false });
  await h.svc.requestIdCheck(TENANT, MATTER, USER);
  await h.svc.requestProofOfFunds(TENANT, MATTER, USER);
  return h;
}

function ctx(state: Parameters<typeof clientPortalView>[0], now: Date, extra: Partial<AnswerContext> = {}): AnswerContext {
  const status = clientStatusAnswer(caseBrief(state, now), now);
  return { view: clientPortalView(state, now), firstName: 'Lena', feeEarner: 'Peter Anwyll', portalUrl: 'https://example.test/portal/abc', documents: [], quietReason: status.canAnswer ? null : status.reason, now, ...extra };
}

test('what is waiting on them: their portal\'s to-do list, with the portal link, and never an issue', async () => {
  const h = await caseWithTasks();
  const now = h.ports.now();
  const reply = answerClient('waiting_on_me', ctx(await h.svc.getState(TENANT, MATTER), now))!;
  assert.match(reply, /Hi Lena/);
  assert.match(reply, /Identity Check/);
  assert.match(reply, /Proof Of Funds/);
  assert.match(reply, /portal\/abc/);
  assert.match(reply, /automated reply/);
  assert.doesNotMatch(reply, /will reply/);
});

test('where things are and how long: typical times, never a promised exchange date', async () => {
  const h = await caseWithTasks();
  const now = h.ports.now();
  const state = await h.svc.getState(TENANT, MATTER);
  const status = answerClient('status', ctx(state, now))!;
  assert.match(status, /stage/);
  const timing = answerClient('timing', ctx(state, now))!;
  assert.match(timing, /usually|typical/i);
  assert.match(timing, /estimates/);
  assert.doesNotMatch(timing, /you will exchange on|completion is on/i);
});

test('an issue that holds the case: status and timings go to a person; the to-do list still answers', async () => {
  const h = await caseWithTasks();
  await h.svc.run(TENANT, MATTER, { type: 'raise_issue', actor: USER, kind: 'title_defect', title: 'Restriction in the register', gate: 'exchange' });
  const now = h.ports.now();
  const c = ctx(await h.svc.getState(TENANT, MATTER), now);
  assert.ok(c.quietReason, 'the case reads as one a person should explain');
  assert.equal(answerClient('status', c), null);
  assert.equal(answerClient('timing', c), null);
  const todo = answerClient('waiting_on_me', c)!;
  assert.doesNotMatch(todo, /Restriction/);
});

test('files: only what was sent to them, pointed to on the portal; nothing sent yet goes to a person', async () => {
  const h = await caseWithTasks();
  const now = h.ports.now();
  const state = await h.svc.getState(TENANT, MATTER);
  assert.equal(answerClient('files', ctx(state, now)), null);
  const reply = answerClient('files', ctx(state, now, { documents: [{ id: 'd1', name: 'Report on title.pdf', at: '2026-11-20T10:00:00Z', from: 'us' }, { id: 'd2', name: 'Their passport.jpg', at: '2026-11-01T10:00:00Z', from: 'you' }] }))!;
  assert.match(reply, /Report on title\.pdf/);
  assert.doesNotMatch(reply, /passport/, 'only what we sent them');
  assert.match(reply, /portal\/abc/);
});

test('urgent alerts: a Critical reason once by its key; an issue holding exchange within 5 working days', async () => {
  const h = await caseWithTasks();
  const now = h.ports.now();
  const raised = await h.svc.run(TENANT, MATTER, { type: 'raise_issue', actor: USER, kind: 'unknown_correspondent', title: 'Possible fraud: email from someone new', gate: 'none', severity: 'critical' });
  const alerts = urgentAlerts({ matterId: MATTER, matterRef: 'CL-2409', address: '2 Castle Hill, Knaresborough', events: raised.events, state: raised.state, now });
  const fraud = alerts.filter((a) => a.key.startsWith('serious:'));
  assert.equal(fraud.length, 1, JSON.stringify(alerts));
  assert.match(fraud[0].caseLabel, /CL-2409, 2 Castle Hill/);
  assert.match(fraud[0].headline, /Possible fraud/);
  // A changed-bank-details hold makes the case Critical: told by its health reason.
  const held = await h.svc.recordBankDetails(TENANT, MATTER, { actor: USER, payeeKind: 'client', payeeRef: 'Lena', details: { sortCode: '401276', accountNumber: '99812345', accountName: 'Lena K', firmName: null }, sourceChannel: 'email', sourceDocumentId: null, note: 'test' });
  const hold = urgentAlerts({ matterId: MATTER, matterRef: 'CL-2409', address: null, events: held.events, state: held.state, now }).filter((a) => a.key.startsWith('critical:'));
  assert.ok(hold.length >= 1, 'a payment hold reads Critical');
  assert.match(hold[0].headline, /Critical/);
  assert.equal(new Set(alerts.map((a) => a.key)).size, alerts.length, 'keys are distinct, so each is told once');

  const exchange = new Date(now.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
  const state = { ...raised.state, targetExchangeDate: exchange };
  const gated = await h.svc.run(TENANT, MATTER, { type: 'raise_issue', actor: USER, kind: 'title_defect', title: 'Missing consent from the management company', gate: 'exchange' });
  const atRisk = urgentAlerts({ matterId: MATTER, matterRef: 'CL-2409', address: null, events: gated.events, state: { ...gated.state, targetExchangeDate: exchange }, now }).filter((a) => a.key.startsWith('at_risk:'));
  assert.equal(atRisk.length, 1);
  assert.match(atRisk[0].headline, /exchange is at risk: Missing consent/);
  const far = urgentAlerts({ matterId: MATTER, matterRef: null, address: null, events: gated.events, state: { ...state, targetExchangeDate: new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10) }, now }).filter((a) => a.key.startsWith('at_risk:'));
  assert.equal(far.length, 0, 'a month away is not urgent');
});

test('working days and when the summary is due', () => {
  const fri = new Date('2026-12-04T10:00:00Z');
  assert.equal(workingDaysUntil('2026-12-07', fri), 1, 'Friday to Monday is one working day');
  assert.equal(workingDaysUntil('2026-12-03', fri), -1);
  assert.equal(summaryDue('daily', fri), true);
  assert.equal(summaryDue('weekly', fri), false);
  assert.equal(summaryDue('weekly', new Date('2026-12-07T08:00:00Z')), true);
  assert.equal(summaryDue('daily', new Date('2026-12-05T08:00:00Z')), false, 'not on a Saturday');
  assert.equal(summaryDue('off', fri), false);
});

test('the summary: counts by band, the most at risk, and the period\'s completions', () => {
  const now = new Date('2026-12-07T08:00:00Z');
  const row = (band: 'critical' | 'delayed' | 'normal', ref: string, extra: Record<string, string | null> = {}) => ({ matterRef: ref, propertyAddress: `${ref} Street, Leeds`, health: { band, headline: `${band} reason`, why: [], suggested: null, reasonCount: 1, counts: { waiting: 0, chasesDue: 0, blockingIssues: 0, openIssues: 0, decisions: 0, deadlines: 0 }, pace: {} as never }, completedAt: null, openedAt: '2026-10-01T00:00:00Z', targetCompletionDate: null, targetExchangeDate: null, ...extra });
  const text = composeSummary({ firstName: 'Pete', cadence: 'weekly', now, rows: [row('critical', 'CL-1'), row('delayed', 'CL-2'), row('normal', 'CL-3'), row('normal', 'CL-4', { completedAt: '2026-12-03T12:00:00Z' }), row('normal', 'CL-5', { openedAt: '2026-12-05T09:00:00Z' }), row('critical', 'CL-6', { endedAt: '2026-11-01T00:00:00Z' })] as never });
  assert.match(text, /Good morning Pete/);
  assert.match(text, /4 live cases: 1 Critical, 0 Blocked, 1 Delayed/);
  assert.doesNotMatch(text, /CL-6/, 'an abandoned case is not live or at risk');
  assert.match(text, /This past week: 1 completed, 1 new instruction/);
  assert.match(text, /• CL-1, CL-1 Street: critical reason/);
  assert.ok(text.indexOf('CL-1,') < text.indexOf('CL-2,'), 'worst first');
});

test('who counts as the case\'s client: the exact number, however it is written; nine digits in common is not enough', async () => {
  const { sameClientNumber } = await import('../../../lib/server/comms/whatsapp-firm');
  assert.equal(sameClientNumber(['07534 828816'], '447534828816'), true);
  assert.equal(sameClientNumber(['+44 7534 828816'], '447534828816'), true);
  assert.equal(sameClientNumber(['07534 828816'], '447634828816'), false, 'a different number sharing the last digits');
  assert.equal(sameClientNumber(['07534 828816'], '17534828816'), false, 'the same digits in another country');
  assert.equal(sameClientNumber([], '447534828816'), false);
});

test('a staff number is proved by CONFIRM and its code, sent from that phone', async () => {
  const { confirmCodeIn } = await import('../../../lib/server/comms/staff-whatsapp');
  assert.equal(confirmCodeIn('CONFIRM 123456'), '123456');
  assert.equal(confirmCodeIn('confirm: 004321 thanks'), '004321');
  assert.equal(confirmCodeIn('123456'), null, 'the code alone is not enough');
  assert.equal(confirmCodeIn('CONFIRM 12345'), null);
  assert.equal(confirmCodeIn(null), null);
});

test('labels read as words in a sentence, not Title Case', async () => {
  const h = await caseWithTasks();
  const now = h.ports.now();
  const reply = answerClient('status', ctx(await h.svc.getState(TENANT, MATTER), now))!;
  assert.doesNotMatch(reply, /Your [A-Z][a-z]+ purchase|[a-z] [A-Z][a-z]+ (Check|Of|Title)/, reply);
});

test('the portal link and when we chase next are answered by the line itself', async () => {
  assert.equal(clientIntent('Can you send me the portal link?'), 'portal');
  assert.equal(clientIntent('How do I log in?'), 'portal');
  assert.equal(clientIntent('When will you chase the seller\'s solicitor?'), 'chasing');
  assert.equal(clientIntent('Have you chased the searches?'), 'chasing');
  const h = await caseWithTasks();
  const now = h.ports.now();
  const state = await h.svc.getState(TENANT, MATTER);
  const portal = answerClient('portal', ctx(state, now))!;
  assert.match(portal, /portal\/abc/);
  assert.match(portal, /automated reply/);
  const chase = answerClient('chasing', ctx(state, now, { chasing: [{ who: "the seller's solicitor", what: 'Replies to our enquiries', next: '2099-03-02', chasesSent: 2 }] }))!;
  assert.match(chase, /Replies to our enquiries, from the seller's solicitor: we chase on 2 March/);
  assert.match(chase, /chased 2 times/);
  assert.match(answerClient('chasing', ctx(state, now, { chasing: [] }))!, /not waiting for a response/);
});
