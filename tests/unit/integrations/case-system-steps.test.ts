/**
 * The steps a firm's case system has tasks for (engine/case-system-steps.ts): every row the Tasks list can ask for is
 * mapped or said to be CONVEYi's own, a firm's own wording reads as the right step, and work done in the case system
 * (InfoTrack inside InTouch included) shows on the case.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CASE_SYSTEM_STEPS, NOT_IN_CASE_SYSTEMS, tickedWaits } from '../../../lib/server/engine/case-system-steps';
import { EVENT_TYPES, WAIT_KEYS, type MatterState } from '../../../lib/server/engine/types';
import { stepByName, tasksForStep, TASK_STEPS } from '../../../lib/server/integrations/intouch/task-steps';
import { applyTicks, tickOff, type TickStore } from '../../../lib/server/integrations/task-ticks';
import { approvedMap } from '../../../lib/server/integrations/task-map';
import { paperNamed } from '../../../lib/server/engine/papers';
import { dueSteps } from '../../../lib/server/engine/due';
import { dueActions, DEFAULT_SLA } from '../../../lib/server/engine/sla';
import { matterWork } from '../../../lib/server/engine/work';
import { harness, TENANT, MATTER, USER } from '../engine/helpers';

test('every row the Tasks list can ask for is a step a case system can tick, or is said not to be', () => {
  const src = readFileSync('lib/server/engine/due.ts', 'utf8');
  const keys = [...new Set([...src.matchAll(/key: ['`]([a-z0-9_]+)/g)].map((m) => m[1]))];
  assert.ok(keys.length > 45, `read ${keys.length}`);
  const mapped = new Set(CASE_SYSTEM_STEPS.flatMap((s) => (s.due ?? []).map((d) => d.split(':')[0])));
  assert.deepEqual(keys.filter((k) => !mapped.has(k) && !NOT_IN_CASE_SYSTEMS[k]), []);
});

test('every event and wait a step names exists', () => {
  const ev = new Set<string>(EVENT_TYPES), waits = new Set<string>(WAIT_KEYS);
  assert.deepEqual(CASE_SYSTEM_STEPS.flatMap((s) => s.events).filter((e) => !ev.has(e.split(':')[0])), []);
  assert.deepEqual(CASE_SYSTEM_STEPS.flatMap((s) => s.waits ?? []).filter((w) => !waits.has(w.split(':')[0])), []);
});

const NAMES: Array<[string, string | null]> = [
  ['Client care letter signed', 'client_care'], ['ID & AML checks', 'id_check'], ['Source of funds verified', 'source_of_funds'], ['TA6 and TA10 received', 'property_forms'],
  ['Order official copies', 'official_copies'], ['Order searches', 'searches_ordered'], ['Order drainage search', 'searches_ordered'], ['Search results reviewed', 'searches_back'], ['Title checked', 'title'],
  ['LPE1 received', 'management_pack'], ['Draft contract pack received', 'contract_received'], ['Contract pack sent to buyer', 'contract_pack'], ['Raise enquiries', 'enquiries_raised'], ['Enquiries answered', 'enquiries_answered'],
  ["Reply to buyer's enquiries", 'enquiry_replies_sent'], ['Mortgage offer received', 'mortgage_offer'], ['Approve contract', 'contract_approved'], ['Report on title sent to client', 'report_on_title'], ['Signed contract received', 'contract_signed'],
  ['Mortgage deed signed and witnessed', 'mortgage_deed'], ['TR1 signed', 'transfer_signed'], ['Declaration of trust', 'trust_deed'], ['Deposit received', 'deposit'], ['Authority to exchange', 'exchange_authority'], ['Exchange contracts', 'exchanged'], ['Ready to exchange', null],
  ['Draft TR1', 'draft_transfer'], ['TR1 approved', 'transfer_approved'], ['TA13 received', 'completion_information'], ['Redemption statement received', 'redemption_figure'], ['Buildings insurance', 'insurance'],
  ['Order K16', 'bankruptcy_search'], ['Bankruptcy search result', 'bankruptcy_result'], ['Order OS1', 'priority_search'], ['Pre-completion searches', 'priority_search'], ['OS1 result received', 'priority_result'],
  ['Certificate of title', 'certificate_of_title'], ['Completion statement', 'completion_statement'], ['Mortgage advance received', 'funds_in'], ['Send completion monies', 'completion_payment'], ['Completion', 'completed'], ['Completion date agreed', null],
  ['Redeem mortgage', 'redeemed'], ['Pay estate agents commission', 'agent_paid'], ['Final bill', 'final_bill'], ['Submit SDLT return', 'sdlt'], ['SDLT5 - InfoTrack', 'sdlt'], ['Pay stamp duty', 'sdlt_paid'], ['DS1 received', 'discharge'],
  ['Send Client Care Letter', 'client_care_sent'], ['Client care letter sent and returned signed', 'client_care'], ['Request Redemption Statement', 'redemption_requested'], ['Redemption statement in', 'redemption_figure'], ['Send TA6 and TA10', 'property_forms_requested'], ['TA6 and TA10 Back', 'property_forms'],
  ['Send ID link', 'id_check_requested'], ['Request source of funds', 'source_of_funds_requested'], ['Request LPE1', 'management_pack_requested'], ['Request draft contract pack', 'contract_requested'],
  ['Serve notice of transfer', 'notice_of_transfer'], ['Submit AP1', 'registration_submitted'], ['Registration completed', 'registration_done'], ['Close file', 'file_closed'], ['Client onboarding', null], ['Diary call with client', null],
];
test("a firm's own task names read as the right step", () => {
  assert.deepEqual(NAMES.map(([n]) => [n, stepByName(n)?.key ?? null]).filter(([n, k]) => NAMES.find(([x]) => x === n)![1] !== k), []);
});

const store = () => { const seen = new Set<string>(); const s: TickStore = { seen: async (id) => seen.has(id), markSeen: async (id) => { seen.add(id); }, forget: async (id) => { seen.delete(id); } }; return { seen, s }; };
const MAP = approvedMap(Object.fromEntries(NAMES.map(([n, k]) => [n, k ?? 'none'])), 'Pat');
async function live(h = harness()) {
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: true, requiredSearches: ['CON29', 'DRAINAGE_WATER'] });
  const st = store();
  const tick = (...names: string[]) => applyTicks({ engine: h.svc, systemUserId: USER, source: 'InTouch', store: st.s, log: () => {} }, TENANT, MATTER, names.map((n) => ({ id: n, name: n, completed: true })), MAP);
  return { h, st, tick, state: () => h.svc.getState(TENANT, MATTER) };
}

test('K16 and OS1 ordered through InfoTrack in InTouch: recorded as ordered there, and never asked for again', async () => {
  const c = await live();
  await c.tick('Order K16', 'Order OS1');
  const s = await c.state();
  assert.equal(s.preCompletion.ordered?.k16?.via, 'case_system');
  assert.equal(s.preCompletion.ordered?.os1?.via, 'case_system');
  assert.equal(Object.keys(s.caseTicks ?? {}).length, 0, 'done here now: nothing left to say');
});

test('pre-completion searches as one task are both searches', async () => {
  const c = await live();
  await c.tick('Pre-completion searches');
  const s = await c.state();
  assert.ok(s.preCompletion.ordered?.k16 && s.preCompletion.ordered?.os1);
});

test('searches ticked before the case reaches them are not ordered a second time when it does', async () => {
  const c = await live();
  await c.tick('Order searches');
  const s = await c.state();
  assert.equal(Object.values(s.caseTicks ?? {})[0]?.step ?? 'recorded', s.searches.CON29 ? 'recorded' : 'searches_ordered');
});

test('what the case waits for and InTouch says is in: a task to file it, and no chase', async () => {
  const c = await live();
  await c.h.svc.run(TENANT, MATTER, { type: 'request_id_check', actor: USER, provider: 'thirdfort', reference: null });
  const late = new Date(Date.now() + 40 * 86_400_000);
  const chases = (s: MatterState) => dueActions(s, late, DEFAULT_SLA).filter((a) => JSON.stringify(a).includes('id_check')).length;
  assert.ok(chases(await c.state()) > 0, 'chased until then');
  await c.tick('ID & AML checks');
  const s = await c.state();
  assert.equal(chases(s), 0);
  assert.equal(s.idCheck.status, 'requested', 'a tick is never the check');
  assert.ok(dueSteps(s, new Date()).some((d) => d.key === 'arrived:id_check:'));
  const work = matterWork(s, new Date());
  const row = work.items.find((w) => w.ref?.id === 'arrived:id_check:');
  assert.equal(row?.ticked?.source, 'InTouch');
  assert.ok(!work.items.some((w) => w.ref?.id !== 'arrived:id_check:' && w.ref?.type === 'wait' && String(w.ref.id).startsWith('id_check')), 'not also a wait');
});

test('unticked in InTouch: taken off the case, and read again if ticked again', async () => {
  const c = await live();
  await c.h.svc.run(TENANT, MATTER, { type: 'request_id_check', actor: USER, provider: 'thirdfort', reference: null });
  await c.tick('ID & AML checks');
  await applyTicks({ engine: c.h.svc, systemUserId: USER, source: 'InTouch', store: c.st.s, log: () => {} }, TENANT, MATTER, [{ id: 'ID & AML checks', name: 'ID & AML checks', completed: false }], MAP);
  assert.equal(tickedWaits(await c.state()).length, 0);
  await c.tick('ID & AML checks');
  assert.equal(tickedWaits(await c.state()).length, 1);
});

test('a ticked task nobody has mapped is still on the case', async () => {
  const c = await live();
  await c.tick('Diary call with client');
  const e = (await c.h.store.listEvents(TENANT, MATTER)).find((x) => x.type === 'case_tasks_ticked');
  assert.match(JSON.stringify(e?.payload), /Diary call with client/);
});

test('one task for all the searches waits for the last; a task for one search does not', async () => {
  const s = { requiredSearches: ['CON29', 'DRAINAGE_WATER'], searches: { DRAINAGE_WATER: { status: 'cleared' }, CON29: { status: 'ordered' } } } as never as MatterState;
  const ev = [{ id: 'e1', type: 'search_cleared', payload: { searchType: 'DRAINAGE_WATER' } }] as never;
  const go = async (map: Record<string, string>, names: string[]) => {
    const done: string[] = [], noted: string[] = [];
    await tickOff({ tasks: async () => names.map((n) => ({ id: n, name: n, completed: false })), complete: async (id) => { done.push(id); }, done: async (id) => { noted.push(id); }, source: 'InTouch', log: () => {} }, s, ev, map);
    return { done, noted };
  };
  assert.deepEqual(await go(approvedMap({ 'Search results reviewed': 'searches_back' }, 'Pat'), ['Search results reviewed']), { done: [], noted: [] }, 'looked at again when the last is in');
  const two = ['Local search result reviewed', 'Drainage search result reviewed'];
  assert.deepEqual((await go(approvedMap(Object.fromEntries(two.map((n) => [n, 'searches_back'])), 'Pat'), two)).done, ['Drainage search result reviewed']);
  assert.equal(tasksForStep(TASK_STEPS.find((x) => x.key === 'searches_back')!, two.map((n) => ({ id: n, name: n, completed: false })), approvedMap(Object.fromEntries(two.map((n) => [n, 'searches_back'])), 'Pat')).length, 2);
});

test('papers InfoTrack and lenders put in the folder are named for what they are', () => {
  const P: Array<[string, string | null]> = [['K16_Result_12345.pdf', 'K16'], ['Official Search OS1R.pdf', 'OS1'], ['OS1 application form.pdf', null], ['SDLT5 Certificate.pdf', 'SDLT5'], ['Signed Mortgage Deed.pdf', 'SIGNED_MORTGAGE_DEED'], ['Mortgage deed for signature.pdf', 'MORTGAGE_DEED'], ['TR1 signed.pdf', 'SIGNED_TRANSFER'], ['draft-TR1.docx', 'DRAFT_TRANSFER'], ['Redemption Statement - Aldermore.pdf', 'REDEMPTION_STATEMENT'], ['Sewer indemnity insurance policy.pdf', null], ['Home Insurance Schedule.pdf', 'INSURANCE'], ['Contract (draft).pdf', null], ['Contract signed by both.pdf', 'SIGNED_CONTRACT'], ['DS1.pdf', 'DISCHARGE'], ['CON29DW.pdf', null]];
  assert.deepEqual(P.filter(([n, k]) => paperNamed(n) !== k).map(([n]) => [n, paperNamed(n)]), []);
});

test('a K16 lands in the folder with no order recorded: the order is, and its result is the step', async () => {
  const c = await live();
  const doc = await c.h.ports.documents.createGenerated({ tenantId: TENANT, matterId: MATTER, docType: 'K16', fileName: 'K16 result.pdf', content: '' });
  await c.h.svc.paperReceived(TENANT, MATTER, doc.id, 'K16');
  const s = await c.state();
  assert.ok(s.preCompletion.ordered?.k16);
  assert.ok(!s.preCompletion.bankruptcySearchAt, 'never recorded clear without a person');
});

test('a request already sent from the case system shows on its draft here, and asking is never read as having it back', async () => {
  const h = harness();
  h.ports.autoStartOnEnrol = true;
  await h.store.setLevel(TENANT, 'client_update', 'propose');
  const c = await live(h);
  const drafted = (x: MatterState) => matterWork(x, new Date()).items.filter((w) => w.what.startsWith('Send ID/AML check') || w.what.startsWith('Send client care'));
  const before = drafted(await c.state());
  await c.tick('Send ID link', 'Send Client Care Letter');
  const rows = drafted(await c.state());
  assert.ok(before.length && rows.length, JSON.stringify(before.map((w) => w.what)));
  assert.ok(rows.every((w) => w.ticked), JSON.stringify(rows.map((w) => [w.what, w.ticked])));
  assert.deepEqual(tickedWaits(await c.state()), []);
});

test('a check already done in the case system shows on the draft that would ask for it', async () => {
  const h = harness();
  h.ports.autoStartOnEnrol = true;
  await h.store.setLevel(TENANT, 'client_update', 'propose');
  const c = await live(h);
  await c.tick('ID & AML checks');
  const row = matterWork(await c.state(), new Date()).items.find((w) => w.what.startsWith('Send ID/AML check'));
  assert.equal(row?.ticked?.task, 'ID & AML checks');
});
