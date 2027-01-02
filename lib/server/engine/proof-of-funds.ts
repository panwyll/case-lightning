/**
 * Proof of funds (source of funds / source of wealth) — the automated flow, to the
 * standard the regulations and the Legal Sector Affinity Group guidance actually require
 * (docs/proof-of-funds.md §1): not "a statement is on file" but "the statements were READ,
 * every unusual transaction was QUERIED, the answers were recorded, and a person signed off".
 *
 *   conveyancer fires the form  →  client completes it (public, tokenised link), attaching
 *   statements  →  the statements are EXTRACTED transaction by transaction  →  DETERMINISTIC
 *   rules produce the flags — on the declaration (shortfall, gift, unevidenced source…) AND
 *   on individual transactions (large / cash / third-party / round-sum / crypto / gambling /
 *   overseas / in-and-out credits, balance and coverage checks)  →  each transaction flag
 *   drafts a QUERY to the client  →  the briefing (validated, template fallback)  →  ALWAYS
 *   a decision: approve / query (re-opens the form with the queries) / escalate / reject.
 *   The client's answers come back through the same form and are recorded on the log
 *   against the query; unanswered queries stay flagged.
 *
 * Nothing here decides anything. The rules say what a person must look at; the summary
 * explains it; the conveyancer signs off — AML sign-off is a human act. The thresholds are
 * the firm's policy (POF_POLICY) and are meant to be tuned by the MLRO.
 */
import type { Flag } from './types';
import type { Verdict } from './rules';

export const FUND_SOURCE_KINDS = [
  'savings',
  'sale_proceeds',
  'mortgage',
  'gift',
  'inheritance',
  'investment_sale',
  'pension',
  'remortgage_equity',
  'help_to_buy_isa',
  'lifetime_isa',
  'loan',
  'business_income',
  'dividend',
  'directors_loan',
  'drawings',
  'bonus',
  'bridging_loan',
  'cash',
  'crypto',
  'overseas',
  'other',
] as const;
export type FundSourceKind = (typeof FUND_SOURCE_KINDS)[number];

export const FUND_SOURCE_LABEL: Record<FundSourceKind, string> = {
  savings: 'Savings',
  sale_proceeds: 'Proceeds of a property sale',
  mortgage: 'Mortgage advance',
  gift: 'Gift',
  inheritance: 'Inheritance',
  investment_sale: 'Sale of investments / shares',
  pension: 'Pension lump sum',
  remortgage_equity: 'Equity release / remortgage',
  help_to_buy_isa: 'Help to Buy ISA',
  lifetime_isa: 'Lifetime ISA',
  loan: 'Loan (family, employer, other)',
  business_income: 'Business income / dividends',
  dividend: 'Dividend from my own company',
  directors_loan: "Director's loan from my company",
  drawings: 'Sole trader / partnership drawings',
  bonus: 'Bonus, commission or redundancy pay',
  bridging_loan: 'Bridging loan',
  cash: 'Cash',
  crypto: 'Cryptoassets',
  overseas: 'Funds from overseas',
  other: 'Other',
};

/** What the client is asked to attach for each source (shown on the form; the rules check counts, not contents). */
export const EVIDENCE_EXPECTED: Record<FundSourceKind, string> = {
  savings: 'Bank statements for the last 3 months showing the balance building up (all accounts the money sits in).',
  sale_proceeds: 'Completion statement or memorandum of sale for the property being sold; solicitor\'s details.',
  mortgage: 'Mortgage offer or decision in principle.',
  gift: 'A signed gift letter from the donor confirming the gift is not repayable and they claim no interest in the property; the donor\'s photo ID and 3 months of their statements showing the money.',
  inheritance: 'Grant of probate / letter from the estate\'s solicitor or executor, and the statement showing receipt.',
  investment_sale: 'Statement from the platform or broker showing the sale and the transfer to your account.',
  pension: 'Pension provider\'s letter or statement showing the lump sum and its receipt.',
  remortgage_equity: 'The new lender\'s offer and the redemption / completion statement.',
  help_to_buy_isa: 'ISA statement (the bonus is claimed by your conveyancer).',
  lifetime_isa: 'LISA statement (the bonus is claimed by your conveyancer).',
  loan: 'Loan agreement and evidence of the lender\'s funds; your mortgage lender must be told.',
  business_income: 'Business bank statements and the latest accounts / dividend vouchers.',
  dividend: 'The dividend voucher, the board minute declaring it, the latest filed accounts (showing the reserves) and the statement showing it paid to you.',
  directors_loan: "The director's loan account ledger or loan agreement, and the company statement showing the payment. Your mortgage lender must be told: it is borrowing.",
  drawings: 'Business bank statements and your latest tax calculation (SA302) or accounts.',
  bonus: 'The payslip showing the bonus or commission, or the settlement agreement for a redundancy payment, and the statement showing it paid in.',
  bridging_loan: "The bridging lender's offer and how it is repaid (usually the sale of your current home). Your mortgage lender must agree.",
  cash: 'Most firms do not accept cash: pay it into your own bank account first, and show where it came from (how it was earned or saved).',
  crypto: 'Exchange statements showing purchases, the sale to sterling and the transfer to your bank.',
  overseas: 'Statements from the overseas account, evidence of the transfer, and how the money was earned.',
  other: 'Whatever shows where the money came from and that it is now yours.',
};

/** Close family as the Lenders' Handbook defines it for a gifted deposit (spouse, partner, parent, grandparent, sibling, child, aunt / uncle, in-law, step). Free text from the client, so a loose match. */
const FAMILY_RE = /\b(mum|mother|dad|father|parent|parents|step[- ]?(mum|mother|dad|father|parent|son|daughter|brother|sister)|grand\s?(ma|mother|pa|father|parent|parents|son|daughter)|nan|nana|gran|grandad|husband|wife|spouse|partner|fianc|civil partner|brother|sister|sibling|son|daughter|child|aunt|auntie|uncle|in[- ]law|mother in law|father in law|cousin)\b/i;
/** Sources the AML regime treats as higher risk (enhanced due diligence questions follow). */
export const HIGH_RISK_SOURCES: ReadonlySet<FundSourceKind> = new Set(['crypto', 'overseas', 'loan', 'business_income', 'dividend', 'directors_loan', 'bridging_loan', 'cash']);
/** Sources that are borrowing: the mortgage lender must be told and may refuse (money.md 2.2, 5.14). */
/** Lump sums with a document of their own: a credit of the declared amount is that source, not an unknown. */
const ONE_OFF_SOURCES: ReadonlySet<FundSourceKind> = new Set(['bonus', 'pension', 'inheritance', 'investment_sale', 'dividend', 'sale_proceeds', 'remortgage_equity']);
export const BORROWED_SOURCES: ReadonlySet<FundSourceKind> = new Set(['loan', 'directors_loan', 'bridging_loan']);
/**
 * High-risk third countries (MLR 2017 reg 33 as amended from 30 June 2026): only the FATF "call for action" countries make
 * enhanced due diligence mandatory, with the MLRO's sign-off. HM Treasury's advisory notice (October 2026) is the source.
 */
