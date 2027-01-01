/** The register of scenarios (case-scenarios.ts): each can be recorded where it says it can, and can be dealt with from its own steps. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_IDS, scenarioOf, scenarioProblem, scenarioSteps } from '../../../lib/server/engine/case-scenarios';
import { ISSUE_KIND_SPEC, type IssueStep } from '../../../lib/server/engine/issues';
import { decide, scenarioCase, type Command } from '../../../lib/server/engine/machine';
import { applyEvent } from '../../../lib/server/engine/projection';
import { userCommandSchema } from '../../../lib/server/engine/http';
import { messageProblem } from '../../../lib/server/comms/templates';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';

const USER = 'user:11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-10-03T10:00:00Z');
const base = { ...initialState('t', 'm'), enrolled: true, partyNames: ['Asha Patel', 'Ben Carter'], parties: 2, purchasePricePennies: 30_000_000, stage: 'pre_exchange' } as MatterState;
const TYPES: Array<[string, Partial<MatterState>]> = [
  ['leasehold purchase', { transactionType: 'leasehold_purchase', hasLender: true }], ['freehold purchase', { transactionType: 'freehold_purchase', hasLender: true }],
  ['leasehold sale', { transactionType: 'leasehold_sale', hasExistingMortgage: true }], ['remortgage', { transactionType: 'remortgage', hasLender: true, hasExistingMortgage: true, stage: 'pre_contract' }],
  ['transfer', { transactionType: 'transfer_of_equity', hasLender: false, stage: 'pre_contract' }],
  ['staircasing', { transactionType: 'deed_registration', deedJob: 'staircasing', hasLender: false, stage: 'pre_contract' }],
];
const exchanged = (s: MatterState) => ({ ...s, stage: 'pre_completion', exchange: { ...s.exchange, exchangedAt: '2026-09-20T10:00:00Z', completionDate: '2026-10-20' } }) as MatterState;
const completed = (s: MatterState) => ({ ...exchanged(s), stage: 'post_completion', completion: { ...s.completion, confirmedAt: '2026-10-01T10:00:00Z' } }) as MatterState;
const CASES: Array<[string, MatterState]> = TYPES.flatMap(([n, t]) => { const s = { ...base, ...t } as MatterState; return [[n, s], [`${n}, exchanged`, exchanged(s)], [`${n}, completed`, completed(s)]] as Array<[string, MatterState]>; });
const fold = (s: MatterState, c: Record<string, unknown>) => { let n = 0; return decide(s, { actor: USER, ...c } as unknown as Command, { now: NOW }).events.map((e) => ({ ...e, id: `e${++n}`, seq: n, tenantId: 't', matterId: 'm', createdAt: NOW.toISOString() }) as unknown as EngineEvent).reduce(applyEvent, s); };

test('every scenario is recorded on every case it says it applies to, and refused on the rest', () => {
  const bad: string[] = [];
  for (const id of SCENARIO_IDS) {
    let met = 0;
    for (const [name, s] of CASES) {
      const ok = !scenarioProblem(scenarioOf(id)!, scenarioCase(s));
      let after: MatterState | null = null;
      try { after = fold(s, { type: 'record_scenario', scenario: id, detail: 'Recorded in a test' }); } catch (e) { if (ok) bad.push(`${id} on ${name}: ${(e as Error).message}`); continue; }
      if (!ok) { bad.push(`${id} on ${name}: recorded though it does not apply`); continue; }
      met++;
      const i = Object.values(after.issues).find((x) => x.event === `sc:${id}`);
      if (!i) { bad.push(`${id} on ${name}: no issue`); continue; }
      if (i.gate === 'exchange' && (s.exchange.exchangedAt || /remortgage|transfer|staircasing/.test(name))) bad.push(`${id} on ${name}: holds an exchange that cannot happen`);
    }
    if (!met && !scenarioOf(id)!.retired) bad.push(`${id}: no case it can be recorded on`);
  }
  assert.deepEqual(bad, [], `\n${bad.join('\n')}`);
});

test('every step of every scenario works: outcomes the issue can take, commands a person can send, letters that read', () => {
  const bad: string[] = [];
  const COMMANDS = new Set((userCommandSchema as unknown as { options: Array<{ shape: { type: { value: string } } }> }).options.map((o) => o.shape.type.value));
  for (const id of SCENARIO_IDS) {
    const sc = scenarioOf(id)!;
    for (const side of sc.sides) {
      const steps = scenarioSteps(`sc:${id}`, side)!;
      const at = `${id} (${side})`;
      if (!sc.detail[side] && !sc.detail.any) bad.push(`${at}: says nothing`);
      if (!steps.length) { bad.push(`${at}: no steps`); continue; }
      if (new Set(steps.map((x) => x.id)).size !== steps.length) bad.push(`${at}: two steps share an id`);
      if (!steps.some((x) => x.kind === 'outcome' || (x.kind === 'action' && x.resolves))) bad.push(`${at}: nothing closes it`);
      for (const x of steps as IssueStep[]) {
        if (x.kind === 'outcome' && !ISSUE_KIND_SPEC[sc.kind].resolutions.includes(x.resolution)) bad.push(`${at}: "${x.label}" (${x.resolution}) is not an outcome of ${sc.kind}`);
        if (x.kind === 'action' && !COMMANDS.has(x.command)) bad.push(`${at}: "${x.label}" sends ${x.command}, which a person cannot send`);
        if (x.kind === 'message') {
          if (side === 'owner' && (x.to === 'seller_solicitor' || x.to === 'estate_agent')) bad.push(`${at}: "${x.label}" writes to another side there is none of`);
          if (side === 'seller' && x.to === 'lender' && /Report|content to (proceed|lend)/.test(x.sentence) && !['iva_dro', 'sale_of_part', 'ported_mortgage'].includes(id)) bad.push(`${at}: "${x.label}" reports to a lender a seller does not have`);
          if (!x.fixed && !/[.?]$/.test(x.sentence)) bad.push(`${at}: "${x.label}" does not end its letter`);
          if (!/\[amount\]/.test(x.sentence)) { const p = messageProblem({ subject: 'x', body: x.sentence.replace('{issue}', sc.title) }); if (p) bad.push(`${at}: "${x.label}": ${p}`); }
        }
      }
    }
  }
  assert.deepEqual(bad, [], `\n${bad.join('\n')}`);
});

test('a scenario already open is not raised twice', () => {
  const s = fold(CASES[0][1], { type: 'record_scenario', scenario: 'down_valuation', detail: 'Valued at £280,000' });
  assert.throws(() => fold(s, { type: 'record_scenario', scenario: 'down_valuation', detail: 'Again' }), /already on the case/);
});

test('a remortgage asks who lives there; a company buyer and a taxable sale get their clocks at completion', () => {
  const remo = fold({ ...base, transactionType: 'remortgage', hasLender: true, stage: 'pre_contract' } as MatterState, { type: 'set_target_dates', targetCompletionDate: '2026-11-20' });
  assert.ok(Object.values(remo.issues).some((i) => i.event === 'sc:owner_occupiers' && i.gate === 'completion'));
  const sale = completed({ ...base, transactionType: 'freehold_sale', cgtFacts: { mainResidenceThroughout: false, ukResident: true, recordedAt: '2026-09-01' } } as MatterState);
  const told = Object.values(fold(sale, { type: 'record_scenario', scenario: 'handler_away', detail: 'On leave' }).issues).find((i) => i.event === 'sc:cgt_sixty_days');
  assert.equal(told?.resolveBy, '2026-11-30');
});

test('a buyer who pulls out is replaced: what is the client\'s stays, what was the buyer\'s goes', () => {
  const sale = { ...base, transactionType: 'freehold_sale', contractPack: { sentAt: '2026-08-01' }, readiness: { contractApprovedAt: '2026-09-01', signedContractHeldAt: '2026-09-02' }, targetCompletionDate: '2026-11-01', title: { ...base.title, status: 'cleared' } } as MatterState;
  const s = fold(sale, { type: 'replace_buyer', buyerName: 'Chris Lee', pricePennies: 29_500_000 });
  assert.equal(s.stage, 'pre_contract');
  assert.equal(s.contractPack.sentAt, null);
  assert.equal(s.readiness.contractApprovedAt, null);
  assert.equal(s.purchasePricePennies, 29_500_000);
  assert.equal(s.title.status, 'cleared');
  assert.throws(() => fold(exchanged(sale), { type: 'replace_buyer', buyerName: 'Chris Lee' }), /bound/);
});

test('a closed file can be reopened, with a reason', () => {
  const shut = { ...completed({ ...base, transactionType: 'freehold_purchase' } as MatterState), closedAt: '2026-10-02T10:00:00Z' } as MatterState;
  assert.throws(() => fold(shut, { type: 'record_scenario', scenario: 'our_mistake', detail: 'x' }), /closed/);
  assert.equal(fold(shut, { type: 'reopen_case', reason: 'A late complaint' }).closedAt, null);
});

test('a deed on its own: the statement asks the client for the premium, and a job says what it is', async () => {
  const { buildCompletionStatement } = await import('../../../lib/server/engine/completion-statement');
  const fresh = initialState('t', 'm') as MatterState;
  assert.throws(() => fold(fresh, { type: 'enrol', transactionType: 'deed_registration', hasLender: false }), /which deed/);
  const s = fold(fresh, { type: 'enrol', transactionType: 'deed_registration', deedJob: 'lease_extension', hasLender: false, hasExistingMortgage: true, considerationPennies: 6_000_000 });
  const c = buildCompletionStatement({ state: s, side: 'owner', register: [], record: { propertyAddress: '1 Test Street', purchasePricePennies: null, buyerNames: ['Asha Patel'], sellerNames: [] } });
  assert.equal(c.balancePennies, -6_000_000);
  assert.match(c.text, /BALANCE REQUIRED FROM YOU/);
  assert.doesNotMatch(c.text, /incoming owner/);
  assert.ok(c.toConfirm.some((x) => /tax questions/.test(x)), 'a return is due at £40,000 or more');
  assert.equal(s.lenderConsent.status, 'not_started');
  // A job with no money and no lender's consent asks for neither.
  const a = fold(fresh, { type: 'enrol', transactionType: 'deed_registration', deedJob: 'assent', hasLender: false, hasExistingMortgage: true });
  assert.equal(a.lenderConsent.status, 'not_required');
});

test('every deed job has steps that close it and letters only to people it has', async () => {
  const { DEED_JOBS, DEED_JOB_IDS } = await import('../../../lib/server/engine/deed-jobs');
  const bad: string[] = [];
  for (const id of DEED_JOB_IDS) {
    const j = DEED_JOBS[id];
    if (!j.steps.some((x) => x.kind === 'outcome')) bad.push(`${id}: nothing closes it`);
    if (new Set(j.steps.map((x) => x.id)).size !== j.steps.length) bad.push(`${id}: two steps share an id`);
    for (const x of j.steps) {
      if (x.kind === 'message' && x.to === 'seller_solicitor' && !j.other) bad.push(`${id}: writes to another side there is none of`);
      if (x.kind === 'outcome' && !ISSUE_KIND_SPEC.document_missing.resolutions.includes(x.resolution)) bad.push(`${id}: "${x.label}" is not an outcome of its kind`);
    }
  }
  assert.deepEqual(bad, [], `\n${bad.join('\n')}`);
});

test('the management pack on our own sale raises what the seller owes and the works to come, once each', () => {
  const s = fold(initialState('t', 'm') as MatterState, { type: 'enrol', transactionType: 'leasehold_sale', hasLender: false });
  const pack = { type: 'management_pack_received', documentId: '00000000-0000-4000-8000-000000000001', facts: { arrearsPennies: 42_000, majorWorks: 'Roof renewal in 2027', flags: [], confidence: 0.9 } };
  const after = fold(s, pack);
  const events = Object.values(after.issues).map((i) => i.event);
  assert.ok(events.includes('sc:service_charge_arrears') && events.includes('sc:major_works'), String(events));
  assert.match(Object.values(after.issues).find((i) => i.event === 'sc:service_charge_arrears')!.detail ?? '', /£420/);
});

test('the browser is sent every scenario\'s and every deed job\'s own steps, not the general ones of its kind', async () => {
  const { issueCatalogueForForms } = await import('../../../lib/server/engine/spec');
  const { DEED_JOB_IDS, jobEvent } = await import('../../../lib/server/engine/deed-jobs');
  const { issueSteps } = await import('../../../lib/server/engine/issues');
  const cat = issueCatalogueForForms() as unknown as Record<string, Record<string, Array<{ id: string }>>>;
  const lists = { buyer: cat.eventSteps, seller: cat.sellerEventSteps, owner: cat.ownerEventSteps };
  const bad: string[] = [];
  for (const e of [...SCENARIO_IDS.map((id) => `sc:${id}`), ...DEED_JOB_IDS.map(jobEvent)]) for (const side of ['buyer', 'seller', 'owner'] as const) {
    const want = issueSteps('other', side, e).map((x) => x.id).join(), got = (lists[side]?.[e] ?? cat.eventSteps[e])?.map((x) => x.id).join(); // as IssuesPanel reads it
    if (got !== want) bad.push(`${e} (${side}): the screen shows ${got ?? 'the general steps'}`);
  }
  assert.deepEqual(bad, [], `\n${bad.slice(0, 20).join('\n')}`);
});
