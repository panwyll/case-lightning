/**
 * What an issue's form opens with (docs/spec/issues.md "The form"): the facts the outcome is judged against, the outcomes
 * this case can record, and what the case already gives for each. Pure: the panel draws it, the walk reads it.
 */
import type { EngineState, IssueCatalogue, IssueRow, IssueStepView, ResolutionField } from '@/app/shared/engine/types';

export interface IssueFact { label: string; value: string; flag?: boolean }
export interface OutcomeChoice { key: string; label: string; resolution: string; /** An answer that settles nothing yet (the lender asks for more): its own action, not an outcome. */ action?: IssueStepView }

const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' });
type Offer = { lender?: string | null; amountPennies?: number | null; expiryDate?: string | null } | null;
const offerOf = (s: EngineState): Offer => s.mortgage?.facts as Offer;
const sideOf = (s: EngineState): 'buyer' | 'seller' | 'owner' => (/_sale$/.test(s.transactionType ?? '') ? 'seller' : /_purchase$/.test(s.transactionType ?? '') || !s.transactionType ? 'buyer' : 'owner');

/** A letter to the lender has gone and nothing has come back since. */
export const lenderAwaited = (i: Pick<IssueRow, 'writtenTo' | 'lenderReply'>): boolean => !!i.writtenTo?.lender && !(i.lenderReply && i.lenderReply.at >= i.writtenTo.lender);
/** What the lender said last, while that is still where things stand. */
export const lenderSaid = (i: Pick<IssueRow, 'writtenTo' | 'lenderReply'>): 'information' | 'declined' | null => (i.lenderReply && !(i.lenderReply.answer === 'information' && lenderAwaited(i)) ? i.lenderReply.answer : null);

const MORTGAGE = new Set(['lender_approval', 'mortgage_condition_outstanding', 'mortgage_offer_outstanding', 'mortgage_offer_expiring', 'mortgage_offer_expired', 'mortgage_offer_expiry_unknown', 'mortgage_at_risk', 'valuation_issue', 'lender_funds_delayed']);
const MONEY = new Set(['deposit_issue', 'completion_funds_shortfall', 'valuation_issue', 'undervalue_transfer', 'sdlt_basis']);
/** The facts an issue is dealt with against, whatever its outcome. */
export function issueFacts(s: EngineState, i: IssueRow): IssueFact[] {
  const out: IssueFact[] = [], o = offerOf(s);
  if (MONEY.has(i.kind) && s.purchasePricePennies != null) out.push({ label: 'Price', value: gbp(s.purchasePricePennies) });
  if (MORTGAGE.has(i.kind) && o && sideOf(s) !== 'seller') {
    const words = [o.lender, o.amountPennies ? gbp(o.amountPennies) : null, o.expiryDate ? `expires ${day(o.expiryDate)}` : null].filter(Boolean);
    if (words.length) out.push({ label: 'Mortgage Offer', value: words.join(', ') });
  }
  if (i.kind === 'deposit_issue' && s.deposit?.contractPennies) out.push({ label: 'Contract Deposit', value: gbp(s.deposit.contractPennies) });
  if (i.lenderReply) out.push({ label: i.lenderReply.answer === 'declined' ? 'Lender Declined' : 'Lender Requested', value: `${day(i.lenderReply.at)}: ${i.lenderReply.note}`, flag: i.lenderReply.answer === 'declined' });
  return out;
}
/** What the case has now for the thing an outcome changes. */
export function outcomeFacts(s: EngineState, resolution: string, vals: Record<string, string>): IssueFact[] {
  const o = offerOf(s), price = s.purchasePricePennies, out: IssueFact[] = [];
  const num = (k: string) => { const n = Math.round(Number((vals[k] ?? '').replace(/[^0-9.]/g, '')) * 100); return n > 0 ? n : null; };
  if (resolution === 'price_reduced' && price != null) {
    out.push({ label: 'Current Price', value: gbp(price) });
    const to = num('newPrice');
    if (to) out.push(to < price ? { label: 'Reduction', value: gbp(price - to) } : { label: 'Reduction', value: 'The new price is not below the current price', flag: true });
  }
  if (resolution === 'buyer_covers_shortfall' || resolution === 'revaluation_upheld' || resolution === 'retention_agreed' || resolution === 'deposit_agreed' || resolution === 'indemnity_policy') {
    if (price != null) out.push({ label: 'Price', value: gbp(price) });
    const d = resolution === 'deposit_agreed' ? num('deposit') : null;
    if (d && price) out.push({ label: 'Of The Price', value: `${Math.round((d / price) * 1000) / 10}%` });
    const c = resolution === 'indemnity_policy' ? num('cover') : null;
    if (c && price && c < price) out.push({ label: 'Limit', value: 'Below the price', flag: true });
  }
  if ((resolution === 'offer_extended' || resolution === 'expiry_recorded') && o) {
    if (o.expiryDate) out.push({ label: 'Current Expiry', value: day(o.expiryDate) });
    const by = s.exchange?.completionDate ?? s.targetCompletionDate;
    if (by) out.push({ label: s.exchange?.completionDate ? 'Completion' : 'Target Completion', value: day(by), flag: !!vals.newExpiry && vals.newExpiry < by.slice(0, 10) });
  }
  if ((resolution === 'new_lender' || resolution === 'revised_offer') && o?.lender) out.push({ label: 'Current Offer', value: [o.lender, o.amountPennies ? gbp(o.amountPennies) : null].filter(Boolean).join(', ') });
  if (resolution === 'dates_replanned') {
    if (s.targetExchangeDate && !s.exchange?.exchangedAt) out.push({ label: 'Target Exchange', value: day(s.targetExchangeDate) });
    if (s.targetCompletionDate) out.push({ label: 'Target Completion', value: day(s.targetCompletionDate) });
  }
  if (resolution === 'completed_late' && s.exchange?.completionDate) out.push({ label: 'Contract Date', value: day(s.exchange.completionDate) });
  return out;
}

