/**
 * Minimum viable context: what a conveyancer needs on screen to take one decision or
 * record one milestone from cold, without opening the file.
 *
 * It is deterministic — read from the case state, the event log and the matter record —
 * so it is instant, never wrong about a fact, and the same for everyone. What goes in is
 * decided per task (an AML result needs different facts from a CON29 flag or an exchange)
 * and per state (a leasehold adds the lease; a lender adds the offer and its expiry; a
 * near exchange adds the clock). The checks are the questions a careful conveyancer asks
 * for that task; they are prompts, not rules.
 */
import { titleNumberSlips, titlesHeld } from './title-numbers';
import { passedChecks, type PassedCheck } from './passed-checks';
import { samePerson } from './proof-of-funds';
import { profileOf } from './transactions';
import { searchAgeMonths } from './dates';
import { describeIdDocument, idDay, ID_DOCUMENT_TYPE } from './id-document';
import { whyNot, gate, type GateId } from './graph';
import { ISSUE_KIND_SPEC } from './issues';
import { leaseFlags } from './rules';
import { proposalBrief, enquiryRef, enquiryName } from './proposal-words';
import { openIssues, openWaits, askedWaits, pendingDecisions, type DecisionState, type EngineEvent, type Flag, type ContractFacts, type EnquiryReplyFacts, type IdCheckFacts, type LeaseFacts, type MatterState, type Payloads, type SearchType } from './types';

export interface TaskContext {
  headline: string;
  /** The facts of this task, first: the enquiry and its reply, the offer and its conditions, the payee and the change. */
  task: Array<{ k: string; v: string; warn?: boolean }>;
  /** The case at a glance, trimmed to what this kind of task needs. */
  facts: Array<{ k: string; v: string }>;
  checks: string[];
  /**
   * The checks as the spine of the task: each one with what the file already says about it.
   * `ok` = the rules found nothing against it; `flag` = something to look at (the evidence says what);
   * `open` = only a person can answer it. Evidence lines cite the document they come from.
   */
  checklist: ChecklistItem[];
  /** The account of the file in plain lines, before any check: what was read, what it showed. Lines cite and link like evidence. */
  narrative: ChecklistItem['evidence'];
  /** One entry per document read, with what it is in a line and the lines worth looking at underneath (each payment, each gift receipt). */
  files: Array<{ documentId: string; title: string; summary: string; lines: ChecklistItem['evidence']; warn?: boolean }>;
  /** The checks the rules ran and passed, each with what it rests on (the value read, where), for the collapsed section. */
  passed: PassedCheck[];
  /** Who put this in front of the firm, and when (the client's form, the provider's result). */
  submitted: { by: string; at: string | null } | null;
  history: Array<{ at: string; what: string }>;
  related: string[];
  unblocks: string | null;
}
const cap = (t: string) => t.trim().replace(/^./, (c) => c.toUpperCase());

export interface ChecklistItem {
  text: string;
  status: 'ok' | 'flag' | 'open';
  /** Where the finding is in the document (the "show" beside the title). */
  link?: { documentId: string; page?: number | null; quote?: string | null };
  /** What the person can do about it, here: a task on the case that answers it (send the donor their ID check). */
  action?: { label: string; decisionEventId: string };
  evidence: Array<{ text: string; documentId?: string | null; page?: number | null; quote?: string | null; /** Which occurrence of the quote in the document this line is (0 = first): three identical salary lines are three different places. */ quoteIndex?: number; warn?: boolean; /** One link per line the evidence rests on (each salary credit, each gift receipt): the label, and where it is. */ links?: Array<{ label: string; documentId: string; page?: number | null; quote?: string | null }> }>;
}
/** A bank statement as the pipeline read it, the parts the brief quotes (proof-of-funds.ts StatementFacts). */
export interface StatementFactsLite { accountHolder: string | null; periodFrom: string | null; periodTo: string | null; closingBalancePennies: number | null; transactions: Array<{ date: string; description: string; amountPennies: number; counterparty?: string | null }>; salaryCredits: Array<{ date: string; amountPennies: number; payer: string }> }

export interface MatterFacts {
  matterRef: string | null;
  propertyAddress: string | null;
  buyerNames?: string[] | null;
  sellerNames?: string[] | null;
  purchasePrice?: string | number | null;
  lender?: string | null;
  counterpartySolicitor?: string | null;
  counterpartyAgent?: string | null;
  exchangeTargetDate?: string | null;
  completionTargetDate?: string | null;
}

/** The read of the decision's source document: the ledger summary and any fact the page text could not confirm. */
export interface SourceReview { pages: number; read: number; withFacts: number; unreadable: number; unattested: number; complete: boolean; facts: number; verified: number; textLayer: boolean; unverified: Array<{ key: string; value: string; note: string | null }> }

export type ContextTarget =
  | { kind: 'decision'; decision: DecisionState }
  | { kind: 'command'; type: string; subject?: string | null };

const gbp = (p: number | null | undefined) => (p == null ? null : `£${Math.round(p / 100).toLocaleString('en-GB')}`);
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const daysUntil = (iso: string | null | undefined, now: Date) => (iso ? Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000) : null);
const pretty = (s: string) => s.replace(/_/g, ' ');
/** An English plural: entry → entries, search → searches, day → days. */
import { plural } from '../../plural';
export { plural };
const n = (count: number, one: string, many = plural(one)) => `${count} ${count === 1 ? one : many}`;
const withClock = (iso: string | null | undefined, now: Date) => {
  const d = daysUntil(iso, now);
  return iso ? `${day(iso)}${d != null ? d < 0 ? ` (${n(-d, 'day')} ago)` : d === 0 ? ' (today)' : ` (${n(d, 'day')})` : ''}` : null;
};

const SEARCH_LABEL: Record<SearchType, string> = { LLC1: 'Local land charges (LLC1)', CON29: 'Local authority (CON29)', DRAINAGE_WATER: 'Drainage and water', ENVIRONMENTAL: 'Environmental', MINING: 'Coal mining (CON29M)', FLOOD: 'Flood risk', HIGHWAYS: 'Highways', PLANNING: 'Planning history', CHANCEL: 'Chancel repair' };
const SEARCH_CHECKS: Record<SearchType, string[]> = {
  LLC1: ['Financial charges, conservation area, listing, tree preservation orders: does the client know', 'Enforcement or planning contravention notices', 'Anything that breaches the lender handbook'],
  CON29: ['Planning history matches what the seller says was built, and when; building regulations sign-off for every alteration', 'Road and footpath adopted and maintained at public expense', 'Proposed road, rail or development schemes nearby', 'Contaminated land, radon and flooding entries', 'Does the flag change the price, the lender, or the advice'],
  DRAINAGE_WATER: ['Foul and surface water connected to the public sewer', 'A public sewer within 3m or under the building: build-over agreement', 'Water supply metered; no pending charges'],
  ENVIRONMENTAL: ['Flood risk, and whether insurance is available on ordinary terms', 'Contaminated land: past use and any remediation record', 'Subsidence, mining, landfill within the search radius', 'Whether the report recommends further action, and by whom'],
  CHANCEL: ['Whether liability is registered on the title', 'Whether an indemnity policy is the proportionate answer'],
  MINING: ['Past, present or planned coal mining beneath or near the property', 'Mine entries within 20 m', 'Subsidence claims and any Coal Authority damage notice'],
  FLOOD: ['River, surface water and groundwater risk bands', 'Whether insurance is available on ordinary terms (Flood Re)', 'Any flood defences the property depends on'],
  HIGHWAYS: ['Whether the road and footpath abutting the property are adopted', 'Any private road and who maintains it', 'Proposed road schemes'],
  PLANNING: ['Applications and decisions for the property and its neighbours', 'Consents for every alteration the seller disclosed', 'Enforcement action'],
};

/** What the rules cleared, as a person would say it: "The CON29 search", "The ID and AML check". */
function clearedWhat(subFlow: string | undefined, subject: string | undefined, st?: MatterState): string {
  const tail = (subject ?? '').split(':').pop()?.trim() ?? '';
  switch (subFlow) {
    case 'id_check': return 'The ID and AML check';
    case 'search': return `The ${tail ? `${(SEARCH_LABEL as Record<string, string>)[tail] ?? tail.replace(/_/g, ' ').toLowerCase()} ` : ''}search`;
    case 'enquiry': return `The reply to ${enquiryName(tail, st)}`;
    case 'mortgage': return 'The mortgage offer';
    case 'title': return 'The official copies';
    case 'proof_of_funds': return 'Proof of funds';
    case 'management_pack': return 'The management pack';
    default: return (subFlow ?? 'It').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  }
}

/** The rules' reasons in plain words, including those recorded before they were written that way. */
function plainReason(r: string): string | null {
  if (/^confidence [\d.]+$/i.test(r)) return null;
  if (r === 'no actionable flags') return 'Nothing in it needs action';
  if (r === 'answered') return 'The reply answers the question';
  if (r === 'no issues') return 'It raises nothing new';
  if (r === 'freehold') return 'Freehold';
  let m = /^(.+): clear$/.exec(r);
  if (m) return `${m[1]} passed the check`;
  m = /^(\d+) standard condition\(s\)$/.exec(r);
  if (m) return Number(m[1]) ? `Only standard conditions (${m[1]})` : 'No special conditions';
  m = /^(\d+) informational entr(?:y|ies) noted$/.exec(r);
  if (m) return `${m[1]} ${m[1] === '1' ? 'entry' : 'entries'} noted for information`;
  return r.replace(/^./, (c) => c.toUpperCase());
}
const plainReasons = (rs: string[] | undefined) => (rs ?? []).map(plainReason).filter((x): x is string => !!x);

const KIND_CHECKS: Record<string, string[]> = {
  id_check: ['Names on the ID match the instruction, the contract and the title exactly', 'Address on the proof of address matches the correspondence address', 'Document in date and not flagged as tampered', 'PEP or sanctions hit: escalate, never approve alone', 'Does the source of funds position change the risk'],
  enquiry: ['Does the reply answer the question actually asked', 'Is what it says backed by a document (certificate, consent, policy)', 'Does the answer create a new issue or a lender point', 'Further enquiry, indemnity, or report to the client: which is the right next step'],
  mortgage: ['Every special condition against the title and the searches', 'Offer expiry against the target exchange and completion dates', 'Advance, term and retention against the completion statement', 'Valuation against the price; any down-valuation', 'Lender handbook Part 2 requirements for this lender'],
  lease: ['Term and unexpired years against the lender and the client\'s plans', 'Ground rent and its review: doubling or onerous terms', 'Assignment and subletting: consents, notices, deed of covenant', 'Repairs, service charge and insurance: who does and pays what', 'Use, alterations and forfeiture'],
  title: ['Registered proprietor is the seller named in the contract', 'Restrictions: whose consent or certificate is needed before registration', 'Charges to be discharged on completion, and the redemption position', "Covenants and easements: do they affect the client's intended use", 'Class of title; any caution or notice', 'Leasehold: term, ground rent and its review, forfeiture, consents'],
  report_on_title: ['Every search, enquiry and title point appears, with the advice', 'Mortgage conditions the client must meet', 'Dates and money: deposit, completion, retention', 'Reads plainly, and agrees with what the client has already been told'],
  proof_of_funds: ['Declared total covers price plus costs less mortgage', "Every source evidenced by statements in the client's name", 'Large or recent credits explained', "Gifts: donor identified, no repayment, donor's own funds", 'Higher-risk sources escalated, not signed off'],
  management_pack: ['Service charge, ground rent and arrears against the budget and the lease', 'Major works planned or levied', 'Buildings insurance in place and adequate', "Landlord's consents needed on assignment; any restriction on the title"],
  bank_details: ['Verify by a phone call to a number you already hold, or a Lawyer Checker match', 'Never confirm on the channel the details arrived on', 'Compare with any details held before: a change is the fraud signal', 'Pay nothing until this is resolved'],
  requisition: ['What HM Land Registry is asking for, exactly', 'The reply deadline and the priority period', 'Whether the answer needs the other side, the lender or the client'],
  escalation: ['What the handler decided and why they escalated', 'The same source they saw', 'Whether the position needs the client or the lender told'],
  proposal: [],
  auto_clear: ['The document says what the rules found'],
  note_actions: ['Does each proposed line say what the note actually says', 'Nothing recorded that the client did not say'],
};

const COMMAND_CHECKS: Record<string, string[]> = {
  contract_approved: ['Parties and price match the instruction and the memorandum of sale', 'Deposit amount and who holds it', 'Completion date and time; any conditional term', 'Special conditions and the fixtures list', 'Title number and plan match the official copy'],
  signed_contract_held: ['Every client signed; witnessed where the deed requires', "Undated, held to the other side's order or ours", 'Deposit funds cleared or their arrival dated'],
  deposit_received: ['Amount matches the contract', 'Cleared funds on client account', 'Source matches the proof of funds signed off'],
  contracts_exchanged: ["Client's authority recorded", 'Mortgage offer valid to completion; funds requested in time', 'Buildings insurance from exchange', 'Every gate item resolved or accepted in writing', 'Completion date agreed with the whole chain'],
  completion_statement_generated: ['Figures reconcile: price, deposit, advance, redemption, fees, SDLT', 'Retentions and apportionments', 'Sent to the client with the request for the balance'],
  funds_received: ['Amount matches the statement', 'From the expected account', 'Cleared, not merely credited'],
  completion_confirmed: ['Completion monies sent to verified details and receipt confirmed', 'Keys released; vacant possession', 'Redemption sent where due', 'The registration clock: SDLT 14 days, AP1 within the priority period'],
  mortgage_deed_executed: ['Every borrower signed; witnessed', 'Names exactly as on the offer', 'Undated until completion'],
  lender_instructions_received: ['Every borrower named exactly as on the offer and the register', 'Property and title number match the official copies', 'How the lender takes the certificate of title, and the notice it needs for the advance'],
  order_completion_search: ['Full names of every borrower, with any former names', 'Title number, and the date on the official copy (the search from date, not the edition date)', "The lender as applicant on the priority search where there is a mortgage"],
  bankruptcy_search_clear: ['Every borrower searched in every name they have used', 'No entries, or any entry certified as not the client', 'Still in date on completion'],
  priority_search_made: ['No new entries since the official copies', 'Priority lasts past completion, with time to register', 'The title number and applicant searched are right'],
  record_trust_deed: ['Contributions and the mortgage make up the price', 'Shares add up to 100% and are as both clients instructed', 'Each client advised separately where their interests conflict', 'Lender told where its handbook part requires it'],
  certificate_of_title_sent: ['Completion date matches the contract', 'Every offer condition satisfied or disclosed', 'Advance requested for the working day before completion where the lender needs it'],
  transfer_deed_executed: ['Every party signed; witnessed', 'Consideration and title number match the contract', 'Declaration of trust where tenants in common'],
  deed_of_trust_executed: ['Shares as instructed by both clients', 'Both signed; witnessed', 'Consistent with the TR1 declaration'],
  property_forms_received: ['Every question answered; nothing left blank', 'Answers consistent with the title and searches', 'Alterations: consents and certificates attached'],
  contract_pack_sent: ['Draft contract, official copies, plan, forms and any lease', 'Price, parties and title number correct', 'Special conditions reflect the instruction'],
  enquiry_replies_sent: ['Every enquiry answered or expressly declined', 'Replies from the client are in their words, not ours', 'Documents referred to are attached'],
  redemption_statement_received: ['Figure, daily rate and the date it is valid to', 'Early repayment charge included', 'Statement addressed to this account and property'],
  mortgage_redeemed: ['Amount matches the statement on the day', 'Sent to verified lender details', "Lender's confirmation received"],
  discharge_confirmed: ['DS1 or e-DS1 received and lodged', 'Charge removed from the register'],
  lender_consent_received: ['Consent covers this transfer and these parties', 'Conditions attached and who meets them'],
  sdlt_submitted: ['Return figures match the completion statement', 'Reliefs claimed and evidenced', 'UTRN and SDLT5 on file for HM Land Registry'],
  ap1_submitted: ['Within the priority period of the OS1', 'Every document HM Land Registry needs enclosed', 'Fee correct'],
  ap1_confirmed: ['Proprietor and charge as expected', 'Restrictions removed or as expected', 'Client sent the completed registration'],
  notice_of_assignment_served: ['Served on the party the lease names', 'Fee paid and receipted', 'Notice of charge where there is a lender'],
  client_decision_recorded: ["The client's own words, on a channel you can evidence", 'Everyone who must decide has decided', 'The decision is still open to them'],
};

