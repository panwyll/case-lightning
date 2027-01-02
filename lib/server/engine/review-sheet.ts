/**
 * What a document review shows, and all it shows (docs/spec/decisions.md "The review sheet"): the points that need a
 * person, each with the words on the page and the move that settles it, then one plain table of what the document says
 * against what the case holds. Each fact is said once. A point's first move is the one a careful conveyancer would
 * usually make, with its words already written, so most reviews are read, then sent.
 *
 * Pure: decision-context.ts passes what it has loaded, the panel renders it, the resolve route checks the answer
 * against it, and machine.ts settlePoints does what each move says.
 */
import { questionAbout } from './enquiry-replies';
import { titleNumberSlips, titlesHeld } from './title-numbers';
import { searchNameOf } from '../comms/templates';
import type { ContractFacts, DecisionKind, DecisionState, EnquiryReplyFacts, Flag, IdCheckFacts, IssueState, LeaseFacts, ManagementPackFacts, MatterState, MortgageOfferFacts, SearchFacts, SourceLocator, TitleFacts } from './types';
import { profileOf } from './transactions';
import { enquiryAbout } from './proposal-words';
import { dropCode, splitFinding } from './concise';
import { personName, thirdPartyOf } from './id-request';

/**
 * enquiry: asked of the other side's solicitor. question: asked of the client (or the person being checked).
 * lender: reported to the lender. advise: the client is told, in the report on title while one is still to go.
 * indemnity: the seller is asked to pay for a policy. accept: fine as it is, with the reason.
 */
export const MOVES = ['enquiry', 'question', 'lender', 'advise', 'indemnity', 'accept'] as const;
export type MoveId = (typeof MOVES)[number];
export interface SheetLink { documentId: string; page?: number | null; quote?: string | null }
export interface SheetRow { label: string; value: string; against?: string | null; link?: SheetLink | null; /** The email it went in, as sent. */ email?: { to: string | null; at: string; subject: string | null; body: string } | null }
export interface SheetMove { id: MoveId; label: string; /** The words that go, or the reason: drafted, for the person to change. */ text: string }
export interface SheetPoint { key: string; title: string; /** A check only the reviewer can say was made: never ticked for them. */ ours?: true; shows: Array<{ label?: string | null; text: string; link?: SheetLink | null }>; moves: SheetMove[]; issueIds: string[]; queryIds?: string[] }
export interface ReviewSheet { kind: DecisionKind; /** Which one, beside the heading: the search, or whose ID. */ of?: string | null; /** Shown above the points: what was asked and what came back. */ lead: SheetRow[]; points: SheetPoint[]; rows: SheetRow[] }
/** A point as the person settled it, with what the server knows of it. */
export interface SettledPoint { key: string; title: string; move: MoveId; text: string; issueIds: string[]; queryIds?: string[] }

export const SHEET_KINDS: ReadonlySet<DecisionKind> = new Set<DecisionKind>(['id_check', 'search', 'enquiry', 'mortgage', 'title', 'contract', 'management_pack', 'proof_of_funds', 'auto_clear']);
/** The fewest characters a reason or a message needs. */
export const MIN_TEXT = 5;

