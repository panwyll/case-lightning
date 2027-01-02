/**
 * No case stops by itself. A firm that works only from the Tasks list — doing what is on it and
 * nothing else — and outside parties who answer what they are asked must carry every kind of
 * case from instruction to a closed file. At every point the case has something moving it: a
 * task on the list (a decision, a due step, an issue of ours) or someone it is waiting on who is
 * being chased. A point where there is neither, and the file is not closed, is a stall: a step
 * that only moves when someone goes looking for a button in the flowchart.
 *
 * The conveyancer here never opens the case: every action it takes is one the Tasks list offers.
 */
import { computeSdlt } from '../../../lib/server/engine/sdlt';
import { chargeableConsideration } from '../../../lib/server/engine/sdlt-facts';
import { EW_CALENDAR, isWorkingDay } from '../../../lib/server/engine/working-days';
import { isPill } from '@/lib/pills';
import { matterWork } from '../../../lib/server/engine/work';
import { position } from '../../../lib/server/engine/money';
import { EngineService } from '../../../lib/server/engine/service';
import { MemoryEventStore } from '../../../lib/server/engine/store';
import { mockPorts } from '../../../lib/server/engine/mocks';
import { dueSteps } from '../../../lib/server/engine/due';
import { contractMismatches } from '../../../lib/server/engine/contract-terms';
import { stageBlockers } from '../../../lib/server/engine/machine';
import { ISSUE_KIND_SPEC, RESOLUTION_FIELDS } from '../../../lib/server/engine/issues';
import { SHAPE_SPEC } from '../../../lib/server/engine/shapes';
import { profileOf } from '../../../lib/server/engine/transactions';
import { DEED_JOBS, DEED_JOB_IDS } from '../../../lib/server/engine/deed-jobs';
import { taskContext } from '../../../lib/server/engine/context';
import { openIssues, openWaits, pendingDecisions, surfacedDecisions, type EngineEvent, type IssueState, type MatterState, type TransactionType } from '../../../lib/server/engine/types';
import * as F from '../../../lib/server/engine/scenarios/fixtures';
import { TENANT, MATTER, USER, SENIOR } from './helpers';
import { contractClear } from './helpers';

const PRICE = 30_000_000, ADVANCE = 22_500_000;

export type Case = { id: string; tt: TransactionType; enrol: Record<string, unknown>; flagged?: boolean };
export const CASES: Case[] = [
  { id: 'freehold purchase, mortgage', tt: 'freehold_purchase', enrol: { hasLender: true, requireProofOfFunds: false, requireExchangeAuthority: true, requiredSearches: ['LLC1', 'CON29'] } },
  { id: 'freehold purchase, cash', tt: 'freehold_purchase', enrol: { hasLender: false, requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: ['LLC1'] } },
  { id: 'joint freehold purchase, mortgage', tt: 'freehold_purchase', enrol: { hasLender: true, parties: 2, requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: ['LLC1'] } },
  { id: 'leasehold purchase, mortgage', tt: 'leasehold_purchase', enrol: { hasLender: true, requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: ['LLC1'] } },
  { id: 'freehold sale, existing mortgage', tt: 'freehold_sale', enrol: { hasLender: false, hasExistingMortgage: true, requireExchangeAuthority: false, requiredSearches: [] } },
  { id: 'freehold sale, no mortgage', tt: 'freehold_sale', enrol: { hasLender: false, hasExistingMortgage: false, requireExchangeAuthority: false, requiredSearches: [] } },
  { id: 'leasehold sale, existing mortgage', tt: 'leasehold_sale', enrol: { hasLender: false, hasExistingMortgage: true, requireExchangeAuthority: false, requiredSearches: [] } },
  { id: 'remortgage', tt: 'remortgage', enrol: { hasLender: true, hasExistingMortgage: true } },
  { id: 'transfer of equity', tt: 'transfer_of_equity', enrol: { hasLender: false, hasExistingMortgage: true, parties: 2, considerationPennies: 5_000_000 } },
  // Proof of funds on, and everything that can be flagged, flagged: the ID refers, a search is adverse, the title has a charge, the offer has special conditions.
  { id: 'freehold purchase, mortgage, proof of funds, everything flagged', tt: 'freehold_purchase', flagged: true, enrol: { hasLender: true, requireProofOfFunds: true, requireExchangeAuthority: true, requiredSearches: ['LLC1', 'CON29'] } },
  { id: 'leasehold purchase, mortgage, everything flagged', tt: 'leasehold_purchase', flagged: true, enrol: { hasLender: true, requireProofOfFunds: true, requireExchangeAuthority: false, requiredSearches: ['LLC1'] } },
  { id: 'freehold sale, everything flagged', tt: 'freehold_sale', flagged: true, enrol: { hasLender: false, hasExistingMortgage: true, requireExchangeAuthority: true, requiredSearches: [] } },
  { id: 'remortgage, everything flagged', tt: 'remortgage', flagged: true, enrol: { hasLender: true, hasExistingMortgage: true } },
  // Every case shape on the transaction it belongs to.
  ...(['company_buyer', 'buy_to_let', 'new_build', 'auction', 'lifetime_isa', 'help_to_buy_isa', 'second_charge', 'shared_ownership', 'unrepresented_counterparty', 'right_to_buy', 'flying_freehold', 'commonhold'] as const).map((shape) => ({ id: `freehold purchase, ${shape.replace(/_/g, ' ')}`, tt: 'freehold_purchase' as const, enrol: { hasLender: true, requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: ['LLC1'], shapes: [shape] } })),
  { id: 'transfer of equity with a new mortgage', tt: 'transfer_of_equity', enrol: { hasLender: true, hasExistingMortgage: true, parties: 2, considerationPennies: 5_000_000 } },
  { id: 'auction, sold at the hammer', tt: 'freehold_purchase', enrol: { hasLender: true, requireProofOfFunds: false, requireExchangeAuthority: false, requiredSearches: ['LLC1'], shapes: ['auction'], targetExchangeDate: null } },
  // A deed or registration on its own: every job, with and without money, a lender and a deed to sign.
  ...DEED_JOB_IDS.map((job) => ({ id: `deed: ${DEED_JOBS[job].label.toLowerCase()}`, tt: 'deed_registration' as const, enrol: { deedJob: job, hasLender: false, hasExistingMortgage: true, considerationPennies: DEED_JOBS[job].pays ? 6_000_000 : 0 } })),
  { id: 'lease extension, no mortgage, under £40,000', tt: 'deed_registration', enrol: { deedJob: 'lease_extension', hasLender: false, hasExistingMortgage: false, parties: 2, considerationPennies: 1_500_000 } },
  { id: 'transfer of equity, court order', tt: 'transfer_of_equity', enrol: { hasLender: false, hasExistingMortgage: true, parties: 2, considerationPennies: 0, shapes: ['court_order_transfer'] } },
];

