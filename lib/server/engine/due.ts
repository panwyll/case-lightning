/**
 * What is waiting on us, now: every step a person at the firm has to take on this case, derived from
 * the state (so it can never drop off anyone's list). The engine does what it can itself (requests,
 * emails, drafts); what is left is here, and on the Tasks tab, each with the form that records it.
 * Things owed by the client or a third party are waits (chased, with a Confirm on the tab), not these.
 */
import { heldTooLong, recordsKept } from './ending';
import { deedJob } from './deed-jobs';
import { deathCase } from './people';
import { chargeableConsideration } from './sdlt-facts';
import { computeSdlt } from './sdlt';
import { k16Stale } from './machine';
import { certificateOfTitleUnmet } from './machine';
import { contractMismatches, mismatchWords } from './contract-terms';
import { closeProblem, lenderChecksUnmet, moneyHeld, stageBlockers } from './machine';
import { issuesGating } from './types';
import { notLand, priorityForm, profileFor } from './transactions';
import { SHAPE_SPEC } from './shapes';
import { contractAmended, contractQueries, deedOfTrustApplies, deedsReadyToSign, type SignedDocument, soldAtHammer, transferIn, isResolved, jobMoney, ownerTax, signedLabel, isUnregistered, newLending, sameDayCompletion, SIGNED_DOCUMENT_LABEL, type MatterState } from './types';
import { moneyOf, position, pounds, poundsShort, ROLE_LABEL } from './money';
import { allDischarged, anythingCharged } from './charges';
import { viaWords } from './lender-route';
import { tickedWaits } from './case-system-steps';
import { searchName } from './proposal-words';
import { subtractWorkingDays, addWorkingDays, workingDaysBetween, EW_CALENDAR } from './working-days';

/** What a wait the firm has ticked as in asks for here: its paper, or its record. */
const ARRIVED: Record<string, { title: string; lane: string }> = {
  terms: { title: 'Record agreement to terms of engagement', lane: 'id_aml' }, id_check: { title: 'File ID/AML check result', lane: 'id_aml' }, proof_of_funds: { title: 'Record source of funds sign-off', lane: 'proof_of_funds' },
  property_forms: { title: 'File property forms', lane: 'property_forms' }, management_pack: { title: 'File management pack', lane: 'leasehold' }, survey: { title: 'File survey', lane: 'survey' }, contract_pack: { title: 'File contract pack', lane: 'exchange' },
  mortgage_offer: { title: 'File mortgage offer', lane: 'mortgage' }, deposit: { title: 'Record deposit received', lane: 'exchange' }, redemption: { title: 'Record redemption figure', lane: 'redemption' }, insurance: { title: 'Record buildings insurance', lane: 'pre_completion_checks' },
  completion_information: { title: 'Record completion information (TA13)', lane: 'completion' }, client_decision: { title: 'Record authority to exchange', lane: 'exchange' }, discharge: { title: 'Record discharge (DS1)', lane: 'registration' },
  transfer_deed: { title: 'Record dated transfer (TR1)', lane: 'registration' }, lender_consent: { title: "Record lender's consent", lane: 'lender_consent' }, seller_discharge: { title: "Record seller's discharge (DS1)", lane: 'registration' }, registration: { title: 'Record registration', lane: 'registration' }, search: { title: 'File search result', lane: 'searches' }, enquiry: { title: 'File replies to enquiries', lane: 'enquiries' },
  funds: { title: 'Record completion money received', lane: 'completion' },
};
function arrivedTitle(s: MatterState, key: string, subject: string): string {
  if (key === 'search') return `File ${searchName(subject).replace(/^the /, '')} result`;
  if (key === 'funds') return subject === 'lender' ? 'Record mortgage advance received' : subject === 'client' ? 'Record completion money received from client' : 'Record completion money received';
  return ARRIVED[key]?.title ?? 'Record what was received';
}

