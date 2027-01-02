/**
 * Deeds and registrations on their own: work on a property the client already owns (or has just inherited) with no sale
 * and no exchange. One case type (`deed_registration`) runs them all; the job says which deed is signed, who else is in
 * it, whether money or tax is involved, what is lodged, and the steps to get the document agreed.
 *
 * The flow: identity, then the title and the document agreed (the job's steps), then signed and completed, then lodged.
 */
import type { IssueStep } from './issues';
import type { MessageParty } from './types';

export interface DeedJob {
  label: string;
  /** In a sentence: "your lease extension". */
  word: string;
  /** The document the client signs as a deed, named in a sentence; null when nothing is signed as a deed. */
  deed: string | null;
  /** File types and names it is recognised by on the case. */
  deedFile: RegExp;
  /** What goes to HM Land Registry; null when nothing does (the case ends at completion). */
  form: string | null;
  /** The client pays money under it (a premium, a price). */
  pays: boolean;
  /** A land transaction that can need a tax return when £40,000 or more is paid. */
  taxable: boolean;
  /** A lender with a charge on the property has to agree. */
  consent: boolean;
  /** Who is written to about it. */
  other: Exclude<MessageParty, 'client' | 'lender' | 'estate_agent'> | null;
  otherWord: string;
  /** No property title to read (advice, a tax claim). */
  noTitle?: boolean;
  title: string;
  detail: string;
  steps: IssueStep[];
}

const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '_');
const write = (to: MessageParty, label: string, purpose: string, sentence: string): IssueStep => ({ id: `msg:${to}:${slug(label)}`, kind: 'message', to, label, purpose, sentence });
const client = (label: string, purpose: string, sentence: string) => write('client', label, purpose, sentence);
const other = (label: string, purpose: string, sentence: string) => write('seller_solicitor', label, purpose, sentence);
/** What these steps were called before: their ids stay, so a case part-way through keeps what it has recorded. */
const WAS: Record<string, string> = {
  "Record Advice Given Alone": "Gave Advice Alone",
  "Record Agreed Terms": "Agreed Terms",
  "Record Approval Of Transfer Or Lease": "Obtained Approval Of Transfer Or Lease",
  "Record Check Of Tenant's Notice": "Checked Tenant's Notice",
  "Record Claim Notice Served": "Served Claim Notice",
  "Record Claim Submitted": "Submitted Claim",
  "Record Client's Eligibility": "Confirmed Client Qualifies",
  "Record Competent Landlord": "Identified Competent Landlord",
  "Record Counter-Notice Served": "Served Counter-Notice",
  "Record Deposit Paid To Landlord": "Paid Deposit To Landlord",
  "Record Estate Plan Approval": "Obtained Estate Plan Approval",
  "Record First Purchase Return": "Found First Purchase Return",
  "Record Grant And Debts Check": "Confirmed Grant And Debts Cleared",
  "Record Invitations Sent": "Sent Invitations",
  "Record Management Company Set Up": "Set Up Management Company",
  "Record New Rent": "Agreed New Rent",
  "Record Notice Of Claim Served": "Served Notice Of Claim",
  "Record Notice On Landlord's Title": "Registered Notice On Landlord's Title",
  "Record Notices Served": "Served Notices",
  "Record Owner": "Identified Owner",
  "Record Participation Agreement Signed": "Signed Participation Agreement",
  "Record Planning Agreement And Levy Check": "Confirmed Planning Agreement And Levy",
  "Record Report To HM Land Registry": "Reported To HM Land Registry",
  "Record Reporting Check": "Checked Reporting Requirement",
  "Record Root Of Title And Searches": "Completed Root Of Title And Searches",
  "Record Surveyor's Plan": "Received Surveyor's Plan",
  "Record Tribunal Application": "Applied To Tribunal",
  "Record Valuer's Figure And Basis": "Obtained Valuer's Figure And Basis",
};
const did = (label: string, field: string): IssueStep => ({ id: `done:${slug(WAS[label] ?? label)}`, kind: 'action', label, icon: 'check', command: 'update_issue', args: { issueId: '$issue', status: '$status' }, fields: [{ key: 'note', label: field, type: 'note', required: true }] });
/** A date the notice, the lease or the law fixes: typed from the document, watched until it is dealt with. */
const by = (label: string): IssueStep => ({ id: `deadline:${slug(label)}`, kind: 'action', label, icon: 'calendar', command: 'update_issue', args: { issueId: '$issue', status: '$status', dateLabel: label }, fields: [{ key: 'resolveBy', label: 'Date', type: 'date', required: true }, { key: 'note', label: 'Note', type: 'note' }] });
const agreed = (label: string): IssueStep => ({ id: 'out:evidence_provided:agreed', kind: 'outcome', label, icon: 'doc', resolution: 'evidence_provided' });

