/**
 * Timer / SLA system (spec 2.6) — a first-class citizen, not an add-on.
 *
 * Every "waiting on someone else" state is a WaitState in the projection (opened and
 * closed by events). This module answers, purely: "given the waits, the chases and
 * escalations already logged, and the time now — what is due?" The service turns each
 * due action into a chase (template message via the comms port → `chase_sent`) or an
 * escalation (`escalation_raised`, which is a DecisionEvent for a human).
 *
 * All durations are E&W WORKING days. Defaults live here; a tenant can override a
 * wait's numbers via engine_sla_override (store.ts loads them into an SlaConfig).
 */
import { prettyDate } from './notes';
import { chargeableConsideration } from './sdlt-facts';
import type { MatterState, WaitKey, WaitState } from './types';
import { auctionCompletionDue, firstRegistrationDue, isaReceivedAt, lisaWindowEnds } from './dates';
import { notLand, priorityForm, profileOf } from './transactions';
import { newLending, ownerTax, openIssues, openWaits, unaskedWaits, waitUnasked } from './types';
import { duplicateIssue, ISSUE_KIND_SPEC, MORTGAGE_EXPIRY_CRITICAL_DAYS, MORTGAGE_EXPIRY_WARNING_DAYS, type IssueKind, type IssueSeverity } from './issues';
import { openIssues as openIssuesOf } from './types';
import { isWorkingDay, workingDaysBetween, type WorkingCalendar, EW_CALENDAR, addWorkingDays, subtractWorkingDays } from './working-days';
import { computeSdlt, sdltLabel } from './sdlt';
import { dayDate } from './notes';
import { enquiryName, searchName } from './proposal-words';
import { count } from '../../plural';
import { tickedWaits } from './case-system-steps';

export interface SlaRule {
  waitKey: WaitKey;
  /** First chase after this many working days. */
  chaseAfter: number;
  /** Repeat chases every N working days after the first (null = chase once). */
  chaseEvery: number | null;
  /** Raise an escalation decision after this many working days. */
  escalateAfter: number;
  /** After an escalation is resolved, re-escalate if still waiting after this many more working days. */
  reEscalateAfter: number;
  recipientRole: 'seller_solicitor' | 'search_provider' | 'lender' | 'broker' | 'client' | 'id_provider' | 'hmlr' | 'managing_agent';
  template: string;
}

export type SlaConfig = Record<WaitKey, SlaRule>;

export const DEFAULT_SLA: SlaConfig = {
  // spec: 15 working days default → chase at day 10, escalate at day 18
  search: { waitKey: 'search', chaseAfter: 10, chaseEvery: 3, escalateAfter: 18, reEscalateAfter: 5, recipientRole: 'search_provider', template: 'chase_search_provider' },
  // spec: 5 working days → chase at day 5, repeat every 3 days, escalate at day 15
  enquiry: { waitKey: 'enquiry', chaseAfter: 5, chaseEvery: 3, escalateAfter: 15, reEscalateAfter: 5, recipientRole: 'seller_solicitor', template: 'chase_enquiry_reply' },
  id_check: { waitKey: 'id_check', chaseAfter: 3, chaseEvery: 2, escalateAfter: 7, reEscalateAfter: 3, recipientRole: 'client', template: 'chase_id_documents' },
  funds: { waitKey: 'funds', chaseAfter: 2, chaseEvery: 1, escalateAfter: 4, reEscalateAfter: 2, recipientRole: 'lender', template: 'chase_completion_funds' },
  registration: { waitKey: 'registration', chaseAfter: 30, chaseEvery: 10, escalateAfter: 60, reEscalateAfter: 20, recipientRole: 'hmlr', template: 'chase_hmlr_registration' },
  // The client owes us the proof-of-funds form: nudge early and often, escalate to the handler after two weeks.
  proof_of_funds: { waitKey: 'proof_of_funds', chaseAfter: 3, chaseEvery: 3, escalateAfter: 10, reEscalateAfter: 5, recipientRole: 'client', template: 'chase_proof_of_funds' },
  // Management packs take 2–8 weeks and the seller's side owes them: chase from day 10.
  management_pack: { waitKey: 'management_pack', chaseAfter: 10, chaseEvery: 5, escalateAfter: 20, reEscalateAfter: 5, recipientRole: 'seller_solicitor', template: 'chase_management_pack' },
  // Sale: the client owes us the protocol forms; nothing goes out until they are back.
  property_forms: { waitKey: 'property_forms', chaseAfter: 5, chaseEvery: 3, escalateAfter: 12, reEscalateAfter: 5, recipientRole: 'client', template: 'chase_property_forms' },
  // Lenders: redemption statements in days, consents in weeks, discharges (DS1 / e-DS1) in weeks.
  redemption: { waitKey: 'redemption', chaseAfter: 3, chaseEvery: 3, escalateAfter: 8, reEscalateAfter: 3, recipientRole: 'lender', template: 'chase_redemption_statement' },
  // Purchase: the seller's solicitor owes us the draft contract pack from the day we ask; a week is generous, then every three working days.
  signed_documents: { waitKey: 'signed_documents', chaseAfter: 4, chaseEvery: 3, escalateAfter: 12, reEscalateAfter: 5, recipientRole: 'client', template: 'chase_signed_documents' },
  // The client's own arrangements, checked on so they never drift: the mortgage offer every two weeks from a fortnight in, the survey from a week in.
  mortgage_offer: { waitKey: 'mortgage_offer', chaseAfter: 10, chaseEvery: 10, escalateAfter: 25, reEscalateAfter: 10, recipientRole: 'client', template: 'chase_mortgage_offer' },
  survey: { waitKey: 'survey', chaseAfter: 5, chaseEvery: 7, escalateAfter: 20, reEscalateAfter: 10, recipientRole: 'client', template: 'chase_survey' },
  // Asked on exchange: completion cannot go ahead without the replies.
  completion_information: { waitKey: 'completion_information', chaseAfter: 3, chaseEvery: 2, escalateAfter: 6, reEscalateAfter: 2, recipientRole: 'seller_solicitor', template: 'chase_completion_information' },
  transfer_deed: { waitKey: 'transfer_deed', chaseAfter: 3, chaseEvery: 2, escalateAfter: 8, reEscalateAfter: 3, recipientRole: 'seller_solicitor', template: 'chase_signed_transfer' },
  contract_pack: { waitKey: 'contract_pack', chaseAfter: 5, chaseEvery: 3, escalateAfter: 15, reEscalateAfter: 5, recipientRole: 'seller_solicitor', template: 'chase_contract_pack' },
  lender_consent: { waitKey: 'lender_consent', chaseAfter: 5, chaseEvery: 5, escalateAfter: 15, reEscalateAfter: 5, recipientRole: 'lender', template: 'chase_lender_consent' },
  // The client owes us: the deposit before exchange, their answers (how they own it, authority to exchange), insurance from exchange.
  deposit: { waitKey: 'deposit', chaseAfter: 3, chaseEvery: 3, escalateAfter: 8, reEscalateAfter: 3, recipientRole: 'client', template: 'chase_deposit' },
  tax_answers: { waitKey: 'tax_answers', chaseAfter: 2, chaseEvery: 3, escalateAfter: 8, reEscalateAfter: 3, recipientRole: 'client', template: 'chase_tax_answers' },
  client_decision: { waitKey: 'client_decision', chaseAfter: 3, chaseEvery: 3, escalateAfter: 8, reEscalateAfter: 3, recipientRole: 'client', template: 'chase_ownership_basis' },
  terms: { waitKey: 'terms', chaseAfter: 3, chaseEvery: 4, escalateAfter: 10, reEscalateAfter: 5, recipientRole: 'client', template: 'chase_terms' },
  insurance: { waitKey: 'insurance', chaseAfter: 3, chaseEvery: 2, escalateAfter: 6, reEscalateAfter: 2, recipientRole: 'client', template: 'chase_buildings_insurance' },
  // A lender's retention (works, a re-inspection): released after completion, chased monthly until it is.
  retention_release: { waitKey: 'retention_release', chaseAfter: 20, chaseEvery: 20, escalateAfter: 60, reEscalateAfter: 20, recipientRole: 'lender', template: 'chase_retention_release' },
  // A purchase: the seller's solicitor's undertaking to send their client's DS1 after completion (CCP 12(ii)).
  seller_discharge: { waitKey: 'seller_discharge', chaseAfter: 10, chaseEvery: 10, escalateAfter: 30, reEscalateAfter: 10, recipientRole: 'seller_solicitor', template: 'chase_seller_discharge' },
  discharge: { waitKey: 'discharge', chaseAfter: 10, chaseEvery: 10, escalateAfter: 30, reEscalateAfter: 10, recipientRole: 'lender', template: 'chase_discharge' },
};

