/**
 * Notes and call transcripts → proposed case events (docs/intake.md).
 *
 * A conveyancer rings a client. The client says they are happy with the damp report and
 * wants to proceed, and mentions the broker expects a revised offer on Friday. Today that
 * conversation lives in somebody's memory and, at best, a file note nobody re-reads.
 *
 * This module turns those words into PROPOSALS — never into state. Each proposal:
 *   • maps to exactly one command the machine already accepts (a client decision, or an
 *     issue), so nothing can enter the case by a side door;
 *   • must quote the words it came from, verbatim, or it is thrown away. A model that
 *     invents an instruction nobody gave cannot point at the sentence that gave it;
 *   • is applied only when a person approves it, because a transcript is one person's
 *     account of what was said and the conveyancer owns the file.
 *
 * The extractor itself is a port. Without a model key the deterministic reader below
 * still catches the unambiguous phrasings, so the feature degrades to "less", not "wrong".
 */
import type { Pill } from '@/lib/pills';
import { CLIENT_DECISION_OUTCOMES, CLIENT_DECISION_SUBJECTS, AVAILABILITY_PARTIES, WAIT_KEYS, FIRM_ACTS, FIRM_ACT_LABEL, type FirmAct, type WaitKey, type AvailabilityParty, type ClientDecisionSubject, type NoteAction, type NoteActionKind, type NoteCommand, type NoteKind, type NoteSender, type SenderRelation } from './types';
import { ISSUE_RESOLUTIONS, RESOLUTION_LABEL } from './issues';
import { ISSUE_KIND_SPEC, type IssueGate, type IssueKind } from './issues';

/** What an extractor hands back, before validation. */
export interface NoteActionDraft {
  kind: NoteActionKind;
  summary: string;
  quote: string;
  confidence?: number;
  command?: NoteCommand | null;
}

export interface NoteExtractionContext {
  tenantId: string;
  matterId: string;
  text: string;
  kind: NoteKind;
  /** A one-line account of the matter, so an extractor can tell "the survey" from "a survey". */
  caseLine?: string;
  /** For an email: who sent it, as far as the case knows. */
  from?: NoteSender | null;
  /** Today, so "14 November" gets the right year. */
  now?: string;
  /** Files that came with the email, and what each was read as: "attached" is about these, not a claim. */
  attachments?: string[];
  /** What the case is waiting for from the writer, so "that's done" can name it. */
  waits?: Array<{ waitKey: string; subject: string; label: string }>;
  /** What we last told the client that this may be a reply to (the survey advice). */
  context?: string;
  /** An email the firm SENT (from its own mailbox): who it went to, as the case knows them, and which side we act for. */
  sent?: { to: SenderRelation[]; side: string };
}

/** Issues that word from the right person may close: waits and chain positions, never a defect or a check. */
export const RESOLVABLE_ON_SOMEONES_WORD: IssueKind[] = ['chain_dependency', 'seller_delay', 'buyer_delay', 'search_delayed', 'enquiry_unanswered', 'mortgage_offer_outstanding', 'freeholder_info_outstanding', 'survey_report_outstanding', 'transaction_at_risk'];

/** Where a note's words come from: decides what they may propose. */
export interface NoteSource { kind: NoteKind; from?: NoteSender | null }

export const RELATION_LABEL: Record<SenderRelation, string> = {
  client: 'the client',
  agent: 'the estate agent',
  other_side: "the other side",
  lender: 'the lender',
  broker: 'the mortgage broker',
  colleague: 'a colleague',
  unknown: 'someone the case does not know',
};

/** The client speaking of themselves ("we no longer want to go ahead"), not reporting what somebody else is doing. */
const ownDoubts = (quote: string): boolean => /\b(i|we)\b/i.test(quote) && !/\b(vendors?|sellers?|buyers?|purchasers?|chain|they|gazump\w*)\b/i.test(quote);

/**
 * What the sender is allowed to put in front of a person. Only the client can make a
 * client decision: an agent saying "the buyer is happy with the survey" is hearsay and is
 * shown for information. A problem may be reported by anyone. Nothing anyone says can
 * clear ID, AML, source of funds or a search: those are not commands a note can name,
 * so the machine has no door for them (commandProblem).
 */
