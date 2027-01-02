/**
 * A message waiting for someone to send it is written from the case as it stood. The case moves on while it waits, so this
 * is the one place that says, for every kind of waiting message: is it still true (`overtaken`), and what does it say now
 * (`currentDetail`). Overtaken: the engine takes it back (machine.ts automatic). Still true: the task's title, its preview
 * and the send itself all read the current words, never the words from when it was first drafted (docs/spec/triggers.md).
 *
 * News for the client is one email, not one per step: what happens while an update waits joins it (`joinNews`).
 */
import { COUNTERPARTY_MILESTONES, counterpartyNotice, counterpartyStatus, type CounterpartyMilestone } from './counterparty-status';
import { depositAsked } from './draft-transfer';
import { deedJob } from './deed-jobs';
import { profileOf } from './transactions';
import { searchNameOf } from '../comms/templates';
import { deedSigned, isResolved, newLending, type MatterState, type ProposalState, type SignedDocument } from './types';

type Detail = Record<string, unknown>;
const prettyDate = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// ───────────────────────── what comes next, in the client's words ─────────────────────────

/** What happens next, by the stage the case is in and whose side we act for: one sentence in the client's update. */
const STAGE_NEXT: Record<'buyer' | 'seller' | 'owner', Record<string, string>> = {
  buyer: {
    instruction: 'Once your identity and source-of-funds checks are complete, we will obtain the contract papers and order the searches.',
    pre_contract: 'Once we have the contract papers and search results, we will raise enquiries with the seller\'s solicitor and report to you before exchange.',
    contract_review: 'We will now send you our report on title. We can exchange contracts once you have read it and we hold your deposit.',
    pre_exchange: 'We can exchange contracts once you have read the report and authorised exchange, and we hold your deposit.',
  },
  seller: {
    instruction: "Once your identity check is complete and we have your property forms, we will send the contract papers to the buyer's solicitor.",
    pre_contract: "The buyer's solicitor will now carry out searches and raise enquiries. We will contact you where we need information to answer them.",
    contract_review: "We can exchange contracts once the buyer's solicitor has accepted the replies and you have signed the contract.",
    pre_exchange: 'We can exchange contracts once you have signed the contract and the buyer is ready.',
  },
  owner: {
    instruction: 'Once your identity check and the searches your lender requires are complete, we will report to the lender and send you the mortgage deed to sign.',
    pre_contract: 'Once we have reviewed the title and the searches, we will report to the lender and send you the mortgage deed to sign.',
    contract_review: 'We will now report to the lender and send you the mortgage deed to sign.',
  },
};

/** A transfer or a deed on its own has no lender's report and often no mortgage deed: what comes next, in its own words. */
function ownerNext(s: MatterState): Record<string, string> {
  const job = deedJob(s.deedJob);
  const sign = job ? (job.deed ? `we will send you ${job.deed} to sign` : 'we will make the application') : `we will send you the transfer deed${newLending(s) ? ' and the new mortgage deed' : ''} to sign`;
  const settled = job ? `the paperwork for your ${job.word} is agreed` : s.lenderConsent.status !== 'not_required' ? 'your lender has agreed' : 'the title is checked';
  return { instruction: `Once your identity check is complete and ${settled}, ${sign}.`, pre_contract: `Once ${settled}, ${sign}.`, contract_review: `${sign.charAt(0).toUpperCase()}${sign.slice(1)}.` };
}