export interface DueAction {
  kind: 'chase' | 'escalate';
  wait: WaitState;
  rule: SlaRule;
  ageWorkingDays: number;
}

/**
 * Who a wait is chased with, and in what words. One wait key, several things owed: the client's balance is chased with the
 * client, not the lender; an enquiry with whoever it was put to; each decision in its own words. Used by the timer and by Chase Now.
 */
export function ruleForWait(state: MatterState, wait: Pick<WaitState, 'key' | 'subject'>, base: SlaRule): SlaRule {
  return wait.key === 'management_pack' && state.transactionType === 'leasehold_sale' ? { ...base, recipientRole: 'managing_agent' }
    // An ISA bonus or a Lifetime ISA comes from its manager, who only the client can press.
    : wait.key === 'funds' && wait.subject === 'isa_provider' ? { ...base, recipientRole: 'client', template: 'chase_isa_funds' }
    : wait.key === 'funds' && wait.subject !== 'lender' ? { ...base, recipientRole: 'client', template: 'chase_client_funds' }
    : wait.key === 'enquiry' && state.enquiries[wait.subject]?.to ? { ...base, recipientRole: state.enquiries[wait.subject].to!, template: `chase_enquiry_${state.enquiries[wait.subject].to}` }
    : wait.key === 'client_decision' ? { ...base, template: wait.subject === 'exchange_authority' ? 'chase_exchange_authority' : 'chase_ownership_basis' }
    : base;
}

/**
 * What the timer should do right now for one matter. Deterministic in (state, now).
 * A wait yields at most one chase and at most one escalation per tick; the events
 * those produce change the state so the next tick sees them.
 */
export function dueActions(state: MatterState, now: Date, sla: SlaConfig = DEFAULT_SLA, cal: WorkingCalendar = EW_CALENDAR): DueAction[] {
  const out: DueAction[] = [];
  const unasked = unaskedWaits(state);
  const ticked = new Set(tickedWaits(state).map((t) => `${t.key}:${t.subject}`));
  for (const wait of openWaits(state)) {
    const base = sla[wait.key];
    if (!base) continue;
    // Not asked yet (the request is waiting for a person): nothing to chase them about.
    if (waitUnasked(state, wait, unasked)) continue;
    // The firm's own case system says it is in: filing it is a task here (due.ts), and chasing them for it would be wrong.
    if (ticked.has(`${wait.key}:${wait.subject}`)) continue;
    const rule = ruleForWait(state, wait, base);
    const age = workingDaysBetween(new Date(wait.openedAt), now, cal);

    // A survey the client has booked is not chased before the date (and a few days for the report).
    const booked = (wait.key === 'survey' && state.survey.plan?.plan === 'booked' && state.survey.plan.date ? new Date(`${state.survey.plan.date}T00:00:00Z`).getTime() + 7 * 86_400_000 > now.getTime() : false)
      // They told us it is done or on its way: not chased before it has had time to arrive.
      || (!!wait.reported && wait.reported.until >= now.toISOString().slice(0, 10));
    // Chase: first at chaseAfter, then every chaseEvery working days since the last chase.
    // Ordered in the firm's InTouch: InTouch's suppliers deal with the client, and there is nobody for us to chase.
    if (age >= rule.chaseAfter && !booked && wait.via !== 'intouch') {
      const last = wait.chasesSentAt[wait.chasesSentAt.length - 1];
      if (!last) out.push({ kind: 'chase', wait, rule, ageWorkingDays: age });
      else if (rule.chaseEvery !== null && workingDaysBetween(new Date(last), now, cal) >= rule.chaseEvery) out.push({ kind: 'chase', wait, rule, ageWorkingDays: age });
    }

    // Escalate: once at escalateAfter; again only after a resolved escalation has aged reEscalateAfter.
    if (age >= rule.escalateAfter) {
      const open = wait.escalations.find((e) => e.resolvedAt === null);
      if (!open) {
        const lastResolved = wait.escalations.filter((e) => e.resolvedAt).map((e) => e.resolvedAt as string).sort().pop();
        if (!lastResolved || workingDaysBetween(new Date(lastResolved), now, cal) >= rule.reEscalateAfter) {
          out.push({ kind: 'escalate', wait, rule, ageWorkingDays: age });
        }
      }
    }
  }
  return out;
}

