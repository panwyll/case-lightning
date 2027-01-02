/**
 * The personal work list: DO · WAITING · CHASE · ESCALATE (docs/caseload-ux.md §4).
 *
 * Four buckets, no new concepts to learn:
 *   DO       — this person has to act now.
 *   WAITING  — someone else has to act, but we still own it. Every item carries who we
 *              are waiting for, when we asked, their normal turnaround, and the countdown
 *              to the next chase, so "in their court" never means "out of sight".
 *   CHASE    — a WAITING item whose timer has expired. Nobody has to remember: the clock
 *              moves it here, and the engine's tick sends the chase (or asks first, in
 *              shadow mode).
 *   ESCALATE — chasing has failed, or a date we owe is close enough to threaten the
 *              transaction. Writing again is no longer the answer: a person picks up the
 *              phone, or takes the client's instructions.
 *
 * The cycle is DO → sent → WAITING → countdown → CHASE → sent → WAITING → … → ESCALATE,
 * which is exactly what sla.ts already computes; this module presents it per person.
 *
 * Two owners, deliberately distinct:
 *   actionOwner         — who is expected to do the thing (may be outside the firm).
 *   responsibilityOwner — the fee-earner accountable for it happening. Never null.
 */
import { lenderAwaited, lenderSaid } from '../../issue-form';
import { inSentence, lenderReportText } from './lender-report';
import { currentDetail } from './waiting-message';
import type { Pill, PillParty } from '@/lib/pills';
import { thirdPartyOf } from './id-request';
import { noteDecisionGroups } from './note-topics';
import { isUserActor, issueInHand, signedLabel } from './types';
import { amlHoldActive } from './people';
import { acknowledgementTitle, emailChip, noteTaskTitle, nothingToActTitle, replyTitle } from './notes';
import { profileOf, otherSolicitor } from './transactions';
import { DEFAULT_SLA, dueActions, type SlaConfig } from './sla';
import { ISSUE_KIND_SPEC } from './issues';
import { nextActions } from './graph';
import { caseHealth, summariseHealth, type HealthBand, type HealthSummary } from './health';
import { dueSteps } from './due';
import { escalationTarget, escalationTitle } from './escalation';
import { sendPlan } from './send-preview';
import { ENGINE_ACTION_LABEL, ENGINE_ACTION_SUBJECTS, openIssues, openWaits, pendingDecisions, unaskedWaits, waitFromBefore, waitUnasked, surfacedDecisions, type MatterState, type LevelConfig, type DecisionState } from './types';
import { EW_CALENDAR, addWorkingDays, workingDaysBetween, type WorkingCalendar } from './working-days';
import { requestOf, tickForRow, tickedWaits } from './case-system-steps';
import { bare, chaseTitle, clearedThing, enquiryName, enquiryTitle } from './proposal-words';
import { readableIssueTitle } from './findings';
import { count } from '../../plural';

export type Bucket = 'do' | 'waiting' | 'escalate';
export type ActionOwner = 'conveyancer' | 'client' | 'seller_side' | 'lender' | 'third_party' | 'mlro' | 'hmlr' | 'search_provider' | 'id_provider' | 'linked_case';

