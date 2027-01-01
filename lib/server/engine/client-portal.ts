/**
 * What the client sees on their portal (docs/spec/ui.md "Client portal"): where the case is, what is
 * waiting on them (each with the way to do it), and what we are waiting on from others.
 *
 * Built from the same brief the client updates use, and held to the same rule: it never shows an
 * issue, a decision, a flag or an internal code. A workstream held by an issue reads "In Progress"
 * until the conveyancer tells the client; a problem is never learned from a page.
 */
import { caseBrief, type BriefWait } from './brief';
import { lifecycle, lifecycleFor, workstreams } from './graph';
import type { Workstream } from './issues';
import { notLand, profileFor, profileOf } from './transactions';
import { FORM_NAMES, unsignedDeeds } from './chase-content';
import { deedJob } from './deed-jobs';
import { isLeasehold, jobMoney, newLending, ownerTax, type MatterState } from './types';
import type { DocumentClassification } from './ports';

export interface PortalStep { key: string; label: string; state: 'done' | 'current' | 'next' }
export type PortalAction =
  | { type: 'link'; url: string; label: string }
  | { type: 'upload'; label: string; role: DocumentClassification['role'] | null }
  | { type: 'call'; label: string }
  | { type: 'reply'; label: string }
  | { type: 'questions'; label: string; kind: 'sdlt' | 'cgt'; questions: Array<{ key: string; q: string }> }
  | { type: 'agree'; label: string; startNow: string };
export interface PortalTask { id: string; title: string; detail: string; since: string; action: PortalAction }
export interface PortalProgress {
  id: string;
  label: string;
  state: 'done' | 'in_progress' | 'with_you' | 'not_started';
  /** What this part of the work is, in one sentence for the client. */
  about: string;
  /** Who has it now, in the client's words ("You", "Your lender", "Us"); null once done or before it starts. */
  withWho: string | null;
  /** How long it usually takes, in words. */
  usually: string | null;
  /** When it went to whoever has it (the request, ISO), if it is waiting on someone. */
  since: string | null;
  /** When we expect it back (ISO date), from when it went and how long it usually takes; null when it cannot fairly be said. */
  expected: string | null;
  /** Past the usual time. */
  longerThanUsual: boolean;
  /** How many times we have chased it. */
  chased: number;
}
export interface ClientPortalView {
  side: 'buyer' | 'seller' | 'owner';
  transaction: string;
  /** The engine's lifecycle key (instructed, pre_exchange, exchanged, …), for what the page asks and answers. */
  lifecycle: string;
  leasehold: boolean;
  hasLender: boolean;
  /** An owner's case is one of three kinds of work, each explained in its own words; null on a sale or purchase. */
  work: 'remortgage' | 'transfer' | 'deed' | null;
  /** A deed on its own: what it is, what is signed, and whether the client pays money under it. */
  jobWord: string | null;
  deedWord: string | null;
  clientPays: boolean;
  /** There is a mortgage on the property now. */
  owesMortgage: boolean;
  /** A new mortgage is part of this case. */
  newLoan: boolean;
  closed: boolean;
  journey: PortalStep[];
  /** The macro stage the case is at (the workflow's sections). */
  stage: MacroStage;
  stageLabel: string;
  progress: PortalProgress[];
  tasks: PortalTask[];
  waitingOnOthers: Array<{ who: string; what: string[] }>;
  dates: { targetExchange: string | null; exchanged: string | null; completion: string | null; targetCompletion: string | null; completed: string | null };
}

/**
 * The workflow's macro stages (the flowchart's sections: WorkPanel PHASES), which the client sees as their steps and
 * which Help is organised by. A remortgage or transfer has no enquiries or exchange of its own.
 */
export const MACRO_STAGES = ['instruction', 'investigation', 'enquiries', 'contract', 'completion', 'registration'] as const;
export type MacroStage = (typeof MACRO_STAGES)[number];
export const MACRO_LABEL: Record<MacroStage, string> = { instruction: 'Instruction', investigation: 'Investigation', enquiries: 'Enquiries', contract: 'Contract & Exchange', completion: 'Completion', registration: 'Registration' };
/** Where each engine stage sits among the macro stages. */
const MACRO_OF: Record<string, MacroStage> = { instruction: 'instruction', pre_contract: 'investigation', contract_review: 'enquiries', pre_exchange: 'contract', exchanged: 'completion', pre_completion: 'completion', completed: 'registration', post_completion: 'registration' };
export const macroStagesFor = (side: string): MacroStage[] => (side === 'owner' ? ['instruction', 'investigation', 'completion', 'registration'] : [...MACRO_STAGES]);
export function macroStageOf(s: MatterState): MacroStage {
  const m = MACRO_OF[s.stage] ?? 'instruction';
  return profileOf(s.transactionType).side === 'owner' && (m === 'enquiries' || m === 'contract') ? 'investigation' : m;
}