export const HIGH_RISK_COUNTRIES = ['iran', 'north korea', "democratic people's republic of korea", 'dprk', 'myanmar', 'burma'];
/** Under FATF increased monitoring, or heavily sanctioned (Russia, Belarus): a geographic risk factor to weigh (reg 33(6)(c)), not mandatory enhanced due diligence. The MLRO keeps both lists current. */
export const ELEVATED_RISK_COUNTRIES = ['angola', 'bolivia', 'bosnia', 'british virgin islands', 'cameroon', 'haiti', 'iraq', 'kenya', 'kuwait', 'laos', 'lao pdr', 'lebanon', 'nepal', 'papua new guinea', 'south sudan', 'syria', 'venezuela', 'vietnam', 'yemen', 'russia', 'belarus'];
const countryIn = (list: string[], country: string | null | undefined): boolean => { const c = (country ?? '').trim().toLowerCase().replace(/[’']/g, "'").replace(/^the\s+/, ''); return !!c && list.some((h) => c === h || c.includes(h)); };
export const highRiskCountry = (country: string | null | undefined): boolean => countryIn(HIGH_RISK_COUNTRIES, country);
export const elevatedRiskCountry = (country: string | null | undefined): boolean => !highRiskCountry(country) && countryIn(ELEVATED_RISK_COUNTRIES, country);

/** One row of the client's declaration. */
export interface FundSource {
  kind: FundSourceKind;
  amountPennies: number;
  /** Where it sits / how it arose, in the client's words. */
  description: string;
  accountHolder?: string | null;
  bankName?: string | null;
  /**
   * Someone else named on the account who is not buying: their share of the money is a third-party
   * contribution, so they are identified and sign like a donor (LSAG 6.17.2.1 treats every contributor as the client).
   */
  jointHolderName?: string | null;
  jointHolderEmail?: string | null;
  /** Documents the client attached for this source (ids of rows in `document`). */
  evidenceDocumentIds: string[];
  gift?: {
    donorName: string;
    donorRelationship: string;
    donorAddress?: string | null;
    /** Their own email and mobile: their identity check goes to them (id-request.ts). */
    donorEmail?: string | null;
    donorPhone?: string | null;
    /** A "gift" that must be repaid is a loan and the lender must know. */
    repayable: boolean;
    donorAbroad: boolean;
    /** The gift comes from a joint account: the other holder owns the money too, so they are a donor in their own right. */
    jointDonorName?: string | null;
    jointDonorEmail?: string | null;
    donorEvidenceDocumentIds: string[];
    /** Where the donor lives (abroad: checked against the high-risk list). */
    donorCountry?: string | null;
    /** The donor expects a share of the property, or will live there: not a gift (money.md 4.3). */
    expectsShare?: boolean;
    willLiveThere?: boolean;
    /** The gift reached the client through someone else's account (money.md 4.5). */
    via?: string | null;
    /** On a joint purchase, the buyer the gift is for (money.md 10.7). */
    forBuyer?: string | null;
  } | null;
  overseas?: { country: string; alreadyInUk: boolean } | null;
  /** Whose money it is, on a joint purchase (money.md 1.3): feeds the contributions for the declaration of trust. */
  owner?: string | null;
  /** The money is not in the client's account yet (an estate, a share sale, a remortgage, a transfer from abroad): exchange waits for it. */
  notYetReceived?: boolean;
}

/** The whole form as the client submitted it (stored verbatim on proof_of_funds_request.submission). */
export interface ProofOfFundsSubmission {
  declarant: { fullName: string; email?: string | null; phone?: string | null };
  /** Co-buyers who confirm this declaration is theirs too (each ticked on the form); a co-buyer who is neither is flagged. */
  coDeclarants?: string[];
  purchasePricePennies: number | null;
  mortgageAdvancePennies: number | null;
  sources: FundSource[];
  declarations: {
    /** "The information is complete and accurate." */
    accurate: boolean;
    /** "No one else has an interest in the money or the property." */
    noThirdPartyInterest: boolean;
    /** "None of the money is borrowed except as stated." */
    noUndisclosedBorrowing: boolean;
  };
  clientNote?: string | null;
  submittedAt: string;
  /** Round 2+: the client's answers to the conveyancer's queries. */
  answers?: Array<{ queryId: string; answer: string; evidenceDocumentIds: string[] }>;
  round?: number;
}

/** Typed facts for the rule layer (pipeline-#2-shaped: facts + confidence). */
export interface ProofOfFundsFacts {
  requestId: string;
  declarantName: string;
  coDeclarants?: string[];
  purchasePricePennies: number | null;
  mortgageAdvancePennies: number | null;
  /** The Stamp Duty estimate added to what the client has to find (money.md 1.2). */
  sdltEstimatePennies?: number | null;
  /** price − mortgage (+ the SDLT estimate): what the client has to find (null when the price is unknown). */
  requiredPennies: number | null;
  totalDeclaredPennies: number;
  shortfallPennies: number | null;
  sources: Array<{ kind: FundSourceKind; amountPennies: number; description: string; evidenceCount: number; gift: FundSource['gift']; overseas: FundSource['overseas']; jointHolderName?: string | null; jointHolderEmail?: string | null; owner?: string | null; notYetReceived?: boolean }>;
  giftedPennies: number;
  declarations: ProofOfFundsSubmission['declarations'];
  confidence: number;
  /** Round number (1 = first submission). */
  round: number;
}

export function factsFromSubmission(requestId: string, sub: ProofOfFundsSubmission, knownPricePennies: number | null, sdltEstimatePennies: number | null = null): ProofOfFundsFacts {
  const price = sub.purchasePricePennies ?? knownPricePennies;
  const mortgage = sub.mortgageAdvancePennies ?? sub.sources.filter((s) => s.kind === 'mortgage').reduce((n, s) => n + s.amountPennies, 0) ?? null;
  const nonMortgage = sub.sources.filter((s) => s.kind !== 'mortgage');
  const total = nonMortgage.reduce((n, s) => n + s.amountPennies, 0);
  const required = price != null ? Math.max(0, price - (mortgage ?? 0) + (sdltEstimatePennies ?? 0)) : null;
  return {
    sdltEstimatePennies,
    requestId,
    declarantName: sub.declarant.fullName,
    coDeclarants: (sub.coDeclarants ?? []).map((n) => n.trim()).filter(Boolean),
    purchasePricePennies: price,
    mortgageAdvancePennies: mortgage,
    requiredPennies: required,
    totalDeclaredPennies: total,
    shortfallPennies: required != null ? Math.max(0, required - total) : null,
    sources: sub.sources.map((s) => ({ kind: s.kind, amountPennies: s.amountPennies, description: s.description, evidenceCount: s.evidenceDocumentIds.length + (s.gift?.donorEvidenceDocumentIds.length ?? 0), gift: s.gift ?? null, overseas: s.overseas ?? null, owner: s.owner?.trim() || null, notYetReceived: !!s.notYetReceived || (s.kind === 'overseas' && s.overseas?.alreadyInUk === false), jointHolderName: s.jointHolderName?.trim() || null, ...(s.jointHolderEmail?.trim() ? { jointHolderEmail: s.jointHolderEmail.trim() } : {}) })),
    giftedPennies: sub.sources.filter((s) => s.kind === 'gift').reduce((n, s) => n + s.amountPennies, 0),
    declarations: sub.declarations,
    // The client typed it; there is no extraction uncertainty. 1 unless the form is internally inconsistent.
    confidence: 1,
    round: sub.round ?? 1,
  };
}

/** A statement's date as people write it: "14 August 2026", never 2026-08-14. */
export const dateOf = (iso: string | null | undefined): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso ?? '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
export const gbp = (p: number): string => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

/**
 * The deterministic part. Every flag is a fact about the declaration, never a judgement:
 * the conveyancer decides what each means for this client.
 */
/** What the matter knows that the form does not: who else is buying, whether a linked sale exists, what the lender accepts. */
export interface PofMatterContext { coBuyers?: string[]; hasLinkedSale?: boolean; acceptsNonFamilyGift?: boolean | null; acceptsLoanDeposit?: boolean | null; acceptsDonorAbroad?: boolean | null }

export function evaluateProofOfFunds(f: ProofOfFundsFacts, m: PofMatterContext = {}): Verdict {
  const flags: Flag[] = [];
  // Every co-buyer either signs this declaration or has a round of their own; one buyer cannot declare for another.
  const declared = [f.declarantName, ...(f.coDeclarants ?? [])];
  const missing = (m.coBuyers ?? []).filter((n) => !samePerson(n, declared));
  if (missing.length) flags.push({ code: 'POF_MISSING_DECLARANT', severity: 'medium', description: `${missing.join(' and ')} ${missing.length === 1 ? 'is a buyer who has' : 'are buyers who have'} not confirmed this declaration: each buyer's source of funds is their own to declare (a co-buyer ticks the confirmation on the form, or completes a round of their own).`, locator: { section: 'Declarant' } });
  if (m.hasLinkedSale === false && f.sources.some((s) => s.kind === 'sale_proceeds')) flags.push({ code: 'POF_SALE_PROCEEDS_UNLINKED', severity: 'medium', description: 'Proceeds of a sale are declared but no sale matter is linked to this purchase: link the sale (so exchange is simultaneous and the proceeds are traced) or obtain the other firm\'s completion statement.', locator: { section: 'Sources' } });
  const d = f.declarations;
  if (!d.accurate || !d.noThirdPartyInterest || !d.noUndisclosedBorrowing) {
    flags.push({ code: 'POF_DECLARATION_INCOMPLETE', severity: 'high', description: `The client did not confirm: ${[!d.accurate && 'the information is complete and accurate', !d.noThirdPartyInterest && 'no third party has an interest', !d.noUndisclosedBorrowing && 'no undisclosed borrowing'].filter(Boolean).join('; ')}.`, locator: { section: 'Declarations' } });
  }
  if (f.sources.length === 0) flags.push({ code: 'POF_NO_SOURCES', severity: 'high', description: 'No source of funds was declared.', locator: { section: 'Sources' } });
  if (f.shortfallPennies != null && f.shortfallPennies > 0) {
    flags.push({ code: 'POF_SHORTFALL', severity: 'high', description: `Declared funds (${gbp(f.totalDeclaredPennies)}) fall short of the ${gbp(f.requiredPennies ?? 0)} needed (the price less the mortgage advance${f.sdltEstimatePennies ? `, plus ${gbp(f.sdltEstimatePennies)} Stamp Duty` : ''}) by ${gbp(f.shortfallPennies)}.`, locator: { section: 'Totals' } });
  }
  if (!f.mortgageAdvancePennies && f.purchasePricePennies != null && f.purchasePricePennies > 0) flags.push({ code: 'POF_CASH_PURCHASE', severity: 'medium', description: `No mortgage: the whole price (${gbp(f.purchasePricePennies)}) comes from the client's own resources. A purchase without a lender carries a higher fraud and laundering risk (LSAG 18.5.2) and there is no lender's underwriting behind the money: every source must be traced in full.`, locator: { section: 'Totals' } });
  if (f.requiredPennies == null) flags.push({ code: 'POF_PRICE_UNKNOWN', severity: 'low', description: 'The purchase price is not on file, so the declared total cannot be checked against what is needed.', locator: { section: 'Totals' } });
  f.sources.forEach((s, i) => {
    const where = { section: `Source ${i + 1}: ${FUND_SOURCE_LABEL[s.kind]}` };
    if (s.amountPennies > 0 && s.evidenceCount === 0) flags.push({ code: `POF_NO_EVIDENCE:${s.kind.toUpperCase()}`, severity: 'medium', description: `${FUND_SOURCE_LABEL[s.kind]} of ${gbp(s.amountPennies)} has no supporting document attached.`, locator: where });
    if (s.kind === 'gift') {
      const g = s.gift;
      if (!g) flags.push({ code: 'POF_GIFT_NO_DONOR', severity: 'high', description: `A gift of ${gbp(s.amountPennies)} was declared without donor details.`, locator: where });
      else {
        flags.push({ code: 'POF_GIFT', severity: 'medium', description: `Gifted deposit of ${gbp(s.amountPennies)} from ${g.donorName} (${g.donorRelationship}). Donor ID, a gift letter and the donor's statements are required, and the lender must be told. If ${g.donorName} dies within seven years the gift may be taxed as part of their estate: they should take their own advice.`, locator: where });
        if (g.expectsShare || g.willLiveThere) flags.push({ code: 'POF_GIFT_NOT_A_GIFT', severity: 'high', description: `${g.donorName} ${g.expectsShare ? 'expects a share of the property' : 'will live in the property'}: ${g.expectsShare ? 'that is not a gift but a beneficial interest, recorded in a declaration of trust (and the lender told); no gift letter can be signed' : 'they sign the lender\'s occupier consent after independent advice, and the gift letter must say they claim no interest'}.`, locator: where });
        if (g.via?.trim()) flags.push({ code: 'POF_GIFT_VIA', severity: 'medium', description: `The gift from ${g.donorName} reaches the client through ${g.via.trim()}'s account: trace each step, and ${g.via.trim()} confirms in writing they are only passing it on.`, locator: where });
        if (g.forBuyer?.trim() && (m.coBuyers ?? []).length) flags.push({ code: 'POF_GIFT_ONE_BUYER', severity: 'medium', description: `The gift is for ${g.forBuyer.trim()} only: it is their contribution, the gift letter names them, and the declaration of trust should ring-fence it.`, locator: where });
        if (g.donorAbroad && m.acceptsDonorAbroad === false) flags.push({ code: 'POF_LENDER_RULE', severity: 'high', description: `The lender does not accept a gift from a donor abroad: report it and wait for the lender's written instructions.`, locator: where });
        if (highRiskCountry(g.donorCountry)) flags.push({ code: 'POF_HIGH_RISK_COUNTRY', severity: 'high', description: `The donor is in ${g.donorCountry}, a high-risk third country: enhanced due diligence is mandatory and the MLRO signs off.`, locator: where });
        if (elevatedRiskCountry(g.donorCountry)) flags.push({ code: 'POF_COUNTRY_RISK', severity: 'medium', description: `The donor is in ${g.donorCountry}, which is under FATF increased monitoring or UK sanctions: weigh it as a risk factor, check the sender against the sanctions list, and ask for more on where the money came from.`, locator: where });
        if (g.repayable) flags.push({ code: 'POF_GIFT_REPAYABLE', severity: 'high', description: `The "gift" from ${g.donorName} is stated to be repayable: it is a loan, which the lender must approve and which may affect affordability. Record its terms; if ${g.donorName} wants it secured on the property it is a second charge (the main lender's consent), and if they want a share in return it is a declaration of trust, not a loan or a gift.`, locator: where });
        if (g.donorAbroad) flags.push({ code: 'POF_GIFT_DONOR_ABROAD', severity: 'medium', description: `The donor (${g.donorName}) is outside the UK: identity and source of the donor's funds need extra care.`, locator: where });
        if (!FAMILY_RE.test(g.donorRelationship) && m.acceptsNonFamilyGift !== true) flags.push({ code: 'POF_GIFT_NON_FAMILY', severity: 'high', description: `The donor (${g.donorName}) is described as "${g.donorRelationship}", not a close family member. Most lenders accept gifted deposits only from family (spouse or partner, parent, grandparent, sibling, child, aunt or uncle, in-law or step relation) and refuse gifts from friends or employers: report it to the lender and wait for written instructions.`, locator: where });
        if (g.jointDonorName?.trim()) flags.push({ code: 'POF_GIFT_JOINT_ACCOUNT', severity: 'medium', description: `The gift comes from an account ${g.donorName} holds jointly with ${g.jointDonorName.trim()}: the money is theirs too, so ${g.jointDonorName.trim()} is a donor in their own right: ID/AML check, the gift letter signed by both, and both named to the lender.`, locator: where });
        if (g.donorEvidenceDocumentIds.length === 0) flags.push({ code: 'POF_GIFT_NO_DONOR_EVIDENCE', severity: 'medium', description: `No donor documents (ID, gift letter, statements) attached for the gift from ${g.donorName}.`, locator: where });
      }
    }
    if (s.kind !== 'gift' && s.jointHolderName) flags.push({ code: 'POF_JOINT_HOLDER', severity: 'medium', description: `${FUND_SOURCE_LABEL[s.kind]} of ${gbp(s.amountPennies)} sits in an account held jointly with ${s.jointHolderName}, who is not buying: their share is a third-party contribution: ID/AML check, a signed confirmation that they gift their share and claim no interest in the property, and the lender told.`, locator: where });
    if (HIGH_RISK_SOURCES.has(s.kind)) flags.push({ code: `POF_HIGH_RISK:${s.kind.toUpperCase()}`, severity: 'high', description: `${FUND_SOURCE_LABEL[s.kind]} (${gbp(s.amountPennies)}) is a higher-risk source under the firm's AML policy: enhanced due diligence questions apply.${s.kind === 'overseas' && s.overseas ? ` Country: ${s.overseas.country}; ${s.overseas.alreadyInUk ? 'already in a UK account' : 'not yet transferred to the UK'}.` : ''}`, locator: where });
    if (s.kind === 'loan') flags.push({ code: 'POF_LOAN', severity: 'high', description: `A loan of ${gbp(s.amountPennies)} forms part of the funds: the mortgage lender must be told and may decline.`, locator: where });
    if (s.kind === 'directors_loan') flags.push({ code: 'POF_LOAN', severity: 'high', description: `A director's loan of ${gbp(s.amountPennies)} is borrowing, not income: the mortgage lender must be told (most refuse a borrowed deposit). See the loan account ledger; an unrepaid loan can carry a tax charge on the company (CTA 2010 s.455).`, locator: where });
    if (s.kind === 'bridging_loan') flags.push({ code: 'POF_BRIDGING', severity: 'high', description: `A bridging loan of ${gbp(s.amountPennies)}: the bridging lender's offer, how it is repaid (the exit, usually a sale: link it), any charge it takes over this property (a second charge, the main lender's consent), and the daily interest if completion slips.`, locator: where });
    if (s.kind === 'dividend') flags.push({ code: 'POF_DIVIDEND', severity: 'medium', description: `A dividend of ${gbp(s.amountPennies)} from the client's company: the voucher and board minute, the filed accounts showing reserves to pay it, a Companies House check that the client is a shareholder, and whether it is declared for tax.`, locator: where });
    if (s.kind === 'cash') flags.push({ code: 'POF_CASH', severity: 'high', description: `${gbp(s.amountPennies)} in cash: the firm does not take cash into client account. It must be banked in the client's own account first and its origin evidenced; consider the reporting obligations.`, locator: where });
    if (s.kind === 'pension') flags.push({ code: 'POF_PENSION', severity: 'low', description: `A pension lump sum of ${gbp(s.amountPennies)}: the provider's letter shows the amount and the tax taken. Only 25% is normally tax-free, and pension money is available from 55 (57 from April 2028): tell the client to check the net figure with the provider.`, locator: where });
    if (s.kind === 'other') flags.push({ code: 'POF_SOURCE_UNCLEAR', severity: 'medium', description: `"${s.description}" (${gbp(s.amountPennies)}) is not a source the rules can classify: ask what it is and for the evidence.`, locator: where });
    if (BORROWED_SOURCES.has(s.kind) && m.acceptsLoanDeposit === false) flags.push({ code: 'POF_LENDER_RULE', severity: 'high', description: `The lender does not accept borrowed money towards the deposit: ${FUND_SOURCE_LABEL[s.kind].toLowerCase()} of ${gbp(s.amountPennies)} needs its written agreement or other funds.`, locator: where });
    if (s.overseas && highRiskCountry(s.overseas.country)) flags.push({ code: 'POF_HIGH_RISK_COUNTRY', severity: 'high', description: `Money from ${s.overseas.country}, a high-risk third country: enhanced due diligence is mandatory and the MLRO signs off.`, locator: where });
    if (s.overseas && elevatedRiskCountry(s.overseas.country)) flags.push({ code: 'POF_COUNTRY_RISK', severity: 'medium', description: `Money from ${s.overseas.country}, which is under FATF increased monitoring or UK sanctions: weigh it as a risk factor, check the sender against the sanctions list, and ask for more on where the money came from.`, locator: where });
    if (s.notYetReceived) flags.push({ code: 'POF_NOT_YET_RECEIVED', severity: 'medium', description: `${FUND_SOURCE_LABEL[s.kind]} of ${gbp(s.amountPennies)} is not in the client's account yet${s.kind === 'overseas' ? ' (still abroad: allow for the exchange rate and the receiving bank\'s checks)' : ''}: exchange waits until it is.`, locator: where });
  });
  if (flags.length) return { outcome: 'flag', flags, reasons: flags.map((x) => x.code) };
  return { outcome: 'clear', reasons: ['every source evidenced', 'no gift, loan or higher-risk source', f.shortfallPennies === 0 ? 'declared funds cover the balance' : 'price not checked'] };
}

/** Questions the declaration itself raises (money.md 1.4, 2.1, 4.3, 4.5): drafted as queries to the client, once each. */
export function declarationQueries(f: ProofOfFundsFacts): Array<{ key: string; flagCode: string; question: string }> {
  const out: Array<{ key: string; flagCode: string; question: string }> = [];
  f.sources.forEach((s, i) => {
    if (s.kind === 'other') out.push({ key: `POF_SOURCE_UNCLEAR:${f.requestId}:${i}`, flagCode: 'POF_SOURCE_UNCLEAR', question: `You described ${gbp(s.amountPennies)} as "${s.description}". Please confirm the source of this money and attach evidence, such as a statement, letter or agreement.` });
    if (s.kind === 'dividend') out.push({ key: `POF_DIVIDEND:${f.requestId}:${i}`, flagCode: 'POF_DIVIDEND', question: 'For the dividend: please send the dividend voucher, the board minute declaring it and the company\'s latest filed accounts, and confirm it will be declared on your tax return.' });
    if (s.gift?.expectsShare || s.gift?.willLiveThere) out.push({ key: `POF_GIFT_NOT_A_GIFT:${f.requestId}:${i}`, flagCode: 'POF_GIFT_NOT_A_GIFT', question: `You told us ${s.gift.donorName} ${s.gift.expectsShare ? 'expects a share of the property' : 'will live in the property'}. Please confirm what has been agreed. If they are to own a share, this must be recorded in a declaration of trust instead of a gift letter.` });
    if (s.gift?.via?.trim()) out.push({ key: `POF_GIFT_VIA:${f.requestId}:${i}`, flagCode: 'POF_GIFT_VIA', question: `The gift from ${s.gift.donorName} comes through ${s.gift.via.trim()}. Please send a statement showing it reach ${s.gift.via.trim()} from ${s.gift.donorName} and leave for your account, and ask ${s.gift.via.trim()} to confirm in writing that they have no interest in the money.` });
  });
  return out;
}

/** What each buyer puts in, from the sources attributed to them (money.md 1.3): the contributions for the declaration of trust. */
export function contributionsFrom(f: ProofOfFundsFacts, buyers: string[]): Array<{ party: string; pennies: number }> | null {
  if (buyers.length < 2 || !f.sources.some((s) => s.owner || s.gift?.forBuyer)) return null;
  const by = new Map(buyers.map((b) => [b, 0]));
  for (const s of f.sources) {
    if (s.kind === 'mortgage') continue;
    const who = (s.gift?.forBuyer ?? s.owner)?.trim();
    const hit = who ? buyers.find((b) => samePerson(who, [b])) : null;
    if (hit) by.set(hit, (by.get(hit) ?? 0) + s.amountPennies);
    else for (const b of buyers) by.set(b, (by.get(b) ?? 0) + Math.round(s.amountPennies / buyers.length));
  }
  return [...by].map(([party, pennies]) => ({ party, pennies }));
}

/** The declaration rendered as the source document the decision cites (what the conveyancer opens). */
export function renderDeclaration(f: ProofOfFundsFacts, sub: ProofOfFundsSubmission, evidenceNames: Record<string, string>): string {
  const lines: string[] = [];
  lines.push('PROOF OF FUNDS DECLARATION', `Request: ${f.requestId}`, `Declarant: ${sub.declarant.fullName}${sub.declarant.email ? ` <${sub.declarant.email}>` : ''}${sub.declarant.phone ? ` ${sub.declarant.phone}` : ''}`, `Submitted: ${sub.submittedAt}`, '');
  lines.push('TOTALS');
  lines.push(`Purchase price: ${f.purchasePricePennies != null ? gbp(f.purchasePricePennies) : 'not stated'}`);
  lines.push(`Mortgage advance: ${f.mortgageAdvancePennies != null ? gbp(f.mortgageAdvancePennies) : 'none / not stated'}`);
  lines.push(`Balance the client must find: ${f.requiredPennies != null ? gbp(f.requiredPennies) : 'unknown'}`);
  lines.push(`Declared (excluding mortgage): ${gbp(f.totalDeclaredPennies)}`);
  if (f.shortfallPennies != null) lines.push(`Shortfall: ${gbp(f.shortfallPennies)}`);
  lines.push('');
  lines.push('SOURCES');
  sub.sources.forEach((s, i) => {
    lines.push(`Source ${i + 1}: ${FUND_SOURCE_LABEL[s.kind]}: ${gbp(s.amountPennies)}`);
    lines.push(`  ${s.description}`);
    if (s.bankName || s.accountHolder) lines.push(`  Account: ${[s.bankName, s.accountHolder].filter(Boolean).join(', ')}`);
    if (s.gift) lines.push(`  Gift from ${s.gift.donorName} (${s.gift.donorRelationship})${s.gift.donorAddress ? `, ${s.gift.donorAddress}` : ''}; repayable: ${s.gift.repayable ? 'YES' : 'no'}; donor abroad: ${s.gift.donorAbroad ? 'yes' : 'no'}`);
    if (s.overseas) lines.push(`  Overseas: ${s.overseas.country}; ${s.overseas.alreadyInUk ? 'already in a UK account' : 'not yet transferred'}`);
    const ev = [...s.evidenceDocumentIds, ...(s.gift?.donorEvidenceDocumentIds ?? [])];
    lines.push(`  Evidence attached: ${ev.length ? ev.map((id) => evidenceNames[id] ?? id).join('; ') : 'none'}`);
  });
  lines.push('');
  lines.push('DECLARATIONS');
  lines.push(`Complete and accurate: ${sub.declarations.accurate ? 'confirmed' : 'NOT confirmed'}`);
  lines.push(`No third-party interest: ${sub.declarations.noThirdPartyInterest ? 'confirmed' : 'NOT confirmed'}`);
  lines.push(`No undisclosed borrowing: ${sub.declarations.noUndisclosedBorrowing ? 'confirmed' : 'NOT confirmed'}`);
  if (sub.clientNote) lines.push('', 'CLIENT NOTE', sub.clientNote);
  return lines.join('\n');
}

/**
 * The deterministic briefing (what the conveyancer reads when the model is off, or its
 * output fails validation). Same shape as the AI one: totals, a row per source, the flags.
 */
export function templateBriefing(f: ProofOfFundsFacts, flags: Flag[], review?: TransactionReview | null, queries: PofQuery[] = []): string {
  const lines: string[] = [];
  if (f.round > 1) lines.push(`ROUND ${f.round}: the client has answered ${queries.filter((q) => q.status === 'answered').length} of ${queries.filter((q) => q.status !== 'withdrawn').length} queries (answers below).`, '');
  lines.push(`Proof of funds from ${f.declarantName}: ${f.sources.length} source${f.sources.length === 1 ? '' : 's'} declared totalling ${gbp(f.totalDeclaredPennies)}${f.requiredPennies != null ? ` against ${gbp(f.requiredPennies)} needed after the mortgage` : ''}${f.shortfallPennies ? `: SHORTFALL ${gbp(f.shortfallPennies)}` : f.shortfallPennies === 0 ? ': covers the balance' : ''}.`, '');
  f.sources.forEach((s, i) => {
    lines.push(`${i + 1}. ${FUND_SOURCE_LABEL[s.kind]} ${gbp(s.amountPennies)}: ${s.description}${s.evidenceCount ? ` (${s.evidenceCount} document${s.evidenceCount === 1 ? '' : 's'})` : ' (no documents)'}${s.gift ? `: gift from ${s.gift.donorName}, ${s.gift.donorRelationship}${s.gift.repayable ? ', REPAYABLE' : ''}${s.gift.donorAbroad ? ', donor abroad' : ''}` : ''}`);
  });
  lines.push('');
  if (review?.statements.length) {
    lines.push('Statements read:');
    review.statements.forEach((st) => lines.push(`- ${st.fileName ?? st.documentId}: ${st.readable ? `${st.holder ?? 'holder not read'} · ${st.bank ?? ''} · ${st.from ?? '?'} to ${st.to ?? '?'} · ${st.transactions} transactions (${st.credits} credits) · closing ${st.closingPennies != null ? gbp(st.closingPennies) : 'not read'}` : 'NOT READABLE'}`));
    lines.push('');
  }
  if (flags.length) {
    lines.push('Points for your attention:');
    flags.forEach((fl, i) => lines.push(`${i + 1}. [${fl.severity.toUpperCase()}] ${fl.description}${fl.locator?.section ? ` (see ${fl.locator.section})` : ''}${FLAG_GUIDANCE[fl.code.split(':')[0]] ? `\n   ${FLAG_GUIDANCE[fl.code.split(':')[0]]}` : ''}`));
  } else {
    lines.push('Nothing flagged by the rules: every source is evidenced, the statements were read and show no unusual credits, there is no gift, loan or higher-risk source, and the declared funds cover the balance. Confirm the documents say what the client says they say.');
  }
  const open = queries.filter((q) => q.status === 'draft' || q.status === 'sent');
  const answered = queries.filter((q) => q.status === 'answered');
  if (answered.length) {
    lines.push('', 'Answers from the client:');
    answered.forEach((q) => lines.push(`- Q: ${q.question}\n  A: ${q.answer}${q.answerEvidenceDocumentIds.length ? ` (${q.answerEvidenceDocumentIds.length} document${q.answerEvidenceDocumentIds.length === 1 ? '' : 's'} attached)` : ''}`));
  }
  if (open.length) {
    lines.push('', `Queries drafted for the client (${open.length}): "query" sends them; edit or withdraw any first:`);
    open.forEach((q, i) => lines.push(`${i + 1}. ${q.question}`));
  }
  lines.push('', `Risk rating from the flags: ${riskRating(flags).toUpperCase()}${riskRating(flags) === 'enhanced' ? ': enhanced due diligence applies (record the additional measures taken).' : '.'}`);
  lines.push('Check in the source: the declaration and each attached document. Statements must show the balance building up, not just a closing figure.');
  return lines.join('\n');
}

// ───────────────────────────── bank statements: transaction-level facts ─────────────────────────────

export interface StatementTransaction {
  /** ISO date. */
  date: string;
  description: string;
  /** Signed pennies: credits positive, debits negative. */
  amountPennies: number;
  /** Running balance after the transaction, if the statement shows it. */
  balancePennies?: number | null;
  /** The other party as printed (payer / payee / reference), if any. */
  counterparty?: string | null;
}

/** A statement line as the review quotes it, and as a connected account's statement prints it (statementText), so the quote is found. */
export const statementLine = (t: StatementTransaction): string => `${t.date} ${t.description} ${t.amountPennies >= 0 ? '+' : '−'}${gbp(Math.abs(t.amountPennies))}`;

/** One bank statement (or a run of pages for one account) as the pipeline read it. */
export interface StatementFacts {
  accountHolder: string | null;
  bankName: string | null;
  /** Last four digits only — the full number is never extracted. */
  accountLast4: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  openingBalancePennies: number | null;
  closingBalancePennies: number | null;
  transactions: StatementTransaction[];
  /** Regular salary / wages credits the extractor recognised (employer name as printed). */
  salaryCredits: Array<{ date: string; amountPennies: number; payer: string }>;
  confidence: number;
}

/** A payslip as the reader sees it: who was paid, by whom, when, how much. */
export interface PayslipFacts {
  employeeName: string | null;
  employer: string | null;
  payDate: string | null;
  netPayPennies: number | null;
  grossPayPennies: number | null;
  confidence: number;
}
export type EvidenceKind = 'bank_statement' | 'payslip' | 'gift_letter' | 'id_document' | 'sale_memorandum' | 'other';

export interface EvidenceDocument {
  id: string;
  fileName: string | null;
  /** What the reader took it for. */
  kind?: EvidenceKind;
  /** Present when it is a payslip. */
  payslip?: PayslipFacts | null;
  /** Which declared source (1-based index) it was attached to, or null for donor documents. */
  sourceIndex: number | null;
  donorFor: number | null;
  /** Present when the pipeline could read it as a statement; null for a gift letter, an ID, an unreadable scan. */
  statement: StatementFacts | null;
  /** The extractor's reason when a statement was expected and not read. */
  unreadable: string | null;
  /** Where the lines came from: an account connected by open banking (the bank's own data) or a statement the client uploaded. */
  provenance?: 'open_banking' | 'upload';
}

/**
 * The firm's source-of-funds policy — the numbers the rules use. An MLRO sets these; the
 * defaults are the conservative end of common practice (docs/proof-of-funds.md §3).
 */
export interface ProofOfFundsPolicy {
  /** A single credit at or above this is queried unless it is salary or a declared source. */
  largeCreditPennies: number;
  /** …or at or above this share of the amount declared for the source the statement supports. */
  largeCreditShareOfSource: number;
  /** Any cash / counter deposit at or above this is queried (below it, only if there are several). */
  cashDepositPennies: number;
  /** Several smaller cash deposits within the period are queried together (structuring). */
  cashDepositCount: number;
  /** A credit that leaves again (≥ this share of it) within N days looks like layering. */
  inAndOutDays: number;
  inAndOutShare: number;
  /** Statements must cover at least this many days ending within `staleDays` of the submission. */
  coverageDays: number;
  staleDays: number;
  /** Round-sum credits (multiples of this) at or above largeCreditPennies are noted. */
  roundSumPennies: number;
}

export const POF_POLICY: ProofOfFundsPolicy = {
  largeCreditPennies: 5_000_00,
  largeCreditShareOfSource: 0.2,
  cashDepositPennies: 1_000_00,
  cashDepositCount: 3,
  inAndOutDays: 10,
  inAndOutShare: 0.8,
  coverageDays: 90,
  staleDays: 45,
  roundSumPennies: 1_000_00,
};

/** Descriptions that mark a credit as cash. Bank wording varies; these are the common prints. */
const CASH_RE = /\b(cash|counter credit|cash dep|atm dep|paid in at|post office|branch dep|ctr credit|cash & dep)\b/i;
const CRYPTO_RE = /\b(coinbase|binance|kraken|crypto\.com|gemini|bitstamp|etoro|revolut crypto|bitcoin|btc|ethereum|luno|uphold|moonpay|paypal crypto)\b/i;
const GAMBLING_RE = /\b(bet365|betfair|william hill|paddy ?power|ladbrokes|coral|sky ?bet|betway|888|unibet|betfred|pokerstars|gala|foxy|tombola|lottery|national lottery|casino|bingo|bwin|virgin games|mecca)\b/i;
const OVERSEAS_RE = /\b(swift|iban|international|intl|inward payment|foreign|fx|wise|transferwise|western union|moneygram|remitly|worldremit|xe\.com|ofx|currencies direct|eur|usd|aed|inr|pkr|cny|hkd|sgd|aud|cad|zar|ngn)\b/i;
const SALARY_RE = /\b(salary|wages|payroll|bacs credit|pay|net pay|hmrc|dwp|universal credit|pension|child benefit)\b/i;
const LOAN_RE = /\b(loan|lending|finance|klarna|clearpay|zopa|ratesetter|funding circle|lendable|amigo|bamboo)\b/i;

const days = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const norm = (x: string | null | undefined): string => (x ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
/** The people a printed account-holder line names: "MR A SMITH & MRS B SMITH", "A Smith and B Jones", "A Smith / B Jones". */
export function holderNames(holder: string | null | undefined): string[] {
  return (holder ?? '').split(/\s*(?:&|\/|\band\b|,)\s*/i).map((x) => x.trim()).filter((x) => x.length > 1);
}
const TITLE_RE = /^(mr|mrs|ms|miss|mx|dr|prof|sir|lady|lord|rev)$/;
/**
 * Is this one printed name the same person as one of the known parties? Surname AND first initial, so that the two
 * holders of a family joint account ("MRS A SHAH & MR V SHAH" against a declared donor Anita Shah) are told apart —
 * the loose surname match `looksLike` cannot, and a joint account is usually shared by people with the same surname.
 */
export function samePerson(printed: string, known: string[]): boolean {
  const toks = norm(printed).split(' ').filter((t) => t && !TITLE_RE.test(t));
  if (toks.length === 0) return false;
  const surname = toks[toks.length - 1];
  const initial = toks.length > 1 ? toks[0][0] : null;
  return known.some((k) => {
    const kt = norm(k).split(' ').filter((t) => t && !TITLE_RE.test(t));
    if (kt.length === 0) return false;
    if (kt[kt.length - 1] !== surname) return false;
    return initial == null || kt.length === 1 || kt[0][0] === initial;
  });
}
/** Does a printed name look like one of the known parties (holder, declarant, donor, employer)? Loose surname match. */
function looksLike(name: string | null | undefined, known: string[]): boolean {
  const n = norm(name);
  if (!n) return false;
  return known.some((k) => {
    const parts = norm(k).split(' ').filter((p) => p.length > 2);
    return parts.length > 0 && parts.some((p) => n.includes(p));
  });
}

/** A query the conveyancer puts to the client about one transaction (or one gap). Drafted by the rules, edited by a person. */
export interface DraftQuery {
  /** Stable within a submission: `<flagCode>:<docId>:<txIndex>` or `<flagCode>:<docId>`. */
  key: string;
  flagCode: string;
  documentId: string;
  transaction: StatementTransaction | null;
  question: string;
}

export interface TransactionReview {
  flags: Flag[];
  queries: DraftQuery[];
  /** Payslips read, for the briefing: income evidence, kept apart from the statements. */
  payslips: Array<{ documentId: string; fileName: string | null; employee: string | null; employer: string | null; payDate: string | null; netPennies: number | null }>;
  /** Per-document coverage summary for the briefing. */
  statements: Array<{ documentId: string; fileName: string | null; holder: string | null; bank: string | null; from: string | null; to: string | null; transactions: number; credits: number; closingPennies: number | null; readable: boolean; provenance?: 'open_banking' | 'upload' }>;
}

/**
 * The transaction-level review — what the guidance means by "scrutinise the statements":
 * every credit that is not obviously salary or a declared source is a question until it is
 * answered. Deterministic; every flag is a fact about a printed line, with the line quoted.
 */
const sameName = (a: string, b: string): boolean => { const n = (x: string) => x.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean); const A = n(a); const B = n(b); if (!A.length || !B.length) return false; return A[A.length - 1] === B[B.length - 1] && (A[0][0] === B[0][0]); };

export function reviewTransactions(facts: ProofOfFundsFacts, evidence: EvidenceDocument[], submittedAt: string, policy: ProofOfFundsPolicy = POF_POLICY): TransactionReview {
  const flags: Flag[] = [];
  const queries: DraftQuery[] = [];
  const statements: TransactionReview['statements'] = [];
  const knownParties = [facts.declarantName, ...facts.sources.flatMap((s) => [s.gift?.donorName ?? '', s.gift?.jointDonorName ?? '', s.jointHolderName ?? ''])].filter(Boolean);
  const declaredEmployers = evidence.flatMap((e) => e.statement?.salaryCredits.map((c) => c.payer) ?? []);
  const push = (flag: Flag, q: DraftQuery | null) => {
    flags.push(flag);
    if (q) queries.push(q);
  };
  const cite = (doc: EvidenceDocument, t: StatementTransaction | null) => ({ section: `${doc.fileName ?? doc.id}${t ? ` · ${dateOf(t.date)} "${t.description}"` : ''}`, quote: t ? statementLine(t) : undefined });

  // Payslips: who was paid, by whom, how much. Income evidence that supports a salary-fed source but never replaces the account the money sits in.
  const payslips: TransactionReview['payslips'] = [];
  for (const doc of evidence.filter((e) => e.kind === 'payslip' && e.payslip)) {
    const ps = doc.payslip!;
    payslips.push({ documentId: doc.id, fileName: doc.fileName, employee: ps.employeeName, employer: ps.employer, payDate: ps.payDate, netPennies: ps.netPayPennies });
    const source = doc.sourceIndex != null ? facts.sources[doc.sourceIndex - 1] ?? null : null;
    const holders = [facts.declarantName, source?.jointHolderName ?? ''].filter(Boolean);
    if (ps.employeeName && holders.length && !holders.some((h) => sameName(h, ps.employeeName!))) {
      push({ code: 'PAYSLIP_NAME_MISMATCH', severity: 'medium', description: `Payslip "${doc.fileName ?? doc.id}" is in the name of ${ps.employeeName}, not ${holders.join(' / ')}.`, locator: cite(doc, null) }, { key: `PAYSLIP_NAME_MISMATCH:${doc.id}`, flagCode: 'PAYSLIP_NAME_MISMATCH', documentId: doc.id, transaction: null, question: `The payslip you attached is in the name of ${ps.employeeName}. Please confirm whose income this is and how it reaches the account holding the deposit.` });
    }
  }

  const statementDocs = evidence.filter((e) => e.statement || e.unreadable);
  for (const doc of statementDocs) {
    const st = doc.statement;
    if (!st) {
      statements.push({ documentId: doc.id, fileName: doc.fileName, holder: null, bank: null, from: null, to: null, transactions: 0, credits: 0, closingPennies: null, readable: false });
      push({ code: 'STATEMENT_UNREADABLE', severity: 'medium', description: `"${doc.fileName ?? doc.id}" could not be read as a bank statement (${doc.unreadable ?? 'no content'}). It has to be read by a person, or a clearer copy requested.`, locator: cite(doc, null) }, { key: `STATEMENT_UNREADABLE:${doc.id}`, flagCode: 'STATEMENT_UNREADABLE', documentId: doc.id, transaction: null, question: `We could not read "${doc.fileName ?? 'one of your documents'}". Please send a clear, complete copy (every page, all four corners visible) or the PDF download from your online banking.` });
      continue;
    }
    const source = doc.sourceIndex != null ? facts.sources[doc.sourceIndex - 1] ?? null : null;
    const donor = doc.donorFor != null ? facts.sources[doc.donorFor - 1]?.gift ?? null : null;
    const expectedHolders = donor ? [donor.donorName, donor.jointDonorName ?? ''] : [facts.declarantName, source?.jointHolderName ?? '', source?.description ?? ''];
    const credits = st.transactions.filter((t) => t.amountPennies > 0);
    statements.push({ documentId: doc.id, fileName: doc.fileName, holder: st.accountHolder, bank: st.bankName, from: st.periodFrom, to: st.periodTo, transactions: st.transactions.length, credits: credits.length, closingPennies: st.closingBalancePennies, readable: true, provenance: doc.provenance ?? 'upload' });

    // Whose account is this? A joint account names two people; the second is a contributor the client must have declared.
    const undeclared = holderNames(st.accountHolder).filter((h) => !samePerson(h, [...expectedHolders, ...knownParties].filter(Boolean)));
    if (holderNames(st.accountHolder).length > 1 && undeclared.length > 0 && looksLike(st.accountHolder, expectedHolders.filter(Boolean))) {
      push({ code: 'JOINT_ACCOUNT_UNDECLARED', severity: 'high', description: `"${doc.fileName ?? doc.id}" is a joint account (${st.accountHolder}); ${undeclared.join(' and ')} ${undeclared.length === 1 ? 'is' : 'are'} not declared as ${donor ? 'a donor' : 'a joint holder'}. Their share of the money is a third-party contribution: ID/AML and a signed gift letter or no-interest confirmation are needed.`, locator: cite(doc, null) }, { key: `JOINT_ACCOUNT_UNDECLARED:${doc.id}`, flagCode: 'JOINT_ACCOUNT_UNDECLARED', documentId: doc.id, transaction: null, question: `The statement "${doc.fileName ?? ''}" is in the names of ${st.accountHolder}. Please name the other account holder on the form${donor ? ' as a joint donor' : ' as a joint account holder'}: they will need to give their ID and sign to confirm the money is a gift and they claim no interest in the property.` });
    } else if (st.accountHolder && !looksLike(st.accountHolder, expectedHolders.filter(Boolean))) {
      push({ code: 'HOLDER_MISMATCH', severity: 'high', description: `"${doc.fileName ?? doc.id}" is in the name of ${st.accountHolder}, which does not match ${donor ? `the donor (${donor.donorName})` : `the client (${facts.declarantName})`}.`, locator: cite(doc, null) }, { key: `HOLDER_MISMATCH:${doc.id}`, flagCode: 'HOLDER_MISMATCH', documentId: doc.id, transaction: null, question: `The statement "${doc.fileName ?? ''}" is in the name of ${st.accountHolder}. Please explain whose account this is and how the money in it relates to your purchase.` });
    }
    // Coverage: period length, recency, gaps.
    if (st.periodFrom && st.periodTo) {
      const covered = days(st.periodFrom, st.periodTo);
      const stale = days(st.periodTo, submittedAt.slice(0, 10));
      if (stale > policy.staleDays) push({ code: 'STATEMENT_STALE', severity: 'medium', description: `"${doc.fileName ?? doc.id}" ends on ${dateOf(st.periodTo)}, ${stale} days before the declaration; the balance today is not shown.`, locator: cite(doc, null) }, { key: `STATEMENT_STALE:${doc.id}`, flagCode: 'STATEMENT_STALE', documentId: doc.id, transaction: null, question: `Your statement for ${st.bankName ?? 'this account'} ends on ${dateOf(st.periodTo)}. Please send the statements from then up to today.` });
      if (covered < policy.coverageDays - 5 && !donor) push({ code: 'COVERAGE_SHORT', severity: 'low', description: `"${doc.fileName ?? doc.id}" covers ${covered} days (${dateOf(st.periodFrom)} to ${dateOf(st.periodTo)}); the firm's policy is ${policy.coverageDays} days.`, locator: cite(doc, null) }, null);
    }
    // Balance versus what this statement is supposed to prove.
    const targetPennies = donor ? (facts.sources[doc.donorFor! - 1]?.amountPennies ?? 0) : source?.amountPennies ?? 0;
    if (st.closingBalancePennies != null && targetPennies > 0 && st.closingBalancePennies < targetPennies && !(source && source.kind !== 'savings' && source.kind !== 'gift')) {
      push({ code: 'BALANCE_SHORT', severity: 'medium', description: `"${doc.fileName ?? doc.id}" closes at ${gbp(st.closingBalancePennies)} against ${gbp(targetPennies)} declared for ${donor ? 'the gift' : FUND_SOURCE_LABEL[source!.kind].toLowerCase()}.`, locator: cite(doc, null) }, { key: `BALANCE_SHORT:${doc.id}`, flagCode: 'BALANCE_SHORT', documentId: doc.id, transaction: null, question: `The closing balance on "${doc.fileName ?? 'this statement'}" is ${gbp(st.closingBalancePennies)}, but ${gbp(targetPennies)} was declared from this source. Please send a statement for the account holding the balance.` });
    }
    // Savings declared "from salary" with no salary in sight.
    if (source?.kind === 'savings' && st.transactions.length >= 10 && st.salaryCredits.length === 0 && !st.transactions.some((t) => t.amountPennies > 0 && SALARY_RE.test(t.description))) {
      push({ code: 'NO_SALARY_CREDITS', severity: 'medium', description: `Savings of ${gbp(source.amountPennies)} are declared but "${doc.fileName ?? doc.id}" shows no salary or regular income credits in the period.`, locator: cite(doc, null) }, { key: `NO_SALARY_CREDITS:${doc.id}`, flagCode: 'NO_SALARY_CREDITS', documentId: doc.id, transaction: null, question: `Your savings are described as coming from salary, but no salary credits appear on "${doc.fileName ?? 'the statement'}". Please send the last three months' statements for the account your salary is paid into.` });
    }

    // Line by line.
    let cashCount = 0;
    let cashTotal = 0;
    credits.forEach((t) => {
      const idx = st.transactions.indexOf(t);
      const key = (code: string) => `${code}:${doc.id}:${idx}`;
      const isSalary = st.salaryCredits.some((c) => c.date === t.date && c.amountPennies === t.amountPennies) || (SALARY_RE.test(t.description) && looksLike(t.counterparty ?? t.description, declaredEmployers));
      const large = t.amountPennies >= policy.largeCreditPennies || (targetPennies > 0 && t.amountPennies >= targetPennies * policy.largeCreditShareOfSource);
      const desc = `${dateOf(t.date)}: ${t.description} +${gbp(t.amountPennies)}`;
      if (CASH_RE.test(t.description)) {
        cashCount += 1;
        cashTotal += t.amountPennies;
        if (t.amountPennies >= policy.cashDepositPennies) push({ code: 'CASH_DEPOSIT', severity: 'high', description: `Cash paid in: ${desc}.`, locator: cite(doc, t) }, { key: key('CASH_DEPOSIT'), flagCode: 'CASH_DEPOSIT', documentId: doc.id, transaction: t, question: `On ${dateOf(t.date)} ${gbp(t.amountPennies)} was paid into your ${st.bankName ? `${st.bankName} ` : ''}account in cash ("${t.description}"). Please confirm the source of the cash and send evidence of it.` });
        return;
      }
      if (CRYPTO_RE.test(t.description) || CRYPTO_RE.test(t.counterparty ?? '')) {
        push({ code: 'CRYPTO_CREDIT', severity: 'high', description: `Credit from a cryptoasset exchange: ${desc}.`, locator: cite(doc, t) }, { key: key('CRYPTO_CREDIT'), flagCode: 'CRYPTO_CREDIT', documentId: doc.id, transaction: t, question: `On ${dateOf(t.date)} ${gbp(t.amountPennies)} arrived from what appears to be a cryptoasset exchange ("${t.description}"). Please send the exchange statements showing the original purchases, the sale, and the transfer to your bank, and tell us how the original investment was funded.` });
        return;
      }
      if (GAMBLING_RE.test(t.description) || GAMBLING_RE.test(t.counterparty ?? '')) {
        push({ code: 'GAMBLING_CREDIT', severity: 'high', description: `Credit from a gambling operator: ${desc}.`, locator: cite(doc, t) }, { key: key('GAMBLING_CREDIT'), flagCode: 'GAMBLING_CREDIT', documentId: doc.id, transaction: t, question: `On ${dateOf(t.date)} ${gbp(t.amountPennies)} was received from "${t.description}". Please explain this credit and send the operator's account history for the period.` });
        return;
      }
      if (OVERSEAS_RE.test(t.description) || OVERSEAS_RE.test(t.counterparty ?? '')) {
        push({ code: 'OVERSEAS_CREDIT', severity: large ? 'high' : 'medium', description: `Credit from overseas / a money-transfer service: ${desc}.`, locator: cite(doc, t) }, { key: key('OVERSEAS_CREDIT'), flagCode: 'OVERSEAS_CREDIT', documentId: doc.id, transaction: t, question: `On ${dateOf(t.date)} ${gbp(t.amountPennies)} arrived from abroad or via a transfer service ("${t.description}"). Please confirm who sent it, from which country and the source of the money, and send the sending account's statement.` });
        return;
      }
      if (LOAN_RE.test(t.description) && large) {
        push({ code: 'LOAN_CREDIT', severity: 'high', description: `Credit that looks like a loan. ${desc}.`, locator: cite(doc, t) }, { key: key('LOAN_CREDIT'), flagCode: 'LOAN_CREDIT', documentId: doc.id, transaction: t, question: `On ${dateOf(t.date)} ${gbp(t.amountPennies)} arrived from "${t.description}", which appears to be a loan. Please confirm whether any of the purchase money is borrowed and, if so, the lender and terms. Your mortgage lender must be told of any borrowing.` });
        return;
      }
      // A one-off the client declared (a bonus, a redundancy payment, a pension lump sum, an inheritance): evidenced by its own document, not queried as unknown (money.md 2.6).
      const declaredOneOff = facts.sources.some((x) => ONE_OFF_SOURCES.has(x.kind) && x.evidenceCount > 0 && Math.abs(x.amountPennies - t.amountPennies) <= x.amountPennies * 0.05);
      if (large && !isSalary && !declaredOneOff) {
        const thirdParty = t.counterparty && !looksLike(t.counterparty, [...expectedHolders, ...knownParties].filter(Boolean));
        const round = t.amountPennies % policy.roundSumPennies === 0;
        const code = thirdParty ? 'THIRD_PARTY_CREDIT' : 'LARGE_CREDIT';
        push({ code, severity: thirdParty ? 'high' : 'medium', description: `${thirdParty ? `Large credit from a third party (${t.counterparty})` : 'Large credit'}${round ? ', round sum' : ''}: ${desc}.`, locator: cite(doc, t) }, { key: key(code), flagCode: code, documentId: doc.id, transaction: t, question: thirdParty ? `On ${dateOf(t.date)} ${gbp(t.amountPennies)} was received from ${t.counterparty}. Please confirm who this is, the reason for the payment, and whether any of it is a gift or loan towards the purchase.` : `On ${dateOf(t.date)} ${gbp(t.amountPennies)} was paid in ("${t.description}"). Please confirm the source of this money and send evidence, for example the sending account's statement.` });
        // In and out: the same money leaves again within days.
        const out = st.transactions.slice(idx + 1).find((u) => u.amountPennies < 0 && Math.abs(u.amountPennies) >= t.amountPennies * policy.inAndOutShare && days(t.date, u.date) <= policy.inAndOutDays);
        if (out) push({ code: 'IN_AND_OUT', severity: 'high', description: `The ${gbp(t.amountPennies)} received on ${dateOf(t.date)} left again on ${dateOf(out.date)} (${out.description}, ${gbp(Math.abs(out.amountPennies))}).`, locator: cite(doc, out) }, { key: key('IN_AND_OUT'), flagCode: 'IN_AND_OUT', documentId: doc.id, transaction: out, question: `${gbp(t.amountPennies)} came in on ${dateOf(t.date)} and ${gbp(Math.abs(out.amountPennies))} went out on ${dateOf(out.date)} ("${out.description}"). Please explain both movements.` });
      }
    });
    if (cashCount >= policy.cashDepositCount) push({ code: 'CASH_PATTERN', severity: 'high', description: `${cashCount} cash deposits totalling ${gbp(cashTotal)} on "${doc.fileName ?? doc.id}".`, locator: cite(doc, null) }, { key: `CASH_PATTERN:${doc.id}`, flagCode: 'CASH_PATTERN', documentId: doc.id, transaction: null, question: `Your ${st.bankName ? `${st.bankName} ` : ''}statement shows ${cashCount} cash deposits totalling ${gbp(cashTotal)}. Please confirm the source of the cash. If it is from work or a business, please send the supporting records.` });
    // Balance jump without visible income.
    if (st.openingBalancePennies != null && st.closingBalancePennies != null && st.closingBalancePennies - st.openingBalancePennies >= policy.largeCreditPennies * 2 && credits.every((t) => t.amountPennies < policy.largeCreditPennies) && st.salaryCredits.length === 0) {
      push({ code: 'BALANCE_JUMP', severity: 'medium', description: `"${doc.fileName ?? doc.id}" rises from ${gbp(st.openingBalancePennies)} to ${gbp(st.closingBalancePennies)} with no single large credit and no salary, many small credits.`, locator: cite(doc, null) }, { key: `BALANCE_JUMP:${doc.id}`, flagCode: 'BALANCE_JUMP', documentId: doc.id, transaction: null, question: `The balance on "${doc.fileName ?? 'this account'}" rose by ${gbp(st.closingBalancePennies - st.openingBalancePennies)} over the period through smaller credits. Please confirm what these are.` });
    }
  }

  // Declared sources with an amount but no statement that could be read for them.
  facts.sources.forEach((s, i) => {
    if (s.kind === 'mortgage' || s.amountPennies === 0) return;
    // A gift's money is seen on the donor's statement as much as on the client's: the letter beside it is not the evidence of the money.
    const forSource = (d: { sourceIndex: number | null; donorFor: number | null }) => d.sourceIndex === i + 1 || (s.kind === 'gift' && d.donorFor === i + 1);
    const readable = statementDocs.some((d) => forSource(d) && d.statement);
    const attached = evidence.some((d) => d.sourceIndex === i + 1);
    const slips = evidence.filter((d) => d.sourceIndex === i + 1 && d.kind === 'payslip');
    if (attached && !readable && !statementDocs.some((d) => d.sourceIndex === i + 1) && slips.length) {
      // Payslips show the income; the statements show the money. Ask for the statements, plainly, and note what the payslips do establish.
      const net = slips.map((d) => d.payslip?.netPayPennies ?? 0).filter(Boolean);
      const employer = slips.map((d) => d.payslip?.employer).find(Boolean) ?? null;
      push({ code: `PAYSLIPS_NOT_STATEMENTS:${s.kind.toUpperCase()}`, severity: 'medium', description: `${slips.length} payslip${slips.length === 1 ? '' : 's'} attached for ${FUND_SOURCE_LABEL[s.kind].toLowerCase()} (${gbp(s.amountPennies)})${employer ? ` from ${employer}` : ''}${net.length ? `, net ${gbp(Math.max(...net))} a period` : ''}: income is evidenced, but no statement shows the money.`, locator: cite(slips[0], null) }, { key: `PAYSLIPS_NOT_STATEMENTS:${i + 1}`, flagCode: 'PAYSLIPS_NOT_STATEMENTS', documentId: slips[0].id, transaction: null, question: `Your payslips show your income${employer ? ` from ${employer}` : ''}. We also need bank statements showing the money. Please attach the last three months' statements for the account your salary is paid into and, if different, for the account the ${FUND_SOURCE_LABEL[s.kind].toLowerCase()} are held in.` });
      return;
    }
    if (attached && !readable && !statementDocs.some((d) => forSource(d))) {
      push({ code: `NO_STATEMENT:${s.kind.toUpperCase()}`, severity: 'medium', description: `The documents attached for ${FUND_SOURCE_LABEL[s.kind].toLowerCase()} (${gbp(s.amountPennies)}) are not bank statements; the money itself has not been seen.`, locator: { section: `Source ${i + 1}` } }, { key: `NO_STATEMENT:${i + 1}`, flagCode: 'NO_STATEMENT', documentId: '', transaction: null, question: `For the ${gbp(s.amountPennies)} from ${FUND_SOURCE_LABEL[s.kind].toLowerCase()}, please send the bank statements for the account the money is in now, covering the last three months.` });
    }
  });
  return { flags, queries, statements, payslips };
}

/** A query as recorded on the log / projection. */
export interface PofQuery {
  id: string;
  key: string;
  flagCode: string;
  documentId: string | null;
  transaction: StatementTransaction | null;
  question: string;
  raisedAt: string;
  raisedBy: string;
  status: 'draft' | 'sent' | 'answered' | 'withdrawn';
  sentAt: string | null;
  answer: string | null;
  answerEvidenceDocumentIds: string[];
  answeredAt: string | null;
}

/** Enhanced due diligence is required by regulation in these situations (docs/proof-of-funds.md §4); the machine records the rating, the MLRO applies it. */
export const EDD_TRIGGER_CODES = ['POF_HIGH_RISK_COUNTRY', 'POF_CASH', 'POF_HIGH_RISK:CASH', 'POF_HIGH_RISK:DIRECTORS_LOAN', 'POF_HIGH_RISK:BRIDGING_LOAN', 'POF_HIGH_RISK:DIVIDEND', 'POF_HIGH_RISK:CRYPTO', 'POF_HIGH_RISK:OVERSEAS', 'POF_HIGH_RISK:LOAN', 'POF_HIGH_RISK:BUSINESS_INCOME', 'POF_GIFT_DONOR_ABROAD', 'CRYPTO_CREDIT', 'GAMBLING_CREDIT', 'OVERSEAS_CREDIT', 'CASH_PATTERN', 'IN_AND_OUT', 'HOLDER_MISMATCH', 'GAMBLING_SPEND', 'GIFT_DONOR_FUNDS_RECENT'] as const;

export type PofRiskRating = 'standard' | 'enhanced';
export function riskRating(flags: Flag[]): PofRiskRating {
  return flags.some((f) => (EDD_TRIGGER_CODES as readonly string[]).includes(f.code)) ? 'enhanced' : 'standard';
}

/** Standard flags → what is normally asked for (used by the template briefing and shown next to each flag). */
export const FLAG_GUIDANCE: Record<string, string> = {
  GIFT_NOT_EVIDENCED: 'A gift letter is not the money. The donor\'s own account must show the funds (and how they came to have them), or the client\'s account must show the gift arriving from the donor.',
  GIFT_DONOR_FUNDS_RECENT: 'The donor received a large sum shortly before the gift. Trace it one step back (their sale, maturing policy, inheritance): the donor\'s source of funds is part of the client\'s.',
  SAVINGS_PREDATE_HISTORY: 'The savings were already there when the bank history starts. A short account of how they were built up (source of wealth), with older statements if held, completes the picture.',
  SAVINGS_GROWTH_UNEXPLAINED: 'The balance grew by more than the income and known transfers into it. The difference is money from somewhere not yet seen: ask where, and trace it.',
  OWN_ACCOUNT_NOT_PROVIDED: 'Money moved in from another of the client\'s accounts that we have not seen. That account shows where the money was built up; ask for it (connected or statements).',
  GAMBLING_SPEND: 'Regular gambling spend is not in itself a problem, but winnings as a source of funds need the operator\'s history (stakes and returns); it is an enhanced due diligence indicator.',
  LOAN_RECENT: 'A loan taken out recently may be funding part of the purchase. Borrowing towards the deposit must be disclosed to the mortgage lender.',
  SOURCE_NOT_SEEN: 'The declared source has not been seen arriving in the accounts provided: the completion statement or estate accounts, or the account it went into, will show it.',
  CASH_DEPOSIT: 'Cash is the highest-risk form of funds: the client must explain where it came from and evidence how it was earned or accumulated. Repeated cash deposits are a reason to consider the firm\'s reporting obligations.',
  CASH_PATTERN: 'Several cash deposits below any single threshold is the classic structuring pattern. Ask, record the answer, and consider whether the explanation is plausible against the client\'s known income.',
  THIRD_PARTY_CREDIT: 'Money from anyone other than the client is a third-party source: it needs its own source-of-funds evidence and, if it is a gift or a loan, the lender must be told.',
  LARGE_CREDIT: 'A large credit that is not salary or a declared source has to be explained and traced one step back (the sending account, a sale, a maturing policy).',
  IN_AND_OUT: 'Money that arrives and leaves within days is not savings; it may be a loan, a favour, or layering. The client must explain both legs.',
  CRYPTO_CREDIT: 'Cryptoassets are treated as higher risk by the guidance: the trail must run from the original purchase (and how that was funded) to the sale and the sterling transfer.',
  GAMBLING_CREDIT: 'Gambling winnings can be legitimate; the operator\'s account history should show the stakes and the wins, and the stakes must themselves be explained.',
  OVERSEAS_CREDIT: 'Funds from outside the UK need the sending account\'s statement and an explanation of how the money was earned there; high-risk third countries call for enhanced due diligence.',
  LOAN_CREDIT: 'Borrowed money changes the affordability picture and must be declared to the mortgage lender; an undisclosed loan is a common reason an offer is withdrawn.',
  HOLDER_MISMATCH: 'A statement in someone else\'s name is that person\'s money until shown otherwise: their identity and source of funds are needed.',
  JOINT_ACCOUNT_UNDECLARED: 'Money in a joint account belongs to both holders. The other holder is a contributor: they are identified like a donor, sign the gift letter (or confirm they claim no interest), and the lender is told.',
  POF_GIFT_NON_FAMILY: 'A gift from someone outside the family is one most lenders will not accept: report it and wait for the lender\'s written instructions before proceeding.',
  POF_MISSING_DECLARANT: 'A co-buyer who has not confirmed the declaration has not declared their source of funds: get their confirmation or send them the form.',
  POF_SALE_PROCEEDS_UNLINKED: 'Sale proceeds need the sale: link the matter, or the other side\'s completion statement and the memorandum of sale.',
  POF_CASH_PURCHASE: 'With no lender the firm is the only check on the money: trace every source in full and record the source of wealth where the sums are large for the client\'s circumstances.',
  SOURCE_OF_WEALTH: 'Enhanced due diligence asks how the client came to have their overall wealth, not only where these funds sit; record the answer and whether it is plausible against what is known of them.',
  POF_GIFT_JOINT_ACCOUNT: 'Both holders of the donor\'s joint account are donors: an ID/AML check and the gift letter for each, and both named to the lender.',
  POF_JOINT_HOLDER: 'A non-buying joint holder of the client\'s account is a third-party contributor: ID/AML check and a signed confirmation that their share is gifted and they claim no interest; the lender is told.',
  STATEMENT_STALE: 'Source of funds must be current at the point money is received; ask for statements up to date.',
  STATEMENT_UNREADABLE: 'An unreadable document is no evidence; get a legible copy or the bank\'s PDF.',
  BALANCE_SHORT: 'The money declared must be visible in the accounts shown; ask where the balance is.',
  BALANCE_JUMP: 'A balance that grows through many small credits without salary needs explaining: a side business, rent, family support.',
  NO_SALARY_CREDITS: 'If savings come from salary, salary should be visible; otherwise the statement is not the account the savings came from.',
  NO_STATEMENT: 'A gift letter or an ID is not proof of funds; the money has to be seen in an account.',
  PAYSLIPS_NOT_STATEMENTS: 'Payslips evidence the income, not the money: ask for the statements of the account the salary is paid into and the account the funds are held in.',
  PAYSLIP_NAME_MISMATCH: 'Income in another name is a third party\'s money until explained: whose, and how it reaches the deposit account.',
  COVERAGE_SHORT: 'Three months is the usual minimum; less may be acceptable with a reason, and the MLRO decides.',
  POF_COUNTRY_RISK: 'A country under increased monitoring is a geographic risk factor (MLR 2017 reg 33(6)(c)): it does not by itself require enhanced due diligence, but the file should show it was weighed.',
  POF_HIGH_RISK_COUNTRY: 'A high-risk third country makes enhanced due diligence mandatory (MLR 2017 reg 33): source of wealth, the purpose of the money, and the MLRO\'s approval before sign-off. Escalate the decision to the MLRO.',
  POF_NOT_YET_RECEIVED: 'Money still to arrive (an estate, a share sale, a remortgage, money abroad) is not money in hand: the estate\'s or lender\'s letter with the expected date, and exchange held until it is in client account or the other solicitor undertakes to send it.',
  POF_GIFT_NOT_A_GIFT: 'Money given in return for a share, or to someone who will live there, is not a gift: a declaration of trust, or the occupier\'s consent after independent advice, and the lender told.',
  POF_LENDER_RULE: "The lender's own rules (its Part 2) forbid this kind of deposit: report it and act only on its written reply.",
  POF_CASH: 'Cash is the highest-risk form of money: refuse it into client account and trace it from where it was banked.',
  QUERY_UNANSWERED: 'A query the client has not answered leaves the flag open; sign-off is not available until every query is answered or withdrawn.',
};

/**
 * A statement we hold only as facts (an account connected by open banking: no file) as plain text, newest line first,
 * each line printed as the review quotes it, so the decision panel can show it and highlight the line a flag is about.
 */
export function statementText(st: StatementFacts, meta: { fetchedAt?: string | null } = {}): string {
  const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '?');
  const head = [
    `${(st.bankName ?? 'Bank').toUpperCase()}${st.accountLast4 ? ` ····${st.accountLast4}` : ''}`,
    st.accountHolder ? `Account holder: ${st.accountHolder}` : null,
    `Connected by open banking${meta.fetchedAt ? `, read ${day(meta.fetchedAt)}` : ''}`,
    `${day(st.periodFrom)} to ${day(st.periodTo)}${st.closingBalancePennies != null ? ` · closing balance ${gbp(st.closingBalancePennies)}` : ''}`,
  ].filter(Boolean);
  const lines = [...st.transactions].sort((a, b) => b.date.localeCompare(a.date)).map(statementLine);
  return `${head.join('\n')}\n\n${lines.join('\n')}\n`;
}