export function senderPolicy(source: NoteSource | undefined, action: NoteAction): NoteAction[] {
  if (!source || source.kind !== 'email') return [action];
  const relation = source.from?.relation ?? 'unknown';
  // Dates for exchange or completion: the targets are the conveyancer's to set (a person approves),
  // and the client's agreement to a completion date is the client's alone: recorded when they say it,
  // asked for when someone else does.
  if (action.command?.type === 'set_target_dates') {
    const c = action.command;
    const when = c.targetCompletionDate ? prettyDate(c.targetCompletionDate) : c.targetExchangeDate ? prettyDate(c.targetExchangeDate) : null;
    const subject = c.targetCompletionDate ? 'completion_date' : null;
    if (!subject || !when) return [action];
    if (relation === 'client') {
      return [action, { ...action, id: `${action.id}b`, kind: 'client_decision', summary: `The client agrees to complete on ${when}`, command: { type: 'client_decision_recorded', subject, decision: 'agreed', note: action.quote.slice(0, 400) } }];
    }
    const saidBy = source.from?.name || source.from?.address || RELATION_LABEL[relation];
    return [action, { ...action, id: `${action.id}b`, kind: 'confirm_with_client', summary: `${RELATION_LABEL[relation]} says completion on ${when}. Ask the client to confirm the date`, command: { type: 'confirm_with_client', subject, decision: 'agreed', saidBy, quote: action.quote, detail: when } }];
  }
  // A renegotiated price: the file is amended (a person approves) and, unless the client said it, the client is asked to confirm the new terms.
  if (action.command?.type === 'record_price_change' && relation !== 'client') {
    const c = action.command;
    const terms = c.toPennies ? `a revised price of ${pounds(c.toPennies)}` : `a price reduction of ${pounds(c.reductionPennies ?? 0)}`;
    const saidBy = source.from?.name || source.from?.address || RELATION_LABEL[relation];
    return [action, { ...action, id: `${action.id}b`, kind: 'confirm_with_client', summary: `${RELATION_LABEL[relation]} says ${terms} is agreed. Ask the client to confirm`, command: { type: 'confirm_with_client', subject: 'accept_terms', decision: 'accepted', saidBy, quote: action.quote, detail: terms } }];
  }
  // Who is away is who wrote in: the party comes from the sender, and a stranger's plans are not the case's.
  if (action.command?.type === 'record_availability') {
    const party: AvailabilityParty | null = relation === 'client' ? 'client' : relation === 'other_side' ? 'seller_side' : relation === 'agent' ? 'agent' : relation === 'lender' ? 'lender' : relation === 'broker' ? 'broker' : null;
    if (!party) return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (from ${RELATION_LABEL[relation]}; not recorded)` }];
    return [{ ...action, summary: action.summary.replace(/^The client/, party === 'client' ? 'The client' : AVAILABILITY_PARTY_LABEL[party].replace(/^the /, 'The ')), command: { ...action.command, party } }];
  }
  // The lender or broker reporting a problem with the offer: the confirmation goes back to them, and the client hears.
  if (action.command?.type === 'raise_issue' && action.command.kind === 'mortgage_at_risk' && (relation === 'lender' || relation === 'broker')) {
    return [{ ...action, command: { ...action.command, detail: `Reported by the ${relation}. ${action.command.detail ?? ''}`.trim() } }];
  }
  // The client's own doubts are not the other side pulling out: they are ours to talk through, and told to nobody else.
  if (action.command?.type === 'raise_issue' && action.command.kind === 'transaction_at_risk' && relation === 'client' && ownDoubts(action.quote)) {
    return [{ ...action, summary: 'Our client may not go ahead', command: { ...action.command, event: 'sc:client_having_doubts', detail: 'Said in an email from our client. What they tell us is confidential: nothing goes to the other side or the agent about it.' } }];
  }
  // What the firm has done is the firm's to say: its own email (sent by the fee earner, or a colleague's) is the record; anyone else's word is context.
  if (action.command?.type === 'record_firm_act' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (said by ${RELATION_LABEL[relation]}; only the firm's own email records it)` }];
  }
  // Exchange and completion happen between the solicitors: only the other side's solicitor (or a colleague) reporting it is a line to record; anyone else's word is context.
  if ((action.command?.type === 'record_exchange' || action.command?.type === 'record_completion') && relation !== 'other_side' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (said by ${RELATION_LABEL[relation]}; confirm with the other side's solicitor)` }];
  }
  // Only the client or the lender marks the offer gone; anyone else saying so is a problem to raise, not a fact to record.
  if (action.command?.type === 'record_mortgage_withdrawn' && relation !== 'client' && relation !== 'lender' && relation !== 'broker' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (said by ${RELATION_LABEL[relation]}; confirm with the lender or broker first)` }];
  }
  // Only the client reports their own progress or asks for their own forms again; anyone else's word is context for the reply.
  if ((action.command?.type === 'record_client_progress' || action.command?.type === 'resend_to_client') && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (from ${RELATION_LABEL[relation]}, not the client)` }];
  }
  // Whether to have a survey is the client's call: anyone else saying so is put to the client.
  if (action.command?.type === 'record_survey_plan' && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (from ${RELATION_LABEL[relation]}, not the client; not recorded)` }];
  }
  // Only the client says whether their own chain may be shared.
  if (action.command?.type === 'record_chain_consent' && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (from ${RELATION_LABEL[relation]}, not the client)` }];
  }
  // How files reach the client is the client's call.
  if (action.command?.type === 'set_file_delivery' && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (from ${RELATION_LABEL[relation]}, not the client)` }];
  }
  // Terms somebody else wants agreed are put to the client; the client's own words are never a question to themselves.
  if (action.command?.type === 'confirm_with_client' && action.command.asked) {
    if (relation === 'client' || relation === 'colleague') return [{ ...action, kind: 'information', command: null }];
    const saidBy = source.from?.name || source.from?.address || RELATION_LABEL[relation];
    return [{ ...action, kind: 'confirm_with_client', command: { ...action.command, saidBy, quote: action.quote } }];
  }
  // A copy of the client's file goes only to the client, on their own asking (or a colleague's).
  if (action.command?.type === 'send_file_copy' && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (asked by ${RELATION_LABEL[relation]}, not the client; nothing is sent on their say-so)` }];
  }
  // Only our client (or someone in the firm) tells us what to ask the other side for.
  if (action.command?.type === 'request_from_seller' && relation !== 'client' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (asked by ${RELATION_LABEL[relation]}, not the client; nothing goes to the seller on their say-so)` }];
  }
  // Only the client or the other side closes a wait on their word; an agent's "the chain is ready" is a claim to check.
  if (action.command?.type === 'resolve_issue' && relation !== 'client' && relation !== 'other_side' && relation !== 'colleague') {
    return [{ ...action, kind: 'information', command: null, summary: `${action.summary} (said by ${RELATION_LABEL[relation]}; confirm with the solicitors before closing it)` }];
  }
  if (action.command?.type === 'client_decision_recorded' && relation !== 'client') {
    // Hearsay about the client is not dropped: the client is asked, and their own answer is what gets recorded.
    const saidBy = source.from?.name || source.from?.address || RELATION_LABEL[relation];
    return [{
      ...action,
      kind: 'confirm_with_client',
      summary: `${RELATION_LABEL[relation]} says: ${action.summary.replace(/^The client /, 'the client ')}. Ask the client to confirm; nothing is recorded until they do`,
      command: { type: 'confirm_with_client', subject: action.command.subject, decision: action.command.decision, saidBy, quote: action.quote },
    }];
  }
  return [action];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function prettyDate(iso: string): string {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** A date in a title or a line: "18 January 2027", never 2027-01-18 (and no weekday, which a title does not need). */
/** One formatter, kept: making one is the slow part, and this runs hundreds of times for every event on a case. */
const LONG_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export function dayDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : LONG_DAY.format(d);
}
const pad = (n: number) => String(n).padStart(2, '0');
/**
 * Dates as people write them in email: "14 November", "14th Nov 2026", "Nov 14", "14/11/26".
 * A missing year is this year, or next if that day is already more than a month gone.
 */
export function datesIn(text: string, now: Date): Array<{ iso: string; index: number }> {
  const out: Array<{ iso: string; index: number }> = [];
  const y0 = now.getUTCFullYear();
  const settle = (day: number, month: number, year: number | null, index: number) => {
    if (day < 1 || day > 31 || month < 0 || month > 11) return;
    let y = year ?? y0;
    if (year !== null && year < 100) y = 2000 + year;
    let d = new Date(Date.UTC(y, month, day));
    if (year === null && d.getTime() < now.getTime() - 30 * 86_400_000) d = new Date(Date.UTC(y + 1, month, day));
    if (d.getUTCMonth() !== month) return; // 31 February
    out.push({ iso: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, index });
  };
  const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}|\d{2})\b)?/gi;
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4})\b)?/gi;
  const num = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})\b/g;
  const seen = new Set<number>();
  for (const m of text.matchAll(dm)) { seen.add(m.index!); settle(Number(m[1]), month(m[2]), m[3] ? Number(m[3]) : null, m.index!); }
  for (const m of text.matchAll(md)) { if (![...seen].some((i) => Math.abs(i - m.index!) < 12)) { seen.add(m.index!); settle(Number(m[2]), month(m[1]), m[3] ? Number(m[3]) : null, m.index!); } }
  for (const m of text.matchAll(num)) settle(Number(m[1]), Number(m[2]) - 1, Number(m[3]), m.index!);
  out.sort((a, b) => a.index - b.index);
  // "from 10 October until the 20th": a bare day after a dated one is in the same month.
  if (out.length) {
    const bare = /\b(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi;
    for (const m of text.matchAll(bare)) {
      if (out.some((d) => Math.abs(d.index - m.index!) < 3)) continue;
      const prev = [...out].reverse().find((d) => d.index < m.index!);
      if (!prev) continue;
      const [y, mo] = prev.iso.split('-').map(Number);
      const day = Number(m[1]);
      const d = new Date(Date.UTC(y, mo - 1, day));
      if (d.getUTCMonth() !== mo - 1) continue;
      out.push({ iso: `${y}-${pad(mo)}-${pad(day)}`, index: m.index! });
    }
    out.sort((a, b) => a.index - b.index);
  }
  return out;
}

/** A UK sort code and account number in the text, with the account name if one is given beside them. */
export function bankDetailsIn(text: string): { sortCode: string; accountNumber: string; accountName: string | null } | null {
  const sort = text.match(/\b(\d{2})[-\s]?(\d{2})[-\s]?(\d{2})\b(?![-\s]?\d)/);
  const acct = text.match(/\b(\d{8})\b/);
  if (!sort || !acct) return null;
  const name = text.match(/(?:account name|a\/c name|name on the account|payee)\s*[:\-]?\s*([^\n,]{2,80})/i);
  return { sortCode: `${sort[1]}${sort[2]}${sort[3]}`, accountNumber: acct[1], accountName: name ? name[1].trim() : null };
}

/** "£245,000", "£245k", "245,000 pounds" → pennies. */
export function poundsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/£\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?\s?(k|K)?\b|\b(\d{1,3}(?:,\d{3})+|\d+)\s?(k|K)?\s+(?:pounds|quid)\b/g)) {
    const whole = (m[1] ?? m[4] ?? '').replace(/,/g, '');
    const k = m[3] ?? m[5];
    if (!whole) continue;
    const pennies = Math.round(Number(whole) * (k ? 1000 : 1) * 100 + Number(m[2] ?? 0));
    if (pennies > 0) out.push(pennies);
  }
  return out;
}

/** "exchange on 7 Nov and complete on 14 Nov": each date belongs to the nearest exchange/completion word before it. */
export function targetDatesIn(sentence: string, now: Date): { targetExchangeDate: string | null; targetCompletionDate: string | null } | null {
  const dates = datesIn(sentence, now);
  if (!dates.length) return null;
  const lower = sentence.toLowerCase();
  const mentionsExchange = /\bexchang/.test(lower);
  const mentionsCompletion = /\bcomplet|\bmove in|\bmoving (in|day|date)|\bkeys\b/.test(lower);
  if (!mentionsExchange && !mentionsCompletion) return null;
  let ex: string | null = null;
  let co: string | null = null;
  for (const d of dates) {
    const before = lower.slice(0, d.index);
    const lastEx = before.lastIndexOf('exchang');
    const lastCo = Math.max(before.lastIndexOf('complet'), before.lastIndexOf('move in'), before.lastIndexOf('moving'), before.lastIndexOf('keys'));
    const which = lastEx < 0 && lastCo < 0 ? (mentionsExchange && !mentionsCompletion ? 'ex' : mentionsCompletion && !mentionsExchange ? 'co' : null) : lastEx > lastCo ? 'ex' : 'co';
    if (which === 'ex' && !ex) ex = d.iso;
    else if (which === 'co' && !co) co = d.iso;
  }
  if (!ex && !co) return null;
  return { targetExchangeDate: ex, targetCompletionDate: co };
}

/** What the system does once an issue of this kind is raised: the panel says it, the service does it (issue_raised reactions). */
export function issueConsequence(kind: string): string | null {
  switch (kind) {
    case 'survey_report_outstanding': return 'asks the client to send us the survey report, and chases it';
    case 'mortgage_at_risk': return 'asks the client what has changed and tells them the lender must hear of it before exchange';
    case 'transaction_at_risk': return "asks the seller's solicitor to confirm whether their client is proceeding";
    case 'unknown_correspondent': return 'nothing they said counts until you set who they are on the case';
    default: return null;
  }
}

export const pounds = (pennies: number): string => `£${(pennies / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
export const AVAILABILITY_PARTY_LABEL: Record<AvailabilityParty, string> = { client: 'the client', seller_side: "the seller's side", agent: 'the estate agent', lender: 'the lender', broker: 'the mortgage broker' };

const DECISION_SHORT: Record<string, string> = {
  'physical_condition:satisfied': 'satisfied with the property',
  'physical_condition:renegotiate': 'wants to renegotiate',
  'physical_condition:further_investigation': 'wants further investigation',
  'physical_condition:withdraw': 'withdraws',
  'further_investigation:pursue': 'wants the specialists in',
  'further_investigation:evidence': "wants the seller's evidence first",
  'further_investigation:waive': 'waives the investigation',
  'exchange_authority:authorised': 'authorises exchange',
  'exchange_authority:not_yet': 'not ready to exchange',
  'exchange_authority:withdrawn': 'withdraws authority to exchange',
  'completion_date:agreed': 'agrees the completion date',
  'completion_date:declined': 'declines the completion date',
  'accept_terms:accepted': 'accepts the terms',
  'accept_risk:accepted': 'accepts the risk',
};
const decisionShort = (subject: string, decision: string) => DECISION_SHORT[`${subject}:${decision}`] ?? `${subject.replace(/_/g, ' ')}: ${decision.replace(/_/g, ' ')}`;
const dayShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A task title for one proposed line: what it would put on the case, in a few words. */
export function commandTitle(c: NoteCommand): string {
  switch (c.type) {
    case 'client_decision_recorded': return `Client decision: ${decisionShort(c.subject, c.decision)}`;
    case 'confirm_with_client': return c.asked ? 'Ask client whether they agree' : `Confirm with client: ${decisionShort(c.subject, c.decision)}`;
    case 'set_target_dates': return `Target dates: ${[c.targetExchangeDate ? `exchange ${dayShort(c.targetExchangeDate)}` : null, c.targetCompletionDate ? `completion ${dayShort(c.targetCompletionDate)}` : null].filter(Boolean).join(', ')}`;
    case 'record_price_change': return c.toPennies ? `Price change: ${pounds(c.toPennies)}` : `Price reduction: ${pounds(c.reductionPennies ?? 0)}`;
    case 'resolve_issue': return `Close: ${ISSUE_KIND_SPEC[c.kind]?.label ?? c.kind.replace(/_/g, ' ')}`;
    case 'request_from_seller': return `Request from seller: ${c.about.trim().slice(0, 80) || 'as the client instructed'}`;
    case 'send_file_copy': return `Send copy to client: ${c.what.trim().slice(0, 80)}`;
    case 'set_file_delivery': return c.mode === 'attachments' ? 'File delivery: attachments' : 'File delivery: secure links';
    case 'record_chain_consent': return c.given ? 'Chain disclosure: agreed by client' : 'Chain disclosure: refused by client';
    case 'record_availability': return `${AVAILABILITY_PARTY_LABEL[c.party].replace(/^the /, '').replace(/^./, (x) => x.toUpperCase())} away ${dayShort(c.from)} to ${dayShort(c.until)}`;
    case 'record_survey_plan': return c.plan === 'none' ? 'Survey declined by client' : `Survey booked${c.date ? ` for ${dayShort(c.date)}` : ''}`;
    case 'raise_issue': return `Issue: ${ISSUE_KIND_SPEC[c.kind]?.label ?? c.kind.replace(/_/g, ' ')}`;
    case 'record_client_progress': return `Client update: ${WAIT_LABEL[c.waitKey].replace(/^(?:your|the) /, '')}`;
    case 'record_mortgage_withdrawn': return 'Record mortgage offer withdrawn';
    case 'record_exchange': return `Record exchange${c.completionDate ? `, completion ${dayShort(c.completionDate)}` : ''}`;
    case 'record_completion': return 'Record completion';
    case 'resend_to_client': return `Resend to client: ${WAIT_LABEL[c.waitKey].replace(/^(?:your|the) /, '')}`;
    case 'record_firm_act': return `Record: ${FIRM_ACT_LABEL[c.act]}${c.detail && c.act === 'searches_ordered' ? ` (${c.detail})` : ''}`;
  }
}
/**
 * An email the reader could not turn into something for the case (not a request, an update, an issue or a
 * decision it could be sure of): it goes to a person to read and answer. Not being sure is a reason to ask,
 * never a reason to file it away (docs/spec/triggers.md).
 */
export function nothingToActSummary(text: string, from?: NoteSender | null): string {
  const who = from ? `${from.name || from.address} (${RELATION_LABEL[from.relation]})` : 'someone';
  const first = text.split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' ').slice(0, 300);
  return [`An email from ${who}. The system could not be sure what it needs, so it is for you to read and answer.`, '', first ? `It begins: “${first}${text.length > first.length ? '…' : ''}”` : '', '', 'Approve once it is dealt with (answered, or nothing is needed). If the case should change, reject and say what, or raise it from the case.'].filter((l, i, a) => l || a[i - 1]).join('\n');
}
/** An acknowledgement put before a person (the no-reply action at Propose): one click confirms nobody needs to reply. */
export function acknowledgementSummary(text: string, from?: NoteSender | null): string {
  const who = from ? `${from.name || from.address} (${RELATION_LABEL[from.relation]})` : 'someone';
  const first = text.split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, 200);
  return `${who} wrote “${first}” No reply needed.`;
}
/** Who an email is from, for the task's title: "client", "Jo Smith". */
const whose = (from?: NoteSender | null): string => {
  if (from?.relation && from.relation !== 'unknown' && from.relation !== 'colleague') return RELATION_LABEL[from.relation].replace(/^the /, '');
  return from?.name || from?.address || 'sender';
};
/** An email whose only job is an answer: the reply drafted from the case is the task. */
export function replyOnlySummary(text: string, from?: NoteSender | null): string {
  const who = from ? `${from.name || from.address} (${RELATION_LABEL[from.relation]})` : 'someone';
  const first = text.split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' ').slice(0, 300);
  return [`An email from ${who}${first ? `: “${first}${text.length > first.length ? '…' : ''}”` : ''}.`, '', 'A reply answering it from the case is drafted. Read it, edit it if needed, and approve to send it.'].join('\n');
}
/** The task for an email answered by the drafted reply. */
/** "What's going on?", "any update?", "where are we?": a request for where things stand. */
export const STATUS_ASK = /\b(what'?s (going on|happening|the latest|the status)|whats going on|any (update|news|progress)|an update|where (are|do) (we|things) (stand|at)?|how('?s| is| are) (it|things|everything) (going|progressing|looking)|status( update)?|update me|progress so far|chase (this|things) up)\b/i;
/**
 * The title of an email's task, from what the email was read as (the way an issue's chip names it):
 * a problem they report is named as the problem; a request for a status update, a document, something
 * again, their news or a question is the reply to it; otherwise just the email.
 */