const CLIENT_WS: Partial<Record<Workstream, string>> = {
  id_aml: 'Identity Check', source_of_funds: 'Source Of Funds', title: 'Legal Title', searches: 'Searches', enquiries: 'Enquiries', mortgage: 'Mortgage',
  survey: 'Survey', leasehold: 'Leasehold Information', contract: 'Contract', deposit: 'Deposit', report_on_title: 'Report On Title', co_ownership: 'How You Will Own It',
  property_forms: 'Property Forms', redemption: 'Paying Off Your Mortgage', lender_consent: "Lender's Consent", completion: 'Completion', registration: 'Land Registry', discharge: 'Old Mortgage Removed',
};
/**
 * What each part of the work is and how long it usually takes, for the client. The days are calendar days from the
 * request to the thing arriving, at the long end of usual, so "expected by" is a date we are rarely late against; a
 * part with no days has no fair date of its own (it waits on other parts, or on a date the parties agree).
 */
const ABOUT: Partial<Record<Workstream, { about: string; usually: string; days?: number }>> = {
  id_aml: { about: 'Confirming who you are, as the law requires before we can act.', usually: 'A few minutes for you, then a day or two for the result', days: 3 },
  source_of_funds: { about: 'Where the money for the purchase comes from, as the law requires.', usually: 'A few days once you have sent the form and statements', days: 7 },
  title: { about: 'The legal ownership of the property, from HM Land Registry and the seller’s solicitor.', usually: 'One to two weeks', days: 14 },
  searches: { about: 'Checks with the council, water company and others on the property and the area.', usually: 'Two to three weeks; some councils take longer', days: 21 },
  enquiries: { about: 'Questions to the other side about what the papers do not answer.', usually: 'About two weeks for each round of replies; most cases need more than one', days: 14 },
  mortgage: { about: 'Your lender’s offer, which we check before exchange.', usually: 'Two to four weeks from your application, depending on your lender', days: 28 },
  survey: { about: 'Your surveyor’s report on the condition of the property.', usually: 'One to two weeks to book and report', days: 14 },
  leasehold: { about: 'The lease, and information from the landlord or managing agent.', usually: 'Two to four weeks from the managing agent', days: 28 },
  contract: { about: 'The contract, agreed and signed, ready to exchange.', usually: 'Agreed once the other parts are done' },
  deposit: { about: 'The deposit, paid to us before exchange.', usually: 'Needed a few days before exchange' },
  report_on_title: { about: 'Our report to you on the property and the contract.', usually: 'Sent once the searches and replies are back' },
  co_ownership: { about: 'How you will own the property together.', usually: 'A short conversation with us' },
  property_forms: { about: 'Your forms about the property and what is included in the sale.', usually: 'About a week to fill in', days: 10 },
  redemption: { about: 'The figure from your lender to pay off your mortgage on completion.', usually: 'About a week from your lender', days: 10 },
  lender_consent: { about: 'Your lender’s agreement to the change.', usually: 'One to three weeks', days: 21 },
  completion: { about: 'The money moves and the keys are released, on the day agreed at exchange.', usually: 'One to four weeks after exchange' },
  registration: { about: 'Registering the change of ownership at HM Land Registry. Nothing changes for you meanwhile.', usually: 'Several weeks to a few months', days: 120 },
  discharge: { about: 'Your old mortgage taken off the register.', usually: 'Two to four weeks after completion', days: 28 },
};
/** Which wait belongs to which part of the work, for who has it and since when. */
const WAIT_WS: Record<string, Workstream[]> = {
  id_check: ['id_aml'], proof_of_funds: ['source_of_funds'], search: ['searches'], enquiry: ['enquiries'], management_pack: ['leasehold'], property_forms: ['property_forms'],
  redemption: ['redemption'], lender_consent: ['lender_consent'], discharge: ['discharge'], seller_discharge: ['discharge'], registration: ['registration'],
  contract_pack: ['title', 'contract'], transfer_deed: ['contract'], signed_documents: ['contract'], mortgage_offer: ['mortgage'], survey: ['survey'], deposit: ['deposit'],
  funds: ['completion'], insurance: ['completion'], retention_release: ['completion'],
};
/** Where the seller's side reads differently. */
const ABOUT_SELLER: Partial<Record<Workstream, { about: string; usually: string; days?: number }>> = {
  title: { about: 'The legal ownership of the property, from HM Land Registry, for the buyer’s solicitor.', usually: 'A few days', days: 7 },
  enquiries: { about: 'Questions from the buyer’s solicitor, which we answer, with you where only you know.', usually: 'We aim to answer within a week of each round' },
  contract: { about: 'The contract, agreed with the buyer’s solicitor and signed, ready to exchange.', usually: 'Agreed once the buyer’s side is ready' },
};
/** A remortgage or transfer: no other side. */
const ABOUT_OWNER: Partial<Record<Workstream, { about: string; usually: string; days?: number }>> = {
  title: { about: 'The legal ownership of the property, from HM Land Registry.', usually: 'A day or two', days: 3 },
  registration: { about: 'The change being recorded at HM Land Registry. Nothing changes for you meanwhile.', usually: 'Several weeks to a few months', days: 120 },
};
const sentence = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Which of the client's waits belongs to which workstream, so it reads "With You". */
const CLIENT_WAIT_WS: Record<string, Workstream> = { id_check: 'id_aml', proof_of_funds: 'source_of_funds', property_forms: 'property_forms', mortgage_offer: 'mortgage', survey: 'survey', deposit: 'deposit', signed_documents: 'contract', funds: 'completion', insurance: 'completion' };