/** Which gate a task bears on, for "what this unblocks". */
const GATE_FOR: Record<string, GateId> = {
  id_check: 'exchange', search: 'exchange', enquiry: 'exchange', mortgage: 'exchange', title: 'exchange', report_on_title: 'exchange', proof_of_funds: 'exchange', management_pack: 'exchange',
  contract_approved: 'exchange', signed_contract_held: 'exchange', deposit_received: 'exchange', property_forms_received: 'exchange', contract_pack_sent: 'exchange', enquiry_replies_sent: 'exchange', redemption_statement_received: 'exchange',
  contracts_exchanged: 'completion', completion_statement_generated: 'completion', funds_received: 'completion', mortgage_deed_executed: 'completion', certificate_of_title_sent: 'completion', lender_instructions_received: 'completion', order_completion_search: 'completion', bankruptcy_search_clear: 'completion', priority_search_made: 'completion', record_trust_deed: 'completion', transfer_deed_executed: 'completion', deed_of_trust_executed: 'completion', lender_consent_received: 'completion', bank_details: 'completion',
  completion_confirmed: 'registration', sdlt_submitted: 'registration', ap1_submitted: 'registration', ap1_confirmed: 'registration', mortgage_redeemed: 'registration', discharge_confirmed: 'registration', requisition: 'registration',
};

/** Event-type prefixes that belong to a decision kind's subject when the payload carries no id. */
const KIND_PREFIX: Record<string, string> = { id_check: 'id_check', mortgage: 'mortgage_offer', title: 'title', proof_of_funds: 'proof_of_funds', management_pack: 'management_pack', report_on_title: 'report_on_title', bank_details: 'bank_details', requisition: 'requisition' };

const flagWords = (flags: Array<{ code: string }>) => flags.map((f) => f.code.replace(/_/g, ' ').toLowerCase()).join(', ');

/**
 * The brief for a task. An escalation of a review opens as that review (its facts, checks and files), with who
 * escalated it, when and why at the top: the person deciding sees what the handler saw, not the machinery's summary.
 */
export function taskContext(input: { state: MatterState; matter: MatterFacts; events: EngineEvent[]; target: ContextTarget; now?: Date; review?: SourceReview | null; statementFacts?: Array<{ documentId: string; fileName: string | null; facts: StatementFactsLite }> | null; crosschecks?: Array<{ check: string; label: string; status: string; message: string }> | null }): TaskContext {
  const { state: s, events, target } = input;
  if (target.kind === 'decision' && target.decision.kind === 'escalation') {
    const origin = target.decision.origin;
    const od = origin ? s.decisions[origin.decisionEventId] : null;
    const iso = (t: string) => t.replace(/\b(\d{4}-\d{2}-\d{2})(?:T[\d:.]+Z?)?\b/g, (x) => day(x.slice(0, 10)) ?? x);
    if (od) {
      const orig = taskContextOf({ ...input, target: { kind: 'decision', decision: od } });
      // Every escalation in the chain, oldest first: "Escalated on 3 Oct: the indemnity wording", "Escalated again on 4 Oct: …".
      const chain = events.filter((e) => e.type === 'escalation_raised' && (e.payload as { origin?: { decisionEventId?: string } | null }).origin?.decisionEventId === od.eventId);
      const notes = chain.map((e, i) => { const r = String((e.payload as { reason?: string }).reason ?? ''); const note = /^escalated (by handler|again)$/i.test(r) ? '' : r; return `${i ? 'Escalated again' : 'Escalated'} on ${day(e.createdAt)}${note ? `: “${note.replace(/\.$/, '')}”` : ' with no note'}`; });
      const what = (DECISION_WORDS[od.kind] ?? od.kind.replace(/_/g, ' '));
      return {
        ...orig,
        headline: `${notes.length ? notes[notes.length - 1] : 'Escalated'}. Decide on ${what} in their place. ${orig.headline}`,
        task: [...(notes.length > 1 ? notes.slice(0, -1).map((n) => ({ k: 'Before', v: n })) : []), ...orig.task],
        narrative: [...notes.map((n) => ({ text: n, warn: true })), ...(orig.narrative ?? [])],
      };
    }
    // A timer's escalation (a wait gone quiet, a deadline near): what it is about, in words.
    const ctx = taskContextOf(input);
    const base = { ...ctx, headline: iso(target.decision.summary.split('\n')[0]), task: ctx.task.map((t) => ({ ...t, v: iso(t.v) })).filter((t) => t.k !== 'Why'), checklist: [], checks: [] };
    // An issue nobody has moved: the least a senior needs to decide on it without opening the case.
    const issueId = /^issue:(.+?):stale:/.exec(target.decision.subject ?? '')?.[1];
    const iss = issueId ? s.issues[issueId] : null;
    if (iss) {
      const last = iss.history?.length ? iss.history[iss.history.length - 1] : null;
      const rows = [
        { k: 'Issue', v: iss.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '') },
        ...(iss.detail ? [{ k: 'Detail', v: iss.detail.slice(0, 400) }] : []),
        { k: 'Raised', v: day(iss.raisedAt) ?? iss.raisedAt.slice(0, 10) },
        { k: 'Last Moved', v: `${day(iss.updatedAt) ?? iss.updatedAt.slice(0, 10)}${last?.what ? `: ${last.what}` : ''}` },
        { k: 'Holding', v: iss.gate === 'none' ? 'Nothing' : cap(String(iss.gate).replace(/_/g, ' ')) },
        ...(iss.resolveBy ? [{ k: 'Resolve By', v: day(iss.resolveBy) ?? iss.resolveBy }] : []),
        ...(iss.party ? [{ k: 'Concerns', v: iss.party }] : []),
        ...(iss.enquiryIds?.length ? [{ k: 'Enquiries', v: `${iss.enquiryIds.length} raised on it` }] : []),
      ];
      // Shown as the account of the issue (the senior decides from it without opening the case), with the checks a stale issue needs.
      const narrative = rows.map((r) => ({ text: `${r.k}: ${iso(r.v).replace(/\s*\(escalates after \d+\)/i, '').replace(/severity → /i, 'marked ')}`, warn: r.k === 'Resolve By' && !!iss.resolveBy && iss.resolveBy < (input.now ?? new Date()).toISOString().slice(0, 10) }));
      const checklist = [
        { text: 'Who owns the next step, and are they moving it?', status: 'open' as const, evidence: [] },
        { text: iss.gate === 'none' ? 'Whether it still matters at all, or can be closed' : `Whether ${iss.gate} can still happen on time with it open`, status: 'open' as const, evidence: [] },
      ];
      return { ...base, narrative, checklist, task: [...rows, ...base.task.filter((t) => !rows.some((r) => r.k === t.k))] };
    }
    return base;
  }
  return taskContextOf(input);
}
const DECISION_WORDS: Record<string, string> = { id_check: 'the ID/AML result', search: 'the search result', enquiry: 'the reply to our enquiry', mortgage: 'the mortgage offer', title: 'the title', report_on_title: 'the report on title', contract: 'the contract', requisition: "HM Land Registry's requisition", proof_of_funds: 'the source of funds', management_pack: 'the management pack', auto_clear: 'a document our checks found clear', bank_details: 'the bank details', note_actions: 'what to record from the note' };