export function replyTitle(from?: NoteSender | null, actions: Array<{ kind: string; summary: string; quote: string; command: NoteCommand | null }> = []): string {
  const who = whose(from);
  const their = (w: string) => w.trim().replace(/^(my|our)\b/i, 'their');
  const cmds = actions.map((a) => a.command).filter((c): c is NoteCommand => !!c);
  const more = (n: number) => (n > 1 ? ` (+${n - 1} more)` : '');
  const issue = cmds.find((c) => c.type === 'raise_issue' || c.type === 'record_mortgage_withdrawn');
  // A problem is named as the problem (the reply is one part of dealing with it, not the whole).
  if (issue) return `${issue.type === 'raise_issue' ? issue.title : 'Mortgage offer withdrawn'}${more(cmds.length)}`;
  const file = cmds.find((c) => c.type === 'send_file_copy');
  if (file && file.type === 'send_file_copy') return `Reply to ${who}: copy of ${file.what.trim().replace(/^(?:my|our|the|a copy of(?: the| my)?)\s+/i, '')}${more(cmds.length)}`;
  const resend = cmds.find((c) => c.type === 'resend_to_client');
  if (resend && resend.type === 'resend_to_client') return `Reply to ${who}: resend ${WAIT_LABEL[resend.waitKey].replace(/^(?:your|the) /, '')}${more(cmds.length)}`;
  const progress = cmds.find((c) => c.type === 'record_client_progress');
  if (progress && progress.type === 'record_client_progress') return `Reply to ${who}: ${WAIT_LABEL[progress.waitKey].replace(/^(?:your|the) /, '')}${more(cmds.length)}`;
  if (cmds.length) return `Reply to ${who}: ${commandTitle(cmds[0]).replace(/^[A-Z](?![A-Z])/, (x) => x.toLowerCase())}${more(cmds.length)}`;
  if (actions.some((a) => STATUS_ASK.test(a.quote) || /\bstatus update|general update|progress update|where things stand\b/i.test(a.summary))) return `Reply to ${who}: status update`;
  const q = actions.find((a) => a.kind === 'question');
  if (q) { const t = q.quote.replace(/\s+/g, ' ').trim(); return `Reply to ${who}: “${t.length > 70 ? `${t.slice(0, 68)}…` : t}”`; }
  return `Reply to ${who}`;
}
/** An acknowledgement's task: confirm nobody needs to reply. */
export function acknowledgementTitle(from?: NoteSender | null, text = ''): string {
  const words = text.split(/\n/).map((l) => l.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 90);
  return `Dismiss acknowledgement from ${whose(from)}${words ? `: “${words}”` : ''}`;
}
/** A read-and-reply task: what the person does with an email nothing was proposed from. */
export function nothingToActTitle(from?: NoteSender | null): string {
  return `Review email from ${whose(from)}`;
}
/** The chip on an email's task: whose email it is. */
export function emailChip(from?: NoteSender | null): Pill {
  const r = from?.relation ?? 'unknown';
  if (from?.sent) return 'Sent Email';
  return r === 'client' ? 'Client Email' : r === 'agent' ? 'Agent Email' : r === 'other_side' ? 'Solicitor Email' : r === 'lender' ? 'Lender Email' : r === 'broker' ? 'Broker Email' : r === 'colleague' ? 'Colleague Email' : 'Unknown Sender Email';
}

/** The title of a note's task: its first proposed line, and how many more. */
export function noteTaskTitle(actions: Array<{ command: NoteCommand | null }>): string | null {
  const cmds = actions.map((a) => a.command).filter((c): c is NoteCommand => !!c);
  if (!cmds.length) return null;
  return `${commandTitle(cmds[0])}${cmds.length > 1 ? ` (+${cmds.length - 1} more)` : ''}`;
}

/** What applying this command does, as the person sees it before they tick the line. */
export function effectText(c: NoteCommand, opts: { withMessages?: boolean } = {}): string {
  switch (c.type) {
    case 'client_decision_recorded': return `Records the client's decision: ${c.subject.replace(/_/g, ' ')}, ${c.decision.replace(/_/g, ' ')}`;
    case 'confirm_with_client': return c.asked ? `Asks the client whether they agree: ${(c.detail ?? c.quote).slice(0, 200)}` : `Asks the client to confirm that ${claimText(c.subject, c.decision, c.detail)}; recorded only when they say so`;
    case 'set_target_dates': return `Sets the target dates: ${[c.targetExchangeDate ? `exchange ${prettyDate(c.targetExchangeDate)}` : null, c.targetCompletionDate ? `completion ${prettyDate(c.targetCompletionDate)}` : null].filter(Boolean).join(', ')}`;
    case 'record_price_change': return c.toPennies ? `Records the price as ${pounds(c.toPennies)}${c.reductionPennies ? '' : ''} and tells the lender if there is one` : `Records a price reduction of ${pounds(c.reductionPennies ?? 0)} and tells the lender if there is one`;
    case 'resolve_issue': return `Closes the open "${ISSUE_KIND_SPEC[c.kind]?.label ?? c.kind}" issue as ${RESOLUTION_LABEL[c.resolution]?.toLowerCase() ?? c.resolution}`;
    case 'send_file_copy': return `Sends ${c.what.trim().slice(0, 80)} with the reply (a task to find it if it is not on the file)`;
    case 'set_file_delivery': return c.mode === 'attachments' ? 'Sends this client\'s files as attachments from now on, not a secure link' : 'Sends this client\'s files as a secure link from now on';
    case 'record_chain_consent': return c.given ? 'Updates to the other side may say where the client\'s own sale or purchase stands' : 'Updates to the other side say nothing about the client\'s own sale or purchase';
    case 'request_from_seller': return `Proposes this enquiry to the seller's solicitor (editable before it goes): ${c.text.trim().slice(0, 300)}${c.text.trim().length > 300 ? '…' : ''}`;
    case 'record_client_progress': return `Notes against ${WAIT_LABEL[c.waitKey]} that they say: "${c.claim.slice(0, 120)}". It is not chased again before ${c.expectBy ? prettyDate(c.expectBy) : 'three working days from now'}; nothing is cleared until it arrives`;
    case 'resend_to_client': return `Sends the request for ${WAIT_LABEL[c.waitKey]} again, with its links and forms`;
    case 'record_mortgage_withdrawn': return 'Marks the mortgage offer withdrawn: the mortgage step reopens and holds exchange until a new offer is in (refused after exchange: then it is an issue for a person)';
    case 'record_exchange': return `Records contracts as exchanged${c.completionDate ? ` with completion on ${prettyDate(c.completionDate)}` : ''}, as the Contracts Exchanged step does (refused if the case is not ready to exchange)`;
    case 'record_completion': return 'Records completion, as the Confirm Completion step does (refused if the money is not in place)';
    case 'record_survey_plan': return c.plan === 'none' ? 'Records that the client has chosen not to have a survey; they are no longer asked about one' : `Records the survey as booked${c.date ? ` for ${prettyDate(c.date)}` : ''}; the client is not asked about it again until after that date`;
    case 'record_availability': return `Notes that ${AVAILABILITY_PARTY_LABEL[c.party]} is away ${prettyDate(c.from)} to ${prettyDate(c.until)}: chases to them wait, updates say so, and target dates are checked against it`;
    case 'raise_issue': return `Raises the issue "${ISSUE_KIND_SPEC[c.kind]?.label ?? c.kind}"${c.gate === 'none' ? '' : ` (holds ${c.gate})`}${!opts.withMessages && issueConsequence(c.kind) ? ` and ${issueConsequence(c.kind)}` : ''}`;
    case 'record_firm_act': return FIRM_ACT_EFFECT[c.act];
  }
}

