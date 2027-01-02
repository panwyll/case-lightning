/**
 * The report on title written from the case without a model (no AI key, or the AI drafter failed): a complete, plainly
 * worded report from the state, the case record and the fact register, covering every point the report's outbound rules
 * look for (outbound-rules.ts rot_*): the clients by name, the property and its postcode, each title number, the tenure and
 * class of title, every register entry, the price, deposit, lender and advance, the target dates, every search and enquiry,
 * the lease terms, non-standard mortgage conditions, the SDLT estimate, what is still to come, and a sign-off.
 *
 * Gaps the file genuinely cannot fill are written [CONVEYANCER TO CONFIRM], for a person to fill in the Client Copy. It never
 * prints an internal key (an enquiry id), a raw date or a courtesy title (Mr/Mrs) the file may not hold.
 *
 * Pure: the drafter (mocks.ts TemplateReportDrafter) passes what it has; the draft check runs on the result as on any draft.
 */
import type { RegisterFact } from './draft-check';
import { computeSdlt } from './sdlt';
import { chargeableConsideration } from './sdlt-facts';
import { profileOf } from './transactions';
import { isLeasehold, isResolved, type MatterState, type SearchType } from './types';

export interface ReportRecord {
  propertyAddress: string | null;
  purchasePricePennies: number | null;
  buyerNames: string[];
  sellerNames?: string[];
  lender?: string | null;
  /** Who signs it: the case's fee earner, and the firm. */
  feeEarnerName?: string | null;
  firmName?: string | null;
}