function taskContextOf(input: { state: MatterState; matter: MatterFacts; events: EngineEvent[]; target: ContextTarget; now?: Date; review?: SourceReview | null; statementFacts?: Array<{ documentId: string; fileName: string | null; facts: StatementFactsLite }> | null; crosschecks?: Array<{ check: string; label: string; status: string; message: string }> | null }): TaskContext {
  const { state: s, matter: m, events, target } = input;
  const now = input.now ?? new Date();
  const p = profileOf(s.transactionType);
  const facts: TaskContext['facts'] = [];
  const add = (k: string, v: string | null | undefined) => { if (v) facts.push({ k, v }); };
  const task: TaskContext['task'] = [];
  const addT = (k: string, v: string | null | undefined, warn = false) => { if (v) task.push({ k, v, warn }); };
  const kind = target.kind === 'decision' ? target.decision.kind : target.type;
  const wantsTitle = /title|report_on_title|management_pack|mortgage|contract|exchange|transfer|deed/.test(kind);
  const wantsMoney = /proof_of_funds|bank_details|deposit|funds|completion|payment|redemption/.test(kind);
  const raised = target.kind === 'decision' ? events.find((e) => e.id === target.decision.eventId) ?? null : null;
  const flagLines = (flags: Flag[] | undefined) => (flags ?? []).map((f) => `${f.severity === 'high' ? '‼ ' : f.severity === 'medium' ? '! ' : ''}${f.description ? seeTail(f.description) : f.code.replace(/_/g, ' ').toLowerCase()}`).join(' · ');
  const mask = (d: { sortCode: string; accountNumber: string; accountName: string; firmName: string | null }) => `${d.accountName}${d.firmName ? ` (${d.firmName})` : ''} · ${d.sortCode.replace(/(\d{2})(\d{2})(\d{2})/, '$1-$2-$3')} ····${d.accountNumber.slice(-4)}`;

  // ── The case at a glance: always ──
  const clients = p.side === 'seller' ? m.sellerNames : m.buyerNames;
  const others = p.side === 'seller' ? m.buyerNames : m.sellerNames;
  add('Client', clients?.filter(Boolean).join(' & ') || null);
  add(p.side === 'seller' ? 'Buyer' : p.side === 'buyer' ? 'Seller' : 'Other party', others?.filter(Boolean).join(' & ') || null);
  add('Transaction', p.label);
  const priceFromMatter = m.purchasePrice != null && m.purchasePrice !== '' ? Math.round(Number(String(m.purchasePrice).replace(/[£,\s]/g, '')) * 100) : null;
  add('Price', gbp(s.purchasePricePennies ?? (Number.isFinite(priceFromMatter) ? priceFromMatter : null)));
  add(p.counterparty.replace(/^./, (c) => c.toUpperCase()), m.counterpartySolicitor || null);
  add('Stage', pretty(s.stage).replace(/^./, (c) => c.toUpperCase()));
  // ── Dates: contractual once exchanged, targets before ──
  if (s.exchange.exchangedAt) {
    add('Exchanged', day(s.exchange.exchangedAt));
    // Done: the date, without a countdown.
    add('Completion', s.completion.confirmedAt ? day(s.exchange.completionDate) : withClock(s.exchange.completionDate, now));
  } else if (p.hasExchange) {
    add('Target exchange', withClock(s.targetExchangeDate ?? m.exchangeTargetDate, now));
    add('Target completion', day(s.targetCompletionDate ?? m.completionTargetDate));
  } else {
    add('Target completion', withClock(s.targetCompletionDate ?? m.completionTargetDate, now));
  }
  // ── Conditional: the lender and its offer, the lease, the money, open trouble ──
  if (s.hasLender) {
    const f = s.mortgage.facts;
    add('Lender', f?.lender ?? m.lender ?? null);
    if (f?.amountPennies) add('Advance', gbp(f.amountPennies));
    if (s.completion.confirmedAt) { /* the loan is drawn down: its offer date no longer matters */ }
    else if (f?.expiryDate) add('Offer expires', withClock(f.expiryDate, now));
    else if (s.mortgage.status !== 'not_required') add('Mortgage offer', pretty(s.mortgage.status));
  }
  if (wantsTitle && s.title.facts?.titleNumber) add('Title', `${s.title.facts.titleNumber} · ${s.title.facts.tenure}`);
  if (wantsTitle && (p.tenure === 'leasehold' || s.title.facts?.tenure === 'leasehold')) {
    const l = s.title.facts?.lease;
    if (l?.unexpiredYears != null) add('Lease term left', n(l.unexpiredYears, 'year'));
    if (l?.groundRentPenniesPa != null) add('Ground rent', `${gbp(l.groundRentPenniesPa)} a year${l.groundRentReview ? ` · ${l.groundRentReview}` : ''}`);
    const mp = s.managementPack?.facts;
    if (mp?.serviceChargePenniesPa != null) add('Service charge', `${gbp(mp.serviceChargePenniesPa)} a year`);
    if (mp?.arrearsPennies) add('Arrears', gbp(mp.arrearsPennies));
  }
  if (wantsMoney && s.requireProofOfFunds && s.proofOfFunds.status !== 'not_started') add('Proof of funds', s.proofOfFunds.approvedAt ? 'signed off' : pretty(s.proofOfFunds.status));
  const issues = openIssues(s);
  if (issues.length) add('Open issues', issues.slice(0, 3).map((i) => i.title).join('; ') + (issues.length > 3 ? ` +${issues.length - 3}` : ''));

  // ── The task itself ──
  let headline = '';
  let checks: string[] = [];
  let subjectKey: string | null = null;
  let prefix: string | null = null;
  const gateId: GateId | null = GATE_FOR[target.kind === 'decision' ? target.decision.kind : target.type] ?? null;
  if (target.kind === 'decision') {
    const d = target.decision;
    subjectKey = d.subject ? d.subject.split(':').pop() ?? null : null;
    prefix = KIND_PREFIX[d.kind] ?? null;
    const rp = (raised?.payload ?? {}) as Record<string, unknown>;
    if (d.kind === 'search') {
      const st = subjectKey as SearchType;
      const sr = s.searches[st];
      const flags = (raised?.type === 'search_flagged' ? (rp as Payloads['search_flagged']).flags : sr?.flags) ?? [];
      headline = `${SEARCH_LABEL[st] ?? st} came back ${flags.length ? `with ${n(flags.length, 'point')}: ${flagWords(flags)}` : 'clear'}.`;
      addT('Search', SEARCH_LABEL[st] ?? st);
      addT('Ordered', day(sr?.orderedAt));
      addT('Returned', day(sr?.returnedAt));
      addT('Points', flagLines(flags), flags.some((f) => f.severity === 'high'));
      const sf = sr?.facts?.summaryFields ?? {};
      const keyEntries = Object.entries(sf).filter(([, v]) => v !== null && v !== '' && v !== false).slice(0, 6).map(([k, v]) => `${pretty(k)}: ${String(v)}`).join(' · ');
      addT('Key entries', keyEntries || null);
      if (sr && sr.cycle > 1) addT('Cycle', `re-ordered (cycle ${sr.cycle})`);
      checks = SEARCH_CHECKS[st] ?? [];
    } else if (d.kind === 'enquiry') {
      const q = s.enquiries[subjectKey ?? ''];
      const raisedEv = events.find((e) => e.type === 'enquiry_raised' && (e.payload as { enquiryId?: string }).enquiryId === subjectKey);
      const replyEv = [...events].reverse().find((e) => e.type === 'enquiry_reply_received' && (e.payload as { enquiryId?: string }).enquiryId === subjectKey);
      const rf = replyEv ? (replyEv.payload as Payloads['enquiry_reply_received']).facts : null;
      const origin = raisedEv ? (raisedEv.payload as Payloads['enquiry_raised']).origin : null;
      const flags = raised?.type === 'enquiry_reply_flagged' ? (rp as Payloads['enquiry_reply_flagged']).flags : [];
      headline = q ? `Reply to enquiry ${enquiryRef(q.enquiryId)}, ${q.subject}: ${rf?.status === 'partial' ? 'answers part of it' : rf?.status === 'refused' ? 'declines to answer' : rf?.status === 'unclear' ? 'is unclear' : rf?.status === 'answered' ? 'answers it' : 'needs reading'}.` : `Reply to enquiry ${subjectKey ?? ''}.`;
      addT('Enquiry', q ? `${enquiryRef(q.enquiryId)} · ${q.subject}` : subjectKey);
      addT('Reply', rf?.replyText ? `“${rf.replyText}”` : null);
      addT('Raised', raisedEv ? `${day(raisedEv.createdAt)}${raisedEv.actor === 'system' ? ' by the rules' : ' by hand'}${origin?.issueId ? ` from issue ${origin.issueId}` : origin?.followUpOf ? ` as a follow-up to ${origin.followUpOf}` : ''}` : null);
      addT('Reply received', day(replyEv?.createdAt ?? q?.repliedAt));
      addT('Reply reads as', rf ? `${rf.status}${rf.confidence < 0.85 ? ` (read with ${Math.round(rf.confidence * 100)}% confidence)` : ''}` : null, rf?.status === 'refused' || rf?.status === 'unclear');
      addT('Points', flagLines(flags.length ? flags : rf?.issues), flags.some((f) => f.severity === 'high'));
      const others = Object.values(s.enquiries).filter((e) => e.enquiryId !== subjectKey && (e.status === 'raised' || e.status === 'flagged'));
      addT('Other enquiries open', others.length ? others.map((e) => `${e.enquiryId} ${e.status === 'flagged' ? '(reply in)' : '(awaiting reply)'}`).join(', ') : null);
      checks = KIND_CHECKS.enquiry;
    } else if (d.kind === 'mortgage') {
      const f = s.mortgage.facts;
      const flags = raised?.type === 'mortgage_condition_flagged' ? (rp as Payloads['mortgage_condition_flagged']).flags : [];
      const flagged = flags.length ? flags.length : (f?.conditions ?? []).filter((c) => !c.standard).length;
      headline = `${f?.lender ?? m.lender ?? 'The lender'}'s offer${f?.amountPennies ? ` of ${gbp(f.amountPennies)}` : ''}: ${n(flagged, 'point')} the rules could not clear.`;
      addT('Lender', f?.lender ?? m.lender ?? null);
      addT('Advance', gbp(f?.amountPennies));
      if (f?.expiryDate) {
        const te = p.hasExchange ? s.targetExchangeDate ?? m.exchangeTargetDate : s.targetCompletionDate ?? m.completionTargetDate;
        const milestone = p.hasExchange ? 'target exchange' : 'target completion';
        const dte = te ? Math.ceil((new Date(f.expiryDate).getTime() - new Date(te).getTime()) / 86_400_000) : null;
        addT('Expires', `${withClock(f.expiryDate, now)}${dte != null ? dte < 0 ? ` · ${-dte} days BEFORE ${milestone}` : ` · ${dte} days after ${milestone}` : ''}`, dte != null && dte < 28);
      }
      addT('Conditions flagged', flagLines(flags) || (f?.conditions ?? []).filter((c) => !c.standard).map((c) => c.text).join(' · ') || null, flags.some((x) => x.severity === 'high'));
      addT('Standard conditions cleared', f ? String(f.conditions.filter((c) => c.standard).length) : null);
      if (s.mortgage.status === 'awaiting' || s.mortgage.status === 'not_required') addT('Offer now', 'withdrawn or replaced since this was raised. Check the current offer before deciding', true);
      checks = KIND_CHECKS.mortgage;
    } else if (d.kind === 'title' && leaseSourced(s, d)) {
      const l = s.title.lease!;
      const flags = raised?.type === 'title_flagged' ? (rp as Payloads['title_flagged']).flags : leaseFlags(l, s.lenderRequirements?.minUnexpiredYears ?? null);
      headline = `Lease${l.demise ? ` of ${l.demise}` : ''}: ${l.unexpiredYears != null ? `${n(l.unexpiredYears, 'year')} unexpired` : 'term not read'}${l.groundRentPenniesPa != null ? `, ground rent ${gbp(l.groundRentPenniesPa)} a year` : ''}${flags.length ? `. ${n(flags.length, 'point')} to decide.` : '.'}`;
      for (const [k, v, warn] of leaseRows(l, flags)) addT(k, v, warn);
      addT('Points', flagLines(flags), flags.some((x) => x.severity === 'high'));
      checks = KIND_CHECKS.lease;
    } else if (d.kind === 'title') {
      const f = s.title.facts;
      const flags = raised?.type === 'title_flagged' ? (rp as Payloads['title_flagged']).flags : [];
      const entries = [f?.restrictions.length ? n(f.restrictions.length, 'restriction') : null, f?.charges.length ? n(f.charges.length, 'charge') : null, f?.covenants.length ? n(f.covenants.length, 'covenant') : null].filter(Boolean) as string[];
      headline = f ? `Title ${f.titleNumber} (${f.tenure}): ${entries.length ? entries.join(', ') : 'no restrictions, charges or covenants'}.` : 'The official copies need reading by hand.';
      addT('Title', f ? `${f.titleNumber} · ${f.tenure}${p.tenure !== 'any' && f.tenure !== 'unknown' && f.tenure !== p.tenure ? ` (instruction says ${p.tenure})` : ''}` : null, !!f && p.tenure !== 'any' && f.tenure !== 'unknown' && f.tenure !== p.tenure);
      addT('Restrictions', f?.restrictions.length ? f.restrictions.map((r) => r.text).join(' · ') : null);
      addT('Charges', f?.charges.length ? f.charges.map((r) => r.text).join(' · ') : null);
      addT('Covenants', f?.covenants.length ? f.covenants.map((r) => r.text).join(' · ') : null);
      if (f?.lease) addT('Lease', [f.lease.unexpiredYears != null ? `${f.lease.unexpiredYears} years left` : null, f.lease.groundRentPenniesPa != null ? `ground rent ${gbp(f.lease.groundRentPenniesPa)} a year` : null, f.lease.groundRentReview, f.lease.landlord ? `landlord ${f.lease.landlord}` : null].filter(Boolean).join(' · '), (f.lease.unexpiredYears ?? 99) < 85);
      addT('Points', flagLines(flags), flags.some((x) => x.severity === 'high'));
      checks = KIND_CHECKS.title;
    } else if (d.kind === 'id_check') {
      const f = raised?.type === 'id_check_flagged' ? (rp as Payloads['id_check_flagged']).facts : null;
      if (f?.source === 'document') {
        const problems = f.flags.filter((x) => x.code !== 'ID_DOCUMENT_ONLY' && x.severity !== 'low' && x.severity !== 'info');
        headline = f.notIdentity || !f.identity ? 'The file sent as ID is not an identity document.' : problems.length ? `${ID_DOCUMENT_TYPE[f.identity.documentType]} received: ${problems.map((x) => x.description.replace(/\.$/, '')).join('; ')}.` : `${ID_DOCUMENT_TYPE[f.identity.documentType]} for ${f.identity.fullName} received; it matches the client and is in date. Confirm it against the original.`;
        addT('Document', describeIdDocument(f), !!f.notIdentity);
        addT('Name', f.identity ? `${f.identity.fullName}${f.nameCheck?.matches ? ` · matches ${f.nameCheck.client}` : ' · does not match the client'}` : null, !f.nameCheck?.matches);
        addT('Clients', (p.side === 'seller' ? m.sellerNames : m.buyerNames)?.filter(Boolean).join(' & ') || null);
        checks = ['It is an identity document', "The name is the client's", 'In date', 'Readable, with the photo and the whole document visible', 'Seen against the original, or an electronic check run'];
      } else {
      const idWho = d.subject && s.partyChecks[d.subject] ? s.partyChecks[d.subject].label : (p.side === 'seller' ? m.sellerNames : m.buyerNames)?.filter(Boolean).join(' & ') || 'the client';
      headline = `The ID/AML check on ${idWho} ${f?.outcome === 'clear' ? 'came back clear' : f?.outcome === 'fail' ? 'failed' : 'was referred: the provider could not verify them on its own'}${f?.flags?.length ? `. ${f.flags.map((x) => (x.description || x.code.replace(/_/g, ' ')).replace(/\.$/, '')).join('; ')}` : ''}.`;
      addT('Provider', f?.provider ?? null);
      addT('Outcome', f?.outcome ? ({ clear: 'Clear', refer: 'Referred', fail: 'Failed' } as Record<string, string>)[f.outcome] : null, f?.outcome === 'fail');
      addT('Points', flagLines(f?.flags), (f?.flags ?? []).some((x) => x.severity === 'high'));
      addT('Clients', (p.side === 'seller' ? m.sellerNames : m.buyerNames)?.filter(Boolean).join(' & ') || null);
      checks = KIND_CHECKS.id_check;
      }
    } else if (d.kind === 'proof_of_funds') {
      const f = s.proofOfFunds.facts;
      headline = f ? `Declared ${gbp(f.totalDeclaredPennies)}${f.requiredPennies != null ? ` against ${gbp(f.requiredPennies)} needed` : ''}${f.shortfallPennies ? `; shortfall ${gbp(f.shortfallPennies)}` : ''}${f.giftedPennies ? `; ${gbp(f.giftedPennies)} gifted` : ''}.` : 'Proof of funds submitted.';
      addT('Declared by', f?.declarantName ?? null);
      addT('Needed', f?.requiredPennies != null ? `${gbp(f.requiredPennies)} (price ${gbp(f.purchasePricePennies)} less mortgage ${gbp(f.mortgageAdvancePennies ?? 0)}${f.sdltEstimatePennies ? ` plus Stamp Duty ${gbp(f.sdltEstimatePennies)}` : ''})` : null);
      addT('Declared', gbp(f?.totalDeclaredPennies));
      addT('Shortfall', f?.shortfallPennies ? gbp(f.shortfallPennies) : null, !!f?.shortfallPennies);
      addT('Sources', f?.sources?.length ? f.sources.map((x) => `${pretty(x.kind)} ${gbp(x.amountPennies)}${x.gift ? ' (gift)' : ''}${x.overseas ? ' (overseas)' : ''}${x.evidenceCount ? '' : ': no evidence'}`).join(' · ') : null);
      addT('Risk', s.proofOfFunds.risk ?? null, s.proofOfFunds.risk === 'enhanced');
      const oq = Object.values(s.proofOfFunds.queries ?? {}).filter((q) => q.status === 'draft' || q.status === 'sent');
      addT('Open queries', oq.length ? oq.map((q) => `${q.id} (${q.status})`).join(', ') : null, oq.length > 0);
      addT('Round', String(s.proofOfFunds.rounds || 1));
      checks = KIND_CHECKS.proof_of_funds;
    } else if (d.kind === 'bank_details') {
      const b = s.bankDetails[subjectKey ?? ''] ?? Object.values(s.bankDetails).find((x) => x.decisionEventId === d.eventId) ?? null;
      const prev = b?.supersedesId ? s.bankDetails[b.supersedesId] : null;
      const payee = ({ lender: 'the lender', seller_solicitor: "the seller's solicitor", buyer_solicitor: "the buyer's solicitor", client: 'the client', estate_agent: 'the estate agent', hmrc: 'HMRC', firm_client_account: 'our client account' } as Record<string, string>)[b?.payeeKind ?? ''] ?? pretty(b?.payeeKind ?? 'the payee').toLowerCase();
      headline = b ? `${prev ? 'Changed' : 'New'} bank details for ${payee}${b.payeeRef ? ` (${b.payeeRef})` : ''}, sent by ${pretty(b.sourceChannel).toLowerCase()}. Confirm them by phone on a number you find yourself before any money goes.` : d.summary.split('\n')[0].slice(0, 200);
      addT('Payee', b ? `${pretty(b.payeeKind)}${b.payeeRef ? ` · ${b.payeeRef}` : ''}` : null);
      addT('New details', b ? mask(b.details) : null);
      addT('Previously on file', prev ? `${mask(prev.details)} · ${prev.verifiedAt ? `verified ${day(prev.verifiedAt)}` : prev.status === 'superseded' ? 'never verified' : prev.status}` : b ? 'nothing for this payee' : null, !!prev);
      addT('Arrived by', b ? `${pretty(b.sourceChannel)} on ${day(b.recordedAt)}${b.recordedBy === 'external' ? ', from outside' : b.recordedBy === 'system' || b.recordedBy === 'ai' ? ', read by the system' : ', recorded by a person'}` : null);
      addT('Payments due to this payee', b ? (b.payeeKind === 'seller_solicitor' && p.side === 'buyer' ? 'completion monies' : b.payeeKind === 'lender' ? 'redemption' : b.payeeKind === 'client' ? 'balance after completion' : 'none tracked') : null);
      checks = KIND_CHECKS.bank_details;
    } else if (d.kind === 'report_on_title') {
      const basedOn = raised?.type === 'report_on_title_drafted' ? (rp as Payloads['report_on_title_drafted']).basedOn : [];
      const pendingBits = [
        ...Object.values(s.enquiries).filter((e) => e.status === 'raised' || e.status === 'flagged').map((e) => `enquiry ${e.enquiryId}`),
        ...Object.values(s.searches).filter((x) => x.status === 'ordered' || x.status === 'flagged').map((x) => `${x.searchType} search`),
        ...(s.hasLender && s.mortgage.status !== 'cleared' && s.mortgage.status !== 'reviewed' ? ['mortgage offer'] : []),
        ...(s.requireProofOfFunds && !s.proofOfFunds.approvedAt ? ['proof of funds'] : []),
      ];
      headline = `Draft report on title${basedOn.length ? `, written from ${n(basedOn.length, 'document')} on the file` : ''}. ${pendingBits.length ? `${n(pendingBits.length, 'item')} ${pendingBits.length === 1 ? 'has' : 'have'} not come in yet, so the report must say ${pendingBits.length === 1 ? 'it is' : 'they are'} outstanding.` : 'Everything it covers has come in.'} Read it as the client will before it goes.`;
      addT('Drafted', raised ? day(raised.createdAt) : null);
      addT('Based on', basedOn.length ? `${basedOn.length} documents (title, searches, replies filed to date)` : null);
      addT('Still open, not in the report', pendingBits.length ? pendingBits.join(', ') : null, pendingBits.length > 0);
      checks = KIND_CHECKS.report_on_title;
    } else if (d.kind === 'proposal') {
      const pr = s.proposals[d.eventId] ?? Object.values(s.proposals).find((x) => x.eventId === d.eventId) ?? null;
      const det = (pr?.detail ?? (rp as { detail?: Record<string, unknown> }).detail ?? {}) as Record<string, unknown>;
      const action = pr?.action ?? (rp as { action?: string }).action ?? d.subject ?? '';
      const side = p.side;
      const brief = proposalBrief({ s, action, detail: det, events, summary: d.summary ?? '', names: { counterpartySolicitor: m.counterpartySolicitor, lender: m.lender, agent: m.counterpartyAgent, clients: ((side === 'seller' ? m.sellerNames : m.buyerNames) ?? []).filter(Boolean) as string[] } });
      headline = brief.headline;
      for (const [k, v, warn] of brief.rows) addT(k, v, !!warn);
      addT('Proposed', day(pr?.proposedAt ?? raised?.createdAt));
      checks = KIND_CHECKS.proposal;
    } else if (d.kind === 'auto_clear') {
      // Proposed (nothing cleared until a person says so) or already cleared and up for confirming: the same reading either way.
      const ac = raised?.type === 'auto_clear_review_raised' || raised?.type === 'auto_clear_proposed' ? (rp as Payloads['auto_clear_review_raised']) : null;
      headline = raised?.type === 'auto_clear_proposed'
        ? `${clearedWhat(ac?.subFlow, ac?.subject ?? d.subject ?? '', s)} passed our checks. Approve to clear it, or escalate.`
        : `${clearedWhat(ac?.subFlow, ac?.subject ?? d.subject ?? '', s)} passed our checks. Confirm it, or send it back.`;
      addT('Found', plainReasons(ac?.reasons).join('; ') || null);
      checks = KIND_CHECKS.auto_clear;
    } else if (d.kind === 'contract' && contractTermsOf(events, d)) {
      const cr = contractReview(s, contractTermsOf(events, d)!, m, d.sourceDocumentId ?? null);
      headline = cr.headline;
      for (const [k, v, warn] of cr.rows) addT(k, v, warn);
      checks = [];
    } else if (d.kind === 'management_pack' && s.managementPack.facts) {
      const f = s.managementPack.facts;
      const bits = [f.serviceChargePenniesPa != null ? `service charge ${gbp(f.serviceChargePenniesPa)} a year` : null, f.groundRentPenniesPa != null ? `ground rent ${gbp(f.groundRentPenniesPa)}` : null, f.reserveFundPennies != null ? `reserve fund ${gbp(f.reserveFundPennies)}` : null, f.arrearsPennies ? `arrears ${gbp(f.arrearsPennies)}` : null].filter(Boolean);
      const asks = [f.majorWorksPlanned || f.majorWorks ? `major works: ${f.majorWorks ?? 'planned'}` : null, f.section20Notice ? 'a section 20 consultation is under way' : null, f.consentsRequired ? `on sale the landlord requires: ${f.consentsRequired.replace(/^./, (c) => c.toLowerCase())}` : null, f.disputes ? `disputes: ${f.disputes}` : null].filter(Boolean);
      headline = `Management pack${f.managingAgent ? ` from ${f.managingAgent}` : ''}: ${bits.join(', ') || 'the figures could not be read'}.${asks.length ? ` ${String(asks.join('; ')).replace(/^./, (c) => c.toUpperCase())}.` : ''}`;
      addT('Requested', day(s.managementPack.requestedAt));
      addT('Landlord', f.landlord ?? null);
      addT('Service charge', f.serviceChargePenniesPa != null ? `${gbp(f.serviceChargePenniesPa)} a year${f.serviceChargePeriod ? ` (${f.serviceChargePeriod})` : ''}${f.serviceChargeProportion ? ` · share ${f.serviceChargeProportion}` : ''}` : null);
      checks = KIND_CHECKS.management_pack;
    } else if (d.kind === 'escalation') {
      const es = raised?.type === 'escalation_raised' ? (rp as Record<string, unknown>) : {};
      headline = `Escalated: ${pretty(String(es.waitKey ?? es.kind ?? d.subject ?? ''))}${es.subject ? ` ${es.subject}` : ''}.`;
      addT('Why', (es.reason as string) ?? d.summary.split('\n')[0]);
      const w = openWaits(s).find((x) => x.key === es.waitKey && (!es.subject || x.subject === es.subject));
      if (w) addT('Outstanding since', `${day(w.openedAt)} · chased ${w.chasesSentAt.length}×`, true);
      checks = KIND_CHECKS.escalation;
    } else {
      headline = d.summary.split('\n')[0].slice(0, 200);
      checks = KIND_CHECKS[d.kind] ?? [];
    }
  } else {
    subjectKey = target.subject ?? null;
    prefix = target.type.replace(/_(received|sent|executed|submitted|confirmed|generated|held|approved|exchanged|redeemed|served|recorded)$/, '');
    checks = COMMAND_CHECKS[target.type] ?? [];
    headline = `Recording ${pretty(target.type)} at ${pretty(s.stage)}.`;
  }

  // ── The read of the source: was every page read, and which facts the page text could not confirm ──
  const rv = input.review;
  if (rv && rv.pages > 0) {
    const bits = [`${rv.read} of ${rv.pages} page${rv.pages === 1 ? '' : 's'} read`];
    if (rv.withFacts) bits.push(`${rv.withFacts} with facts`);
    if (rv.unreadable) bits.push(`${rv.unreadable} unreadable`);
    if (rv.unattested) bits.push(`${rv.unattested} not attested`);
    if (!rv.textLayer) bits.push('no text layer, quotes unchecked');
    task.unshift({ k: 'Read', v: bits.join(' · '), warn: !rv.complete || rv.unreadable > 0 });
    if (rv.facts) task.push({ k: 'Facts checked', v: `${rv.verified} of ${rv.facts} quotes found on the page${rv.unverified.length ? ` · unconfirmed: ${rv.unverified.slice(0, 4).map((u) => `${u.key.split('.').slice(-1)[0]} (${u.note ?? 'no quote'})`).join(', ')}${rv.unverified.length > 4 ? ` +${rv.unverified.length - 4}` : ''}` : ''}`, warn: rv.verified < rv.facts && rv.textLayer });
  }

  // ── Cross-checks: documents that disagree with each other or the case record ──
  for (const c of (input.crosschecks ?? []).filter((x) => x.status === 'mismatch')) task.push({ k: 'Documents disagree', v: c.message, warn: true });

  // ── History: what already happened on this subject ──
  const touches = (e: EngineEvent) => {
    if (e.type === 'decision_source_opened') return false;
    const pl = e.payload as Record<string, unknown>;
    if (subjectKey && [pl.searchType, pl.enquiryId, pl.subject, pl.requestId, pl.bankDetailsId, pl.draftId].includes(subjectKey)) return true;
    return !!prefix && e.type.startsWith(prefix);
  };
  const who = (a: string) => (a === 'system' || a === 'ai' ? '' : a === 'external' ? ' · from outside' : ' · by hand');
  const history = events.filter(touches).slice(-8).map((e) => ({ at: e.createdAt, what: `${pretty(e.type)}${who(e.actor)}` }));

  // ── Related: the rest of the case that bears on this ──
  const related: string[] = [];
  if (s.hasLender && s.mortgage.facts?.expiryDate) { const d = daysUntil(s.mortgage.facts.expiryDate, now); if (d != null && d <= 30) related.push(d < 0 ? 'Mortgage offer has expired' : `Mortgage offer expires in ${n(d, 'day')}`); }
  if (!s.exchange.exchangedAt && p.hasExchange) { const d = daysUntil(s.targetExchangeDate ?? m.exchangeTargetDate, now); if (d != null && d <= 14) related.push(d < 0 ? 'Target exchange has passed' : `Target exchange in ${n(d, 'day')}`); }
  for (const dd of pendingDecisions(s)) {
    if (target.kind === 'decision' && dd.eventId === target.decision.eventId) continue;
    if (dd.kind === 'auto_clear' || dd.kind === 'proposal') continue;
    const subj = dd.subject ? dd.subject.split(':').pop() ?? '' : '';
    related.push(`Also waiting on you: ${pretty(dd.kind)}${subj && subj.length <= 16 ? ` ${subj}` : ''}`);
  }
  for (const w of askedWaits(s)) related.push(`Waiting on ${pretty(w.key)}${w.subject && !/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(w.subject) ? ` ${w.subject}` : ''} since ${day(w.openedAt)}${w.chasesSentAt.length ? `, chased ${w.chasesSentAt.length}×` : ''}`);

  // ── What this unblocks ──
  let unblocks: string | null = null;
  if (gateId && s.enrolled) {
    const g = gate(s, gateId);
    // Everything else the gate needs: this task's own line is dropped, so the list is what remains after it.
    const noun = target.kind === 'command' ? target.type.split('_')[0].replace(/s$/, '') : null;
    const mine = (line: string) =>
      (subjectKey ? line.includes(`(${subjectKey})`) : false) ||
      (target.kind === 'decision' && line.includes(`${pretty(target.decision.kind)} decision pending`) && !line.includes('(')) ||
      (!!noun && line.toLowerCase().startsWith(noun));
    const tidy = (line: string) => line.replace(/\s*\((?:[a-z]+-)?[0-9a-f-]{20,}\)/g, '').replace(/\s+(?:[a-z]+-)?[0-9a-f]{8}-[0-9a-f-]{27,}/g, '').replace(/\s*\(chased 0×\)/g, '');
    const rest = whyNot(s, gateId).filter((line) => !mine(line)).map(tidy);
    unblocks = g.ready ? `${g.label}: ready.` : rest.length === 0 ? `This is the last thing before ${g.label.toLowerCase()}.` : `${g.label} still needs ${n(rest.length, 'other thing')}: ${rest.slice(0, 4).join('; ')}${rest.length > 4 ? '…' : ''}`;
  }

  const built = target.kind === 'decision' ? buildChecklist(s, target.decision, checks, raised, { crosschecks: input.crosschecks ?? [], review: input.review ?? null, statementFacts: input.statementFacts ?? [], matter: m, now }) : { checklist: checks.map((text) => ({ text, status: 'open' as const, evidence: [] })), narrative: [], files: [], passed: [], submitted: null };
  if (target.kind === 'decision' && target.decision.kind === 'proof_of_funds' && s.proofOfFunds.facts) {
    const f = s.proofOfFunds.facts;
    const srcs = f.sources.map((src) => `${gbp(src.amountPennies)} ${src.kind === 'gift' && src.gift ? `gift from ${src.gift.donorName}${src.gift.donorRelationship ? ` (${src.gift.donorRelationship})` : ''}` : pretty(src.kind).toLowerCase()}`);
    const list = srcs.length <= 1 ? srcs.join('') : `${srcs.slice(0, -1).join(', ')} and ${srcs[srcs.length - 1]}`;
    headline = `${f.declarantName ?? 'The client'} declares ${list || 'no sources'}${f.requiredPennies != null ? ` against ${gbp(f.requiredPennies)} needed` : ''}${f.shortfallPennies ? `: ${gbp(f.shortfallPennies)} short` : f.requiredPennies != null ? ', which covers it' : ''}.`;
  }
  return { headline, task, facts, checks, checklist: built.checklist, narrative: built.narrative, files: built.files ?? [], passed: built.passed ?? [], submitted: built.submitted ?? null, history, related: related.slice(0, 6), unblocks };
}

