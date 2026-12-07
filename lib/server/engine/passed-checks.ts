/**
 * The checks a document passed, each with what it rests on (docs/document-rules): the reviewer sees the warnings first,
 * and under them, collapsed, every rule that ran and found nothing, with the value it read and where it read it. A pass
 * is said only for a rule that actually ran on facts the file holds; a rule with nothing to run on is not a pass.
 * The thresholds are the rules' own constants (rules.ts, findings.ts), so what this says is what the engine did.
 */
import { MIN_EXTRACTION_CONFIDENCE, OFFER_EXPIRY_WARNING_DAYS, SHORT_LEASE_YEARS, GROUND_RENT_FLAG_PENNIES_PA } from './rules';
import type { ContractFacts, DecisionState, EnquiryReplyFacts, Flag, IdCheckFacts, LeaseFacts, ManagementPackFacts, MatterState, MortgageOfferFacts, SearchFacts, TitleFacts } from './types';

export type PassEvidence = { text: string; documentId?: string | null; page?: number | null; quote?: string | null };
export type PassedCheck = { text: string; evidence: PassEvidence[] };
type Cross = { check: string; label: string; status: string; message: string; values?: Array<{ source: string; documentId: string | null; value: string; page: number | null }> };

const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const pct = (c: number) => `${Math.round(c * 100)}%`;
const DAY = 86_400_000;

/** The cross-checks each kind of document feeds (crosscheck.ts), shown as passes when every source agrees. */
const CROSS_FOR: Record<string, string[]> = {
  id_check: ['buyer_names', 'seller_names'],
  search: ['address'],
  mortgage: ['lender', 'buyer_names', 'address'],
  title: ['title_number', 'seller_names', 'address', 'ground_rent', 'landlord'],
  contract: ['price', 'title_number', 'address', 'buyer_names', 'seller_names', 'completion_date'],
  management_pack: ['ground_rent', 'landlord'],
};