const GAP = '[CONVEYANCER TO CONFIRM]';
const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const readable = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** Courtesy titles out (the details check reads a "Mr X" as a claim about a person); internal keys out. */
const plain = (t: string) => t.replace(/\b(?:Mr|Mrs|Ms|Miss|Mx|Dr)\.?\s+(?=[A-Z])/g, '').replace(/\bISS-\d+\b/g, '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => readable(d)).replace(/\s{2,}/g, ' ').trim();
const sentence = (t: string) => { const p = plain(t); return /[.!?]$/.test(p) ? p : `${p}.`; };

const SEARCH_LABEL: Record<string, string> = {
  LLC1: 'Local land charges search',
  CON29: 'Local authority search',
  DRAINAGE_WATER: 'Drainage and water search',
  ENVIRONMENTAL: 'Environmental search',
  CHANCEL: 'Chancel repair search',
  MINING: 'Coal mining search',
  FLOOD: 'Flood search',
  HIGHWAYS: 'Highways search',
  PLANNING: 'Planning search',
};
export const searchLabel = (t: SearchType | string) => SEARCH_LABEL[t] ?? `${String(t).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())} search`;

const ENQUIRY_OUTCOME: Record<string, string> = {
  approve: 'We are satisfied with the reply.',
  verify: 'We are satisfied with the reply.',
  refer_to_client: 'We need to discuss the reply with you before exchange.',
  indemnity: 'The point is covered by an indemnity policy.',
  request_further: 'We have asked a further question on the reply.',
  reject: 'The reply was not good enough; we are taking it up with the seller\'s solicitor.',
};

const factOf = (reg: RegisterFact[], re: RegExp) => reg.find((f) => re.test(f.key) && /^\d+$/.test(f.value.trim())) ?? null;

/** The report's text, and the computed figures the draft check may allow without a citation (the SDLT estimate). */
export function templateReport(input: { state: MatterState; record?: ReportRecord | null; register?: RegisterFact[] }): { content: string; allowed: string[] } {
  const s = input.state;
  const r = input.record ?? null;
  const reg = input.register ?? [];
  const allowed: string[] = [];
  const t = s.title.facts;
  const names = s.partyNames.length ? s.partyNames : r?.buyerNames ?? [];
  const interim = s.stage === 'pre_contract';
  const out: string[] = [];
  const add = (...lines: string[]) => out.push(...lines);

  add('REPORT ON TITLE (DRAFT: requires conveyancer approval before sending)', '');
  add(names.length ? `Dear ${listOf(names)},` : r ? `Dear ${GAP},` : 'Dear Client,', '');
  const address = r ? r.propertyAddress || GAP : null;
  add(`This is our ${interim ? 'interim ' : s.reportOnTitle.interimSentAt ? 'supplementary ' : ''}report on the title to ${address ?? 'the property you are buying'}${names.length ? `, for ${listOf(names)}` : ''}. It explains what we have found in the title, the searches, the enquiries${s.hasLender ? ' and your mortgage offer' : ''}, and what it means for you. Please read it carefully and tell us if anything in it is not what you expect.`, '');

  // The property and the title.
  add('THE PROPERTY AND THE TITLE');
  if (address) add(`The property: ${address}.`);
  if (t) {
    const titles = [t.titleNumber, ...(s.additionalTitles ?? []).map((x) => x.titleNumber)].filter((x): x is string => !!x && /\d/.test(x));
    add(titles.length ? `The property is registered at HM Land Registry under title number${titles.length > 1 ? 's' : ''} ${listOf(titles)}.` : 'The title number is on the official copies we hold; we will give it to you with the contract.');
    add(t.tenure === 'unknown' ? 'We are checking from the deeds whether it is freehold or leasehold and will tell you before exchange.' : `It is ${t.tenure} (${t.tenure === 'freehold' ? 'you will own the building and the land outright' : 'you will own it for the remaining term of the lease'}).`);
    if (t.titleClass && t.titleClass !== 'unknown') add(`The class of title is ${t.titleClass.replace('_', ' ')}${t.titleClass === 'absolute' ? ', the best class there is' : '; we explain below what that means for you'}.`);
    if (t.unregistered) add('The land is not yet registered: it will be registered in your name for the first time after completion.');
  } else {
    add('We have not yet received the official copies of the register; we will report on the title as soon as they arrive (still to come).');
  }
  add('');

  // Every register entry, title by title where the purchase takes in more than one.
  const all = t ? [t, ...(s.additionalTitles ?? [])] : [];
  for (const t of all) {
    const of = all.length > 1 && t.titleNumber ? `, TITLE ${t.titleNumber.toUpperCase()}` : '';
    const entry = (label: string, items: Array<{ text: string }>, why: string) => {
      if (!items.length) return;
      add(`${label}${of}`);
      for (const e of items) add(`- ${sentence(e.text)}`);
      add(why, '');
    };
    entry('RESTRICTIONS', t.restrictions, 'A restriction limits how the property can be sold or mortgaged; we will make sure it is complied with or removed on completion.');
    entry('CHARGES (MORTGAGES) ON THE TITLE', t.charges, 'Each charge secures money owed by the seller. The seller\'s lender is repaid from the price on completion and the charge is then removed; we will not complete without the seller\'s solicitor\'s undertaking to do that.');
    entry('COVENANTS', t.covenants, 'Covenants are promises about how the property is used that bind you as the owner. Please tell us if you plan anything they could stop.');
    entry('NOTICES', t.notices ?? [], 'A notice protects someone else\'s interest in the property; we will make sure it is dealt with before completion.');
    entry('RIGHTS AND OTHER ENTRIES', t.propertyEntries ?? [], 'These rights benefit or burden the property and pass to you.');
  }

  // The lease.
  if (isLeasehold(s)) {
    const l = s.title.lease ?? t?.lease ?? null;
    const sc = s.managementPack.facts?.serviceChargePenniesPa ?? null;
    add('THE LEASE');
    add(l?.unexpiredYears ? `The lease has about ${Math.floor(l.unexpiredYears)} years unexpired.` : 'We are confirming from the lease how many years are left on it (the unexpired term) and will tell you before exchange.');
    if (l?.groundRentPenniesPa != null) add(l.groundRentPenniesPa === 0 ? 'The ground rent is a peppercorn (nothing is payable).' : `The ground rent is ${gbp(l.groundRentPenniesPa)} a year.`);
    if (l?.groundRentReview) add(`Ground rent review: ${sentence(l.groundRentReview)} The rent can increase on review.`);
    if (sc != null) add(`The service charge is ${gbp(sc)} a year.`);
    add('');
  }

  // The price and the money.
  add('THE PRICE AND THE MONEY');
  const price = r?.purchasePricePennies ?? s.purchasePricePennies ?? null;
  add(price ? `The price is ${gbp(price)}.` : r ? `The price: ${GAP}.` : 'The price is as agreed in the contract.');
  const depF = factOf(reg, /^contract\.deposit_pennies$/);
  const deposit = depF ? Number(depF.value) : s.deposit.contractPennies ?? null;
  if (deposit) add(`The deposit payable on exchange is ${gbp(deposit)}.`);
  else add('The deposit is paid on exchange; we will tell you the figure from the contract before then.');
  if (s.hasLender) {
    const m = s.mortgage.facts;
    const lender = m?.lender ?? r?.lender ?? null;
    add(`Your mortgage: the offer is from ${lender ?? 'your lender'}${m?.amountPennies ? `, an advance of ${gbp(m.amountPennies)}` : ''}.${m?.expiryDate ? ` The offer expires on ${readable(m.expiryDate)}.` : ''}`);
    const special = (m?.conditions ?? []).filter((c) => !c.standard);
    if (special.length) {
      add('The offer has these special conditions, which must be met before the lender releases the money:');
      for (const c of special) add(`- ${sentence(c.text)}`);
    } else if (m) add('The offer has only the lender\'s standard conditions.');
  } else {
    add('This is a cash purchase: there is no mortgage.');
  }
  if (profileOf(s.transactionType).side === 'buyer') {
    const cons = chargeableConsideration(s) ?? price;
    if (cons) {
      const basis = { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false };
      const est = computeSdlt(cons, basis);
      allowed.push(gbp(est.totalPennies));
      add(`${basis.wales ? 'Land Transaction Tax' : 'Stamp Duty Land Tax (SDLT)'}: on what you have told us, our estimate is ${gbp(est.totalPennies)}. It is payable on completion and we file the return for you.`);
    }
  }
  add('');

  // Searches.
  const searches = Object.values(s.searches);
  if (searches.length) {
    add('SEARCHES');
    for (const sr of searches) {
      const label = searchLabel(sr.searchType);
      if (sr.status === 'ordered') { add(`- ${label}: ordered; the result is still to come.`); continue; }
      // How well a page was read is the conveyancer's to check, not the client's to be told.
      const told = sr.flags.filter((f) => !/^(LOW_EXTRACTION_CONFIDENCE|SEARCH_TYPE_MISMATCH)$/.test(f.code));
      const found = told.length ? `it shows: ${told.map((f) => plain(f.description)).join('; ')}` : 'it shows nothing of concern';
      add(`- ${label}: the result is back and ${found}.`);
    }
    add('');
  }

  // Enquiries.
  const enquiries = Object.values(s.enquiries).filter((q) => q.status !== 'withdrawn');
  if (enquiries.length) {
    add('ENQUIRIES OF THE SELLER');
    for (const q of enquiries) {
      const said = q.status === 'raised' ? 'We are still waiting for the reply (outstanding).' : `The seller's solicitor has replied. ${ENQUIRY_OUTCOME[q.resolution ?? ''] ?? 'We have reviewed the reply.'}`;
      add(`- ${sentence(q.subject)} ${said}`);
    }
    add('');
  }

  // What the reviews said the client must be told.
  if (s.clientAdvice?.length) {
    add('POINTS FOR YOU TO CONSIDER');
    for (const a of s.clientAdvice) add(`- ${sentence(a.text)}`);
    add('');
  }

  // Survey.
  if (s.survey.reports.some((x) => (x.legalPoints ?? 0) > 0)) add('YOUR SURVEY', 'Your survey raised legal points. We have taken them up with the seller through the enquiries above; tell us if anything in the survey still worries you.', '');

  // Dates.
  add('DATES');
  add(s.targetExchangeDate ? `We are aiming to exchange contracts on ${readable(s.targetExchangeDate)}.` : 'The exchange date is not fixed yet; we will agree it with you.');
  add(s.exchange.completionDate || s.targetCompletionDate ? `Completion is planned for ${readable((s.exchange.completionDate ?? s.targetCompletionDate) as string)}.` : 'The completion date is not fixed yet; we will agree it with you.');
  add('');

  // Still to come.
  const pending = [
    ...searches.filter((x) => x.status === 'ordered').map((x) => searchLabel(x.searchType).toLowerCase()),
    ...enquiries.filter((x) => x.status === 'raised').map((x) => `the reply on ${plain(x.subject).slice(0, 60)}`),
    ...(s.hasLender && !isResolved(s.mortgage.status) ? ['your mortgage offer'] : []),
  ];
  if (pending.length || interim) {
    add('STILL TO COME');
    add(pending.length ? `These are still outstanding: ${listOf(pending)}. ${interim ? 'A supplementary report will follow before exchange.' : 'We will report on them before exchange.'}` : 'A supplementary report will follow before exchange.');
    add('');
  }

  add('NEXT STEPS', 'Please read this report and the documents with it, and tell us if you have any questions or if anything is not what you expected. Once you are happy, we will arrange for you to sign the contract and transfer the deposit.', '');
  add('Yours sincerely,', '', ...(r?.feeEarnerName ? [r.feeEarnerName] : []), ...(r?.firmName ? [r.firmName] : []));
  return { content: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), allowed };
}