const STOP = new Set(['the', 'and', 'with', 'from', 'that', 'this', 'what', 'against', 'every', 'their', 'where', 'which', 'does', 'into', 'been', 'have', 'client', 'clients', 'lender', 'source', 'sources']);
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));
// A restriction read before the reader stopped repeating its own label ("… register): RESTRICTION: No disposition…") reads once.
const seeTail = (t: string) => t.replace(/(\([A-C] register\):\s*)RESTRICTION:\s*/i, '$1').replace(/\s*\((?:see|at) [^)]*\)\s*$/i, '');
const flagsOf = (raised: EngineEvent | null): Flag[] => {
  const p = (raised?.payload ?? {}) as { flags?: Flag[]; facts?: { flags?: Flag[]; issues?: Flag[]; conditions?: Array<{ code: string; text: string; standard?: boolean; locator?: Flag['locator'] }>; restrictions?: Array<{ code: string; text: string; locator?: Flag['locator'] }>; charges?: Array<{ code: string; text: string; locator?: Flag['locator'] }>; covenants?: Array<{ code: string; text: string; locator?: Flag['locator'] }> } };
  if (Array.isArray(p.flags) && p.flags.length) return p.flags;
  const f = p.facts;
  if (!f) return [];
  if (Array.isArray(f.flags) && f.flags.length) return f.flags;
  if (Array.isArray(f.issues) && f.issues.length) return f.issues;
  const out: Flag[] = [];
  for (const c of f.conditions ?? []) if (!c.standard) out.push({ code: c.code, severity: 'medium', description: c.text, locator: c.locator });
  for (const [label, arr] of [['restriction', f.restrictions], ['charge', f.charges], ['covenant', f.covenants]] as const) for (const e of arr ?? []) out.push({ code: e.code, severity: 'low', description: `${label}: ${e.text}`, locator: e.locator });
  return out;
};

type Ev = ChecklistItem['evidence'][number];
interface BuildExtras { crosschecks: Array<{ check: string; label: string; status: string; message: string }>; review: SourceReview | null; statementFacts: Array<{ documentId: string; fileName: string | null; facts: StatementFactsLite }>; matter: MatterFacts; now: Date }
const item = (text: string, status: ChecklistItem['status'], evidence: Ev[] = []): ChecklistItem => ({ text, status, evidence });
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '');
const monthName = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'short' });

/**
 * The checks with the evidence the file holds for each: what a careful paralegal would put in
 * front of the conveyancer, kind by kind, and nothing the form or the rules have already settled.
 */
type Built = { checklist: ChecklistItem[]; narrative: Ev[]; files?: TaskContext['files']; passed?: PassedCheck[]; submitted?: TaskContext['submitted'] };
function buildChecklist(s: MatterState, d: DecisionState, checks: string[], raised: EngineEvent | null, x: BuildExtras): Built {
  // An email's task: the email is the conversation beside it, and the lines are the task; no source card, no "read" line.
  if (d.kind === 'note_actions') return { checklist: [], narrative: [], files: [], passed: [], submitted: null };
  const raw = buildChecklistItems(s, d, checks, raised, x);
  if (!Array.isArray(raw)) return { ...raw, checklist: asFindings(raw.checklist) };
  const built = asFindings(raw);
  // Every other kind: the source document as a card of its own, and who put it in front of the firm; under the warnings,
  // the rules it passed and what each rests on (passed-checks.ts).
  const rp = (raised?.payload ?? {}) as Record<string, unknown>;
  const facts = d.kind === 'contract' ? rp.terms : rp.facts;
  const passed = passedChecks({ s, d, facts, docId: d.sourceDocumentId ?? null, crosschecks: x.crosschecks, now: x.now, targetDate: s.targetExchangeDate ?? x.matter.exchangeTargetDate ?? null, review: x.review ? { pages: x.review.pages, read: x.review.read } : null });
  // The file card says what the document is; a line a warning already says is not said again under it.
  // Compared without a "Covenant: " style label or a code, so the card does not repeat a warning in other words.
  const bare = (t: string) => t.trim().toLowerCase().replace(/^(?:[a-z][a-z ]{2,20}|[a-z]{1,3}\d+(?:\.\d+)*):\s*/, '').replace(/^restriction:\s*/, '');
  const said = new Set(built.flatMap((i) => [i.text, ...i.evidence.map((e) => e.text)]).map(bare));
  const files = sourceFile(s, d, raised, x).map((f) => ({ ...f, lines: f.lines.filter((l) => !said.has(bare(l.text))) }));
  return { checklist: built, narrative: [], files, submitted: receivedLine(d, raised), passed };
}

/**
 * A warning says what is wrong, not what to check: a flagged line whose finding is one line of its evidence ("The proof
 * of address (Flat 2, …) is not the address given") is titled with that finding, and the check it came from is not repeated.
 * A line with several findings (three restrictions) keeps its heading and lists them.
 */
function asFindings(items: ChecklistItem[]): ChecklistItem[] {
  // Only a generic check question gives way to its finding; a heading that already names its subject (an indemnity
  // policy, a lease term) keeps it, so the warning still says what it is about.
  const generic = new Set<string>([...Object.values(KIND_CHECKS).flat(), ...Object.values(COMMAND_CHECKS).flat(), ...Object.values(SEARCH_CHECKS).flat()]);
  return items.map((it) => {
    if (it.status !== 'flag' || !generic.has(it.text)) return it;
    const warn = it.evidence.filter((e) => e.warn);
    if (warn.length !== 1) return it;
    const finding = warn[0].text.replace(/^\s*[·•-]\s*/, '').trim();
    if (!finding || finding.length > 220) return it;
    return { ...it, text: finding.replace(/^./, (c) => c.toUpperCase()), link: warn[0].documentId ? { documentId: warn[0].documentId, page: warn[0].page ?? null, quote: warn[0].quote ?? null } : it.link, evidence: it.evidence.filter((e) => e !== warn[0]) };
  });
}

/** "Search result received 11 Sept" / "Offer read 2 Sept": who or what put this decision in front of a person, and when. */
function receivedLine(d: DecisionState, raised: EngineEvent | null): TaskContext['submitted'] {
  const at = raised?.createdAt ?? d.createdAt ?? null;
  const by: Record<string, string> = { search: 'Search result received', enquiry: 'Reply received', mortgage: 'Mortgage offer received', title: 'Official copies received', id_check: 'ID/AML result received', management_pack: 'Management pack received', report_on_title: 'Draft ready for approval', bank_details: 'Bank details received', proposal: 'Proposed', auto_clear: 'Cleared by the rules', escalation: 'Escalated', requisition: 'Requisition received', note_actions: 'Note read' };
  return { by: by[d.kind] ?? 'Raised', at };
}