/** A purchase before exchange: only what is still to come, so an update never waits for something it has just said is done. */
function buyerNext(s: MatterState): string | null {
  const and = (xs: string[]) => listOf(xs);
  if (s.stage === 'instruction') {
    const checks = [!isResolved(s.idCheck.status) ? 'identity' : null, !(s.proofOfFunds.status === 'reviewed' && s.proofOfFunds.resolution === 'approve') ? 'source-of-funds' : null].filter((x): x is string => !!x);
    if (!checks.length) return s.title.documentId ? 'We will now order the searches and review the contract papers.' : 'We will now obtain the contract papers and order the searches.';
    return `Once your ${and(checks)} check${checks.length > 1 ? 's are' : ' is'} complete, we will obtain the contract papers and order the searches.`;
  }
  if (s.stage === 'pre_contract') {
    const back = s.requiredSearches.length > 0 && s.requiredSearches.every((t) => isResolved(s.searches[t]?.status));
    const asked = Object.values(s.enquiries).some((q) => q.status === 'raised');
    const wait = [!s.title.documentId ? 'the contract papers' : null, !back ? 'the search results' : null].filter((x): x is string => !!x);
    if (wait.length) return `Once we have ${and(wait)}, we will ${asked ? "complete our enquiries with the seller's solicitor" : "raise any enquiries with the seller's solicitor"} and report to you before exchange.`;
    return asked ? "Once we have the replies to our enquiries, we will report to you before exchange." : 'We will now complete our review and report to you before exchange.';
  }
  return null;
}