/** What is moving the case now: tasks (ours) and waits (theirs, chased). */
export function movers(s: MatterState, now: Date) {
  return {
    decisions: surfacedDecisions(s).filter((d) => d.status === 'pending'),
    due: dueSteps(s, now),
    // Only what the Tasks list shows: an issue nobody can see is a stall, not a task.
    issues: (() => { const shown = new Set(matterWork(s, now).items.map((x) => x.ref?.type === 'issue' ? x.ref.id : null)); return openIssues(s).filter((i) => !ISSUE_KIND_SPEC[i.kind]?.context && shown.has(i.id)); })(),
    waits: openWaits(s),
  };
}

/**
 * The Tasks list must read right at every step (the walk-through, automated): no internal keys, ids or
 * template leftovers; the other side named as the other side (on a sale we are the seller's solicitor);
 * no exchange on a case that has none; nothing listed twice; chips in Title Case.
 */
/** Every due step the drives meet, and a case it came up on (each must have its action on the Tasks list). */
export const DUE_KEYS = new Map<string, string>();
const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/;
export function lintTasks(s: MatterState, now: Date, c: Case, events: EngineEvent[] = []): string[] {
  const out: string[] = [];
  const prof = profileOf(c.tt);
  const items = matterWork(s, now, { matterRef: 'TEST-001', propertyAddress: '1 Test Street, Testtown TE1 1ST' }).items;
  const seen = new Map<string, string[]>();
  for (const i of items) {
    const texts = [i.what, i.chip ?? '', i.unblocks ?? ''];
    for (const x of texts) {
      if (/undefined|\bnull\b|NaN|\[object|\{\{|\}\}/.test(x)) out.push(`"${x}" has a leftover (${i.id})`);
      if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(x)) out.push(`"${x}" shows an id (${i.id})`);
      const k = SNAKE.exec(x.replace(/\[[^\]]*\]/g, ''));
      if (k) out.push(`"${x}" shows the key "${k[0]}" (${i.id})`);
      if (prof.side === 'seller' && /seller's solicitor/i.test(x)) out.push(`on a sale "${x}" names the seller's solicitor (that is us) (${i.id})`);
      if (prof.side === 'buyer' && /buyer's solicitor/i.test(x) && !/chain|linked|onward|related/i.test(x)) out.push(`on a purchase "${x}" names the buyer's solicitor (that is us) (${i.id})`);
      if (prof.side === 'owner' && /(buyer|seller)'s solicitor/i.test(x) && c.tt !== 'transfer_of_equity' && c.tt !== 'deed_registration') out.push(`a ${c.tt.replace(/_/g, ' ')} has no other side, but "${x}" (${i.id})`);
      if (!prof.hasExchange && /\bexchang/i.test(x)) out.push(`a ${c.tt.replace(/_/g, ' ')} has no exchange, but "${x}" (${i.id})`);
    }
    if (i.chip && i.chip.split(/\s+/).some((w) => /^[a-z]/.test(w) && !['and', 'or', 'of', 'to', 'the', 'a', 'on', 'in', 'for', 'by', 'with'].includes(w))) out.push(`chip "${i.chip}" is not Title Case (${i.id})`);
    if (i.bucket !== 'waiting' && !isPill(i.chip)) out.push(`pill "${i.chip}" is not on the fixed list (${i.id})`);
    const key = `${i.bucket}|${i.what.toLowerCase()}`;
    seen.set(key, [...(seen.get(key) ?? []), i.id]);
  }
  for (const [k, ids] of seen) if (ids.length > 1) out.push(`listed ${ids.length} times: ${k} (${ids.join(', ')})`);
  for (const i of items) if (/\b[a-z][A-Z]+\b/.test(i.what)) out.push(`"${i.what}" has broken capitals (${i.id})`);
  for (const i of items) {
    if (/\b\d{4}-\d{2}-\d{2}\b/.test(i.what)) out.push(`"${i.what}" shows a raw date (${i.id})`);
    if (/\b(?:ISS-\d+-)?[A-Z0-9_]+-F\d+\b|\bISS-\d+-E\d+/.test(i.what)) out.push(`"${i.what}" shows an enquiry key (${i.id})`);
    if (/\b0 working days\b/.test(i.what)) out.push(`"${i.what}" counts nothing (${i.id})`);
    if (/: [^:]+: [A-Z][^:]+: /.test(i.what)) out.push(`"${i.what}" nests one title in another (${i.id})`);
  }
  if (process.env.TITLE_OUT) (require('node:fs') as typeof import('node:fs')).appendFileSync(process.env.TITLE_OUT, items.map((i) => `${c.tt}\t${i.bucket}\t${i.chip ?? ''}\t${i.what}\t${s.stage}\t${c.id}\n`).join(''));
  if (process.env.CONTEXT_OUT) for (const d of pendingDecisions(s).filter((x) => x.kind !== 'proposal')) {
    const ctx = taskContext({ state: s, matter: { matterRef: 'TEST-001', propertyAddress: '1 Test Street, Testtown TE1 1ST' }, events, target: { kind: 'decision', decision: d } });
    const w = items.find((i) => i.ref?.id === d.eventId);
    (require('node:fs') as typeof import('node:fs')).appendFileSync(process.env.CONTEXT_OUT, JSON.stringify({ tt: c.tt, kind: d.kind, title: w?.what, chip: w?.chip, headline: ctx.headline, task: ctx.task.map((t) => `${t.k}: ${t.v}${t.warn ? ' (!)' : ''}`), checklist: ctx.checklist.map((k) => `[${k.status}] ${k.text}${k.evidence.length ? ' :: ' + k.evidence.map((e) => e.text).join(' / ') : ''}`), files: ctx.files.map((f) => `${f.title}: ${f.summary}`) }) + '\n');
  }
  // An opened proposal's brief: what it does, in words, with nothing of the machinery showing.
  for (const d of pendingDecisions(s).filter((x) => x.kind === 'proposal')) {
    const ctx = taskContext({ state: s, matter: { matterRef: 'TEST-001', propertyAddress: '1 Test Street, Testtown TE1 1ST' }, events, target: { kind: 'decision', decision: d } });
    if (process.env.BRIEF_OUT) { const w = items.find((i) => i.ref?.id === d.eventId); (require('node:fs') as typeof import('node:fs')).appendFileSync(process.env.BRIEF_OUT, `${c.id}\t${w?.chip ?? ''}\t${w?.what ?? ''}\t${ctx.headline}\t${ctx.task.filter((t) => t.k !== 'Proposed').map((t) => `${t.k}: ${t.v}`).join(' | ')}\n`); }
    for (const x of [ctx.headline, ...ctx.task.map((t) => `${t.k}: ${t.v}`)]) {
      if (/undefined|\bnull\b|NaN|\[object|\{\{|\}\}/.test(x)) out.push(`brief "${x}" has a leftover`);
      if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(x)) out.push(`brief "${x}" shows an id`);
      const k = SNAKE.exec(x);
      if (k) out.push(`brief "${x}" shows the key "${k[0]}"`);
      if (/^Proposed:|Would send/.test(x) && x === ctx.headline) out.push(`brief "${x}" says nothing`);
      if (/\b[a-z][A-Z]+\b/.test(x)) out.push(`brief "${x}" has broken capitals`);
      if (prof.side === 'seller' && /seller's solicitor/i.test(x)) out.push(`on a sale the brief "${x}" names the seller's solicitor (that is us)`);
      if (/enquir/i.test(x) && /^\d+ enquir.* to the client/.test(x)) out.push(`brief "${x}" sends enquiries to the client`);
    }
  }
  return out;
}

/** How the conveyancer answers a decision the first time it sees it: the default approves; an alternative is taken once, where offered, then approved when it comes back. */
/** One thing that can happen next. */
interface Move { by: 'us' | 'them'; on: string; go: () => Promise<string> }
export interface DriveOptions {
  /** Shuffles the order: any open task, any outside answer, or a few days passing (so chases, lapses and overdue dates happen). */
  rng?: () => number;
  /** The outcome an issue is given (shuffled drives): any its kind allows. */
  pick?: (all: readonly string[], s: MatterState, i: IssueState) => never;
  /** Something unasked that happens at this point, or nothing. */
  happen?: (s: MatterState, run: (cmd: Record<string, unknown>) => Promise<void>) => Promise<string | null>;
  /** Every state on the way, with the events behind it. */
  onState?: (s: MatterState, now: Date, events: EngineEvent[], log: string[]) => void;
}

export type Policy = 'approve' | 'request_further' | 'reject' | 'escalate' | 'refer_to_client' | 'indemnity';

export async function drive(c: Case, policy: Policy = 'approve', opts: DriveOptions = {}) {
  const seen = new Set<string>();
  let points = 0;
  /** The fixtures' dates, moved on with the case's clock when days have passed (a person gives a date that is still ahead). */
  const ahead = (d: string) => { const gone = opts.rng ? ports.now().getTime() - Date.now() : 0; if (gone < 86_400_000) return d; const x = new Date(Date.parse(`${d}T12:00:00Z`) + Math.ceil(gone / (7 * 86_400_000)) * 7 * 86_400_000); while (!isWorkingDay(x, EW_CALENDAR)) x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
  const completionOn = (w?: number) => ahead(F.completionDate(w)), exchangeOn = () => ahead(F.exchangeDate());
  const store = new MemoryEventStore();
  const ports = mockPorts(opts.rng ? new Date(new Date().toISOString().slice(0, 10) + 'T09:00:00Z') : new Date('2026-09-14T09:00:00Z'));
  const svc = new EngineService(store, ports);
  const log: string[] = [];
  const run = async (cmd: Record<string, unknown>) => { await svc.run(TENANT, MATTER, { actor: USER, ...cmd } as never); };
  const doc = (facts: unknown, docType = 'PDF') => ports.documents.seed({ tenantId: TENANT, matterId: MATTER, docType, extractedFacts: facts }).id;
  const state = () => svc.getState(TENANT, MATTER);
  const side = profileOf(c.tt).side;
  const buyer = side === 'buyer';

  await run({ type: 'enrol', transactionType: c.tt, targetExchangeDate: F.exchangeDate(), targetCompletionDate: F.completionDate(), ...c.enrol });
  if (c.tt.endsWith('_purchase')) await run({ type: 'record_price_change', toPennies: PRICE, reason: 'Agreed price' });

  /** Bank details the firm verifies when they arrive (a person's decision, on the list). */
  const verified = async (payeeKind: string): Promise<string> => {
    const s = await state();
    const have = Object.values(s.bankDetails).find((b) => b.payeeKind === payeeKind && b.status === 'verified');
    if (have) return have.id;
    const r = await svc.recordBankDetails(TENANT, MATTER, { actor: USER, payeeKind: payeeKind as never, payeeRef: payeeKind, details: { sortCode: '200000', accountNumber: String(10_000_000 + Math.floor(Math.random() * 89_999_999)), accountName: payeeKind, firmName: payeeKind }, sourceChannel: 'letter', sourceDocumentId: doc({ content: `${payeeKind} letter` }) });
    const d = Object.values(r.state.decisions).find((x) => x.kind === 'bank_details' && x.status === 'pending')!;
    await svc.openDecisionSource(TENANT, MATTER, d.eventId, USER);
    await svc.resolveDecision(TENANT, MATTER, d.eventId, USER, 'verify', 'called back', { method: 'phone_callback_known_number', reference: 'SRA 123456' });
    return (r.events[0].payload as { bankDetailsId: string }).bankDetailsId;
  };

  /** Everything that can happen next: each thing the Tasks list offers, and each answer an outside party may give. In the plain drive the first is done; a shuffled one does any of them. */
  const moves = (s: MatterState, now: Date): Move[] => {
    const m = movers(s, now);
    const out: Move[] = [];
    // 1. A decision: approve (verify bank details, choose an option the decision offers).
    for (const d of m.decisions) out.push({ by: 'us', on: `${d.kind}${d.subject ? ` (${d.subject})` : ''}`, go: async () => {
      // Each redraft of the report is a new decision with a new id: it is the same thing to the conveyancer.
      // (so do proof-of-funds rounds and contract drafts: one round of the alternative, then the next is approved).
      const key = ['report_on_title', 'proof_of_funds', 'contract'].includes(d.kind) ? d.kind : `${d.kind}:${d.subject ?? ''}`;
      const alt = policy !== 'approve' && !seen.has(key) && d.options.includes(policy as never);
      seen.add(key);
      const option = alt ? policy : d.kind === 'bank_details' ? 'verify' : d.options.includes('approve' as never) ? 'approve' : d.options[0];
      // Whoever it is on the list of: an escalation's assignee, else the handler. Escalating names a senior.
      const by = d.assignedTo ?? USER;
      await svc.openDecisionSource(TENANT, MATTER, d.eventId, by);
      await svc.resolveDecision(TENANT, MATTER, d.eventId, by, option as never, opts.rng ? `point ${++points} to check` : 'done from the Tasks list', d.kind === 'bank_details' && option === 'verify' ? { method: 'phone_callback_known_number', reference: 'SRA 123456' } : null, null, null, null, option === 'escalate' ? (by === SENIOR ? USER : SENIOR) : null);
      return `decision ${d.kind}${d.subject ? ` (${d.subject})` : ''}: ${option}`;
    } });
    // 2. A step due from us.
    for (const d of m.due) out.push({ by: 'us', on: `step ${d.key}`, go: async () => {
      const completion = s.exchange.completionDate ?? completionOn();
      /** A paper drawn up as the form would be: what the case fills in, and the rest typed. */
      const paper = async (which: 'sdlt_return' | 'ap1' | 'final_bill' | 'sale_contract') => {
        const { draft } = await svc.casePaper(TENANT, MATTER, which);
        const typed = { text: 'As instructed', long: 'As instructed', money: '100.00', date: '2026-01-05', choice: '' };
        return svc.makePaper(TENANT, MATTER, USER, which, Object.fromEntries(draft.groups.flatMap((g) => g.fields).map((q) => [q.key, q.value || (q.required ? q.options?.[0][0] ?? typed[q.kind] : '')])));
      };
      const cmds: Record<string, () => Promise<unknown>> = {
        proof_of_funds_request: () => svc.requestProofOfFunds(TENANT, MATTER, USER),
        proof_of_funds_followup: () => svc.requestProofOfFunds(TENANT, MATTER, USER),
        report_on_title_redraft: () => svc.draftReportOnTitle(TENANT, MATTER),
        report_on_title_send: () => svc.sendReportOnTitle(TENANT, MATTER, USER),
        official_copies: () => svc.titleReceived(TENANT, MATTER, doc(c.flagged ? F.titleWithCharge() : F.titleClear())),
        // The harness's case has no named files for every form: what a person does when the pack went another way.
        contract_pack: () => svc.sendContractPack(TENANT, MATTER, USER).catch((e: Error) => { if (!/Already Sent/.test(e.message)) throw e; return run({ type: 'contract_pack_sent' }); }),
        management_pack_sale: () => run({ type: 'management_pack_requested', from: 'Block Managers Ltd' }),
        contract_approved_sale: () => run({ type: 'contract_approved' }),
        // A draft whose terms are not the case's is approved saying how that was settled.
        contract_approve: () => run({ type: 'contract_approved', ...(contractMismatches(s).length ? { note: 'Agreed with the other side: the case follows the contract.' } : {}) }),
        buyer_enquiries: () => run({ type: 'enquiry_replies_sent', enquiryIds: Object.values(s.inboundEnquiries ?? {}).filter((q) => !q.repliedAt).map((q) => q.id) }),
        // The form shows the offer's expiry against the date: a person completes before it runs out.
        exchange: () => { const on = completionOn(), ends = s.hasLender ? s.mortgage.facts?.expiryDate?.slice(0, 10) : null; return run({ type: 'contracts_exchanged', completionDate: ends && ends < on ? ends : on }); },
        completion_statement: async () => { const { built } = await svc.completionStatement(TENANT, MATTER); return svc.sendCompletionStatement(TENANT, MATTER, USER, { figures: Object.fromEntries(built.lines.map((l) => [l.key!, l.pennies ?? l.suggested ?? 0])) }); },
        signed_contract_out: () => run({ type: 'signed_contract_sent' }),
        transfer_out: () => run({ type: 'transfer_sent' }),
        advance_return: () => run({ type: 'advance_held', until: completionOn() }),
        lender_instructions: () => run({ type: 'lender_instructions_received', documentId: doc({ content: 'mortgage deed' }), accountNumber: 'MA-1', noticeDays: 3, certificateVia: 'lender_portal' }),
        trust_deed: async () => { const people = s.partyNames?.length ? s.partyNames : ['A', 'B']; const t = { model: 'CONTRIBUTION' as const, contributions: people.map((n, i) => ({ party: n, pennies: (i + 1) * 1_000_000 })), ratioPercent: null, mortgageTreatment: 'EQUAL' as const, reportToLender: true }; return svc.draftTrustDeed(TENANT, MATTER, USER, t).catch(async (e: Error) => { if (!/no property address/.test(e.message)) throw e; await run({ type: 'record_contributions', ...t }); return run({ type: 'record_trust_deed', documentId: doc({ content: 'trust deed' }), reportToLender: true }); }); },
        certificate_of_title: () => run({ type: 'certificate_of_title_sent', completionDate: completion }),
        bankruptcy_search: () => run({ type: 'order_completion_search', search: 'k16', via: 'hmlr_portal', reference: 'K16-1' }),
        priority_search: () => run({ type: 'order_completion_search', search: 'os1', via: 'hmlr_portal', reference: 'OS1-1' }),
        bankruptcy_search_result: () => run({ type: 'bankruptcy_search_clear', subjects: s.partyNames?.length ? s.partyNames : ['Client'], documentId: doc({ content: 'K16' }) }),
        priority_search_result: () => run({ type: 'priority_search_made', expiresAt: completionOn(20), documentId: doc({ content: 'OS1' }) }),
        funds_request: async () => { const ours = await verified('firm_client_account'); const roles = [...profileOf(c.tt).fundsFrom, ...(s.shapes ?? []).map((sh) => SHAPE_SPEC[sh]?.fundsFrom).filter(Boolean)] as string[]; for (const from of roles.filter((f, i) => (f === 'client' || f === 'isa_provider') && roles.indexOf(f) === i).filter((f) => !s.waits.some((w) => w.key === 'funds' && w.subject === f))) await run({ type: 'funds_requested', fromRole: from as never, bankDetailsId: ours, ...(from === 'client' ? { amountPennies: (s.purchasePricePennies ?? PRICE) + computeSdlt(chargeableConsideration(s) ?? s.purchasePricePennies ?? PRICE, s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }).totalPennies - ((s.mortgage.facts as { amountPennies?: number } | null)?.amountPennies ?? (s.hasLender ? ADVANCE : 0)) } : {}) }); },
        // The case's own names and address are not in this harness: what a person does when the draft cannot be filled in.
        draft_transfer: () => svc.sendDraftTransfer(TENANT, MATTER, USER).catch((e: Error) => { if (!/Already Sent/.test(e.message)) throw e; return run({ type: 'draft_transfer_sent' }); }),
        transfer_approve: () => run({ type: 'draft_transfer_approved' }),
        deposit_payment: async () => run({ type: 'payment_authorised', payeeKind: 'seller_solicitor', bankDetailsId: await verified('seller_solicitor'), amountPennies: PRICE / 10, purpose: 'deposit' }),
        block_insurance: () => run({ type: 'buildings_insurance_confirmed' }),
        completion_monies: () => run({ type: 'funds_received', fromRole: 'buyer_solicitor', amountPennies: PRICE }),
        consideration: () => run({ type: 'funds_received', fromRole: 'incoming_owner', amountPennies: 5_000_000 }),
        completion_payment: async () => run({ type: 'payment_authorised', payeeKind: 'seller_solicitor', bankDetailsId: await verified('seller_solicitor'), amountPennies: PRICE - s.payments.filter((p) => p.purpose === 'deposit').reduce((a, p) => a + (p.amountPennies ?? 0), 0), purpose: 'completion_monies' }),
        redemption_payment: async () => run({ type: 'payment_authorised', payeeKind: 'lender', bankDetailsId: await verified('lender'), amountPennies: s.redemption.redemptionPennies ?? 1, purpose: 'other' }),
        completion: () => run({ type: 'completion_confirmed' }),
        sdlt_payment: async () => run({ type: 'payment_authorised', payeeKind: 'hmrc', bankDetailsId: await verified('hmrc'), amountPennies: 500_000, purpose: 'other' }),
        death_close: () => run({ type: 'abandon_matter', reason: 'client_died', detail: 'Our client has died' }),
        agent_commission: async () => run({ type: 'payment_authorised', payeeKind: 'estate_agent', bankDetailsId: await verified('estate_agent'), amountPennies: 300_000, purpose: 'other' }),
        balance_to_client: async () => run({ type: 'payment_authorised', payeeKind: 'client', bankDetailsId: await verified('client'), amountPennies: 1_000_000, purpose: 'other' }),
        mortgage_redeemed: () => run({ type: 'mortgage_redeemed' }),
        sdlt: async () => { await paper('sdlt_return'); return run({ type: 'sdlt_submitted', reference: 'SDLT-1' }); },
        ap1: async () => { await paper('ap1'); return run({ type: 'ap1_submitted' }); },
        notice_of_assignment: () => run({ type: 'notice_of_assignment_served', servedOn: 'the landlord', reference: 'NOA-1' }),
        deposit_in: () => run({ type: 'deposit_received', amountPennies: PRICE / 10 }),
        final_bill: () => paper('final_bill'),
        draft_contract: () => paper('sale_contract'),
        lender_panel: () => svc.checkPanel(TENANT, MATTER, USER, { lender: 'Test Bank', onPanel: true, panelNumber: 'P123' }),
        lender_chase: () => run({ type: 'lender_submission_chased', id: arg }),
        completion_payment_sent: () => run({ type: 'completion_payment_sent', reference: 'CHAPS-1' }),
        register_check: () => run({ type: 'register_checked', lenderTold: true }),
        tax_questions: () => svc.requestTaxAnswers(TENANT, MATTER, USER),
        deposit_again: () => svc.requestDeposit(TENANT, MATTER, USER),
        client_terms: () => svc.requestTerms(TENANT, MATTER, USER),
        held_money: () => run({ type: 'client_money_reviewed', reason: 'The sale is still going ahead', reviewOn: completionOn(26) }),
        auction_result: () => run({ type: 'auction_result', result: c.id.includes('hammer') ? 'hammer' : 'reservation', on: ports.now().toISOString().slice(0, 10), depositPennies: c.id.includes('hammer') ? PRICE / 10 : undefined }),
        completion_notice: () => run({ type: 'change_completion_date', completionDate: completionOn(), reason: 'Notice' }),
        longstop_date: () => run({ type: 'longstop_date_recorded', date: completionOn(26) }),
        undertaking: () => run({ type: 'undertaking_given', to: "The buyer's solicitor", terms: 'To redeem every charge and send the discharges' }),
        completion_information_reply: () => run({ type: 'completion_information_replied', documentId: doc({ content: 'TA13 replies sent' }) }),
        undertaking_discharge: () => run({ type: 'undertaking_discharged' }),
        close_file: () => run({ type: 'close_matter' }),
      };
      // Money steps carry what they are about in the key (engine/money.ts).
      const [head, arg] = [d.key.slice(0, d.key.indexOf(':')), d.key.slice(d.key.indexOf(':') + 1)];
      const money: Record<string, () => Promise<unknown>> = {
        shortfall_request: async () => run({ type: 'funds_requested', fromRole: 'client', bankDetailsId: await verified('firm_client_account'), amountPennies: Number(arg) }),
        funds_cleared: () => run({ type: 'funds_cleared', receiptId: arg }),
        lender_submission: () => run({ type: 'lender_submission_made', id: arg }),
        refund: () => run({ type: 'refund_paid', refundId: arg, reference: 'FPS-1' }),
        charge_statement: () => run({ type: 'charge_statement_received', chargeId: arg, redemptionPennies: 500_000, validUntil: completionOn(5) }),
        charge_redeemed: () => run({ type: 'charge_redeemed', chargeId: arg }),
      };
      const f = d.key.startsWith('resend:') ? () => svc.retryFailedAction(TENANT, MATTER, d.key.slice('resend:'.length), USER) : d.key.includes(':') ? money[head] : cmds[d.key];
      if (!f) throw new Error(`due step "${d.key}" has no action on the Tasks list`);
      await f();
      return `step ${d.key}`;
    } });
    // 3. An issue of ours: resolved with an outcome its kind allows, with what the form asks for.
    for (const i of m.issues) {
      const spec = ISSUE_KIND_SPEC[i.kind];
      if (!['conveyancer', 'mlro'].includes(spec.responsible) && !(spec.responsible === 'seller_side' && side === 'seller') && !(i.resolveBy && i.resolveBy < now.toISOString().slice(0, 10))) continue;
      out.push({ by: 'us', on: `issue ${i.kind}`, go: async () => {
      const resolution = opts.pick && opts.rng!() < 0.7 ? opts.pick(spec.resolutions.filter((r) => r !== 'price_reduced' || !s.exchange.exchangedAt), s, i) : spec.resolutions.find((r) => r !== 'other' && r !== 'accepted_as_is' && r !== 'price_reduced' && r !== 'new_lender') ?? 'other';
      const details: Record<string, unknown> = {};
      const cmd: Record<string, unknown> = { type: 'resolve_issue', issueId: i.id, resolution, note: 'Dealt with' };
      for (const fld of RESOLUTION_FIELDS[resolution]) {
        if (!fld.required) continue;
        if (fld.key === 'documentId') cmd.documentId = doc({ content: 'evidence' });
        else if (fld.key === 'cost') { cmd.costPennies = 10_000; cmd.paidBy = cmd.paidBy ?? 'seller'; }
        else if (fld.key === 'paidBy') cmd.paidBy = 'seller';
        else if (fld.key === 'newPrice') cmd.newPricePennies = (s.purchasePricePennies ?? PRICE) - 500_000;
        else if (fld.type === 'choice') details[fld.key] = fld.options?.[0]?.[0] ?? 'x';
        else details[fld.key] = fld.type === 'date' ? completionOn() : fld.type === 'money' ? 100 : fld.type === 'confirm' ? true : opts.rng ? `Condition ${++points}` : 'x';
      }
      if (resolution === 'dates_replanned') details.targetCompletionDate = completionOn(6);
      if (Object.keys(details).length) cmd.details = details;
      await run(cmd);
      return `issue ${i.kind} resolved (${resolution})`;
      } });
    }
    // 4. On a sale, the buyer's solicitor raises enquiries on the pack once it is out (unasked, as they do), so the walk
    //    answers them from the Tasks list before exchange.
    if (!buyer && side === 'seller' && s.contractPack.sentAt && !s.exchange.exchangedAt && !Object.keys(s.inboundEnquiries ?? {}).length) out.push({ by: 'them', on: 'enquiries', go: async () => {
      await run({ type: 'buyer_enquiries_received', enquiries: [{ question: 'Please confirm the boundary responsibilities shown in the TA6.' }, { question: 'Have any works been carried out needing building regulation approval?' }], documentId: doc({ content: "Buyer's enquiries" }) });
      return "buyer's solicitor raised enquiries";
    } });
    // 5. Someone we are waiting on answers.
    for (const w of m.waits) out.push({ by: 'them', on: `wait ${w.key}`, go: async () => {
      const answer: Record<string, () => Promise<unknown>> = {
        id_check: () => svc.idCheckResultReceived(TENANT, MATTER, doc(c.flagged ? F.idRefer() : F.idClear()), w.subject || null),
        search: () => svc.searchReturned(TENANT, MATTER, w.subject as never, doc(c.flagged ? F.searchFlagged(w.subject as never) : F.searchClear(w.subject as never))),
        enquiry: () => svc.enquiryReplyReceived(TENANT, MATTER, w.subject, doc(F.replyClear(w.subject))),
        // The lender sends the simulator's advance, which may be short of the offer: the client is then asked for the rest and sends what was asked.
        funds: () => run({ type: 'funds_received', fromRole: w.subject, amountPennies: w.subject === 'lender' ? ADVANCE : position(s).shortfallPennies || (s.money?.requested?.[w.subject as 'client'] != null ? s.money.requested[w.subject as 'client']! - (s.money.received[w.subject as 'client'] ?? 0) : PRICE - ADVANCE) }),
        registration: () => run({ type: 'ap1_confirmed' }),
        management_pack: () => svc.managementPackReceived(TENANT, MATTER, doc(F.managementPack(false))),
        property_forms: () => svc.propertyFormsReceived(TENANT, MATTER, doc(F.propertyForms(false, c.tt.startsWith('leasehold')))),
        redemption: () => run({ type: 'redemption_statement_received', redemptionPennies: 12_000_000, validUntil: completionOn(5) }),
        lender_consent: () => run({ type: 'lender_consent_received', conditions: 'Outgoing borrower released' }),
        retention_release: () => run({ type: 'retention_released', amountPennies: 500_000 }),
        seller_discharge: () => run({ type: 'seller_discharge_received', reference: 'DS1' }),
        discharge: () => (w.subject ? run({ type: 'charge_discharged', chargeId: w.subject, reference: 'DS1' }) : run({ type: 'discharge_confirmed', reference: 'DS1' })),
        contract_pack: async () => {
          if (s.title.status === 'awaiting') await svc.titleReceived(TENANT, MATTER, doc(c.flagged ? F.titleWithCharge() : F.titleClear()));
          if (!s.readiness.contractDocumentId) await svc.contractReceived(TENANT, MATTER, doc(contractClear()));
          if (buyer && s.propertyForms.status !== 'received' && s.propertyForms.status !== 'not_required') await svc.propertyFormsReceived(TENANT, MATTER, doc(F.propertyForms(false, c.tt.startsWith('leasehold')))).catch(() => null);
          if (c.tt === 'leasehold_purchase') await svc.leaseReceived(TENANT, MATTER, doc(F.lease(false))).catch(() => null);
        },
        signed_documents: async () => {
          const signed = (d: string) => (d === 'contract' ? s.readiness.signedContractHeldAt : d === 'transfer' ? s.deeds.transferDeedAt : d === 'mortgage_deed' ? s.deeds.mortgageDeedAt : s.deeds.deedOfTrustAt);
          const d = s.signing.documents.find((x) => !signed(x));
          if (!d) throw new Error('signed_documents wait open with every deed signed');
          const cmd = d === 'contract' ? { type: 'signed_contract_held', documentId: doc({ content: 'signed contract' }) } : d === 'transfer' ? { type: 'transfer_deed_executed', parties: s.partyNames?.length ? s.partyNames : ['Client'] } : d === 'mortgage_deed' ? { type: 'mortgage_deed_executed', witnessed: true } : { type: 'deed_of_trust_executed', parties: s.partyNames, shares: '50/50' };
          await run(cmd);
        },
        transfer_deed: () => run({ type: 'completed_transfer_received', documentId: doc({ content: 'dated TR1' }) }),
        completion_information: () => run({ type: 'completion_information_received', undertakingToRedeem: true, transferHeld: true, documentId: doc({ content: 'TA13 replies' }) }),
        mortgage_offer: () => svc.mortgageOfferReceived(TENANT, MATTER, doc(c.flagged ? F.offerSpecial() : F.offerClear())),
        survey: () => run({ type: 'record_survey_plan', plan: 'none' }),
        deposit: () => run({ type: 'deposit_received', amountPennies: PRICE / 10 }),
        // The client answers the tax questions in their portal (as the portal route records them).
        terms: () => run({ type: 'terms_agreed', how: 'signed', agreedOn: ports.now().toISOString().slice(0, 10) }),
        tax_answers: () => run(w.subject === 'cgt' ? { type: 'record_cgt_facts', mainResidenceThroughout: true, ukResident: true } : { type: 'record_sdlt_facts', mainResidence: true, anyEverOwned: true }),
        client_decision: () => run({ type: 'client_decision_recorded', subject: w.subject, decision: w.subject === 'exchange_authority' ? 'authorised' : 'joint_tenants', note: 'Confirmed by the client in writing' }),
        insurance: () => run({ type: 'buildings_insurance_confirmed', insurer: 'Insurer plc', fromDate: exchangeOn() }),
        proof_of_funds: async () => {
          const balance = PRICE - (s.hasLender ? ADVANCE : 0);
          const st = doc(F.statement('The Buyer', balance), 'BANK_STATEMENT');
          const sub = F.pofSubmission(PRICE, s.hasLender ? ADVANCE : null, false, st, null, null);
          const open = (s.proofOfFunds.queries ? Object.values(s.proofOfFunds.queries) : []).filter((q) => q.status === 'sent');
          await svc.proofOfFundsSubmitted(TENANT, MATTER, s.proofOfFunds.requestId!, open.length ? { ...sub, round: 2, answers: open.map((q) => ({ queryId: q.id, answer: 'Explained and evidenced.', evidenceDocumentIds: [st] })) } : sub, { [st]: 'statement.txt' });
        },
        funds_isa: () => run({ type: 'funds_received', fromRole: 'isa_provider', amountPennies: 100_000 }),
      };
      const f = answer[w.key];
      if (!f) throw new Error(`wait "${w.key}" has no answer here`);
      await f();
      return `answered wait ${w.key}${w.subject ? ` (${w.subject})` : ''}`;
    } });
    return out;
  };

  const lint = new Set<string>();
  /** What the Tasks list offered and the engine then would not take. */
  const refused = new Map<string, string>();
  let refusals = 0, idle = 0;
  for (let i = 0; i < (opts.rng ? 700 : 300); i++) {
    const s = await state();
    if (s.closedAt) { for (const l of await dumpMessages(c, policy, ports, s)) lint.add(`message: ${l}`); return { closed: true, log, lint: [...lint], refused }; }
    const now = ports.now();
    for (const l of lintTasks(s, now, c, await store.listEvents(TENANT, MATTER))) lint.add(`${s.stage}: ${l}`);
    for (const d of dueSteps(s, now)) DUE_KEYS.set(d.key, c.id);
    opts.onState?.(s, now, await store.listEvents(TENANT, MATTER), log);
    let did: string | null = null;
    const ms = moves(s, now);
    if (opts.rng) {
      const was = opts.happen && opts.rng() < 0.08 ? await opts.happen(s, run).catch((e: Error) => `refused: ${e.message}`) : null;
      if (was) { log.push(`${s.stage}: ${was}`); continue; }
      // Any order: one of the open things, and now and then nobody does anything for a few days.
      const m = ms[Math.floor(opts.rng() * ms.length)];
      if (m && opts.rng() > 0.15) {
        try { did = await m.go(); }
        catch (err) {
          const why = (err as Error).message;
          if (m.by === 'us') refused.set(m.on, `${s.stage}: ${why}`);
          log.push(`${s.stage}: refused ${m.on}: ${why}`);
          if (++refusals > 60) return { closed: false, log, lint: [...lint], refused, stall: `at ${s.stage}: refused over and over: ${why}`, blockers: stageBlockers(s) };
          did = null;
        }
      }
    } else {
      try { did = ms.length ? await ms[0].go() : null; }
      catch (err) { return { closed: false, log, stall: `at ${s.stage}: ${(err as Error).message}`, blockers: stageBlockers(s) }; }
    }
    if (did) { idle = 0; log.push(`${s.stage}: ${did}`); continue; }
    // Nothing on the list and nothing waited on: give the timers a day (chases, expectations), then look again.
    ports.setNow(new Date(now.getTime() + 86_400_000 * (opts.rng ? 1 + Math.floor(opts.rng() * 6) : 1)));
    await svc.tick(TENANT, MATTER);
    const after = await state();
    const m = movers(after, ports.now());
    // Exchanged with completion some weeks off: the date is what it waits for. The searches come up as it nears (due.ts), so go to then.
    const on = after.exchange.exchangedAt && !after.completion.confirmedAt ? after.exchange.completionDate : null;
    if (!opts.rng && on && !m.decisions.length && !m.due.length && !m.issues.length && !m.waits.length && Date.parse(on) > ports.now().getTime()) { ports.setNow(new Date(Math.max(ports.now().getTime(), Date.parse(on) - 28 * 86_400_000))); continue; }
    if (!m.decisions.length && !m.due.length && !m.issues.length && !m.waits.length && !after.closedAt && (!opts.rng || /* a date ahead (completion day) is what it is waiting for, for so long */ ++idle > 15)) {
      return { closed: false, log, stall: `at ${after.stage}: nothing on the Tasks list and nothing being waited on`, blockers: stageBlockers(after) };
    }
  }
  return { closed: false, log, lint: [...lint], refused, stall: 'ran out of turns without closing', blockers: stageBlockers(await state()) };
}

/** Every message the case sent, rendered with the real templates as its recipient reads it (MSG_OUT=file). */
async function dumpMessages(c: Case, policy: string, ports: ReturnType<typeof mockPorts>, state: MatterState): Promise<string[]> {
  const { ProductionClientComms, ProductionChaser } = await import('../../../lib/server/comms/client-comms');
  const { runOutboundRules } = await import('../../../lib/server/engine/outbound-rules');
  const side = profileOf(c.tt).side;
  const transaction = c.tt === 'remortgage' ? 'remortgage' : c.tt === 'transfer_of_equity' ? 'transfer' : c.tt === 'deed_registration' ? 'deed' : side === 'seller' ? 'sale' : 'purchase';
  const info = { matterRef: 'TEST-001', propertyAddress: '1 Test Street, Testtown TE1 1ST', firmName: 'Test & Co', feeEarnerName: 'Pat Lee', feeEarnerUserId: null, clientFirstName: 'Ann', clientEmail: 'ann@example.invalid', clientEmails: ['ann@example.invalid'], transaction, clientPhone: null, clientWhatsAppOptIn: false, contacts: { seller_solicitor: { email: 'other@example.invalid', name: 'Other Side LLP' }, estate_agent: { email: 'agent@example.invalid', name: 'Agents Ltd' }, lender: { email: 'lender@example.invalid', name: 'Mock Building Society' } }, completionDate: '2026-11-30', footer: '' };
  const deps = { contactInfo: async () => info, whatsapp: null, email: null, mailbox: null, log: async () => {}, routeToHuman: async () => {}, matterForAddress: async () => null, tenantForAddress: async () => null, chaseMode: 'send' } as never;
  const comms = new ProductionClientComms(deps);
  const chaser = new ProductionChaser(deps);
  const out: string[] = [];
  const put = (kind: string, m: { to?: string; subject: string; body: string } | null, err?: unknown) => out.push(JSON.stringify({ tt: c.tt, policy, kind, to: m?.to ?? null, subject: m?.subject ?? null, body: m?.body ?? null, error: err ? String((err as Error).message ?? err) : null }));
  for (const x of ports.clientComms.sent) { try { put(`client:${x.template}`, x.override?.body ? { subject: x.override.subject ?? '', body: x.override.body } : await comms.previewStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: x.template, context: x.context })); } catch (e) { put(`client:${x.template}`, null, e); } }
  const ch = ports.chaser as unknown as { chases: Array<{ recipientRole: string; template: string; context?: Record<string, unknown> }>; requests: Array<{ recipientRole: string; template: string; context?: Record<string, unknown> }>; acks: Array<{ recipientRole: string; what: string }>; messages: Array<{ recipientRole: string; subject: string; body: string }> };
  for (const x of ch.chases) { try { put(`chase:${x.template}`, await chaser.previewChase({ tenantId: TENANT, matterId: MATTER, recipientRole: x.recipientRole, template: x.template, context: x.context ?? {} })); } catch (e) { put(`chase:${x.template}`, null, e); } }
  for (const x of ch.requests) { try { put(`request:${x.template}`, await chaser.previewRequest({ tenantId: TENANT, matterId: MATTER, recipientRole: x.recipientRole as never, template: x.template, context: x.context ?? {} })); } catch (e) { put(`request:${x.template}`, null, e); } }
  for (const x of ch.acks) { try { put(`ack:${x.recipientRole}`, await chaser.previewAcknowledgement({ tenantId: TENANT, matterId: MATTER, recipientRole: x.recipientRole, what: x.what })); } catch (e) { put(`ack:${x.recipientRole}`, null, e); } }
  for (const x of ch.messages) put(`message:${x.recipientRole}`, { to: x.recipientRole, subject: x.subject, body: x.body });
  if (process.env.MSG_OUT) (await import('node:fs')).appendFileSync(process.env.MSG_OUT, out.join('\n') + '\n');
  // What a recipient must never read: a raw date, a template's leftovers, our own key, or the wrong side's words.
  const problems: string[] = [];
  for (const line of out) {
    const r = JSON.parse(line) as { kind: string; subject: string | null; body: string | null; error: string | null };
    if (r.error) { problems.push(`${r.kind} could not be written: ${r.error}`); continue; }
    const t = `${r.subject ?? ''}\n${r.body ?? ''}`;
    const bad: Array<[RegExp, string]> = [[/\b\d{4}-\d{2}-\d{2}\b/, 'a raw date'], [/\{\{|\}\}|\bundefined\b|\bnull\b|NaN/, 'a leftover'], [/\bISS-\d|\b[A-Z0-9]+-F\d\b/, 'an internal key'], [/Your\s{2}|\b(of|in) (of|in)\b|transfer of equity of\b/, 'a broken subject']];
    if (r.kind.startsWith('client') && side === 'seller') bad.push([/your purchase|the seller's solicitor/i, 'purchase words on a sale']);
    if (side === 'owner') bad.push([/\bexchange|seller's solicitor|your purchase|your sale\b/i, 'sale or purchase words on a ' + c.tt.replace(/_/g, ' ')]);
    for (const [re, what] of bad) { const m = re.exec(t); if (m) problems.push(`${r.kind} has ${what}: "${t.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\n/g, ' / ')}"`); }
    // The outbound rules every send runs (engine/outbound-rules.ts): no legitimate message may be held. Rules that read the case
    // as it was at the moment of sending (a death, an absence, an AML stop, an enquiry since answered, dates, links owed) are left
    // out here: this reads the case at its close.
    const AT_SEND = new Set(['death_stop', 'away_stop', 'no_tipping_off', 'enq_not_answered', 'date_promise', 'link_owed']);
    const to = (JSON.parse(line) as { to?: string | null }).to ?? '';
    const toClient = r.kind.startsWith('client') || r.kind === 'ack:client' || (r.kind.startsWith('chase:') && /the client/.test(to));
    const kind = toClient ? 'client_message' : 'counterparty_message';
    const res = runOutboundRules(kind, { subject: r.subject ?? '', text: r.body ?? '', state, register: [], record: { matterRef: info.matterRef, propertyAddress: info.propertyAddress, purchasePricePennies: state.purchasePricePennies, buyerNames: state.partyNames, sellerNames: [] }, known: { others: [info.firmName, info.feeEarnerName, info.clientFirstName, ...Object.values(info.contacts).map((x) => x.name)] }, template: r.kind.split(':')[1] ?? null, edited: r.kind.startsWith('message:') });
    for (const p of res.problems) if (p.enforce === 'hold' && !AT_SEND.has(p.id)) problems.push(`${r.kind} would be held by ${p.id}: ${p.text}`);
  }
  // The report on title reaches the client as its clean copy (client-copy.ts): no draft heading, source numbers, lists or gaps, and never held.
  for (const rep of ports.clientComms.reports) {
    const res = runOutboundRules('report_on_title', { text: rep.content, state, register: [], record: null });
    for (const p of res.problems) if (p.enforce === 'hold') problems.push(`the report on title would be held by ${p.id}: ${p.text}`);
  }
  for (const i of Object.values(state.issues)) if (i.kind === 'send_failed' && /^Report on title/i.test(i.title)) problems.push(`the report on title send was held: ${(i.detail ?? '').split('\n')[0]}`);
  return [...new Set(problems)];
}