/** Merge tenant overrides (partial numbers) onto the defaults. */
export function withOverrides(overrides: Array<Partial<SlaRule> & { waitKey: WaitKey }>, base: SlaConfig = DEFAULT_SLA): SlaConfig {
  const cfg: SlaConfig = { ...base };
  for (const o of overrides) {
    if (!cfg[o.waitKey]) continue;
    cfg[o.waitKey] = { ...cfg[o.waitKey], ...stripUndefined(o) };
  }
  return cfg;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

// ───────────────────────────── deadlines (eventualities) ─────────────────────────────

export type DeadlineKind = 'mortgage_offer_expiry' | 'sdlt_filing' | 'notice_to_complete' | 'requisition_reply' | 'stale_issue' | 'priority_period_expiry' | 'certificate_of_title' | 'first_registration' | 'lisa_window' | 'auction_completion' | 'longstop_date' | 'sdlt_refund' | 'nrs_refund' | 'target_exchange' | 'advance_due' | 'redemption_payment' | 'sdlt_overdue' | 'final_inspection';

export interface DeadlineAction {
  kind: DeadlineKind;
  /** ISO date the deadline falls on. */
  dueDate: string;
  /** Working days until the deadline (negative = passed). */
  workingDaysLeft: number;
  summary: string;
  subject: string;
}

/**
 * How many working days before a deadline the engine raises it (one escalation per deadline, by subject).
 * `stale_issue` is the other way round: an open issue nobody has touched for this many working days is raised.
 */
export const DEADLINE_LEAD: Record<DeadlineKind, number> = { mortgage_offer_expiry: 15, sdlt_filing: 5, notice_to_complete: 2, requisition_reply: 5, stale_issue: 10, priority_period_expiry: 2, certificate_of_title: 3, first_registration: 10, lisa_window: 15, auction_completion: 5, longstop_date: 20, sdlt_refund: 60, nrs_refund: 40, target_exchange: 5, advance_due: 1, redemption_payment: 0, sdlt_overdue: 0, final_inspection: 0 };
/** Working days before completion a lender usually needs the certificate of title (UK Finance Handbook practice). */
export const CERTIFICATE_OF_TITLE_NOTICE = 5;

/**
 * Hard dates a conveyancer must not sail past. Unlike waits (something is owed to us),
 * a deadline is something we owe: nothing is chased, a person is told in time. Each is
 * raised once — the escalation's subject is `deadline:<kind>:<date>`, and an existing
 * decision with that subject (pending or resolved) means it has been raised.
 */
export function deadlineActions(state: MatterState, now: Date, cal: WorkingCalendar = EW_CALENDAR, /** Every date still standing, raised already or not yet near: what escalation.ts settles against. */ standing = false): DeadlineAction[] {
  if (!state.enrolled || state.abandoned || state.manualHandling.required) return [];
  const out: DeadlineAction[] = [];
  const raised = new Set(Object.values(state.decisions).map((d) => d.subject ?? ''));
  const push = (kind: DeadlineKind, dueDate: string, summary: string) => {
    const subject = `deadline:${kind}:${dueDate}`;
    if (raised.has(subject) && !standing) return;
    const left = workingDaysBetween(now, new Date(dueDate), cal) * (new Date(dueDate) < now ? -1 : 1);
    if (standing || left <= DEADLINE_LEAD[kind]) out.push({ kind, dueDate, workingDaysLeft: left, summary, subject });
  };
  const expiry = state.mortgage.facts?.expiryDate;
  // A case with no exchange (a remortgage, a transfer) has until completion; once completed, the offer has been used.
  const exchanges = profileOf(state.transactionType ?? 'freehold_purchase').side !== 'owner';
  if (state.hasLender && expiry && !state.completion.confirmedAt && !state.exchange.exchangedAt && (state.mortgage.status === 'cleared' || state.mortgage.status === 'reviewed')) {
    push('mortgage_offer_expiry', expiry, `The mortgage offer expires on ${dayDate(expiry)} and ${exchanges ? 'contracts are not exchanged. Exchange' : 'the case has not completed. Complete'} before then, or request an extension or re-issue now. A lapsed offer reopens the mortgage and holds ${exchanges ? 'exchange' : 'completion'}.`);
  }
  // The certificate of title: our certificate to the lender, through its portal, so the advance arrives for completion.
  // (A remortgage has no exchange: its completion date is the one agreed with the lender and the client.)
  const cotCompletion = state.exchange.completionDate ?? (newLending(state) ? state.targetCompletionDate : null);
  if (state.hasLender && (state.exchange.exchangedAt || newLending(state)) && cotCompletion && !state.deeds.certificateOfTitleAt && !state.completion.confirmedAt) {
    // A Friday or the day before a bank holiday (completion.md 3.10): money that slips waits days, so everything goes a day earlier.
    const cd = new Date(`${cotCompletion.slice(0, 10)}T12:00:00Z`);
    const beforeBreak = !isWorkingDay(new Date(cd.getTime() + 86_400_000), cal);
    const due = subtractWorkingDays(new Date(cotCompletion), Math.max(1, state.lenderInstructions?.noticeDays ?? state.lenderRequirements?.dealing?.noticeDays ?? CERTIFICATE_OF_TITLE_NOTICE) + (beforeBreak ? 1 : 0), cal).toISOString().slice(0, 10);
    push('certificate_of_title', due, `${beforeBreak ? `Completion is on ${cd.getUTCDay() === 5 ? 'a Friday' : 'the day before a bank holiday'}, so this is due a day early: late money would wait until the next working day. ` : ''}Send the certificate of title to the lender (through its portal) by ${prettyDate(due)}, ${CERTIFICATE_OF_TITLE_NOTICE} working days before completion on ${prettyDate(cotCompletion)}. Then record it under the lender's completion requirements.`);
  }
  if (state.completion.confirmedAt && !notLand(state) && !state.postCompletion.sdltSubmittedAt && !state.sdltNotRequiredAt) {
    const wales = !!state.sdltBasis?.wales;
    const due = new Date(new Date(state.completion.confirmedAt).getTime() + (wales ? 30 : 14) * 86_400_000).toISOString().slice(0, 10);
    const price = chargeableConsideration(state);
    const basis = { ...(state.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: state.shapes?.includes('company_buyer') ?? false };
    const est = price ? computeSdlt(price, basis) : null;
    if (wales) push('sdlt_filing', due, `The Land Transaction Tax return and payment are due to the Welsh Revenue Authority within 30 days of completion (${dayDate(state.completion.confirmedAt)}), by ${dayDate(due)}.${est ? ` Estimate: £${(est.totalPennies / 100).toLocaleString('en-GB')} (${est.scheme}).` : ''}`);
    else push('sdlt_filing', due, `The SDLT return and payment are due within 14 days of completion (${dayDate(state.completion.confirmedAt)}), by ${dayDate(due)}. Late filing incurs an automatic penalty and interest.${est ? ` Estimate on the ${sdltLabel(basis)} basis: £${(est.totalPennies / 100).toLocaleString('en-GB')} (${est.scheme}); check against HMRC's calculator.` : ''}`);
  }
  // The advance must be in the day before completion (completion.md 2.7): not in by then, the lender is chased today.
  if (state.hasLender && state.exchange.completionDate && !state.completion.confirmedAt && !(state.completion.receivedFrom ?? []).includes('lender') && state.deeds.certificateOfTitleAt) {
    const dayBefore = subtractWorkingDays(new Date(state.exchange.completionDate), 1, cal).toISOString().slice(0, 10);
    push('advance_due', dayBefore, `The mortgage advance has not been received and completion is on ${dayDate(state.exchange.completionDate)}. Telephone the lender's completions team today (quote the certificate reference), warn the seller's solicitor and the chain, and agree a later time or date if it will not arrive.`);
  }
  // The redemption goes the same day as completion: daily interest runs and our undertaking is at risk (completion.md 4.7).
  if (state.completion.confirmedAt && state.hasExistingMortgage && (state.transactionType === 'freehold_sale' || state.transactionType === 'leasehold_sale' || newLending(state)) && state.redemption.status !== 'redeemed' && state.redemption.status !== 'discharged') {
    push('redemption_payment', state.completion.confirmedAt.slice(0, 10), `Completion was on ${prettyDate(state.completion.confirmedAt)} and the mortgage has not been redeemed. Send the redemption money today: interest accrues daily and our undertaking to the buyer's solicitor depends on it.`);
  }
  // Past the filing date: a penalty is running (completion.md 6.2).
  if (state.completion.confirmedAt && !notLand(state) && !state.postCompletion.sdltSubmittedAt && !state.sdltNotRequiredAt && (state.transactionType === 'freehold_purchase' || state.transactionType === 'leasehold_purchase' || ownerTax(state))) {
    const days = state.sdltBasis?.wales ? 30 : 14;
    const late = new Date(new Date(state.completion.confirmedAt).getTime() + (days + 1) * 86_400_000).toISOString().slice(0, 10);
    push('sdlt_overdue', late, `The ${state.sdltBasis?.wales ? 'LTT' : 'SDLT'} return is overdue. File it now: a £100 penalty applies at once, £200 after three months, plus interest on the tax. Tell the client. If the delay is ours, notify the firm's insurer.`);
  }
  // A new build with a lender: the valuer's final inspection, asked for in time for the advance (completion.md 1.15).
  if (state.hasLender && state.shapes?.includes('new_build') && state.exchange.completionDate && !state.deeds.certificateOfTitleAt) {
    const ask = subtractWorkingDays(new Date(state.exchange.completionDate), 10, cal).toISOString().slice(0, 10);
    push('final_inspection', ask, `Request the lender's final inspection now: its valuer must inspect the finished new build before the advance is released for completion on ${dayDate(state.exchange.completionDate)}.`);
  }
  if (state.preCompletion?.prioritySearchExpiresAt && !state.postCompletion.ap1SubmittedAt) {
    const exp = state.preCompletion.prioritySearchExpiresAt.slice(0, 10);
    // Before completion it protects the completion; after it, the AP1 must be lodged inside it.
    push('priority_period_expiry', exp, state.completion.confirmedAt
      ? `The ${priorityForm(state)} priority period ends on ${prettyDate(exp)} and the AP1 has not been lodged. Lodge it before then: a later application can lose priority, and the lender's charge with it.`
      : `The ${priorityForm(state)} priority period ends on ${prettyDate(exp)} and completion has not been confirmed. Complete before then, or make a fresh priority search now. Once it lapses another application could take priority and the lender's charge would not be protected.`);
  }
  if (state.noticeToComplete && !state.completion.confirmedAt) {
    const n = state.noticeToComplete;
    push('notice_to_complete', n.expiresAt.slice(0, 10), `The notice to complete served by the ${n.servedBy} on ${prettyDate(n.servedAt)} expires on ${prettyDate(n.expiresAt)}. Complete by then or the ${n.servedBy === 'seller' ? 'seller may rescind and forfeit the deposit' : 'buyer may rescind and recover the deposit'}.`);
  }
  for (const r of state.postCompletion.requisitions) {
    if (r.respondedAt || !r.deadline) continue;
    push('requisition_reply', r.deadline.slice(0, 10), `Answer HM Land Registry's requisition of ${prettyDate(r.receivedAt)} by ${prettyDate(r.deadline)}, or the application is cancelled and priority is lost.`);
  }
  // The higher rates paid while the old main home was unsold: refundable if it sells within three years of this purchase.
  if (state.sdltFacts?.refundDiary && state.completion.confirmedAt) {
    const c = new Date(state.completion.confirmedAt);
    const end = new Date(Date.UTC(c.getUTCFullYear() + 3, c.getUTCMonth(), c.getUTCDate())).toISOString().slice(0, 10);
    push('sdlt_refund', end, `The higher rates were paid on ${dayDate(state.completion.confirmedAt)} because the client's old main home had not sold. If it sells by ${dayDate(end)}, ${state.sdltBasis?.wales ? 'the difference between the higher and the main Land Transaction Tax rates can be reclaimed from the Welsh Revenue Authority: ask the client whether it has sold, and check the claim window before advising.' : 'the extra 5% is refundable: ask the client whether it has sold, and claim within 12 months of that sale (or amend the return within 12 months of filing).'}`);
  }
  // The date everyone was aiming to exchange by (exchange.md 4.11): coming up or past, a person looks at what is holding it.
  if (state.targetExchangeDate && !state.exchange.exchangedAt && profileOf(state.transactionType ?? 'freehold_purchase').hasExchange) push('target_exchange', state.targetExchangeDate.slice(0, 10), `The target exchange date is ${prettyDate(state.targetExchangeDate)} and contracts are not exchanged. Identify what is outstanding, agree a new date with the client and the other side, and update the target.`);
  // The clocks the law or a scheme sets (dates.ts).
  const fr = firstRegistrationDue(state);
  if (fr && !state.postCompletion.ap1SubmittedAt) push('first_registration', fr, `The land was unregistered: apply for first registration (FR1) by ${dayDate(fr)}, two months from completion. Otherwise the legal estate reverts to the seller, who holds it on trust (LRA 2002 ss.6-7), and the lender's charge is unprotected.`);
  const lisa = lisaWindowEnds(state, isaReceivedAt(state));
  if (lisa) push('lisa_window', lisa, `The Lifetime ISA bonus must be used to complete by ${dayDate(lisa)}, 90 days after receipt. If completion will be later, request an extension from the ISA manager before that date. Without one the money is returned to the ISA manager (not the client), with no charge to the client.`);
  const auction = auctionCompletionDue(state, cal);
  if (auction) push('auction_completion', auction, `Completion under the auction contract is due by ${dayDate(auction)}. Late completion incurs contractual interest and, after a notice to complete, loss of the 10% deposit.`);
  if (state.longStopDate && !state.completion.confirmedAt) push('longstop_date', state.longStopDate, state.shapes?.includes('new_build')
    ? `The new-build long-stop date is ${dayDate(state.longStopDate)}. If the developer has not served notice of completion by then, either side may rescind. Advise the client and tell the lender (the offer must still be valid).`
    : `The conditional contract's long-stop date is ${dayDate(state.longStopDate)}. If the condition is not met by then the contract ends (or either side may rescind, as it provides). Check progress on the condition and advise the client.`);
  // The non-resident surcharge is refundable if a buyer is UK resident for 183 days in any 365 within the year after completion (claim within two years).
  if (state.sdltBasis?.nonUkResident && !state.sdltBasis.wales && state.completion.confirmedAt) {
    const c = new Date(state.completion.confirmedAt);
    const end = new Date(Date.UTC(c.getUTCFullYear() + 2, c.getUTCMonth(), c.getUTCDate())).toISOString().slice(0, 10);
    push('nrs_refund', end, `The 2% non-resident surcharge was paid on completion (${dayDate(state.completion.confirmedAt)}). If a buyer has spent 183 days in the UK in any 365-day period in the year after it, it can be reclaimed by amending the return by ${dayDate(end)}. Ask the client.`);
  }
  // Stale issues: the forum pattern is an issue that sits for weeks because both sides are waiting
  // for the other. Raised once per period of silence (subject carries the last-touched date).
  for (const i of openIssues(state)) {
    // The timer's own informational issues (holding nothing) escalate through timedIssueActions, not here.
    if (i.gate === 'none' && i.raisedBy === 'system') continue;
    const age = workingDaysBetween(new Date(i.updatedAt), now, cal);
    if (age < DEADLINE_LEAD.stale_issue) continue;
    const subject = `issue:${i.id}:stale:${i.updatedAt.slice(0, 10)}`;
    if (raised.has(subject)) continue;
    const label = ISSUE_KIND_SPEC[i.kind]?.label ?? i.kind;
    out.push({ kind: 'stale_issue', dueDate: i.updatedAt.slice(0, 10), workingDaysLeft: -age, summary: `"${i.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '')}": no progress for ${count(age, 'working day')}. ${label}, holding ${i.gate === 'none' ? 'nothing' : i.gate}; last updated ${new Date(i.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' })}. Chase the next step, record progress, or decide whether it ends the transaction.`, subject });
  }
  return out;
}

// ───────────────────────────── time as a source of events (docs/case-model.md §6) ─────────────────────────────

export type TimedIssueAction =
  | { kind: 'raise'; issueKind: IssueKind; key: string; title: string; detail: string; severity: IssueSeverity; /** Overrides the kind's gate (a warning holds nothing; the same thing, once past, holds its gate). */ gate?: 'none' | 'exchange' | 'completion'; /** The day it must be dealt with by (the expiry itself); shown as the task's due date. */ resolveBy?: string }
  | { kind: 'escalate'; issueId: string; severity: IssueSeverity; reason: string }
  | { kind: 'offer_expired'; expiryDate: string }
  | { kind: 'resolve'; issueId: string; resolution: 'received' | 'other'; note: string }
  | { kind: 'merge'; issueId: string; into: string };

/**
 * State changes that happen because time passed, not because something arrived: the
 * mortgage offer moves VALID → EXPIRING (30 days) → CRITICAL (14 days) → EXPIRED; a search or
 * an enquiry that has aged past its escalation point becomes an issue in its own right; an
 * issue nobody touches for its kind's escalation period goes up a severity. Deterministic in
 * (state, now); the service turns each into a command. Idempotent: a `key` in the title marks
 * an issue the timer raised, and an existing one (any status) means it was raised.
 */
export function timedIssueActions(state: MatterState, now: Date, cal: WorkingCalendar = EW_CALENDAR): TimedIssueAction[] {
  if (!state.enrolled || state.abandoned || state.closedAt || state.manualHandling.required) return [];
  const out: TimedIssueAction[] = [];
  const issues = Object.values(state.issues);
  const has = (key: string) => issues.some((i) => i.title.includes(`[${key}]`));
  const open = openIssuesOf(state);
  const today = now.toISOString().slice(0, 10);

  // Duplicates already on the file (raised before they were caught at the door): the later one is merged into the earlier.
  const byAge = [...open].sort((a, b) => a.raisedAt.localeCompare(b.raisedAt));
  const merged = new Set<string>();
  for (let n = 1; n < byAge.length; n++) {
    const later = byAge[n];
    const earlier = duplicateIssue(byAge.slice(0, n).filter((x) => !merged.has(x.id)), later.kind, later.title, later.party);
    if (earlier) { merged.add(later.id); out.push({ kind: 'merge', issueId: later.id, into: earlier.id }); }
  }

  // Ongoing monitoring (LSAG 6.21): a client identified more than a year ago on a matter still open is due a refresh. Holds nothing.
  const identifiedAt = state.idCheck.resolvedAt ?? null;
  if (identifiedAt && !state.completion.confirmedAt && Date.parse(today) - Date.parse(identifiedAt) > 365 * 86_400_000) {
    const key = `cdd-refresh:${identifiedAt.slice(0, 10)}`;
    if (!has(key)) out.push({ kind: 'raise', issueKind: 'cdd_refresh', key, title: `Client due diligence over a year old: identified ${dayDate(identifiedAt)} [${key}]`, detail: "Ongoing monitoring (MLR reg. 28(11), LSAG 6.21): refresh the electronic verification, confirm the address, re-run PEP and sanctions screening and record the review. Over a year is a significant gap on a higher-risk client.", severity: 'info' });
  }
  // Mortgage offer expiry: warning → critical → expired.
  const expiry = state.mortgage.facts?.expiryDate;
  // A case with no exchange (a remortgage, a transfer) has until completion; once completed, the offer has been used.
  const exchanges = profileOf(state.transactionType ?? 'freehold_purchase').side !== 'owner';
  if (state.hasLender && expiry && !state.completion.confirmedAt && !state.exchange.exchangedAt && (state.mortgage.status === 'cleared' || state.mortgage.status === 'reviewed')) {
    const daysLeft = Math.round((Date.parse(expiry) - Date.parse(today)) / 86_400_000);
    const key = `offer-expiry:${expiry}`;
    if (daysLeft < 0) {
      out.push({ kind: 'offer_expired', expiryDate: expiry });
      const expiring = open.find((i) => i.title.includes(`[${key}]`));
      if (expiring) out.push({ kind: 'resolve', issueId: expiring.id, resolution: 'other', note: `The offer expired on ${dayDate(expiry)}; superseded by the expired-offer issue` });
      if (!has(`offer-expired:${expiry}`)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expired', key: `offer-expired:${expiry}`, title: `Mortgage offer expired on ${dayDate(expiry)} [offer-expired:${expiry}]`, detail: "The offer lapsed before exchange. A fresh application, valuation and offer are needed. Notify the chain of the revised timetable.", severity: 'critical' });
    } else if (daysLeft <= MORTGAGE_EXPIRY_WARNING_DAYS) {
      const existing = open.find((i) => i.title.includes(`[${key}]`));
      if (!existing && !has(key)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expiring', key, title: `Mortgage offer expires in ${count(daysLeft, 'day')} (${dayDate(expiry)}) [${key}]`, detail: "Ask the broker or lender what an extension requires and how long it takes. Exchange and complete within the offer, or start a re-issue now.", severity: daysLeft <= MORTGAGE_EXPIRY_CRITICAL_DAYS ? 'critical' : 'warning' });
      else if (existing && daysLeft <= MORTGAGE_EXPIRY_CRITICAL_DAYS && existing.severity !== 'critical') out.push({ kind: 'escalate', issueId: existing.id, severity: 'critical', reason: `${count(daysLeft, 'day')} to the offer expiry on ${dayDate(expiry)}` });
    }
  }
  const offerLive = state.hasLender && (state.mortgage.status === 'cleared' || state.mortgage.status === 'reviewed');
  const offerDaysLeft = expiry ? Math.round((Date.parse(expiry) - Date.parse(today)) / 86_400_000) : null;
  // An offer read without its expiry date: none of the warnings can run until someone records it.
  if (offerLive && !expiry && !state.completion.confirmedAt && state.mortgage.documentId) {
    const key = `offer-expiry-unknown:${state.mortgage.documentId}`;
    if (!has(key)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expiry_unknown', key, title: `Mortgage offer expiry date not recorded [${key}]`, detail: "The offer was read without an expiry date, so the expiry warnings cannot run. Take the date from the offer (or the lender's portal) and record it here.", severity: 'warning' });
  }
  // Before exchange, well ahead: the target completion falls after the offer runs out (the 30-day warning comes later on its own).
  const target = state.targetCompletionDate?.slice(0, 10) ?? null;
  if (offerLive && expiry && offerDaysLeft != null && offerDaysLeft > MORTGAGE_EXPIRY_WARNING_DAYS && !state.exchange.exchangedAt && target && target > expiry) {
    const key = `offer-before-target:${expiry}:${target}`;
    if (!has(key)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expiring', key, title: `Mortgage offer expires before target completion: ${dayDate(expiry)}, target ${dayDate(target)} [${key}]`, detail: "Bring completion within the offer, or ask the broker or lender now what an extension requires and how long it takes. If the offer lapses after exchange the client is bound to complete without the advance.", severity: 'warning', resolveBy: expiry });
  }
  // After exchange: the client is bound to complete, so an offer that runs out first is an emergency.
  if (offerLive && expiry && offerDaysLeft != null && state.exchange.exchangedAt && !state.completion.confirmedAt) {
    const completionDay = state.exchange.completionDate?.slice(0, 10) ?? null;
    if (offerDaysLeft < 0) {
      const key = `offer-lapsed-after-exchange:${expiry}`;
      if (!has(key)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expired', key, title: `Mortgage offer expired on ${dayDate(expiry)}, after exchange [${key}]`, detail: "Contracts are exchanged, so the client is bound to complete without the advance. Request an extension from the lender today, advise the client in writing, and warn the seller's solicitor that completion is at risk.", severity: 'critical' });
    } else if (completionDay && completionDay > expiry) {
      const key = `offer-before-completion:${expiry}:${completionDay}`;
      if (!has(key)) out.push({ kind: 'raise', issueKind: 'mortgage_offer_expiring', key, title: `Mortgage offer expires before completion: ${dayDate(expiry)}, completion ${dayDate(completionDay)} [${key}]`, detail: "Contracts are exchanged with completion after the offer expires. Request an extension from the lender now; without it the advance will not be released.", severity: 'critical', resolveBy: expiry });
    }
  }
  // Completion day passed without completion recorded: a completion failure until someone says otherwise.
  const due = state.exchange.completionDate?.slice(0, 10);
  if (state.exchange.exchangedAt && due && due < today && !state.completion.confirmedAt) {
    const key = `completion-missed:${due}`;
    if (!has(key)) out.push({ kind: 'raise', issueKind: 'completion_failure', key, title: `Completion not recorded: due ${dayDate(due)} [${key}]`, detail: "If it completed, record completion. If not, the defaulting side pays contractual interest from the completion date and a notice to complete may follow. Establish the cause, agree a new date, and notify the client and the chain.", severity: 'critical' });
  }
  // Redemption statement: good only until a date; completing on a stale figure leaves the charge undischarged.
  const red = state.redemption;
  const redBy = (state.exchange.completionDate ?? state.targetCompletionDate)?.slice(0, 10) ?? null;
  if (red.status === 'received' && red.validUntil && !state.completion.confirmedAt) {
    const until = red.validUntil.slice(0, 10);
    const lapsed = until < today;
    if (lapsed || (redBy && redBy > until)) {
      const key = `redemption-validity:${until}`;
      if (!has(key)) out.push({ kind: 'raise', issueKind: 'redemption_statement_expired', key, title: lapsed ? `Redemption statement out of date (valid until ${dayDate(until)}) [${key}]` : `Redemption statement expires before completion: valid until ${dayDate(until)}, completion ${dayDate(redBy!)} [${key}]`, detail: `Request a redemption statement from ${red.lender ?? 'the lender'} dated for completion${redBy ? ` (${dayDate(redBy)})` : ''}, with the daily interest figure.`, severity: lapsed ? 'critical' : 'warning', resolveBy: redBy && redBy > until ? until : undefined });
    }
  }
  // Searches: most lenders will not lend on results more than six months old at exchange (their own rule when recorded).
  if (!state.exchange.exchangedAt) {
    const months = state.lenderRequirements?.maxSearchAgeMonths ?? 6;
    for (const sr of Object.values(state.searches)) {
      if (!sr.returnedAt) continue;
      const staleOn = new Date(Date.parse(sr.returnedAt) + months * 30.44 * 86_400_000).toISOString().slice(0, 10);
      const daysToStale = Math.round((Date.parse(staleOn) - Date.parse(today)) / 86_400_000);
      if (daysToStale > 30) continue;
      // A month ahead: a warning that holds nothing. Once out of date: its own issue, holding exchange on a lender case.
      const key = `search-age:${sr.searchType}:${sr.returnedAt.slice(0, 10)}`;
      const staleKey = `search-stale:${sr.searchType}:${sr.returnedAt.slice(0, 10)}`;
      const lenderRule = state.lenderRequirements?.maxSearchAgeMonths ? `the lender allows ${months} months` : `lenders usually allow ${months} months`;
      if (daysToStale >= 0) {
        if (!has(key)) out.push({ kind: 'raise', issueKind: 'search_out_of_date', key, gate: 'none', title: `${searchName(sr.searchType).replace(/^the ./, (c) => c.slice(4).toUpperCase())} expiring on ${dayDate(staleOn)} [${key}]`, detail: `Returned ${dayDate(sr.returnedAt)}; ${lenderRule} at exchange. Exchange before then, or update or re-order it now.`, severity: state.hasLender ? 'warning' : 'info', resolveBy: staleOn });
      } else if (!has(staleKey)) {
        const warning = open.find((i) => i.title.includes(`[${key}]`));
        if (warning) out.push({ kind: 'resolve', issueId: warning.id, resolution: 'other', note: `Now out of date (since ${staleOn}); superseded (timer)` });
        out.push({ kind: 'raise', issueKind: 'search_out_of_date', key: staleKey, gate: state.hasLender ? 'exchange' : 'none', title: `${searchName(sr.searchType).replace(/^the ./, (c) => c.slice(4).toUpperCase())} out of date since ${dayDate(staleOn)} [${staleKey}]`, detail: `Returned ${dayDate(sr.returnedAt)}; ${lenderRule} at exchange. Update or re-order it, or obtain the lender's agreement or a no-search indemnity.`, severity: state.hasLender ? 'critical' : 'info' });
      }
    }
  }
  // Issues the timer raised close themselves when the thing they were about happened.
  for (const i of open) {
    const key = i.title.match(/\[([a-z-]+):([^\]]*)\]/);
    if (!key) continue;
    if (key[1] === 'search-delayed' || key[1] === 'enquiry-unanswered') {
      const [subject, openedDay] = key[2].split(':');
      const stillOpen = openWaits(state).some((w) => (w.key === (key[1] === 'search-delayed' ? 'search' : 'enquiry')) && w.subject === subject && w.openedAt.slice(0, 10) === openedDay);
      if (!stillOpen) out.push({ kind: 'resolve', issueId: i.id, resolution: 'received', note: `${key[1] === 'search-delayed' ? 'Search' : 'Reply'} received (timer)` });
    }
    // The offer / date / search / statement they were about has changed or passed its moment.
    const offerKey = (k: string) => { const [e, d] = k.split(':'); return { e, d }; };
    if (key[1] === 'offer-expiry-unknown' && (!!expiry || state.mortgage.documentId !== key[2] || state.completion.confirmedAt)) out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: expiry ? `Expiry date now known: ${expiry} (timer)` : 'A different offer is now on file (timer)' });
    if (key[1] === 'offer-before-target') { const { e, d } = offerKey(key[2]); if (state.exchange.exchangedAt || expiry !== e || !target || target <= e || target !== d) out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: state.exchange.exchangedAt ? 'Contracts exchanged (timer)' : expiry !== e ? 'The offer expiry has changed (timer)' : 'The target completion now falls inside the offer (timer)' }); }
    if (key[1] === 'offer-before-completion') { const { e, d } = offerKey(key[2]); if (state.completion.confirmedAt || expiry !== e || state.exchange.completionDate?.slice(0, 10) !== d) out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: state.completion.confirmedAt ? 'Completed (timer)' : expiry !== e ? 'The offer expiry has changed (timer)' : 'The completion date has changed (timer)' }); }
    if (key[1] === 'offer-lapsed-after-exchange' && (state.completion.confirmedAt || expiry !== key[2])) out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: state.completion.confirmedAt ? 'Completed (timer)' : 'The offer was extended or replaced (timer)' });
    if (key[1] === 'completion-missed' && (state.completion.confirmedAt || state.exchange.completionDate?.slice(0, 10) !== key[2])) out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: state.completion.confirmedAt ? 'Completion recorded (timer)' : 'A new completion date is set (timer)' });
    if (key[1] === 'redemption-validity' && (state.completion.confirmedAt || red.validUntil?.slice(0, 10) !== key[2])) out.push({ kind: 'resolve', issueId: i.id, resolution: 'received', note: state.completion.confirmedAt ? 'Completed (timer)' : 'A fresh redemption statement is on file (timer)' });
    if (key[1] === 'search-age' || key[1] === 'search-stale') { const [type, day] = key[2].split(':'); const sr = Object.values(state.searches).find((x) => x.searchType === type); if (state.exchange.exchangedAt || !sr || sr.returnedAt?.slice(0, 10) !== day) out.push({ kind: 'resolve', issueId: i.id, resolution: state.exchange.exchangedAt ? 'other' : 'received', note: state.exchange.exchangedAt ? 'Contracts exchanged inside the search\'s life (timer)' : 'A fresh search result is on file (timer)' }); }
    if (key[1] === 'offer-expiry' && (state.exchange.exchangedAt || !expiry || expiry !== key[2] || !(state.mortgage.status === 'cleared' || state.mortgage.status === 'reviewed'))) {
      out.push({ kind: 'resolve', issueId: i.id, resolution: 'other', note: state.exchange.exchangedAt ? 'Contracts exchanged inside the offer (timer)' : 'A different offer is now on file (timer)' });
    }
  }
  // Waits that have aged past their escalation point become issues (the chase / escalation already happened; the issue is the plan's record).
  for (const w of openWaits(state)) {
    const rule = DEFAULT_SLA[w.key];
    if (!rule) continue;
    const age = workingDaysBetween(new Date(w.openedAt), now, cal);
    if (age < rule.escalateAfter) continue;
    if (w.key === 'search') {
      const key = `search-delayed:${w.subject}:${w.openedAt.slice(0, 10)}`;
      if (!has(key)) out.push({ kind: 'raise', issueKind: 'search_delayed', key, title: `${searchName(w.subject).replace(/^the ./, (c) => c.slice(4).toUpperCase())} outstanding for ${count(age, 'working day')} [${key}]`, detail: `Ordered ${dayDate(w.openedAt)}; chased ${w.chasesSentAt.length === 1 ? 'once' : `${w.chasesSentAt.length} times`}. Consider search indemnity if the lender allows it, and revise the target dates.`, severity: 'info' });
    } else if (w.key === 'enquiry') {
      const key = `enquiry-unanswered:${w.subject}:${w.openedAt.slice(0, 10)}`;
      if (!has(key)) out.push({ kind: 'raise', issueKind: 'enquiry_unanswered', key, title: `Enquiry unanswered for ${count(age, 'working day')}: ${enquiryName(w.subject, state)} [${key}]`, detail: `Raised ${dayDate(w.openedAt)}; chased ${w.chasesSentAt.length === 1 ? 'once' : `${w.chasesSentAt.length} times`}. Escalate through the agent and revise the target dates.`, severity: 'info' });
    }
  }
  // Issues that sit: severity goes up one step after the kind's escalation period without movement (once per step).
  for (const i of open) {
    const after = ISSUE_KIND_SPEC[i.kind]?.escalateAfterWorkingDays;
    if (!after || i.severity === 'critical') continue;
    const age = workingDaysBetween(new Date(i.updatedAt), now, cal);
    if (age >= after) out.push({ kind: 'escalate', issueId: i.id, severity: i.severity === 'info' ? 'warning' : 'critical', reason: `no movement for ${age} working days (escalates after ${after})` });
  }
  return out;
}