export const DEED_JOBS = {
  lease_extension: {
    label: 'Lease Extension', word: 'lease extension', deed: 'the new lease', deedFile: /lease|surrender|extension/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: "Lease extension: terms and draft lease",
    detail: "Two routes: statutory (Leasehold Reform, Housing and Urban Development Act 1993 s.42 notice, with a counter-notice and the tribunal) or by agreement (not binding until signed). Check the statutory term and ground rent on the day the notice is served, and that no other term becomes less favourable. The landlord's lender must consent and any superior landlord must join in or be bound. A lender on the flat must agree, because the old lease is surrendered. Serve the notice on the competent landlord (the first up the chain with a long enough lease), copied to every other landlord, and register it against the landlord's title so that a buyer of the freehold is bound. The landlord has at least two months to answer, can require title within 21 days and a deposit (10% of the price offered, or £250 if more). If terms are not agreed, apply to the tribunal between two and six months after the counter-notice, or the claim ends.",
    steps: [
      client("Request Instructions On Route", "Explain the statutory and agreed routes; request a valuation and any offer from the landlord", "You can extend the lease in one of two ways. A formal notice fixes the procedure and allows an application to the tribunal if the price is not agreed. An agreement with the landlord is quicker but is not guaranteed. Please send us any offer you have received and any valuation, and confirm which route you prefer."),
      did("Record Competent Landlord", "Name, And Every Other Landlord To Copy"),
      did("Record Notice Of Claim Served", "Date And Method"),
      did("Record Notice On Landlord's Title", "Agreed Or Unilateral Notice, And Date"),
      by("Response Due To Landlord's Title Request"), did("Record Deposit Paid To Landlord", 'Amount And Date'),
      by('Counter-Notice Due'),
      other("Negotiate Premium", "Put the client's figure to the landlord with the valuer's reasons", "We have received your client's counter-notice. Our client's valuer has advised a lower premium. Please ask your client's valuer to contact ours, and confirm whether the other terms are agreed."),
      by("Last Day To Apply To Tribunal"), did("Record Tribunal Application", 'Reference And Date'), by("Last Day To Complete Or Apply To Court"),
      did("Record Agreed Terms", 'Premium, Term And Ground Rent'),
      other("Request Draft Lease", "Request the draft lease, evidence of the landlord's title and the landlord's lender's consent", "Please send us the draft lease and evidence of your client's title, and confirm that your client's lender and any superior landlord consent."),
      agreed("Upload Agreed Lease"),
    ],
  },
  lease_variation: {
    label: 'Deed Of Variation Of A Lease', word: 'deed of variation', deed: 'the deed of variation', deedFile: /variation|deed/i, form: 'AP1', pays: true, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: "Deed of variation: terms and draft deed",
    detail: "Identify the clause to be changed and the new wording. Changing the term or adding land is in law a surrender and a new lease, not a variation: use a lease extension. The landlord's lender and the client's lender must consent. Where every lease in the building has the same defect, all may need varying (Landlord and Tenant Act 1987 Part IV).",
    steps: [
      other("Send Draft Deed", "Send the draft deed of variation; request the landlord's costs and its lender's consent", "Our client requires a variation of the lease and we enclose the draft deed. Please confirm that it is agreed, your client's costs, and that their lender consents."),
      client("Advise On Variation And Costs", "State what the deed changes, why it is needed and who pays", "Your lease must be varied by a deed between you and your landlord. We have asked the landlord to confirm its charges and will report them to you before you commit to anything."),
      agreed("Upload Agreed Deed"),
    ],
  },
  staircasing: {
    label: 'Staircasing To 100%', word: 'staircasing', deed: 'the memorandum of staircasing', deedFile: /staircas|memorandum|transfer|tr1/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the housing provider's solicitor",
    title: "Staircasing: final share",
    detail: "The price is a share of the market value under a valuation valid for a few months only (see the lease): complete within that period. Buying the last share usually ends the shared ownership terms and, for a house, the freehold is transferred. Tax: if the client elected to pay on the full value at the first purchase, later shares are tax-free, but a transfer of the freehold still needs a return. If not, there is no tax or return until the share exceeds 80%: that purchase and each later one needs a return.",
    steps: [
      client("Request Valuation And Funding Details", "Request the valuation, the share to be bought and how it is funded", "Please send us the valuation, and confirm the share you wish to buy and whether the money is from savings or a mortgage. The valuation is valid for a few months only and we must complete before it expires."),
      other("Request Draft Memorandum", "Request the draft memorandum or transfer, the amount payable and the rent after completion", 'Our client is buying a further share. Please send us the draft memorandum or transfer, the amount payable, the rent from completion, and the date the valuation expires.'),
      by("Valuation Expires"),
      did("Record First Purchase Return", "Whether Tax Was Paid On Full Value, And New Share"),
      did("Record New Rent", "Yearly Figure And Start Date"),
      agreed("Upload Agreed Document"),
    ],
  },  staircasing_part: {
    label: "Staircasing (Not Final Share)", word: 'staircasing', deed: 'the memorandum of staircasing', deedFile: /staircas|memorandum/i, form: null, pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the housing provider's solicitor",
    title: "Staircasing: further share",
    detail: "The price is a share of the market value under a valuation valid for a few months only (see the lease): complete within that period. The lease continues at a reduced rent. The memorandum is usually kept with the lease: HM Land Registry does not need it unless the lease itself is changed. Give the provider and the lender any notice they require. Tax: if the client elected to pay on the full value at the first purchase, later shares are tax-free, but a transfer of the freehold still needs a return. If not, there is no tax or return until the share exceeds 80%: that purchase and each later one needs a return.",
    steps: [
      client("Request Valuation And Funding Details", "Request the valuation, the share to be bought and how it is funded", "Please send us the valuation, and confirm the share you wish to buy and whether the money is from savings or a mortgage. The valuation is valid for a few months only and we must complete before it expires."),
      other("Request Draft Memorandum", "Request the draft memorandum, the amount payable and the rent after completion", 'Our client is buying a further share. Please send us the draft memorandum, the amount payable, the rent from completion, and the date the valuation expires.'),
      by("Valuation Expires"),
      did("Record First Purchase Return", "Whether Tax Was Paid On Full Value, And New Share"),
      did("Record New Rent", "Yearly Figure And Start Date"),
      agreed("Upload Agreed Document"),
    ],
  },
  freehold_purchase: {
    label: "Freehold Purchase", word: 'freehold purchase', deed: 'the transfer (TR1)', deedFile: /tr1|tp1|transfer/i, form: 'AP1', pays: true, taxable: true, consent: false, other: 'seller_solicitor', otherWord: "the freeholder's solicitor",
    title: "Freehold purchase: terms and draft transfer",
    detail: "A house under the Leasehold Reform Act 1967, a building by its leaseholders together under the 1993 Act, or by agreement. Where flats are involved, the landlord must first offer the freehold to the tenants before selling to anyone else (Landlord and Tenant Act 1987 Part I). Check the rentcharges, rights and covenants affecting the freehold, and whether the lease is to be merged: a mortgage on the lease must be dealt with first. A house: the leaseholder qualifies with a lease of the whole house granted for more than 21 years (two years' ownership is no longer required) and serves a notice of claim; the landlord has two months to answer. The price is calculated on one of two bases, depending on the house's value and the lease: obtain a valuer's advice on which. If it is not agreed the tribunal fixes it.",
    steps: [
      other("Request Title And Draft Transfer", "Request the title, the draft transfer, and details of any restriction or charge to be released", "Our client is buying the freehold. Please send us evidence of your client's title and the draft transfer, and confirm that any charge over it will be released on completion."),
      client("Advise On Freehold Purchase", "Explain the effect of owning the freehold, the price and the costs", "We are reviewing the freehold title. Before you sign, we will report to you on any duties, rights or charges you would take on, and the total cost."),
      did("Record Client's Eligibility", "Lease, Term And Whole House"), did("Record Valuer's Figure And Basis", "Amount And Basis"),
      did("Record Notice Of Claim Served", "Date And Method"), did("Record Notice On Landlord's Title", 'Date And Reference'), by("Landlord's Response Due"), did("Record Tribunal Application", 'Reference And Date'),
      agreed("Upload Agreed Transfer"),
    ],
  },
  assent: {
    label: 'Assent To A Beneficiary', word: 'assent', deed: 'the assent (AS1)', deedFile: /as1|assent/i, form: 'AP1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Assent: grant and draft assent",
    detail: "The personal representatives transfer the property to the person entitled under the will or on intestacy. Required: the grant of probate or letters of administration, signature by every proving executor or administrator, and the estate's debts and inheritance tax dealt with first. A mortgage remains on the property unless repaid. Joint beneficiaries must state how they hold. No tax return is needed where no consideration is given.",
    steps: [
      client("Request Grant And Will", "Request the grant, the will, and who is to receive the property and how they will hold it", "Please send us the grant of probate or letters of administration, a copy of any will, and the full names and addresses of everyone who is to own the property. If there is more than one owner, please confirm whether they will own it jointly or in shares."),
      did("Record Grant And Debts Check", "Date Of Grant, And Who Confirmed Debts And Tax"),
      agreed("Upload Agreed Assent"),
    ],
  },
  first_registration: {
    label: 'First Registration', word: 'first registration', deed: null, deedFile: /fr1|epitome|conveyance/i, form: 'FR1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "First registration: deeds and epitome",
    detail: "Required: form FR1 with a list of documents (DL), the original deeds, a good root of title at least 15 years old and every link since, land charges searches against each owner, and a plan suitable for mapping. Missing deeds need a statement of truth and may result in possessory title. Voluntary registration attracts a lower fee than compulsory first registration.",
    steps: [
      client("Request Original Deeds", "Ask where the deeds are, and for any evidence of ownership and boundaries", "Please send us the original deeds and any other documents about the ownership and boundaries of the property. Use tracked delivery, as they cannot be replaced. If you do not have them, please tell us who last held them."),
      did("Record Root Of Title And Searches", "Root Deed And Names Searched"),
      agreed("Upload Epitome Of Title"),
    ],
  },
  trust_deed: {
    label: 'Declaration Of Trust', word: 'declaration of trust', deed: 'the declaration of trust', deedFile: /trust/i, form: 'RX1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Declaration of trust: shares and draft deed",
    detail: "The deed records each owner's share, who pays what, and what happens on a sale, separation or death. Their interests may conflict: tell them, and recommend separate independent legal advice where the shares are unequal or one is giving something up. If they now hold as joint tenants, the deed also severs the joint tenancy. Protect it with a Form A restriction. Recommend a review of their wills.",
    steps: [
      client("Request Agreed Terms", "Request the shares, the contributions, who pays what, and what happens on a sale or separation", "Please confirm what each of you has contributed, the share each of you is to own, who pays the mortgage and bills, and what is to happen if one of you wants to sell. The deed determines who owns what, so each of you may wish to take independent legal advice."),
      agreed("Upload Agreed Declaration"),
    ],
  },
  severance: {
    label: "Severance Of Joint Tenancy", word: 'severance of the joint tenancy', deed: null, deedFile: /sever/i, form: 'SEV', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Severance: notice and proof of service",
    detail: "One owner can sever without the others' agreement, by written notice to each of them (Law of Property Act 1925 s.36(2)). The shares are then equal unless agreed otherwise. Keep proof of service: HM Land Registry requires it, with form SEV, to enter the Form A restriction. The client's share then passes under their will, so they need one.",
    steps: [
      client("Advise On Severance", "Explain that the share will pass under the client's will and that severance cannot be reversed by one owner alone; request the other owners' addresses", "On severance, your share of the property passes under your will instead of automatically to the other owner, and theirs no longer passes to you. You cannot reverse this alone. Please confirm that you wish to proceed, and send us the address of each other owner so that we can serve the notice. You should also make or update your will."),
      agreed("Upload Notice And Proof Of Service"),
    ],
  },
  easement: {
    label: "Grant Or Release Of Right", word: 'deed of easement', deed: 'the deed of easement', deedFile: /easement|grant|release|deed/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the neighbour's solicitor",
    title: "Deed of easement: terms and draft deed",
    detail: "The deed must state who benefits, over which land (with a plan), for what use, and who pays for maintenance. It takes full effect only once registered against both titles. Lenders on both properties must consent. The same form of deed releases a right or a restrictive covenant.",
    steps: [
      other("Send Draft Deed And Plan", "Send the draft deed and plan; request the neighbour's lender's consent", "We enclose the draft deed and plan. Please confirm that they are agreed and that any lender on your client's property consents."),
      client("Request Approval Of Plan", "Ask the client to check the route, the use and the maintenance terms on the plan", "Please check the plan and confirm that the following are correct: the land it covers, the permitted use of the right, and who pays for maintenance. It will bind everyone who owns the property after you."),
      agreed("Upload Agreed Deed"),
    ],
  },
  transfer_of_part: {
    label: 'Transfer Or Gift Of Part', word: 'transfer of part', deed: 'the transfer of part (TP1)', deedFile: /tp1|transfer|part/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: "Transfer of part: plan and draft transfer",
    detail: "For land transferred without a sale: a strip to a neighbour, or part of a garden to family. The plan must meet HM Land Registry's requirements. State the rights each part retains over the other and the covenants that bind them. A lender must release the part (form DS3). A gift can be a disposal for Capital Gains Tax at market value. Where a price is paid, open it as a sale instead.",
    steps: [
      client("Request Plan", "Request a plan that meets Land Registry requirements, and the reason for the transfer", "Please send us a plan of the land to be transferred, drawn to scale and showing it within the whole property. Please also confirm who is receiving it and why, whether anything is being paid, and what access or services cross it."),
      other("Send Draft Transfer", "Send the draft TP1 and plan", "We enclose the draft transfer and plan. Please confirm that they are agreed, and that your client has been advised on the rights and covenants."),
      agreed("Upload Agreed Transfer And Plan"),
    ],
  },
  new_lease: {
    label: "Grant Of New Lease", word: 'new lease', deed: 'the lease', deedFile: /lease/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the tenant's solicitor",
    title: "New lease: terms and draft lease",
    detail: "The client is the landlord. A lease over seven years must be registered and must begin with the prescribed clauses, with a plan. A new long residential lease can reserve only a peppercorn rent (Leasehold Reform (Ground Rent) Act 2022), with limited exceptions. The client's lender must consent, and an offer to existing tenants may be required first.",
    steps: [
      client("Request Lease Terms", "Request the terms, the plan, and who repairs and insures", "Please confirm the tenant's name, the length of the lease, what they will pay, and who repairs and insures, and send us a plan of the property to be let."),
      other("Send Draft Lease", "Send the draft lease", "We act for the landlord and enclose the draft lease and plan. Please send us your client's approval or amendments."),
      agreed("Upload Agreed Lease"),
    ],
  },
  restriction: {
    label: "Entry Or Removal Of Restriction Or Notice", word: 'application to change the register', deed: null, deedFile: /rx1|rx3|rx4|un1|un4|an1|cn1/i, form: 'RX1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Register entry: supporting evidence",
    detail: "Entering a restriction (RX1), cancelling one (RX3) or withdrawing one (RX4); entering or removing a notice (AN1, UN1, UN4, CN1). Evidence the supporting interest: a restriction needs a sufficient interest, and applying without reasonable cause can carry liability for the other side's loss.",
    steps: [
      client("Request Evidence", "Request the document that creates the right, or shows that it has ended", "Please send us the document that gives you this right, or shows that it has ended. HM Land Registry requires it."),
      agreed("Upload Evidence"),
    ],
  },
  register_update: {
    label: "Register Update", word: 'update to the register', deed: null, deedFile: /dj?p|certificate|ap1/i, form: 'AP1 or DJP', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Register update: supporting evidence",
    detail: "A joint owner has died (form DJP with the death certificate or grant), a name has changed (AP1 with the marriage certificate, decree or deed poll), or an address for service is out of date (COG1). If the owners held as tenants in common, the survivor cannot sell alone: a second trustee must be appointed.",
    steps: [
      client("Request Certificate", "Request the official copy of the certificate or deed that proves the change", "Please send us an official copy of the death certificate, marriage certificate, decree or deed poll that evidences the change. We will return it."),
      agreed("Upload Certificate"),
    ],
  },
  boundary_agreement: {
    label: 'Boundary Agreement Or Determined Boundary', word: 'boundary agreement', deed: 'the boundary agreement', deedFile: /boundary|agreement|db/i, form: 'AP1 or DB', pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the neighbour's solicitor",
    title: "Boundary agreement: plan and draft agreement",
    detail: "Either a written agreement noted on both titles (AP1), or the exact line fixed by HM Land Registry (form DB). A determined boundary needs a plan accurate to 10mm, preferably certified by a surveyor, with lettered points, and signed by the neighbour or supported by evidence. An agreement intended to move land from one title to the other, beyond a trivial strip, needs a transfer.",
    steps: [
      client("Request Boundary Evidence", "Request photographs, old plans, correspondence with the neighbour, and the line the client believes is correct", "Please send us any photographs, old plans and letters about the boundary, and mark on a plan the line you believe is correct. Do not move any fence until the boundary is agreed."),
      did("Record Surveyor's Plan", "Surveyor And Date"),
      other("Send Draft Agreement", "Send the draft agreement and plan", "We enclose the draft boundary agreement and plan. Please confirm that they are agreed, or send us your client's amendments."),
      agreed("Upload Agreed Document And Plan"),
    ],
  },
  adverse_possession: {
    label: "Adverse Possession Claim", word: 'claim to the land', deed: null, deedFile: /adv1|st1|statement/i, form: 'ADV1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Adverse possession claim: statement and plan",
    detail: "Registered land: ten years' possession, form ADV1 with a statement of truth (ST1) and a plan. HM Land Registry notifies the owner, who has 65 working days to object or serve counter-notice (form NAP). If they do, the claim normally fails unless one of three narrow exceptions applies, such as a reasonable mistake about the boundary. A claimant refused but still in possession two years later can apply again. Unregistered land: twelve years, and first registration (FR1). Warn the client that the application alerts the owner.",
    steps: [
      client("Request Evidence Of Use", "Ask since when the land has been used, how it was fenced and who else used it; state that the owner will be notified", "Please tell us when you began using the land, how it was fenced or maintained, and whether anyone else used it or gave you permission, and send us dated photographs. HM Land Registry will notify the owner of your claim, and they can object."),
      did("Record Owner", "Title Number, Or Unregistered"),
      agreed("Upload Signed Statement And Plan"),
    ],
  },
  discharge: {
    label: "Discharge Of Mortgage", word: 'removal of the mortgage', deed: null, deedFile: /ds1|discharge|receipt/i, form: 'AP1 with DS1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: "Mortgage discharge outstanding",
    detail: "The lender sends its discharge electronically, or signs form DS1, which we lodge with an AP1. Where the lender has merged, ask the firm that now holds its records. Where it no longer exists, HM Land Registry will consider evidence that the debt was paid.",
    steps: [
      client("Request Evidence Of Repayment", "Request the closing statement or letter and the account number", "Please send us any letter or statement showing that the mortgage was repaid, with the account number."),
      write('lender', "Request Discharge", "Request the discharge", "Our client has repaid this mortgage but it remains on the title. Please send the discharge to HM Land Registry electronically, or send us a signed DS1."),
      agreed("Upload DS1 Or Confirmation"),
    ],
  },
  second_charge: {
    label: "Second Or Private Charge", word: 'new charge', deed: 'the legal charge', deedFile: /charge|mortgage|ch1/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the new lender's solicitor",
    title: "New charge: consent and draft charge",
    detail: "The first lender must consent and is usually given notice to protect its priority. Check the rate, the term and the default provisions. Anyone charging their home for another person's debt, and every adult living there, needs independent legal advice. A private lender may need to be regulated.",
    steps: [
      client("Advise On Charge", "State that the home is at risk, the rate and the term, and who needs separate advice", "You are offering your home as security for this loan. If it is not repaid, your home could be sold. Please tell us what the money is for and who else lives at the property, as they may need independent legal advice."),
      other("Request Loan Documents", "Request the loan agreement, the draft charge and evidence that the lender is authorised", "Please send us the loan agreement, the draft legal charge and, if required, confirmation of your client's authorisation."),
      agreed("Upload Agreed Charge"),
    ],
  },
  option_agreement: {
    label: 'Option Or Overage Agreement', word: 'agreement', deed: 'the agreement', deedFile: /option|overage|agreement/i, form: 'AN1 or RX1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: "Option or overage agreement: terms and draft",
    detail: "An option or overage binds a later owner only if protected on the register (a notice for an option; normally a restriction and a charge for overage). Define the trigger, the price or formula, the period and who pays. An option for development must be reported to HM Land Registry within 60 days from 6 April 2027 (one granted from 8 June 2026 to 5 April 2027, by 6 October 2027), or a notice for it will be refused. Overage, and a right that cannot last 18 months, is exempt (practice guide 84). Tax may be due on the option fee.",
    steps: [
      client("Request Agreed Terms", "Request the land, the trigger, the price or formula, the period and any fee", "Please confirm the terms agreed: the land, the event that triggers the right, the price or how it is calculated, how long the right lasts, and any fee."),
      other("Send Draft Agreement", "Send the draft agreement and plan", "We enclose the draft agreement and plan. Please confirm that they are agreed, or send us your client's amendments."),
      did("Record Reporting Check", "Type, Length And Any Exemption"), by("Report It To HM Land Registry By (60 Days)"), did("Record Report To HM Land Registry", 'Reference And Date'), by("Option Or Right Expires"),
      agreed("Upload Agreed Document"),
    ],
  },
  lockout_agreement: {
    label: 'Lock-Out Agreement', word: 'lock-out agreement', deed: null, deedFile: /lock|exclusiv|agreement/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: "Lock-out agreement: terms and draft",
    detail: "An undertaking not to deal with anyone else for a fixed period. It needs a fixed end date and consideration (a small payment is usual) to be binding. It does not oblige anyone to sell and cannot be registered. The remedy is wasted costs.",
    steps: [
      client("Request Agreed Terms", "Ask how long the agreement lasts, what is paid for it and what it permits", "Please confirm how long the agreement is to last, what is being paid for it, and anything that is to remain permitted, such as viewings. It does not oblige either side to proceed with the sale."),
      other("Send Draft Agreement", "Send the draft agreement", "We enclose the draft lock-out agreement. Please confirm that it is agreed, or send us your client's amendments."),
      by("Agreement Ends"),
      agreed("Upload Agreed Document"),
    ],
  },
  landlord_claim: {
    label: "Lease Claim (Acting For Landlord)", word: 'lease claim', deed: 'the new lease or transfer', deedFile: /lease|transfer|tr1/i, form: null, pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the leaseholder's solicitor",
    title: "Lease claim: counter-notice and terms",
    detail: "The landlord's counter-notice must be served by the date in the tenant's notice (at least two months after it). If it is missed, the tenant can have the lease on the terms claimed. Request title within 21 days of receiving the notice (the tenant then has 21 days to answer), and the deposit. Obtain a valuer's figure. Notify the landlord's lender and any superior landlord. The leaseholder registers the new lease.",
    steps: [
      client("Request Notice Today", "Request the notice and its envelope, the title, and whether a valuer has been instructed", "Please send us today the notice you received and its envelope, and confirm the date it arrived. There is a fixed deadline for a response, and missing it could result in a lease on the tenant's terms. Please also instruct a valuer, or ask us to recommend one."),
      did("Record Check Of Tenant's Notice", "Validity: Landlord, Lease, Price, Terms, Signature And Dates"),
      by("Title Request Due (21 Days From Notice)"),
      by("Counter-Notice Due"),
      other("Request Title And Deposit", "Request evidence of the leaseholder's title and payment of the deposit", "We act for the landlord. Please send us evidence of your client's title to the lease and pay the deposit required by the regulations."),
      did("Record Counter-Notice Served", "Date, Method And Proposals"),
      agreed("Upload Agreed Lease Or Transfer"),
    ],
  },
  tenants_first_refusal: {
    label: 'Right Of First Refusal Notices', word: 'first refusal process', deed: null, deedFile: /notice|section 5|s5/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other side's solicitor",
    title: "Right of first refusal: offer notices",
    detail: "A landlord selling a building of flats must normally first offer it to the qualifying tenants (Landlord and Tenant Act 1987 Part I). They have at least two months to accept, then at least two more to nominate a buyer. Selling without doing so is an offence, and the tenants can acquire the building from the buyer. For tenants: more than half must accept, and each step has a deadline.",
    steps: [
      client("Request List Of Flats", "Request every flat, its leaseholder, and the price and terms offered", "Please send us a list of every flat in the building, the leaseholder of each, and the price and terms of the sale."),
      did("Record Notices Served", "Recipients And Date"),
      by("Tenants' Acceptance Due"), by("Tenants' Nomination Of Buyer Due"),
      agreed("Upload Acceptance Or Proof Of No Acceptance"),
    ],
  },
  right_to_manage: {
    label: 'Right To Manage Claim', word: 'right to manage claim', deed: null, deedFile: /notice|rtm|articles/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: "Right to manage claim: notices and membership",
    detail: "The leaseholders form an RTM company with the prescribed articles, invite every qualifying tenant to join, and serve the claim once those owning at least half the flats are members. The landlord has at least a month to object by counter-notice, and the company takes over three months after that. Minor errors in the notices can defeat the claim. Check that the building qualifies.",
    steps: [
      client("Request List Of Flats", "Request every flat, its leaseholder and who wishes to join", "Please send us a list of every flat, the leaseholder of each, and who wishes to take part. At least half the flats must join."),
      did("Record Invitations Sent", "Date And Flats"),
      did("Record Claim Notice Served", "Date And Method"), by('Counter-Notice Due'), by("Last Day To Apply To Tribunal"), by("Company Takes Over"),
      other("Request Management Records", "Request the contracts, accounts and money held", "The RTM company is to take over management. Please send us the contracts, insurance and accounts, and details of the money held."),
      agreed("Upload Notice And Proof Of Service"),
    ],
  },
  collective_freehold: {
    label: "Collective Freehold Purchase", word: 'freehold claim', deed: 'the transfer (TR1)', deedFile: /tr1|transfer/i, form: 'AP1', pays: true, taxable: true, consent: false, other: 'seller_solicitor', otherWord: "the freeholder's solicitor",
    title: "Collective freehold claim: participation and notice",
    detail: "At least half the flats must take part, through a nominee purchaser, usually a company they own. Each signs a participation agreement first, covering who pays what and what happens if a participant withdraws. The notice fixes the valuation date. The landlord's counter-notice is due by the date stated. If terms are not agreed the tribunal application must be made within six months of the counter-notice. Extended leases follow.",
    steps: [
      client("Request Participants", "Request the list of participating flats, the valuation and who will own the company", "Please send us a list of the flats taking part and any valuation, and confirm who will own and run the company that buys the freehold. Each participant must first sign an agreement about costs."),
      did("Record Participation Agreement Signed", "Flats And Date"),
      did("Record Notice Of Claim Served", "Date And Method"),
      by('Counter-Notice Due'), by("Last Day To Apply To Tribunal"), by("Last Day To Apply To Court (Terms Agreed, Not Completed)"),
      other("Request Title And Draft Transfer", "Request evidence of title and the draft transfer", "The leaseholders are buying the freehold. Please send us evidence of your client's title and the draft transfer."),
      agreed("Upload Agreed Transfer"),
    ],
  },
  estate_setup: {
    label: "New Estate Set-Up", word: 'estate set-up', deed: null, deedFile: /plan|tp1|estate|transfer/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the lender's or council's solicitor",
    title: "Estate set-up: plot sales pack",
    detail: "Completed once, before the first sale: HM Land Registry approves the estate plan and the form of transfer or lease, so that every plot is registered in the same way. The pack contains the title, planning permission and its conditions, section 106 agreement, community infrastructure levy, roads and sewers with their bonds, warranty, consumer code and management company. The builder's lender agrees how each plot is released (DS3). Each plot is then a separate sale case.",
    steps: [
      client("Request Site Documents", "Request the title, planning, section 106, levy, roads, sewers, warranty and management documents", "We need one set of documents for the whole site before the plots are sold. Please send us the planning permission and conditions, the section 106 agreement, the levy notices and receipts, the road and sewer agreements and bonds and the warranty registration, and confirm who will run the management company."),
      did("Record Estate Plan Approval", 'HM Land Registry Reference And Date'),
      did("Record Approval Of Transfer Or Lease", 'HM Land Registry Reference And Date'),
      did("Record Management Company Set Up", 'Name, Number And Articles'),
      did("Record Planning Agreement And Levy Check", "Amount, Due Date And Payer"),
      write('lender', "Agree Release Of Plots", "Ask how each plot is released and the amount required", "Our client is selling the plots individually. Please confirm the amount you require for each, and that you will release each plot (DS3) on completion."),
      agreed("Upload Completed Pack"),
    ],
  },
  independent_advice: {
    label: 'Independent Legal Advice', word: 'independent advice', deed: null, deedFile: /certificate|advice|ila/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other solicitor", noTitle: true,
    title: "Independent legal advice: meeting and certificate",
    detail: "For a person giving up rights, guaranteeing a debt or making a gift. See them alone, in person or by live video if the lender accepts that, with the full documents first. Explain the document, the worst outcome and their right to refuse, and confirm the decision is their own. If the transaction is plainly against their interest, say so in writing and decide whether we can certify. Others will rely on our certificate.",
    steps: [
      other("Request Documents", "Request the document, the background, the figures and the form of certificate", "We have been asked to give independent legal advice to the person signing this document. Please send us the document, the facility letter or background with the figures, and the form of certificate you require."),
      client("Arrange Meeting Alone", "Request a time to meet the client alone, with identification", "Before you sign, we must meet you alone to explain the effect of the document. You do not have to sign it. Please confirm when you are available, and bring your passport or driving licence."),
      did("Record Advice Given Alone", "Date, Method And Client's Decision"),
      agreed("Upload Signed Certificate"),
    ],
  },
  tax_refund: {
    label: "Stamp Duty Refund Or Correction", word: 'tax refund', deed: null, deedFile: /sdlt|claim|refund|return/i, form: null, pays: false, taxable: false, consent: false, other: null, otherWord: '', noTitle: true,
    title: "Tax refund claim: evidence and deadline",
    detail: "Grounds: the higher rates where the old main home is sold within three years (claim within 12 months of that sale, or of the filing date if later); the 2% surcharge where a buyer became UK resident (within two years of completion); or an error in the return (an amendment within 12 months of the filing date, or overpayment relief for up to four years). Treat claims promoted by refund companies with caution. In Wales the claim is made to the Welsh Revenue Authority.",
    steps: [
      client("Request Return And Sale Documents", "Request the return, the receipt and the evidence the claim requires", "Please send us the Stamp Duty return and receipt for your purchase, and evidence that the refund is due: for a home you sold, its completion statement and proof that you lived there; for the non-resident surcharge, proof of the days you spent in the UK. The refund is paid to you."),
      by('Last Day To Claim'),
      did("Record Claim Submitted", 'Reference And Date'),
      agreed("Upload Refund Confirmation"),
    ],
  },
} as const satisfies Record<string, DeedJob>;