const MONEY_SAFE = 'Call us before you send any money. We will never change our bank details by email; if an email says we have, do not pay and call us on the number you already have.';

export interface PortalOptions { idProviderSendsLink?: boolean; idProviderLabel?: string; /** The proof-of-funds form can connect a bank (open-banking/index.ts). */ bankConnect?: boolean }

/** One task per thing waiting on the client, with the way to do it here. */
function task(s: MatterState, w: BriefWait, opts: PortalOptions): PortalTask {
  const id = `${w.key}:${w.subject ?? ''}`;
  const base = { id, since: s.waits.find((x) => x.key === w.key && x.subject === w.subject && !x.closedAt)?.openedAt ?? '' };
  switch (w.key) {
    case 'id_check': {
      const party = w.subject ? s.partyChecks[w.subject] : null;
      const target = party ?? s.idCheck;
      const who = party ? ` For ${party.label}` : '';
      if (target.link) return { ...base, title: `Identity Check${who}`, detail: 'A few minutes on your phone: photos of your ID and a selfie.', action: { type: 'link', url: target.link, label: 'Start Your ID Check' } };
      if (opts.idProviderSendsLink) return { ...base, title: `Identity Check${who}`, detail: `Look for the email from ${opts.idProviderLabel ?? 'our ID provider'} with your link. Tell us if you cannot find it.`, action: { type: 'reply', label: 'I Cannot Find The Email' } };
      return { ...base, title: `Identity Check${who}`, detail: 'Upload photos of your passport or driving licence, and a bank statement or bill from the last three months.', action: { type: 'upload', label: 'Upload ID', role: null } };
    }
    case 'proof_of_funds':
      return s.proofOfFunds.formUrl
        ? { ...base, title: 'Proof Of Funds', detail: `Tell us where the money for the purchase is coming from, and ${opts.bankConnect ? 'connect your bank or upload statements' : 'upload your statements'}.`, action: { type: 'link', url: s.proofOfFunds.formUrl, label: 'Open The Form' } }
        : { ...base, title: 'Proof Of Funds', detail: 'We will send you the form shortly.', action: { type: 'reply', label: 'Ask Us About It' } };
    case 'property_forms': {
      const forms = (s.propertyForms.forms.length ? s.propertyForms.forms : isLeasehold(s) ? ['TA6', 'TA10', 'TA7'] : ['TA6', 'TA10']).map((f) => FORM_NAMES[f] ?? f);
      return { ...base, title: 'Property Forms', detail: `Fill in and upload: ${forms.join(', ')}.`, action: { type: 'upload', label: 'Upload Forms', role: 'property_forms' } };
    }
    case 'signed_documents': {
      const deeds = unsignedDeeds(s);
      return { ...base, title: 'Documents To Sign', detail: `${deeds.length ? `To sign: ${deeds.map((d) => d.label).join(', ')}. ` : ''}Sign where shown (with a witness where asked) and post the originals to us. Upload a photo so we know they are coming.`, action: { type: 'upload', label: 'Upload A Copy', role: null } };
    }
    case 'mortgage_offer':
      return { ...base, title: 'Mortgage Offer', detail: 'Your lender sends us a copy too. If you have yours, upload it to save time.', action: { type: 'upload', label: 'Upload Your Offer', role: 'mortgage_offer' } };
    case 'survey':
      return { ...base, title: 'Survey', detail: 'Upload the report when you have it.', action: { type: 'upload', label: 'Upload Your Survey', role: 'survey' } };
    case 'deposit':
      return { ...base, title: 'Deposit', detail: MONEY_SAFE, action: { type: 'call', label: 'Call Us' } };
    case 'funds':
      return { ...base, title: 'Completion Money', detail: MONEY_SAFE, action: { type: 'call', label: 'Call Us' } };
    case 'insurance':
      return { ...base, title: 'Buildings Insurance', detail: 'Upload the schedule for buildings insurance that starts on exchange.', action: { type: 'upload', label: 'Upload The Schedule', role: null } };
    case 'client_decision':
      return { ...base, title: 'Your Decision', detail: `We need your instructions on ${w.what}. Reply to our email or call us.`, action: { type: 'reply', label: 'Reply To Us' } };
    case 'terms':
      return { ...base, title: 'Our Terms', detail: 'Read the client care letter we emailed you, then agree to it here. Ask us first about anything that is not clear.', action: { type: 'agree', label: 'I Agree To The Terms', startNow: 'Please start work now. I understand that if I cancel within 14 days of agreeing these terms, I pay a fair share for what you have done.' } };
    case 'tax_answers':
      return { ...base, title: 'Tax Questions', detail: 'We still need your answers to the tax questions. Reply to our email or call us.', action: { type: 'reply', label: 'Reply To Us' } };
    default:
      return { ...base, title: w.what.charAt(0).toUpperCase() + w.what.slice(1), detail: `We are waiting for ${w.what} from you.`, action: { type: 'upload', label: 'Upload', role: null } };
  }
}