/** The source document as one card: what it is in a line, and the entries on it worth a look. */
function sourceFile(s: MatterState, d: DecisionState, raised: EngineEvent | null, x: BuildExtras): TaskContext['files'] {
  const docId = d.sourceDocumentId ?? null;
  if (!docId) return [];
  const rp = (raised?.payload ?? {}) as Record<string, unknown>;
  const label = d.citations.find((c) => c.documentId === docId && !/^[A-Z0-9_]+(?::[A-Z0-9_]+)*(?: —|:) /.test(c.label))?.label?.replace(/(?: —|:) full document$/, '') ?? null;
  const KIND_TITLE: Record<string, string> = { enquiry: 'Reply', mortgage: 'Mortgage offer', title: 'Official copies', contract: 'Draft contract', id_check: 'ID/AML result', management_pack: 'Management pack', bank_details: 'Bank details', proposal: 'Proposal', auto_clear: 'Document', escalation: 'Escalation', requisition: 'Requisition' };
  const title = label ?? KIND_TITLE[d.kind] ?? pretty(d.kind);
  const flagLines = (flags: Flag[] | undefined): Ev[] => (flags ?? []).map((fl) => ({ text: seeTail(fl.description), documentId: docId, page: fl.locator?.page ?? null, quote: fl.locator?.quote ?? fl.locator?.section ?? null, warn: fl.severity === 'high' || fl.severity === 'medium' }));
  const rv = x.review;
  const read = rv?.pages ? `${rv.read} of ${n(rv.pages, 'page')} read` : null;
  if (d.kind === 'contract' && rp.terms) {
    const t = rp.terms as Partial<ContractFacts>;
    const g = (p: number | null | undefined) => (p != null ? `£${(p / 100).toLocaleString('en-GB')}` : null);
    return [{ documentId: docId, title: 'Draft contract', summary: [t.pricePennies != null ? `price ${g(t.pricePennies)}` : null, t.depositPennies != null ? `deposit ${g(t.depositPennies)}` : null, t.specialConditions?.length ? n(t.specialConditions.length, 'special condition') : 'standard conditions only', read].filter(Boolean).join(', '), lines: [], warn: !!t.flags?.length }];
  }
  if (d.kind === 'search') {
    const st = d.subject?.replace(/^search:/, '') ?? (rp.searchType as string | undefined) ?? '';
    const sr = s.searches[st] ?? null;
    const flags = sr?.facts?.flags ?? (rp.facts as { flags?: Flag[] } | undefined)?.flags ?? [];
    return [{ documentId: docId, title: `${st || 'Search'} search result`, summary: [sr?.returnedAt ? `returned ${day(sr.returnedAt)}` : null, read, flags.length ? n(flags.length, 'point') : 'nothing flagged'].filter(Boolean).join(', '), lines: flagLines(flags), warn: flags.length > 0 }];
  }
  if (d.kind === 'enquiry') {
    const f = rp.facts as { enquiryId?: string; status?: string; issues?: Flag[] } | undefined;
    return [{ documentId: docId, title, summary: [`Reply to ${f?.enquiryId ? `enquiry ${enquiryRef(f.enquiryId)}` : 'the enquiry'}`, f?.status ? (f.status === 'answered' ? 'answers it' : f.status === 'partial' ? 'answers part of it' : f.status === 'refused' ? 'declines to answer' : 'unclear') : null, read].filter(Boolean).join(', '), lines: flagLines(f?.issues), warn: f?.status !== 'answered' }];
  }
  if (d.kind === 'mortgage') {
    const f = s.mortgage.facts;
    const special = f?.conditions.filter((c) => !c.standard) ?? [];
    return [{ documentId: docId, title, summary: [f?.lender ? `Offer from ${f.lender}` : 'Mortgage offer', f?.amountPennies ? `advance ${gbp(f.amountPennies)}` : null, f?.expiryDate ? `expires ${day(f.expiryDate)}` : null, f ? `${n(f.conditions.length, 'condition')}, ${special.length} special` : null, read].filter(Boolean).join(', '), lines: special.map((c) => ({ text: c.text, documentId: docId, page: c.locator?.page ?? null, quote: c.locator?.quote ?? c.text.slice(0, 80), warn: true })), warn: special.length > 0 }];
  }
  if (d.kind === 'title' && leaseSourced(s, d)) {
    const l = s.title.lease!;
    const flags = leaseFlags(l, s.lenderRequirements?.minUnexpiredYears ?? null);
    return [{ documentId: docId!, title, summary: [`Lease${l.demise ? ` of ${l.demise}` : ''}`, l.leaseDate ? `dated ${day(l.leaseDate)}` : null, l.unexpiredYears != null ? `${n(l.unexpiredYears, 'year')} unexpired` : null, l.groundRentPenniesPa != null ? `ground rent ${gbp(l.groundRentPenniesPa)} a year` : null].filter(Boolean).join(', '), lines: flagLines(flags), warn: flags.some((x) => x.severity === 'high' || x.severity === 'medium') }];
  }
  if (d.kind === 'title') {
    const f = s.title.facts;
    const entries = (label: string, arr: { code: string; text: string; locator?: { page?: number; quote?: string } }[]): Ev[] => arr.map((e) => ({ text: `${label}: ${e.text.replace(/^RESTRICTION:\s*/i, '')}`, documentId: docId, page: e.locator?.page ?? null, quote: e.locator?.quote ?? e.text.slice(0, 80), warn: true }));
    const cards: TaskContext['files'] = [{ documentId: docId, title, summary: [f ? `Official copy of ${f.titleNumber}, ${f.tenure}${f.unregistered ? ', UNREGISTERED' : ''}` : 'Official copy', f ? ([f.restrictions.length ? n(f.restrictions.length, 'restriction') : null, f.charges.length ? n(f.charges.length, 'charge') : null, f.covenants.length ? n(f.covenants.length, 'covenant') : null].filter(Boolean).join(', ') || 'no restrictions, charges or covenants') : null, read].filter(Boolean).join(', '), lines: f ? [...entries('Restriction', f.restrictions), ...entries('Charge', f.charges), ...entries('Covenant', f.covenants)] : [], warn: !!f && (f.restrictions.length + f.charges.length + f.covenants.length) > 0 }];
    const l = f?.lease;
    const lfl = l ? leaseFlags(l, s.lenderRequirements?.minUnexpiredYears ?? null) : [];
    if (l && s.title.leaseDocumentId) cards.push({ documentId: s.title.leaseDocumentId, title: 'Lease', summary: [l.unexpiredYears != null ? `${n(l.unexpiredYears, 'year')} unexpired` : null, l.groundRentPenniesPa != null ? `ground rent ${gbp(l.groundRentPenniesPa)} a year` : null, l.groundRentReview ?? null, lfl.length ? n(lfl.length, 'point') : null].filter(Boolean).join(', '), lines: flagLines(lfl), warn: lfl.length > 0 });
    return cards;
  }
  if (d.kind === 'id_check' && (rp.facts as IdCheckFacts | undefined)?.source === 'document') {
    const f = rp.facts as IdCheckFacts;
    return [{ documentId: docId, title: 'ID document', summary: describeIdDocument(f), lines: flagLines(f.flags.filter((x) => x.code !== 'ID_DOCUMENT_ONLY')), warn: f.flags.some((x) => x.severity === 'high' || x.severity === 'medium') }];
  }
  if (d.kind === 'id_check') {
    const f = rp.facts as IdCheckFacts | undefined;
    return [{ documentId: docId, title, summary: [`${f?.provider ?? 'ID/AML'} result: ${f?.outcome === 'clear' ? 'clear' : f?.outcome === 'fail' ? 'failed' : 'referred'}`, f?.flags?.length ? n(f.flags.length, 'flag') : null].filter(Boolean).join(', '), lines: flagLines(f?.flags), warn: f?.outcome !== 'clear' }];
  }
  if (d.kind === 'management_pack') {
    const f = s.managementPack.facts;
    return [{ documentId: docId, title, summary: ['Management pack (LPE1)', f?.serviceChargePenniesPa != null ? `service charge ${gbp(f.serviceChargePenniesPa)} a year` : null, f?.groundRentPenniesPa != null ? `ground rent ${gbp(f.groundRentPenniesPa)}` : null, f?.arrearsPennies ? `arrears ${gbp(f.arrearsPennies)}` : null, read].filter(Boolean).join(', '), lines: flagLines(f?.flags), warn: !!f?.flags?.length || !!f?.arrearsPennies }];
  }
  if (d.kind === 'report_on_title') {
    return [{ documentId: docId, title: 'Draft report on title', summary: [rv?.facts ? `${rv.verified} of ${n(rv.facts, 'quoted fact')} found in the sources` : 'not yet checked against the documents on file', rv?.unverified.length ? `${n(rv.unverified.length, 'claim')} not found` : null].filter(Boolean).join(', '), lines: (rv?.unverified ?? []).slice(0, 8).map((u) => ({ text: `Not found in the source: ${u.key} = ${u.value}`, documentId: docId, warn: true })), warn: !!rv?.unverified.length }];
  }
  if (d.kind === 'bank_details') {
    const b = Object.values(s.bankDetails).find((r) => r.sourceDocumentId === docId) ?? null;
    return [{ documentId: docId, title, summary: b ? `Bank details for ${pretty(b.payeeKind)}${b.payeeRef ? ` (${b.payeeRef})` : ''}, arrived by ${pretty(b.sourceChannel)}` : 'Bank details', lines: [], warn: true }];
  }
  return [{ documentId: docId, title, summary: [cap(DECISION_WORDS[d.kind] ?? pretty(d.kind)), read].filter(Boolean).join(', '), lines: [], warn: false }];
}