/** What recording each of the firm's own acts does (service.ts applies them through the ordinary commands). */
const FIRM_ACT_EFFECT: Record<FirmAct, string> = {
  searches_ordered: 'Records each search the case needs as ordered, so CONVEYi does not order them again and waits for the results',
  enquiries_raised: "Records the enquiries as raised with the seller's solicitor, so their replies are matched to them and chased",
  contract_pack_sent: 'Records the contract pack as sent, as Mark Complete does, so the buyer\'s enquiries are expected next',
  report_on_title_sent: 'Records the report on title as sent to the client, as Mark Complete does',
  sdlt_submitted: 'Records the SDLT return as submitted (refused before completion)',
  ap1_submitted: 'Records the application to register (AP1) as lodged with HM Land Registry (refused before completion, or before the SDLT return)',
};

/** The claim put to the client, in their terms: "you are happy with the survey and want to proceed". */
export function claimText(subject: ClientDecisionSubject, decision: string, detail?: string | null): string {
  const k = `${subject}:${decision}`;
  if (k === 'completion_date:agreed') return `you are happy to complete on ${detail ?? 'the date proposed'}`;
  if (k === 'completion_date:declined') return `the completion date proposed does not work for you`;
  if (k === 'accept_terms:accepted' && detail) return `you have agreed ${detail}`;
  const known: Record<string, string> = {
    'physical_condition:satisfied': 'you are happy with the survey and want to proceed',
    'physical_condition:renegotiate': 'you want to renegotiate the price following the survey',
    'physical_condition:further_investigation': 'you want the further investigation the surveyor recommended',
    'physical_condition:withdraw': 'you no longer wish to proceed with the purchase',
    'further_investigation:pursue': 'you want the further investigation the surveyor recommended carried out',
    'further_investigation:waive': 'you are content to proceed without the further investigation the surveyor recommended',
    'further_investigation:evidence': "you would like us to ask the seller for any reports, certificates or guarantees before arranging inspections",
    'exchange_authority:authorised': 'you authorise us to exchange contracts',
    'exchange_authority:not_yet': 'you are not yet ready for us to exchange contracts',
    'exchange_authority:withdrawn': 'you have withdrawn your authority to exchange contracts',
  };
  return known[k] ?? `your decision on ${subject.replace(/_/g, ' ')} is "${decision.replace(/_/g, ' ')}"`;
}

/** Whitespace-insensitive containment: a quote must really be in the note. */
const norm = (s: string) => s.toLowerCase().replace(/[‘’“”]/g, "'").replace(/\s+/g, ' ').trim();

export interface ValidationResult {
  actions: NoteAction[];
  /** What was dropped and why — kept so the log can show that something was refused. */
  rejected: Array<{ summary: string; reason: string }>;
}

/**
 * Keep only the proposals that (a) quote the note, (b) name a command the machine will
 * accept, and (c) are not duplicates. Everything else is dropped with a reason.
 */
export function validateNoteActions(text: string, drafts: NoteActionDraft[], source?: NoteSource): ValidationResult {
  const body = norm(text);
  const actions: NoteAction[] = [];
  const rejected: ValidationResult['rejected'] = [];
  const seen = new Set<string>();
  for (const d of drafts) {
    const summary = (d.summary ?? '').trim();
    const quote = (d.quote ?? '').trim();
    if (!summary) {
      rejected.push({ summary: '(no summary)', reason: 'the proposal says nothing' });
      continue;
    }
    if (!quote || !body.includes(norm(quote))) {
      rejected.push({ summary, reason: 'the quoted words are not in the note' });
      continue;
    }
    const key = `${d.kind}:${norm(summary)}`;
    if (seen.has(key)) {
      rejected.push({ summary, reason: 'duplicate' });
      continue;
    }
    let command: NoteCommand | null = null;
    if (d.command) {
      const bad = commandProblem(d.command);
      if (bad) {
        rejected.push({ summary, reason: bad });
        continue;
      }
      command = d.command;
    }
    seen.add(key);
    actions.push(...senderPolicy(source, {
      id: `A${actions.length + 1}`,
      kind: d.kind,
      summary,
      quote,
      confidence: typeof d.confidence === 'number' ? Math.max(0, Math.min(1, d.confidence)) : 0.6,
      command,
    }));
  }
  return { actions, rejected };
}

/** What the case waits for, in a client's words. */
export const WAIT_LABEL: Record<WaitKey, string> = {
  tax_answers: 'your answers to the tax questions',
  terms: 'your agreement to our terms',
  seller_discharge: "the seller's discharge", retention_release: "the lender's retention", id_check: 'your ID check', search: 'the searches', enquiry: 'replies to our enquiries', funds: 'the completion money', registration: 'the registration', proof_of_funds: 'your proof of funds', management_pack: 'the management pack', property_forms: 'your property forms', redemption: 'the redemption statement', lender_consent: "the lender's consent", discharge: 'the mortgage discharge', contract_pack: 'the contract pack', transfer_deed: 'the dated transfer', completion_information: 'the completion questions', signed_documents: 'your signed documents', mortgage_offer: 'your mortgage offer', survey: 'your survey', deposit: 'your deposit', client_decision: 'your decision', insurance: 'your buildings insurance',
};
/** What the client is sent and can ask for again: the request goes with its links and forms. */
export const RESENDABLE: WaitKey[] = ['id_check', 'proof_of_funds', 'property_forms', 'signed_documents', 'funds', 'deposit', 'client_decision', 'insurance'];

const SEVERITY_WORD: Record<string, string> = { critical: 'High', warning: 'Medium', info: 'Low' };
/**
 * What a line changes on the case if it is ticked, one change per entry: what the person is agreeing to.
 * The panel lists these under the line (effectText is the one-sentence version).
 */
export function effectChanges(c: NoteCommand, opts: { jeopardy?: (kind: string) => boolean } = {}): string[] {
  switch (c.type) {
    case 'raise_issue': {
      const spec = ISSUE_KIND_SPEC[c.kind];
      const label = spec?.label ?? c.kind.replace(/_/g, ' ');
      const out: string[] = [];
      if (c.gate !== 'none') out.push(`You cannot ${c.gate} on this case until you resolve it`);
      if (opts.jeopardy?.(c.kind) || (c.severity ?? spec?.severity) === 'critical') out.push('The case turns Critical on your caseload');
      out.push(`You get a task to resolve it: ${spec?.actions?.[0] ? spec.actions[0].replace(/^./, (x) => x.toLowerCase()) : label.toLowerCase()}`);
      out.push(`It is logged on the case as "${label}", with this email as the source`);
      return out;
    }
    case 'record_exchange': return ['Contracts are recorded as exchanged', 'What follows exchange starts: the completion date is set and the steps to completion open'];
    case 'record_completion': return ['Completion is recorded', 'What follows completion starts: SDLT, registration and closing the file'];
    case 'record_mortgage_withdrawn': return ['The mortgage offer is marked withdrawn', 'You cannot exchange until a new offer arrives and you have checked it', 'The client is chased for the new offer as with the first'];
    case 'set_file_delivery': return c.mode === 'attachments' ? ['Files go to this client as attachments from now on, not a secure link', 'The files with this reply go as attachments'] : ['Files go to this client as a secure link from now on'];
    case 'record_chain_consent': return c.given ? ['Updates to the other side may say where the client\'s own sale or purchase stands (never the detail of a problem)'] : ['Updates to the other side say nothing about the client\'s own sale or purchase'];
    case 'record_client_progress': return [`${WAIT_LABEL[c.waitKey].replace(/^your /, 'The client\'s ').replace(/^the /, 'The ')} is marked as on its way`, `The client is not reminded about it before ${c.expectBy ? prettyDate(c.expectBy) : 'three working days from now'}`, 'It still has to arrive before the step is done'];
    case 'resend_to_client': return [`The client is sent the request for ${WAIT_LABEL[c.waitKey].replace(/^your /, 'their ')} again, with its links and forms`];
    case 'set_target_dates': return [c.targetExchangeDate ? `The target exchange date becomes ${prettyDate(c.targetExchangeDate)}` : null, c.targetCompletionDate ? `The target completion date becomes ${prettyDate(c.targetCompletionDate)}` : null, 'Deadlines and warnings are measured against it'].filter((x): x is string => !!x);
    case 'record_price_change': return [c.toPennies ? `The price becomes ${pounds(c.toPennies)}` : `The price is reduced by ${pounds(c.reductionPennies ?? 0)}`, 'The lender is told, if there is one'];
    default: return [effectText(c)];
  }
}

