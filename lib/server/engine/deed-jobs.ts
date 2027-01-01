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
const did = (label: string, field: string): IssueStep => ({ id: `done:${slug(label)}`, kind: 'action', label, icon: 'check', command: 'update_issue', args: { issueId: '$issue', status: '$status' }, fields: [{ key: 'note', label: field, type: 'note', required: true }] });
/** A date the notice, the lease or the law fixes: typed from the document, watched until it is dealt with. */
const by = (label: string): IssueStep => ({ id: `deadline:${slug(label)}`, kind: 'action', label, icon: 'calendar', command: 'update_issue', args: { issueId: '$issue', status: '$status', dateLabel: label }, fields: [{ key: 'resolveBy', label: 'Date', type: 'date', required: true }, { key: 'note', label: 'Note', type: 'note' }] });
const agreed = (label: string): IssueStep => ({ id: 'out:evidence_provided:agreed', kind: 'outcome', label, icon: 'doc', resolution: 'evidence_provided' });

export const DEED_JOBS = {
  lease_extension: {
    label: 'Lease Extension', word: 'lease extension', deed: 'the new lease', deedFile: /lease|surrender|extension/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: 'Agree the lease extension',
    detail: 'Either by the statutory route (Leasehold Reform, Housing and Urban Development Act 1993 s.42 notice, with the landlord\'s counter-notice and a tribunal to fall back on) or by agreement, where nothing is guaranteed until it is signed. Check the term and ground rent the law gives on the day the notice is served, and that the other terms do not change for the worse. The landlord\'s own lender must consent, and any superior landlord must join in or be bound. A lender on the flat has to agree, because the old lease is surrendered. The notice goes to the competent landlord (the first one up the chain with a long enough lease) with a copy to every other landlord. Register it against the landlord\'s title, so a buyer of the freehold is bound. The landlord has at least two months to answer, can ask for title within 21 days and for a deposit (10% of the price offered, or £250 if more). If terms are not agreed, apply to the tribunal between two and six months after the counter-notice: miss it and the claim ends.',
    steps: [
      client('Ask How They Want To Proceed', 'Explain the statutory and the agreed route, ask for a valuation and any offer from the landlord', 'You can extend by a formal notice, which fixes the process and gives you a tribunal if the price is not agreed, or by agreement with the landlord, which is quicker but not guaranteed. Please send us any offer you have had and the valuation if you have one, and tell us which route you prefer.'),
      did('Competent Landlord Found', 'Who, And Every Other Landlord To Copy In'),
      did('Notice Of Claim Served', 'Date And How It Was Served'),
      did('Notice Registered On The Landlord\'s Title', 'Agreed Or Unilateral Notice, And The Date'),
      by('Answer The Landlord\'s Request For Title By'), did('Deposit Paid To The Landlord', 'Amount And Date'),
      by('Counter-Notice Due'),
      other('Negotiate The Price', 'Put the client\'s figure to the landlord with the valuer\'s reasons', 'We have your client\'s counter-notice. Our client\'s valuer puts the price lower. Please ask your client\'s valuer to speak to ours, and confirm whether the other terms are agreed.'),
      by('Last Day To Apply To The Tribunal'), did('Applied To The Tribunal', 'Reference And Date'), by('Last Day To Complete Or Ask The Court'),
      did('Terms Agreed', 'Premium, Term And Ground Rent'),
      other('Ask For The Draft Lease', 'Ask the landlord\'s solicitor for the draft lease, their client\'s title and their lender\'s consent', 'Please send us the draft lease, evidence of your client\'s title, and confirmation that your client\'s lender and any superior landlord consent to it.'),
      agreed('Upload The Agreed Lease'),
    ],
  },
  lease_variation: {
    label: 'Deed Of Variation Of A Lease', word: 'deed of variation', deed: 'the deed of variation', deedFile: /variation|deed/i, form: 'AP1', pays: true, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: 'Agree the deed of variation',
    detail: 'Say exactly which clause changes and to what. Changing the term or adding land to the lease is a surrender and a new lease in law, not a variation: use a lease extension. The landlord\'s lender, and the client\'s, must consent. Where every lease in the building has the same fault, all of them may need varying (Landlord and Tenant Act 1987 Part IV).',
    steps: [
      other('Send The Draft Deed', 'Send the landlord\'s solicitor the draft deed of variation and ask for their costs and their lender\'s consent', 'Our client needs the lease varied, and we enclose the draft deed. Please confirm it is agreed, what your client\'s costs will be, and that their lender consents.'),
      client('Explain The Change And The Cost', 'Explain what the deed changes, why it is needed and who pays', 'Your lease needs a change, which is made by a deed between you and your landlord. We have asked what the landlord will charge and will tell you before you are committed to anything.'),
      agreed('Upload The Agreed Deed'),
    ],
  },
  staircasing: {
    label: 'Staircasing To 100%', word: 'staircasing', deed: 'the memorandum of staircasing', deedFile: /staircas|memorandum|transfer|tr1/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the housing provider's solicitor",
    title: 'Agree the further share',
    detail: 'The price is a share of the market value on a valuation that lasts only a few months (the lease says how long): complete inside it. Buying the last share usually ends the shared ownership terms, and for a house the freehold is transferred. Tax: if the client chose to pay on the full value when they first bought, later shares are tax-free, though being given the freehold still needs a return. If not, there is no tax or return until the share passes 80%: that purchase and every later one needs a return.',
    steps: [
      client('Ask For The Valuation And The Money', 'Ask for the valuation, the share they want to buy and how it is funded', 'Please send us the valuation, tell us what share you want to buy, and let us know whether the money is from savings or a mortgage. The valuation only lasts a few months, so we will work to its date.'),
      other('Ask For The Memorandum', 'Ask the housing provider\'s solicitor for the draft memorandum or transfer, the figure and the rent after it', 'Our client is buying a further share. Please send us the draft memorandum or transfer, the amount payable, the rent from completion, and the date the valuation expires.'),
      by('Valuation Runs Out'),
      did('First Purchase Return Found', 'Whether They Chose To Pay Tax On The Full Value, And The Share They Will Own'),
      did('New Rent Agreed', 'Yearly Figure, And From What Date'),
      agreed('Upload The Agreed Document'),
    ],
  },  staircasing_part: {
    label: 'Staircasing (Not The Last Share)', word: 'staircasing', deed: 'the memorandum of staircasing', deedFile: /staircas|memorandum/i, form: null, pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the housing provider's solicitor",
    title: 'Agree the further share',
    detail: 'The price is a share of the market value on a valuation that lasts only a few months (the lease says how long): complete inside it. The lease carries on and the rent goes down. A memorandum is usually only kept with the lease: HM Land Registry does not need it unless the lease itself is changed. Give the provider and the lender any notice they ask for. Tax: if the client chose to pay on the full value when they first bought, later shares are tax-free, though being given the freehold still needs a return. If not, there is no tax or return until the share passes 80%: that purchase and every later one needs a return.',
    steps: [
      client('Ask For The Valuation And The Money', 'Ask for the valuation, the share they want to buy and how it is funded', 'Please send us the valuation, tell us what share you want to buy, and let us know whether the money is from savings or a mortgage. The valuation only lasts a few months, so we will work to its date.'),
      other('Ask For The Memorandum', 'Ask the housing provider\'s solicitor for the draft memorandum, the figure and the rent after it', 'Our client is buying a further share. Please send us the draft memorandum, the amount payable, the rent from completion, and the date the valuation expires.'),
      by('Valuation Runs Out'),
      did('First Purchase Return Found', 'Whether They Chose To Pay Tax On The Full Value, And The Share They Will Own'),
      did('New Rent Agreed', 'Yearly Figure, And From What Date'),
      agreed('Upload The Agreed Document'),
    ],
  },
  freehold_purchase: {
    label: 'Buying The Freehold', word: 'freehold purchase', deed: 'the transfer (TR1)', deedFile: /tr1|tp1|transfer/i, form: 'AP1', pays: true, taxable: true, consent: false, other: 'seller_solicitor', otherWord: "the freeholder's solicitor",
    title: 'Agree the freehold purchase',
    detail: 'A house under the Leasehold Reform Act 1967, a building by its leaseholders together under the 1993 Act, or by agreement. Where flats are involved, the landlord must first offer the freehold to the tenants if they sell to anyone else (Landlord and Tenant Act 1987 Part I). Check rentcharges, rights and covenants that come with the freehold, and whether the lease is to be merged: a mortgage on the lease has to be dealt with first. A house: the leaseholder qualifies with a lease of the whole house granted for more than 21 years (two years\' ownership is no longer needed), serves a notice of claim, and the landlord has two months to answer. The price is worked out on one of two bases, depending on the house\'s value and the lease: a valuer says which. If it is not agreed the tribunal fixes it.',
    steps: [
      other('Ask For The Title And Draft Transfer', 'Ask the freeholder\'s solicitor for the title, the draft transfer and any restriction or charge to be released', 'Our client is buying the freehold. Please send us evidence of your client\'s title, the draft transfer, and confirmation that any charge over it will be released on completion.'),
      client('Advise On What They Are Buying', 'Explain what owning the freehold changes, the price and the costs', 'We are checking the freehold title and what comes with it. We will tell you about any duties, rights or charges you would take on, and the total cost, before you sign.'),
      did('Client Qualifies', 'Lease, Term And Whole House'), did('Valuer\'s Figure And Basis', 'Amount, And Which Basis Applies'),
      did('Notice Of Claim Served', 'Date And How It Was Served'), did('Notice Registered On The Landlord\'s Title', 'Date And Reference'), by('Landlord Must Answer By'), did('Applied To The Tribunal', 'Reference And Date'),
      agreed('Upload The Agreed Transfer'),
    ],
  },
  assent: {
    label: 'Assent To A Beneficiary', word: 'assent', deed: 'the assent (AS1)', deedFile: /as1|assent/i, form: 'AP1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Prepare the assent',
    detail: 'The personal representatives pass the property to the person entitled under the will or on intestacy. It needs the grant of probate or letters of administration, every proving executor or administrator to sign, and the estate\'s debts and inheritance tax dealt with first. A mortgage stays on the property unless it is paid off. Joint beneficiaries must say how they hold. No tax return is needed when nothing is paid for it.',
    steps: [
      client('Ask For The Grant And The Will', 'Ask for the grant, the will, and who is to receive the property and how they will hold it', 'Please send us the grant of probate or letters of administration, a copy of the will if there is one, and the full names and addresses of everyone who is to own the property. If there is more than one, tell us whether they will own it jointly or in shares.'),
      did('Grant On File And Debts Cleared', 'Date Of The Grant, And Who Confirmed The Debts And Tax'),
      agreed('Upload The Agreed Assent'),
    ],
  },
  first_registration: {
    label: 'First Registration', word: 'first registration', deed: null, deedFile: /fr1|epitome|conveyance/i, form: 'FR1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Put the title together for first registration',
    detail: 'The application needs form FR1 with a list of documents (DL), the original deeds, a good root of title at least 15 years old and every link since, land charges searches against each owner, and a plan good enough to map. Missing deeds need a statement of truth and may lead to possessory title. Registering voluntarily costs less than a compulsory first registration.',
    steps: [
      client('Ask For The Original Deeds', 'Ask where the deeds are and for anything that proves ownership and boundaries', 'Please send us the original deeds and anything else you have about the ownership of the property and its boundaries. Use tracked delivery: they cannot be replaced. If you do not have them, tell us who last held them.'),
      did('Root Of Title And Searches Done', 'The Root Deed And The Names Searched'),
      agreed('Upload The Epitome Of Title'),
    ],
  },
  trust_deed: {
    label: 'Declaration Of Trust', word: 'declaration of trust', deed: 'the declaration of trust', deedFile: /trust/i, form: 'RX1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Agree the shares and the declaration of trust',
    detail: 'The owners record who owns what share, who pays what, and what happens on a sale, a separation or a death. Their interests may conflict: say so, and suggest separate advice where the shares are unequal or one is giving something up. If they hold as joint tenants now, the deed also severs the joint tenancy. Protect it with a Form A restriction. Suggest they look at their wills.',
    steps: [
      client('Ask What They Have Agreed', 'Ask for the shares, the contributions, who pays what, and what happens on a sale or separation', 'Please tell us what each of you has put in, the share each of you is to own, who pays the mortgage and the bills, and what should happen if one of you wants to sell. You may each want your own advice, because this decides who owns what.'),
      agreed('Upload The Agreed Declaration'),
    ],
  },
  severance: {
    label: 'Severing A Joint Tenancy', word: 'severance of the joint tenancy', deed: null, deedFile: /sever/i, form: 'SEV', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Serve the notice of severance',
    detail: 'One owner can do this without the others\' agreement, by written notice to each of them (Law of Property Act 1925 s.36(2)). The shares are then equal unless they agree otherwise. Keep proof of service: HM Land Registry needs it, with form SEV, to enter the Form A restriction. The client\'s share now passes under their will, so they need one.',
    steps: [
      client('Explain What It Does', 'Explain that the share will pass under their will, that it cannot be undone alone, and ask for the other owners\' addresses', 'Severing means your share of the property passes under your will instead of going automatically to the other owner, and theirs no longer comes to you. Please confirm you want to go ahead, and give us the address of each other owner so that we can serve the notice. You should also make or update your will.'),
      agreed('Upload The Notice And Proof Of Service'),
    ],
  },
  easement: {
    label: 'Granting Or Releasing A Right', word: 'deed of easement', deed: 'the deed of easement', deedFile: /easement|grant|release|deed/i, form: 'AP1', pays: true, taxable: true, consent: true, other: 'seller_solicitor', otherWord: "the neighbour's solicitor",
    title: 'Agree the right and the deed',
    detail: 'The deed must say who benefits, over which land (with a plan), for what use, and who pays for upkeep. It only works fully once registered against both titles. Lenders on both properties must consent. The same form of deed releases a right or a restrictive covenant.',
    steps: [
      other('Send The Draft Deed And Plan', 'Send the neighbour\'s solicitor the draft deed and plan and ask for their lender\'s consent', 'We enclose the draft deed and plan. Please confirm they are agreed and that any lender on your client\'s property consents.'),
      client('Check The Plan With The Client', 'Ask the client to check the route, the use and the upkeep on the plan', 'Please check the plan carefully: the land it covers, what the right can be used for, and who pays for upkeep. It binds everyone who owns the property after you.'),
      agreed('Upload The Agreed Deed'),
    ],
  },
  transfer_of_part: {
    label: 'Transfer Or Gift Of Part', word: 'transfer of part', deed: 'the transfer of part (TP1)', deedFile: /tp1|transfer|part/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: 'Agree the plan and the transfer of part',
    detail: 'For land passed on without a sale: a strip to a neighbour, or part of a garden to family. The plan must meet HM Land Registry\'s rules. Say what rights each part keeps over the other and which covenants bind them. A lender must release the part (form DS3). A gift can be a disposal for Capital Gains Tax at market value. Where a price is paid, open it as a sale instead.',
    steps: [
      client('Ask For The Plan', 'Ask for a plan that meets Land Registry rules, and why the land is being passed on', 'Please send us a plan of the land to be transferred, drawn to scale and showing it within the whole property. Tell us who is receiving it, whether anything is being paid, and what access or services cross it.'),
      other('Send The Draft Transfer', 'Send the other side the draft TP1 and plan', 'We enclose the draft transfer and plan. Please confirm they are agreed, and that your client has had advice on the rights and covenants.'),
      agreed('Upload The Agreed Transfer And Plan'),
    ],
  },
  new_lease: {
    label: 'Granting A New Lease', word: 'new lease', deed: 'the lease', deedFile: /lease/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the tenant's solicitor",
    title: 'Agree the new lease',
    detail: 'The client is the landlord. A lease over seven years must be registered and must start with the prescribed clauses, with a plan. A new long residential lease can only reserve a peppercorn rent (Leasehold Reform (Ground Rent) Act 2022), with a few exceptions. The client\'s lender must consent, and an offer to existing tenants may be needed first.',
    steps: [
      client('Ask For The Terms', 'Ask for the terms, the plan, and who repairs and insures', 'Please tell us who the tenant is, how long the lease is for, what they pay, who repairs and insures, and send us a plan of what they are getting.'),
      other('Send The Draft Lease', 'Send the tenant\'s solicitor the draft lease', 'We act for the landlord and enclose the draft lease and plan. Please let us have your client\'s approval or amendments.'),
      agreed('Upload The Agreed Lease'),
    ],
  },
  restriction: {
    label: 'Entering Or Removing A Restriction Or Notice', word: 'application to change the register', deed: null, deedFile: /rx1|rx3|rx4|un1|un4|an1|cn1/i, form: 'RX1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Settle what the register should say',
    detail: 'Entering a restriction (RX1), cancelling one (RX3) or withdrawing one (RX4); entering or removing a notice (AN1, UN1, UN4, CN1). Show the interest that supports it: a restriction needs a sufficient interest, and applying for one without reasonable cause can mean paying the other side\'s loss.',
    steps: [
      client('Ask For The Evidence', 'Ask for the document that gives the right, or shows it has ended', 'Please send us the document that gives you this right, or shows that it has come to an end. HM Land Registry will need to see it.'),
      agreed('Upload The Evidence'),
    ],
  },
  register_update: {
    label: 'Updating The Register', word: 'update to the register', deed: null, deedFile: /dj?p|certificate|ap1/i, form: 'AP1 or DJP', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Get the evidence for the change',
    detail: 'A joint owner has died (form DJP with the death certificate or the grant), a name has changed (AP1 with the marriage certificate, decree or deed poll), or an address for service is out of date (COG1). If the owners held as tenants in common, the survivor cannot sell alone: a second trustee must be appointed.',
    steps: [
      client('Ask For The Certificate', 'Ask for the official copy of the certificate or deed that proves the change', 'Please send us an official copy of the death certificate, marriage certificate, decree or deed poll that shows the change. We will return it.'),
      agreed('Upload The Certificate'),
    ],
  },
  boundary_agreement: {
    label: 'Boundary Agreement Or Determined Boundary', word: 'boundary agreement', deed: 'the boundary agreement', deedFile: /boundary|agreement|db/i, form: 'AP1 or DB', pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the neighbour's solicitor",
    title: 'Agree the boundary',
    detail: 'Either a written agreement noted on both titles (AP1), or the exact line fixed by HM Land Registry (form DB). A determined boundary needs a plan accurate to 10mm, best certified by a surveyor, with lettered points, signed by the neighbour or backed by evidence. One that means to move land from one title to the other, beyond a trivial strip, needs a transfer.',
    steps: [
      client('Ask For The History', 'Ask for photographs, old plans, any letters with the neighbour, and what line they say is right', 'Please send us any photographs, old plans and letters about the boundary, and mark on a plan the line you believe is right. Please do not move any fence until it is settled.'),
      did('Surveyor\'s Plan Received', 'The Surveyor And The Date'),
      other('Send The Draft Agreement', 'Send the neighbour\'s solicitor the draft agreement and plan', 'We enclose the draft boundary agreement and plan. Please confirm they are agreed, or send us your client\'s changes.'),
      agreed('Upload The Agreed Document And Plan'),
    ],
  },
  adverse_possession: {
    label: 'Claiming Land By Long Use', word: 'claim to the land', deed: null, deedFile: /adv1|st1|statement/i, form: 'ADV1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Put the claim together',
    detail: 'Registered land: ten years\' possession, form ADV1 with a statement of truth (ST1) and a plan. HM Land Registry tells the owner, who has 65 working days to object or serve counter-notice (form NAP); if they do, the claim normally fails unless one of three narrow exceptions applies, such as a reasonable mistake about the boundary. A claimant refused but still there two years later can apply again. Unregistered land: twelve years, and first registration (FR1). Warn the client the application alerts the owner.',
    steps: [
      client('Ask How The Land Has Been Used', 'Ask since when, how it was fenced, who else used it, and explain the owner will be told', 'Please tell us when you began using the land, how it was fenced or kept, and whether anyone else used it or gave you permission. Please send dated photographs. You should know that HM Land Registry will tell the owner about your claim, and they can object.'),
      did('Who Owns It Is Known', 'Title Number, Or Unregistered'),
      agreed('Upload The Signed Statement And Plan'),
    ],
  },
  discharge: {
    label: 'Removing A Paid-Off Mortgage', word: 'removal of the mortgage', deed: null, deedFile: /ds1|discharge|receipt/i, form: 'AP1 with DS1', pays: false, taxable: false, consent: false, other: null, otherWord: '',
    title: 'Get the discharge',
    detail: 'The lender sends its discharge electronically, or signs form DS1 which we lodge with an AP1. Where the lender has merged, ask the firm that now holds its records. Where it no longer exists, HM Land Registry will consider proof that the debt was paid.',
    steps: [
      client('Ask For Proof It Was Paid', 'Ask for the closing statement or letter and the account number', 'Please send us any letter or statement that shows the mortgage was paid off, with the account number.'),
      write('lender', 'Ask For The Discharge', 'Ask the lender for the discharge', 'Our client has repaid this mortgage but it still shows on the title. Please send the discharge to HM Land Registry electronically, or send us a signed DS1.'),
      agreed('Upload The DS1 Or Confirmation'),
    ],
  },
  second_charge: {
    label: 'Adding A Second Or Private Charge', word: 'new charge', deed: 'the legal charge', deedFile: /charge|mortgage|ch1/i, form: 'AP1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the new lender's solicitor",
    title: 'Agree the new charge',
    detail: 'The first lender must consent and is usually given notice so its place is protected. Check the rate, the term and what happens on default. Anyone charging their home for someone else\'s debt, and every adult living there, needs independent advice. A private lender may need to be regulated.',
    steps: [
      client('Explain What They Are Signing', 'Explain the home is at risk, the rate and the term, and who needs separate advice', 'You are offering your home as security for this loan. If it is not repaid, the home could be sold. Please tell us what the money is for and who else lives there, as they may need their own advice.'),
      other('Ask For The Loan Papers', 'Ask for the loan agreement, the draft charge and proof the lender is authorised', 'Please send us the loan agreement, the draft legal charge, and confirmation of your client\'s authorisation if it is needed.'),
      agreed('Upload The Agreed Charge'),
    ],
  },
  option_agreement: {
    label: 'Option Or Overage Agreement', word: 'agreement', deed: 'the agreement', deedFile: /option|overage|agreement/i, form: 'AN1 or RX1', pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: 'Agree the terms',
    detail: 'An option or overage only binds a later owner if it is protected on the register (a notice for an option, normally a restriction and a charge for overage). Be exact about the trigger, the price or formula, the period, and who pays. An option for development must be reported to HM Land Registry within 60 days from 6 April 2027 (one granted from 8 June 2026 to 5 April 2027, by 6 October 2027), or a notice for it will be refused. Overage, and a right that cannot last 18 months, is exempt (practice guide 84). Tax may be due on the option fee.',
    steps: [
      client('Ask For The Terms', 'Ask for the land, the trigger, the price or formula, the period and any fee', 'Please tell us exactly what has been agreed: which land, what has to happen, the price or how it is worked out, how long it lasts, and any fee.'),
      other('Send The Draft Agreement', 'Send the other side the draft agreement and plan', 'We enclose the draft agreement and plan. Please confirm they are agreed, or send us your client\'s changes.'),
      did('Checked Whether It Must Be Reported', 'Kind, Length, And Any Exemption'), by('Report It To HM Land Registry By (60 Days)'), did('Reported', 'Reference And Date'), by('The Option Or Right Runs Out On'),
      agreed('Upload The Agreed Document'),
    ],
  },
  lockout_agreement: {
    label: 'Lock-Out Agreement', word: 'lock-out agreement', deed: null, deedFile: /lock|exclusiv|agreement/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other party's solicitor",
    title: 'Agree the lock-out',
    detail: 'A promise not to deal with anyone else for a fixed time. It needs a fixed end date and something given in return (a small payment is usual), or it does not bind. It does not oblige anyone to sell, and cannot be registered: the remedy is the costs wasted.',
    steps: [
      client('Ask For The Terms', 'Ask how long it lasts, what is paid for it and what it allows', 'Please tell us how long the agreement is to last, what is being paid for it, and anything that should still be allowed, such as viewings. It does not force either side to go ahead.'),
      other('Send The Draft Agreement', 'Send the other side the draft agreement', 'We enclose the draft lock-out agreement. Please confirm it is agreed, or send us your client\'s changes.'),
      by('It Ends On'),
      agreed('Upload The Agreed Document'),
    ],
  },
  landlord_claim: {
    label: 'Acting For The Landlord On A Lease Claim', word: 'lease claim', deed: 'the new lease or transfer', deedFile: /lease|transfer|tr1/i, form: null, pays: false, taxable: false, consent: true, other: 'seller_solicitor', otherWord: "the leaseholder's solicitor",
    title: 'Answer the claim in time',
    detail: 'The landlord\'s counter-notice must be served by the date in the tenant\'s notice (at least two months after it). Miss it, and the tenant can have the lease on the terms they asked for. Title must be asked for within 21 days of receiving the notice, and the tenant then has 21 days to answer; ask for the deposit too. Take a valuer\'s figure. The landlord\'s own lender and any superior landlord must be told. The leaseholder registers the new lease.',
    steps: [
      client('Ask For The Notice Today', 'Ask for the notice and its envelope, the title, and whether a valuer has been instructed', 'Please send us the notice you received, with the date it arrived, today. There is a fixed date to answer it and missing it could be expensive. Please also instruct a valuer, or tell us if you would like a name.'),
      did('Tenant\'s Notice Checked', 'Valid Or Not: Right Landlord, Right Lease, Price, Terms, Signature And Dates'),
      by('Ask For Title By (21 Days From The Notice)'),
      by('Counter-Notice Must Be Served By'),
      other('Ask For Title And Deposit', 'Ask the leaseholder\'s solicitor to prove their client\'s title and pay the deposit', 'We act for the landlord. Please prove your client\'s title to the lease and pay the deposit the regulations require.'),
      did('Counter-Notice Served', 'Date, How, And What It Proposes'),
      agreed('Upload The Agreed Lease Or Transfer'),
    ],
  },
  tenants_first_refusal: {
    label: 'Right Of First Refusal Notices', word: 'first refusal process', deed: null, deedFile: /notice|section 5|s5/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other side's solicitor",
    title: 'Serve and run the offer notices',
    detail: 'A landlord selling a building of flats must normally first offer it to the qualifying tenants (Landlord and Tenant Act 1987 Part I). They have at least two months to accept, then at least two more to name who will buy. Selling without doing so is an offence and the tenants can take the building from the buyer. For tenants: more than half must accept, and each step has its date.',
    steps: [
      client('Ask For The List Of Flats', 'Ask for every flat, its leaseholder, the price and terms offered', 'Please send us a list of every flat in the building, who holds each lease, and the price and terms of the sale.'),
      did('Notices Served', 'On Whom, And The Date'),
      by('Tenants Must Accept By'), by('Tenants Must Name A Buyer By'),
      agreed('Upload The Acceptance Or Proof Of No Acceptance'),
    ],
  },
  right_to_manage: {
    label: 'Right To Manage Claim', word: 'right to manage claim', deed: null, deedFile: /notice|rtm|articles/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the landlord's solicitor",
    title: 'Run the claim',
    detail: 'The leaseholders form an RTM company with the set articles, invite every qualifying tenant to join, and serve the claim once those owning at least half the flats are members. The landlord has at least a month to object by counter-notice, and the company takes over three months after that. Small mistakes in the notices can defeat the claim. Check the building qualifies.',
    steps: [
      client('Ask For The List Of Flats', 'Ask for every flat, its leaseholder and who wants to join', 'Please send us a list of every flat, who holds each lease, and who wants to take part. At least half the flats must join.'),
      did('Invitations Sent', 'Date, And To Which Flats'),
      did('Claim Notice Served', 'Date And How It Was Served'), by('Counter-Notice Due'), by('Last Day To Apply To The Tribunal'), by('The Company Takes Over On'),
      other('Ask For The Management Records', 'Ask the landlord\'s solicitor for the contracts, accounts and money held', 'The company is to take over management. Please send the contracts, insurance, accounts and details of the money held.'),
      agreed('Upload The Notice And Proof Of Service'),
    ],
  },
  collective_freehold: {
    label: 'Leaseholders Buying Their Building', word: 'freehold claim', deed: 'the transfer (TR1)', deedFile: /tr1|transfer/i, form: 'AP1', pays: true, taxable: true, consent: false, other: 'seller_solicitor', otherWord: "the freeholder's solicitor",
    title: 'Run the collective claim',
    detail: 'At least half the flats must take part, through a nominee purchaser, usually a company they own. Each signs a participation agreement first: who pays what, and what happens if someone drops out. The notice fixes the valuation date; the landlord\'s counter-notice is due by its date, and if terms are not agreed the tribunal must be asked within six months of the counter-notice. Extended leases to follow.',
    steps: [
      client('Ask Who Is Taking Part', 'Ask for the list of flats taking part, the valuation and who will own the company', 'Please send us a list of the flats taking part, the valuation if you have one, and tell us who will run the company that buys the freehold. Everyone will need to sign an agreement about costs first.'),
      did('Participation Agreement Signed', 'By Which Flats, And The Date'),
      did('Notice Of Claim Served', 'Date And How It Was Served'),
      by('Counter-Notice Due'), by('Last Day To Apply To The Tribunal'), by('Last Day To Ask The Court If Terms Are Agreed But Not Completed'),
      other('Ask For The Title And Draft Transfer', 'Ask for evidence of title and the draft transfer', 'The leaseholders are buying the freehold. Please send evidence of your client\'s title and the draft transfer.'),
      agreed('Upload The Agreed Transfer'),
    ],
  },
  estate_setup: {
    label: 'Setting Up A New Estate', word: 'estate set-up', deed: null, deedFile: /plan|tp1|estate|transfer/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the lender's or council's solicitor",
    title: 'One set of papers for every plot',
    detail: 'Done once, before the first sale: HM Land Registry approves the estate plan and the form of transfer or lease, so every plot is registered the same way. The pack holds the title, planning permission and its conditions, section 106 agreement, community infrastructure levy, roads and sewers with their bonds, warranty, consumer code and management company. The builder\'s lender agrees how each plot is released (DS3). Each plot is then its own sale case.',
    steps: [
      client('Ask For The Site Papers', 'Ask for the title, planning, section 106, levy, roads, sewers, warranty and management papers', 'To sell the plots we need one pack for the whole site. Please send us the planning permission and conditions, the section 106 agreement, the levy notices and receipts, the road and sewer agreements and bonds, the warranty registration, and who will run the management company.'),
      did('Estate Plan Approved', 'HM Land Registry Reference And Date'),
      did('Form Of Transfer Or Lease Approved', 'HM Land Registry Reference And Date'),
      did('Management Company Ready', 'Name, Number And Articles'),
      did('Planning Agreement And Levy', 'What Is Due, When, And Who Pays'),
      write('lender', 'Agree The Release Of Each Plot', 'Ask the lender how each plot is released and for how much', 'Our client is selling the plots one by one. Please confirm the sum you need for each and that you will release each plot (DS3) on completion.'),
      agreed('Upload The Finished Pack'),
    ],
  },
  independent_advice: {
    label: 'Independent Legal Advice', word: 'independent advice', deed: null, deedFile: /certificate|advice|ila/i, form: null, pays: false, taxable: false, consent: false, other: 'seller_solicitor', otherWord: "the other solicitor", noTitle: true,
    title: 'Advise and certify',
    detail: 'For someone giving up rights, guaranteeing a debt or making a gift. See them alone, in person or by live video if the lender accepts that. Have the full papers first. Explain the document, the worst that could happen, that they can say no, and check it is their own choice. If the deal is plainly against their interest, say so in writing and decide whether we can certify at all. Our certificate is relied on.',
    steps: [
      other('Ask For The Papers', 'Ask for the document, the background, the figures and the form of certificate', 'We have been asked to give independent advice to the person signing this document. Please send us the document to be signed, the facility letter or background with the figures, and the certificate you need.'),
      client('Arrange To See Them Alone', 'Ask for a time to meet alone, with identification', 'Before you sign we need to meet you on your own to explain what the document means. Please tell us when you are free and bring your passport or driving licence. You do not have to sign it.'),
      did('Advice Given Alone', 'Date, How, And What They Decided'),
      agreed('Upload The Signed Certificate'),
    ],
  },
  tax_refund: {
    label: 'Stamp Duty Refund Or Correction', word: 'tax refund', deed: null, deedFile: /sdlt|claim|refund|return/i, form: null, pays: false, taxable: false, consent: false, other: null, otherWord: '', noTitle: true,
    title: 'Make the claim in time',
    detail: 'The higher rates after the old main home is sold within three years (claim within 12 months of that sale, or of the filing date if later), the 2% surcharge where a buyer became UK resident (within two years of completion), or a mistake in the return (an amendment within 12 months of the filing date, overpayment relief for up to four years). Be wary of claims sold by refund companies. In Wales the claim goes to the Welsh Revenue Authority.',
    steps: [
      client('Ask For The Return And The Sale Papers', 'Ask for the return, the receipt, and the proof the claim needs', 'Please send us the Stamp Duty return and receipt for your purchase, and what shows you are owed the refund: for a home you sold, its completion statement and proof you lived there; for the non-resident charge, proof of the days you spent in the UK. The refund is paid to you.'),
      by('Last Day To Claim'),
      did('Claim Sent', 'Reference And Date'),
      agreed('Upload The Refund Confirmation'),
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