function buildChecklistItems(s: MatterState, d: DecisionState, checks: string[], raised: EngineEvent | null, x: BuildExtras): ChecklistItem[] | Built {
  const docId = d.sourceDocumentId ?? null;
  const rp = (raised?.payload ?? {}) as Record<string, unknown>;
  const flagEv = (f: Flag, documentId: string | null = docId): Ev => ({ text: seeTail(f.description), documentId, page: f.locator?.page ?? null, quote: f.locator?.quote ?? f.locator?.section ?? null, warn: f.severity === 'high' || f.severity === 'medium' });
  const mismatch = (check: string) => x.crosschecks.find((c) => c.check === check && c.status === 'mismatch');

  if (d.kind === 'proof_of_funds' && s.proofOfFunds.facts) return pofChecklist(s, docId, x);
  if (d.kind === 'contract' && raised?.type === 'contract_review_raised' && (rp.terms as Partial<ContractFacts> | null | undefined)) return contractReview(s, rp.terms as Partial<ContractFacts>, x.matter, docId).checklist;

  if (d.kind === 'search') {
    const st = d.subject?.replace(/^search:/, '') ?? (rp.searchType as string | undefined) ?? '';
    const flags = s.searches[st]?.facts?.flags ?? (rp.facts as { flags?: Flag[] } | undefined)?.flags ?? flagsOf(raised);
    // Its age against the lender's limit at the target completion date: a search too old on the day must be done again.
    const max = s.lenderRequirements?.maxSearchAgeMonths ?? null;
    const due = s.exchange.completionDate ?? s.targetCompletionDate ?? null;
    const age = max != null && due ? searchAgeMonths(s, st, new Date(due)) : null;
    const items = attachFlags(checks, flags, docId, flags.length ? [] : [{ text: 'The search came back with nothing the rules flag' }]);
    if (age != null && max != null) items.push(item(age > max ? 'Too old for the lender on completion: order it again' : "Young enough for the lender on completion", age > max ? 'flag' : 'ok', [{ text: `${Math.round(age)} months old on completion (${day(due)}); the lender allows ${max}`, warn: age > max }]));
    return items;
  }
  if (d.kind === 'enquiry') {
    const f = rp.facts as EnquiryReplyFacts | undefined;
    const q = f?.enquiryId ? s.enquiries[f.enquiryId] : null;
    const status = f?.status ?? 'unclear';
    const ref = enquiryRef(f?.enquiryId ?? '');
    const out: ChecklistItem[] = [
      item(status === 'answered' ? 'The reply answers the question asked' : status === 'partial' ? 'Reply answers only part of it' : status === 'refused' ? 'Seller declines to answer' : 'Reply is unclear', status === 'answered' ? 'ok' : 'flag', [
        { text: q?.subject ? `Asked: ${q.subject}` : `Asked: ${enquiryName(f?.enquiryId ?? d.subject?.replace(/^[a-z_]+:/, '') ?? '', s)}` },
        ...(f?.replyText ? [{ text: `Replied: “${f.replyText}”`, documentId: docId, page: f.locator?.page ?? null, quote: f.locator?.quote ?? f.replyText.slice(0, 80), warn: status !== 'answered' }] : []),
        ...(f?.issues ?? []).map((fl) => flagEv(fl)),
      ]),
      ...checks.slice(1).map((t) => item(t, 'open')),
    ];
    return out;
  }
  if (d.kind === 'mortgage') {
    // The offer as it was when this was raised (a later offer may have replaced it on the case).
    const f = ((rp.facts as typeof s.mortgage.facts | undefined) ?? s.mortgage.facts) ?? null;
    const special = f?.conditions.filter((c) => !c.standard) ?? [];
    const standard = f?.conditions.filter((c) => c.standard).length ?? 0;
    const hasEx = profileOf(s.transactionType).hasExchange;
    const target = hasEx ? s.targetExchangeDate ?? x.matter.exchangeTargetDate ?? null : s.targetCompletionDate ?? x.matter.completionTargetDate ?? null;
    const daysLeft = f?.expiryDate ? Math.round((Date.parse(f.expiryDate) - x.now.getTime()) / 86_400_000) : null;
    const tight = f?.expiryDate && target ? Date.parse(f.expiryDate) < Date.parse(target) + 14 * 86_400_000 : false;
    const names = mismatch('buyer_names');
    return [
      item(special.length ? `${special.length === 1 ? 'Special condition' : `${special.length} special conditions`} to meet` : 'Every special condition is something the file can meet', special.length ? 'flag' : 'ok', [
        ...(special.length ? special.map((c) => ({ text: c.text, documentId: docId, page: c.locator?.page ?? null, quote: c.locator?.quote ?? c.text.slice(0, 80), warn: true })) : [{ text: f ? 'No special conditions' : 'The offer could not be read' }]),
        ...(standard ? [{ text: `${n(standard, 'standard condition')} cleared (insurance, occupancy)` }] : []),
      ]),
      item('The offer is valid to completion', daysLeft != null && daysLeft < 0 ? 'flag' : tight ? 'flag' : daysLeft == null ? 'open' : 'ok', [
        { text: f?.expiryDate ? `Expires ${day(f.expiryDate)}${daysLeft != null ? ` (${daysLeft < 0 ? `${n(-daysLeft, 'day')} ago` : `in ${n(daysLeft, 'day')}`})` : ''}${target ? ` · target ${hasEx ? 'exchange' : 'completion'} ${day(target)}` : ` · no target ${hasEx ? 'exchange' : 'completion'} date set`}` : 'No expiry date read from the offer', warn: !!tight || (daysLeft != null && daysLeft < 0), documentId: docId },
      ]),
      item('Advance, lender and names match the instruction', names ? 'flag' : 'ok', [
        { text: `${f?.lender ?? 'Lender not read from the offer'}${f?.amountPennies ? ` · advance ${gbp(f.amountPennies)}` : ''}${s.purchasePricePennies && f?.amountPennies ? ` · ${pct(f.amountPennies, s.purchasePricePennies)} of the price` : ''}`, documentId: docId },
        ...(names ? [{ text: names.message, warn: true }] : []),
      ]),
      item(hasEx ? 'Valuation against the price; any down-valuation' : 'Valuation and loan to value: does the advance pay off the old mortgage', 'open'),
    ];
  }
  if (d.kind === 'title' && leaseSourced(s, d)) {
    const l = s.title.lease!;
    const flags = leaseFlags(l, s.lenderRequirements?.minUnexpiredYears ?? null);
    const of = (codes: string[]) => flags.filter((fl) => codes.includes(fl.code)).map((fl) => flagEv(fl));
    const clause = (topic: string) => (l.clauses ?? []).filter((c) => c.topic === topic).map((c): Ev => ({ text: `${c.code}: ${c.text}`, documentId: docId, page: c.locator?.page ?? null, quote: c.locator?.quote ?? null }));
    const row = (text: string, codes: string[], topics: string[], lines: Array<string | null | undefined>): ChecklistItem => {
      const fl = of(codes);
      const ev: Ev[] = [...lines.filter((x): x is string => !!x).map((t) => ({ text: t, documentId: docId })), ...topics.flatMap(clause), ...fl];
      return item(text, fl.length ? 'flag' : ev.length ? 'ok' : 'open', ev.length ? ev : [{ text: 'Not read from the lease' }]);
    };
    const known = new Set(['LEASE_BELOW_LENDER_MINIMUM', 'SHORT_LEASE', 'GROUND_RENT_HIGH', 'GROUND_RENT_DOUBLING', 'LEASE_ALIENATION_ABSOLUTE']);
    const out: ChecklistItem[] = [
      row('Term and unexpired years, against what the lender accepts', ['LEASE_BELOW_LENDER_MINIMUM', 'SHORT_LEASE'], ['term'], [l.termYears != null ? `${n(l.termYears, 'year')} from ${l.termStartDate ?? 'the start date'}` : null, l.unexpiredYears != null ? `${n(l.unexpiredYears, 'year')} unexpired` : null, s.lenderRequirements?.minUnexpiredYears != null ? `Lender minimum ${n(s.lenderRequirements.minUnexpiredYears, 'year')}` : null]),
      row('Ground rent and its review', ['GROUND_RENT_HIGH', 'GROUND_RENT_DOUBLING'], ['rent'], [l.groundRentPenniesPa != null ? `${gbp(l.groundRentPenniesPa)} a year` : null, l.groundRentReview ? `Review: ${l.groundRentReview}` : null]),
      row('Assignment and subletting: consents, notices, deed of covenant', ['LEASE_ALIENATION_ABSOLUTE'], ['alienation', 'notices'], [l.alienation, l.landlordNotices ? `Notices: ${l.landlordNotices}` : null]),
      row('Repairs, service charge and insurance', [], ['repairs', 'service_charge', 'insurance'], [l.repairs ? `Repairs: ${l.repairs}` : null, l.serviceChargeProportion ? `Service charge: ${l.serviceChargeProportion}` : null, l.insurance ? `Insurance: ${l.insurance}` : null, l.managementCompany ? `Management company: ${l.managementCompany}` : null]),
      row('Use, alterations and forfeiture', [], ['use', 'alterations', 'forfeiture'], [l.permittedUse ? `Use: ${l.permittedUse}` : null, l.alterations ? `Alterations: ${l.alterations}` : null, l.forfeiture ? `Forfeiture: ${l.forfeiture}` : null]),
    ];
    const other = flags.filter((fl) => !known.has(fl.code));
    if (other.length) out.push(item('Other points in the lease', 'flag', other.map((fl) => flagEv(fl))));
    return out;
  }
  if (d.kind === 'title') {
    const f = s.title.facts;
    const sellers = mismatch('seller_names');
    const titleOff = !!f && ((profileOf(s.transactionType).tenure !== 'any' && f.tenure !== 'unknown' && f.tenure !== profileOf(s.transactionType).tenure) || (!!f.titleClass && f.titleClass !== 'absolute' && f.titleClass !== 'unknown'));
    const entries = (label: string, arr: { code: string; text: string; locator?: { page?: number; quote?: string; section?: string } }[]): Ev[] => arr.map((e) => ({ text: cap(e.text.replace(/^RESTRICTION:\s*/i, '')), documentId: docId, page: e.locator?.page ?? null, quote: e.locator?.quote ?? e.text.slice(0, 80), warn: true }));
    const out: ChecklistItem[] = [
      item(sellers || !titleOff ? 'The registered proprietor is the seller named in the contract' : 'The registered proprietor, the tenure and the class of title', sellers || (f && ((profileOf(s.transactionType).tenure !== 'any' && f.tenure !== 'unknown' && f.tenure !== profileOf(s.transactionType).tenure) || (f.titleClass && f.titleClass !== 'absolute' && f.titleClass !== 'unknown'))) ? 'flag' : x.crosschecks.some((c) => c.check === 'seller_names' && c.status === 'match') ? 'ok' : 'open', [
        { text: `${f?.titleNumber ?? 'Title'} · ${f?.tenure ?? 'tenure unknown'}${f?.unregistered ? ' · UNREGISTERED' : ''}`, documentId: docId },
        // The register against what we were instructed on, and how good the title is: both decide the rest of the file.
        ...(f && profileOf(s.transactionType).tenure !== 'any' && f.tenure !== 'unknown' && f.tenure !== profileOf(s.transactionType).tenure ? [{ text: `The instruction is ${profileOf(s.transactionType).tenure}; the register says ${f.tenure}`, warn: true }] : []),
        ...(f?.titleClass && f.titleClass !== 'absolute' && f.titleClass !== 'unknown' ? [{ text: `Class of title: ${f.titleClass.replace(/_/g, ' ')}, not absolute`, warn: true }] : []),
        // The two names side by side, so the check is made by reading, not by opening the file.
        ...(f?.proprietors?.length ? [{ text: `Registered proprietor${f.proprietors.length === 1 ? '' : 's'}: ${f.proprietors.join(' & ')}`, documentId: docId }] : []),
        ...(x.matter.sellerNames?.filter(Boolean).length ? [{ text: `Selling, on this case: ${x.matter.sellerNames.filter(Boolean).join(' & ')}` }] : []),
        ...(sellers ? [{ text: sellers.message, warn: true }] : []),
      ]),
      ...(f?.byHand ? [item('Restrictions, charges and covenants: read by hand, not here', 'open', [{ text: 'The title was marked complete by hand with its number only; what the registers hold is in the completion note, not on the file' }])] : [
      item(f?.restrictions.length ? (f.restrictions.length === 1 ? 'Restriction on the title' : `${f.restrictions.length} restrictions on the title`) : 'Restrictions: whose consent or certificate is needed before registration', f?.restrictions.length ? 'flag' : 'ok', f?.restrictions.length ? entries('restriction', f.restrictions) : [{ text: 'No restriction on the proprietorship register' }]),
      item(f?.charges.length ? `${f.charges.length === 1 ? 'Charge' : `${f.charges.length} charges`} to clear on completion` : 'Charges to clear on completion', f?.charges.length ? 'flag' : 'ok', f?.charges.length ? entries('charge', f.charges) : [{ text: 'No registered charge' }]),
      item(f?.covenants.length ? `${n(f.covenants.length, 'covenant')} on the title` : 'Covenants and easements', f?.covenants.length ? 'flag' : 'ok', f?.covenants.length ? entries('covenant', f.covenants) : [{ text: 'No covenant or easement noted' }]),
      ]),
    ];
    // The title plans: the map beside the register. Each is checked against the register's title number and for what it marks beyond the red edging.
    for (const pl of s.title.plans ?? []) {
      const p = pl.facts;
      const other = f?.titleNumber && p.titleNumber && titleNumberSlips(p.titleNumber, titlesHeld(s)).unknown.length > 0;
      out.push(item(`Title plan ${p.titleNumber}: ${other ? `a different title from the register (${f!.titleNumber}); what is it and does the client need it?` : 'the land edged red is the property being bought'}`, other ? 'flag' : 'open', [
        { text: `Edged red: ${p.edgedRed || 'not described'}${p.reference ? ` · ${p.reference}` : ''}`, documentId: pl.documentId },
        ...p.notes.map((n) => ({ text: `Note on the plan: ${n}`, documentId: pl.documentId })),
      ]));
      if (p.otherMarkings.length) out.push(item(`Title plan ${p.titleNumber}: other markings, and what each means for the client`, 'flag', p.otherMarkings.map((m) => ({ text: `${m.marking}: ${m.marks}`, documentId: pl.documentId }))));
    }
    // What the seller supplied behind the forms: each policy, permission, certificate and guarantee, with what matters about it.
    const KIND_WORDS: Record<string, string> = { indemnity_policy: 'Indemnity policy', planning_permission: 'Planning permission', building_regs: 'Building regulations', guarantee: 'Guarantee', certificate: 'Certificate', other: 'Document' };
    const addr = (x.matter.propertyAddress ?? '').toLowerCase().split(',')[0].trim();
    for (const sd of s.title.supporting ?? []) {
      const d = sd.facts;
      const elsewhere = !!addr && !!d.property && !d.property.toLowerCase().includes(addr.split(' ').slice(-2).join(' '));
      const policyGap = d.kind === 'indemnity_policy' && (d.benefitPasses !== true || d.limitPennies == null);
      const ev: Array<{ text: string; documentId?: string | null; warn?: boolean }> = [
        { text: [d.covers || 'what it covers is not stated', d.issuedBy, d.reference, d.date ? `dated ${day(d.date) ?? d.date}` : '', d.expires ? `expires ${day(d.expires) ?? d.expires}` : ''].filter(Boolean).join(' · '), documentId: sd.documentId },
      ];
      if (d.kind === 'indemnity_policy') ev.push({ text: `Limit: ${d.limitPennies != null ? gbp(d.limitPennies) : 'not stated'} · cover passes to the buyer and lender: ${d.benefitPasses === true ? 'yes' : d.benefitPasses === false ? 'no' : 'not stated'}`, warn: policyGap });
      if (elsewhere) ev.push({ text: `Names ${d.property}, not ${x.matter.propertyAddress}`, warn: true });
      for (const n of d.notes) ev.push({ text: n, documentId: sd.documentId });
      out.push(item(`${KIND_WORDS[d.kind] ?? 'Document'}: ${d.title || d.covers || 'untitled'}`, policyGap || elsewhere ? 'flag' : 'open', ev));
    }
    const l = f?.lease;
    if (l) {
      const lf = leaseFlags(l, s.lenderRequirements?.minUnexpiredYears ?? null).map((fl) => flagEv(fl, s.title.leaseDocumentId ?? docId));
      out.push(item('The lease: term, rent and its review, what the lender accepts', lf.length ? 'flag' : 'ok', [
        { text: `${l.unexpiredYears != null ? n(l.unexpiredYears, 'year') + ' unexpired' : 'term not read'}${l.groundRentPenniesPa != null ? ` · ground rent ${gbp(l.groundRentPenniesPa)} a year` : ''}${l.groundRentReview ? ` · ${l.groundRentReview}` : ''}${s.lenderRequirements?.minUnexpiredYears != null ? ` · lender minimum ${s.lenderRequirements.minUnexpiredYears} years` : ''}`, documentId: s.title.leaseDocumentId ?? docId, page: l.locator?.page ?? null },
        ...lf,
      ]));
    }
    return out;
  }
  if (d.kind === 'id_check' && (rp.facts as IdCheckFacts | undefined)?.source === 'document') {
    const f = rp.facts as IdCheckFacts;
    const i = f.identity;
    const has = (code: string) => f.flags.find((x) => x.code === code);
    const ev = (code: string) => { const fl = has(code); return fl ? [flagEv(fl)] : []; };
    if (f.notIdentity || !i) return [item('It is an identity document', 'flag', [{ text: 'The file sent as ID is not a passport, licence or identity card.', documentId: docId, warn: true }])];
    return [
      item('It is an identity document', 'ok', [{ text: `${ID_DOCUMENT_TYPE[i.documentType]}${i.issuingCountry ? `, ${i.issuingCountry}` : ''}`, documentId: docId }]),
      item("The name is the client's", has('ID_NAME_MISMATCH') ? 'flag' : 'ok', has('ID_NAME_MISMATCH') ? ev('ID_NAME_MISMATCH') : [{ text: `${i.fullName}, the client ${f.nameCheck?.client ?? ''}`.trim(), documentId: docId }]),
      item('In date', has('ID_DOCUMENT_EXPIRED') ? 'flag' : i.expiryDate ? 'ok' : 'open', has('ID_DOCUMENT_EXPIRED') ? ev('ID_DOCUMENT_EXPIRED') : i.expiryDate ? [{ text: `Expires ${idDay(i.expiryDate)}`, documentId: docId }] : [{ text: 'No expiry date could be read', documentId: docId }]),
      item('Readable, with the photo and the whole document visible', has('ID_DOCUMENT_UNCLEAR') || has('ID_DOCUMENT_ALTERED') ? 'flag' : 'ok', [...ev('ID_DOCUMENT_UNCLEAR'), ...ev('ID_DOCUMENT_ALTERED')]),
      item('Seen against the original, or an electronic check run', 'open'),
    ];
  }
  if (d.kind === 'id_check') {
    const f = rp.facts as IdCheckFacts | undefined;
    const party = d.subject && s.partyChecks[d.subject] ? s.partyChecks[d.subject].label : x.matter.buyerNames?.[0] ?? x.matter.sellerNames?.[0] ?? 'the client';
    const names = mismatch('buyer_names') ?? mismatch('seller_names');
    const nameFlags = (f?.flags ?? []).filter((fl) => /NAME/i.test(fl.code));
    const ours = ((profileOf(s.transactionType).side === 'seller' ? x.matter.sellerNames : x.matter.buyerNames) ?? []).filter((n): n is string => !!n);
    const addressFlags = (f?.flags ?? []).filter((fl) => /ADDRESS/i.test(fl.code));
    return [
      item(`The check on ${party} ${f?.outcome === 'clear' ? 'came back clear' : f?.outcome === 'fail' ? 'failed' : 'was referred'}`, f?.outcome === 'clear' ? 'ok' : 'flag', [
        { text: `${f?.provider && !/^sandbox|^mock/i.test(f.provider) ? `${f.provider}: ` : ''}${f?.outcome === 'clear' ? 'verified' : f?.outcome === 'fail' ? 'not verified' : 'not verified electronically; needs documents or a manual check'}`, documentId: docId },
        // Each flag once: the name, address and PEP or sanctions flags sit on their own lines below.
        ...(f?.flags ?? []).filter((fl) => !/NAME|ADDRESS|PEP|SANCTION/i.test(fl.code)).map((fl) => flagEv(fl)),
      ]),
      // The provider's own reading of the name or the address outweighs a loose match between the documents ("Jon" and "Jonathan" read alike).
      item('Names on the ID match the instruction, the contract and the title exactly', names || nameFlags.length ? 'flag' : x.crosschecks.some((c) => /names/.test(c.check) && c.status === 'match') ? 'ok' : 'open', [
        ...(f?.nameCheck?.client ? [{ text: `Named on the check: ${f.nameCheck.client}` }] : []),
        ...(ours.length ? [{ text: `Our client${ours.length === 1 ? '' : 's'} on the instruction: ${ours.join(' & ')}` }] : []),
        ...(names ? [{ text: names.message, warn: true }] : []), ...nameFlags.map((fl) => flagEv(fl)),
      ]),
      item('Address on the proof of address matches the correspondence address', addressFlags.length ? 'flag' : 'open', addressFlags.map((fl) => flagEv(fl))),
      item('Document in date and not flagged as tampered', 'open'),
      ...(f?.flags.some((fl) => /PEP|SANCTION/i.test(fl.code)) ? [item('PEP or sanctions hit: escalate, never approve alone', 'flag', f.flags.filter((fl) => /PEP|SANCTION/i.test(fl.code)).map((fl) => flagEv(fl)))] : []),
    ];
  }
  if (d.kind === 'management_pack') {
    const f = s.managementPack.facts;
    const bsa = f?.buildingSafety;
    return [
      item('Service charge, ground rent and arrears against the budget and the lease', f?.arrearsPennies ? 'flag' : f ? 'ok' : 'open', [
        { text: `Service charge ${gbp(f?.serviceChargePenniesPa) ?? 'not read'} a year${f?.serviceChargePeriod ? ` (${f.serviceChargePeriod})` : ''}${f?.serviceChargeProportion ? ` · proportion ${f.serviceChargeProportion}` : ''} · ground rent ${gbp(f?.groundRentPenniesPa) ?? 'not read'} a year · reserve fund ${gbp(f?.reserveFundPennies) ?? 'not stated'}`, documentId: docId },
        ...(f?.arrearsPennies ? [{ text: `Arrears on the account: ${gbp(f.arrearsPennies)}`, warn: true, documentId: docId }] : []),
      ]),
      item('Major works planned or levied', f?.majorWorksPlanned || f?.section20Notice ? 'flag' : 'ok', f?.majorWorksPlanned || f?.section20Notice ? [{ text: `${f?.majorWorks ?? 'Major works planned'}${f?.section20Notice ? ' · section 20 consultation under way' : ''}`, warn: true, documentId: docId }] : [{ text: 'None disclosed' }]),
      item('Buildings insurance in place and adequate', f?.buildingsInsuranceInPlace === false ? 'flag' : f?.buildingsInsuranceInPlace ? 'ok' : 'open', [{ text: f?.buildingsInsuranceInPlace ? `${f.insurer ?? 'Insurer not stated'}${f.insuredSumPennies ? ` · sum insured ${gbp(f.insuredSumPennies)}` : ''}${f.insuranceExpiryDate ? ` · to ${day(f.insuranceExpiryDate)}` : ''}` : f?.buildingsInsuranceInPlace === false ? 'The pack says NO insurance is in place' : 'Not stated', warn: f?.buildingsInsuranceInPlace === false, documentId: docId }]),
      item("Landlord's consents and fees on assignment; any restriction on the title", f?.consentsRequired ? 'flag' : 'ok', [
        { text: f?.consentsRequired ? `Required: ${f.consentsRequired}` : 'No consent required on assignment', documentId: docId, warn: !!f?.consentsRequired },
        ...(f?.fees ? [{ text: `Fees: ${[f.fees.noticeOfAssignmentPennies != null && `notice of assignment ${gbp(f.fees.noticeOfAssignmentPennies)}`, f.fees.noticeOfChargePennies != null && `notice of charge ${gbp(f.fees.noticeOfChargePennies)}`, f.fees.deedOfCovenantPennies != null && `deed of covenant ${gbp(f.fees.deedOfCovenantPennies)}`, f.fees.certificateOfCompliancePennies != null && `certificate of compliance ${gbp(f.fees.certificateOfCompliancePennies)}`, f.fees.other].filter(Boolean).join(', ') || 'none stated'}`, documentId: docId }] : []),
      ]),
      ...(f?.disputes ? [item('Disputes, breaches or forfeiture disclosed', 'flag', [{ text: f.disputes, warn: true, documentId: docId }])] : []),
      ...(bsa?.relevantBuilding ? [item('Building Safety Act: the certificates for a relevant building', bsa.leaseholderDeedOfCertificate === false || bsa.landlordCertificate === false ? 'flag' : 'ok', [{ text: `Leaseholder deed of certificate ${bsa.leaseholderDeedOfCertificate == null ? 'not stated' : bsa.leaseholderDeedOfCertificate ? 'given' : 'MISSING'} · landlord's certificate ${bsa.landlordCertificate == null ? 'not stated' : bsa.landlordCertificate ? 'given' : 'MISSING'}${bsa.remediation ? ` · ${bsa.remediation}` : ''}`, warn: bsa.leaseholderDeedOfCertificate === false || bsa.landlordCertificate === false, documentId: docId }])] : []),
    ];
  }
  if (d.kind === 'report_on_title') {
    const rv = x.review;
    const pendingBits = [
      ...Object.values(s.enquiries).filter((q) => q.status === 'raised' || q.status === 'flagged').map((q) => `the reply to the enquiry about ${(q.subject ?? 'the property').replace(/^(please )?(confirm|provide|supply|advise)\s+/i, '').replace(/[.?]+$/, '').slice(0, 80)}`),
      ...Object.values(s.searches).filter((sr) => sr.status === 'ordered' || sr.status === 'flagged').map((sr) => `the ${(SEARCH_LABEL[sr.searchType] ?? sr.searchType).toLowerCase()} search result`),
      ...(s.hasLender && s.mortgage.status !== 'cleared' && s.mortgage.status !== 'reviewed' ? ['mortgage offer'] : []),
      ...(s.requireProofOfFunds && !s.proofOfFunds.approvedAt ? ['proof of funds'] : []),
      // An open issue holding exchange, enquiries drafted but not sent, the pack itself: a report that says "all in" must mean it.
      ...openIssues(s).filter((i) => i.gate !== 'none' && !ISSUE_KIND_SPEC[i.kind]?.context && i.kind !== 'send_failed' && i.kind !== 'file_locked').map((i) => `"${i.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim()}"`),
      ...(Object.values(s.proposals).some((p) => p.status === 'pending' && p.action === 'enquiry_draft') ? ['enquiries drafted and not yet sent'] : []),
      ...(openWaits(s).some((w) => w.key === 'contract_pack') ? ['the draft contract pack'] : []),
    ];
    return [
      item('Every figure and fact in the draft is backed by the file', rv?.facts ? (rv.unverified.length ? 'flag' : 'ok') : 'open', rv?.facts ? [
        { text: `${rv.verified} of ${n(rv.facts, 'quoted fact')} found on the page`, documentId: docId },
        ...rv.unverified.slice(0, 6).map((u) => ({ text: `Not found in the documents: ${u.value}`, warn: true })),
      ] : [{ text: 'Not yet checked against the documents on file' }]),
      item(pendingBits.length ? 'Report must list what is outstanding' : 'Everything the report covers has come in', pendingBits.length ? 'flag' : 'ok', pendingBits.length ? pendingBits.map((b) => ({ text: cap(b), warn: true })) : [{ text: 'Every search, enquiry and issue holding exchange is resolved' }]),
      item('Mortgage conditions the client must meet are in it', s.hasLender ? 'open' : 'ok', !s.hasLender ? [{ text: 'No mortgage on this purchase' }]
        : !s.mortgage.facts ? [{ text: 'The mortgage offer is not on the file yet', warn: true }]
        : s.mortgage.facts.conditions.some((c) => !c.standard) ? s.mortgage.facts.conditions.filter((c) => !c.standard).map((c) => ({ text: c.text }))
        : [{ text: 'No special conditions in the offer: only the standard ones' }]),
      item('Reads plainly, and agrees with what the client has already been told', 'open'),
    ];
  }
  if (d.kind === 'bank_details') {
    const b = Object.values(s.bankDetails).find((r) => r.sourceDocumentId === docId) ?? null;
    const prev = b ? Object.values(s.bankDetails).filter((r) => r.payeeKind === b.payeeKind && r.id !== b.id && r.status === 'verified').pop() ?? null : null;
    const maskd = (dd: { accountName: string; firmName: string | null; sortCode: string; accountNumber: string }) => `${dd.accountName}${dd.firmName ? ` (${dd.firmName})` : ''} · ${dd.sortCode.replace(/(\d{2})(\d{2})(\d{2})/, '$1-$2-$3')} · ****${dd.accountNumber.slice(-4)}`;
    return [
      item(prev ? 'A CHANGE of bank details: the fraud signal' : 'New bank details for this payee', prev ? 'flag' : 'open', [
        { text: `${b ? maskd(b.details) : 'Details not on the state'} · arrived by ${b ? pretty(b.sourceChannel) : 'unknown channel'}`, documentId: docId, warn: !!prev },
        ...(prev ? [{ text: `Previously verified: ${maskd(prev.details)}`, warn: true }] : []),
      ]),
      item('Verify by a phone call to a number you already hold, or a Lawyer Checker match', 'open'),
      item('Never confirm on the channel the details arrived on; pay nothing until this is resolved', 'open'),
    ];
  }
  // A proposal is decided on the message itself (rendered by the API): no checks to tick.
  if (d.kind === 'proposal') return [];
  if (d.kind === 'auto_clear') {
    const ac = raised?.type === 'auto_clear_review_raised' || raised?.type === 'auto_clear_proposed' ? (rp as { subFlow?: string; subject?: string; reasons?: string[] }) : null;
    return [
      item('The document says what the rules found', 'open', plainReasons(ac?.reasons).map((r) => ({ text: r, documentId: docId }))),
    ];
  }
  // Escalations, requisitions, note actions and anything else: the summary's own lines under the kind's checks.
  const lines = d.summary.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => !/^options:/i.test(l)).slice(0, 6);
  return [item(checks[0] ?? 'What was raised, and why', 'open', lines.map((l) => ({ text: seeTail(l), documentId: docId }))), ...checks.slice(1).map((t) => item(t, 'open'))];
}