/** Why this command could never run. null = it is a command the machine accepts. */
export function commandProblem(c: NoteCommand): string | null {
  if (c.type === 'client_decision_recorded' || c.type === 'confirm_with_client') {
    if (!(CLIENT_DECISION_SUBJECTS as readonly string[]).includes(c.subject)) return `"${c.subject}" is not a client decision the engine knows`;
    const allowed = CLIENT_DECISION_OUTCOMES[c.subject as ClientDecisionSubject] ?? [];
    if (!allowed.includes(c.decision)) return `"${c.decision}" is not an outcome for ${c.subject.replace(/_/g, ' ')}`;
    return null;
  }
  if (c.type === 'set_target_dates') {
    if (!c.targetExchangeDate && !c.targetCompletionDate) return 'no date was given';
    for (const d of [c.targetExchangeDate, c.targetCompletionDate]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return `"${d}" is not a date (YYYY-MM-DD)`;
    return null;
  }
  if (c.type === 'record_price_change') {
    if (!c.toPennies && !c.reductionPennies) return 'no price was given';
    for (const v of [c.toPennies, c.reductionPennies]) if (v != null && (!Number.isInteger(v) || v <= 0)) return 'the price must be a positive whole number of pennies';
    if (!c.reason?.trim()) return 'a price change needs a reason';
    return null;
  }
  if (c.type === 'resolve_issue') {
    if (!RESOLVABLE_ON_SOMEONES_WORD.includes(c.kind)) return `a "${c.kind}" issue is not closed on someone's word`;
    if (!(ISSUE_RESOLUTIONS as readonly string[]).includes(c.resolution)) return `"${c.resolution}" is not a resolution`;
    if (!ISSUE_KIND_SPEC[c.kind].resolutions.includes(c.resolution)) return `"${ISSUE_KIND_SPEC[c.kind].label}" is not resolved by "${c.resolution}"`;
    return null;
  }
  if (c.type === 'send_file_copy') return c.what?.trim() ? null : 'it does not say which document';
  if (c.type === 'record_chain_consent') return typeof c.given === 'boolean' ? null : 'it does not say whether they agree';
  if (c.type === 'set_file_delivery') return c.mode === 'attachments' || c.mode === 'link' ? null : `"${String(c.mode)}" is not a way to send files`;
  if (c.type === 'request_from_seller') {
    if (!c.text?.trim() || c.text.trim().length < 20) return 'the request says nothing';
    if (c.text.length > 4000) return 'the request is too long for one enquiry';
    return null;
  }
  if (c.type === 'record_survey_plan') {
    if (c.plan !== 'none' && c.plan !== 'booked') return `"${c.plan}" is not a survey plan`;
    if (c.date && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) return `"${c.date}" is not a date (YYYY-MM-DD)`;
    return null;
  }
  if (c.type === 'record_availability') {
    if (!AVAILABILITY_PARTIES.includes(c.party)) return `"${c.party}" is not a party`;
    for (const d of [c.from, c.until]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return `"${d}" is not a date (YYYY-MM-DD)`;
    if (c.until < c.from) return 'the period ends before it starts';
    return null;
  }
  if (c.type === 'record_client_progress') {
    if (!(WAIT_KEYS as readonly string[]).includes(c.waitKey)) return `"${c.waitKey}" is not something the case waits for`;
    if (!c.claim?.trim()) return 'it does not say what was done';
    if (c.expectBy && !/^\d{4}-\d{2}-\d{2}$/.test(c.expectBy)) return `"${c.expectBy}" is not a date (YYYY-MM-DD)`;
    return null;
  }
  if (c.type === 'resend_to_client') return RESENDABLE.includes(c.waitKey) ? null : `"${c.waitKey}" is not something we send the client`;
  if (c.type === 'record_mortgage_withdrawn') return c.reason?.trim() ? null : 'it does not say why';
  if (c.type === 'record_exchange') return c.completionDate && !/^\d{4}-\d{2}-\d{2}$/.test(c.completionDate) ? `"${c.completionDate}" is not a date (YYYY-MM-DD)` : null;
  if (c.type === 'record_completion') return null;
  if (c.type === 'record_firm_act') return (FIRM_ACTS as readonly string[]).includes(c.act) ? null : `"${c.act}" is not a step the firm records from its email`;
  if (c.type === 'raise_issue') {
    if (!ISSUE_KIND_SPEC[c.kind as IssueKind]) return `"${c.kind}" is not an issue kind`;
    if (!c.title?.trim()) return 'the issue has no title';
    if (!['exchange', 'completion', 'none'].includes(c.gate)) return `"${c.gate}" is not a gate`;
    return null;
  }
  return 'unknown command';
}

/** The decision a person sees: what the note appears to say, and the words behind each line. */
export function summariseNoteActions(input: { kind: NoteKind; text: string; actions: NoteAction[]; author?: string | null; from?: NoteSender | null }): string {
  const L: string[] = [];
  const who = input.from ? `${input.from.name || input.from.address} (${RELATION_LABEL[input.from.relation]})` : 'someone';
  const source = input.kind === 'call' ? 'A call' : input.kind === 'dictated' ? 'A dictated note' : input.kind === 'meeting' ? 'A meeting note' : input.kind === 'email' ? (input.from?.sent ? `An email ${input.from.name || input.from.address} sent` : `An email from ${who}`) : 'A note';
  L.push(`${source} on this matter appears to record ${input.actions.length} thing${input.actions.length === 1 ? '' : 's'} the case should know about. Nothing has been applied. Approve to apply, or reject with a reason.`);
  L.push('');
  for (const a of input.actions) {
    const effect = !a.command ? 'For information only. Nothing to record.' : `${effectText(a.command)}.`;
    L.push(`${a.id}. ${a.summary}`);
    L.push(`    “${a.quote}”`);
    L.push(`    ${effect}`);
  }
  L.push('');
  L.push('The note itself is on the file as the evidence for every line above.');
  return L.join('\n');
}

// ───────────────────────────── the deterministic reader ─────────────────────────────

/**
 * What a careful reader can take from a note without a model: only unambiguous phrasings,
 * each anchored to the sentence it came from. Conservative on purpose — everything it
 * proposes still goes to a person, but a false positive wastes that person's attention.
 */
const SENTENCE = /[^.!?\n]+[.!?]?/g;

interface Rule {
  test: RegExp;
  /** A second condition the same sentence must meet (e.g. "survey" AND "happy"). */
  also?: RegExp;
  /** Not this — a negation or a different subject. */
  not?: RegExp;
  build: (sentence: string) => NoteActionDraft;
}

/** "My lender has rescinded the offer": the offer is gone, not merely at risk. */
export const OFFER_WITHDRAWN = /\b((lender|bank|provider|broker|building society|mortgage company|they|he|she)\s+(has |have |had )?(now )?(rescinded|revoked|withdrawn|withdrew|pulled|cancell?ed|retracted|declined|refused|turned down)\s+(the |their |my |our |its |his |her )?(mortgage )?(offer|mortgage|application|lending|loan)|(has |have |had )(now )?(rescinded|revoked|withdrawn|withdrew|pulled|cancell?ed|retracted)\s+(the |their |my |our |its |his |her )?(mortgage )?offer|(mortgage )?offer\s+(has been |was |is |got |has )?(rescinded|revoked|cancell?ed|retracted|withdrawn|pulled))\b/i;
/** "We have exchanged contracts", "contracts were exchanged at 11:42": done, not planned. */
export const EXCHANGED = /\b((we|they|contracts?)\s+(have|has|had|were|was|are)\s+(now\s+|just\s+)?(been\s+)?exchanged|we'?ve\s+(now\s+|just\s+)?exchanged|exchanged\s+(contracts\s+)?(today|this (morning|afternoon)|at \d))/i;
/** "Completion has taken place", "we have completed this morning". */
export const COMPLETED = /\b(completion\s+(has\s+)?(now\s+)?taken\s+place|we\s+(have|'ve)\s+(now\s+|just\s+)?completed|completed\s+(today|this (morning|afternoon)|at \d)|keys\s+(can|may)\s+(now\s+)?be\s+released)/i;
/** Not done yet: "once we have exchanged", "hope to exchange", "not yet completed". */
const NOT_YET = /\b(once|until|before|if|hope|hoping|aim|plan|expect|not yet|ready to|yet to)\b/i;
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** A completion date in the sentence ("completion 30 October", "30/10/2026"), as YYYY-MM-DD; this year or next when no year is given. */
export function isoDateIn(t: string, now = new Date()): string | null {
  const num = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/.exec(t);
  if (num) { const y = num[3].length === 2 ? 2000 + Number(num[3]) : Number(num[3]); return `${y}-${num[2].padStart(2, '0')}-${num[1].padStart(2, '0')}`; }
  const word = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_NAMES.join('|')}|${MONTH_NAMES.map((m) => m.slice(0, 3)).join('|')})\\b(?:\\s+(\\d{4}))?`, 'i').exec(t);
  if (!word) return null;
  const m = MONTH_NAMES.findIndex((x) => x.startsWith(word[2].toLowerCase().slice(0, 3))) + 1;
  let y = word[3] ? Number(word[3]) : now.getUTCFullYear();
  if (!word[3] && new Date(Date.UTC(y, m - 1, Number(word[1]))) < new Date(now.getTime() - 86_400_000)) y += 1;
  return `${y}-${String(m).padStart(2, '0')}-${word[1].padStart(2, '0')}`;
}
const RULES: Rule[] = [
  {
    // "happy with the survey and wants to proceed" — the client's view of the physical condition.
    test: /\b(happy|satisfied|content|fine)\b/i,
    also: /\b(survey|report|damp|timber|structural|valuation|condition)\b/i,
    not: /\b(not|isn'?t|unhappy|un-?satisfied|except|but not)\b/i,
    build: (sentence) => ({
      kind: 'client_decision',
      summary: 'The client is satisfied with the physical condition of the property',
      quote: sentence,
      confidence: 0.72,
      command: { type: 'client_decision_recorded', subject: 'physical_condition', decision: 'satisfied', note: sentence.trim().slice(0, 400) },
    }),
  },
  {
    // "wants to renegotiate on the back of the damp report"
    test: /\b(renegotiat|reduce the price|price reduction|knock (something|money) off)\b/i,
    build: (sentence) => ({
      kind: 'client_decision',
      summary: 'The client wants to renegotiate after the survey',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'client_decision_recorded', subject: 'physical_condition', decision: 'renegotiate', note: sentence.trim().slice(0, 400) },
    }),
  },
  {
    // "authorises us to exchange" — the client's authority, which the firm may require.
    test: /\b(authoris|authoriz)\w*\b.*\bexchange\b|\bexchange\b.*\b(authoris|authoriz)\w*/i,
    not: /\b(not|cannot|can'?t|won'?t|hold off|wait)\b/i,
    build: (sentence) => ({
      kind: 'client_decision',
      summary: 'The client authorises exchange',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'client_decision_recorded', subject: 'exchange_authority', decision: 'authorised', note: sentence.trim().slice(0, 400) },
    }),
  },
  {
    // "broker expects the revised offer on Friday" — something we are now waiting for.
    test: /\b(expect\w*|due|coming|chasing|should (have|come|arrive|be))\b/i,
    also: /\b(offer|mortgage|lender|broker|pack|replies|statement|consent|search|report)\b/i,
    build: (sentence) => ({
      kind: 'expectation',
      summary: `Something is expected: ${sentence.trim().slice(0, 120)}`,
      quote: sentence,
      confidence: 0.55,
      command: { type: 'raise_issue', kind: expectedKind(sentence), title: sentence.trim().slice(0, 160), detail: 'Said in an email or a note: something is expected. The system chases it if it does not arrive.', gate: 'none' },
    }),
  },
  {
    // "surveys are all complete" — the report exists somewhere; ask for it. Nothing about the
    // property is recorded until the report itself is on file.
    test: /\bsurvey/i,
    also: /\b(done|complete|completed|back|through|carried out|finished|all in|has happened|took place|went ahead)\b/i,
    not: /\b(not|hasn'?t|haven'?t|isn'?t|aren'?t|yet|waiting|book|booked|arrang\w*|instruct\w*|when|once|will be|happy|satisfied|attach\w*|enclos\w*|here is|here's|herewith|sending)\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'The survey has been done; the report is not on file yet',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'raise_issue', kind: 'survey_report_outstanding', title: 'Survey done; ask the client for the report', detail: sentence.trim().slice(0, 400), gate: 'none' },
    }),
  },
  {
    // "the vendor has pulled out", "the chain has collapsed" — critical, and confirmed with the solicitors, never acted on.
    test: /\b(pull(ed|ing|s)? out|fallen through|fall(s|ing)? through|chain (has |is )?(collapsed|broken|gone)|gazump\w*|no longer (want\w*|wish\w*|able) to (proceed|buy|sell|go ahead)|not (going|proceeding) ahead|(vendor|seller|buyer|purchaser)s? (has |have |is |are )?(withdrawn|withdrawing)|second thoughts|back(ing)? out|not sure (about|if|whether) (i |we )?(want to |still want to |should )?(go|going|proceed|proceeding|buy|buying|sell|selling))\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'The transaction may be falling through',
      quote: sentence,
      confidence: 0.75,
      command: { type: 'raise_issue', kind: 'transaction_at_risk', title: sentence.trim().slice(0, 160), detail: 'Said in an email or a note. Confirm with the solicitors before anything is done about it.', gate: 'exchange' },
    }),
  },
  {
    // "my mortgage provider has rescinded their offer" — the offer is gone, not merely at risk: exchange cannot happen on it.
    test: OFFER_WITHDRAWN,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'The mortgage offer has been withdrawn',
      quote: sentence,
      confidence: 0.85,
      command: { type: 'raise_issue', kind: 'mortgage_at_risk', title: `Mortgage offer withdrawn: ${sentence.trim()}`.slice(0, 160), detail: 'Said in an email or a note. Confirm with the lender or broker that the offer is withdrawn and why; the purchase cannot exchange on it. Advise the client on a new application or lender.', gate: 'exchange', severity: 'critical' },
    }),
  },
  {
    // "I've lost my job so the mortgage may be a problem" — a change the lender must hear about before exchange.
    test: /\b(lost (my|his|her|their) job|redundan\w*|job (has )?changed|chang\w* (my|his|her|their) job|new job|(mortgage|offer|application) (is|may be|might be|could be|will be) (a problem|in doubt|at risk|affected)|(mortgage|offer|application) (may|might|could|will|is going to|is to) (be )?(withdrawn|declined|refused|pulled|rejected)|(mortgage|offer|application)( has been| was)? (declined|refused|withdrawn|rejected|pulled|rescinded|revoked|cancell?ed|retracted)|(income|salary|pay) (has )?(dropped|changed|reduced|gone down|fallen))\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'The mortgage may be at risk',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'raise_issue', kind: 'mortgage_at_risk', title: sentence.trim().slice(0, 160), detail: 'Said in an email or a note. Confirm with the broker whether the offer stands; report a material change to the lender before exchange.', gate: 'exchange' },
    }),
  },
  {
    // "my dad is giving us £20k towards the deposit" — a gift is a source-of-funds matter and a donor to identify.
    test: /\b(gift\w*|giving us|give us|lending us|lend us|helping (us|me) with the deposit|contribut\w* (to|towards) the deposit)\b/i,
    also: /\b(deposit|£|\d{1,3}(,\d{3})+|k\b|money|funds|towards)/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'A gift or loan towards the purchase was mentioned',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'raise_issue', kind: 'source_of_funds', title: `Gift or loan towards the purchase: ${sentence.trim().slice(0, 120)}`, detail: 'Said in an email or a note. The donor needs identifying and a gift letter; a loan needs the lender told.', gate: 'exchange' },
    }),
  },
  {
    // "I got married and my name has changed" — the ID on file no longer matches.
    test: /\b(changed? (my|her|his) name|name (has )?changed|got married|now (called|known as)|maiden name|deed poll)\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'A change of name was mentioned',
      quote: sentence,
      confidence: 0.7,
      command: { type: 'raise_issue', kind: 'cdd_refresh', title: `Name change mentioned: ${sentence.trim().slice(0, 120)}`, detail: 'Said in an email or a note. Evidence of the change (marriage certificate, deed poll) is needed before the transfer and the lender documents.', gate: 'exchange' },
    }),
  },
  {
    // "we are away 10–20 October" — the timetable has to work around it.
    test: /\b(away|on holiday|abroad|out of the country|unavailable|not around|off grid)\b/i,
    also: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|weekend|from|until|till|between)\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: 'The client will be unavailable for a period',
      quote: sentence,
      confidence: 0.6,
      command: { type: 'raise_issue', kind: 'buyer_delay', title: `Client unavailable: ${sentence.trim().slice(0, 120)}`, detail: 'Said in an email or a note. Plan signing, exchange and completion around it.', gate: 'none' },
    }),
  },
  {
    // "the chain is now complete / everyone is ready" — closes the chain wait, on the right person's word.
    test: /\b(chain (is|are) (now )?(complete|ready|in place|all set)|top of the chain is (now )?ready|everyone (in the chain )?is (now )?ready|no (onward )?chain|chain[- ]free)\b/i,
    not: /\b(not|isn'?t|aren'?t|still|hope|hopefully|should be|once|when)\b/i,
    build: (sentence) => ({
      kind: 'information',
      summary: 'The chain is reported ready',
      quote: sentence,
      confidence: 0.65,
      command: { type: 'resolve_issue', kind: 'chain_dependency', resolution: 'chain_ready', note: sentence.trim().slice(0, 300) },
    }),
  },
  {
    // "we've agreed £5,000 off" / "the price is now £245,000" — the file's price, once a person approves; the client confirms unless they said it.
    test: /\b(agreed|accepted|reduc\w*|knock\w*|price (is|will be) now|new price|revised price|come down|drop\w*|off the (price|asking))\b/i,
    also: /£\s?\d|\d\s?(k|K)\b|\bpounds\b/,
    not: /\b(deposit|gift|fee|fees|retention|stamp duty|sdlt|rent|service charge|ground rent|survey cost|quote)\b/i,
    build: (sentence) => {
      const amounts = poundsIn(sentence);
      const off = /\b(off|reduction of|reduce\w* by|knock\w*|down by|drop\w* by)\b/i.test(sentence);
      const amount = amounts[0] ?? 0;
      const command: NoteCommand = off ? { type: 'record_price_change', toPennies: null, reductionPennies: amount, reason: sentence.trim().slice(0, 200) } : { type: 'record_price_change', toPennies: amount, reductionPennies: null, reason: sentence.trim().slice(0, 200) };
      return { kind: 'information', summary: off ? `A price reduction of ${pounds(amount)} was mentioned` : `A revised price of ${pounds(amount)} was mentioned`, quote: sentence, confidence: 0.65, command };
    },
  },
  {
    // a problem mentioned in passing — raised as an issue for a person to classify properly.
    test: /\b(boundary|dispute|japanese knotweed|knotweed|subsidence|flying freehold|unregistered|no building regs?|without (planning|building)|damp problem|leak)\b/i,
    build: (sentence) => ({
      kind: 'issue',
      summary: `A possible problem was mentioned: ${sentence.trim().slice(0, 120)}`,
      quote: sentence,
      confidence: 0.6,
      command: { type: 'raise_issue', kind: 'boundary_discrepancy', title: sentence.trim().slice(0, 160), detail: 'Mentioned in a note; classify it properly when you pick it up.', gate: 'none' },
    }),
  },
];

/** What is expected decides which wait it is: the offer, the replies, the pack, the search. */
function expectedKind(sentence: string): IssueKind {
  const s = sentence.toLowerCase();
  if (/\b(offer|mortgage|lender|broker|underwrit)/.test(s)) return 'mortgage_offer_outstanding';
  if (/\bsearch/.test(s)) return 'search_delayed';
  if (/\b(management|freeholder|managing agent|lpe1)/.test(s)) return 'freeholder_info_outstanding';
  if (/\b(repl|enquir|answer|pack|contract|forms?)\b/.test(s)) return 'seller_delay';
  return 'seller_delay';
}

const DATE_RULE: Rule = {
  // "we'd like to exchange on 7 Nov and complete on the 14th of November" — targets for a person to set.
  test: /\b(exchang\w*|complet\w*|move in|moving (in|day|date)|keys)\b/i,
  also: /\d/,
  not: /\b(exchanged|completed) on\b/i,
  build: (sentence) => ({ kind: 'information', summary: sentence.trim().slice(0, 120), quote: sentence, confidence: 0.6 }),
};

/** "I have", "we've now", "we have today": the firm speaking of what it has done. */
const WE_HAVE = String.raw`\b(?:i|we)(?:\s+have|'ve)\s+(?:now\s+|just\s+|today\s+|also\s+|this\s+(?:morning|afternoon)\s+)*`;
/** Sending it with this email: "please find attached", "I enclose". */
const HERE_IS = String.raw`(?:please\s+find|(?:i|we)\s+(?:attach|enclose)|attached\s+(?:is|are|please\s+find)|enclosed\s+(?:is|are|please\s+find)|(?:i|we)\s+(?:am|are)\s+(?:pleased\s+to\s+)?(?:attach|enclos|send)ing)`;
const FIRM_ACT_RULES: Array<{ act: FirmAct; test: RegExp; not?: RegExp; to?: SenderRelation; sides?: string[]; summary: string }> = [
  {
    act: 'searches_ordered',
    test: new RegExp(String.raw`${WE_HAVE}(?:ordered|applied\s+for|submitted|placed|instructed)\b[^.?!]{0,80}\bsearch(?:es)?\b|\bsearch(?:es)?\s+(?:have|has)\s+(?:now\s+|just\s+|today\s+)?been\s+(?:ordered|applied\s+for|submitted|placed)\b`, 'i'),
    not: /\b(fees?|funds|payment|money|cost|invoice|indemnity|personal search)\b/i,
    sides: ['buyer'],
    summary: 'The searches have been ordered',
  },
  {
    act: 'enquiries_raised',
    test: new RegExp(String.raw`(?:${HERE_IS}|${WE_HAVE}(?:raised|sent|set\s+out|attached|enclosed))\b[^.?!]{0,60}\benquiries\b|\b(?:our|my)\s+(?:pre-?contract\s+|additional\s+|further\s+)?enquiries\s+(?:are\s+(?:as\s+follows|below|attached|set\s+out)|as\s+follows)\b|\b(?:we|i)\s+(?:raise|have\s+the\s+following)\s+(?:the\s+following\s+)?(?:pre-?contract\s+|additional\s+|further\s+)?enquir(?:y|ies)\b`, 'i'),
    not: /\b(repl(y|ies|ied)|answer(s|ed)?|response|responded|your enquiries)\b/i,
    to: 'other_side',
    sides: ['buyer'],
    summary: "Enquiries have been raised with the seller's solicitor",
  },
  {
    act: 'contract_pack_sent',
    test: new RegExp(String.raw`(?:${HERE_IS}|${WE_HAVE}(?:sent|issued|attached|enclosed|uploaded))\b[^.?!]{0,60}\b(?:(?:draft\s+)?contract\s+(?:pack|papers|bundle|documentation)|draft\s+contract)\b|\b(?:draft\s+)?contract\s+pack\s+(?:has|have)\s+(?:now\s+)?been\s+(?:sent|issued)\b`, 'i'),
    not: /\b(sign(ed|ature|ing)?|approved|amend(ed|ments)?|engross\w*|return(ed)?|your contract pack)\b/i,
    to: 'other_side',
    sides: ['seller'],
    summary: 'The contract pack has gone to the buyer\'s solicitor',
  },
  {
    act: 'report_on_title_sent',
    test: new RegExp(String.raw`(?:${HERE_IS}|${WE_HAVE}(?:sent|attached|enclosed|prepared\s+and\s+(?:sent|attached)))\b[^.?!]{0,60}\b(?:report\s+on\s+(?:the\s+)?title|title\s+report|report\s+on\s+the\s+property|property\s+report|certificate\s+of\s+title)\b`, 'i'),
    not: /\b(draft of|your report)\b/i,
    to: 'client',
    sides: ['buyer', 'owner'],
    summary: 'The report on title has gone to the client',
  },
  {
    act: 'sdlt_submitted',
    test: new RegExp(String.raw`${WE_HAVE}(?:submitted|filed|lodged|completed\s+and\s+submitted)\b[^.?!]{0,40}\b(?:sdlt|stamp\s+duty)\b|\b(?:sdlt|stamp\s+duty(?:\s+land\s+tax)?)\s+return\s+(?:has\s+(?:now\s+)?been|was)\s+(?:submitted|filed|lodged)\b`, 'i'),
    sides: ['buyer', 'owner'],
    summary: 'The SDLT return has been submitted',
  },
  {
    act: 'ap1_submitted',
    test: new RegExp(String.raw`${WE_HAVE}(?:submitted|lodged|sent|made)\b[^.?!]{0,60}\b(?:ap1|application\s+(?:to|with)\s+(?:hm\s+|the\s+)?land\s+registry|application\s+to\s+register)\b|\b(?:ap1|application\s+to\s+register)\s+(?:has\s+(?:now\s+)?been|was)\s+(?:submitted|lodged)\b`, 'i'),
    not: /\b(official search|os1|oc1|official copies|priority search)\b/i,
    sides: ['buyer', 'owner'],
    summary: 'The application to register has been lodged',
  },
];
/** Not done yet: "once the funds are in I will order the searches", "we are about to send the pack". Narrower than NOT_YET: "if you have any questions" is not. */
const FIRM_NOT_YET = /\b(once|until|not yet|yet to|(?:hope|hoping|aim|plan|expect|ready|going|about|intend|need|want)\s+to|will\s+(?:now\s+)?(?:be\s+)?(?:order|send|rais|submit|lodg|file|issu)\w*|shall\s+(?:order|send|raise|submit|lodge|file|issue)|do you want|would you like|instruct(?:ion)?s?\s+to)\b/i;
const SEARCH_PROVIDER = /\b(InfoTrack|Searchflow|TM\s?Group|Landmark|Groundsure|PSG|Conveyancing Data Services|Search Acumen|Index Property Information|Thames Water|the local authority|the council)\b/i;
const UTRN = /\b(\d{9}[A-Z]{2})\b/;

/**
 * The firm's own steps its email says are done: "I have ordered the searches via InfoTrack", "please find attached our
 * enquiries", "please find our report on title". Only done, never planned ("I will order the searches once..."); a sent
 * email's recipients must be who the step goes to (enquiries to the other side, the report to the client).
 */
export function firmActsIn(sentence: string, sent?: { to: SenderRelation[]; side: string }): NoteActionDraft[] {
  const t = sentence.trim();
  if (FIRM_NOT_YET.test(t) || /\?\s*$/.test(t)) return [];
  const out: NoteActionDraft[] = [];
  for (const r of FIRM_ACT_RULES) {
    if (!r.test.test(t) || r.not?.test(t)) continue;
    if (sent && r.sides && !r.sides.includes(sent.side)) continue;
    if (sent && r.to && !sent.to.includes(r.to)) continue;
    const detail = r.act === 'searches_ordered' ? SEARCH_PROVIDER.exec(t)?.[1] ?? null : null;
    const reference = r.act === 'sdlt_submitted' ? UTRN.exec(t)?.[1] ?? null : null;
    out.push({ kind: 'progress', summary: r.summary, quote: t, confidence: 0.85, command: { type: 'record_firm_act', act: r.act, detail, ...(reference ? { reference } : {}) } });
  }
  return out;
}

export class DeterministicNoteReader {
  readonly name = 'deterministic-note-reader';
  async extract(input: NoteExtractionContext): Promise<NoteActionDraft[]> {
    const sentences = (input.text.match(SENTENCE) ?? []).map((s) => s.trim()).filter((s) => s.length > 8);
    const out: NoteActionDraft[] = [];
    const used = new Set<string>();
    const now = input.now ? new Date(input.now) : new Date();
    for (const sentence of sentences) {
      // "we are away from 10 October until the 20th" — a window, when both ends are there.
      if (/\b(away|on holiday|abroad|out of the country|unavailable|not around|off grid|on leave|out of (the )?office)\b/i.test(sentence)) {
        const ds = datesIn(sentence, now);
        if (ds.length >= 2) {
          const from = ds[0].iso < ds[1].iso ? ds[0].iso : ds[1].iso;
          const until = ds[0].iso < ds[1].iso ? ds[1].iso : ds[0].iso;
          out.push({ kind: 'information', summary: `The client is away ${prettyDate(from)} to ${prettyDate(until)}`, quote: sentence, confidence: 0.7, command: { type: 'record_availability', party: 'client', from, until, note: sentence.trim().slice(0, 200) } });
          used.add(`issue:The client will be unavailable for a period`);
          continue;
        }
        if (ds.length === 1 && /\b(until|till|back on|return\w* on|through)\b/i.test(sentence)) {
          const until = ds[0].iso;
          const from = now.toISOString().slice(0, 10) < until ? now.toISOString().slice(0, 10) : until;
          out.push({ kind: 'information', summary: `The client is away until ${prettyDate(until)}`, quote: sentence, confidence: 0.65, command: { type: 'record_availability', party: 'client', from, until, note: sentence.trim().slice(0, 200) } });
          used.add(`issue:The client will be unavailable for a period`);
          continue;
        }
      }
      if (!DATE_RULE.test.test(sentence) || !DATE_RULE.also!.test(sentence) || DATE_RULE.not!.test(sentence)) continue;
      const dates = targetDatesIn(sentence, now);
      if (!dates) continue;
      out.push({ kind: 'information', summary: `Dates mentioned: ${[dates.targetExchangeDate ? `exchange ${prettyDate(dates.targetExchangeDate)}` : null, dates.targetCompletionDate ? `completion ${prettyDate(dates.targetCompletionDate)}` : null].filter(Boolean).join(', ')}`, quote: sentence, confidence: 0.65, command: { type: 'set_target_dates', ...dates, reason: sentence.trim().slice(0, 200) } });
      used.add(sentence);
    }
    for (const sentence of sentences) {
      for (const r of RULES) {
        if (!r.test.test(sentence)) continue;
        if (r.also && !r.also.test(sentence)) continue;
        if (r.not && r.not.test(sentence)) continue;
        const draft = r.build(sentence);
        const key = `${draft.kind}:${draft.summary}`;
        if (used.has(key)) continue;
        used.add(key);
        out.push(draft);
        break; // one reading per sentence — the most specific rule that fires
      }
    }
    // An email: every question is a line the reply answers; "done" and "send it again" name what the case waits for.
    if (input.kind === 'email') {
      const quoted = new Set(out.map((d) => d.quote.trim()));
      for (const sentence of sentences) {
        const t = sentence.trim();
        // The offer gone: besides the issue, the case itself is marked (the mortgage step reopens and holds exchange).
        if (EXCHANGED.test(t) && !NOT_YET.test(t)) out.push({ kind: 'progress', summary: 'Contracts are exchanged', quote: t, confidence: 0.8, command: { type: 'record_exchange', completionDate: isoDateIn(t) } });
        if (COMPLETED.test(t) && !NOT_YET.test(t)) out.push({ kind: 'progress', summary: 'Completion has taken place', quote: t, confidence: 0.8, command: { type: 'record_completion' } });
        if (OFFER_WITHDRAWN.test(t)) out.push({ kind: 'issue', summary: 'Record mortgage offer withdrawn', quote: t, confidence: 0.8, command: { type: 'record_mortgage_withdrawn', reason: t.slice(0, 300) } });
        // The firm's own email saying it has done one of its own steps (in its case system, or by this email).
        if (input.from?.relation === 'colleague') for (const d of firmActsIn(t, input.sent)) if (!out.some((o) => o.command?.type === 'record_firm_act' && o.command.act === (d.command as { act: FirmAct }).act)) out.push(d);
        const wait = waitIn(t, input.waits ?? []);
        if (wait && RESEND.test(t) && RESENDABLE.includes(wait.waitKey as WaitKey)) {
          out.push({ kind: 'resend', summary: `Send the client ${wait.label.replace(/^your /, 'their ')} again`, quote: t, confidence: 0.8, command: { type: 'resend_to_client', waitKey: wait.waitKey as WaitKey, subject: wait.subject } });
          quoted.add(t);
        } else if (wait && PROGRESS.test(t) && !/\?\s*$/.test(t)) {
          out.push({ kind: 'progress', summary: `The client says ${wait.label.replace(/^your /, 'their ')} is done or on its way`, quote: t, confidence: 0.75, command: { type: 'record_client_progress', waitKey: wait.waitKey as WaitKey, subject: wait.subject, claim: t.slice(0, 200), expectBy: null } });
          quoted.add(t);
        } else if (documentAsked(t) && !quoted.has(t)) {
          // "Can you send over the searches?", "can't find my report on title, can you send it": a document on the file, sent back attached to the reply.
          out.push(documentAsked(t)!);
          quoted.add(t);
        } else if (/\?\s*$/.test(t) && !quoted.has(t)) {
          out.push({ kind: 'question', summary: `${input.from && input.from.relation !== 'client' ? RELATION_LABEL[input.from.relation].replace(/^./, (x) => x.toUpperCase()) : 'The client'} asks: ${t.slice(0, 120)}`, quote: t, confidence: 0.9, command: null });
          quoted.add(t);
        }
      }
    }
    return out;
  }
}

const sameWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * What the AI's reading left out and a rule is sure of: a question with no line (every question gets an answer), an absence
 * with its dates, and dates named for exchange or completion. Nothing else the rules guess at is added to it.
 */
export async function missedByAi(input: NoteExtractionContext, read: NoteActionDraft[]): Promise<NoteActionDraft[]> {
  const quotes = read.map((d) => sameWords(d.quote)).filter(Boolean), has = (...t: string[]) => read.some((d) => d.command && t.includes(d.command.type));
  return (await new DeterministicNoteReader().extract(input)).filter((d) => {
    if (d.kind === 'question' && !d.command) { const q = sameWords(d.quote); return !read.some((r) => r.kind === 'question' && (q.includes(sameWords(r.quote)) || sameWords(r.quote).includes(q))) && !quotes.some((x) => x === q); }
    if (d.command?.type === 'record_availability') return !has('record_availability');
    if (d.command?.type === 'set_target_dates') return !has('set_target_dates', 'confirm_with_client') && !read.some((r) => r.command && 'subject' in r.command && r.command.subject === 'completion_date');
    return false;
  });
}

/** "Can you send over the searches", "could I have a copy of the TA10", "please forward my survey": the document named. */
const FILE_ASK = /\b(?:send|forward|email|resend|re-send|attach)(?:\s+(?:me|us|over|through|on|across))*\s+(?:(?:a\s+)?cop(?:y|ies)\s+of\s+)?((?:the|my|our)\s+[a-z0-9' -]{2,40}?)(?=[?.!,]|\s+(?:again|please|over|through|as|to|when|if|so)\b|$)|\b(?:have|get)\s+a\s+copy\s+of\s+((?:the|my|our)\s+[a-z0-9' -]{2,40}?)(?=[?.!,]|$)/i;
/** "Can you just attach it", "the link won't open", "I never got the code": the client wants files as attachments. */
const ATTACH_PREF = /\b(just attach|attach (it|them|the \w+)( to (the|an|your) email)?|as an? attachments?|send (it|them) as attachments?|prefer attachments|(can'?t|cannot|can not|couldn'?t|unable to|won'?t let me) (open|use|access|get into) (the|your|that) (secure )?link|(the |your )?(secure )?link (doesn'?t|does not|won'?t|isn'?t|is not) (work|working|open|opening)|(never|didn'?t|did not|haven'?t|have not) (get|got|receive|received) (the|a|any) code|no code (came|arrived))\b/i;
/** The client asking for files as attachments, as the line that sets it (this reply's files go attached too); null if they do not. */
export function attachmentPreference(text: string): NoteActionDraft | null {
  const t = (text.match(SENTENCE) ?? [text]).map((x) => x.trim()).find((x) => ATTACH_PREF.test(x));
  return t ? { kind: 'client_decision', summary: 'Client asks for files as attachments instead of a secure link', quote: t, confidence: 0.8, command: { type: 'set_file_delivery', mode: 'attachments' } } : null;
}
/** A sentence asking for a copy of a document on the file, as the line that sends it (attached to the reply); null if it does not. */
export function documentAsked(t: string): NoteActionDraft | null {
  // "I attach my council tax bill" brings one; it does not ask for one.
  if (/\b(i|we)('m| am|'re| are|'ve| have)?\s+(just\s+|now\s+|also\s+)?(attach(ed|ing)?|enclos(e|ed|ing)|send(ing)?|sent|forward(ed|ing)?)\b/i.test(t)) return null;
  const hit = FILE_ASK.exec(t) ?? LOST_FILE.exec(t);
  if (!hit) return null;
  const what = (hit[1] ?? hit[2]).replace(/\s+(again|please|over|through)$/i, '').trim();
  // "Resend the ID link", "the forms": a request we send again, not a file on the case.
  if (/\b(link|form|code)s?\b/i.test(what)) return null;
  return { kind: 'resend', summary: `The client asks for a copy of ${what}`, quote: t, confidence: 0.8, command: { type: 'send_file_copy', what } };
}
/** Every document an email asks for, sentence by sentence: read by rule as well as by the AI, so a request is never lost to a reading that missed it. */
export function documentRequests(text: string): NoteActionDraft[] {
  return (text.match(SENTENCE) ?? []).map((x) => x.trim()).filter((x) => x.length > 8).map(documentAsked).filter((x): x is NoteActionDraft => !!x);
}
/** "Can't find my report on title, do you mind sending it over": the lost document, when they ask for it. */
const LOST_FILE = /\b(?:can'?t|cannot|can not|couldn'?t)\s+(?:find|locate|see)\s+((?:the|my|our)\s+[a-z0-9' -]{2,40}?)(?=\s*(?:[?.!,;]|\b(?:do|could|can|would|please|anywhere|in my|in the)\b)).*\b(?:send|sending|forward|resend|email)\b/i;
/** "Can you resend…", "I've lost the link", "send the forms again". */
const RESEND = /\b(re-?send|send (it|them|that|those|me|us)?\s*(\w+\s){0,4}again|lost (the|my|our)|can'?t find (the|my|our)|(link|form)s? (has|have)? ?(expired|stopped working|doesn'?t work))\b/i;
/** "I've posted it", "the deposit went today", "uploaded my ID". */
const PROGRESS = /\b((i|we)('ve| have)?\s+(just\s+|now\s+|already\s+)?(sent|posted|signed|paid|transferred|uploaded|returned|filled( it| them)? in|completed|done|booked)|(has|have) (been )?(sent|posted|signed|paid|transferred|uploaded|returned|completed|booked)|went (today|yesterday|this morning)|is on its way|are on (their|the) way|in the post)\b/i;
/** Which open wait a sentence is about, by its words. */
function waitIn(sentence: string, waits: Array<{ waitKey: string; subject: string; label: string }>): { waitKey: string; subject: string; label: string } | null {
  const WORDS: Record<string, RegExp> = {
    id_check: /\b(id|identity|passport|driving licen[cs]e|id check|verification)\b/i,
    proof_of_funds: /\b(proof of funds|source of funds|bank statements?|funds form)\b/i,
    property_forms: /\b(property (information )?forms?|ta\s?6|ta\s?7|ta\s?10|fittings|forms)\b/i,
    signed_documents: /\b(sign(ed|ing)?|contract|transfer|tr1|mortgage deed|deed|signing pack)\b/i,
    deposit: /\b(deposit)\b/i,
    funds: /\b(balance|completion (money|funds)|the rest of the money)\b/i,
    insurance: /\b(insurance)\b/i,
    mortgage_offer: /\b(mortgage offer|offer)\b/i,
    survey: /\b(survey)\b/i,
  };
  for (const w of waits) if (WORDS[w.waitKey]?.test(sentence)) return w;
  return null;
}

// ───────────────────────────── acknowledgements (no reply needed) ─────────────────────────────

/** Words a pure acknowledgement is made of. No word that can be an answer ("ok", "yes", "fine", "sure"): those go to a person. */
const ACK_WORDS = new Set([
  'thanks', 'thank', 'thankyou', 'thx', 'ty', 'ta', 'cheers', 'many', 'much', 'very', 'so', 'lots', 'again', 'you', 'all', 'for', 'the', 'your', 'this', 'that', 'it',
  'received', 'noted', 'got', 'will', 'do', 'appreciated', 'appreciate', 'grateful', 'great', 'brilliant', 'lovely', 'perfect', 'excellent', 'wonderful', 'fab', 'fantastic', 'super', 'amazing', 'awesome', 'nice', 'kind', 'kindly', 'help', 'update', 'info', 'information', 'email', 'message', 'letting', 'me', 'us', 'know',
  'hi', 'hello', 'hey', 'dear', 'morning', 'afternoon', 'evening', 'good',
  'regards', 'best', 'wishes', 'warm', 'speak', 'soon', 'have', 'a', 'day', 'weekend', 'and', 'with', 'x', 'xx', 'xxx',
]);

/**
 * Whether an email is only an acknowledgement ("Will do, cheers", "Thanks, received"), so nobody needs to
 * reply. Deliberately strict: every word must be one of ACK_WORDS once the greeting, the sender's own
 * name and the sign-off are set aside; no question, no number, no "but"/"not", nothing attached, and short.
 * Anything it cannot be sure of is not an acknowledgement, and goes to a person.
 */
export function isAcknowledgement(text: string, senderName?: string | null, attachments = 0): boolean {
  if (attachments > 0) return false;
  const raw = text.replace(/^(sent from my .*|get outlook for .*)$/gim, '').trim();
  if (!raw || raw.length > 160) return false;
  if (/[?£$€\d]/.test(raw)) return false;
  const name = new Set((senderName ?? '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1));
  const words = raw.toLowerCase().replace(/\b(no problems?|no worries)\b/g, ' ').replace(/[’']/g, '').split(/[^a-z]+/).filter(Boolean).filter((w) => !name.has(w));
  if (!words.length || words.length > 15) return false;
  if (!words.some((w) => /^(thanks|thank|thankyou|thx|ty|ta|cheers|received|noted|appreciated|grateful|will)$/.test(w))) return false;
  if (words.includes('will') && !/\bwill do\b/.test(words.join(' '))) return false;
  return words.every((w) => ACK_WORDS.has(w));
}