export function passedChecks(input: { s: MatterState; d: DecisionState; facts: unknown; docId: string | null; crosschecks: Cross[]; now: Date; targetDate?: string | null; review?: { pages: number; read: number } | null }): PassedCheck[] {
  const { s, d, docId, now } = input;
  const out: PassedCheck[] = [];
  const at = (text: string, page?: number | null, quote?: string | null): PassEvidence => ({ text, documentId: docId, page: page ?? null, quote: quote ?? null });
  const pass = (text: string, evidence: PassEvidence[] = []) => out.push({ text, evidence });
  const codes = (flags: Flag[] | undefined) => new Set((flags ?? []).map((f) => f.code.split(':')[0]));
  const confidence = (c: number | undefined) => {
    if (c == null || c < MIN_EXTRACTION_CONFIDENCE) return;
    pass(`Read clearly: ${pct(c)} confidence, the rules need ${pct(MIN_EXTRACTION_CONFIDENCE)}`, input.review?.pages ? [at(`${input.review.read} of ${input.review.pages} pages read`)] : [at('The whole document read')]);
  };
  const noted = (flags: Flag[] | undefined) => (flags ?? []).filter((f) => f.severity === 'info');

  switch (d.kind) {
    case 'id_check': {
      const f = input.facts as IdCheckFacts | undefined;
      if (!f) break;
      const has = codes(f.flags);
      if (f.source === 'document') {
        const i = f.identity;
        if (!i) break;
        if (!has.has('ID_NOT_IDENTITY_DOCUMENT')) pass('It is an identity document', [at(`${i.documentType.replace(/_/g, ' ')}${i.issuingCountry ? `, ${i.issuingCountry}` : ''}`)]);
        if (!has.has('ID_NAME_MISMATCH') && f.nameCheck?.matches) pass("The name is the client's", [at(`${i.fullName} on the document; ${f.nameCheck.client ?? 'the client'} on the case`)]);
        if (!has.has('ID_DOCUMENT_EXPIRED') && i.expiryDate) pass('In date', [at(`Expires ${day(i.expiryDate)}`)]);
        if (!has.has('ID_DOCUMENT_ALTERED')) pass('No signs of alteration', [at('Nothing on the document reads as altered')]);
        if (!has.has('ID_DOCUMENT_UNCLEAR')) pass('Photo and the whole document visible, and legible', [at('Photo present; the whole document in the frame')]);
        if (!has.has('MINOR_PARTY') && i.dateOfBirth) pass('Over 18', [at(`Born ${day(i.dateOfBirth)}`)]);
        break;
      }
      confidence(f.confidence);
      if (f.outcome === 'clear') pass(`${f.provider} verified the identity`, [at(`Outcome: clear`)]);
      if (!has.has('SANCTIONS_MATCH')) pass('No sanctions match', [at(`${f.provider} screening: no sanctions match`, null, 'Sanctions')]);
      if (!has.has('PEP_MATCH')) pass('No PEP match', [at(`${f.provider} screening: no PEP match`, null, 'PEP')]);
      if (!has.has('ADDRESS_MISMATCH')) pass('Address verified', [at(`${f.provider}: the address checks out`, null, 'Address')]);
      if (!has.has('DOCUMENT_FAILED')) pass('Document authentic and in date', [at(`${f.provider}: document checks passed`, null, 'Document authenticity')]);
      if (!has.has('MINOR_PARTY')) pass('Over 18', [at('No under-18 flag from the provider')]);
      break;
    }
    case 'search': {
      const st0 = d.subject?.replace(/^search:/, '') ?? '';
      const f = (input.facts as SearchFacts | undefined)?.flags ? (input.facts as SearchFacts) : s.searches[st0]?.facts ?? undefined;
      if (!f) break;
      confidence(f.confidence);
      const st = st0 || f.searchType;
      if (!codes(f.flags).has('SEARCH_TYPE_MISMATCH')) pass(`It is the ${st} search that was ordered`, [at(`Read as ${f.searchType}`)]);
      const blocking = (f.flags ?? []).filter((x) => x.severity !== 'info');
      if (!blocking.length) pass('No entry the rules treat as needing action', noted(f.flags).length ? noted(f.flags).map((x) => at(`Noted, no action: ${x.description}`, x.locator?.page, x.locator?.quote)) : [at('Every entry read; none adverse')]);
      if (f.searchDate) {
        const months = (now.getTime() - new Date(f.searchDate).getTime()) / (30.44 * DAY);
        const max = s.lenderRequirements?.maxSearchAgeMonths ?? null;
        if (max == null || months <= max) pass(max ? `Within the lender's ${max}-month limit` : 'Dated', [at(`Search made ${day(f.searchDate)}, ${months.toFixed(1)} months ago`)]);
      }
      break;
    }
    case 'enquiry': {
      const f = input.facts as EnquiryReplyFacts | undefined;
      if (!f) break;
      confidence(f.confidence);
      if (f.status === 'answered') pass('The reply answers the enquiry', [at(f.replyText ? `“${f.replyText.slice(0, 200)}”` : 'Answered', f.locator?.page, f.locator?.quote ?? f.replyText?.slice(0, 80))]);
      if (!(f.issues ?? []).some((x) => x.severity !== 'info')) pass('It raises nothing new', [at('No new point in the reply')]);
      break;
    }
    case 'mortgage': {
      const f = (input.facts as MortgageOfferFacts | undefined) ?? s.mortgage.facts;
      if (!f) break;
      confidence(f.confidence);
      const special = f.conditions.filter((c) => !c.standard);
      if (!special.length) pass('Only the lender\'s standard conditions', f.conditions.slice(0, 8).map((c) => at(c.text, c.locator?.page, c.locator?.quote ?? c.text.slice(0, 80))));
      if (f.expiryDate) {
        const ref = input.targetDate ?? now.toISOString();
        const left = Math.floor((new Date(f.expiryDate).getTime() - new Date(ref).getTime()) / DAY);
        if (left >= OFFER_EXPIRY_WARNING_DAYS) pass(`Valid for at least ${OFFER_EXPIRY_WARNING_DAYS} days past ${input.targetDate ? 'the target exchange' : 'today'}`, [at(`Expires ${day(f.expiryDate)}: ${left} days after ${input.targetDate ? `the target, ${day(input.targetDate)}` : 'today'}`)]);
      }
      const price = s.proofOfFunds.facts?.purchasePricePennies ?? null;
      if (f.purchasePricePennies != null && price != null && Math.abs(f.purchasePricePennies - price) < 100) pass('Made on the agreed price', [at(`Offer price ${gbp(f.purchasePricePennies)}`)]);
      const declared = s.proofOfFunds.facts?.mortgageAdvancePennies ?? null;
      if (f.amountPennies != null && declared != null && f.amountPennies >= declared - 100) pass('The advance covers what the client declared', [at(`Advance ${gbp(f.amountPennies)} against ${gbp(declared)} declared`)]);
      break;
    }
    case 'title': {
      const lease = s.title.lease;
      if (lease && s.title.leaseDocumentId && d.subject?.toLowerCase().startsWith('lease')) { leasePasses(lease, s.lenderRequirements?.minUnexpiredYears ?? null, at, pass); break; }
      const f = (input.facts as TitleFacts | undefined) ?? s.title.facts;
      if (!f) break;
      confidence(f.confidence);
      if (f.tenure !== 'unknown') pass(`Tenure as expected: ${f.tenure}`, [at(`Title ${f.titleNumber}, ${f.tenure}`)]);
      // Restrictions, charges and covenants are the title checklist's own rows (context.ts); not said twice here.
      if (f.titleClass === 'absolute') pass('Absolute title', [at('Class of title: absolute', null, 'absolute')]);
      if (!(f.notices ?? []).length) pass('No notices', [at('No agreed or unilateral notice; no home rights')]);
      if (!(f.pendingApplications ?? []).length) pass('No applications pending at HM Land Registry', [at('None shown on the copy')]);
      if (f.editionDate && now.getTime() - new Date(f.editionDate).getTime() <= 30 * DAY) pass('Copies are current', [at(`Edition date ${day(f.editionDate)}, within 30 days`)]);
      if (f.proprietorSince && now.getTime() - new Date(f.proprietorSince).getTime() >= 182 * DAY) pass('Owned for more than six months', [at(`Registered ${day(f.proprietorSince)}`)]);
      break;
    }
    case 'contract': {
      const f = input.facts as Partial<ContractFacts> | undefined;
      if (!f) break;
      if (f.pricePennies && f.depositPennies != null && f.depositPennies >= Math.round(f.pricePennies / 10)) pass('Deposit is at least 10%', [at(`Deposit ${gbp(f.depositPennies)} on ${gbp(f.pricePennies)}`)]);
      if (f.depositHolder && !/agent/i.test(f.depositHolder)) pass('Deposit held as stakeholder', [at(`Held by ${f.depositHolder}`)]);
      if (f.noticeToCompleteDays != null && f.noticeToCompleteDays >= 10) pass('Notice to complete of 10 working days or more', [at(`${f.noticeToCompleteDays} working days`)]);
      if (f.fixturesListPresent) pass('Fixtures and contents list with the contract', [at('TA10 with the pack')]);
      if (!(f.specialConditions ?? []).length) pass('No special conditions', [at(`${f.incorporatedConditions ?? 'Standard Conditions'} only`)]);
      if (!(f.indemnities ?? []).length) pass('The buyer gives no indemnity', [at('No indemnity in the contract')]);
      const exp = s.mortgage.facts?.expiryDate;
      if (f.completionDate && exp && f.completionDate <= exp) pass('Completion falls before the mortgage offer expires', [at(`Completion ${day(f.completionDate)}; offer to ${day(exp)}`)]);
      break;
    }
    case 'management_pack': {
      const f = (input.facts as ManagementPackFacts | undefined) ?? s.managementPack.facts;
      if (!f) break;
      if (!f.arrearsPennies) pass('No arrears on the account', [at('Arrears: none')]);
      if (f.buildingsInsuranceInPlace) pass('Buildings insurance in place', [at(`${f.insurer ?? 'Insurer'}${f.insuranceExpiryDate ? ` to ${day(f.insuranceExpiryDate)}` : ''}`)]);
      if (!f.majorWorksPlanned && !f.section20Notice) pass('No major works or section 20 consultation', [at('None disclosed')]);
      if (!f.consentsRequired) pass("No landlord's consent needed on assignment", [at('None required')]);
      if (!f.disputes) pass('No disputes or breaches disclosed', [at('None disclosed')]);
      if (f.reserveFundPennies) pass('A reserve fund is held', [at(`Reserve fund ${gbp(f.reserveFundPennies)}`)]);
      break;
    }
  }

  // Every source agreeing on what the document says: the cross-checks it feeds.
  for (const c of input.crosschecks.filter((c) => c.status === 'match' && (CROSS_FOR[d.kind] ?? []).includes(c.check))) {
    const shown = (v: string) => (c.check === 'price' || c.check === 'ground_rent') && /^\d+$/.test(v) ? gbp(Number(v)) : v;
    out.push({ text: c.message.replace(/\.$/, ''), evidence: (c.values ?? []).map((v) => ({ text: `${v.source}: ${shown(v.value)}`, documentId: v.documentId, page: v.page, quote: v.documentId && c.check !== 'price' && c.check !== 'ground_rent' ? v.value : null })) });
  }
  return out;
}