export { SDLT_QUESTIONS, CGT_QUESTIONS } from '../../tax-questions';
import { SDLT_QUESTIONS, CGT_QUESTIONS } from '../../tax-questions';
function taxTask(s: MatterState, side: ClientPortalView['side']): PortalTask[] {
  if (s.exchange.exchangedAt) return [];
  // Asked from the start of the case: the questions are on the page from the day it opens.
  const since = s.stageHistory[0]?.at ?? '';
  if ((side === 'buyer' || ownerTax(s)) && !notLand(s) && !s.sdltFacts) return [{ id: 'tax:sdlt', title: 'Tax Questions', detail: 'A few questions that decide how much Stamp Duty you pay. Answer for everyone buying.', since, action: { type: 'questions', label: 'Answer The Questions', kind: 'sdlt', questions: SDLT_QUESTIONS } }];
  if (side === 'seller' && !s.cgtFacts) return [{ id: 'tax:cgt', title: 'Tax Questions', detail: 'Two questions about the property, so we can tell you if you need to report the sale to HMRC.', since, action: { type: 'questions', label: 'Answer The Questions', kind: 'cgt', questions: CGT_QUESTIONS } }];
  return [];
}

export function clientPortalView(s: MatterState, now: Date = new Date(), opts: PortalOptions = {}): ClientPortalView {
  const p = profileOf(s.transactionType);
  const b = caseBrief(s, now);
  const side = p.side as ClientPortalView['side'];
  const lc = lifecycle(s);
  const registers = profileFor(s).registration !== 'none';
  const stage = !registers && macroStageOf(s) === 'registration' ? 'completion' : macroStageOf(s);
  const steps = macroStagesFor(side).filter((x) => x !== 'registration' || registers);
  const here = steps.indexOf(stage);
  // Registration done (or the file closed): every step is done.
  const finished = lc === 'closed' || !!s.postCompletion?.ap1ConfirmedAt || (!registers && !!s.completion.confirmedAt);
  const journey: PortalStep[] = steps.map((k, i) => ({ key: k, label: MACRO_LABEL[k], state: finished || i < here ? 'done' : i === here ? 'current' : 'next' }));

  const onClient = b.waiting.filter((w) => w.role === 'client');
  // The tax questions are answered here, on the page: the wait for the answers is that same task, not a second one.
  const tax = taxTask(s, side);
  const withYou = new Set(onClient.map((w) => CLIENT_WAIT_WS[w.key]).filter(Boolean));
  const progress: PortalProgress[] = workstreams(s, now)
    .filter((w) => w.status !== 'not_applicable' && CLIENT_WS[w.id])
    .map((w) => {
      const state: PortalProgress['state'] = w.status === 'complete' || (w.settled && !!s.exchange.exchangedAt) /* after exchange, our own follow-ups (telling the lender a new date) do not reopen it for the client */ ? 'done' : withYou.has(w.id) ? 'with_you' : w.status === 'not_started' ? 'not_started' : 'in_progress';
      const t = (side === 'seller' ? ABOUT_SELLER[w.id] : side === 'owner' ? ABOUT_OWNER[w.id] : undefined) ?? ABOUT[w.id];
      // Who has it: the oldest thing still owed on it (the client's own first), else us while it is under way.
      const owed = b.waiting.filter((x) => WAIT_WS[x.key]?.includes(w.id)).sort((a, z) => (a.role === 'client' ? -1 : 0) - (z.role === 'client' ? -1 : 0) || z.sinceCalendarDays - a.sinceCalendarDays);
      const first = owed[0];
      const opened = first ? s.waits.find((x) => x.key === first.key && x.subject === first.subject && !x.closedAt)?.openedAt ?? null : null;
      // Late is ours to say of others; what is with the client is For You, not "taking longer than usual".
      const late = !!(first && first.role !== 'client' && t?.days !== undefined && first.sinceCalendarDays > t.days);
      const expected = opened && t?.days !== undefined && !late && first?.role !== 'client' ? new Date(new Date(opened).getTime() + t.days * 86_400_000).toISOString().slice(0, 10) : null;
      return {
        id: w.id,
        label: CLIENT_WS[w.id]!,
        state,
        about: t?.about ?? '',
        withWho: state === 'done' ? null : first ? sentence(first.who) : state === 'in_progress' ? 'Us' : null,
        usually: t?.usually ?? null,
        since: state === 'done' ? null : opened,
        expected: state === 'done' ? null : expected,
        longerThanUsual: state !== 'done' && late,
        chased: state === 'done' || !first || first.role === 'client' ? 0 : first.chasesSent,
      };
    });

  const byWho = new Map<string, string[]>();
  for (const w of b.waiting.filter((x) => x.role !== 'client')) byWho.set(w.who, Array.from(new Set([...(byWho.get(w.who) ?? []), w.what])));

  return {
    side,
    transaction: b.transactionLabel,
    lifecycle: lc,
    leasehold: isLeasehold(s),
    work: side !== 'owner' ? null : s.transactionType === 'deed_registration' ? 'deed' : s.transactionType === 'transfer_of_equity' ? 'transfer' : 'remortgage',
    jobWord: deedJob(s.deedJob)?.word ?? null,
    deedWord: deedJob(s.deedJob)?.deed ?? null,
    clientPays: jobMoney(s) > 0,
    owesMortgage: side !== 'buyer' && (s.redemption.status !== 'not_required' || s.lenderConsent.status !== 'not_required'),
    newLoan: newLending(s),
    hasLender: !!s.hasLender,
    closed: lc === 'aborted' || lc === 'closed',
    journey,
    stage,
    stageLabel: lc === 'aborted' ? 'Closed' : MACRO_LABEL[stage],
    progress,
    tasks: lc === 'aborted' || finished || ['completed', 'post_completion'].includes(lc) ? [] : [...tax, ...onClient.filter((w) => !(w.key === 'tax_answers' && tax.length)).map((w) => task(s, w, opts))],
    waitingOnOthers: [...byWho].map(([who, what]) => ({ who, what })),
    dates: { targetExchange: b.milestones.targetExchangeDate, exchanged: b.milestones.exchangedAt, completion: b.milestones.completionDate, targetCompletion: b.milestones.targetCompletionDate, completed: b.milestones.completedAt },
  };
}
