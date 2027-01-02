/**
 * What a timer's escalation is really about (docs/spec/decisions.md, "Escalations the timers raise"). A late wait, an issue
 * nobody has moved or a date coming up is not a question to approve: it opens the work that answers it, and it is settled the
 * moment that work is done. Only a person's escalation of a review asks for a senior's answer.
 */
import { DEFAULT_SLA, deadlineActions, ruleForWait, type DeadlineKind } from './sla';
import { chaseTitle } from './proposal-words';
import { readableIssueTitle } from './findings';
import { dueSteps } from './due';
import { dayDate } from './notes';
import { profileOf } from './transactions';
import type { DecisionState, MatterState, MessageParty } from './types';

export type EscalationTarget =
  | { type: 'issue' | 'wait' | 'step'; id: string }
  /** A letter to send: the date is met by writing to someone. */
  | { type: 'letter'; to: MessageParty; about: string; body: string }
  /** The date we aimed for has come: new target dates, beside what is outstanding. */
  | { type: 'dates' }
  /** Nothing to do on the case itself: what is outstanding, to be reviewed. */
  | { type: 'review' };

/** The step that meets each date, first one due. */
const STEPS: Partial<Record<DeadlineKind, string[]>> = {
  certificate_of_title: ['certificate_of_title'], sdlt_filing: ['sdlt'], sdlt_overdue: ['sdlt'], redemption_payment: ['redemption_payment', 'mortgage_redeemed'],
  priority_period_expiry: ['ap1', 'completion', 'priority_search'], first_registration: ['ap1'], auction_completion: ['completion'], notice_to_complete: ['completion'], longstop_date: ['completion'],
};

const LETTERS: Partial<Record<DeadlineKind, (s: MatterState, date: string) => { to: MessageParty; about: string; body: string } | null>> = {
  mortgage_offer_expiry: (s, date) => ({ to: 'lender', about: 'mortgage offer extension', body: `Your mortgage offer expires on ${date} and ${profileOf(s.transactionType).hasExchange ? 'contracts have not yet been exchanged' : 'the matter has not yet completed'}.\n\nPlease confirm whether the offer can be extended, on what terms, and what you require from the borrower.` }),
  final_inspection: (s) => ({ to: 'lender', about: 'final inspection', body: `The property is a new build and completion is fixed for ${dayDate(s.exchange.completionDate ?? '')}.\n\nPlease arrange your valuer's final inspection and confirm when it has been carried out, so that the advance can be released for completion.` }),
  lisa_window: (_s, date) => ({ to: 'client', about: 'Lifetime ISA', body: `Your Lifetime ISA money must be used to complete by ${date}.\n\nIf completion will be later than that, please contact your ISA manager now and ask for an extension, and send us their reply. Without an extension the money has to be returned to the ISA manager.` }),
  sdlt_refund: (_s, date) => ({ to: 'client', about: 'Stamp Duty Land Tax refund', body: `You paid the higher rates of tax on this purchase because your previous home had not been sold.\n\nIf you sell it by ${date}, you may be able to reclaim the difference. Please tell us whether it has been sold and, if so, the date of the sale.` }),
  nrs_refund: (_s, date) => ({ to: 'client', about: 'Stamp Duty Land Tax refund', body: `You paid the non-UK resident surcharge on this purchase.\n\nIf you have spent at least 183 days in the UK in any 365-day period within the year after completion, the surcharge can be reclaimed by ${date}. Please tell us whether that applies to you.` }),
};

const parts = (subject: string | null | undefined) => {
  const stale = /^issue:(.+?):stale:(.+)$/.exec(subject ?? '');
  if (stale) return { kind: 'issue' as const, issueId: stale[1], since: stale[2] };
  const due = /^deadline:([a-z_]+):(.+)$/.exec(subject ?? '');
  if (due) return { kind: 'deadline' as const, deadline: due[1] as DeadlineKind, date: due[2] };
  return null;
};
/** The wait an escalation is about, open or not. */
const waitOf = (s: MatterState, d: DecisionState) => s.waits.find((w) => w.escalations.some((e) => e.eventId === d.eventId)) ?? null;