/** The kind's checks with the decision's flags attached to the check they speak to; a flag that fits none is its own row. */
/** Flag-code words, as the checklist lines say them. */
const FLAG_WORD: Record<string, string[]> = {
  conservation: ['planning'], listed: ['planning'], enforcement: ['planning'], tpo: ['planning'], planning: ['planning'], building: ['building', 'regulations'], regulations: ['regulations'],
  adopted: ['road'], unadopted: ['road'], highway: ['road'], highways: ['road'], road: ['road'], footpath: ['footpath'],
  scheme: ['schemes'], schemes: ['schemes'], rail: ['rail'], proposal: ['schemes'], development: ['development'],
  contaminated: ['contaminated'], contamination: ['contaminated'], radon: ['radon'], flood: ['flooding'], flooding: ['flooding'],
  sewer: ['sewer'], drainage: ['drainage'], water: ['water'], mining: ['mining'], chancel: ['chancel'],
};

function attachFlags(checks: string[], flags: Flag[], docId: string | null, okEvidence: Ev[]): ChecklistItem[] {
  const items: ChecklistItem[] = checks.map((text) => ({ text, status: 'open' as const, evidence: [] as Ev[] }));
  const unplaced: Flag[] = [];
  for (const f of flags) {
    // The flag's code says what it is ("CONSERVATION_AREA" is planning, not roads); the wording is a fallback, and then two words must agree.
    const cw = new Set(f.code.toLowerCase().split('_').flatMap((t) => FLAG_WORD[t] ?? [t]));
    let best = -1; let score = 0;
    items.forEach((it, i) => { const o = [...words(it.text)].filter((w) => cw.has(w)).length; if (o > score) { score = o; best = i; } });
    if (best < 0) {
      const fw = words(f.description);
      items.forEach((it, i) => { const o = [...words(it.text)].filter((w) => fw.has(w)).length; if (o >= 2 && o > score) { score = o; best = i; } });
    }
    const ev: Ev = { text: seeTail(f.description), documentId: docId, page: f.locator?.page ?? null, quote: f.locator?.quote ?? f.locator?.section ?? null, warn: f.severity === 'high' || f.severity === 'medium' };
    // Something for the client to know (the road is adopted) is a pass with its evidence, not a warning.
    if (best >= 0) { if (ev.warn) items[best].status = 'flag'; else if (items[best].status === 'open') items[best].status = 'ok'; items[best].evidence.push(ev); } else unplaced.push(f);
  }
  for (const f of unplaced) items.unshift({ text: seeTail(f.description), status: f.severity === 'high' || f.severity === 'medium' ? 'flag' : 'ok', evidence: [{ text: f.severity === 'high' ? 'Serious' : f.severity === 'medium' ? 'Needs a decision' : 'For the client to know', documentId: docId, page: f.locator?.page ?? null, quote: f.locator?.quote ?? null, warn: f.severity === 'high' }] });
  if (!flags.length && items.length) { items[0].status = 'ok'; items[0].evidence.push(...okEvidence); }
  return items;
}

/**
 * Proof of funds, as a paralegal would put it to the conveyancer: the money in one line, then
 * the account of what was read — each statement, each salary payment, the gift arriving, how
 * many transactions were looked at and that none stand out — and only then anything that
 * actually needs a decision, each named for what it is. Nothing the form settled is repeated.
 */
function pofChecklist(s: MatterState, docId: string | null, x: BuildExtras): Built {
  const f = s.proofOfFunds.facts!;
  const flags = s.proofOfFunds.flags ?? [];
  const has = (re: RegExp) => flags.filter((fl) => re.test(fl.code));
  const qs = Object.values(s.proofOfFunds.queries ?? {});
  const queryFor = (code: string) => qs.filter((q) => q.flagCode === code);
  const stById = new Map(x.statementFacts.map((st) => [st.documentId, st]));
  const stmts = s.proofOfFunds.statements ?? [];
  const flagEv = (fl: Flag): Ev => {
    const file = fl.locator?.section?.split(' · ')[0];
    const st = stmts.find((ss) => ss.fileName === file);
    return { text: seeTail(fl.description), documentId: st?.documentId ?? docId, page: fl.locator?.page ?? null, quote: fl.locator?.quote?.replace(/^\d{4}-\d{2}-\d{2}\s+/, '').replace(/\s+[+−-]£[\d,.]+$/, '') ?? fl.locator?.section ?? null, warn: fl.severity === 'high' || fl.severity === 'medium' };
  };
  const total = f.totalDeclaredPennies;
  const items: ChecklistItem[] = [];
  const narrative: Ev[] = [];

  // The money, source by source, with its share.
  for (const src of f.sources) narrative.push({ text: `${gbp(src.amountPennies)} ${src.kind === 'gift' && src.gift ? `gifted by ${src.gift.donorName} (${src.gift.donorRelationship})` : pretty(src.kind).toLowerCase()}${f.sources.length > 1 ? `: ${pct(src.amountPennies, total)}` : ''}${src.description && src.kind !== 'gift' ? `, ${src.description.replace(/^\w/, (c) => c.toLowerCase())}` : ''}${src.evidenceCount ? '' : ': nothing attached'}`, warn: src.evidenceCount === 0, documentId: docId });

  // Each statement as a file of its own: what it is in a line, and underneath the payments and receipts worth a look.
  let txCount = 0;
  const donors = f.sources.filter((src) => src.gift).map((src) => src.gift!.donorName);
  const files: TaskContext['files'] = [];
  const txFlags = has(/^(LARGE_CREDIT|THIRD_PARTY_CREDIT|CASH_DEPOSIT|CASH_PATTERN|IN_AND_OUT|CRYPTO_CREDIT|GAMBLING_CREDIT|OVERSEAS_CREDIT|LOAN_CREDIT|BALANCE_JUMP)/);
  const srcFlags = has(/^(POF_NO_EVIDENCE|NO_STATEMENT|HOLDER_MISMATCH|JOINT_ACCOUNT_UNDECLARED|STATEMENT_STALE|STATEMENT_UNREADABLE|COVERAGE_SHORT|BALANCE_SHORT|NO_SALARY_CREDITS)/);
  const fileOf = (fl: Flag) => stmts.find((ss) => ss.fileName === fl.locator?.section?.split(' · ')[0])?.documentId ?? null;
  for (const st of stmts) {
    const facts = stById.get(st.documentId)?.facts ?? null;
    const lines = facts?.transactions.length ?? st.transactions;
    txCount += lines;
    const fl: Ev[] = [];
    if (facts?.salaryCredits?.length) {
      const payers = [...new Set(facts.salaryCredits.map((c) => c.payer))];
      fl.push({ text: `Salary from ${payers.join(', ')}` });
      const ordered = [...facts.transactions];
      for (const c of [...facts.salaryCredits].sort((a, b) => ordered.findIndex((t) => t.date === a.date && t.amountPennies === a.amountPennies) - ordered.findIndex((t) => t.date === b.date && t.amountPennies === b.amountPennies))) {
        const t = facts.transactions.find((tt) => tt.date === c.date && tt.amountPennies === c.amountPennies);
        const quote = t?.description ?? c.payer;
        const idx = t ? ordered.filter((tt) => tt.description === t.description).findIndex((tt) => tt === t) : 0;
        fl.push({ text: `  ${day(c.date)} · ${gbp(c.amountPennies)}`, documentId: st.documentId, quote, quoteIndex: Math.max(0, idx) });
      }
    }
    if (facts) {
      const giftIn = facts.transactions.filter((t) => t.amountPennies > 0 && donors.some((dn) => { const surname = dn.trim().toLowerCase().split(/\s+/).pop() ?? ''; return surname.length > 2 && !!t.counterparty && t.counterparty.toLowerCase().includes(surname); }));
      for (const t of giftIn) fl.push({ text: `Gift received ${day(t.date)} · ${gbp(t.amountPennies)} from ${t.counterparty}`, documentId: st.documentId, quote: t.description });
    }
    const mine = [...txFlags, ...srcFlags].filter((x2) => fileOf(x2) === st.documentId);
    for (const x2 of mine) fl.push(flagEv(x2));
    files.push({
      documentId: st.documentId,
      title: st.fileName ?? 'Statement',
      summary: st.readable ? `Bank statement, ${st.holder ?? 'holder not read'}, ${st.from && st.to ? `${day(st.from)} to ${day(st.to)}, ` : ''}${n(lines, 'transaction')}${st.closingPennies != null ? `, closing balance ${gbp(st.closingPennies)}` : ''}${mine.length ? ` · ${n(mine.length, 'point')}` : ''}` : 'Could not be read as a statement',
      lines: fl,
      warn: !st.readable || mine.length > 0,
    });
  }
  // Payslips: income evidence, shown as their own cards; the statements above show the money.
  for (const ps of s.proofOfFunds.payslips ?? []) {
    files.push({ documentId: ps.documentId, title: ps.fileName ?? 'Payslip', summary: `Payslip${ps.employer ? ` from ${ps.employer}` : ''}${ps.employee ? ` for ${ps.employee}` : ''}${ps.payDate ? `, ${day(ps.payDate)}` : ''}${ps.netPennies ? ` · net ${gbp(ps.netPennies)}` : ''}`, lines: [], warn: flags.some((fl) => fl.locator?.section?.split(' · ')[0] === ps.fileName) });
  }
  // What the rules ran and found nothing on: the collapsed "nothing to do" list, in words.
  const raisedCodes = new Set(flags.map((fl) => fl.code.split(':')[0]));
  const RULES: Array<[string, string]> = [
    ['CASH_DEPOSIT', 'No cash deposits'], ['CASH_PATTERN', 'No pattern of cash paid in'], ['THIRD_PARTY_CREDIT', 'No credits from third parties'], ['LARGE_CREDIT', 'No large credits other than salary'],
    ['IN_AND_OUT', 'No money in and straight out again'], ['CRYPTO_CREDIT', 'No cryptoasset credits'], ['GAMBLING_CREDIT', 'No gambling credits'], ['OVERSEAS_CREDIT', 'No credits from overseas'], ['LOAN_CREDIT', 'No loan credits'], ['BALANCE_JUMP', 'No unexplained jump in the balance'],
    ['HOLDER_MISMATCH', "Every statement is in the client's name"], ['JOINT_ACCOUNT_UNDECLARED', 'No undeclared joint account holder'], ['STATEMENT_STALE', 'Statements are current'], ['COVERAGE_SHORT', 'The period is covered'], ['BALANCE_SHORT', 'Balances cover what was declared'], ['NO_SALARY_CREDITS', 'Salary is visible where savings come from salary'],
    ['POF_SHORTFALL', 'The total covers the balance to find'], ['POF_NO_EVIDENCE', 'Every source has a document'], ['POF_DECLARATION_INCOMPLETE', 'All three declarations confirmed'], ['POF_MISSING_DECLARANT', 'Every buyer stands behind the declaration'],
  ];
  const applicable = stmts.some((st) => st.readable);
  // What each pass rests on: the statements read for the line-by-line rules, the form for the declaration's.
  const readStmts = stmts.filter((st) => st.readable);
  const onStatements: Ev[] = readStmts.map((st) => ({ text: `${st.fileName ?? 'Statement'}: ${st.holder ?? 'holder not read'}${st.from && st.to ? `, ${day(st.from)} to ${day(st.to)}` : ''}, every line read`, documentId: st.documentId }));
  const POF_EVIDENCE: Record<string, () => Ev[]> = {
    HOLDER_MISMATCH: () => readStmts.map((st) => ({ text: `${st.fileName ?? 'Statement'} is in the name of ${st.holder ?? 'not read'}`, documentId: st.documentId })),
    STATEMENT_STALE: () => readStmts.map((st) => ({ text: `${st.fileName ?? 'Statement'} runs to ${st.to ? day(st.to) : 'an unread date'}`, documentId: st.documentId })),
    COVERAGE_SHORT: () => readStmts.map((st) => ({ text: `${st.fileName ?? 'Statement'}: ${st.from && st.to ? `${day(st.from)} to ${day(st.to)}` : 'period not read'}`, documentId: st.documentId })),
    BALANCE_SHORT: () => readStmts.map((st) => ({ text: `${st.fileName ?? 'Statement'} closes at ${st.closingPennies != null ? gbp(st.closingPennies) : 'an unread balance'}`, documentId: st.documentId })),
    NO_SALARY_CREDITS: () => x.statementFacts.filter((sf) => !sf.facts.accountHolder || samePerson(sf.facts.accountHolder, [f.declarantName])).flatMap((sf) => sf.facts.salaryCredits.filter((c, i, all) => all.findIndex((o) => o.date === c.date && o.amountPennies === c.amountPennies) === i).slice(0, 3).map((c) => ({ text: `Salary ${day(c.date)} · ${gbp(c.amountPennies)} from ${c.payer}`, documentId: sf.documentId, quote: sf.facts.transactions.find((t) => t.date === c.date && t.amountPennies === c.amountPennies)?.description ?? null }))),
    POF_SHORTFALL: () => [{ text: `Declared ${gbp(total)} against ${f.requiredPennies != null ? gbp(f.requiredPennies) : 'an unknown sum'} to find`, documentId: docId }],
    POF_NO_EVIDENCE: () => f.sources.map((src, i) => ({ text: `${i + 1}. ${pretty(src.kind)} ${gbp(src.amountPennies)}: ${n(src.evidenceCount, 'document')}`, documentId: docId })),
    POF_DECLARATION_INCOMPLETE: () => [{ text: 'Accurate, no third-party interest, no undisclosed borrowing: all confirmed', documentId: docId }],
    POF_MISSING_DECLARANT: () => [{ text: `Declared by ${f.declarantName}${f.coDeclarants?.length ? ` with ${f.coDeclarants.join(', ')}` : ''}`, documentId: docId }],
  };
  const passed: PassedCheck[] = RULES.filter(([code]) => !raisedCodes.has(code) && (applicable || /^POF_/.test(code))).map(([code, text]) => ({ text, evidence: (POF_EVIDENCE[code]?.() ?? (/^POF_/.test(code) ? [] : onStatements)).map(({ text: t, documentId, page, quote }) => ({ text: t, documentId, page, quote })) }));
  if (!applicable) narrative.push({ text: 'No statement could be read: nothing has been checked line by line.', warn: true });
  const submitted = { by: `Form submitted by ${f.declarantName}`, at: s.proofOfFunds.submittedAt };
  void txCount;
  // The form itself, as a card of its own: what the client declared, line by line.
  if (docId) files.unshift({
    documentId: docId,
    title: 'Form responses',
    summary: `${n(f.sources.length, 'source')} declared${f.coDeclarants?.length ? `, confirmed by ${f.coDeclarants.join(', ')}` : ''}; ${f.declarations.accurate && f.declarations.noThirdPartyInterest && f.declarations.noUndisclosedBorrowing ? 'all three declarations confirmed' : 'NOT every declaration confirmed'}${f.round && f.round > 1 ? `; round ${f.round}` : ''}`,
    lines: [
      ...f.sources.map((src, i) => ({ text: `${i + 1}. ${pretty(src.kind)} ${gbp(src.amountPennies)}${src.description && src.kind !== 'gift' ? `: ${src.description}` : ''}${src.gift ? `: from ${src.gift.donorName} (${src.gift.donorRelationship})${src.gift.repayable ? ', repayable' : ''}${src.gift.donorAbroad ? ', donor abroad' : ''}` : ''}${src.overseas ? `: ${src.overseas.country}${src.overseas.alreadyInUk ? ', already in the UK' : ', not yet in the UK'}` : ''} · ${src.evidenceCount ? n(src.evidenceCount, 'document') : 'nothing attached'}`, documentId: docId, warn: src.evidenceCount === 0 })),
      { text: `Declarations: accurate ${f.declarations.accurate ? '✓' : '✗'} · no third-party interest ${f.declarations.noThirdPartyInterest ? '✓' : '✗'} · no undisclosed borrowing ${f.declarations.noUndisclosedBorrowing ? '✓' : '✗'}`, documentId: docId, warn: !(f.declarations.accurate && f.declarations.noThirdPartyInterest && f.declarations.noUndisclosedBorrowing) },
    ],
    warn: false,
  });

  // Only what needs a decision, each named for what it is.
  if (f.requiredPennies == null) items.push(item('The price is not on the file, so the total was not checked against the balance', 'open', [{ text: `Declared ${gbp(total)}` }]));
  else if ((f.shortfallPennies ?? 0) > 0) items.push(item(`Short by ${gbp(f.shortfallPennies)}: ${gbp(total)} declared against ${gbp(f.requiredPennies)} to find`, 'flag', [{ text: `Price ${gbp(f.purchasePricePennies)}${f.mortgageAdvancePennies ? ` less mortgage ${gbp(f.mortgageAdvancePennies)}` : ''}${f.sdltEstimatePennies ? ` plus Stamp Duty ${gbp(f.sdltEstimatePennies)}` : ''}`, warn: true, documentId: docId }]));
  for (const fl of srcFlags) items.push(item(seeTail(fl.description), 'flag', []));
  if (txFlags.length) {
    for (const fl of txFlags) {
      const q = queryFor(fl.code.split(':')[0]);
      const answered = q.some((qq) => qq.status === 'answered' || qq.status === 'withdrawn');
      items.push(item(seeTail(fl.description), answered ? 'open' : 'flag', [
        { text: 'The line', documentId: flagEv(fl).documentId, page: flagEv(fl).page, quote: flagEv(fl).quote },
        ...q.map((qq): Ev => ({ text: qq.status === 'answered' ? `Client: ${(qq.answer ?? '').slice(0, 240)}` : qq.status === 'sent' ? 'Asked; no answer yet' : qq.status === 'withdrawn' ? 'Query withdrawn with a reason' : 'Query drafted, not sent', warn: qq.status === 'sent' || qq.status === 'draft' })),
      ]));
    }
  }
  const gifts = f.sources.filter((src) => src.kind === 'gift' && src.gift);
  if (gifts.length || has(/^POF_LOAN/).length) {
    const donorChecks = Object.values(s.partyChecks ?? {}).filter((pc) => pc.role === 'donor');
    const gflags = has(/^POF_(GIFT|LOAN)/).filter((fl) => fl.code !== 'POF_GIFT');
    const lenderIssue = Object.values(s.issues).find((i) => i.kind === 'lender_approval' && /gift/i.test(i.title));
    const outstanding = donorChecks.filter((pc) => pc.status !== 'cleared' && pc.status !== 'reviewed');
    const g = gifts[0]?.gift;
    const giftLine = gifts.length ? `Gift of ${gbp(gifts.reduce((a, b) => a + b.amountPennies, 0))} from ${gifts.map((gg) => gg.gift!.donorName).join(' and ')}${g?.repayable ? ' (repayable)' : ''}` : null;
    const lenderToTell = gifts.length && s.hasLender && lenderIssue?.status !== 'resolved';
    // Titled by what is wrong; the gift itself is the first line under it.
    // The donor's ID check is its own task and holds exchange, not this sign-off: shown here for information only.
    void outstanding;
    const title = !gifts.length ? 'A loan forms part of the funds' : g?.repayable ? 'Gift is repayable' : lenderToTell ? 'Lender to be told about the gift' : giftLine!;
    const ev: Ev[] = [
      ...(giftLine && title !== giftLine ? [{ text: giftLine }] : []),
      ...(lenderToTell && title !== 'Lender to be told about the gift' ? [{ text: 'Lender to be told', warn: true }] : []),
      ...gifts.map((gg): Ev => ({ text: `${gg.gift!.donorAbroad ? 'Donor abroad · ' : ''}${gg.gift!.jointDonorName ? `joint account with ${gg.gift!.jointDonorName} · ` : ''}${gg.evidenceCount ? n(gg.evidenceCount, 'donor document') : 'no donor documents'}`, documentId: docId, warn: gg.evidenceCount === 0 })),
      ...gflags.map(flagEv),
      ...donorChecks.map((pc): Ev => ({ text: `${pc.label}: ID/AML ${pc.status === 'cleared' || pc.status === 'reviewed' ? 'done' : `${pc.status === 'not_started' ? 'not yet sent' : pc.status.replace(/_/g, ' ')} (its own check; it holds exchange)`}`, documentId: pc.documentId })),
    ];
    items.push(item(title, ev.some((e) => e.warn) ? 'flag' : 'open', ev));
  }
  const claimed = new Set(items.flatMap((i) => [i.text, ...i.evidence.map((e) => e.text)]));
  const rest = flags.filter((fl) => !claimed.has(seeTail(fl.description)) && !/^(QUERY_UNANSWERED|POF_GIFT|POF_SHORTFALL|POF_PRICE_UNKNOWN|POF_CASH_PURCHASE)$/.test(fl.code) && !/^POF_HIGH_RISK/.test(fl.code) && !srcFlags.includes(fl) && !txFlags.includes(fl));
  for (const fl of rest) items.push(item(seeTail(fl.description), 'flag', []));
  const sow = queryFor('SOURCE_OF_WEALTH');
  if (sow.length && !sow.some((q) => q.status === 'answered' || q.status === 'withdrawn')) items.push(item('Source of wealth not yet answered', 'flag', sow.map((q): Ev => ({ text: q.status === 'sent' ? 'Asked; no answer yet' : 'Query drafted, not sent', warn: true }))));
  else if (sow.some((q) => q.status === 'answered')) narrative.push({ text: `Source of wealth, in the client's words: ${(sow.find((q) => q.status === 'answered')!.answer ?? '').slice(0, 240)}` });
  const unanswered = qs.filter((q) => q.status === 'sent' && q.flagCode !== 'SOURCE_OF_WEALTH' && !txFlags.some((fl) => fl.code.split(':')[0] === q.flagCode));
  if (unanswered.length) items.push(item(`${n(unanswered.length, 'query')} with the client, not yet answered`, 'flag', unanswered.map((q) => ({ text: q.question.slice(0, 160), warn: true }))));
  const decl = has(/^POF_(DECLARATION_INCOMPLETE|MISSING_DECLARANT|NO_SOURCES|SALE_PROCEEDS_UNLINKED)$/);
  for (const fl of decl) items.push(item(seeTail(fl.description), 'flag', []));
  return { checklist: items, narrative, files, passed, submitted };
}