/** Who a failed send was for, as the case's contacts record them (from the task's title). */
function addressFor(title: string): { role: string; who: string } | null {
  const t = title.toLowerCase();
  // Whoever they act for: the seller, the buyer, the landlord, the neighbour.
  const sol = t.match(/the [a-z ]{3,24}'s solicitor/);
  if (/solicitor/.test(t)) return { role: 'OTHER_SIDE', who: sol?.[0] ?? "the other side's solicitor" };
  if (/family|personal representative/.test(t)) return { role: 'FAMILY', who: "the client's family" };
  if (/lender being paid off/.test(t)) return { role: 'EXISTING_LENDER', who: 'the lender being paid off' };
  if (/broker/.test(t)) return { role: 'BROKER', who: 'the mortgage broker' };
  if (/lender/.test(t)) return { role: 'LENDER', who: 'the lender' };
  if (/managing agent|landlord/.test(t)) return { role: 'MANAGING_AGENT', who: 'the managing agent' };
  if (/estate agent|agent/.test(t)) return { role: 'AGENT', who: 'the estate agent' };
  if (/client/.test(t)) return { role: 'CLIENT', who: 'the client' };
  return null;
}

export interface WorkItem {
  /** Whose list it is on: the person it was escalated to, else the case's handler (set by my-work.ts). */
  ownerId?: string | null;
  /** Emails about this issue still to deal with (newest first): opened from the issue's row, not listed again. */
  emails?: string[];
  /** A send that failed for want of an address: whose, so the task can take it. */
  needsAddress?: { role: string; who: string } | null;
  id: string;
  bucket: Bucket;
  matterId: string;
  matterRef: string | null;
  propertyAddress: string | null;
  /** The firm's clients on the matter. */
  clients: string[];
  /** What has to happen, in a conveyancer's words. */
  what: string;
  /** Why it matters — what it unblocks, or what it holds up. */
  unblocks: string | null;
  actionOwner: ActionOwner;
  /** The fee-earner accountable. Falls back to the matter's handler. */
  responsibilityOwner: string | null;
  urgency: HealthBand;
  /** The case's own colour (set on the Tasks list). */
  caseBand?: HealthBand;
  workstream: string | null;
  /** WAITING / CHASE: when we asked. */
  since: string | null;
  /** WAITING: who asked — a person's id, or system / ai / external. */
  openedBy?: string | null;
  /** WAITING: outstanding when the case was taken on; nothing has been sent from here yet. */
  fromBefore?: boolean;
  /** WAITING: the log position of the event that opened it (to look the opener up when the stored state predates `openedBy`). */
  openedBySeq?: number;
  sinceWorkingDays: number | null;
  /** WAITING: their normal turnaround, in working days. */
  slaWorkingDays: number | null;
  /** WAITING: working days until the next chase goes out. Negative = due now (CHASE). */
  chaseInWorkingDays: number | null;
  /** How many chases have already gone. */
  chasesSent: number;
  /** CHASE: automatic (the tick sends it) or waiting on a person (shadow mode). */
  mode: 'automatic' | 'needs_approval' | null;
  /** CHASE: working days until this escalates to a person. */
  escalatesInWorkingDays: number | null;
  escalated: boolean;
  /** WAITING: the date we expect them by — the SLA from when we asked, or the chase cadence from the last chase. */
  dueBy: string | null;
  /** WAITING: the clock has run out; the next sweep sends the chase. Nobody has to do anything. */
  chaseDue: boolean;
  /** The kind of thing it is (a decision kind, `proposal:<what it would send>`, or issue / wait). */
  kind?: string;
  /** A locked file's task: the document its password opens. */
  documentId?: string | null;
  /** The firm has ticked this step in its own case system: its task there, and when. */
  ticked?: { source: string; task: string; at: string } | null;
  /** The chip on the list, in words. */
  chip?: Pill;
  /** An issue's severity: colours its chip red / amber / green and sets its urgency. */
  severity?: 'info' | 'warning' | 'critical';
  /** A send that carries a form or a document: the row opens a preview of exactly what goes before Send (send-preview.ts). */
  preview?: boolean;
  /** Where to go: the decision, the issue, the wait or just the case. */
  ref: { type: 'decision' | 'issue' | 'wait' | 'requirement' | 'step' | 'client' | 'case' | 'linked'; id: string };
}

export interface MatterWork {
  matterId: string;
  band: HealthBand;
  /** The health line, so a caller can say WHY a matter is on the list without recomputing. */
  health: HealthSummary;
  items: WorkItem[];
}

const PARTY: Record<string, ActionOwner> = {
  seller_solicitor: 'seller_side', search_provider: 'search_provider', lender: 'lender',
  client: 'client', id_provider: 'id_provider', hmlr: 'hmlr',
};
export const OWNER_LABEL: Record<ActionOwner, string> = {
  conveyancer: 'Us', client: 'The client', seller_side: "The other side's solicitor", lender: 'The lender',
  third_party: 'A third party', mlro: 'The MLRO', hmlr: 'HM Land Registry', search_provider: 'The search provider', id_provider: 'The ID provider', linked_case: 'Our linked case',
};
const DECISION_LABEL: Record<string, string> = {
  id_check: 'the ID/AML result', search: 'the search result', enquiry: 'the reply to our enquiry', mortgage: 'the mortgage offer',
  title: 'the title', report_on_title: 'the report on title', contract: 'the contract', escalation: 'the escalation', requisition: "HM Land Registry's requisition",
  proof_of_funds: 'the source of funds', management_pack: 'the management pack', auto_clear: 'a document that passed the checks', note_actions: 'what to record from a note', bank_details: 'the bank details', lease: 'the lease', proposal: 'a message',
};
/** What we are waiting for them to do, as the second half of "waiting on X to …". */
const SEARCH_NAME: Record<string, string> = { LLC1: 'LLC1', CON29: 'CON29', DRAINAGE_WATER: 'drainage and water', ENVIRONMENTAL: 'environmental', CHANCEL: 'chancel', MINING: 'coal mining', FLOOD: 'flood risk', HIGHWAYS: 'highways', PLANNING: 'planning history' };
const WAIT_ACTION: Record<string, (subject: string, s?: MatterState) => string> = {
  search: (sub) => `return the ${sub ? `${SEARCH_NAME[sub] ?? sub.toLowerCase().replace(/_/g, ' ')} ` : ''}search`, enquiry: (sub, s) => `reply to ${sub ? enquiryName(sub, s) : 'our enquiries'}`, id_check: () => 'return the ID/AML result',
  funds: (sub) => ({ client: 'send the balance of the completion money', lender: 'release the mortgage advance', isa_provider: 'pay the ISA money', buyer_solicitor: 'send the completion money' } as Record<string, string>)[sub] ?? 'send the completion money', registration: () => 'complete the registration', proof_of_funds: () => 'complete the proof-of-funds form',
  management_pack: () => 'send the management pack', property_forms: () => 'return the property forms', redemption: () => 'send the redemption statement',
  lender_consent: () => 'give their consent', discharge: (sub, s) => { const c = sub ? (s?.otherCharges ?? []).find((x) => x.id === sub) : null; return c ? `confirm the charge to ${c.chargee} is discharged` : 'confirm the mortgage is discharged'; }, seller_discharge: () => "send the discharge of the seller's mortgage (DS1)", transfer_deed: () => 'send the dated transfer (TR1)', completion_information: () => 'answer the completion questions (TA13)', retention_release: () => 'release the retention', contract_pack: () => 'send the draft contract pack and official copies',
  // What the client owes us, in words (never the wait's own key).
  deposit: () => 'send the deposit', terms: () => 'agree our terms', insurance: () => 'send the buildings insurance schedule', signed_documents: () => 'return the signed documents',
  mortgage_offer: () => 'tell us when the mortgage offer is issued', survey: () => 'say whether they are having a survey', balance: () => 'send the balance of the completion money',
  client_decision: (sub) => CLIENT_DECISION_WAIT[sub] ?? `give their instruction${sub ? ` on ${sub.replace(/_/g, ' ')}` : ''}`,
};
/** What the client owes, by the graph's blocker id, as the second half of "waiting on the client to …". */
const CLIENT_OWES: Record<string, string> = { balance: 'send the balance of the completion money', ownership_basis: 'say how they will own the property', exchange_authority: 'authorise exchange', deposit: 'send the deposit' };
const CLIENT_DECISION_WAIT: Record<string, string> = {
  exchange_authority: 'authorise exchange', physical_condition: 'say how they want to go ahead after the survey', further_investigation: 'decide on the further investigation',
  accept_risk: 'say whether they accept the risk', accept_terms: 'accept the terms', completion_date: 'agree the completion date', ownership_basis: 'say how they will own the property',
};
/** "Client to answer query Q4 sent: …" → "answer query Q4"; "Take the client's instruction: X has not been recorded" → "give their instruction on X". */
export function clientAction(what: string): string {
  const q = what.match(/^Client to answer (query \S+)/i);
  if (q) return `answer ${q[1]}`;
  if (/instruction to exchange/i.test(what)) return 'authorise exchange';
  const i = what.match(/^Take the client's instruction:\s*(.+?)(?: has not been recorded)?$/i);
  if (i) {
    const t = i[1].replace(/^the client's instruction to /i, '').trim();
    // "the client has not sent the policy schedule" → "send the policy schedule"
    const owed = t.match(/^the clients? (?:has|have) not (sent|returned|given|signed|paid) (.+)$/i);
    if (owed) return `${({ sent: 'send', returned: 'return', given: 'give', signed: 'sign', paid: 'pay' } as Record<string, string>)[owed[1].toLowerCase()]} ${owed[2]}`;
    return `give their instruction on ${t}`;
  }
  return what.charAt(0).toLowerCase() + what.slice(1);
}
/**
 * "Still waiting for the CON29 search result since 24 August 2026 — no response after 16 working days; chased once (last …)."
 * → "The CON29 search result: nothing in 16 working days, chased once". Older wording ("Still waiting on enquiry E2 since
 * 2026-08-24 …; chased 1×") reads the same way, its key said in words.
 */
export function escalationLine(text: string, s?: MatterState): string {
  const m = text.match(/^Still waiting (?:on|for) (.+?) since (?:\d{1,2} [A-Z][a-z]+ \d{4}|\S+?)(?: —|:) no response after (\d+) working days(?:; chased (\d+×|once|twice|\d+ times))?/i);
  if (!m) return text;
  const old = /^([a-z]+[ _][a-z_]+|[a-z_]+)(?: (\S+))?$/.exec(m[1]);
  const what = old && WAIT_WHAT[old[1].replace(/ /g, '_')] ? (old[1].replace(/ /g, '_') === 'enquiry' && old[2] ? `The reply to ${enquiryName(old[2], s)}` : `${WAIT_WHAT[old[1].replace(/ /g, '_')]}${old[2] && old[1] === 'search' ? ` (${SEARCH_NAME[old[2]] ?? old[2]})` : ''}`) : m[1].replace(/_/g, ' ').replace(/\bid check\b/i, 'ID check');
  const n = m[3] ? (/^\d+×$/.test(m[3]) ? Number(m[3].slice(0, -1)) : m[3] === 'once' ? 1 : m[3] === 'twice' ? 2 : Number(m[3].split(' ')[0])) : 0;
  const chased = n ? `, chased ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}` : '';
  return `${what.charAt(0).toUpperCase()}${what.slice(1)}: nothing in ${count(Number(m[2]), 'working day')}${chased}`;
}
export const waitAction = (key: string, subject: string, s?: MatterState): string => (WAIT_ACTION[key] ? WAIT_ACTION[key](subject, s) : `${key.replace(/_/g, ' ')}${subject ? `: ${subject.replace(/_/g, ' ')}` : ''}`);
/** Whose bank details a verification is for, in words. */
const BANK_WHOSE: Record<string, string> = { lender: 'lender', seller_solicitor: "seller's solicitor", buyer_solicitor: "buyer's solicitor", firm_client_account: 'our client account', client: 'client', estate_agent: 'estate agent', hmrc: 'HMRC' };
const BANK_WHO: Record<string, string> = { lender: 'the lender', seller_solicitor: "the seller's solicitor", buyer_solicitor: "the buyer's solicitor", firm_client_account: 'or from our client account', client: 'the client', estate_agent: 'the estate agent', hmrc: 'HMRC' };
const bankPayee = (s: MatterState, subject: string | null | undefined): string => {
  const rec = subject ? (s.bankDetails as Record<string, { payeeKind: string } | undefined>)[subject] : undefined;
  return rec?.payeeKind ?? Object.values(s.bankDetails as Record<string, { payeeKind: string; status: string }>).find((b) => b.status === 'unverified')?.payeeKind ?? '';
};
const WAIT_WHAT: Record<string, string> = {
  search: 'Search result', enquiry: 'Reply to enquiry', id_check: 'ID/AML result', funds: 'Completion funds',
  registration: 'HMLR registration', proof_of_funds: 'Proof of funds from the client', management_pack: 'Management pack',
  property_forms: 'Property forms from the client', redemption: 'Redemption statement', lender_consent: "Lender's consent", discharge: 'Discharge (DS1 / e-DS1)',
};

export interface WorkContext {
  matterRef?: string | null;
  propertyAddress?: string | null;
  /** The parties as the matter row holds them; the firm's own side is the client. */
  buyers?: string[];
  sellers?: string[];
  /** The fee-earner the matter is assigned to. */
  assignedTo?: string | null;
  /** Kept for callers; every pending decision surfaces now. */
  levels?: LevelConfig | null;
}

const wd = (iso: string, now: Date, cal: WorkingCalendar) => workingDaysBetween(new Date(iso), now, cal);

/**
 * One matter's work, split into the three buckets. Pure in (state, now, ctx).
 * A closed or abandoned matter produces nothing — there is nothing left to do on it.
 */
const subjectLabel = (action: string, subject: string): string => ENGINE_ACTION_SUBJECTS[action as keyof typeof ENGINE_ACTION_SUBJECTS]?.find((s) => s.key === subject)?.label ?? subject.replace(/_/g, ' ');

/** What a first request asks for, as its task says it. */
const REQUEST_TITLE: Record<string, string> = {
  request_contract_pack: 'Draft contract pack', request_management_pack: 'Management pack (LPE1)', request_redemption_statement: 'Redemption statement',
  request_lender_consent: 'Consent', request_signed_transfer: 'Dated transfer (TR1)', request_completion_information: 'Completion information (TA13)', request_discharge: 'Mortgage discharge', exchanged_agent: 'Exchanged: tell the agent', completed_agent: 'Completed: tell the agent',
  enquiries_to_seller_solicitor: 'Our enquiries',
};
/** What a standard client update is about, in the words of its subject line. */
const UPDATE_TITLE: Record<string, string> = { searches_ordered: 'Searches ordered', searches_all_back: 'All searches received', search_back_all_clear: 'Search received, clear', search_back_under_review: 'Search received, under review', enquiries_raised: 'Enquiries raised', mortgage_offer_checked: 'Mortgage offer checked', report_on_title_sent: 'Report on title sent', exchanged: 'Contracts exchanged', completed: 'Completion', registration_complete: 'Registration complete', chase_update: 'Chaser sent', access_conditions: 'Specialist access', file_password: 'File password' };
/** A review's chip is the kind of work it is (the title says which document): signing off a document, verifying details, answering a requisition. */
const DECISION_CHIP: Record<string, Pill> = { search: 'Document Sign-Off', enquiry: 'Document Sign-Off', mortgage: 'Document Sign-Off', title: 'Document Sign-Off', id_check: 'Document Sign-Off', proof_of_funds: 'Document Sign-Off', report_on_title: 'Document Sign-Off', contract: 'Document Sign-Off', management_pack: 'Document Sign-Off', lease: 'Document Sign-Off', bank_details: 'Verify Details', requisition: 'Answer Requisition', escalation: 'Escalation', auto_clear: 'Document Sign-Off', note_actions: 'Apply Note' };

/** Who a message is for, as a chip starts ("Client", "Seller's Solicitor") and as a sentence says it ("the client", "the seller's solicitor"). */
const MSG_PARTY: Record<string, { chip: PillParty; the: string }> = {
  family: { chip: 'Client', the: "the client's family" },
  client: { chip: 'Client', the: 'the client' }, seller_solicitor: { chip: 'Solicitor', the: "the seller's solicitor" }, buyer_solicitor: { chip: 'Solicitor', the: "the buyer's solicitor" },
  lender: { chip: 'Lender', the: 'the lender' }, broker: { chip: 'Broker', the: 'the mortgage broker' }, estate_agent: { chip: 'Agent', the: 'the estate agent' }, managing_agent: { chip: 'Third Party', the: 'the managing agent' }, search_provider: { chip: 'Third Party', the: 'the search provider' }, hmlr: { chip: 'Third Party', the: 'HM Land Registry' }, other_side: { chip: 'Solicitor', the: 'the other side' },
};
const partyOf = (role: unknown) => MSG_PARTY[String(role ?? 'client')] ?? { chip: 'Third Party', the: 'the other side' };
/** Client messages that ask them to do something (a Client Request); the rest of a client's messages are updates. */
const CLIENT_REQUESTS = new Set(['id_check_request', 'proof_of_funds_request', 'proof_of_funds_followup', 'deposit_request', 'property_forms_request', 'exchange_authority_request', 'balance_request', 'ownership_basis_request', 'buildings_insurance_request', 'terms_request', 'request_survey_report', 'mortgage_change_query']);
/** A due step's chip: whose it is, and what kind of thing. */
/** Who sorts an issue out when it is not us: the chip says who we are chasing. */
const WHO_FIXES: Record<string, PillParty> = { seller_side: 'Solicitor', client: 'Client', lender: 'Lender', third_party: 'Third Party' };

/** A due step's chip is the kind of work (the title says what exactly); files going out are "Send <who> Documents". */
export const DUE_CHIP: Record<string, Pill> = {
  signed_contract_out: 'Send Solicitor Documents', transfer_out: 'Send Solicitor Documents', lender_submission: 'Send Lender Documents', advance_return: 'Return Money',
  deposit_again: 'Client Request', official_copies: 'Upload Documents', proof_of_funds_request: 'Client Request', proof_of_funds_followup: 'Client Request', tax_questions: 'Client Request', report_on_title_redraft: 'Draft Document', report_on_title_send: 'Send Client Documents', contract_pack: 'Send Solicitor Documents', management_pack_sale: 'Third Party Request',
  contract_approved_sale: 'Record Outcome', contract_approve: 'Document Sign-Off', buyer_enquiries: 'Reply To Enquiries', exchange: 'Exchange Contracts', completion_statement: 'Send Client Documents',
  funds_cleared: 'Record Receipt', refund: 'Return Money', client_terms: 'Client Request', abortive_bill: 'Record Outcome', held_money: 'Record Outcome', destroy_records: 'Destroy Records', shortfall_request: 'Request Funds',
  completion_information_reply: 'Send Solicitor Documents', deposit_in: 'Record Receipt', final_bill: 'Send Client Documents', draft_contract: 'Draft Document', lender_panel: 'Record Outcome', lender_chase: 'Send Lender Documents', completion_payment_sent: 'Record Outcome', register_check: 'Record Outcome', requisition_extend: 'Record Outcome', sdlt_facts: 'Record Outcome', cgt_facts: 'Record Outcome', longstop_date: 'Record Outcome', auction_result: 'Record Outcome', completion_notice: 'Record Outcome', charge_statement: 'Record Receipt', charge_redeemed: 'Record Outcome', undertaking: 'Send Solicitor Documents', draft_transfer: 'Send Solicitor Documents', transfer_approve: 'Document Sign-Off', deposit_payment: 'Authorise Payment', block_insurance: 'Document Sign-Off', undertaking_discharge: 'Send Solicitor Documents',
  certificate_of_title: 'Send Lender Documents', bankruptcy_search: 'Run Search', priority_search: 'Run Search', bankruptcy_search_result: 'Record Outcome', priority_search_result: 'Record Outcome', lender_instructions: 'Upload Documents', trust_deed: 'Draft Document', funds_request: 'Request Funds', completion_monies: 'Record Receipt', consideration: 'Record Receipt',
  confirm_placement: 'Record Outcome', completion_payment: 'Authorise Payment', redemption_payment: 'Authorise Payment', completion: 'Confirm Completion', balance_to_client: 'Authorise Payment', death_close: 'Close Case', agent_commission: 'Authorise Payment', sdlt_payment: 'Authorise Payment', mortgage_redeemed: 'Record Outcome',
  arrived: 'Record Receipt', sdlt: 'File Return', ap1: 'Submit Application', notice_of_assignment: 'Send Third Party Documents', close_file: 'Close File',
};
/** "your proof of funds form" → "proof-of-funds form": what an acknowledgement is for, without the letter's own pronoun. */
const ackThing = (what: unknown): string => String(what ?? 'what they sent').replace(/^(your|the|their|our)\s+/i, '').replace(/\bproof of funds\b/i, 'proof-of-funds');

/** The chip for a proposal: "<who> <kind>" — Client Acknowledgement, Seller's Solicitor Chaser, Lender Request, Client Update. */
/** The engine names the other side's solicitor 'seller_solicitor' whichever side we act for: acting for the seller, that is the buyer's. */
const roleOnSide = (role: unknown, side: string | null | undefined): unknown => (side === 'seller' && role === 'seller_solicitor' ? 'buyer_solicitor' : role);
export function proposalChip(action: string, det: Record<string, unknown>, side?: string | null): Pill {
  const who = partyOf(roleOnSide(det.recipientRole ?? (action === 'client_update' ? 'client' : null), side)).chip;
  if (action === 'acknowledgement') return `${who} Acknowledgement`;
  if (action === 'search_order') return 'Search Order';
  if (action === 'enquiry_draft') return 'Raise Enquiries';
  // A letter written for an event (a death): a letter, not a routine update or a chase.
  if (det.letter) return `${action === 'counterparty_update' ? (det.to === 'estate_agent' ? 'Agent' : 'Solicitor') : who} Letter`;
  if (action === 'counterparty_update') return det.to === 'estate_agent' ? 'Agent Update' : 'Solicitor Update';
  // A report to the lender, or a message a person wrote: a letter, never a chaser.
  if (action === 'chase' && det.kind === 'party_message') return `${who} Letter`;
  if (action === 'chase' && det.kind === 'request') return det.template === 'exchanged_agent' || det.template === 'completed_agent' ? 'Agent Update' : `${who} Request`;
  if (action === 'chase') return `${who} Chaser`;
  if (action === 'client_update') {
    const k = String(det.kind ?? det.template ?? '');
    // Files going to them: the pack to sign, a copy of a document, the completion statement.
    if (k === 'signing_pack' || k === 'file_copy' || k === 'completion_statement') return 'Send Client Documents';
    if (CLIENT_REQUESTS.has(k)) return 'Client Request';
    if (k === 'survey_advice') return 'Client Advice';
    return 'Client Update';
  }
  return 'Apply Note';
}

/** What kind of task a decision is, for the chip on a list: a proposal by what it would send or do, anything else by what arrived. */
export function decisionTask(s: MatterState, d: DecisionState): { kind: string; chip: Pill } {
  if (d.kind === 'proposal') {
    const pr = s.proposals[d.eventId];
    const det = (pr?.detail ?? {}) as Record<string, unknown>;
    const sub = pr?.action === 'client_update' && typeof det.kind === 'string' ? det.kind : pr?.action ?? 'proposal';
    // The chip is who and what kind ("Client Acknowledgement", "Lender Request"); the title says exactly what.
    // A donor's or an attorney's ID check goes to them, not the client.
    const chip = typeof det.party === 'string' && thirdPartyOf(s, det.party) ? (pr?.action === 'chase' && det.kind !== 'request' ? 'Third Party Chaser' : 'Third Party Request') : proposalChip(pr?.action ?? 'proposal', det, profileOf(s.transactionType).side);
    return { kind: `proposal:${sub}`, chip };
  }
  // A timer's: a date of ours, an issue to move, or someone late.
  if (d.kind === 'escalation' && !d.origin) return { kind: 'escalation', chip: d.subject?.startsWith('deadline:') || d.subject?.startsWith('notice:') ? 'Deadline' : d.subject?.startsWith('issue:') ? 'Resolve Issue' : DECISION_CHIP.escalation ?? 'Escalation' };
  if (d.kind === 'note_actions') {
    const note = Object.values(s.notes).find((n) => n.decisionEventId === d.eventId);
    // An acknowledgement both checks agreed on: one click confirms no reply is needed.
    if (note?.kind === 'email' && note.acknowledgement && !note.actions.some((a) => a.command)) return { kind: 'note_actions:ack', chip: 'No Reply Needed' };
    if (note?.kind === 'email') return { kind: 'note_actions:email', chip: emailChip(note.from) };
  }
  return { kind: d.kind, chip: DECISION_CHIP[d.kind] ?? 'Document Sign-Off' };
}

/** A held clear is the review of the document it clears: the same title, whichever way the checks went. */
function clearTitle(s: MatterState, d: DecisionState, subject: string | null): string {
  const kind = (d.subject ?? '').split(':')[0];
  const x = (subject ?? '').trim();
  if (kind === 'id_check' || /^ID\/AML check/.test(x)) { const who = /^ID\/AML check(?: —|:) (.+)$/.exec(x)?.[1]; const pc = Object.values(s.partyChecks).find((p) => p.party === x || (who && p.label.startsWith(who.replace(/ \([^)]*\)$/, '')))); return `Review ID/AML result: ${pc?.label ?? who ?? s.partyNames?.[0] ?? 'client'}`; }
  if (kind === 'search' || SEARCH_NAME[x]) return `Review search result: ${SEARCH_NAME[x] ?? x}`;
  if (kind === 'enquiry') return `Review reply to enquiry: ${enquiryTitle(x, s)}`;
  const t = bare(clearedThing(x, s));
  return `Review ${t.replace(/^mortgage offer from /, 'mortgage offer: ').replace(/^official copies of /, 'official copies: ')}`;
}

/** The task in a fixed form (docs/spec/wording.md): verb, object, then the subject after a colon. */
export function decisionSentence(s: MatterState, d: DecisionState): string {
  // An escalation's subject is an internal key ("deadline:mortgage_offer_expiry:…"), so
  // it is described by the first line of what the timer actually said.
  // One sentence, not the whole dossier — the detail is on the case.
  const sentence1 = ((d.summary ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '').split(/(?<=\.)\s/)[0];
  // Never cut mid-word: a long sentence ends at a word, with an ellipsis.
  const firstLine = sentence1.length <= 160 ? sentence1 : `${sentence1.slice(0, 160).replace(/\s+\S*$/, '')}…`;
  // The task in a conveyancer's sentence: what is in front of them, not the engine's name for it.
  const cleanSubject = d.subject && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(d.subject) ? d.subject.replace(/^[a-z_]+:/, '') : null;
  const flagsOf = (): number => {
    if (d.kind === 'search' && cleanSubject) return s.searches[cleanSubject]?.facts?.flags?.length ?? 0;
    if (d.kind === 'mortgage') return s.mortgage.facts?.conditions.filter((c) => !c.standard).length ?? 0;
    if (d.kind === 'title') return (s.title.facts?.restrictions.length ?? 0) + (s.title.facts?.charges.length ?? 0) + (s.title.facts?.covenants.length ?? 0);
    return 0;
  };
  const points = (k: number, one: string) => (k ? `: ${count(k, one)}` : '');
  const pr = s.proposals[d.eventId];
  const proposalLine = (): string => {
    if (!pr) return 'Approve the proposal';
    const det = currentDetail(s, new Date(), pr);
    const to = typeof det.recipientRole === 'string' ? det.recipientRole.replace(/_/g, ' ') : det.kind === 'id_check_request' && typeof det.label === 'string' && det.label && !/^the client$/i.test(det.label) ? det.label : det.kind === 'id_check_request' || det.kind === 'proof_of_funds_request' ? 'the client' : pr.action === 'client_update' ? 'the client' : 'the other side';
    const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    // Every task is the action it approves, in words: "Send the client the ID check", "Ask the lender for a redemption statement".
    // The engine's 'seller_solicitor' is the other side's solicitor: acting for the seller, the buyer's.
    const whom = (raw: unknown) => { const role = roleOnSide(raw, profileOf(s.transactionType).side); return (role === 'seller_solicitor' ? "the seller's solicitor" : role === 'buyer_solicitor' ? "the buyer's solicitor" : role === 'search_provider' ? 'the search provider' : role === 'lender' ? 'the lender' : role === 'estate_agent' ? 'the estate agent' : role === 'hmlr' ? 'HM Land Registry' : role === 'client' ? 'the client' : partyOf(role).the); };
    const low = (t: string) => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
    switch (pr.action) {
      case 'acknowledgement': return `Acknowledge receipt of ${ackThing(det.what)}`;
      case 'chase': {
        if (det.letter && typeof det.title === 'string') return det.title;
        if (det.kind === 'request') {
          const t = String(det.template ?? '');
          if (t === 'exchanged_agent') return 'Confirm exchange to estate agent';
          if (t === 'completed_agent') return 'Confirm completion to estate agent';
          if (t === 'enquiries_to_seller_solicitor') return `Send enquiries to ${bare(otherSolicitor(s))}`;
          return `Request ${low(REQUEST_TITLE[t] ?? t.replace(/^request_/, '').replace(/_/g, ' '))} from ${bare(whom(det.recipientRole))}`;
        }
        if (det.kind === 'party_message' && typeof det.reports === 'string') return `Report to lender: ${det.reports}`;
        if (det.kind === 'party_message' && typeof det.subject === 'string' && det.subject.startsWith('Report to the lender: ')) return det.subject.replace('Report to the lender', 'Report to lender');
        if (det.kind === 'party_message') return `Send message to ${bare(whom(det.recipientRole))}`;
        return chaseTitle(typeof det.waitKey === 'string' ? det.waitKey : '', det.recipientRole, typeof det.subject === 'string' ? det.subject : null, s);
      }
      case 'counterparty_update': if (det.letter && typeof det.title === 'string') return det.title; return `Update ${bare(whom(det.to))}: ${low(String(det.title ?? 'progress'))}`;
      case 'search_order': { const n = SEARCH_NAME[cleanSubject ?? String(det.searchType ?? '')] ?? cleanSubject ?? String(det.searchType ?? ''); return `Order ${n}${/search/i.test(n) ? '' : ' search'}`; }
      case 'enquiry_draft': {
        const k = pr.dedupKey;
        const about = typeof det.title === 'string' ? det.title
          : k.startsWith('enquiry_draft:survey:') ? 'survey'
          : /^enquiry_draft:access/.test(k) ? 'specialist access'
          : k.startsWith('enquiry_draft:evidence') ? "seller's evidence"
          : k.startsWith('enquiry_draft:client:') ? "client's instruction"
          : typeof det.question === 'string' && det.question ? "seller's property forms" : '';
        // The other side: the seller's solicitor when we act for the buyer, the buyer's when we act for the seller.
        return `Send enquiries to ${bare(otherSolicitor(s))}${about ? `: ${low(about).replace(/^from (?:the )?/i, "")}` : ''}`;
      }
      case 'client_update': {
        if (det.kind === 'id_check_request') { const l = typeof det.label === 'string' ? det.label : ''; return `Send ID/AML check to ${!l || /^the client$/i.test(l) ? 'client' : l}`; }
        if (det.kind === 'proof_of_funds_request') return det.followUpOf ? 'Request further proof of funds from client' : 'Send proof-of-funds form to client';
        if (det.kind === 'signing_pack') { const docs = Array.isArray(det.documents) ? (det.documents as string[]).map((x) => signedLabel(x as never, s.deedJob)?.replace(/^./, (ch) => ch.toLowerCase())).filter(Boolean) : []; return `Send signing pack to client${docs.length ? ` (${docs.join(', ')})` : ''}`; }
        if (det.kind === 'survey_advice') return 'Send survey advice to client';
        const tpl = typeof det.template === 'string' ? det.template : '';
        const ctx = (det.context ?? {}) as Record<string, unknown>;
        if (typeof det.title === 'string' && det.title) return det.title;
        if (tpl === 'progress_update' && typeof ctx.done === 'string') return `Update client: ${low(ctx.done)}`;
        if (tpl === 'file_copy') return `Send copy to client: ${typeof ctx.what === 'string' ? bare(ctx.what) : 'file'}`;
        const asks: Record<string, string> = { property_forms_request: 'Send property forms to client', deposit_request: 'Request deposit from client', exchange_authority_request: 'Request authority to exchange from client', balance_request: 'Request balance of completion money from client', ownership_basis_request: 'Request ownership decision from client', buildings_insurance_request: 'Request buildings insurance schedule from client', terms_request: 'Send terms of engagement to client', request_survey_report: 'Request survey report from client', mortgage_change_query: 'Request mortgage update from client', tax_questions_request: 'Send Stamp Duty questions to client', tax_questions_request_cgt: 'Send Capital Gains Tax questions to client', completion_statement: 'Send completion statement to client', confirm_with_client: 'Request confirmation from client', client_asked: 'Request instructions from client', final_bill: 'Send final bill to client', mortgage_status_client: 'Update client: mortgage offer', access_conditions: 'Update client: specialist access' };
        if (asks[tpl]) return asks[tpl];
        return `Update client: ${low(UPDATE_TITLE[tpl] ?? tpl.replace(/_/g, ' '))}`;
      }
      default: return `${ENGINE_ACTION_LABEL[pr.action] ?? pr.action}`;
    }
  };
  // A note's task says what it would put on the case, not "Note actions — N-012".
  if (d.kind === 'note_actions') {
    const note = s.notes[cleanSubject ?? ''] ?? Object.values(s.notes).find((x) => x.decisionEventId === d.eventId);
    // A client's email with a drafted reply is the reply: its lines are inside it.
    const title = note ? (note.kind === 'email' && (note.messages?.length || note.reply) ? replyTitle(note.from, note.actions) : noteTaskTitle(note.actions) ?? (note.kind === 'email' ? (note.acknowledgement ? acknowledgementTitle(note.from, note.text) : nothingToActTitle(note.from)) : null)) : null;
    if (title) return title;
  }
  return (
    d.kind === 'bank_details' ? `Verify bank details by phone: ${BANK_WHOSE[bankPayee(s, d.subject ?? cleanSubject)] ?? 'new account'}`
    : d.kind === 'escalation' ? (() => {
      // A timer's: the job itself.
      const job = escalationTitle(s, d);
      if (job) return job;
      // A person's escalation says what was escalated, not only the note they wrote ("Escalated by handler: …").
      const orig = /Original decision \(([a-z_]+)(?: ([^\n]*?))?\):?\n/.exec(d.summary ?? '') ?? /Original decision \(([a-z_]+)(?: ([^)]*))?\)/.exec(d.summary ?? '');
      const mine = /^Escalated (by handler|again)(?::\s*(.+?))?\.?$/.exec(firstLine);
      if (orig && mine) {
        const what = orig[1] === 'search' && orig[2] ? `the ${SEARCH_NAME[orig[2]] ?? orig[2].toLowerCase()} search result` : orig[1] === 'auto_clear' && orig[2] ? `whether ${clearedThing(orig[2].replace(/^[a-z_]+:/, ''), s)} ${/^Title /.test(orig[2].replace(/^[a-z_]+:/, '')) ? 'are' : 'is'} clear` : orig[1] === 'enquiry' && orig[2] ? `the reply to ${enquiryName(orig[2], s)}` : DECISION_LABEL[orig[1]] ?? orig[1].replace(/_/g, ' ');
        return `Review escalation: ${bare(what).replace(/^whether (?:the )?/, '').replace(/ (?:is|are) clear$/, '')}${mine[2] ? ` (${mine[2].replace(/\.$/, '')})` : mine[1] === 'again' ? ' (again)' : ''}`;
      }
      // An issue nobody has moved, escalated again: name the issue, not the act.
      const stale = /^issue:(.+?):stale:/.exec(d.subject ?? '')?.[1];
      if (mine && stale && s.issues[stale]) return `Review escalated issue${mine[1] === 'again' ? ' (escalated again)' : ''}: ${s.issues[stale].title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim()}`;
      // What was escalated is not on record: the note says it, once.
      if (mine) return `Review escalation${mine[1] === 'again' ? ' (again)' : ''}${mine[2] ? `: ${mine[2].replace(/\.$/, '')}` : ''}`;
      return escalationLine(firstLine || 'Review escalation', s);
    })()
    : d.kind === 'auto_clear' ? clearTitle(s, d, cleanSubject)
    : d.kind === 'proposal' ? proposalLine()
    : d.kind === 'id_check' ? `Review ID/AML result: ${d.subject && s.partyChecks[d.subject] ? s.partyChecks[d.subject].label : s.partyNames?.[0] ?? 'client'}`
    : d.kind === 'search' ? `Review search result: ${SEARCH_NAME[cleanSubject ?? ''] ?? 'search'}`
    : d.kind === 'enquiry' ? `Review reply to enquiry${cleanSubject ? `: ${enquiryTitle(cleanSubject, s)}` : ''}`
    : d.kind === 'mortgage' ? `Review mortgage offer${s.mortgage.facts?.lender ? `: ${s.mortgage.facts.lender}` : ''}`
    : d.kind === 'title' && s.title.lease && d.sourceDocumentId && d.sourceDocumentId === s.title.leaseDocumentId ? 'Review lease'
    : d.kind === 'title' ? `Review official copies${s.title.facts?.titleNumber ? `: ${s.title.facts.titleNumber}` : ''}`
    : d.kind === 'proof_of_funds' ? `Review source of funds${Object.values(s.proofOfFunds.queries).some((q) => q.status === 'answered') ? ": client's replies" : ''}`
    : d.kind === 'report_on_title' ? 'Approve report on title'
    : d.kind === 'management_pack' ? 'Review management pack (LPE1)'
    : d.kind === 'contract' ? 'Review draft contract'
    : d.kind === 'requisition' ? 'Answer HM Land Registry requisition'
    : `${(DECISION_LABEL[d.kind] ?? d.kind.replace(/_/g, ' ')).replace(/^the /, '').replace(/^\w/, (c) => c.toUpperCase())}${cleanSubject ? `: ${cleanSubject}` : ''}`
  );
}

export function matterWork(s: MatterState, now: Date = new Date(), ctx: WorkContext = {}, sla: SlaConfig = DEFAULT_SLA, cal: WorkingCalendar = EW_CALENDAR): MatterWork {
  const health = caseHealth(s, now, sla, cal);
  const out: WorkItem[] = [];
  // A closed file is back only for what is due on it (its records to destroy).
  if (!s.enrolled || (s.closedAt && !dueSteps(s, now).length)) return { matterId: s.matterId, band: health.band, health: summariseHealth(health), items: out };
  const owner = ctx.assignedTo ?? null;
  const base = { matterId: s.matterId, matterRef: ctx.matterRef ?? null, propertyAddress: ctx.propertyAddress ?? null, clients: profileOf(s.transactionType).side === 'seller' ? ctx.sellers ?? [] : ctx.buyers ?? [], responsibilityOwner: owner };
  const bandOf = (code: string): HealthBand => health.reasons.find((r) => r.ref.id === code)?.band ?? 'normal';

  const tick = (row: { due?: string; decision?: string; request?: string }) => { const t = tickForRow(s, row); return t ? { source: t.source, task: t.task, at: t.at } : null; };
  const arrivedTicks = tickedWaits(s);
  const ticked = new Set(arrivedTicks.map((t) => `${t.key}:${t.subject}`));

  // ── DO: decisions a person must resolve ──
  // Only what a person may act on (shadow-mode matters surface nothing).
  const surfaced = surfacedDecisions(s);
  // Emails repeating one subject are one task: beside the open issue on it, or the newest email alone.
  const noteGroups = noteDecisionGroups(s);
  for (const d of surfaced.filter((x) => (x.kind !== 'auto_clear' || !!s.pendingAutoClears[x.eventId]) && !noteGroups.covered.has(x.eventId))) {
    const age = wd(d.createdAt, now, cal);
    const what = decisionSentence(s, d);
    // A note proposing issues carries the most severe of them: its chip is coloured like the issue it would raise.
    const note = d.kind === 'note_actions' ? Object.values(s.notes).find((n) => n.decisionEventId === d.eventId) : undefined;
    const proposedSev = (note?.actions ?? []).map((a) => a.command).filter((c): c is Extract<NonNullable<typeof c>, { type: 'raise_issue' }> => c?.type === 'raise_issue').map((c) => c.severity ?? ISSUE_KIND_SPEC[c.kind]?.severity ?? 'warning');
    const severity = proposedSev.includes('critical') ? 'critical' as const : proposedSev.includes('warning') ? 'warning' as const : proposedSev.length ? 'info' as const : undefined;
    out.push({
      ...base,
      id: `${d.kind === 'escalation' ? 'escalate' : 'do'}:decision:${d.eventId}`,
      // An escalation decision IS the escalation: the timer gave up on writing and asked
      // for a person. It does not belong in the same column as an ordinary decision.
      bucket: d.kind === 'escalation' ? 'escalate' : 'do',
      ...decisionTask(s, d),
      what,
      ticked: tick({ decision: d.kind, request: d.kind === 'proposal' ? requestOf(s, d.eventId) : undefined }),
      unblocks: d.kind === 'bank_details' ? `Payment to ${BANK_WHO[bankPayee(s, d.subject ?? null)] ?? 'them'}` : null,
      actionOwner: 'conveyancer',
      // An escalation exists because a clock already ran out — it is never "normal".
      urgency: d.kind === 'bank_details' || severity === 'critical' ? 'critical' : severity === 'warning' ? 'delayed' : d.kind === 'escalation' || age >= 2 ? 'attention' : 'normal',
      ...(severity ? { severity } : {}),
      workstream: null,
      since: d.createdAt, sinceWorkingDays: age, slaWorkingDays: null, chaseInWorkingDays: null,
      chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: null, chaseDue: false,
      ...(d.kind === 'proposal' && sendPlan(s, { decision: d.eventId }) ? { preview: true } : {}),
      ref: { type: 'decision', id: d.eventId },
    });
  }

  // ── DO: issues whose next step is ours, and anyone's once it is past its resolve-by date ──
  const acting = profileOf(s.transactionType).side;
  for (const i of openIssues(s)) {
    const spec = ISSUE_KIND_SPEC[i.kind];
    if (spec.context) continue; // context: on the file and in status answers, not a task
    if (issueInHand(s, i)) continue; // a warning on its document's review, or an enquiry about it is out: dealt with there
    // Our client's own sale and purchase exchange together: nothing to chase, nobody to ask. It waits on our
    // other file, whose own tasks are on the list, and clears itself when that file can exchange.
    if (i.kind === 'chain_dependency' && s.relatedMatter && /^Linked (sale|purchase):/.test(i.title)) {
      const rel = s.relatedMatter.relation;
      out.push({
        ...base,
        id: `waiting:linked:${i.id}`,
        bucket: 'waiting',
        kind: 'linked_case',
        chip: `Linked ${rel === 'sale' ? 'Sale' : 'Purchase'}`,
        what: `Exchange together with our client's ${rel}`,
        unblocks: 'Exchange',
        actionOwner: 'linked_case',
        urgency: 'normal',
        workstream: null,
        since: i.raisedAt, sinceWorkingDays: null, slaWorkingDays: null, chaseInWorkingDays: null,
        chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: null, chaseDue: false,
        ref: { type: 'linked', id: s.relatedMatter.matterId },
      });
      continue;
    }
    // The catalogue speaks from the buyer's side: on a sale, what the seller's side owes is ours to do.
    // Every open issue is a task: one that waits on someone else is ours to chase, never off the list (a hidden issue holding a gate is a silent stall).
    // What a person recorded (Something Happened, Raise Issue) is theirs to drive, whatever the kind's usual owner.
    const ours = spec.responsible === 'conveyancer' || spec.responsible === 'mlro' || (spec.responsible === 'seller_side' && acting === 'seller') || isUserActor(i.raisedBy);
    const lenderAt = lenderSaid(i) ?? (lenderAwaited(i) ? 'awaited' as const : null);
    if (i.enquiryIds.some((q) => s.enquiries[q] && s.enquiries[q].status !== 'cleared' && s.enquiries[q].status !== 'reviewed')) continue; // tracked by a live enquiry → it is a WAITING, not a DO
    out.push({
      ...base,
      id: `do:issue:${i.id}`,
      bucket: 'do',
      kind: i.kind === 'send_failed' && /\[(proposal|retry):/.test(i.detail ?? '') ? 'issue:send_failed:retry' : i.kind === 'file_locked' && /\[doc:[0-9a-f-]{36}\]/.test(i.detail ?? '') ? 'issue:file_locked' : 'issue',
      // A locked file is opened from the task itself: the password goes against this document.
      documentId: i.kind === 'file_locked' ? (/\[doc:([0-9a-f-]{36})\]/.exec(i.detail ?? '')?.[1] ?? null) : null,
      // The chip says what kind of problem; the line is the problem itself, as it was raised.
      // The kind of work: sort out the problem (the title says which), send it again, unlock the file.
      chip: i.kind === 'send_failed' ? 'Unsuccessful Send' : i.kind === 'file_locked' ? 'Unlock File' : i.referredTo ? `With ${({ mlro: 'The MLRO', partner: 'A Partner', colp: 'The COLP' } as const)[i.referredTo]}` : i.kind === 'lender_approval' && acting !== 'seller' && lenderReportText(i) !== null ? (lenderAt === 'declined' ? 'Resolve Issue' : lenderAt === 'awaited' ? 'Record Outcome' : 'Lender Letter') : ours ? 'Resolve Issue' : `${WHO_FIXES[spec.responsible] ?? 'Solicitor'} ${Object.keys(i.writtenTo ?? {}).length ? 'Chaser' : 'Letter'}`,
      // Older failures were titled "The chase to seller solicitor did not go: <reason>": read as the current wording.
      what: (i.kind === 'lender_approval' && lenderAt ? `${{ awaited: "Record lender's reply", information: 'Reply to lender', declined: 'Lender declined' }[lenderAt]}: ${readableIssueTitle(i.title, i.detail).replace(/^(?:Tell the lender|Report to lender):\s*/i, '').replace(/^[A-Z][^]*$/, inSentence)}` : readableIssueTitle(i.title, i.detail)).replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim().replace(/^The (.+?) did not go:.*$/, (_m, w: string) => `${w.charAt(0).toUpperCase()}${w.slice(1).replace(/\bseller solicitor\b/, "the seller's solicitor").replace(/\bbuyer solicitor\b/, "the buyer's solicitor")} unsuccessful`),
      // No address for them: the task takes it and sends (not a trip to the case's contacts).
      needsAddress: i.kind === 'send_failed' && /no email address/i.test(i.detail ?? '') ? addressFor(i.title) : null,
      unblocks: i.gate === 'none' ? null : i.gate === 'exchange' ? 'Exchange' : 'Completion',
      actionOwner: spec.responsible === 'mlro' ? 'mlro' : 'conveyancer',
      // Severity sets the urgency (red, amber, green); what it holds breaks the tie within amber.
      severity: i.severity,
      urgency: i.severity === 'critical' ? 'critical' : i.severity === 'warning' ? (i.gate !== 'none' ? 'blocked' : 'delayed') : 'attention',
      workstream: spec.workstreams[0] ?? null,
      since: i.raisedAt, sinceWorkingDays: wd(i.updatedAt, now, cal), slaWorkingDays: spec.escalateAfterWorkingDays ?? null,
      chaseInWorkingDays: null, chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: i.resolveBy ?? null, chaseDue: false,
      ref: { type: 'issue', id: i.id },
      ...(noteGroups.byIssue.get(i.id)?.length ? { emails: noteGroups.byIssue.get(i.id) } : {}),
    });
  }

  // ── DO: every step waiting on us (due.ts), derived from the case so none can drop off the list ──
  for (const d of dueSteps(s, now)) {
    const overdue = d.dueDate ? d.dueDate < now.toISOString().slice(0, 10) : false;
    out.push({
      ...base,
      id: `do:step:${d.key}`,
      bucket: 'do',
      kind: 'step',
      // A step's chip is whose and what kind; a held-back send keeps its own ("Client Request").
      chip: d.key.startsWith('resend:') ? (() => { const pr = s.proposals[d.key.slice('resend:'.length)]; return pr ? proposalChip(pr.action, pr.detail as Record<string, unknown>, profileOf(s.transactionType).side) : 'Unsuccessful Send'; })() : DUE_CHIP[d.key] ?? DUE_CHIP[d.key.split(':')[0]] ?? 'Record Outcome',
      what: d.title,
      ticked: d.key.startsWith('arrived:') ? arrivedTicks.find((t) => d.key === `arrived:${t.key}:${t.subject}`)?.tick ?? null : tick({ due: d.key }),
      // A step is its own title; the line under it is only ever something to know before doing it.
      unblocks: null,
      actionOwner: 'conveyancer',
      urgency: overdue ? 'critical' : d.dueDate ? 'attention' : 'normal',
      workstream: d.lane,
      since: null, sinceWorkingDays: null, slaWorkingDays: null, chaseInWorkingDays: null,
      chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: d.dueDate ?? null, chaseDue: false,
      ...(sendPlan(s, { step: d.key }) ? { preview: true } : {}),
      ref: { type: 'step', id: d.key },
    });
  }

  // ── WAITING: every open wait, with its clock. Chasing is the engine's job, not a pile:
  //    when the clock runs out the next sweep sends the chase, and the item stays here
  //    with the count on it and its severity one notch higher. ──
  const chaseDue = new Set(dueActions(s, now, sla, cal).filter((d) => d.kind === 'chase').map((d) => `${d.wait.key}:${d.wait.subject}`));
  // A wait the timer has already escalated is on the list once, as the escalation a person
  // can actually resolve — not twice, as the wait and its escalation.
  const escalatedAsDecision = new Set(surfaced.filter((d) => d.kind === 'escalation' && d.subject).map((d) => d.subject as string));
  const notAsked = unaskedWaits(s);
  for (const w of openWaits(s)) {
    const rule = sla[w.key];
    if (!rule) continue;
    // Its request has not gone (it is a task on the list): not something we are waiting on yet.
    if (waitUnasked(s, w, notAsked)) continue;
    const key = `${w.key}:${w.subject}`;
    // The firm's case system says it is in: its task is on the list (due.ts), not a wait.
    if (ticked.has(key)) continue;
    const age = wd(w.openedAt, now, cal);
    const chases = w.chasesSentAt.length;
    const last = chases ? w.chasesSentAt[chases - 1] : null;
    // Next chase: the first at chaseAfter, then every chaseEvery working days after the last one.
    const nextChaseIn = !last ? rule.chaseAfter - age : rule.chaseEvery === null ? null : rule.chaseEvery - wd(last, now, cal);
    const dueBy = (last && rule.chaseEvery !== null ? addWorkingDays(new Date(last), rule.chaseEvery, cal) : addWorkingDays(new Date(w.openedAt), rule.chaseAfter, cal)).toISOString().slice(0, 10);
    const escalated = w.escalations.some((e) => !e.resolvedAt);
    const isChase = chaseDue.has(key);
    const bucket: Bucket = escalated ? 'escalate' : 'waiting';
    if (escalated && escalatedAsDecision.has(key)) continue;
    out.push({
      ...base,
      id: `${bucket}:${key}`,
      bucket,
      what: waitAction(w.key, w.subject, s),
      unblocks: null,
      actionOwner: PARTY[rule.recipientRole] ?? 'third_party',
      // Each chase that goes unanswered is a notch worse: one → attention, two → delayed, escalated → critical.
      urgency: escalated ? 'critical' : age >= rule.escalateAfter || chases >= 2 ? 'delayed' : isChase || chases >= 1 ? 'attention' : 'normal',
      workstream: null,
      since: w.openedAt, sinceWorkingDays: age, openedBy: w.openedBy ?? null, openedBySeq: w.openedBySeq, ...(waitFromBefore(s, w) ? { fromBefore: true } : {}),
      slaWorkingDays: rule.chaseAfter,
      chaseInWorkingDays: nextChaseIn,
      chasesSent: chases,
      mode: Object.values(s.proposals).some((p) => p.action === 'chase' && p.status === 'pending' && p.dedupKey === `${w.key}:${w.subject}`) ? 'needs_approval' : 'automatic',
      escalatesInWorkingDays: escalated ? 0 : rule.escalateAfter - age,
      escalated,
      dueBy,
      chaseDue: isChase,
      ref: { type: 'wait', id: key },
    });
  }

  // ── ESCALATE: a date WE owe is close (or passed). Nothing to chase — it is on us. ──
  for (const r of health.reasons.filter((x) => x.code === 'deadline_near' || x.code === 'deadline_passed')) {
    out.push({
      ...base,
      id: `escalate:${r.ref.id}`,
      bucket: 'escalate',
      // A date we owe: the chip says so (the title says which).
      kind: 'deadline',
      chip: 'Deadline',
      what: r.headline,
      unblocks: null,
      actionOwner: 'conveyancer',
      urgency: r.band,
      workstream: r.workstream,
      since: null,
      sinceWorkingDays: null,
      slaWorkingDays: null,
      chaseInWorkingDays: null,
      chasesSent: 0,
      mode: null,
      escalatesInWorkingDays: r.dueInWorkingDays ?? null,
      escalated: true,
      dueBy: null,
      chaseDue: false,
      ref: { type: 'case', id: r.ref.id },
    });
  }

  // ── WAITING: the client owes us a decision only they can make ──
  // Only once it is theirs to give: nobody asks a client to authorise exchange while the
  // searches are still out, so until pre-exchange that is not something we are waiting on.
  const askable = (id: string) => id !== 'exchange_authority' || s.stage === 'pre_exchange';
  // A client wait (the deposit, the insurance, the decision to exchange) is already on the list with its chase: not twice.
  // A request we have not sent yet is our task, not something we wait for: the same holds until it goes.
  const ASKED_BY: Record<string, string> = { buildings_insurance_request: 'insurance', deposit_request: 'deposit', exchange_authority_request: 'exchange_authority' };
  const unsent = Object.values(s.proposals).filter((p) => p.status === 'pending' && p.action === 'client_update').map((p) => ASKED_BY[String((p.detail as { template?: unknown }).template ?? '')]).filter(Boolean);
  const waitedOn = new Set([...openWaits(s).flatMap((w) => [w.key, w.key === 'client_decision' ? w.subject : '']), ...unsent].filter(Boolean));
  const sameAsWait = (id: string, what: string) => waitedOn.has(id) || (id === 'balance' && openWaits(s).some((w) => w.key === 'funds' && w.subject === 'client')) || (waitedOn.has('exchange_authority') && /instruction to exchange|authorise exchange/i.test(what)) || (waitedOn.has('insurance') && /insurance|policy schedule/i.test(what));
  for (const a of nextActions(s, now).filter((x) => x.who === 'client' && x.ref.type === 'client' && askable(x.ref.id) && !sameAsWait(x.ref.id, x.what))) {
    out.push({
      ...base,
      id: `waiting:client:${a.ref.id}`,
      bucket: 'waiting',
      what: CLIENT_OWES[a.ref.id] ?? clientAction(a.what),
      unblocks: a.unblocks,
      actionOwner: 'client',
      urgency: a.urgency === 'critical' ? 'critical' : 'normal',
      workstream: null,
      since: null, sinceWorkingDays: null, slaWorkingDays: null, chaseInWorkingDays: null,
      chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: null, chaseDue: false,
      ref: { type: 'client', id: a.ref.id },
    });
  }

  // ── DO: a case held for the NCA's answer to a report (people.ts): on the list with its two answers. Never said to the client. ──
  if (amlHoldActive(s, now) && s.amlHold) {
    const until = (s.amlHold.status === 'refused' ? s.amlHold.moratoriumEnds : s.amlHold.noticeEnds)?.slice(0, 10) ?? null;
    const untilText = until ? new Date(`${until}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'the notice period ends';
    out.push({
      ...base,
      id: 'do:aml_hold',
      bucket: 'do',
      kind: s.amlHold.status === 'awaiting' ? 'aml_hold' : 'aml_hold:refused',
      chip: 'On Hold',
      what: s.amlHold.status === 'refused' ? `NCA refused consent: nothing exchanges and no money moves until ${untilText} (say nothing to the client)` : `NCA consent requested: nothing exchanges and no money moves until it answers, or ${untilText} (say nothing to the client)`,
      unblocks: 'Exchange and any payment',
      actionOwner: 'mlro',
      urgency: 'critical',
      workstream: null,
      since: s.amlHold.since, sinceWorkingDays: wd(s.amlHold.since, now, cal), slaWorkingDays: null, chaseInWorkingDays: null,
      chasesSent: 0, mode: null, escalatesInWorkingDays: null, escalated: false, dueBy: until, chaseDue: false,
      ref: { type: 'case', id: 'aml_hold' },
    });
  }

  // A timer's escalation whose work is on the list already (the issue, the step) is that row, marked late: never a second one.
  for (const d of surfaced.filter((x) => x.kind === 'escalation' && !x.assignedTo)) {
    const t = escalationTarget(s, d, now);
    if (!t || (t.type !== 'issue' && t.type !== 'step')) continue;
    const row = out.find((x) => x.ref.type === t.type && x.ref.id === t.id), mine = out.findIndex((x) => x.ref.type === 'decision' && x.ref.id === d.eventId);
    if (!row || mine < 0) continue;
    if (t.type === 'step') row.urgency = 'critical'; else { row.escalated = true; if (row.urgency === 'attention' || row.urgency === 'normal') row.urgency = 'delayed'; }
    out.splice(mine, 1);
  }

  const rank: Record<HealthBand, number> = { critical: 0, blocked: 1, delayed: 2, attention: 3, normal: 4 };
  out.sort((a, b) => rank[a.urgency] - rank[b.urgency] || (b.sinceWorkingDays ?? 0) - (a.sinceWorkingDays ?? 0));
  void bandOf;
  // A file that stopped still owes what it owes: money back, and the message telling the other side. Nothing else.
  if (s.closedAt) return { matterId: s.matterId, band: health.band, health: summariseHealth(health), items: out.filter((x) => x.kind === 'step') };
  if (s.abandoned) return { matterId: s.matterId, band: health.band, health: summariseHealth(health), items: out.filter((x) => x.kind === 'step' || (x.ref.type === 'decision' && s.decisions[x.ref.id]?.kind === 'proposal')) };
  // Being placed: the case's one task is to confirm where it is; what was read waits behind it.
  if (s.placement?.status === 'placing') return { matterId: s.matterId, band: health.band, health: summariseHealth(health), items: out.filter((x) => x.id === 'do:step:confirm_placement') };
  return { matterId: s.matterId, band: health.band, health: summariseHealth(health), items: out };
}

/** Group a person's items across their whole caseload into the four buckets, worst first. */
export function buckets(items: WorkItem[]): { do: WorkItem[]; waiting: WorkItem[]; escalate: WorkItem[] } {
  return {
    do: items.filter((i) => i.bucket === 'do'),
    waiting: items.filter((i) => i.bucket === 'waiting'),
    escalate: items.filter((i) => i.bucket === 'escalate'),
  };
}

/** Everything a person has to pick up: the three buckets that are not "someone else's move". */
export const actionable = (items: WorkItem[]): WorkItem[] => items.filter((i) => i.bucket !== 'waiting');