export interface DueStep {
  key: string;
  /** The flowchart section it belongs to (the task opens it there too). */
  lane: string;
  title: string;
  detail?: string;
  /** When it must be done by, if there is a date. */
  dueDate?: string | null;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Messages the case cannot move without: the step each one is part of. */
const ESSENTIAL_UPDATES = new Set(['deposit_request', 'property_forms_request', 'exchange_authority_request', 'balance_request', 'ownership_basis_request', 'buildings_insurance_request']);
const RESEND_TITLE: Record<string, (d: { searchType?: string; documents?: string[] }) => string> = {
  search_order: (d) => `Order ${d.searchType ?? ''} search`.replace('  ', ' '),
  id_check_request: () => 'Send ID/AML check to client',
  proof_of_funds_request: () => 'Send proof-of-funds form to client',
  proof_of_funds_followup: () => 'Request further proof of funds from client',
  signing_pack: (d) => { const docs = ((d as { documents?: string[] }).documents ?? []).map((x) => (SIGNED_DOCUMENT_LABEL as Record<string, string>)[x]?.replace(/^./, (ch) => ch.toLowerCase())).filter(Boolean); return `Send signing pack to client${docs.length ? ` (${docs.join(', ')})` : ''}`; },
  deposit_request: () => 'Request deposit from client',
  property_forms_request: () => 'Send property forms to client',
  exchange_authority_request: () => 'Request authority to exchange from client',
  balance_request: () => 'Request balance of completion money from client',
  ownership_basis_request: () => 'Request ownership decision from client',
  buildings_insurance_request: () => 'Request buildings insurance schedule from client',
};
const RESEND_LANE: Record<string, string> = { search_order: 'searches', id_check_request: 'id_aml', proof_of_funds_request: 'source_of_funds', proof_of_funds_followup: 'source_of_funds', signing_pack: 'signing', deposit_request: 'exchange', property_forms_request: 'property_forms', exchange_authority_request: 'exchange', balance_request: 'completion', ownership_basis_request: 'co_ownership', buildings_insurance_request: 'pre_completion_checks' };

/** Money owed back and money not yet cleared: on our list even on a file that has stopped, until it is dealt with. */
function moneySteps(s: MatterState): DueStep[] {
  const m = moneyOf(s);
  return [
    ...m.uncleared.map((u) => ({ key: `funds_cleared:${u.id}`, lane: 'completion', title: `Confirm cleared funds: ${u.amountPennies != null ? `${poundsShort(u.amountPennies)} from ` : ''}${ROLE_LABEL[u.fromRole].replace(/^the /, '')}`, detail: 'It cannot be paid out until it has.' })),
    ...m.refunds.filter((r) => !r.paidAt).map((r) => ({ key: `refund:${r.id}`, lane: 'completion', title: `Return ${r.amountPennies != null ? pounds(r.amountPennies) : 'money held'} to ${ROLE_LABEL[r.toRole].replace(/^the /, '')}${r.to ? ` (${r.to})` : ''}`, detail: r.reason, dueDate: day(addWorkingDays(new Date(r.dueAt), 5, EW_CALENDAR)) })),
  ];
}

/** How this lender takes the certificate of title: as its instructions say, else as the directory does. */
export const certificateBy = (s: MatterState) => s.lenderInstructions?.certificateVia ?? s.lenderRequirements?.dealing?.certificateVia ?? null;

/** A report entered on the lender's portal that is still an open question on the case. */
/** The issue a report to the lender is about is titled with or without "Report to lender". */
const reportOf = (title: string): string => title.replace(/^Report to lender: /i, '').toLowerCase();
const awaitsLender = (s: MatterState, title: string): boolean => title.startsWith('Report to lender') && Object.values(s.issues).some((i) => (i.status === 'open' || i.status === 'negotiating') && reportOf(i.title) === reportOf(title));
const openIssueTitled = (s: MatterState, start: string): boolean => Object.values(s.issues).some((i) => i.status !== 'resolved' && i.title.startsWith(start));

export function dueSteps(s: MatterState, now: Date = new Date()): DueStep[] {
  if (!s.enrolled) return [];
  if (s.abandoned || s.closedAt) return [
    // The bill first: it comes out of the client's money, so that is returned after it.
    ...(s.abandoned?.askBill && !s.finalBill ? [{ key: 'abortive_bill', lane: 'completion', title: 'Record bill for work done', detail: 'Any money of theirs we hold is returned less the bill.' }] : []),
    ...moneySteps(s),
    ...recordsKept(s).filter((r) => r.on <= now.toISOString().slice(0, 10)).map((r) => ({ key: `destroy_records:${r.what}`, lane: 'registration', title: r.what === 'cdd' ? 'Destroy ID and source-of-funds records' : 'Destroy file', detail: r.what === 'cdd' ? 'Five years after the work ended, as the money laundering rules require, unless a claim, a complaint or the client gives a reason to keep them.' : 'The time the firm keeps it for has passed. Return any original deeds or wills first.', dueDate: r.on })),
  ];
  // Taken on part-way through: the one thing to do is confirm where it is (what was read from its history, and what was done outside CONVEYi).
  if (s.placement?.status === 'placing') return [{ key: 'confirm_placement', lane: 'id_aml', title: 'Confirm case position', detail: 'Read from what is on file. Tick what was done before CONVEYi took it on; nothing is sent until you confirm.' }];
  const tt = s.transactionType ?? 'freehold_purchase';
  const p = profileFor(s);
  const buyer = p.side === 'buyer', seller = p.side === 'seller';
  const remo = newLending(s), toe = tt === 'transfer_of_equity', deedOnly = tt === 'deed_registration', job = deedOnly ? deedJob(s.deedJob) : null, premium = jobMoney(s), taxed = (buyer || (toe || ownerTax(s))) && !notLand(s), staircase = !!s.deedJob?.startsWith('staircasing');
  const exchanged = !!s.exchange.exchangedAt, completed = !!s.completion.confirmedAt;
  const paid = (kind: string, purpose?: string) => s.payments.some((x) => x.payeeKind === kind && (!purpose || x.purpose === purpose));
  const fundsFrom = [...p.fundsFrom, ...(s.shapes ?? []).map((sh) => SHAPE_SPEC[sh]?.fundsFrom).filter(Boolean)] as string[];
  const completionDate = s.exchange.completionDate ?? s.targetCompletionDate ?? null;
  const out: DueStep[] = moneySteps(s);
  const held = heldTooLong(s, now);
  if (held) out.push({ key: 'held_money', lane: 'completion', title: `Return client money held: ${poundsShort(held.pennies)}`, detail: `In since ${held.since.slice(0, 10)}. Client money goes back as soon as there is no reason to keep it (SRA Accounts Rules 2.5), and it may only be held for legal work we are doing, never as a banking service (rule 3.3).` });
  const add = (x: DueStep) => out.push(x);
  // Money short of what was asked for: ask the client for the difference (a lender's deduction is theirs to make up too).
  const short = (buyer || remo) && !completed ? position(s).shortfallPennies : 0;
  if (short > 0 && !moneyHeld(s, now) && (s.stage === 'pre_completion' || sameDayCompletion(s)) && !s.waits.some((w) => w.key === 'funds' && w.subject === 'client' && w.closedAt === null))
    add({ key: `shortfall_request:${short}`, lane: 'completion', title: `Request shortfall from client: ${poundsShort(short)}`, dueDate: completionDate });
  // A step is offered only once the machine accepts it (a sale acts on the pack and the management pack once the ID check has cleared).
  const STAGE_ORDER = ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'];
  const atLeast = (st: string) => STAGE_ORDER.indexOf(s.stage) >= STAGE_ORDER.indexOf(st);

  // What holds it (an issue on the list, a sanctions match) is the task: exchanging is offered once that is dealt with.
  const moneyStopped = moneyHeld(s, now), held1 = moneyStopped || issuesGating(s, 'exchange').length > 0 || (buyer && s.hasLender && !isResolved(s.mortgage.status));

  // ── A person said no to sending something the case cannot do without (the ID check, the signing pack, a search order,
  // the deposit request…): refusing the message is not refusing the step. Until it is done another way, it is a task. ──
  for (const pr of Object.values(s.proposals)) {
    if (pr.status !== 'rejected' || !pr.resolvedBy || pr.resolvedBy === 'system' || completed) continue;
    const d = pr.detail as { kind?: string; template?: string; searchType?: string; documents?: string[] };
    const what = pr.action === 'search_order' ? 'search_order' : d.kind ?? d.template ?? '';
    const still =
      what === 'search_order' ? !!d.searchType && !s.searches[d.searchType as keyof typeof s.searches]
      : what === 'id_check_request' ? s.idCheck.status === 'not_started'
      : what === 'proof_of_funds_request' ? s.proofOfFunds.status === 'not_started'
      : what === 'signing_pack' ? (d.documents ?? []).some((x) => !s.signing.documents.includes(x as never))
      : ESSENTIAL_UPDATES.has(what) ? !s.clientUpdateLastSentAt[what] || s.clientUpdateLastSentAt[what] < (pr.resolvedAt ?? '')
      : false;
    if (!still) continue;
    // Asked again since (pending or approved): that one is the task.
    if (Object.values(s.proposals).some((q) => q.eventId !== pr.eventId && q.status !== 'rejected' && (q.status === 'pending' || q.proposedAt > pr.proposedAt) && q.action === pr.action && JSON.stringify(q.detail.kind ?? q.detail.template ?? q.detail.searchType) === JSON.stringify(d.kind ?? d.template ?? d.searchType))) continue;
    // A newer signing pack waiting to go: one pack at a time on the list (what this one held comes back once that goes, if still unsent).
    // A pack whose deed is not on the case cannot go: adding the deed is the task.
    if (what === 'signing_pack' && ((d.documents as SignedDocument[] | undefined) ?? []).some((x) => !deedsReadyToSign(s).includes(x))) continue;
    if (what === 'signing_pack' && Object.values(s.proposals).some((q) => q.status === 'pending' && (q.detail as { kind?: string }).kind === 'signing_pack')) continue;
    add({ key: `resend:${pr.eventId}`, lane: RESEND_LANE[what] ?? 'case', title: RESEND_TITLE[what] ? RESEND_TITLE[what](d) : 'Send held message' });
  }

  // ── Before exchange ──
  // Our terms, sent and agreed on every case: the client's own agreement is on the file before the work goes far.
  if (!s.terms && !s.placement && !exchanged && ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'].includes(s.stage) && !s.clientUpdateLastSentAt.terms_request)
    add({ key: 'client_terms', lane: 'id_aml', title: 'Send terms of engagement to client' });
  // A report a person sent back is written again (their note says what to change); the case cannot move until it goes.
  if (buyer && s.reportOnTitle.status === 'rejected' && !exchanged)
    add({ key: 'report_on_title_redraft', lane: 'report_on_title', title: 'Redraft report on title' });
  // Approved and not gone (the send failed, or it was approved where nothing sends on its own): a person sends it.
  if (buyer && s.reportOnTitle.status === 'approved' && !exchanged)
    add({ key: 'report_on_title_send', lane: 'report_on_title', title: 'Send report on title to client' });
  // Our sole client died before exchange on a purchase: the case closes (the notices are drafted on their own tasks).
  const died = (s.partyEvents ?? []).find((p) => p.event === 'died' && deathCase(s, p.party, buyer ? 'buyer' : seller ? 'seller' : 'owner') === 'close');
  if (died && !s.abandoned && !completed) add({ key: 'death_close', lane: 'id_aml', title: `Close case: death of ${died.party.replace(/^the /, '')}` });
  // The firm's policy wants proof of funds and the form never went (the start-of-case send was not made or not approved): send it.
  // Something is already in hand when a proposal for it is waiting, or a person held one back (its own task, below, sends it).
  const everProposed = (kind: string) => Object.values(s.proposals).some((q) => ((q.detail as { kind?: string }).kind === kind || (q.detail as { template?: string }).template === kind) && (q.status === 'pending' || (q.status === 'rejected' && !!q.resolvedBy && q.resolvedBy !== 'system')));
  if (buyer && s.requireProofOfFunds && s.proofOfFunds.status === 'not_started' && !exchanged && !completed && !everProposed('proof_of_funds_request'))
    add({ key: 'proof_of_funds_request', lane: 'proof_of_funds', title: 'Send proof-of-funds form to client' });
  // Signed off, then something new about the money (a gift or loan mentioned later): the sign-off no longer covers it (money.md 1.1).
  const fundsQuestion = Object.values(s.issues).find((i) => i.kind === 'source_of_funds' && (i.status === 'open' || i.status === 'negotiating') && !/^Money still to arrive/.test(i.title));
  if (buyer && s.proofOfFunds.status === 'reviewed' && s.proofOfFunds.resolution === 'approve' && fundsQuestion && !exchanged && !completed && !everProposed('proof_of_funds_request'))
    add({ key: 'proof_of_funds_followup', lane: 'proof_of_funds', title: /^Extra money from the client/.test(fundsQuestion.title) ? 'Request proof of funds from client: additional money' : `Request proof of funds from client: ${fundsQuestion.title.charAt(0).toLowerCase()}${fundsQuestion.title.slice(1, 80)}` });
  if (!completed && (seller || remo || toe || deedOnly) && s.title.status === 'awaiting')
    add({ key: 'official_copies', lane: 'title', title: s.deedJob === 'first_registration' ? 'File epitome of title' : notLand(s) ? 'File proof of ownership and pitch agreement' : 'File official copies from HM Land Registry' });
  if (seller && p.hasExchange && atLeast('pre_contract') && !s.contractPack.sentAt && s.propertyForms.status === 'received' && s.title.status !== 'awaiting')
    add({ key: 'contract_pack', lane: 'exchange', title: "Send contract pack to buyer's solicitor" });
  if (seller && p.hasExchange && atLeast('pre_contract') && !s.contractPack.sentAt && !s.readiness.contractDocumentId && s.title.status !== 'awaiting' && !notLand(s) && !exchanged)
    add({ key: 'draft_contract', lane: 'exchange', title: 'Prepare draft contract' });
  if (tt === 'leasehold_sale' && atLeast('pre_contract') && s.managementPack.status === 'not_started')
    add({ key: 'management_pack_sale', lane: 'leasehold', title: 'Request management pack (LPE1) from managing agent' });
  if (seller && s.contractPack.sentAt && atLeast('contract_review') && !s.readiness.contractApprovedAt && !exchanged)
    add({ key: 'contract_approved_sale', lane: 'exchange', title: "Record contract approval by buyer's solicitor" });
  // A purchase's contract on file but no approval task on the list (it arrived before contract review, or the case was moved on by hand): approve it here.
  if (buyer && p.hasExchange && s.readiness.contractDocumentId && !s.readiness.contractApprovedAt && !exchanged && ['contract_review', 'pre_exchange'].includes(s.stage) && !Object.values(s.decisions).some((d) => d.kind === 'contract' && d.status === 'pending') && (!contractQueries(s).length || contractAmended(s)))
    add({ key: 'contract_approve', lane: 'exchange', title: contractMismatches(s).length ? `Settle contract for approval: ${mismatchWords(contractMismatches(s))}` : 'Approve contract for signature' });
  const unreplied = Object.values(s.inboundEnquiries ?? {}).filter((q) => !q.repliedAt);
  if (seller && unreplied.length && !exchanged)
    add({ key: 'buyer_enquiries', lane: 'enquiries', title: `Reply to buyer's enquiries (${unreplied.length})` });
  // The auction room: what happened is recorded from the day of the auction (the target exchange date), or at any time when no day is set.
  if (s.shapes?.includes('auction') && !exchanged && !s.auctionResult && s.stage !== 'instruction' && (!s.targetExchangeDate || s.targetExchangeDate.slice(0, 10) <= now.toISOString().slice(0, 10)))
    add({ key: 'auction_result', lane: 'exchange', title: 'Record auction result' });
  // A new build exchanged with completion on notice: the developer's notice gives the date, and the last steps are timed from it.
  if (exchanged && s.exchange.onNotice && !s.exchange.completionDate && !completed)
    add({ key: 'completion_notice', lane: 'completion', title: "Record completion date: developer's notice" });
  if (buyer && p.hasExchange && s.stage === 'pre_exchange' && s.exchange.conditionsMet && !exchanged && !held1)
    add({ key: 'exchange', lane: 'exchange', title: 'Exchange contracts' });
  if (seller && p.hasExchange && s.stage === 'pre_exchange' && s.exchange.conditionsMet && !exchanged && !held1)
    add({ key: 'exchange', lane: 'exchange', title: 'Exchange contracts' });

  // Exchanged: each side's signed part goes to the other the same day.
  if ((buyer || seller) && p.hasExchange && exchanged && !completed && !soldAtHammer(s) && !s.signedContractSentAt && !notLand(s) && workingDaysBetween(new Date(s.exchange.exchangedAt!), now, EW_CALENDAR) <= 10)
    add({ key: 'signed_contract_out', lane: 'exchange', title: `Send signed contract to ${buyer ? 'seller' : 'buyer'}'s solicitor`, dueDate: day(new Date(s.exchange.exchangedAt!)) });
  // ── The lender, where it is not written to by email: entered on its portal ──
  for (const x of Object.values(s.lenderSubmissions ?? {})) if (!x.doneAt) add({ key: `lender_submission:${x.id}`, lane: 'mortgage', title: `${x.title} (${viaWords(x.via)})` });
  // A report the lender has not answered: asked for again on the same portal every five working days until its reply is recorded.
  for (const x of Object.values(s.lenderSubmissions ?? {})) {
    if (!x.doneAt || completed || !awaitsLender(s, x.title)) continue;
    const next = addWorkingDays(new Date(x.chasedAt ?? x.doneAt), 5, EW_CALENDAR);
    if (now >= next) add({ key: `lender_chase:${x.id}`, lane: 'mortgage', title: `Chase lender for reply: ${x.title.replace(/^Report to lender: /, '')} (${viaWords(x.via)})`, dueDate: day(next) });
  }
  // Whether we may act for this lender at all, before the work is done for it.
  if (s.hasLender && !deedOnly && !s.placement && !exchanged && !completed && !s.lenderPanel && !s.lenderRequirements?.dealing?.panelNumber && !openIssueTitled(s, 'Separate representation'))
    add({ key: 'lender_panel', lane: 'mortgage', title: `Confirm firm is on lender's panel${s.mortgage.facts?.lender && s.mortgage.facts.lender !== 'unknown' ? `: ${s.mortgage.facts.lender}` : ''}` });
  // Completion missed or moved with the advance in: lenders want it back, or agreement to hold it.
  if ((s.completion.receivedFrom ?? []).includes('lender') && !completed && !s.completion.paymentSent && s.advance?.receivedAt && (s.advance.heldUntil ?? '') < now.toISOString().slice(0, 10) && (!!s.advance.movedAt || (!!completionDate && completionDate.slice(0, 10) < now.toISOString().slice(0, 10)))) {
    const from = s.advance.movedAt ?? completionDate!, days = s.lenderRequirements?.dealing?.returnDays;
    add({ key: 'advance_return', lane: 'completion', title: 'Return mortgage advance to lender', dueDate: days != null ? day(addWorkingDays(new Date(from), days, EW_CALENDAR)) : null });
  }

  // A deed back signed: a person checks it (every signatory, witnessed, the original with us) and records it.
  const DEED_TITLE: Record<string, string> = { mortgage_deed: 'Record signed mortgage deed', transfer: 'Record signed transfer (TR1)', contract: 'Record signed contract', deed_of_trust: 'Record signed declaration of trust' };
  for (const [deed, r] of Object.entries(s.signing.received ?? {})) {
    if (!r || completed) continue;
    const done = deed === 'contract' ? !!s.readiness.signedContractHeldAt : deed === 'transfer' ? !!s.deeds.transferDeedAt : deed === 'mortgage_deed' ? !!s.deeds.mortgageDeedAt : !!s.deeds.deedOfTrustAt;
    if (!done) add({ key: `signed_deed:${deed}`, lane: deed === 'contract' ? 'exchange' : 'pre_completion_checks', title: job && deed === 'transfer' ? `Record signed deed: ${job.deed!.replace(/^the /, '')}` : DEED_TITLE[deed] ?? 'Record signed deed' });
  }
  // ── The transfer (TR1): the buyer's side drafts it and the seller's approves it, before anyone signs ──
  if (buyer && p.hasExchange && !notLand(s) && (s.readiness.contractApprovedAt || exchanged) && !completed && !s.deeds.transferDraftSentAt && !s.deeds.transferDeedAt && !s.shapes?.includes('unrepresented_counterparty'))
    add({ key: 'draft_transfer', lane: 'exchange', title: "Send draft transfer (TR1) to seller's solicitor" });
  if (seller && p.hasExchange && !notLand(s) && s.readiness.contractApprovedAt && !completed && !s.deeds.transferApprovedAt && !s.deeds.transferDeedAt && !s.signing.documents.includes('transfer'))
    add({ key: 'transfer_approve', lane: 'exchange', title: "Approve draft transfer (TR1)" });
  // Exchanged: the deposit goes over the same day, unless we hold it ourselves.
  // In the auction room it was paid to the auctioneer on the day.
  if (buyer && exchanged && !soldAtHammer(s) && !completed && s.deposit.received && s.exchange.depositRoute !== 'held_by_us' && !moneyStopped && !paid('seller_solicitor', 'deposit'))
    add({ key: 'deposit_payment', lane: 'exchange', title: "Authorise deposit payment to seller's solicitor", dueDate: day(new Date(s.exchange.exchangedAt!)) });
  // A flat with a lender: the landlord insures the building, and the policy is in the management pack.
  if (buyer && tt === 'leasehold_purchase' && s.hasLender && exchanged && !completed && !s.preCompletion.insuranceConfirmedAt)
    add({ key: 'block_insurance', lane: 'pre_completion_checks', title: "Review landlord's buildings insurance", dueDate: completionDate });
  // ── Exchange to completion ──
  const sameDay = sameDayCompletion(s);
  const dated = !s.exchange.onNotice || !!s.exchange.completionDate;
  if (((exchanged && dated) || sameDay || ((remo || toe || premium > 0) && s.stage === 'pre_completion')) && !s.completion.statementGeneratedAt && !completed)
    add({ key: 'completion_statement', lane: 'exchange', title: 'Send completion statement to client' });
  // The lender's instructions come with its mortgage deed: nobody can sign it until it is on the case.
  if (s.hasLender && (buyer || newLending(s)) && (s.mortgage.status === 'cleared' || s.mortgage.status === 'reviewed') && !s.signing.files?.mortgage_deed && !s.deeds.mortgageDeedAt && !s.signing.documents.includes('mortgage_deed') && !s.signing.received?.mortgage_deed && !completed)
    add({ key: 'lender_instructions', lane: 'mortgage', title: 'File mortgage deed from lender' });
  // The certificate of title, only once it can be given unqualified (the checks below done), due the lender's notice before completion.
  if (s.hasLender && (buyer || remo) && isResolved(s.mortgage.status) && !s.deeds.certificateOfTitleAt && !completed && ((exchanged && dated) || sameDay || remo) && certificateOfTitleUnmet(s, now).length === 0) {
    const due = completionDate ? day(subtractWorkingDays(new Date(completionDate), Math.max(1, s.lenderInstructions?.noticeDays ?? s.lenderRequirements?.dealing?.noticeDays ?? 5), EW_CALENDAR)) : null;
    add({ key: 'certificate_of_title', lane: 'pre_completion_checks', title: certificateBy(s) === 'email' ? 'Send certificate of title to lender' : 'Submit certificate of title to lender', dueDate: due });
  }
  const lenderChecks = s.hasLender && (buyer || remo) && !completed && ((exchanged && dated) || sameDay || (remo && s.stage === 'pre_completion'));
  // A K16 protects for 15 working days: one that will have run out by completion is made again once a fresh one would last until then.
  const k16Lapses = !!s.preCompletion.bankruptcySearchAt && (k16Stale(s, now) || (!!completionDate && k16Stale(s, new Date(completionDate)))) && (!completionDate || workingDaysBetween(now, new Date(completionDate), EW_CALENDAR) <= 15);
  // Each is made once it will last: the K16 in the 15 working days before completion, the priority search in the 20 before it, which leaves time to register. A remortgage has no agreed date to work back from.
  const toGo = s.exchange.completionDate && completionDate ? workingDaysBetween(now, new Date(completionDate), EW_CALENDAR) : 0;
  // With HM Land Registry: nothing to do until it answers, unless it has been three working days.
  const withRegistry = (k: 'k16' | 'os1' | 'official_copies') => s.registry?.[k]?.status === 'waiting' && workingDaysBetween(new Date(s.registry[k]!.at), now, EW_CALENDAR) < 3;
  if (!withRegistry('k16') && lenderChecks && (toGo <= 15 || !!s.preCompletion.ordered?.k16) && (!s.preCompletion.bankruptcySearchAt || k16Lapses)) add(s.preCompletion.ordered?.k16 ? { key: 'bankruptcy_search_result', lane: 'pre_completion_checks', title: 'Record bankruptcy search result (K16)' } : { key: 'bankruptcy_search', lane: 'pre_completion_checks', title: s.preCompletion.bankruptcySearchAt ? 'Renew bankruptcy search (K16)' : 'Order bankruptcy search (K16)' });
  const os1Ends = s.preCompletion.prioritySearchExpiresAt ? Date.parse(s.preCompletion.prioritySearchExpiresAt) : null;
  const os1Expired = os1Ends != null && (os1Ends < now.getTime() || (!!completionDate && toGo <= 20 && os1Ends <= Date.parse(completionDate)));
  // Every purchase needs a priority search (a cash buyer's registration is protected the same way); a remortgage, for its lender.
  const os1Due = !completed && ((buyer && ((exchanged && dated) || sameDay)) || (remo && s.hasLender && s.stage === 'pre_completion'));
  if (!withRegistry('os1') && os1Due && !notLand(s) && (toGo <= 20 || !!s.preCompletion.ordered?.os1) && (!s.preCompletion.prioritySearchAt || os1Expired)) add(s.preCompletion.ordered?.os1 ? { key: 'priority_search_result', lane: 'pre_completion_checks', title: isUnregistered(s) ? 'Record land charges search result (K15)' : `Record priority search result (${priorityForm(s)})` } : { key: 'priority_search', lane: 'pre_completion_checks', title: isUnregistered(s) ? (os1Expired ? 'Renew land charges search (K15)' : 'Order land charges search (K15)') : os1Expired ? `Renew priority search (${priorityForm(s)})` : `Order priority search (${priorityForm(s)})` });
  // The client's money is asked for once the completion statement is out; the lender's advance only against the certificate of title.
  const asked = (role: string) => s.waits.some((w) => w.key === 'funds' && w.subject === role);
  const received = (role: string) => (s.completion.receivedFrom ?? []).includes(role as never);
  const clientRoles = deedOnly && !premium ? [] : fundsFrom.filter((f) => f === 'client' || f === 'isa_provider');
  // No money is asked for while the case is held (a sanctions match, a report to the NCA): the machine refuses it too.
  if (!moneyStopped && (s.stage === 'pre_completion' || (sameDay && s.completion.statementGeneratedAt)) && clientRoles.some((r) => !asked(r) && !received(r)))
    add({ key: 'funds_request', lane: 'completion', title: 'Request completion money from client' });
  if (s.stage === 'pre_completion' && fundsFrom.includes('buyer_solicitor') && !s.completion.fundsReceivedAt)
    add({ key: 'completion_monies', lane: 'completion', title: "Record completion money from buyer's solicitor", dueDate: completionDate });
  if (s.stage === 'pre_completion' && fundsFrom.includes('incoming_owner') && (s.considerationPennies ?? 0) > 0 && !s.completion.fundsReceivedAt && !(s.completion.receivedFrom ?? []).includes('incoming_owner'))
    add({ key: 'consideration', lane: 'completion', title: 'Record consideration from incoming owner', dueDate: completionDate });
  if ((buyer || premium > 0) && s.stage === 'pre_completion' && s.completion.fundsReceivedAt && !short && !moneyOf(s).uncleared.length && !moneyStopped && !paid('seller_solicitor', 'completion_monies'))
    add({ key: 'completion_payment', lane: 'completion', title: job ? `Authorise payment to ${job.otherWord.replace(/^the /, '')}` : "Authorise completion payment to seller's solicitor", dueDate: completionDate });
  if ((buyer || premium > 0) && s.stage === 'pre_completion' && paid('seller_solicitor', 'completion_monies') && !s.completion.paymentSent && !moneyStopped)
    add({ key: 'completion_payment_sent', lane: 'completion', title: 'Record CHAPS payment: completion money', dueDate: completionDate });
  // Paid out of the money that came in for it: offered once it has all arrived (before, it is another client's money, and refused).
  // A sale pays its lender the day it completes, out of the completion money; a remortgage pays the old lender to complete.
  if (s.redemption.status === 'received' && !moneyStopped && !paid('lender') && ((seller && completed) || (remo && s.stage === 'pre_completion' && !!s.completion.fundsReceivedAt)))
    add({ key: 'redemption_payment', lane: 'redemption', title: 'Authorise redemption payment to lender', dueDate: completed ? day(new Date(s.completion.confirmedAt!)) : completionDate });
  // Confirm completion only when that is the one thing left (the signed TR1 in, the money in and paid): offered before, it is refused.
  // No money moves on some transfers (a court order, a gift of a share): then completion needs no funds in.
  const fundsExpected = deedOnly ? premium > 0 : fundsFrom.some((f) => (f === 'lender' && s.hasLender) || f === 'client' || f === 'buyer_solicitor' || f === 'isa_provider' || (f === 'incoming_owner' && (s.considerationPennies ?? 0) > 0));
  if (s.stage === 'pre_completion' && !completed && (s.completion.fundsReceivedAt || !fundsExpected) && ((!buyer && !premium) || (paid('seller_solicitor', 'completion_monies') && !!s.completion.paymentSent)) && stageBlockers(s).every((b) => b === 'completion not confirmed') && !moneyStopped && (!lenderChecks || lenderChecksUnmet(s, now).length === 0))
    add({ key: 'completion', lane: 'completion', title: job && !job.form ? `Confirm completion: ${job.word}` : job && !job.deed ? 'Confirm ready to lodge' : 'Confirm completion', dueDate: completionDate });

  // The tax answers the basis is worked out from (sdlt-facts.ts): the buyers' before exchange, the seller's two CGT questions.
  // The tax questions go to the client, who answers them in their portal; once sent it is a wait (chased), answerable in place.
  // Sent back because it had been held too long: asked for again when the case is ready for it, never by itself.
  if (s.moneyWentBack && buyer && !exchanged && !s.deposit.received && s.readiness.contractApprovedAt && (s.clientUpdateLastSentAt.deposit_request ?? '') < s.moneyWentBack.at) add({ key: 'deposit_again', lane: 'exchange', title: 'Request deposit from client' });
  if (taxed && !s.sdltFacts && !exchanged && !completed && !s.taxAnswers) add({ key: 'tax_questions', lane: 'exchange', title: 'Send Stamp Duty questions to client' });
  if (seller && !s.cgtFacts && !exchanged && !s.taxAnswers) add({ key: 'tax_questions', lane: 'exchange', title: 'Send Capital Gains Tax questions to client' });
  // A new build's contract carries a long-stop date: on the case, so its clock is watched (dates.ts).
  if (buyer && s.shapes?.includes('new_build') && !s.longStopDate && !completed && ['contract_review', 'pre_exchange', 'exchanged', 'pre_completion'].includes(s.stage)) add({ key: 'longstop_date', lane: 'exchange', title: 'Record long-stop date' });
  // Tenants in common: their declaration of trust, drawn up from what each puts in; again if the price changed before they signed it.
  const trustJob = s.deedJob === 'trust_deed' && !s.deeds.transferDeedAt;
  if ((((buyer || toe) && deedOfTrustApplies(s)) || trustJob) && !s.deeds.deedOfTrustAt && !s.signing.received?.deed_of_trust && !completed) {
    const repriced = !!s.trustDeed && !!s.trustDeed.pricePennies && !!s.purchasePricePennies && s.trustDeed.pricePennies !== s.purchasePricePennies;
    if (repriced || (!s.trustDeed && !s.signing.documents.includes('deed_of_trust'))) add({ key: 'trust_deed', lane: trustJob ? 'case' : 'co_ownership', title: repriced ? 'Update declaration of trust: price changed' : 'Draft declaration of trust' });
  }

  // The final bill, before anything is taken from client money for fees and before the file closes (SRA Accounts Rules 4.3).
  // It goes with the completion statement, whose figures it makes up.
  if ((completed || (s.completion.statementGeneratedAt && ['exchanged', 'pre_completion'].includes(s.stage))) && !s.finalBill) add({ key: 'final_bill', lane: 'completion', title: completed ? 'Send final bill to client' : 'Send bill to client' });

  // ── After registration (theme H): the new register read; a requisition that cannot be met in time ──
  const wrongTitle = !!s.postCompletion.registeredTitle && !!s.title.facts?.titleNumber && s.postCompletion.registeredTitle.replace(/\s/g, '') !== s.title.facts.titleNumber.replace(/\s/g, '').toUpperCase();
  if (s.postCompletion.ap1ConfirmedAt && !s.registerCheckedAt && p.registration === 'ap1') add({ key: 'register_check', lane: 'registration', title: 'Review updated register', ...(wrongTitle ? { detail: `Registered as ${s.postCompletion.registeredTitle}; the title on the case is ${s.title.facts?.titleNumber}.` } : {}) });
  for (const r of s.postCompletion.requisitions.filter((x) => !x.respondedAt && x.deadline)) {
    if (workingDaysBetween(now, new Date(r.deadline!), EW_CALENDAR) <= 5) add({ key: `requisition_extend:${r.eventId}`, lane: 'registration', title: 'Extend requisition deadline', dueDate: r.deadline!.slice(0, 10) });
  }

  // A sale: the buyer's deposit is ours to receive on exchange (unless it went up the chain) (exchange.md 5.4).
  if (seller && exchanged && !completed && !s.deposit.received && s.exchange.depositRoute !== 'up_the_chain') add({ key: 'deposit_in', lane: 'exchange', title: "Record deposit from buyer's solicitor", dueDate: s.exchange.exchangedAt ? day(addWorkingDays(new Date(s.exchange.exchangedAt), 1, EW_CALENDAR)) : null });

  // ── Charges and undertakings (charges.ts) ──
  if ((seller || remo) && !exchanged && !completed) for (const c of (s.otherCharges ?? []).filter((x) => x.status === 'to_redeem')) add({ key: `charge_statement:${c.id}`, lane: 'redemption', title: `Request redemption figure from ${c.chargee}` });
  if (seller && exchanged && !completed && anythingCharged(s) && !s.undertaking) add({ key: 'undertaking', lane: 'redemption', title: "Send undertaking to redeem to buyer's solicitor", dueDate: completionDate });
  if (seller && exchanged && !completed && !anythingCharged(s) && !s.completionInfoReplied) add({ key: 'completion_information_reply', lane: 'completion', title: "Send completion information (TA13) to buyer's solicitor", dueDate: completionDate });
  if (completed) for (const c of (s.otherCharges ?? []).filter((x) => x.status === 'received')) add({ key: `charge_redeemed:${c.id}`, lane: 'redemption', title: `Record redemption: ${c.chargee}` });
  if (completed && s.undertaking && !s.undertaking.dischargedAt && allDischarged(s)) add({ key: 'undertaking_discharge', lane: 'registration', title: "Confirm discharge of charges to buyer's solicitor" });

  // ── After completion ──
  if (seller && completed && p.hasExchange && !notLand(s) && !s.transferSentAt && workingDaysBetween(new Date(s.completion.confirmedAt!), now, EW_CALENDAR) <= 20) add({ key: 'transfer_out', lane: 'completion', title: "Confirm completion and send dated TR1 to buyer's solicitor", dueDate: day(new Date(s.completion.confirmedAt!)) });
  if (seller && completed && s.finalBill && !paid('client') && (!s.hasExistingMortgage || paid('lender'))) add({ key: 'balance_to_client', lane: 'completion', title: 'Authorise payment of balance to client' });
  // The agent's invoice came in with its bank details: their commission is paid from the proceeds, against the client's authority (completion.md 4.12).
  if (seller && completed && Object.values(s.bankDetails).some((b) => b.payeeKind === 'estate_agent') && !paid('estate_agent')) add({ key: 'agent_commission', lane: 'completion', title: "Authorise estate agent's commission" });
  if (completed && (seller || remo) && s.redemption.status === 'received' && paid('lender')) add({ key: 'mortgage_redeemed', lane: 'redemption', title: 'Record mortgage redemption' });
  if (completed && taxed && !s.postCompletion.sdltSubmittedAt && !s.sdltNotRequiredAt)
    add({ key: 'sdlt', lane: 'registration', title: s.sdltBasis?.wales ? 'File LTT return' : 'File SDLT return', ...(staircase ? { detail: 'No return if they paid on the full value when they first bought (unless the freehold is being transferred), or if their share is still 80% or less. Otherwise a return is due for this purchase and every later one. The tax: work it out on everything paid for the shares so far, then take the part this payment is of that total.' } : {}), dueDate: day(new Date(Date.parse(s.completion.confirmedAt!) + (s.sdltBasis?.wales ? 30 : 14) * 86_400_000)) });
  // The tax goes with the return (completion.md 6.3): paid to HMRC's account, verified like any other.
  if (completed && taxed && s.postCompletion.sdltSubmittedAt && !s.sdltBasis?.wales && !s.postCompletion.sdltPaidOn && !paid('hmrc') && (() => { const c = chargeableConsideration(s); return !!c && computeSdlt(c, { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false }).totalPennies > 0; })())
    add({ key: 'sdlt_payment', lane: 'registration', title: 'Authorise Stamp Duty payment to HMRC' });
  const sdltDone = !taxed || !!s.postCompletion.sdltSubmittedAt || !!s.sdltNotRequiredAt;
  if (completed && p.registration === 'ap1' && sdltDone && !s.postCompletion.ap1SubmittedAt && (!buyer || transferIn(s)))
    add({ key: 'ap1', lane: 'registration', title: job && job.form !== 'AP1' ? (s.deedJob === 'first_registration' ? 'Lodge first registration (FR1)' : `Lodge ${job.form} at HM Land Registry`) : isUnregistered(s) ? 'Lodge first registration (FR1)' : 'Lodge AP1 at HM Land Registry', dueDate: s.preCompletion.prioritySearchExpiresAt ?? null });
  if (completed && tt === 'leasehold_purchase' && !(s.postCompletion as { noticeOfAssignmentAt?: string | null }).noticeOfAssignmentAt)
    add({ key: 'notice_of_assignment', lane: 'leasehold', title: 'Serve notice of assignment on landlord' });
  if (s.stage === 'post_completion' && !closeProblem(s))
    add({ key: 'close_file', lane: 'registration', title: 'Close file' });
  // What the case waits for and the firm's own case system says is in: filed or recorded here, not chased.
  for (const t of tickedWaits(s)) {
    const key = `arrived:${t.key}:${t.subject}`;
    add({ key, lane: ARRIVED[t.key]?.lane ?? 'exchange', title: arrivedTitle(s, t.key, t.subject) });
  }
  return out;
}