/** A title decision raised by reading the lease (the lease's flags ride the title decision): reviewed as a lease, not as official copies. */
function leaseSourced(s: MatterState, d: DecisionState): boolean {
  return !!s.title.lease && !!d.sourceDocumentId && d.sourceDocumentId === s.title.leaseDocumentId;
}

function leaseRows(l: LeaseFacts, flags: Flag[]): Array<[string, string | null, boolean]> {
  const has = (...codes: string[]) => flags.some((fl) => codes.includes(fl.code));
  return [
    ['Term', [l.termYears != null ? `${l.termYears} years${l.termStartDate ? ` from ${l.termStartDate}` : ''}` : null, l.unexpiredYears != null ? `${l.unexpiredYears} unexpired` : null].filter(Boolean).join(' · ') || null, has('LEASE_BELOW_LENDER_MINIMUM', 'SHORT_LEASE')],
    ['Ground rent', [l.groundRentPenniesPa != null ? `£${(l.groundRentPenniesPa / 100).toLocaleString('en-GB')} a year` : null, l.groundRentReview].filter(Boolean).join(' · ') || null, has('GROUND_RENT_HIGH', 'GROUND_RENT_DOUBLING')],
    ['Assignment', l.alienation ?? null, has('LEASE_ALIENATION_ABSOLUTE')],
    ['Service charge', l.serviceChargeProportion ?? null, false],
    ['Landlord', [l.landlord, l.managementCompany ? `managed by ${l.managementCompany}` : null].filter(Boolean).join(' · ') || null, false],
  ];
}

/** The draft contract as a conveyancer checks it: each term against the instruction, the title and the client. */
function contractReview(s: MatterState, t: Partial<ContractFacts>, m: MatterFacts, docId: string | null): { headline: string; rows: Array<[string, string | null, boolean]>; checklist: ChecklistItem[] } {
  const p = profileOf(s.transactionType);
  const gbp0 = (x: number) => `£${(x / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
  const norm = (n: string) => n.toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\.?\s+/g, '').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const sameNames = (a: string[] = [], b: string[] = []) => a.length > 0 && b.length > 0 && a.length === b.length && a.every((x) => b.some((y) => norm(y) === norm(x)));
  const price = t.pricePennies ?? null;
  const agreed = s.purchasePricePennies ?? (m.purchasePrice != null ? Math.round(Number(String(m.purchasePrice).replace(/[^0-9.]/g, '')) * 100) : null);
  const priceOff = price != null && agreed != null && agreed > 0 && price !== agreed;
  const dep = t.depositPennies ?? null;
  const depPct = dep != null && price ? Math.round((dep / price) * 1000) / 10 : null;
  const proprietors = s.title.facts?.proprietors ?? [];
  const ourClients = (p.side === 'seller' ? m.sellerNames : m.buyerNames)?.filter(Boolean) as string[] | undefined;
  const sellersVsTitle = proprietors.length && t.sellers?.length ? sameNames(t.sellers, proprietors) : null;
  const buyersVsInstr = m.buyerNames?.length && t.buyers?.length ? sameNames(t.buyers, m.buyerNames.filter(Boolean) as string[]) : null;
  const titleNo = titlesHeld(s).join(', ') || null;
  const slips = titleNumberSlips(t.titleNumber, titlesHeld(s));
  const titleOff = !!slips.unknown.length || !!slips.missing.length;
  const specials = t.specialConditions ?? [];
  const flags = t.flags ?? [];
  const ev = (text: string, warn = false, loc?: { page?: number; quote?: string } | null): Ev => ({ text, documentId: docId, page: loc?.page ?? null, quote: loc?.quote ?? null, warn });
  const headline = `Draft contract${price != null ? ` at ${gbp0(price)}` : ''}${dep != null ? `, deposit ${gbp0(dep)}${depPct != null ? ` (${depPct}%)` : ''}${t.depositHolder ? ` held as ${t.depositHolder}` : ''}` : ''}${specials.length ? `, ${specials.length} special condition${specials.length === 1 ? '' : 's'}` : ''}.${priceOff ? ` The price is not the ${gbp0(agreed!)} agreed.` : ''}${sellersVsTitle === false ? ' The sellers are not the registered owners.' : ''}${titleOff ? ` The title number is not the one on the official copies.` : ''}`;
  const rows: Array<[string, string | null, boolean]> = [
    ['Price', price != null ? `${gbp0(price)}${agreed != null && agreed > 0 ? (priceOff ? ` (agreed ${gbp0(agreed)})` : ' (as agreed)') : ''}` : 'Not read', priceOff || price == null],
    ['Deposit', dep != null ? `${gbp0(dep)}${depPct != null ? ` · ${depPct}%` : ''}${t.depositHolder ? ` · held as ${t.depositHolder}` : ''}` : 'Not read', dep == null],
    ['Completion date', t.completionDate ? day(t.completionDate) : 'Left blank, to agree at exchange', false],
    ['Sellers', t.sellers?.length ? `${t.sellers.join(' & ')}${proprietors.length ? (sellersVsTitle ? ' (the registered owners)' : ` (register: ${proprietors.join(' & ')})`) : ''}` : null, sellersVsTitle === false],
    ['Buyers', t.buyers?.length ? `${t.buyers.join(' & ')}${buyersVsInstr === false ? ` (instruction: ${(m.buyerNames ?? []).join(' & ')})` : ''}` : null, buyersVsInstr === false],
    ['Title', t.titleNumber ? `${t.titleNumber}${titleOff ? ` (official copies: ${titleNo})` : ''}` : null, titleOff],
    ['Conditions', t.incorporatedConditions ?? null, false],
    ['Notice to complete', t.noticeToCompleteDays != null ? `${t.noticeToCompleteDays} working days` : null, false],
    ['Contents', [t.chattelsPricePennies ? `${gbp0(t.chattelsPricePennies)} for contents` : null, t.fixturesListPresent === false ? 'no fixtures and fittings form attached' : t.fixturesListPresent ? 'TA10 attached' : null].filter(Boolean).join(' · ') || null, t.fixturesListPresent === false],
    ['Signed', t.signedBy?.length ? `by ${t.signedBy.join(' & ')}` : t.signedBy ? 'Unsigned' : null, false],
  ];
  const checklist: ChecklistItem[] = [
    item('The price is the one agreed', price == null ? 'open' : priceOff ? 'flag' : agreed ? 'ok' : 'open', [ev(price != null ? `Contract: ${gbp0(price)}` : 'The price was not read'), ...(agreed ? [ev(`Agreed: ${gbp0(agreed)}`, priceOff)] : [])]),
    item('The parties: sellers are the registered owners, buyers are our clients as named on their ID', sellersVsTitle === false || buyersVsInstr === false ? 'flag' : sellersVsTitle ? 'ok' : 'open', [
      ...(t.sellers?.length ? [ev(`Sellers: ${t.sellers.join(' & ')}`)] : []), ...(proprietors.length ? [ev(`Registered owners: ${proprietors.join(' & ')}`, sellersVsTitle === false)] : []),
      ...(t.buyers?.length ? [ev(`Buyers: ${t.buyers.join(' & ')}`)] : []), ...(ourClients?.length ? [ev(`Our ${ourClients.length === 1 ? 'client' : 'clients'}: ${ourClients.join(' & ')}`, buyersVsInstr === false)] : []),
    ]),
    item(depPct != null && depPct < 10 ? 'Deposit below 10%' : 'The deposit: how much, and who holds it', dep == null ? 'open' : depPct != null && depPct < 10 ? 'flag' : 'ok', dep != null ? [ev(`${gbp0(dep)}${depPct != null ? ` (${depPct}% of the price)` : ''}${t.depositHolder ? `, held by ${t.depositHolder.replace(/^(?:held )?(?:as |by )?/i, '')}` : ''}`, depPct != null && depPct < 10), ...(depPct != null && depPct < 10 ? [ev('If the buyer defaults, the seller can still claim the full 10% (SCS 6.1)', true)] : [])] : [ev('The deposit was not read')]),
    item(titleOff ? 'Title number mismatch' : 'The title number is the one on the official copies', titleOff ? 'flag' : t.titleNumber && titleNo ? 'ok' : 'open', [ev(`Contract: ${t.titleNumber ?? 'not stated'}`), ...(titleNo ? [ev(`Official copies: ${titleNo}`, titleOff)] : [])]),
    item(specials.length ? n(specials.length, 'special condition') : 'Special conditions', specials.length ? 'flag' : 'ok', specials.length ? specials.map((c) => ev(c.text, false, c.locator)) : [ev('None beyond the standard conditions')]),
    ...(t.indemnities?.length ? [item(t.indemnities.length === 1 ? 'Indemnity in the contract' : `${t.indemnities.length} indemnities in the contract`, 'flag', t.indemnities.map((c) => ev(c.text, false, c.locator)))] : []),
    // Each thing the rules found is its own warning (concise.ts shortens its title); one a line above already says is not said again.
    ...flags.filter((f) => !(f.code === 'TITLE_NUMBER' && titleOff) && !(f.code === 'DEPOSIT' && depPct != null && depPct < 10)).map((f): ChecklistItem => ({ text: f.description, status: f.severity === 'high' || f.severity === 'medium' ? 'flag' : 'open', evidence: [], ...(docId ? { link: { documentId: docId, page: f.locator?.page ?? null, quote: f.locator?.quote ?? f.locator?.section ?? null } } : {}) })),
    item('Completion date and notice to complete', 'open', [ev(t.completionDate ? `Completion ${day(t.completionDate)}` : 'Completion date blank: agreed at exchange'), ...(t.noticeToCompleteDays != null ? [ev(`Notice to complete: ${t.noticeToCompleteDays} working days`)] : [])]),
  ];
  return { headline, rows, checklist };
}

const contractTermsOf = (events: EngineEvent[], d: DecisionState): Partial<ContractFacts> | null => {
  const e = events.find((x) => x.id === d.eventId && x.type === 'contract_review_raised');
  return ((e?.payload as { terms?: Partial<ContractFacts> | null } | undefined)?.terms) ?? null;
};