/** What comes next, once: one sentence for the stage, and the target date if there is one still to come. */
export function nextStepFor(s: MatterState, now: Date): string {
  const { side, hasExchange } = profileOf(s.transactionType);
  const next = side === 'owner' && s.transactionType !== 'remortgage' ? ownerNext(s) : STAGE_NEXT[side];
  const date = hasExchange ? s.targetExchangeDate : s.targetCompletionDate;
  const target = date && date.slice(0, 10) >= now.toISOString().slice(0, 10) ? date : null;
  return `${(side === 'buyer' ? buyerNext(s) : null) ?? next[s.stage] ?? 'We will be in touch as the next piece comes in.'}${target ? ` We are working towards ${hasExchange ? 'exchange' : 'completion'} around ${new Date(target).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.` : ''}`;
}

// ───────────────────────── news for the client ─────────────────────────

export interface NewsItem { template: string; context: Detail; key: string; at: string; agentTemplate?: string }
/** Updates that only tell the client something: these are put together. Anything that asks for something, or carries a file, goes alone. */
const NEWS = new Set(['searches_ordered', 'searches_all_back', 'enquiries_raised', 'mortgage_offer_checked', 'progress_update', 'chase_update']);
export const isNews = (detail: Detail): boolean => !detail.kind && typeof detail.template === 'string' && NEWS.has(detail.template) && !detail.attachDocumentId && !detail.attachFileIds;
export const newsItems = (detail: Detail, key: string, at: string): NewsItem[] =>
  Array.isArray(detail.news) ? detail.news as NewsItem[] : isNews(detail) ? [{ template: String(detail.template), context: (detail.context ?? {}) as Detail, key, at, ...(typeof detail.agentTemplate === 'string' ? { agentTemplate: detail.agentTemplate } : {}) }] : [];

const payloadOf = (i: NewsItem): Detail => (i.context.payload ?? {}) as Detail;
function newsHolds(s: MatterState, i: NewsItem): boolean {
  // Exchange and completion are news of their own, and bigger: what happened before them is no longer worth an email.
  if (s.completion.confirmedAt && i.at < s.completion.confirmedAt) return false;
  if (s.exchange.exchangedAt && i.at < s.exchange.exchangedAt) return false;
  const back = s.requiredSearches.length > 0 && s.requiredSearches.every((t) => isResolved(s.searches[t]?.status));
  const asking = Object.values(s.enquiries).filter((q) => q.status === 'raised');
  switch (i.template) {
    // Once everything is in, that the searches went out is no longer news.
    case 'searches_ordered': return !back && s.stage !== 'contract_review' && ((i.context.searches as string[] | undefined) ?? []).every((t) => !!s.searches[t]);
    case 'searches_all_back': return back;
    case 'enquiries_raised': return asking.length > 0;
    case 'mortgage_offer_checked': return isResolved(s.mortgage.status);
    case 'chase_update': { const p = payloadOf(i); return s.waits.some((w) => w.key === p.waitKey && w.subject === (p.subject ?? '') && !w.closedAt); }
    case 'progress_update':
      if (i.context.eventType === 'proof_of_funds_reviewed') return s.proofOfFunds.status === 'reviewed' && s.proofOfFunds.resolution === 'approve';
      if (i.context.eventType === 'title_reviewed') return isResolved(s.title.status);
      return asking.length === 0 && (back || !s.requiredSearches.length);
    default: return true;
  }
}

const listOf = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** One piece of news as a few words (the subject line and the task) and as its paragraph. */
function newsWords(s: MatterState, i: NewsItem): { done: string; line: string } {
  const searches = (): string => listOf(((i.context.searches as string[] | undefined) ?? []).map((t) => `the ${searchNameOf(t).replace(/^the /i, '')}`));
  switch (i.template) {
    case 'searches_ordered': return { done: 'searches ordered', line: `We have ordered ${searches() || 'the searches'}. Results usually take two to three weeks.` };
    case 'searches_all_back': return { done: 'all searches received', line: `We have received and reviewed all of the searches${searches() ? `: ${searches()}` : ''}.` };
    case 'enquiries_raised': return { done: 'enquiries raised', line: String(i.context.enquiryLine ?? 'We have raised enquiries and will update you on the replies.') };
    case 'mortgage_offer_checked': return { done: 'mortgage offer checked', line: 'We have received and reviewed your mortgage offer. The conditions are satisfactory.' };
    case 'chase_update': return { done: 'progress update', line: `We are waiting for ${i.context.waitingOn} to respond on ${i.context.waitingFor}. We have chased them again${i.context.nextChase ? ` and will do so again on ${i.context.nextChase} if we have not heard` : ''}.` };
    default: return { done: String(i.context.done ?? 'progress update'), line: String(i.context.doneLine ?? '') };
  }
}
const unique = (xs: string[]): string[] => [...new Set(xs.filter(Boolean))];

/** The update as one message: a single piece of news keeps its own template; several become one progress update. */
export function composeNews(s: MatterState, items: NewsItem[], now: Date): Detail {
  const held = items.filter((i) => newsHolds(s, i));
  // "Investigations complete" says the searches are in: not said twice.
  const phase = held.some((i) => i.context.eventType === 'stage_advanced');
  const news = phase ? held.filter((i) => i.template !== 'searches_all_back') : held;
  const from = news.length ? news : items;
  const agent = from.find((i) => i.agentTemplate);
  const forAgent = agent ? { agentTemplate: agent.agentTemplate, partyContext: agent.context } : {};
  if (from.length === 1) return { template: from[0].template, context: from[0].template === 'progress_update' ? { ...from[0].context, nextStep: nextStepFor(s, now) } : from[0].context, ...forAgent, news: from };
  const words = from.map((i) => newsWords(s, i));
  const named = unique(words.map((w) => w.done).filter((d) => d !== 'progress update'));
  return {
    template: 'progress_update',
    context: { eventType: 'news', done: named.length ? listOf(named) : 'progress update', doneLine: unique(words.map((w) => w.line)).join('\n\n'), nextStep: nextStepFor(s, now), transaction: profileOf(s.transactionType).side === 'seller' ? 'sale' : 'purchase' },
    ...forAgent,
    news: from,
  };
}

// ───────────────────────── what a waiting message says now ─────────────────────────

const str = (d: Detail, k: string): string | null => (typeof d[k] === 'string' ? d[k] as string : null);
const milestonesOf = (d: Detail): CounterpartyMilestone[] => (Array.isArray(d.milestones) ? d.milestones : [d.milestone]) as CounterpartyMilestone[];
const noticeTitle = (keys: CounterpartyMilestone[]): string => {
  // Ready to exchange says it all: the rest is in the lines under it.
  const use = keys.includes('ready_to_exchange') ? ['ready_to_exchange'] : keys;
  return use.map((k) => COUNTERPARTY_MILESTONES.find((m) => m.key === k)?.title ?? '').filter(Boolean).map((t, n) => (n ? t.charAt(0).toLowerCase() + t.slice(1) : t)).join(' and ');
};
const standing = (s: MatterState, now: Date, d: Detail): CounterpartyMilestone[] => {
  const to = d.to as 'seller_solicitor' | 'estate_agent';
  const c = counterpartyStatus(s, now, to);
  return milestonesOf(d).filter((k) => { const m = COUNTERPARTY_MILESTONES.find((x) => x.key === k); return !m || m.when(s, c); });
};
/** The update to the other side, for these milestones, as our side stands now. */
export function counterpartyDetail(s: MatterState, now: Date, to: 'seller_solicitor' | 'estate_agent', keys: CounterpartyMilestone[], property: string | null): Detail {
  const title = noticeTitle(keys);
  const key = keys.includes('ready_to_exchange') ? 'ready_to_exchange' : keys[0];
  return { to, milestone: key, milestones: keys, title, property, ...counterpartyNotice(s, now, { key, to, title }, property) };
}
/** The case's own milestones only: a letter that a file has stopped, or a death, is fixed as written. */
const isMilestone = (d: Detail): boolean => !d.letter && milestonesOf(d).every((k) => COUNTERPARTY_MILESTONES.some((m) => m.key === k));

export const completionLine = (s: MatterState): string => (s.targetCompletionDate ? `, with completion on ${prettyDate(s.targetCompletionDate)} or the date we agree with you` : '');

/** What this waiting message says and covers as the case stands now. Words a person has edited are theirs, and stay. */
export function currentDetail(s: MatterState, now: Date, p: Pick<ProposalState, 'action' | 'detail' | 'dedupKey' | 'proposedAt' | 'status'>): Detail {
  const d = p.detail as Detail;
  if (p.status === 'approved' || d.edited) return d;
  const ctx = (d.context ?? {}) as Detail;
  if (p.action === 'client_update' && isNews(d)) {
    const { template: _t, context: _c, news: _n, agentTemplate: _a, partyContext: _p, ...rest } = d;
    return { ...rest, ...composeNews(s, newsItems(d, p.dedupKey, p.proposedAt), now) };
  }
  if (p.action === 'client_update' && d.template === 'deposit_request') return { ...d, context: { ...ctx, depositAmount: depositAsked(s) } };
  if (p.action === 'client_update' && d.template === 'exchange_authority_request') return { ...d, context: { ...ctx, completionLine: completionLine(s) } };
  if (p.action === 'counterparty_update' && isMilestone(d)) {
    const keys = standing(s, now, d);
    const property = str(d, 'property') ?? (str(d, 'subject')?.includes(': ') ? str(d, 'subject')!.split(': ')[0] : null);
    return keys.length ? { ...d, ...counterpartyDetail(s, now, d.to as 'seller_solicitor', keys, property === "Our client's transaction" ? null : property) } : d;
  }
  // A chase for several replies is for those still not in.
  if (p.action === 'chase' && !d.kind && Array.isArray(d.alsoSubjects)) {
    const out = [String(d.subject ?? ''), ...d.alsoSubjects as string[]].filter((x) => s.waits.some((w) => !w.closedAt && w.key === d.waitKey && w.subject === x));
    if (out.length) return { ...d, subject: out[0], alsoSubjects: out.slice(1), context: { ...ctx, subject: out[0] } };
  }
  return d;
}

// ───────────────────────── overtaken ─────────────────────────

/** A request whose thing has come, or whose answer has been given another way. */
const ANSWERED: Record<string, (s: MatterState, d: Detail, p: ProposalState) => boolean> = {
  request_contract_pack: (s) => !!s.title.documentId,
  request_completion_information: (s) => !!s.completionInformation,
  request_signed_transfer: (s) => !!s.deeds.transferDatedAt,
  request_management_pack: (s) => !['not_started', 'requested'].includes(s.managementPack.status),
  request_redemption_statement: (s) => !['not_started', 'requested'].includes(s.redemption.status),
  request_lender_consent: (s) => !['not_started', 'requested'].includes(s.lenderConsent.status),
  request_discharge: (s) => s.redemption.status === 'discharged',
  property_forms_request: (s) => s.propertyForms.status === 'received',
  deposit_request: (s) => s.deposit.received,
  buildings_insurance_request: (s) => !!s.preCompletion.insuranceConfirmedAt,
  exchange_authority_request: (s) => s.clientDecisions.exchange_authority?.decision === 'authorised' || !!s.exchange.exchangedAt,
  ownership_basis_request: (s) => !!s.clientDecisions.ownership_basis || s.parties < 2,
  balance_request: (s) => !!s.completion.confirmedAt,
  terms_request: (s) => !!s.terms,
  // A newer statement has been drawn up: the old figures never go.
  completion_statement: (s, d, p) => !!s.completion.statementGeneratedAt && s.completion.statementGeneratedAt > p.proposedAt,
  exchanged: (s) => !!s.completion.confirmedAt,
  exchanged_agent: (s) => !!s.completion.confirmedAt,
  mortgage_change_query: (s) => !s.hasLender,
  mortgage_status_client: (s) => !s.hasLender,
  request_survey_report: (s) => s.survey.status === 'client_satisfied',
};

/** Why a waiting message no longer makes sense, or null while it does. The sentence goes on the case's record. */
export function overtaken(s: MatterState, now: Date, p: ProposalState): string | null {
  if (p.status !== 'pending') return null;
  const d = p.detail as Detail;
  const template = str(d, 'template');
  // What it was about has been settled, or taken back.
  const about = str(d, 'issueId') ? s.issues[str(d, 'issueId')!] : /^(?:request_survey_report|mortgage_status_client|mortgage_change_query):(.+)$/.exec(p.dedupKey) ? s.issues[p.dedupKey.slice(p.dedupKey.indexOf(':') + 1)] : null;
  if (about && about.status !== 'open' && about.status !== 'negotiating' && !about.title.startsWith("Seller's forms:")) return about.status === 'withdrawn' ? 'what it was about has been withdrawn.' : 'what it was about has been settled.';
  if (p.action === 'chase' && !d.kind) {
    const subjects = [String(d.subject ?? ''), ...((d.alsoSubjects as string[] | undefined) ?? [])];
    return s.waits.some((w) => !w.closedAt && w.key === d.waitKey && subjects.includes(w.subject)) ? null : 'what was being chased has arrived.';
  }
  if (p.action === 'search_order') {
    const t = String(d.searchType ?? p.subject ?? '');
    return s.searches[t] ? 'the search has been ordered.' : s.requiredSearches.includes(t as never) ? null : 'the search is no longer needed.';
  }
  if (p.action === 'counterparty_update') {
    if (!isMilestone(d)) return null;
    return s.exchange.exchangedAt || s.completion.confirmedAt ? 'contracts have been exchanged.' : standing(s, now, d).length ? null : 'it is no longer the position.';
  }
  if (p.action === 'client_update' && d.kind === 'signing_pack') {
    const docs = (d.documents as SignedDocument[] | undefined) ?? [];
    if (docs.length && docs.every((x) => deedSigned(s, x) || s.signing.documents.includes(x))) return 'the documents have been sent or signed.';
    // One pack at a time: a fuller one is waiting.
    return Object.values(s.proposals).some((q) => { const o = (q.detail as { kind?: string; documents?: string[] }); return q.status === 'pending' && q.eventId !== p.eventId && o.kind === 'signing_pack' && (o.documents ?? []).length > docs.length && docs.every((x) => (o.documents ?? []).includes(x)); }) ? 'a fuller signing pack is waiting.' : null;
  }
  if (p.action === 'client_update' && isNews(d)) return newsItems(d, p.dedupKey, p.proposedAt).some((i) => newsHolds(s, i)) ? null : 'the case has moved on.';
  return template && ANSWERED[template]?.(s, d, p) ? 'it has been answered, or is no longer needed.' : null;
}

/** Whether a waiting message already covers this (its own key, or one put together with it). */
export const covers = (p: Pick<ProposalState, 'dedupKey' | 'detail'>, key: string): boolean => p.dedupKey === key
  || newsItems(p.detail as Detail, p.dedupKey, '').some((i) => i.key === key)
  || (Array.isArray((p.detail as Detail).milestones) && ((p.detail as Detail).milestones as string[]).some((m) => `cp:${m}:${String((p.detail as Detail).to)}` === key));