export type DeedJobId = keyof typeof DEED_JOBS;
export const DEED_JOB_IDS = Object.keys(DEED_JOBS) as DeedJobId[];
export const deedJob = (id: string | null | undefined): DeedJob | null => (id ? (DEED_JOBS as Record<string, DeedJob>)[id] ?? null : null);
/** The issue that carries the job's steps: closed when the document is agreed. */
/** As a heading: "The landlord's solicitor" is "Landlord's Solicitor", "the new lease" is "New Lease". */
export const asHeading = (x: string): string => x.replace(/^(the|your) /, '').replace(/(^|[\s(])(?!of |and |the |a )([a-z])/g, (_, p, c) => p + c.toUpperCase());
export const jobEvent = (id: DeedJobId): string => `job:${id}`;
export const jobSteps = (event: string | null | undefined): IssueStep[] | null => (event?.startsWith('job:') ? deedJob(event.slice(4))?.steps ?? null : null);

/** The job a firm's own words describe ("Lease extension, Flat 2"), or null. Words that also name a purchase are left alone. */
const JOB_WORDS: Array<[DeedJobId, RegExp]> = [
  ['lease_extension', /lease\s+(?:extension|renewal)|extension\s+of\s+(?:the\s+)?lease|extend(?:ing)?\s+(?:the\s+)?lease|section\s*42/i],
  ['lease_variation', /(?:deed\s+of\s+)?variation\s+of\s+(?:the\s+)?lease|lease\s+variation|deed\s+of\s+variation/i],
  ['estate_setup', /estate\s+set[\s-]?up|site\s+set[\s-]?up|plot\s+sales?\s+pack/i],
  ['staircasing', /stair\s?cas/i],
  ['collective_freehold', /collective/i],
  ['freehold_purchase', /enfranchis|freehold\s+reversion|(?:buy|buying)\s+the\s+freehold|share\s+of\s+(?:the\s+)?freehold\s+acquisition/i],
  ['assent', /\bassents?\b/i],
  ['right_to_manage', /right\s+to\s+manage|\brtm\b/i],
  ['tenants_first_refusal', /first\s+refusal/i],
  ['independent_advice', /independent\s+(?:legal\s+)?advice|\bila\b/i],
  ['tax_refund', /(?:sdlt|stamp\s+duty|ltt)\s+(?:refund|reclaim|claim)/i],
  ['adverse_possession', /adverse\s+possession|possessory/i],
  ['boundary_agreement', /boundary\s+(?:agreement|dispute)|determined\s+boundary/i],
  ['option_agreement', /\boption\s+agreement|\boverage\b/i],
  ['lockout_agreement', /\block-?out|exclusivity agreement/i],
  ['discharge', /discharge\s+of\s+(?:the\s+)?(?:mortgage|charge)/i],
  ['second_charge', /second\s+charge|further\s+charge/i],
  ['first_registration', /first\s+registration|voluntary\s+registration/i],
  ['trust_deed', /declaration\s+of\s+trust|deed\s+of\s+trust/i],
  ['severance', /severance|severing/i],
  ['easement', /deed\s+of\s+(?:easement|grant|release)|\beasement\b/i],
  ['transfer_of_part', /transfer\s+of\s+part/i],
  ['new_lease', /grant(?:ing)?\s+(?:of\s+)?(?:a\s+)?(?:new\s+)?lease/i],
];
export function deedJobIn(text: string): DeedJobId | null {
  if (/\bpurchase\b|\bsale\b|re-?mortgage|transfer\s+of\s+equity/i.test(text)) return null;
  return JOB_WORDS.find(([, re]) => re.test(text))?.[0] ?? null;
}