const LENDERS = new Set(['lender_confirmed', 'lender_conditions', 'revised_offer', 'new_lender', 'condition_satisfied', 'offer_extended', 'expiry_recorded']);
/** An outcome the case can still have: no price to cut after exchange, no lender's answer without a lender. */
function possible(s: EngineState, r: string): boolean {
  const side = sideOf(s), exchanged = !!s.exchange?.exchangedAt;
  if (LENDERS.has(r) && (side === 'seller' || !s.hasLender)) return false;
  if ((r === 'new_lender' || r === 'revised_offer') && exchanged) return false;
  if (r === 'revaluation_upheld' && side === 'seller') return false;
  if (r === 'price_reduced' && (side === 'owner' || exchanged)) return false;
  if ((r === 'buyer_covers_shortfall' || r === 'retention_agreed' || r === 'works_before_exchange') && side === 'owner') return false;
  if (r === 'works_before_exchange' && exchanged) return false;
  if (r === 'dates_replanned' && s.completion?.confirmedAt) return false;
  return true;
}
/**
 * The outcomes offered: the issue's own, under the names its steps give them, then the rest its kind can end in. An event
 * with its own route (a caution, a short sale) offers that route's and no more. Resolved Another Way is always last.
 */
export function outcomeChoices(s: EngineState, i: IssueRow, steps: IssueStepView[], cat: Pick<IssueCatalogue, 'kinds' | 'resolutions'>): OutcomeChoice[] {
  const all = cat.kinds.find((k) => k.kind === i.kind)?.resolutions ?? ['other'];
  const title = (r: string) => cat.resolutions.find((x) => x.id === r)?.title ?? r;
  const out: OutcomeChoice[] = [];
  const declined = i.kind === 'lender_approval' && i.lenderReply?.answer === 'declined';
  for (const x of steps) {
    // A point for a lender proves there is one, whether or not the case is down as mortgaged (a private loan, a deed the lender must agree).
    const lenders = i.kind === 'lender_approval' && LENDERS.has(x.kind === 'outcome' ? x.resolution : '');
    if (x.kind === 'outcome' && all.includes(x.resolution) && (lenders || possible(s, x.resolution) || sideOf(s) === 'seller')) {
      if ((x.resolution === 'price_reduced' || x.resolution === 'new_lender' || x.resolution === 'revised_offer') && !lenders && !possible(s, x.resolution)) continue;
      // Refused: what is left is another lender, or the end of it, unless the lender changes its mind.
      if (x.resolution === 'new_lender' && i.kind === 'lender_approval' && !declined) continue;
      if (declined && (x.resolution === 'lender_conditions' || x.resolution === 'revised_offer')) continue;
      out.push({ key: x.id, label: x.label, resolution: x.resolution });
    } else if (x.kind === 'action' && x.id.startsWith('reply:') && !declined) out.push({ key: x.id, label: x.label, resolution: '', action: x });
  }
  const own = out.some((o) => o.resolution), routed = !!i.event && own;
  if (i.kind !== 'lender_approval' && !routed) for (const r of all) if (r !== 'other' && possible(s, r) && !out.some((o) => o.resolution === r)) out.push({ key: `res:${r}`, label: title(r), resolution: r });
  if (!out.some((o) => o.resolution === 'other') && all.includes('other')) out.push({ key: 'res:other', label: title('other'), resolution: 'other' });
  return out;
}

const TODAY = new Set(['Received On', 'Date Of Reply', 'Confirmed On', 'Advised On', 'Completed On', 'Sent On', 'Satisfied On']);
/** What the case already gives for an outcome's fields, as the fields hold it. A date printed on a document is left to be read from it. */
export function outcomeValues(s: EngineState, fields: ResolutionField[], today: string): Record<string, string> {
  const v: Record<string, string> = {};
  for (const f of fields) {
    if (f.key === 'on' && TODAY.has(f.label)) v.on = today;
    if (f.key === 'cover' && s.purchasePricePennies != null) v.cover = String(s.purchasePricePennies / 100);
  }
  return v;
}
/** The document an outcome asks for, by the name its step gives it ("Upload Board Minute" asks for the Board Minute). */
export const fieldLabel = (f: ResolutionField, choice: string): string => (f.key === 'documentId' && f.label === 'Document' ? /^Upload (.+)$/.exec(choice)?.[1] ?? 'Document' : f.label);
export const submitLabel = (choice: OutcomeChoice, i: IssueRow): string => (i.kind === 'lender_approval' && choice.resolution.match(/^(lender_|revised)/) ? 'Record Reply' : /^(Record|Confirm)\b/.test(choice.label) ? choice.label : 'Record');