const gbp = (p: number | null | undefined) => (p == null ? null : `£${(p / 100).toLocaleString('en-GB', { maximumFractionDigits: p % 100 ? 2 : 0, minimumFractionDigits: p % 100 ? 2 : 0 })}`);
const day = (iso: string | null | undefined) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null; };
const cap = (t: string) => t.trim().replace(/^./, (c) => c.toUpperCase());
const titleCase = (t: string) => t.trim().split(/\s+/).map((w, i) => (i && /^(and|or|of|to|the|a|on|in|for|by|with|at)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
/** A search entry's code as a heading: what was looked at, without how it came out ("Cil Liability Clear" is "CIL Liability"). */
const labelOf = (code: string) => titleCase(code.replace(/^(LLC1|CON29|DW|ENV)_/, '').replace(/(_(NOT|NONE|NO)_(IDENTIFIED|FOUND|RECORDED))?(_CLEAR)?$/, '').replace(/^OTHER_ENTRY$/, 'ENTRY').replace(/_/g, ' ').toLowerCase()).replace(/\b(cil|hs2|epc|llc1|con29|tpo|s106)\b/gi, (w) => w.toUpperCase());
const stop = (t: string) => t.trim().replace(/[.\s]+$/, '');
const names = (xs: Array<string | null | undefined> | null | undefined) => (xs ?? []).filter((x): x is string => !!x?.trim()).map((n) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'-])\w/g, (c) => c.toUpperCase()) : n)).join(' and ') || null;
const norm = (n: string) => n.toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\.?\s+/g, '').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const same = (a: string[] | null | undefined, b: string[] | null | undefined) => !!a?.length && !!b?.length && a.length === b.length && a.every((x) => b.some((y) => norm(y) === norm(x)));
const addressKey = (a: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Who { address: string | null; clients: string[]; others: string[]; pricePennies: number | null; lender: string | null }
interface PointCtx { said: string; who: Who; s: MatterState; docId: string | null; quote: string | null }
interface Script { /** Settled by us at the document: nobody is asked and nothing is reported. */ ours?: true; title?: (c: PointCtx) => string; enquiry?: (c: PointCtx) => string; question?: (c: PointCtx) => string; lender?: (c: PointCtx) => string; advise?: (c: PointCtx) => string; /** What the point comes to where it cannot simply be accepted (a wrong title number): that it was put right, with how. */ settled?: string; /** A reason the page itself gives. */ accept?: (c: PointCtx) => string; order: MoveId[]; /** What the page says is the title already, or is not worth saying. */ hush?: boolean }

// ───────────────────────── what each kind of point usually needs ─────────────────────────

/** Indemnity policies on the file that cover a covenant. */
const policiesFor = (s: MatterState) => (s.title.supporting ?? []).filter((x) => x.facts.kind === 'indemnity_policy' && /covenant/i.test(`${x.facts.title} ${x.facts.covers}`));
const quoted = (c: PointCtx) => `“${stop(c.quote && c.quote.length > 25 ? c.quote : c.said)}”`;
const S: Record<string, Script> = {
  // The register
  RESTRICTION_FORM_A: { title: () => 'Form A restriction: second trustee required', order: ['enquiry', 'accept'],
    enquiry: () => 'There is a Form A restriction on the register and only one registered proprietor. Please confirm that a second trustee will be appointed to join in the contract and the transfer and give a receipt for the purchase money, and give us their full name. If a co-owner has died, please send a copy of the death certificate.' },
  RESTRICTION_CONSENT: { title: () => 'Restriction: consent or certificate required', order: ['enquiry', 'accept'],
    enquiry: (c) => `The register contains this restriction: ${quoted(c)}. Please confirm who gives the consent or certificate it asks for, and that you will supply it in a form HM Land Registry will accept on or before completion.` },
  RESTRICTION: { title: () => 'Restriction on the register', order: ['enquiry', 'accept'],
    enquiry: (c) => `The register contains this restriction: ${quoted(c)}. Please confirm how it will be complied with or removed on or before completion.` },
  COURT_ORDER: { title: () => 'Court order or pending action', order: ['enquiry', 'advise', 'accept'],
    enquiry: (c) => `The register shows: ${quoted(c)}. Please explain the proceedings, send a copy of the order or application, and confirm the entry will be removed on or before completion.`,
    advise: () => 'There is a court order or a pending court action noted on the title. It must be removed before exchange of contracts.' },
  CHARGE_NON_LENDER: { title: () => 'Non-mortgage charge', order: ['enquiry', 'accept'],
    enquiry: (c) => `The register shows: ${quoted(c)}. Please send the creditor's figure to release it, confirm the sale proceeds cover it, and confirm you will give an undertaking to discharge it on completion.` },
  TITLE_CLASS: { title: (c) => cap(stop(c.said)).slice(0, 80), order: ['enquiry', 'indemnity', 'advise', 'accept'],
    enquiry: () => 'The title is not absolute. Please explain why and confirm whether your client will apply to upgrade it before completion or pay for a title indemnity policy for our client and their lender.',
    lender: () => 'The title to the property is not absolute. Please confirm you will lend on it, and whether you require an indemnity policy.',
    advise: () => 'The title is not absolute, so HM Land Registry does not guarantee it in full. This may make the property harder to sell or mortgage.' },
  NOTICE: { title: () => 'Notice on the register', order: ['enquiry', 'advise', 'accept'],
    enquiry: (c) => `The register contains this notice: ${quoted(c)}. Please send a copy of the document it refers to and say whether it will be removed on completion.`,
    advise: (c) => `A notice on the title will bind you as owner: ${quoted(c)}.` },
  UNILATERAL_NOTICE: { title: () => 'Unilateral notice', order: ['enquiry', 'accept'],
    enquiry: (c) => `There is a unilateral notice on the register: ${quoted(c)}. Please explain the claim it protects and confirm it will be removed before exchange.` },
  HOME_RIGHTS: { title: () => 'Home rights notice', order: ['enquiry', 'accept'],
    enquiry: () => "A home rights notice is registered. Please confirm the person it protects will sign a release, and that you will hold the application to remove it before exchange." },
  OWNED_UNDER_SIX_MONTHS: { title: () => 'Seller registered for under six months', order: ['lender', 'enquiry', 'accept'],
    lender: () => "The seller has been the registered owner for less than six months. We report this under Part 1 of the UK Finance Mortgage Lenders' Handbook. Please confirm you are content to proceed.",
    enquiry: () => 'Your client has been the registered owner for less than six months. Please explain the circumstances of their purchase, and confirm the price they paid.' },
  COVENANT_BREACH: { title: () => 'Works in breach of covenant', order: ['enquiry', 'indemnity', 'advise', 'accept'],
    enquiry: (c) => policiesFor(c.s).length ? `The register contains this covenant: ${quoted(c)}. Works have been carried out at the property. We hold the indemnity policy “${policiesFor(c.s)[0].facts.title}”. Please confirm that it is in force, that the premium has been paid, that nobody able to enforce the covenant has been contacted, and that the policy will be handed over on completion.` : `The register contains this covenant: ${quoted(c)}. Works have been carried out at the property. Please send the consent given for them or, if there is none, confirm your client will pay for an indemnity policy for our client and their lender.`,
    advise: () => 'Works were carried out that require consent under a covenant on the title. A person with the benefit of the covenant could take action against you as owner.' },
  POSITIVE_COVENANT: { title: (c) => (/drive/i.test(c.said) ? 'Positive covenant: shared driveway costs' : 'Positive covenant: continuing obligation'), order: ['advise', 'enquiry', 'accept'],
    advise: (c) => (/drive/i.test(c.said) ? 'You will be liable for a share of the cost of maintaining the shared driveway. You will be asked to give a covenant to this effect in the transfer.' : `As owner you will be bound by this obligation, and will be asked to covenant to comply with it in the transfer: ${quoted(c)}.`),
    enquiry: (c) => `The register contains this obligation: ${quoted(c)}. Please confirm what has been paid under it in the last three years, that nothing is outstanding, and whether any work is planned.` },
  ESTATE_CHARGE: { title: () => 'Estate charge or management company', order: ['enquiry', 'advise', 'accept'],
    enquiry: () => "Please send the management company's information pack, confirm the yearly charge and that it is paid to date, and say what deed or certificate the company needs on completion.",
    advise: () => 'You will be liable for an annual estate charge. The amount can increase and the company can take action if it is unpaid.' },
  MINES_MANORIAL: { title: () => 'Mines, minerals or manorial rights excepted', order: ['advise', 'accept'],
    advise: () => 'Mines, minerals or manorial rights are excepted from the title and belong to someone else. This is common and rarely affects residential property.' },
  SELLER_IDENTITY_RISK: { title: () => 'Seller identity fraud indicators', order: ['enquiry', 'accept'],
    enquiry: () => "Please confirm when and how you verified your client's identity, what you did to satisfy yourselves that they are the registered owner of this property, and that you have met them or used an identity service that meets HM Land Registry's Digital ID Standard. Please also confirm when you were instructed." },
  MISSING_EASEMENT: { title: () => 'No registered right: shared access or services', order: ['enquiry', 'indemnity', 'accept'],
    enquiry: () => 'The property uses access or services that cross other land, and the register shows no right to do so. Please send evidence of the right or, if there is none, confirm your client will obtain a deed of grant or pay for an indemnity policy.' },
  TENURE_MISMATCH: { settled: 'Corrected', title: (c) => cap(stop(c.said)), order: ['enquiry', 'accept'], hush: true, enquiry: () => 'The title we have been sent is not the tenure the property was marketed as. Please confirm the title number and tenure being sold, and send official copies of the right title if this is not it.' },
  TENURE_UNKNOWN: { settled: 'Tenure Confirmed', title: () => 'Tenure not legible', order: ['enquiry', 'accept'], hush: true, enquiry: () => 'Please confirm whether the property is freehold or leasehold and send up-to-date official copies of the register.' },
  // The lease
  GROUND_RENT_DOUBLING: { title: () => 'Doubling ground rent', order: ['enquiry', 'lender', 'advise', 'accept'],
    enquiry: (c) => `The ground rent review in the lease is onerous and many lenders will not accept it: ${quoted(c)}. Please confirm the landlord will agree a deed of variation before exchange, at your client's cost.`,
    lender: (c) => `The lease contains this ground rent review: ${quoted(c)}. Please confirm you will lend on these terms.`,
    advise: () => 'The ground rent doubles at each review. This may make the flat difficult to sell or mortgage. We advise you not to proceed unless the lease is varied.' },
  GROUND_RENT: { title: () => 'High ground rent', order: ['lender', 'enquiry', 'advise', 'accept'],
    lender: (c) => `The lease reserves this ground rent: ${quoted(c)}. Please confirm it is acceptable to you.`, enquiry: () => 'Please confirm the ground rent now payable, when it is next reviewed and how, and send the last demand and receipt.', advise: () => 'The ground rent is high for this kind of property. This may restrict the lenders available to a future buyer.' },
  GROUND_RENT_ACT_2022: { title: () => 'Ground rent reserved after 30 June 2022', order: ['enquiry', 'accept'], enquiry: () => 'The lease was granted after 30 June 2022 and reserves a ground rent. Please explain why the Leasehold Reform (Ground Rent) Act 2022 does not limit it to a peppercorn.' },
  SHORT_LEASE: { title: (c) => cap(stop(c.said.split('. ')[0].split(': ')[0])).slice(0, 90), order: ['enquiry', 'lender', 'advise', 'accept'], hush: true,
    enquiry: () => "Please confirm whether your client will extend the lease before completion, or serve notice to claim an extension and assign its benefit to our client, at your client's cost.",
    lender: (c) => `The lease is short: ${stop(c.said.split('. ')[0])}. Please confirm you will lend on it.`,
    advise: () => 'The remaining lease term is short. This makes the property harder to sell and mortgage, and the cost of an extension increases as the term reduces.' },
  LEASE_ALIENATION: { title: () => 'Restriction on sale or letting', order: ['enquiry', 'advise', 'accept'], enquiry: (c) => `The lease says: ${quoted(c)}. Please confirm what the landlord requires before this sale can go ahead and that your client will obtain it.`, advise: (c) => `The lease restricts sale and letting: ${quoted(c)}.` },
  EVENT_FEE: { title: () => 'Event fee on resale or letting', order: ['advise', 'enquiry', 'accept'], advise: (c) => `A fee is payable under the lease when you sell or let: ${quoted(c)}.`, enquiry: () => 'The lease provides for a fee on resale or subletting. Please confirm how it is worked out and the amount payable on this sale, and that your client will pay it.' },
  LEASE_NO_COVER: { title: (c) => cap(stop(c.said)), order: ['enquiry', 'indemnity', 'lender', 'accept'], hush: true, enquiry: (c) => `${cap(stop(c.said))}. Please confirm the landlord will agree a deed of variation to put this right, or that your client will pay for a defective lease indemnity policy.`, lender: (c) => `${cap(stop(c.said))}. Please confirm you will lend on the lease as it stands or with an indemnity policy.` },
  LEASE_NOT_READ: { settled: 'Legible Copy Held', title: () => 'Lease terms not legible', order: ['enquiry', 'accept'], hush: true, enquiry: () => 'Please send a complete and legible copy of the registered lease and any deed of variation.' },
  // Searches
  // How sure the reader was is between us and the page: never a question for the other side, never a line in the client's report.
  LOW_EXTRACTION_CONFIDENCE: { ours: true, settled: 'Checked', title: () => 'Check entries against the document', order: ['accept'], hush: true, accept: () => 'Entries checked against the document.' },
  SEARCH_TYPE_MISMATCH: { ours: true, settled: 'Checked', title: () => 'Check which search this is', order: ['accept'] },
  PLANNING_REFUSED: { title: () => 'Planning permission refused', order: ['advise', 'enquiry', 'accept'], advise: (c) => `The council has refused planning permission at the property before: ${quoted(c)}. This may affect any plans you have to extend or alter it.`, enquiry: () => 'The local search shows a refused planning application. Please confirm that none of the refused works were carried out.' },
  FLOOD_RISK_MEDIUM: { title: (c) => (/groundwater/i.test(c.said) ? 'Moderate groundwater flood risk' : 'Moderate flood risk'), order: ['advise', 'enquiry', 'lender', 'accept'], advise: (c) => `The environmental search shows a moderate risk of ${/groundwater/i.test(c.said) ? 'groundwater ' : ''}flooding. Please obtain a buildings insurance quotation that includes flood cover before exchange.`, enquiry: () => 'Please confirm whether the property or its garden has flooded, with dates, and whether any claim has been made.' },
  GROUND_STABILITY: { title: () => 'Ground stability', order: ['advise', 'enquiry', 'lender', 'accept'], advise: () => 'The environmental search shows that the ground in this area may be prone to movement. Please show this to your surveyor and your buildings insurer, and confirm before exchange that you can obtain cover for subsidence.', enquiry: () => 'Please confirm whether the property has suffered from subsidence, heave or movement, and send any report, guarantee or insurance claim.' },
  PLANNING_ENFORCEMENT: { title: () => 'Planning enforcement notice', order: ['enquiry', 'lender', 'advise', 'accept'],
    enquiry: (c) => `The local search shows: ${quoted(c)}. Please send a copy of the notice and all correspondence with the council about it, and confirm whether it has been complied with, appealed or withdrawn. If it is still in force, please confirm your client will comply with it and obtain the council's written confirmation before exchange.`,
    lender: (c) => `The local search shows: ${quoted(c)}. We are asking the seller for the notice and its status. Please confirm your instructions.`,
    advise: () => 'The council has taken planning enforcement action at the property. Liability passes to the owner and cannot be insured. We advise you not to exchange contracts until it is resolved.' },
  STOP_NOTICE: { title: () => 'Stop notice', order: ['enquiry', 'advise', 'lender', 'accept'], enquiry: () => 'The local search shows a stop notice. Please send a copy and confirm the activity it names has ceased and the council has closed its file.', advise: () => 'The council has served a stop notice on the property, which would bind you as owner. You should consider whether to proceed.' },
  BREACH_OF_CONDITION: { title: () => 'Breach of planning condition', order: ['enquiry', 'indemnity', 'advise', 'accept'], enquiry: (c) => `The local search shows: ${quoted(c)}. Please give details and confirm your client will have the condition discharged or regularised before exchange.` },
  CONTAMINATED_LAND: { title: () => 'Contaminated land', order: ['lender', 'enquiry', 'advise', 'accept'], lender: (c) => `The environmental search shows: ${quoted(c)}. Please confirm whether you will lend and on what terms.`, enquiry: () => 'The environmental search identifies a risk of contamination. Please send any report, remediation certificate or correspondence your client holds.', advise: () => 'The land may be contaminated by past use, and an owner can be liable for the cost of remediation. We advise you to obtain a specialist report before exchange.' },
  FLOOD_RISK_HIGH: { title: () => 'High flood risk', order: ['advise', 'enquiry', 'lender', 'accept'], advise: () => 'The search shows a high risk of flooding. Please obtain a buildings insurance quotation that includes flood cover and send it to us before exchange.', enquiry: () => 'Please confirm whether the property or its garden has ever flooded, and send the current buildings insurance schedule showing that flood is covered.' },
  COASTAL_EROSION: { title: () => 'Coastal erosion risk', order: ['advise', 'lender', 'accept'], advise: () => 'The property is in an area at risk of coastal erosion. This is not normally insurable and no compensation is payable if the property is lost.' },
  COMPULSORY_PURCHASE: { title: () => 'Compulsory purchase', order: ['advise', 'enquiry', 'lender', 'accept'], advise: () => 'A public authority has, or may obtain, power to acquire all or part of the property without your agreement. You should consider whether to proceed.', enquiry: () => 'The search shows a compulsory purchase order. Please send the order and plan and all correspondence about it.' },
  ROAD_PROPOSALS: { title: () => 'Road scheme nearby', order: ['advise', 'enquiry', 'accept'], advise: (c) => `A road scheme is proposed near the property: ${quoted(c)}. This may affect noise, access and value.` },
  ROAD_UNADOPTED: { title: () => 'Unadopted road', order: ['enquiry', 'indemnity', 'advise', 'accept'], enquiry: () => 'The road serving the property is not maintained by the council. Please confirm who owns it, who maintains it, what your client has paid towards it, and send evidence of a right of way over it with and without vehicles.', advise: () => 'The road is not maintained by the council. You may be liable for a share of its upkeep or the cost of bringing it up to adoptable standard.' },
  PUBLIC_RIGHT_OF_WAY: { title: () => 'Public right of way', order: ['advise', 'enquiry', 'accept'], advise: () => 'A public right of way crosses or adjoins the property. It must be kept open and can only be diverted by order.' },
  COMMON_LAND_VILLAGE_GREEN: { title: () => 'Common land or village green', order: ['enquiry', 'advise', 'accept'], enquiry: () => 'The search shows registered common land or a green. Please confirm whether any part of the property or its access is within it, and send evidence of the right to drive over it.', advise: () => 'Registered common land or a village green cannot be built on or fenced, and driving over it without authority may be an offence.' },
  AGRICULTURAL_OCCUPANCY: { title: () => 'Occupancy condition', order: ['advise', 'lender', 'enquiry', 'accept'], advise: () => 'The planning permission restricts who may occupy the property. Please confirm in writing how you meet the condition.' },
  ARTICLE_4_DIRECTION: { title: () => 'Article 4 direction', order: ['advise', 'enquiry', 'accept'], advise: () => 'Some alterations that would not normally need planning permission, such as new windows, a porch or an extension, need permission at this property.' },
  FINANCIAL_CHARGE: { title: () => 'Local land charge: financial', order: ['enquiry', 'accept'], enquiry: (c) => `The local land charges search shows: ${quoted(c)}. Please confirm the amount and give an undertaking to pay it on or before completion.` },
  DRAINAGE_NOT_CONNECTED: { title: () => 'No public sewer connection', order: ['enquiry', 'advise', 'accept'], enquiry: () => 'The property is not connected to the public sewer. Please say what system it uses, where it discharges, when it was installed and last emptied, and confirm it meets the general binding rules.', advise: () => 'The property has private drainage. You will be responsible for maintaining and emptying it and for compliance with the general binding rules.' },
  BUILD_OVER_AGREEMENT: { title: () => 'Building over public sewer', order: ['enquiry', 'indemnity', 'advise', 'accept'], enquiry: () => "A public sewer runs under the building. Please send the water company's build-over agreement or, if there is none, confirm your client will pay for an indemnity policy.", advise: () => 'Part of the building is over a public sewer. The water company has a right of access to it.' },
  CIL_LIABILITY: { title: () => 'Community Infrastructure Levy', order: ['enquiry', 'accept'], enquiry: () => 'The local search shows a Community Infrastructure Levy liability. Please send the demand and proof of payment, or the exemption and confirmation that its conditions have been kept.' },
  MINING_AREA: { title: () => 'Mining area', order: ['advise', 'lender', 'accept'], advise: () => 'The property is in an area where there has been mining. A mining report has been obtained and its results are set out in this report.' },
  LISTED_BUILDING: { title: () => 'Listed building', order: ['enquiry', 'advise', 'accept'], enquiry: () => 'The property is listed. Please list every alteration made in your client’s ownership and, as far as they know, before it, and send the listed building consent for each.', advise: () => 'The property is listed. Internal and external alterations need listed building consent, and you can be required to reverse unauthorised work by a previous owner.' },
  S106_AGREEMENT: { title: () => 'Section 106 agreement', order: ['enquiry', 'advise', 'accept'], enquiry: () => 'The search shows a section 106 agreement. Please send a copy and evidence that every obligation in it has been met, or confirm in writing that none binds our client.' },
  PRIVATE_WATER_SUPPLY: { title: () => 'Private water supply', order: ['enquiry', 'advise', 'accept'], enquiry: () => "The property has a private water supply. Please send the latest water quality test and the council's risk assessment, and evidence of the right to take and pipe the water." },
  // The contract
  TITLE_NUMBER: { settled: 'Corrected', title: () => 'Wrong title number', order: ['enquiry', 'accept'], hush: true,
    enquiry: (c) => `${c.said || 'The title number in the contract is not the one on the official copies'}. Please send an amended contract.` },
  DEPOSIT_AS_AGENT: { title: () => 'Deposit held as agent for seller', order: ['enquiry', 'advise', 'accept'],
    enquiry: () => 'Please amend the contract so that the deposit is held as stakeholder, as in the Standard Conditions.',
    advise: () => 'Your deposit would be held as agent for the seller and could be released to them on exchange. If the seller failed to complete, you may need to take court action to recover it.' },
  DEPOSIT_BELOW_10: { title: (c) => { const m = /(£[\d,.]+) is ([\d.]+%)/.exec(c.said); return m ? `Deposit below 10%: ${m[2]} of price` : 'Deposit below 10%'; }, order: ['advise', 'accept'], hush: true,
    advise: (c) => { const p = c.who.pricePennies; const m = /£([\d,]+)/.exec(c.said); return `Your deposit${m ? ` (£${m[1]})` : ''} is less than 10% of the price. If you fail to complete after exchange, you will be liable to the seller for the full 10%${p ? ` (${gbp(Math.round(p / 10))})` : ''}.`; } },
  NOTICE_TO_COMPLETE_SHORT: { title: (c) => { const m = /(\d+) working days/.exec(c.said); return `Notice to complete: ${m ? `${m[1]} working days` : 'under 10 working days'}`; }, order: ['enquiry', 'advise', 'accept'], hush: true,
    enquiry: () => 'Please restore the notice to complete to 10 working days, as in the Standard Conditions.',
    advise: () => 'If you fail to complete on time, the seller could end the contract and keep your deposit sooner than is usual.' },
  COMPLETION_AFTER_OFFER: { title: () => 'Completion after mortgage offer expiry', order: ['lender', 'enquiry', 'accept'], lender: (c) => `${cap(stop(c.said))}. Please confirm the offer will be extended to cover completion.`, enquiry: () => 'The completion date in the contract is later than our client’s mortgage offer allows. Please propose an earlier date.' },
  CHATTELS_PRICE: { title: (c) => cap(stop(c.said)).slice(0, 90), order: ['enquiry', 'accept'], hush: true, enquiry: () => 'Please send an itemised list of the contents with the price of each, so that the split can be justified to HM Revenue & Customs.' },
  NO_FIXTURES_LIST: { settled: 'TA10 Held', title: () => 'Fittings and contents form (TA10) missing', order: ['enquiry', 'accept'], hush: true, enquiry: () => 'Please send the completed Fittings and Contents Form (TA10) to be attached to the contract.' },
  TERM: { order: ['enquiry', 'advise', 'accept'], enquiry: (c) => `Please remove this special condition, or explain why it is needed: ${quoted(c)}.`, advise: (c) => `The contract contains a non-standard term in favour of the seller: ${quoted(c)}.` },
  INDEMNITY_GIVEN: { title: () => 'Indemnity given by buyer', order: ['advise', 'enquiry', 'accept'], advise: (c) => `The contract requires you to indemnify the seller: ${quoted(c)}.`, enquiry: (c) => `Please explain why this indemnity is needed, or remove it: ${quoted(c)}.` },
  PRICE: { settled: 'Corrected', title: () => 'Price differs from agreed price', order: ['enquiry', 'accept'], hush: true, enquiry: (c) => `The price in the contract is not the agreed price of ${gbp(c.who.pricePennies) ?? '[price]'}. Please send an amended contract.` },
  SELLER_NOT_OWNER: { settled: 'Authority Held', title: () => 'Seller not registered proprietor', order: ['enquiry', 'accept'], hush: true, enquiry: () => 'The seller named in the contract is not the registered proprietor. Please explain on what authority they sell, and send the document that gives it.' },
  BUYER_NAMES: { settled: 'Corrected', title: () => 'Buyer name mismatch', order: ['enquiry', 'accept'], hush: true, enquiry: (c) => `Please amend the contract to show the buyer as ${names(c.who.clients) ?? 'our client'}.` },
  // The mortgage offer
  OFFER_CONDITION: { order: ['advise', 'lender', 'accept'],
    title: (c) => (/retention/i.test(c.said) ? `Mortgage retention${/£[\d,]+/.exec(c.said)?.[0] ? `: ${/£[\d,]+/.exec(c.said)![0]}` : ''}` : cap(stop(splitFinding(c.said)?.title ?? c.said)).slice(0, 90)),
    advise: (c) => { const r = /retention.*?(£[\d,]+)/i.exec(c.said); const why = /pending (.+)$/i.exec(stop(c.said))?.[1]; return r ? `Your lender will retain ${r[1]} of the advance until ${why ? `the ${why} ${/s$/.test(why) ? 'are' : 'is'} completed` : 'its condition is met'}. You will need to fund ${r[1]} to complete, and the cost of the works.` : `Your mortgage offer has a special condition you must meet: ${quoted(c)}.`; },
    lender: (c) => (/retention/i.test(c.said) ? `The offer provides: ${quoted(c)}. Please confirm the exact amount you will release on completion, and what you need to see before the retention is released.` : `The offer contains this condition: ${quoted(c)}. Please confirm what you need to see for it to be met.`) },
  OFFER_EXPIRY: { title: (c) => cap(stop(c.said)).slice(0, 90), order: ['lender', 'advise', 'accept'], hush: true, lender: (c) => `${cap(stop(c.said))}. Please confirm the offer will be extended.`, advise: () => 'Your mortgage offer is due to expire shortly. Please respond promptly to any request from your lender and tell us of any change in your circumstances.' },
  OFFER_TERMS: { title: (c) => cap(stop(c.said)).slice(0, 110), order: ['lender', 'advise', 'accept'], hush: true, lender: (c) => `${cap(stop(c.said))}. Please confirm the position or re-issue the offer.`, advise: (c) => `${cap(stop(c.said))}. Please contact your lender or broker.` },
  // The management pack
  MAJOR_WORKS_PLANNED: { title: () => 'Planned major works', order: ['enquiry', 'advise', 'accept'], enquiry: (c) => `The management pack says: ${quoted(c)}. Please send the section 20 notices and estimates, confirm your client's share, and confirm your client will pay it or allow a retention.`, advise: (c) => `Major works are planned to the building: ${quoted(c)}. You may be liable for a share of the cost.` },
  ARREARS: { title: () => 'Service charge or ground rent arrears', order: ['enquiry', 'accept'], enquiry: () => 'The management pack shows arrears. Please confirm your client will clear them on or before completion and send the receipt.' },
  BUILDING_SAFETY: { title: () => 'Building safety', order: ['enquiry', 'lender', 'advise', 'accept'], enquiry: () => "Please send the leaseholder deed of certificate, the landlord's certificate and any EWS1 form or fire risk assessment for the building.", lender: (c) => `The management pack says: ${quoted(c)}. Please confirm you will lend, and what you need to see.` },
  // The identity check
  PEP_MATCH: { title: () => 'Possible PEP match', order: ['accept', 'question'],
    accept: (c) => { const m = /born in (\d{4}), the client in (\d{4})/.exec(c.said); return m ? `Date of birth differs: match born ${m[1]}, client born ${m[2]}.` : ''; },
    question: () => 'Please confirm whether you or any close family member holds, or has held, a prominent public role (for example MP, councillor, judge or senior military officer), with the role and dates.' },
  SANCTIONS_MATCH: { settled: 'Not A Match', title: () => 'Sanctions match', order: ['accept'] },
  ADDRESS_MISMATCH: { title: () => 'Proof of address: address mismatch', order: ['question', 'accept'], question: (c) => { const m = /\((.+?)\) is not the address given.*?\((.+?)\)/i.exec(c.said); return m ? `Your proof of address shows ${m[1]}. You gave your address as ${m[2]}. Please send a bank statement or utility bill dated within the last three months showing ${m[2].split(',').slice(0, 2).join(',')}, or confirm if you have moved.` : 'Your proof of address does not match the address you gave us. Please send a bank statement or utility bill dated within the last three months that does.'; } },
  ID_DOCUMENT: { title: (c) => cap(stop(splitFinding(c.said)?.title ?? c.said)).slice(0, 90), order: ['question', 'accept'], question: (c) => (/expired/i.test(c.said) ? 'The identity document you provided has expired. Please send a clear colour photo of a current passport or photocard driving licence.' : 'We cannot accept the identity document you provided. Please send a clear colour photo of your passport or photocard driving licence, showing all four corners.') },
  ID_REFERRED: { title: () => 'Identity not verified by provider', order: ['question', 'accept'], hush: true, question: () => 'Our electronic check did not confirm your identity. Please send a clear colour photo of your passport or photocard driving licence, and a bank statement or utility bill dated within the last three months showing your home address.' },
  // The reply to an enquiry
  REPLY_QUESTION: { title: (c) => cap(questionAbout(c.quote ?? c.said)), order: ['enquiry', 'advise', 'indemnity', 'accept'],
    enquiry: (c) => `We asked: “${stop(c.quote ?? '')}”. ${c.said ? `Your reply, “${stop(c.said)}”, does not answer this.` : 'We have not had a reply to this.'} Please take your client's instructions and reply.`,
    advise: (c) => `We asked the seller about the following: ${stop(questionAbout(c.quote ?? '')).replace(/^./, (x) => x.toLowerCase())}. ${c.said ? `The reply was: “${stop(c.said)}”.` : 'The seller has not replied.'}` },
  REPLY: { title: () => 'Enquiry not answered', order: ['enquiry', 'advise', 'indemnity', 'accept'],
    enquiry: (c) => `Your reply does not fully answer our enquiry. Please obtain your client's further instructions and provide a full reply${/fence|boundar|hedge|wall/i.test(c.said) ? ', including who has maintained the boundary features and any agreement with the neighbours' : ''}.`,
    advise: (c) => (/fence|boundar|hedge|wall/i.test(c.said) ? 'The seller does not know who is responsible for the boundary fence and the title does not say. You may need to agree repairs and costs with your neighbour.' : `The seller was unable to answer our enquiry in full: ${quoted(c)}.`) },
};

/** A flag's or a finding's code → its script. The more particular code wins when two describe the same thing. */
function scriptFor(code: string, kind: DecisionKind): { script: Script | null; rank: number } {
  const bare = code.replace(/^(LLC1|CON29|DRAINAGE_WATER|ENVIRONMENTAL|CHANCEL|MINING|FLOOD|HIGHWAYS|PLANNING):/, '');
  const head = bare.split(':')[0];
  const ALIAS: Record<string, string> = {
    DEPOSIT: 'DEPOSIT_BELOW_10', NOTICE_TO_COMPLETE: 'NOTICE_TO_COMPLETE_SHORT', NON_STANDARD_CONDITION: 'OFFER_CONDITION', GROUND_RENT_HIGH: 'GROUND_RENT', LEASE_BELOW_LENDER_MINIMUM: 'SHORT_LEASE', LEASE_ALIENATION_ABSOLUTE: 'LEASE_ALIENATION',
    OFFER_EXPIRED: 'OFFER_EXPIRY', OFFER_EXPIRY_NEAR: 'OFFER_EXPIRY', OFFER_BORROWERS: 'OFFER_TERMS', OFFER_PRICE: 'OFFER_TERMS', OFFER_ADVANCE_SHORT: 'OFFER_TERMS', OFFER_REISSUED: 'OFFER_TERMS', CHARGE: 'CHARGE_NON_LENDER',
    LEASE_NO_STRUCTURE_REPAIR: 'LEASE_NO_COVER', LEASE_NO_INSURANCE_COVENANT: 'LEASE_NO_COVER', REVERSIONARY_LEASE: 'LEASE_NO_COVER', ROAD_NOT_ADOPTED: 'ROAD_UNADOPTED', REFERRED: 'ID_REFERRED',
  };
  const key = ALIAS[head] ?? (/^(GROUND_STABILITY|SUBSIDENCE|GROUND_(MOVEMENT|SUBSIDENCE)|NATURAL_GROUND)/.test(head) ? 'GROUND_STABILITY' : head);
  if (S[key]) return { script: S[key], rank: /^(RESTRICTION|CHARGE|COVENANT|DEPOSIT|NOTICE)$/.test(head) ? 1 : 2 };
  if (kind === 'id_check' && /^(ID_|DOCUMENT_|MINOR)/.test(head)) return { script: S.ID_DOCUMENT, rank: 1 };
  if (kind === 'enquiry') return { script: S.REPLY, rank: 1 };
  return { script: null, rank: 0 };
}

/** Two codes about one thing share a key: a register entry by its number, a term by its name. */
function familyOf(code: string, kind: DecisionKind): string {
  const bare = code.replace(/^(LLC1|CON29|DRAINAGE_WATER|ENVIRONMENTAL|CHANCEL|MINING|FLOOD|HIGHWAYS|PLANNING):/, '');
  const [head, tail] = bare.split(':');
  if (/^RESTRICTION/.test(head)) return /^RESTRICTION_FORM_A$/.test(head) || tail === 'purchase' ? 'FORM_A' : `ENTRY:${tail}`;
  if (/^(CHARGE|CHARGE_NON_LENDER|COVENANT|COVENANT_BREACH|NOTICE|UNILATERAL_NOTICE|HOME_RIGHTS|COURT_ORDER|NON_STANDARD_CONDITION|OFFER_CONDITION)$/.test(head) && tail) return `ENTRY:${tail}`;
  if (/^DEPOSIT(_BELOW_10)?$/.test(head)) return 'DEPOSIT_BELOW_10';
  if (/^NOTICE_TO_COMPLETE/.test(head)) return 'NOTICE_TO_COMPLETE';
  if (/^GROUND_RENT(_HIGH|_DOUBLING)?$/.test(head)) return 'GROUND_RENT';
  if (/^(SHORT_LEASE|LEASE_BELOW_LENDER_MINIMUM)$/.test(head)) return 'SHORT_LEASE';
  if (/^(OFFER_EXPIRED|OFFER_EXPIRY_NEAR)$/.test(head)) return 'OFFER_EXPIRY';
  return kind === 'enquiry' && !/^(REPLY_QUESTION|LOW_EXTRACTION_CONFIDENCE)$/.test(head) ? 'REPLY' : bare;
}

/** A heading for a point with no script of its own: what was said when it is short, else the name the reader gave it. Never a sentence cut off. */
export const headingOf = (code: string, said: string): string => {
  const t = stop(said);
  if (t.length <= 70) return cap(t);
  const named = code.replace(/^(TERM|ISSUE|FLAG):/, '').replace(/:.*$/, '').replace(/_/g, ' ').trim().toLowerCase();
  if (/^[a-z][a-z ]{5,60}$/.test(named) && named.includes(' ')) return cap(named);
  return cap(`${t.slice(0, 70).replace(/\s+\S*$/, '')}…`);
};
const lacking = (c: PointCtx) => /\b(no|not)\b[^.]*\b(attached|enclosed|supplied|provided|included)\b/i.test(c.said);
const FALLBACK: Script = { order: ['enquiry', 'advise', 'accept'], enquiry: (c) => lacking(c) ? `${cap(stop(c.said))}. Please supply it.` : `Please explain the following and send any document that deals with it: ${quoted(c)}.`, advise: (c) => cap(`${stop(c.said)}.`) };

export interface SheetInput {
  s: MatterState; d: DecisionState; facts: unknown; flags: Flag[]; now?: Date;
  matter: { propertyAddress?: string | null; buyerNames?: string[] | null; sellerNames?: string[] | null; purchasePrice?: string | number | null; lender?: string | null; completionTargetDate?: string | null; exchangeTargetDate?: string | null };
  statementFacts?: Array<{ documentId: string; facts: { salaryCredits: Array<{ date: string; amountPennies: number; payer: string }>; transactions: Array<{ date: string; description: string; amountPennies: number }> } }>;
  /** The reply as written, when the reader did not lift it out. */
  text?: string | null;
  fileNames?: Record<string, string>;
  /** The email our enquiry went in. */
  sentEmail?: SheetRow['email'];
}

/** The kind of review a decision is: a held clear is the review of the document it clears. */
export function sheetKindOf(d: DecisionState): { kind: DecisionKind; subject: string } {
  if (d.kind !== 'auto_clear') return { kind: d.kind, subject: d.subject ?? '' };
  const [k, ...rest] = (d.subject ?? '').split(':');
  return { kind: k as DecisionKind, subject: rest.join(':') };
}

export function reviewSheet(input: SheetInput): ReviewSheet | null {
  const { s, d } = input;
  const { kind, subject } = sheetKindOf(d);
  if (!SHEET_KINDS.has(kind) || kind === 'auto_clear') return null;
  const p = profileOf(s.transactionType);
  const buyer = p.side === 'buyer';
  const docId = d.sourceDocumentId ?? null;
  const price = s.purchasePricePennies ?? (input.matter.purchasePrice != null && input.matter.purchasePrice !== '' ? Math.round(Number(String(input.matter.purchasePrice).replace(/[^0-9.]/g, '')) * 100) || null : null);
  const clean = (x?: string[] | null) => (x ?? []).filter((n) => !!n?.trim());
  const who: Who = { address: input.matter.propertyAddress ?? null, clients: clean(buyer ? input.matter.buyerNames : input.matter.sellerNames), others: clean(buyer ? input.matter.sellerNames : input.matter.buyerNames), pricePennies: price, lender: s.mortgage.facts?.lender ?? input.matter.lender ?? null };
  const at = (l?: SourceLocator | null, quote?: string | null): SheetLink | null => (docId ? { documentId: docId, page: l?.page ?? null, quote: quote ?? l?.quote ?? l?.section ?? null } : null);
  const rows: SheetRow[] = [];
  const row = (label: string, value: string | null | undefined, against?: string | null, link?: SheetLink | null) => { if (value) rows.push({ label, value: cap(stop(value)), against: against ?? null, link: link ?? null }); };
  const party = kind === 'id_check' ? partyOf(s, d) : null;
  const of = kind === 'search' ? titleCase(searchNameOf(subject).replace(/ search\b/, '')) : kind === 'id_check' ? (party ? personName(s.partyChecks[party]?.label ?? party) : who.clients.length === 1 ? who.clients[0] : null) : null;
  const sheet: ReviewSheet = { kind, of, lead: [], points: [], rows };

  // ── who each question goes to, and which moves this case has ──
  const beforeExchange = !s.exchange.exchangedAt;
  const otherSide = buyer && p.hasExchange;
  const LABEL: Record<MoveId, string> = {
    enquiry: p.side === 'seller' ? "Ask Buyer's Solicitor" : "Ask Seller's Solicitor",
    question: kind === 'id_check' && thirdPartyOf(s, partyOf(s, d)) ? `Ask ${personName(thirdPartyOf(s, partyOf(s, d))!.label).split(' ')[0]}` : 'Ask Client',
    lender: 'Report To Lender', advise: reportStillToGo(s) ? 'Add To Report' : 'Advise Client', indemnity: 'Request Indemnity Policy', accept: 'Accept',
  };
  const can: Record<MoveId, boolean> = {
    enquiry: otherSide && !['mortgage', 'id_check', 'proof_of_funds'].includes(kind), question: kind === 'id_check' || kind === 'proof_of_funds' || !otherSide && kind !== 'mortgage',
    lender: s.hasLender && !['id_check', 'proof_of_funds'].includes(kind), advise: !['id_check', 'proof_of_funds'].includes(kind), indemnity: buyer && beforeExchange && !['id_check', 'proof_of_funds', 'mortgage', 'contract'].includes(kind), accept: true,
  };
  const movesOf = (sc: Script, c: PointCtx): SheetMove[] => {
    const about = (kind === 'enquiry' ? enquiryAbout(s.enquiries[subject]?.origin?.about ?? s.enquiries[subject]?.subject) : null) ?? (sc.title?.(c) ?? splitFinding(c.said)?.title ?? c.said).replace(/^(The|A) /, (w) => w.toLowerCase());
    const words: Partial<Record<MoveId, string>> = {
      enquiry: sc.enquiry?.(c), lender: sc.lender?.(c), advise: sc.advise?.(c), accept: sc.accept?.(c),
      // The script's enquiry is written to a solicitor: a client is asked in words of their own.
      question: sc.question?.(c) ?? `We need information about the following: ${stop(about)}. Please send us any information and documents you hold.`,
      indemnity: `Please confirm your client will pay for an indemnity policy for the benefit of our client, their successors and their lender, for at least ${gbp(c.who.pricePennies) ?? 'the price'}, covering this point: ${stop(about)}. Please send the draft policy for approval. No contact should be made with any party who could enforce.`,
    };
    const order = [...sc.order.flatMap((m): MoveId[] => (m === 'enquiry' && !can.enquiry ? ['question'] : [m])), ...(['enquiry', 'question', 'lender', 'advise', 'accept'] as MoveId[])];
    // Accept is offered last, unless it is what the point usually needs.
    const ordered = order[0] === 'accept' ? order : [...order.filter((m) => m !== 'accept'), 'accept' as const];
    return [...new Set(ordered)].filter((m) => (!sc.ours || m === 'accept') && can[m] && (d.kind !== 'auto_clear' || m === 'lender' || m === 'advise' || m === 'accept')).filter((m) => m === 'accept' || m === 'indemnity' || sc.order.includes(m) || (m === 'question' && !can.enquiry) || (m === 'enquiry' && kind !== 'mortgage')).map((m) => ({ id: m, label: m === 'accept' ? sc.settled ?? LABEL[m] : LABEL[m], text: words[m] ?? '' }));
  };

  // ── the points: the document's own flags and the findings raised from it, one per thing ──
  type Raw = { key: string; code: string; said: string; link: SheetLink | null; quote: string | null; issue?: IssueState };
  const raws: Raw[] = [];
  const loose = (t: string) => stop(dropCode(t).replace(/^Special condition \w+:\s*/i, '').replace(/^(Restriction \(\w+ register\)|Registered charge|Covenant):\s*/i, '').replace(/\s*An undertaking to discharge on completion is required\.?$/i, '').replace(/\s*\((see )?p\.?\s?\d+[^)]*\)\s*$/i, ''));
  const quiet = (f: Flag) => f.severity === 'info' || f.severity === 'low' || (/^CHARGE:/.test(f.code) && !/not a mortgage/i.test(f.description));
  for (const f of kind === 'proof_of_funds' ? [] : input.flags) {
    if (quiet(f)) continue;
    // A lender's own restriction goes when its charge is redeemed: it is a fact, not a point.
    if (/^RESTRICTION:/.test(f.code) && (s.title.facts?.charges ?? []).length && /charge|mortgage|proprietor for the time being/i.test(f.description) && !/sole proprietor/i.test(f.description)) continue;
    // A referral says nothing the particulars it came with do not.
    if (/^ID_REFER/.test(f.code) && input.flags.some((x) => x !== f && !quiet(x) && !/^ID_REFER/.test(x.code))) continue;
    if (kind === 'enquiry' && /only partly answers|does not answer/i.test(f.description) && input.flags.length > 1) continue;
    const formA = /^RESTRICTION:/.test(f.code) && /sole proprietor/i.test(f.description);
    // Routine while every owner sells: two of them give the receipt. It is a point only when one is left.
    if (formA && (s.title.facts?.proprietors ?? []).length > 1) continue;
    raws.push({ key: formA ? 'FORM_A' : familyOf(f.code, kind), code: formA ? 'RESTRICTION_FORM_A' : f.code, said: loose(f.description), link: at(f.locator, f.locator?.quote ?? (kind === 'mortgage' ? loose(f.description).slice(0, 60) : null)), quote: f.locator?.quote ?? null });
  }
  for (const i of Object.values(s.issues)) {
    if (kind === 'proof_of_funds' || kind === 'id_check') break;
    if ((i.status !== 'open' && i.status !== 'negotiating') || !docId || i.sourceDocumentId !== docId) continue;
    const code = i.finding ?? `ISSUE:${i.id}`;
    // New copies are ours to download: a task of its own, beside the date in the table, and nothing to ask anyone.
    if (/(^|:)STALE_COPIES/.test(code) || /official copies over \d+ days old/i.test(i.title)) continue;
    const title = i.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim();
    // A breached covenant is the entry itself, in full, by its number on the register; else as the finding quotes it.
    const breached = /^COVENANT_BREACH:(.+)$/.exec(code)?.[1];
    const lifted = (breached ? (s.title.facts?.covenants ?? []).find((x) => x.code === breached)?.text ?? /^The covenant "([^"]{12,}?)…?"/.exec(i.detail ?? '')?.[1] : null) ?? /^"([^"]{12,}?)…?"/.exec(i.detail ?? '')?.[1] ?? null;
    raws.push({ key: familyOf(code, kind), code, said: loose(lifted ?? title), link: null, quote: lifted, issue: i });
  }
  // What the reader marks on a covenant that is also a finding (a positive covenant) joins it; a plain covenant is a fact.
  const groups = new Map<string, Raw[]>();
  for (const r of raws) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
  const entries = [...(s.title.facts?.covenants ?? []), ...(s.title.facts?.notices ?? []), ...(s.title.facts?.propertyEntries ?? [])];
  for (const [key, rs] of groups) {
    const best = [...rs].sort((a, b) => scriptFor(b.code, kind).rank - scriptFor(a.code, kind).rank)[0];
    const sc = scriptFor(best.code, kind).script ?? FALLBACK;
    const flag = rs.find((r) => !r.issue) ?? null;
    // A finding quotes its entry cut short: the whole entry is on the register.
    const entry = !flag && best.quote ? entries.find((e) => loose(e.text).startsWith(loose(best.quote!).slice(0, 60))) ?? null : null;
    const said = entry ? loose(entry.text) : (flag ?? best).said;
    const link = flag?.link ?? (entry ? at(entry.locator) : null) ?? (docId ? { documentId: docId, page: best.issue ? null : 1, quote: null } : null);
    const c: PointCtx = { said, who, s, docId, quote: kind === 'enquiry' ? (input.facts as EnquiryReplyFacts | null)?.replyText?.split(/(?<=[.?!])\s/).slice(0, 2).join(' ') ?? null : null };
    const answer = best.code.startsWith('REPLY_QUESTION:') ? (input.facts as EnquiryReplyFacts | null)?.answers?.find((a) => `REPLY_QUESTION:${a.n}` === best.code) : null;
    if (answer) {
      const qc: PointCtx = { ...c, said: answer.reply ?? '', quote: answer.question };
      sheet.points.push({ key, title: sc.title!(qc), shows: [{ label: 'Question', text: answer.question }, { label: 'Reply', text: answer.reply ?? 'None', link: answer.reply ? at(answer.locator, answer.locator?.quote ?? answer.reply.slice(0, 80)) : null }], moves: movesOf(sc, qc), issueIds: rs.flatMap((r) => (r.issue ? [r.issue.id] : [])) });
      continue;
    }
    const split = splitFinding(said);
    const title = sc.title?.(c) ?? headingOf(best.code, split?.title ?? said);
    const shows: SheetPoint['shows'] = [];
    if (best.code === 'SELLER_IDENTITY_RISK') for (const x of said.replace(/^[^:]*:\s*/, '').split(/,\s*(?=the owner|owned|no )/)) shows.push({ text: cap(x) });
    else if (split?.details.length && best.code !== 'PEP_MATCH' && split.details.every((x) => /^[^:]{3,28}:/.test(x))) for (const x of split.details) shows.push({ label: x.split(':')[0], text: x.slice(x.indexOf(':') + 1).trim(), link });
    else if (!sc.hush && stop(title).toLowerCase() !== said.toLowerCase()) shows.push({ text: best.code === 'PEP_MATCH' ? cap(said.replace(/^possible pep match:?\s*/i, '')) : said, link });
    // A policy already on the file is what a breach is weighed against: it is not asked for again unseen.
    if (/^COVENANT_BREACH/.test(best.code)) for (const p of policiesFor(s)) shows.push({ label: 'Policy On File', text: [p.facts.title, p.facts.limitPennies ? `limit ${gbp(p.facts.limitPennies)}` : null, p.facts.benefitPasses ? 'passes to the buyer and lender' : null].filter(Boolean).join(', '), link: { documentId: p.documentId, page: 1, quote: null } });
    sheet.points.push({ key, title, ...(sc.ours ? { ours: true as const } : {}), shows: shows.length || !link ? shows : [{ text: '', link }], moves: movesOf(sc, c), issueIds: rs.flatMap((r) => (r.issue ? [r.issue.id] : [])) });
  }
  const point = (key: string, scriptKey: string, said: string, shows: SheetPoint['shows']) => { if (sheet.points.some((x) => x.key === key)) return; const sc = S[scriptKey]; const c: PointCtx = { said, who, s, docId, quote: null }; sheet.points.push({ key, title: sc.title?.(c) ?? said, shows, moves: movesOf(sc, c), issueIds: [] }); };

  // ── the table: what it says, against what the case holds ──
  const f = input.facts;
  switch (kind) {
    case 'id_check': idRows(); break;
    case 'search': searchRows(); break;
    case 'enquiry': {
      const q = s.enquiries[subject];
      const r = f as EnquiryReplyFacts | null;
      if (r?.answers?.length) {
        if (q) sheet.lead.push({ label: 'Enquiry', value: `${r.answers.length} questions`, email: input.sentEmail ?? null });
        for (const a of r.answers) if (a.status === 'answered') row(questionAbout(a.question), a.reply, null, at(a.locator, a.locator?.quote ?? a.reply?.slice(0, 80)));
        break;
      }
      const reply = r?.replyText?.trim() || input.text?.trim() || null;
      if (q) sheet.lead.push({ label: 'Enquiry', value: q.subject.trim(), email: input.sentEmail ?? null });
      if (reply) sheet.lead.push({ label: 'Reply', value: reply, link: at(r?.locator, r?.locator?.quote ?? reply.slice(0, 80)) });
      // The reply is above: a point does not say it again.
      for (const x of sheet.points) x.shows = reply ? [] : x.shows;
      break;
    }
    case 'mortgage': mortgageRows(); break;
    case 'title': if (isLease()) leaseRows(); else titleRows(); break;
    case 'contract': contractRows(); break;
    case 'management_pack': packRows(); break;
    case 'proof_of_funds': fundsSheet(); break;
  }
  return sheet;

  function isLease() { return !!s.title.lease && !!docId && docId === s.title.leaseDocumentId || (f as { clauses?: unknown })?.clauses != null && (f as { titleNumber?: unknown }).titleNumber == null; }
  function idRows() {
    const r = f as IdCheckFacts | null;
    const pc = s.partyChecks[partyOf(s, d) ?? ''] ?? null;
    const person = pc ? pc.label.replace(/\s*\(.*\)$/, '') : names(who.clients.slice(0, 1));
    const gift = pc?.role === 'donor' ? s.proofOfFunds.facts?.sources.find((x) => x.gift && (x.gift.donorName === person || x.gift.jointDonorName === person)) : null;
    row('Person', person, pc ? (gift ? `Giving ${gbp(gift.amountPennies)}` : cap(pc.role)) : 'Our client');
    if (!r) return;
    const has = new Set((r.flags ?? []).map((x) => x.code.split(':')[0]));
    if (r.source === 'document') {
      const i = r.identity; if (!i) return;
      row('Document', i.documentType.replace(/_/g, ' '), i.expiryDate ? `Expires ${day(i.expiryDate)}` : null); row('Name On It', i.fullName, r.nameCheck?.matches ? 'Matches' : null); row('Born', day(i.dateOfBirth));
      return;
    }
    if (r.outcome !== 'clear' && !sheet.points.length) point('ID_REFERRED', 'ID_REFERRED', '', []);
    row('Result', r.outcome === 'clear' ? 'Verified' : r.outcome === 'refer' ? 'Referred to us' : 'Failed', null, at({ page: 1 }, 'Outcome'));
    if (!has.has('DOCUMENT_FAILED')) row('Document', 'Genuine and in date', null, at({ page: 1 }, 'Document'));
    if (!has.has('ADDRESS_MISMATCH')) row('Address', 'Verified', null, at({ page: 1 }, 'Address'));
    if (!has.has('SANCTIONS_MATCH')) row('Sanctions', 'No match', null, at({ page: 1 }, 'Sanctions'));
    if (!has.has('PEP_MATCH')) row('Politically Exposed', 'No match', null, at({ page: 1 }, 'PEP'));
  }
  function searchRows() {
    const r = (f as SearchFacts | null)?.flags ? (f as SearchFacts) : s.searches[subject]?.facts ?? null;
    if (!r) return;
    const said = new Set<string>();
    for (const fl of r.flags.filter(quiet)) {
      const t = loose(fl.description);
      const m = /^([^:]{3,40}):\s+(.+)$/.exec(t);
      const NAME: Record<string, string> = { ROAD: 'Road', DW_CONNECTED: 'Drainage', DW_WATER: 'Water', FLOOD: 'Flooding', RADON: 'Radon' };
      const label = m ? titleCase(m[1]) : Object.entries(NAME).find(([k]) => fl.code.includes(k))?.[1] ?? labelOf(fl.code);
      said.add(label.toLowerCase().split(' ')[0]); row(label, m ? m[2] : t, null, at(fl.locator));
    }
    for (const [k, v] of Object.entries(r.summaryFields ?? {})) {
      const label = titleCase(k.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/_/g, ' '));
      const w = label.toLowerCase().split(' ')[0].replace(/s$/, '');
      if (v == null || v === '' || [...said].some((x) => x.startsWith(w)) || sheet.points.some((x) => x.title.toLowerCase().includes(w))) continue;
      row(label, v === true ? 'Yes' : v === false ? 'No' : String(v));
    }
    if (r.searchDate) row('Searched', day(r.searchDate), s.lenderRequirements?.maxSearchAgeMonths ? `Lender's limit is ${s.lenderRequirements.maxSearchAgeMonths} months` : null);
  }
  function mortgageRows() {
    const r = (f as MortgageOfferFacts | null)?.conditions ? (f as MortgageOfferFacts) : s.mortgage.facts; if (!r) return;
    const declared = s.proofOfFunds.facts?.mortgageAdvancePennies ?? null;
    row('Lender', r.lender, input.matter.lender ? (norm(input.matter.lender) === norm(r.lender) ? 'As instructed' : `Instructed: ${input.matter.lender}`) : null, at({ page: 1 }, r.lender));
    row('Borrower', names(r.borrowerNames), who.clients.length ? (same(r.borrowerNames, who.clients) ? 'Client' : `Client: ${names(who.clients)}`) : null);
    row('Property', r.propertyAddress, who.address ? (addressKey(r.propertyAddress ?? '').slice(0, 8) === addressKey(who.address).slice(0, 8) ? 'Matches' : `Case: ${who.address}`) : null);
    row('Price', gbp(r.purchasePricePennies), price ? (r.purchasePricePennies === price ? 'As agreed' : `Agreed: ${gbp(price)}`) : null);
    row('Loan', gbp(r.amountPennies), declared ? (r.amountPennies === declared ? 'As declared' : `Declared: ${gbp(declared)}`) : null, at({ page: 1 }, gbp(r.amountPennies)));
    const target = s.exchange.completionDate ?? s.targetCompletionDate ?? input.matter.completionTargetDate ?? null;
    row('Expires', day(r.expiryDate), target ? `Completion ${s.exchange.completionDate ? '' : 'target '}${day(target)}` : null, at({ page: 1 }, 'expire'));
    for (const c of r.conditions.filter((x) => x.standard)) row('Standard Condition', c.text, null, at(c.locator, c.locator?.quote ?? c.text.slice(0, 60)));
  }
  function entryName(t: string) { return /benefit of the following rights|subject to the following rights|right of way|\beasement\b/i.test(t) && !/covenant/i.test(t) ? 'Right' : 'Covenant'; }
  function titleRows() {
    const r = (f as TitleFacts | null)?.titleNumber ? (f as TitleFacts) : s.title.facts; if (!r) return;
    const inPoint = (code: string) => sheet.points.some((x) => x.key === `ENTRY:${code}`) ;
    const spoken = (t: string) => sheet.points.some((x) => x.shows.some((w) => w.text === loose(t)));
    row('Title', `${r.titleNumber}, ${r.tenure}${r.titleClass && r.titleClass !== 'unknown' ? `, ${r.titleClass.replace('_', ' ')}` : ''}`, null, at({ page: 1 }, r.titleNumber));
    const sellers = buyer ? who.others : who.clients;
    row('Owner', names(r.proprietors), sellers.length ? (same(r.proprietors, sellers) ? 'The seller' : `Seller on the case: ${names(sellers)}`) : null, at({ page: 1 }, r.proprietors?.[0]));
    row('Owned Since', day(r.proprietorSince), r.pricePaidPennies ? `Paid ${gbp(r.pricePaidPennies)}` : null);
    if (!r.charges.length) row('Mortgage', 'None registered');
    for (const c of r.charges) if (!inPoint(c.code)) row('Mortgage', loose(c.text), 'Redeemed on completion by undertaking', at(c.locator));
    for (const c of r.restrictions) if (!inPoint(c.code) && !(/sole proprietor/i.test(c.text) && sheet.points.some((x) => x.key === 'FORM_A'))) row('Restriction', loose(c.text).replace(/^RESTRICTION:\s*/i, ''), /sole proprietor/i.test(c.text) && (r.proprietors ?? []).length > 1 ? 'Every owner signs the transfer' : null, at(c.locator));
    for (const c of r.covenants) if (!inPoint(c.code) && !spoken(c.text)) row(entryName(c.text), loose(c.text), null, at(c.locator, c.locator?.quote ?? c.text.slice(0, 60)));
    // A right listed once in each place the reader found it is one right; the land itself is the title above.
    for (const c of r.propertyEntries ?? []) if (!spoken(c.text) && !r.covenants.some((x) => loose(x.text) === loose(c.text)) && !/\bland shown edged\b/i.test(c.text)) row('Right Or Entry', loose(c.text), null, at(c.locator));
    row('Notices', (r.notices ?? []).length ? null : 'None');
    row('Applications Pending', (r.pendingApplications ?? []).join('; ') || 'None');
    row('Copies Dated', day(r.copyDate) ?? null); row('Register Last Changed', day(r.editionDate));
    // A second title sits beside the first and is bought with it: what it holds is read here too.
    for (const t of s.additionalTitles ?? []) {
      row('Second Title', `${t.titleNumber}, ${t.tenure}${t.titleClass && t.titleClass !== 'unknown' ? `, ${t.titleClass.replace('_', ' ')}` : ''}`, t.propertyDescription || null);
      const same1 = (x: string, all: Array<{ text: string }>) => all.some((y) => loose(y.text) === loose(x));
      for (const c of t.charges) row(`${t.titleNumber} Mortgage`, loose(c.text), 'Redeemed on completion by undertaking');
      for (const c of t.restrictions) row(`${t.titleNumber} Restriction`, loose(c.text).replace(/^RESTRICTION:\s*/i, ''), same1(c.text, r.restrictions) ? 'The same as on the first title' : null);
      for (const c of [...t.covenants, ...(t.propertyEntries ?? []).filter((x) => !same1(x.text, t.covenants) && !/\bland shown edged\b/i.test(x.text))]) row(`${t.titleNumber} ${entryName(c.text)}`, loose(c.text));
    }
  }
  function leaseRows() {
    const r = ((f as LeaseFacts | null)?.clauses ? (f as LeaseFacts) : s.title.lease) ?? null; if (!r) return;
    const clause = (t: string) => r.clauses?.find((c) => c.topic === t)?.locator ?? null;
    const min = s.lenderRequirements?.minUnexpiredYears ?? null;
    row('Property', r.demise);
    row('Term', [r.termYears != null ? `${r.termYears} years${r.termStartDate ? ` from ${day(r.termStartDate) ?? r.termStartDate}` : ''}` : null, r.unexpiredYears != null ? `${Math.floor(r.unexpiredYears)} left` : null].filter(Boolean).join(', '), min ? `Lender needs ${min}` : null, at(clause('term')));
    row('Ground Rent', r.groundRentPenniesPa != null ? (r.groundRentPenniesPa ? `${gbp(r.groundRentPenniesPa)} a year` : 'Peppercorn') : null, r.groundRentReview ?? null, at(clause('rent')));
    row('Service Charge', r.serviceChargeProportion, null, at(clause('service_charge'))); row('Repairs', r.repairs, null, at(clause('repairs'))); row('Insurance', r.insurance, null, at(clause('insurance')));
    row('Selling And Letting', r.alienation, null, at(clause('alienation'))); row('Alterations', r.alterations, null, at(clause('alterations'))); row('Use', r.permittedUse, null, at(clause('use'))); row('Notices And Fees', r.landlordNotices, null, at(clause('notices'))); row('Forfeiture', r.forfeiture, null, at(clause('forfeiture')));
    row('Landlord', r.landlord, r.managementCompany ? `Managed by ${r.managementCompany}` : null);
  }
  function contractRows() {
    const r = f as Partial<ContractFacts> | null; if (!r) return;
    const owners = s.title.facts?.proprietors ?? [];
    const sellers = buyer ? who.others : who.clients; const buyers = buyer ? who.clients : who.others;
    if (r.pricePennies && price && r.pricePennies !== price) point('PRICE', 'PRICE', '', [{ label: 'Contract', text: gbp(r.pricePennies)!, link: at({ page: 1 }, gbp(r.pricePennies)) }, { label: 'Agreed', text: gbp(price)! }]);
    if (owners.length && r.sellers?.length && !same(r.sellers, owners)) point('SELLER_NOT_OWNER', 'SELLER_NOT_OWNER', '', [{ label: 'Contract', text: names(r.sellers)! }, { label: 'Register', text: names(owners)! }]);
    if (buyers.length && r.buyers?.length && !same(r.buyers, buyers)) point('BUYER_NAMES', 'BUYER_NAMES', '', [{ label: 'Contract', text: names(r.buyers)! }, { label: 'Case', text: names(buyers)! }]);
    const held = titlesHeld(s), slips = titleNumberSlips(r.titleNumber, held), titleNo = held.join(', ');
    if (r.titleNumber && (slips.unknown.length || slips.missing.length)) {
      const said = slips.unknown.length ? `The contract gives the title number as ${slips.unknown.join(' and ')}. The official copies are for ${(slips.missing.length ? slips.missing : held).join(' and ')}` : `The contract does not include title number ${slips.missing.join(' and ')}, which was supplied with the official copies`;
      point('TITLE_NUMBER', 'TITLE_NUMBER', said, []); const x = sheet.points.find((y) => y.key === 'TITLE_NUMBER'); if (x) x.shows = [{ label: 'Contract', text: r.titleNumber, link: at({ page: 1 }, r.titleNumber) }, { label: 'Official Copies', text: titleNo }]; }
    for (const [i, x] of (r.indemnities ?? []).entries()) point(`INDEMNITY:${i}`, 'INDEMNITY_GIVEN', x.text, [{ text: x.text, link: at(x.locator) }]);
    const spoken = (re: RegExp) => sheet.points.some((x) => re.test(x.key));
    const relink = (key: string, l: SheetLink | null) => { const x = sheet.points.find((y) => y.key === key); if (x && l) x.shows = x.shows.map((w) => ({ ...w, link: l })); };
    const agent = r.specialConditions?.find((c) => /as agent/i.test(c.text));
    relink('DEPOSIT_BELOW_10', at({ page: 1 }, gbp(r.depositPennies))); if (agent) relink('DEPOSIT_AS_AGENT', at(agent.locator, agent.locator?.quote ?? agent.text.slice(0, 60)));
    if (!spoken(/^PRICE$/)) row('Price', gbp(r.pricePennies), price ? 'As agreed' : null, at({ page: 1 }, gbp(r.pricePennies)));
    row('Deposit', gbp(r.depositPennies), spoken(/^DEPOSIT_AS_AGENT$/) ? null : r.depositHolder ? cap(r.depositHolder.replace(/^held\s+/i, '')) : null, at({ page: 1 }, gbp(r.depositPennies)));
    if (!spoken(/^SELLER_NOT_OWNER$/)) row('Seller', names(r.sellers), owners.length ? 'The registered owner' : sellers.length && same(r.sellers, sellers) ? 'As on the case' : null, at({ page: 1 }, r.sellers?.[0]));
    if (!spoken(/^BUYER_NAMES$/)) row('Buyer', names(r.buyers), buyers.length ? (buyer ? 'Our client' : 'As on the case') : null, at({ page: 1 }, r.buyers?.[0]));
    row('Property', r.propertyAddress);
    if (!spoken(/^TITLE_NUMBER$/)) row('Title Number', r.titleNumber, titleNo ? 'The official copies' : null);
    row('Completion', r.completionDate ? day(r.completionDate) : 'Left blank until exchange');
    row('Contents', [r.chattelsPricePennies ? gbp(r.chattelsPricePennies) : null, r.fixturesListPresent ? 'TA10 attached' : null].filter(Boolean).join(', '));
    row('Conditions', r.incorporatedConditions);
    // A blank or an unusual term that holds nothing up is still read before the contract is approved.
    for (const x of r.flags ?? []) if ((x.severity === 'low' || /OCCUPIER/.test(x.code)) && !/TITLE|SPECIAL_CONDITION/.test(x.code) && !sheet.points.some((y) => y.key.startsWith(x.code))) row(titleCase(x.code.replace(/:.*$/, '').replace(/_/g, ' ').toLowerCase()), stop(x.description), null, at(x.locator, x.locator?.quote));
    // Every special condition is read: one a point covers is not repeated.
    const said = sheet.points.flatMap((x) => x.shows.map((w) => `${w.link?.quote ?? ''} ${w.text}`)).concat(input.flags.map((x) => `${x.locator?.quote ?? ''} ${x.locator?.section ?? ''}`)).join(' ').toLowerCase();
    for (const c of r.specialConditions ?? []) if (!said.includes((c.locator?.quote ?? c.text).toLowerCase().slice(0, 40))) row('Special Condition', c.text, null, at(c.locator, c.locator?.quote ?? c.text.slice(0, 60)));
  }
  function packRows() {
    const r = (f as ManagementPackFacts | null)?.flags ? (f as ManagementPackFacts) : s.managementPack.facts; if (!r) return;
    const l = s.title.lease ?? s.title.facts?.lease ?? null;
    row('Service Charge', r.serviceChargePenniesPa != null ? `${gbp(r.serviceChargePenniesPa)} a year` : null, r.serviceChargePeriod ?? null); row('Our Share', r.serviceChargeProportion, l?.serviceChargeProportion ? `Lease: ${l.serviceChargeProportion}` : null);
    row('Ground Rent', r.groundRentPenniesPa != null ? (r.groundRentPenniesPa ? `${gbp(r.groundRentPenniesPa)} a year` : 'None') : null, l?.groundRentPenniesPa != null ? (l.groundRentPenniesPa === r.groundRentPenniesPa ? 'As the lease' : `Lease: ${gbp(l.groundRentPenniesPa)}`) : null);
    row('Arrears', r.arrearsPennies ? gbp(r.arrearsPennies) : 'None'); row('Reserve Fund', gbp(r.reserveFundPennies));
    if (!sheet.points.some((x) => /MAJOR_WORKS/.test(x.key))) row('Major Works', r.majorWorks || (r.majorWorksPlanned ? 'Planned' : 'None planned'));
    row('Insurance', r.insurer ?? (r.buildingsInsuranceInPlace ? 'In place' : null), [gbp(r.insuredSumPennies), r.insuranceExpiryDate ? `to ${day(r.insuranceExpiryDate)}` : null].filter(Boolean).join(' '));
    row('Consents Needed', r.consentsRequired || 'None'); row('Disputes', r.disputes || 'None'); row('Landlord', r.landlord, r.managingAgent ? `Agent: ${r.managingAgent}` : null);
    const fee = r.fees; if (fee) row('Fees', [fee.noticeOfAssignmentPennies ? `Notice ${gbp(fee.noticeOfAssignmentPennies)}` : null, fee.noticeOfChargePennies ? `Charge ${gbp(fee.noticeOfChargePennies)}` : null, fee.deedOfCovenantPennies ? `Deed ${gbp(fee.deedOfCovenantPennies)}` : null, fee.certificateOfCompliancePennies ? `Certificate ${gbp(fee.certificateOfCompliancePennies)}` : null, fee.other].filter(Boolean).join(', '));
    const b = r.buildingSafety; if (b && !sheet.points.some((x) => /BUILDING_SAFETY/.test(x.key))) row('Building Safety', b.relevantBuilding === false ? 'Not a relevant building' : b.remediation || (b.relevantBuilding ? 'Relevant building' : null), b.leaseholderDeedOfCertificate ? 'Deed of certificate held' : null);
  }
  function fundsSheet() {
    const r = s.proofOfFunds.facts; if (!r) return;
    const stmts = s.proofOfFunds.statements ?? [];
    const flags = s.proofOfFunds.flags ?? [];
    const qs = Object.values(s.proofOfFunds.queries ?? {}).filter((q) => q.status !== 'withdrawn');
    const moves = (text: string, reason: string, first: MoveId): SheetMove[] => { const all: SheetMove[] = [{ id: 'question', label: LABEL.question, text }, { id: 'accept', label: 'Accept', text: reason }]; return first === 'accept' ? all.reverse() : all; };
    const flagOf = (q: (typeof qs)[number]) => flags.find((x) => x.code.split(':')[0] === q.flagCode);
    for (const q of qs) {
      const t = q.transaction; const fl = flagOf(q);
      const shows: SheetPoint['shows'] = [];
      if (t) shows.push({ label: 'Transaction', text: `${day(t.date)}, ${t.description}, ${gbp(t.amountPennies)}`, link: q.documentId ? { documentId: q.documentId, quote: t.description } : null });
      else if (fl && q.flagCode !== 'SOURCE_OF_WEALTH') shows.push({ text: cap(loose(fl.description).replace(/^"[^"]*"/, 'The account')), link: q.documentId ? { documentId: q.documentId, page: 1 } : null });
      if (q.answer) shows.push({ label: 'Explanation', text: q.answer });
      for (const id of q.answerEvidenceDocumentIds) if (id !== q.documentId) shows.push({ label: 'Evidence', text: input.fileNames?.[id] ?? 'Document attached', link: { documentId: id, page: 1 } });
      const answered = q.status === 'answered';
      sheet.points.push({ key: `QUERY:${q.id}`, title: t ? `${creditKind(q.flagCode)}: ${gbp(Math.abs(t.amountPennies))}, ${t.counterparty || t.description}` : q.flagCode === 'SOURCE_OF_WEALTH' ? 'Source of wealth' : fundsTitle(q.flagCode), shows, queryIds: [q.id], issueIds: [],
        moves: moves(answered ? '' : q.question, answered ? (q.answerEvidenceDocumentIds.length ? 'Client provided supporting evidence.' : 'Client provided a satisfactory explanation.') : '', answered ? 'accept' : 'question') });
    }
    const asked = new Set(qs.map((q) => q.flagCode));
    for (const [i, fl] of flags.entries()) {
      const head = fl.code.split(':')[0];
      if (quiet(fl) || asked.has(head) || /^(QUERY_UNANSWERED|POF_GIFT|POF_CASH_PURCHASE|POF_PRICE_UNKNOWN|POF_HIGH_RISK)/.test(head)) continue;
      if (Object.values(s.proofOfFunds.queries).some((q) => q.flagCode === head && q.status === 'withdrawn')) continue;
      const st = stmts.find((x) => x.fileName === fl.locator?.section?.split(' · ')[0]);
      sheet.points.push({ key: `FLAG:${head}:${i}`, title: fundsTitle(head, loose(fl.description)), shows: FUNDS_TITLE[head] ? [{ text: loose(fl.description), link: st ? { documentId: st.documentId, page: fl.locator?.page ?? 1, quote: fl.locator?.quote ?? null } : null }] : [], issueIds: [], moves: moves(fundsAsk(head, loose(fl.description)), '', 'question') });
    }
    const total = r.totalDeclaredPennies; const need = r.requiredPennies;
    if (need != null) row('Required', gbp(need), `Price${r.mortgageAdvancePennies ? ` less ${gbp(r.mortgageAdvancePennies)} mortgage` : ''}${r.sdltEstimatePennies ? `, plus ${gbp(r.sdltEstimatePennies)} Stamp Duty` : ''}`);
    row('Declared', gbp(total), need == null ? null : total >= need ? (total > need ? `${gbp(total - need)} surplus` : 'No surplus') : `${gbp(need - total)} shortfall`, docId ? { documentId: docId, page: 1 } : null);
    // What was declared beside what the account shows, when one account is plainly that money's.
    const first = (n?: string | null) => (n ?? 'Unnamed').split(' ')[0];
    const donors = r.sources.flatMap((x) => (x.gift ? [x.gift.donorName] : []));
    const held = (x: (typeof stmts)[number]) => `${gbp(x.closingPennies)} in ${first(x.holder)}’s account${x.to ? ` on ${day(x.to)}` : ''}`;
    const own = stmts.filter((x) => !donors.some((n) => same([n], [x.holder ?? '']))); const saved = r.sources.filter((x) => x.kind === 'savings');
    const shownBeside = new Set<string>();
    for (const src of r.sources) {
      const account = src.gift ? stmts.filter((x) => same([src.gift!.donorName], [x.holder ?? ''])) : src.kind === 'savings' && saved.length === 1 ? own : [];
      const beside = account.length === 1 && account[0].readable && account[0].closingPennies != null ? account[0] : null;
      if (beside) shownBeside.add(beside.documentId);
      const link = beside ? { documentId: beside.documentId, page: 1 } : null;
      if (src.gift) {
        const pc = Object.values(s.partyChecks).find((x) => x.role === 'donor' && x.label.startsWith(src.gift!.donorName));
        row('Gift', `${gbp(src.amountPennies)} from ${src.gift.donorName}, ${src.gift.donorRelationship}`, [beside ? held(beside) : null, src.gift.repayable ? 'Repayable' : 'Not repayable', pc ? (pc.status === 'cleared' || pc.status === 'reviewed' ? 'ID checked' : Object.values(s.pendingAutoClears).some((e) => (e.payload as { party?: string }).party === pc.party) || pc.decisionEventId ? 'ID check back' : pc.status === 'not_started' ? 'ID check not sent' : 'ID check sent') : null].filter(Boolean).join('. '), link);
      } else row(titleCase(src.kind.replace(/_/g, ' ')), gbp(src.amountPennies), beside ? held(beside) : src.description || null, link);
    }
    for (const st of stmts) {
      const sf = input.statementFacts?.find((x) => x.documentId === st.documentId)?.facts;
      const link = { documentId: st.documentId, page: 1 };
      if (!shownBeside.has(st.documentId)) row(`${first(st.holder)}’s Account`, st.readable ? `${gbp(st.closingPennies) ?? 'Balance not read'}${st.to ? ` on ${day(st.to)}` : ''}` : 'Could not be read', st.from && st.to ? `Statements from ${day(st.from)}` : null, link);
      const by = new Map<string, number[]>(); for (const c of sf?.salaryCredits ?? []) by.set(c.payer, [...(by.get(c.payer) ?? []), c.amountPennies]);
      if (by.size) { const [payer, xs] = [...by][0]; row(`${first(st.holder)}’s Income`, [...by].map(([who2, ys]) => `${who2}, £${Math.round(ys.reduce((a, b) => a + b, 0) / ys.length / 100).toLocaleString('en-GB')} a month`).join('; '), null, { ...link, quote: sf?.transactions.find((t) => t.amountPennies === xs[0] && t.amountPennies > 0)?.description ?? payer }); }
    }
    const seen = new Set(flags.map((x) => x.code.split(':')[0]));
    if (stmts.some((x) => x.readable)) { const none = ([['CASH_DEPOSIT', 'cash'], ['CRYPTO_CREDIT', 'crypto'], ['GAMBLING_CREDIT', 'gambling'], ['OVERSEAS_CREDIT', 'overseas'], ['LOAN_CREDIT', 'loans']] as const).filter(([c]) => !seen.has(c)).map(([, w]) => w); if (none.length) row('Not Found', none.map((w) => cap(w)).join(', ')); }
    const dec = r.declarations; row('Declarations', dec.accurate && dec.noThirdPartyInterest && dec.noUndisclosedBorrowing ? 'All confirmed' : 'Not all confirmed', null, docId ? { documentId: docId, page: 1, quote: 'Declaration' } : null);
  }
}

const FUNDS_TITLE: Record<string, string> = {
  SAVINGS_GROWTH_UNEXPLAINED: 'Savings growth exceeds income', SAVINGS_PREDATE_HISTORY: 'Savings predate statement period', CASH_DEPOSIT: 'Cash deposit', CASH_PATTERN: 'Repeated cash deposits', IN_AND_OUT: 'Funds in and out', BALANCE_JUMP: 'Unexplained balance increase',
  HOLDER_MISMATCH: 'Statement in another name', JOINT_ACCOUNT_UNDECLARED: 'Undeclared joint account holder', STATEMENT_STALE: 'Statement out of date', STATEMENT_UNREADABLE: 'Statement not legible', COVERAGE_SHORT: 'Statement period too short', BALANCE_SHORT: 'Balance below declared amount',
  NO_SALARY_CREDITS: 'No salary credits', NO_STATEMENT: 'No statement provided', POF_NO_EVIDENCE: 'No evidence provided', POF_SHORTFALL: 'Declared funds below amount required', POF_DECLARATION_INCOMPLETE: 'Declarations incomplete', POF_MISSING_DECLARANT: 'Buyer missing from declaration', SOURCE_NOT_SEEN: 'Receipt of funds not evidenced',
};
/** A transaction that needs explaining, by what it is. */
const creditKind = (code: string): string => (/CASH/.test(code) ? 'Cash deposit' : /CRYPTO/.test(code) ? 'Cryptocurrency credit' : /GAMBLING/.test(code) ? 'Gambling credit' : /OVERSEAS/.test(code) ? 'Overseas credit' : /LOAN/.test(code) ? 'Loan credit' : /IN_AND_OUT/.test(code) ? 'Funds in and out' : 'Large credit');
const fundsTitle = (code: string, said?: string) => FUNDS_TITLE[code] ?? (said ? cap(stop(said)).slice(0, 110) : cap(code.replace(/_/g, ' ').toLowerCase()));
const fundsAsk = (code: string, said: string): string => ({
  POF_NO_EVIDENCE: 'Please send evidence of where this money is held and how you obtained it, including three months of bank statements.', NO_STATEMENT: 'Please send the last three months of statements for the account this money is in.', STATEMENT_STALE: 'Please send an up-to-date statement for this account, covering the last three months.',
  STATEMENT_UNREADABLE: 'The statement you sent is not legible. Please send the full statement as a PDF downloaded from your bank.', COVERAGE_SHORT: 'Please send statements covering a full three months for this account.', BALANCE_SHORT: 'The statement shows a lower balance than you declared. Please confirm where the remainder is held and send a statement for it.',
  HOLDER_MISMATCH: 'This statement is not in your name. Please confirm whose account it is and why it is being used.', JOINT_ACCOUNT_UNDECLARED: 'This is a joint account. Please confirm the other account holder and whether any of the money belongs to them.', POF_SHORTFALL: 'The funds you declared do not cover the purchase. Please confirm the source of the remainder.',
} as Record<string, string>)[code] ?? `Please explain the following and send supporting evidence: ${stop(said)}.`;

/** Whose ID check a decision is about: null for the first client's. */
export function partyOf(s: MatterState, d: DecisionState): string | null {
  const byDecision = Object.values(s.partyChecks).find((x) => x.decisionEventId === d.eventId || (!!x.documentId && x.documentId === d.sourceDocumentId));
  if (byDecision) return byDecision.party;
  const named = d.kind === 'auto_clear' ? Object.values(s.partyChecks).find((x) => (d.subject ?? '').includes(x.label)) : null;
  return named?.party ?? null;
}

/** A report on title is still to go: what the client must know goes in it. After that it is an email. */
export const reportStillToGo = (s: MatterState): boolean => profileOf(s.transactionType).side === 'buyer' && !s.exchange.exchangedAt && s.reportOnTitle.status !== 'approved' && s.reportOnTitle.status !== 'sent';

/** What is missing from the person's answer, in words; null when every point is settled. A point can take several moves; Accept stands alone. */
export function unsettled(sheet: ReviewSheet, given: ReadonlyArray<{ key: string; move: string; text: string }>): string | null {
  for (const p of sheet.points) {
    const gs = given.filter((x) => x.key === p.key && p.moves.some((m) => m.id === x.move));
    if (!gs.length) return `Select an action: ${p.title}.`;
    if (gs.length > 1 && gs.some((g) => g.move === 'accept')) return `Accept cannot be combined with another action: ${p.title}.`;
    const blank = gs.find((g) => g.text.trim().length < MIN_TEXT);
    if (blank) return blank.move === 'accept' ? `Enter a reason: ${p.title}.` : `Enter the wording: ${p.title}.`;
  }
  return null;
}
/** One entry for each move on each point, in the sheet's order. */
export const settle = (sheet: ReviewSheet, given: ReadonlyArray<{ key: string; move: string; text: string }>): SettledPoint[] => sheet.points.flatMap((p) => {
  const gs = given.filter((x) => x.key === p.key);
  return p.moves.flatMap((m) => { const g = gs.find((x) => x.move === m.id); return g ? [{ key: p.key, title: p.title, move: m.id, text: g.text.trim(), issueIds: p.issueIds, ...(p.queryIds ? { queryIds: p.queryIds } : {}) }] : []; });
});

/** The option the moves amount to: anything to ask holds the step; the rest lets it through. */
export function optionFor(kind: DecisionKind, points: ReadonlyArray<{ move: MoveId }>): 'approve' | 'request_further' {
  return points.some((p) => p.move === 'enquiry' || p.move === 'indemnity' || (p.move === 'question' && (kind === 'id_check' || kind === 'proof_of_funds'))) ? 'request_further' : 'approve';
}
const MOVE_SAID: Record<MoveId, string> = { enquiry: 'Asked', question: 'Asked', lender: 'Reported to the lender', advise: 'Client told', indemnity: 'Indemnity policy asked for', accept: 'Accepted' };
/** The note kept on the decision: each point and what was done about it. */
export const settledNote = (points: ReadonlyArray<SettledPoint>): string | null => (points.length ? points.map((p) => `- ${p.title}: ${MOVE_SAID[p.move]}${p.text ? `: ${p.text}` : ''}`).join('\n') : null);

/** Several things said in one message: one reads as a sentence, more are numbered. */
export const numbered = (texts: ReadonlyArray<string>): string => (texts.length === 1 ? texts[0] : texts.map((t, i) => `${i + 1}. ${t}`).join('\n\n'));
/** What a review says to the client (or the person checked) and to the lender, each one message. */
export function reviewLetters(s: MatterState, d: DecisionState, points: ReadonlyArray<SettledPoint>): { client: { body: (firstName: string) => string; person: { name: string; email: string } | null } | null; lender: string | null } {
  const { kind } = sheetKindOf(d);
  const ask = kind === 'proof_of_funds' ? [] : points.filter((p) => p.move === 'question').map((p) => p.text);
  const tell = reportStillToGo(s) ? [] : points.filter((p) => p.move === 'advise').map((p) => p.text);
  const lend = points.filter((p) => p.move === 'lender').map((p) => p.text);
  const third = kind === 'id_check' ? thirdPartyOf(s, partyOf(s, d)) : null;
  return {
    client: ask.length || tell.length ? {
      person: third?.email ? { name: personName(third.label), email: third.email } : null,
      body: (first) => [`Hello ${third ? personName(third.label).split(' ')[0] : first},`, ...(tell.length ? [`Please note the following about ${kind === 'contract' ? 'the contract' : 'the property'}:`, numbered(tell)] : []), ...(ask.length ? [kind === 'id_check' ? 'We need the following to complete your identity check:' : 'We need the following information:', numbered(ask), 'Please reply to this email.'] : ['If you have any questions, please reply to this email.'])].join('\n\n'),
    } : null,
    lender: lend.length ? numbered(lend) : null,
  };
}