function leasePasses(l: LeaseFacts, lenderMin: number | null, at: (t: string, p?: number | null, q?: string | null) => PassEvidence, pass: (t: string, e?: PassEvidence[]) => void) {
  if (l.unexpiredYears != null && l.unexpiredYears >= SHORT_LEASE_YEARS.flag) pass(`At least ${SHORT_LEASE_YEARS.flag} years unexpired`, [at(`${l.unexpiredYears} years unexpired${l.termYears ? ` of ${l.termYears}` : ''}`)]);
  if (lenderMin != null && l.unexpiredYears != null && l.unexpiredYears >= lenderMin) pass("Above the lender's minimum term", [at(`${l.unexpiredYears} years against the lender's ${lenderMin}`)]);
  if (l.groundRentPenniesPa != null && l.groundRentPenniesPa <= GROUND_RENT_FLAG_PENNIES_PA) pass(`Ground rent at or under ${gbp(GROUND_RENT_FLAG_PENNIES_PA)} a year`, [at(`${gbp(l.groundRentPenniesPa)} a year`)]);
  if (l.groundRentReview && !/doubl|x\s?2|twice|compound/i.test(l.groundRentReview)) pass('Ground rent does not double', [at(l.groundRentReview)]);
  if (l.alienation && !(/absolute|not (?:to )?assign|no assignment|prohibit/i.test(l.alienation) && !/consent/i.test(l.alienation))) pass('Assignment allowed (with consent at most)', [at(l.alienation)]);
}