/** Who a wait is on: an enquiry may be with the lender or our own client, money with whoever is sending it. */
export function waitingOnRole(s: MatterState, w: Pick<WaitState, 'key' | 'subject'>): string | null {
  if (w.key === 'enquiry' && s.enquiries[w.subject]?.to) return s.enquiries[w.subject].to!;
  if (w.key === 'funds' && w.subject !== 'lender') return 'client';
  if (w.key === 'management_pack' && s.transactionType === 'leasehold_sale') return 'managing_agent';
  return DEFAULT_SLA[w.key]?.recipientRole ?? null;
}

export interface NextChase { dueDate: string; dueInWorkingDays: number; recipientRole: SlaRule['recipientRole']; template: string; priorChases: number }
/** When the timer will chase this wait next: the first chase at chaseAfter working days, then every chaseEvery after the last; null when no further chase is due. */
export function nextChase(wait: WaitState, rule: SlaRule, now: Date, cal: WorkingCalendar = EW_CALENDAR): NextChase | null {
  const last = wait.chasesSentAt[wait.chasesSentAt.length - 1];
  let due: Date;
  if (!last) due = addWorkingDays(new Date(wait.openedAt), rule.chaseAfter, cal);
  else if (rule.chaseEvery === null) return null;
  else due = addWorkingDays(new Date(last), rule.chaseEvery, cal);
  const dueIn = due > now ? workingDaysBetween(now, due, cal) : -workingDaysBetween(due, now, cal);
  return { dueDate: due.toISOString().slice(0, 10), dueInWorkingDays: dueIn, recipientRole: rule.recipientRole, template: rule.template, priorChases: wait.chasesSentAt.length };
}