const DATE_TITLE: Record<DeadlineKind, string> = {
  advance_due: 'Mortgage advance not received', auction_completion: 'Complete under auction contract', certificate_of_title: 'Send certificate of title', final_inspection: "Request lender's final inspection",
  first_registration: 'Apply for first registration', lisa_window: 'Check Lifetime ISA completion period', longstop_date: 'Review long-stop date', mortgage_offer_expiry: 'Request mortgage offer extension', notice_to_complete: 'Complete under notice to complete',
  nrs_refund: 'Check surcharge refund', priority_period_expiry: 'Act before search priority expires', redemption_payment: 'Send redemption payment', requisition_reply: 'Reply to HM Land Registry requisition', sdlt_filing: 'Submit SDLT return', sdlt_overdue: 'Submit overdue SDLT return',
  sdlt_refund: 'Check higher rates refund', stale_issue: 'Progress issue', target_exchange: 'Review target exchange date',
};
/** Its title: who is late with what, the issue nobody has moved, or the job and its date. Null for a person's escalation. */
export function escalationTitle(s: MatterState, d: DecisionState): string | null {
  if (d.kind !== 'escalation' || d.origin) return null;
  const w = waitOf(s, d);
  if (w) return DEFAULT_SLA[w.key] ? chaseTitle(w.key, ruleForWait(s, w, DEFAULT_SLA[w.key]).recipientRole, w.subject, s).replace(/^Chase (.+?): /, 'Overdue from $1: ') : null;
  if (d.subject?.startsWith('notice:')) return `Complete under notice to complete${s.noticeToComplete ? ` (expires ${dayDate(s.noticeToComplete.expiresAt)})` : ''}`;
  const p = parts(d.subject);
  if (!p) return null;
  if (p.kind === 'issue') return s.issues[p.issueId] ? `Progress issue: ${readableIssueTitle(s.issues[p.issueId].title, s.issues[p.issueId].detail)}` : null;
  const t = (DATE_TITLE[p.deadline] ?? 'Deadline').replace('SDLT', s.sdltBasis?.wales ? 'LTT' : 'SDLT');
  return p.deadline === 'target_exchange' ? `${t} (${dayDate(p.date)})` : `${t} (due ${dayDate(p.date)})`;
}

/** What to open for it, or null: a person's escalation of a review, answered as a review. */
export function escalationTarget(s: MatterState, d: DecisionState, now: Date): EscalationTarget | null {
  if (d.kind !== 'escalation' || d.origin) return null;
  const w = waitOf(s, d);
  if (w) return { type: 'wait', id: `${w.key}:${w.subject}` };
  const due = (keys: string[]) => { const have = new Set(dueSteps(s, now).map((x) => x.key)); return keys.find((k) => have.has(k)); };
  if (d.subject?.startsWith('notice:')) { const step = due(['completion']); return step ? { type: 'step', id: step } : { type: 'review' }; }
  const p = parts(d.subject);
  if (!p) return null;
  if (p.kind === 'issue') return s.issues[p.issueId] ? { type: 'issue', id: p.issueId } : { type: 'review' };
  if (p.deadline === 'target_exchange') return { type: 'dates' };
  if (p.deadline === 'advance_due') return s.waits.some((x) => x.key === 'funds' && x.subject === 'lender' && !x.closedAt) ? { type: 'wait', id: 'funds:lender' } : { type: 'review' };
  if (p.deadline === 'requisition_reply') { const step = dueSteps(s, now).find((x) => x.key.startsWith('requisition')); return step ? { type: 'step', id: step.key } : { type: 'review' }; }
  const step = STEPS[p.deadline] && due(STEPS[p.deadline]!);
  if (step) return { type: 'step', id: step };
  const letter = LETTERS[p.deadline]?.(s, dayDate(p.date));
  return letter ? { type: 'letter', ...letter } : { type: 'review' };
}

/**
 * Whether what it was raised for has happened since: the wait answered or chased again by us, the issue moved or closed, the
 * date met or moved. It then leaves the list on its own; nobody has to say so as well.
 */
export function escalationSettled(s: MatterState, d: DecisionState): boolean {
  if (d.kind !== 'escalation' || d.origin || d.status !== 'pending') return false;
  const w = waitOf(s, d);
  if (w) return !!w.closedAt || (!!w.lastChasedBy && (w.chasesSentAt[w.chasesSentAt.length - 1] ?? '') > d.createdAt); // chased by a person, not by the timer
  if (d.subject?.startsWith('notice:')) return !!s.completion.confirmedAt || !!s.abandoned;
  const p = parts(d.subject);
  if (!p) return false;
  if (p.kind === 'issue') { const i = s.issues[p.issueId]; return !i || (i.status !== 'open' && i.status !== 'negotiating') || i.updatedAt > d.createdAt; }
  if (s.abandoned) return true;
  if (s.manualHandling.required) return false;
  return !deadlineActions(s, new Date(d.createdAt), undefined, true).some((x) => x.subject === d.subject);
}
