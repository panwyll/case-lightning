/**
 * Case shapes: the ways a transaction of a given type differs from the plain one, chosen at
 * enrolment. A shape is not a new transaction type (the spine, the sub-flows and the gates
 * are the type's); it adds what the shape needs — an issue that holds the gate it threatens,
 * a source of funds, a policy switch — so the case carries its own checklist from day one.
 */
import type { Side } from './transactions';
import type { IssueGate, IssueKind } from './issues';

export const CASE_SHAPES = ['company_buyer', 'buy_to_let', 'new_build', 'auction', 'lifetime_isa', 'help_to_buy_isa', 'second_charge', 'shared_ownership', 'unrepresented_counterparty', 'court_order_transfer', 'right_to_buy', 'flying_freehold', 'commonhold', 'equity_loan_redemption', 'overseas_entity', 'client_abroad', 'minor_party', 'attorney_benefits', 'deputy', 'trust_client', 'charity', 'vulnerable_client', 'introducer_fee', 'related_party', 'undervalue', 'separating_owners', 'shared_ownership_sale', 'share_of_freehold', 'repossession', 'park_home', 'discount_sale', 'retirement', 'islamic_finance', 'guarantor', 'family_assist', 'bridging', 'hmo', 'holiday_let'] as const;
export type CaseShape = (typeof CASE_SHAPES)[number];

export type FundsRole = 'lender' | 'client' | 'buyer_solicitor' | 'incoming_owner' | 'isa_provider';

export interface ShapeSpec {
  id: CaseShape;
  label: string;
  /** Which sides it applies to. */
  sides: Side[];
  /** What it changes, for the map and the enrolment form. */
  summary: string;
  /** The issue raised at enrolment: the shape's own checklist, holding the gate it threatens until a person resolves it. */
  issue: { kind: IssueKind; title: string; detail: string; gate: IssueGate };
  /** An extra source of completion money. */
  fundsFrom?: FundsRole;
  /** The client's recorded authority to exchange does not apply (the hammer is the exchange). */
  skipExchangeAuthority?: boolean;
  /** A charge the shape always brings to redeem (charges.ts): added to the case's charges at enrolment. */
  charge?: string;
  /** How the ID/AML sub-flow reads under this shape. */
  idCheckLabel?: string;
}

export const SHAPE_SPEC: Record<CaseShape, ShapeSpec> = {
  company_buyer: {
    id: 'company_buyer', label: 'Company Buyer', sides: ['buyer'],
    summary: "The buyer is a company: Companies House check, identity of every director and person with significant control, authority to buy, and the company's source of funds.",
    issue: { kind: 'company_buyer_checks', title: "Company buyer: Companies House, directors, PSCs, authority and funds", detail: "Verify the company at Companies House (active, registered office, filing history). Identify every director and person with significant control as an individual client. Obtain the board minute or resolution authorising the purchase and the signatories. Evidence the company's source of funds: accounts, bank statements, any intercompany or director loan. A lender to a company usually requires a debenture or personal guarantees.", gate: 'exchange' },
    idCheckLabel: 'ID/AML (company, directors and PSCs)',
  },
  buy_to_let: {
    id: 'buy_to_let', label: 'Buy To Let', sides: ['buyer'],
    summary: "Purchase to let: the offer and its rental cover, any sitting tenancy, deposit protection and licensing.",
    issue: { kind: 'buy_to_let_conditions', title: 'Buy to let: offer terms, tenancy, licensing', detail: "Confirm the offer is a buy-to-let product, and its rental-cover and no-owner-occupation conditions. If the property is let, obtain the tenancy agreement, the rent and deposit position (deposit protected, prescribed information served), the right-to-rent checks, and the lender's consent to a sitting tenant. Check HMO or selective licensing with the council and, on a leasehold, the lease's subletting terms. SDLT is at the higher rates.", gate: 'exchange' },
  },
  new_build: {
    id: 'new_build', label: 'New Build', sides: ['buyer'],
    summary: "Off plan or newly built: developer's pack, warranty, planning and roads agreements, exchange to the developer's deadline and completion on notice.",
    issue: { kind: 'new_build_pack', title: "New build: developer's pack, warranty, planning, roads and completion on notice", detail: "Check the developer's contract and transfer: long-stop date, completion on notice after practical completion (usually 10 working days), the deposit and any reservation fee. Obtain the new-home warranty cover note (NHBC, LABC, Premier or similar), planning permission and conditions, building regulations, the section 38 and 104 agreements or bonds for roads and sewers, CIL liability, the plot plan and the estate management scheme. Report the developer's exchange deadline to the client and the lender. The lender will not lend without the warranty.", gate: 'exchange' },
  },
  auction: {
    id: 'auction', label: 'Auction', sides: ['buyer', 'seller'],
    summary: "Sale at auction: the contract binds at the fall of the hammer, and completion follows the conditions of sale (usually 20 working days).",
    issue: { kind: 'auction_conditions', title: "Auction: legal pack, conditions of sale, deposit and completion deadline", detail: "Buying: review the legal pack before the auction, as enquiries cannot be raised afterwards. Check the special conditions (which often pass the seller's costs, arrears and searches to the buyer), the searches in the pack and their age, the title, the buyer's premium and administration fee, the 10% deposit at the fall of the hammer and the completion deadline. Selling: assemble the legal pack (title, searches, forms, special conditions) and agree the completion period with the auctioneer. Exchange occurs at the fall of the hammer; the client's written authority is not a step.", gate: 'exchange' },
    skipExchangeAuthority: true,
  },
  lifetime_isa: {
    id: 'lifetime_isa', label: 'Lifetime ISA', sides: ['buyer'],
    summary: "Part of the price comes from a Lifetime ISA: investor declaration, eligibility limits, and the bonus paid to us by the ISA manager.",
    issue: { kind: 'isa_bonus', title: "Lifetime ISA: declarations and withdrawal", detail: "Eligibility: first-time buyer, price at or below £450,000, a residential mortgage, the account open at least 12 months, completion within 90 days of the withdrawal. The client signs the investor declaration; we send the conveyancer declaration to the ISA manager, who pays the money to our client account within 30 days. Request it in time for completion, and not before exchange without checking the 90-day window. Two Lifetime ISAs (two buyers) need two withdrawals.", gate: 'completion' },
    fundsFrom: 'isa_provider',
  },
  overseas_entity: {
    id: 'overseas_entity', label: 'Overseas Entity', sides: ['buyer', 'seller'],
    summary: "A company formed outside the UK buying or selling: HM Land Registry will not register without a verified Overseas Entities ID.",
    issue: { kind: 'company_buyer_checks', title: "Overseas entity: Register of Overseas Entities ID and beneficial owners", detail: "An overseas entity must be registered at Companies House with its beneficial owners verified, and give its overseas entity ID. HM Land Registry will not register a purchase without it, and a restriction prevents a sale without it. Before exchange, obtain the ID and check it on the register, identify the beneficial owners as clients (LSAG 6.14.11), and confirm the entity's authority to buy or sell (a board resolution, who signs).", gate: 'exchange' },
  },
  client_abroad: {
    id: 'client_abroad', label: 'Client Abroad', sides: ['buyer', 'seller', 'owner'],
    summary: "Client living outside the UK: identity checked to a higher standard, documents signed abroad, Stamp Duty residence.",
    issue: { kind: 'aml_kyc_problem', title: "Client living abroad: higher-standard ID, signing and tax residence", detail: "Verify identity remotely to a higher standard (certified documents, an electronic check that covers the country), and apply enhanced due diligence if the country is high-risk (MLR 2017 reg 33). Before exchange, arrange how documents will be signed and witnessed abroad (a notary, consular witnessing, an apostille). Buyer: establish whether the non-resident SDLT surcharge applies. Seller: a 60-day CGT report is required even with no tax to pay.", gate: 'exchange' },
  },
  minor_party: {
    id: 'minor_party', label: 'Client Under 18', sides: ['buyer', 'owner'],
    summary: "A minor cannot hold a legal estate: adults hold the title on trust for them.",
    issue: { kind: 'minor_party', title: "Client under 18: legal estate to be held by trustees", detail: "A transfer to a minor takes effect as a declaration of trust (TLATA 1996 Sch 1 para 1). Either adults (ideally two) take the legal title and hold on trust for the minor under a declaration of trust, or the purchase waits until the client is 18. No lender lends to a minor: tell any lender involved.", gate: 'exchange' },
  },
  attorney_benefits: {
    id: 'attorney_benefits', label: 'Attorney Benefits', sides: ['buyer', 'seller', 'owner'],
    summary: "The attorney (or their family) is buying from the donor, or the donor is giving or selling at an undervalue.",
    issue: { kind: 'power_of_attorney_issue', title: "Transaction benefiting the attorney: Court of Protection authority", detail: "An attorney must act in the donor's best interests and may not benefit or make gifts beyond customary occasions (MCA 2005 s.12). A sale to the attorney or their family, or at an undervalue, needs the Court of Protection's authority unless the LPA expressly allows it. Obtain an independent valuation and escalate to a partner. Do not exchange until the authority is on file.", gate: 'exchange' },
  },
  deputy: {
    id: 'deputy', label: 'Court-Appointed Deputy', sides: ['buyer', 'seller', 'owner'],
    summary: "A client who lacks capacity acts through a deputy: the order must cover this transaction.",
    issue: { kind: 'power_of_attorney_issue', title: "Deputy acting: Court of Protection order", detail: "Inspect the sealed order appointing the deputy and check it gives power to sell or buy land (many orders need a specific application for the sale of the client's home). Identify the deputy as a client. The deputy signs in the client's name. A co-owned trust property also needs a replacement trustee (TDA 1999). Confirm the security bond is in place.", gate: 'exchange' },
    idCheckLabel: 'ID/AML (the client and the deputy)',
  },
  trust_client: {
    id: 'trust_client', label: 'Trustees', sides: ['buyer', 'seller'],
    summary: "Trustees buying or selling: the deed, two trustees, the beneficial owners and the Trust Registration Service.",
    issue: { kind: 'trust_client', title: "Trustees: deed, two trustees, beneficial owners and TRS", detail: "Inspect the trust deed and confirm the trustees' power to buy or sell (TLATA 1996 s.6). Two trustees must receive capital money on a sale (LPA 1925 s.27). Identify every trustee, the beneficial owners and the settlor (LSAG 6.14.16). Check the Trust Registration Service entry (MLR 2017 reg 30A).", gate: 'exchange' },
    idCheckLabel: 'ID/AML (every trustee and the beneficial owners)',
  },
  charity: {
    id: 'charity', label: 'Charity', sides: ['buyer', 'seller'],
    summary: "A charity buying or selling: the Charities Act statements and, on a sale, a surveyor's report.",
    issue: { kind: 'charity_terms', title: "Charity: Charities Act statements and surveyor's report", detail: "Check the charity on the register and its power to buy or sell. A sale needs a written report from a qualified surveyor and the trustees satisfied that the terms are the best reasonably obtainable (Charities Act 2011 ss.117-119), unless to a connected person (then Commission consent). The contract and transfer must contain the s.122 statements.", gate: 'exchange' },
  },
  vulnerable_client: {
    id: 'vulnerable_client', label: 'Vulnerable Client', sides: ['buyer', 'seller', 'owner'],
    summary: "Age, illness, bereavement or language: adjustments recorded, client seen alone, instructions confirmed as their own.",
    issue: { kind: 'vulnerable_client', title: "Vulnerable client: adjustments and independent instructions", detail: "Record the vulnerability and the adjustments (how we contact them, plain letters, more time, an interpreter, a trusted person present at their request). See them alone at least once and record that the instructions are their own. Watch for anyone else directing the transaction (undue influence).", gate: 'exchange' },
  },
  introducer_fee: {
    id: 'introducer_fee', label: 'Paid Introducer', sides: ['buyer', 'seller', 'owner'],
    summary: "An agent, broker or introducer is paid for the introduction: written disclosure to the client.",
    issue: { kind: 'referral_fee', title: "Introducer's fee: disclosure to client", detail: "Before we act, tell the client in writing who introduced them, the fee and who pays it, and that it does not affect our advice (SRA Code 5.1). Record their acknowledgment.", gate: 'exchange' },
  },
  related_party: {
    id: 'related_party', label: 'Related-Party Sale', sides: ['buyer', 'seller'],
    summary: "Family, employer, or landlord to tenant: lender informed, SDLT on the real price, advice for the seller.",
    issue: { kind: 'related_party', title: "Related-party sale: lender, price and independent legal advice", detail: "A non-arm's-length sale. Tell the lender (most require disclosure; any discount is gifted equity, the deposit). SDLT is charged on the consideration actually given. Advise the seller to take independent legal advice where pressure is possible. If we act for both, check a conflict exception applies.", gate: 'exchange' },
  },
  undervalue: {
    id: 'undervalue', label: 'Sale At An Undervalue', sides: ['buyer', 'seller'],
    summary: "Price below market value: gifted equity, lender informed, insolvency risk insured.",
    issue: { kind: 'undervalue_transfer', title: "Sale at an undervalue: gifted equity, lender and insolvency risk", detail: "The discount is gifted equity: tell the lender, which may treat it as the deposit (a letter from the seller confirming the gift). If the seller is made bankrupt within five years (two for a company) the transaction can be set aside (Insolvency Act 1986 ss.238, 339): advise the buyer and obtain title insurance. SDLT is charged on the actual price, and the seller's CGT at market value if connected.", gate: 'exchange' },
  },
  separating_owners: {
    id: 'separating_owners', label: 'Separating Owners', sides: ['seller', 'owner'],
    summary: "Owners separating: any order or freezing order checked, both owners instruct, division of proceeds agreed.",
    issue: { kind: 'joint_client_conflict', title: "Separating owners: court order, joint instructions and proceeds", detail: "Ask whether there is a court order (financial remedy, freezing order, or a pending land action registered against the title) and check it permits this sale. Obtain the other spouse's solicitors' consent where it requires. Both owners must instruct in writing. Agree in writing before completion how the proceeds are paid (or hold them on an undertaking). If their instructions differ we may be unable to act for both.", gate: 'exchange' },
  },
  shared_ownership_sale: {
    id: 'shared_ownership_sale', label: 'Shared Ownership Sale', sides: ['seller'],
    summary: "Sale of a shared-ownership share: the provider's nomination period, its valuation, and staircasing first if selling outright.",
    issue: { kind: 'shared_ownership_terms', title: "Shared ownership sale: nomination period and valuation", detail: "Notify the housing association before marketing. Most leases give it a nomination period (often 4 to 8 weeks) to find a buyer at the RICS valuation it instructs (valid 3 months). The share can go on the open market only after that period ends or it releases the client. To sell 100%, staircase first, completing the staircasing at the same time as the sale. Obtain the provider's consent to assign, its fees and its pack.", gate: 'exchange' },
  },
  share_of_freehold: {
    id: 'share_of_freehold', label: 'Share Of Freehold', sides: ['buyer', 'seller'],
    summary: "A lease with a share in the company (or the owners) holding the freehold: both titles, the share transfer and the directorship.",
    issue: { kind: 'share_of_freehold', title: "Share of freehold: both titles, company and share transfer", detail: "Review the leasehold title and the freehold title (who holds it: a company, or the owners as trustees). For a company, obtain its articles and accounts, the share certificate and a stock transfer form; the seller resigns as a director and the buyer is appointed. Check the lender's share-of-freehold requirements (often a long lease regardless), and that any lease extension the owners granted themselves is registered.", gate: 'exchange' },
  },
  park_home: {
    id: 'park_home', label: 'Park Home', sides: ['buyer', 'seller'],
    summary: "A mobile home on a protected site: the home and the pitch agreement, not land. The site owner takes up to 10% commission.",
    issue: { kind: 'third_party_consent', title: "Park home: sale forms, site owner and commission", detail: "Mobile Homes Act 1983. Required: the buyer's information form, the written statement (the pitch agreement), notice to the site owner (an agreement made or assigned since 26 May 2013, 1 October 2014 in Wales: no approval needed, the owner is told within 7 days after the sale; an older one not assigned since: a notice of proposed sale first, and 21 days to object on limited grounds), the commission of up to 10% of the price, and the yearly pitch fee review. There is no legal title to register, and few lenders lend.", gate: 'exchange' },
  },
  discount_sale: {
    id: 'discount_sale', label: 'First Homes Or Discount Sale', sides: ['buyer', 'seller'],
    summary: "A home sold at a discount under a s.106 (First Homes, discount market sale): eligibility, the council certificate, and a permanent discount.",
    issue: { kind: 'shared_ownership_terms', title: "Discounted sale: eligibility, council certificate and resale discount", detail: "The buyer must meet the council's criteria (first-time buyer, local connection, income cap) and obtain its eligibility or compliance certificate before exchange. The discount and the s.106 restriction remain on resale. The lender must accept the s.106, including its mortgagee-in-possession clause.", gate: 'exchange' },
  },
  retirement: {
    id: 'retirement', label: 'Retirement Property', sides: ['buyer', 'seller'],
    summary: "An age-restricted flat: who may live there and buy it, event fees on resale, care or warden charges.",
    issue: { kind: 'lease_defect', title: "Retirement property: age restriction, event fees and charges", detail: "The lease limits who may live there and buy (a minimum age) and often charges an event or exit fee on resale (a percentage of the price; check the CMA undertakings). The service charge includes a warden or care element. Advise the client and their family in writing, including that resale can be slow.", gate: 'exchange' },
  },
  islamic_finance: {
    id: 'islamic_finance', label: 'Islamic Home Purchase Plan', sides: ['buyer', 'owner'],
    summary: "Ijara or diminishing musharaka: the bank (or its company) buys, and the client rents and buys its share. SDLT alternative-finance relief applies.",
    issue: { kind: 'lender_approval', title: "Home purchase plan: bank's structure, documents and SDLT relief", detail: "The bank or its SPV takes the transfer, and the lease or co-ownership agreement completes at the same moment. The bank is often separately represented. SDLT alternative-finance relief (FA 2003 ss.71A-73) prevents a second charge, with the client's own status determining first-time buyer relief and the higher rates. Takaful insurance is required.", gate: 'exchange' },
  },
  guarantor: {
    id: 'guarantor', label: 'Guarantor Or Joint Borrower Sole Proprietor', sides: ['buyer', 'owner'],
    summary: "A borrower who will not own the home: independent legal advice to the Etridge standard, separate ID check, no share unless declared.",
    issue: { kind: 'client_change', title: "Guarantor or non-owning borrower: independent legal advice and ID", detail: "A guarantor, or a joint borrower who will not be a registered owner, is liable for the loan with no share in the home. Required: independent legal advice (Royal Bank of Scotland v Etridge), their own CDD, and the lender's confirmation of the structure. Consider a declaration of trust or a loan agreement. SDLT depends on the owners only.", gate: 'exchange' },
  },
  family_assist: {
    id: 'family_assist', label: 'Family-Assisted Mortgage', sides: ['buyer'],
    summary: "A family member's savings or a charge on their home secure the loan: independent legal advice, the charge registered, its release diarised.",
    issue: { kind: 'second_charge_consent', title: "Family-assisted mortgage: helper's advice and security", detail: "A springboard or family-assist mortgage: the helper's savings are held, or a charge is taken over their home. They need independent legal advice. If their home is charged, investigate their title and obtain their own lender's consent. Diarise the release date. It is not a gifted deposit.", gate: 'completion' },
  },
  bridging: {
    id: 'bridging', label: 'Bridging Loan', sides: ['buyer', 'owner'],
    summary: "Short-term finance: whether regulated, the lender's own solicitors, the exit, and the higher SDLT rates when buying before selling.",
    issue: { kind: 'second_charge_consent', title: "Bridging loan: lender, exit and timing", detail: "Establish whether the loan is regulated (secured on a home the client lives in), who acts for the lender, the exit route it needs evidenced and its end date, and obtain consent from any other chargee. Buying before selling incurs the higher SDLT rates now, with a refund if the old home sells within 3 years.", gate: 'completion' },
  },
  hmo: {
    id: 'hmo', label: 'HMO Or Licensed Let', sides: ['buyer', 'seller'],
    summary: "A house in multiple occupation or a selectively licensed let: a non-transferable licence, planning use, fire safety and rent repayment orders.",
    issue: { kind: 'buy_to_let_conditions', title: "HMO or licensed let: licence, planning use and compliance", detail: "The licence is personal: the buyer applies (or obtains a temporary exemption notice) from completion. Check the planning use (C4 or sui generis, any Article 4 direction), the fire risk assessment, gas and electrical certificates, the tenancies under the Renters' Rights Act, any rent repayment orders, and the lender's acceptance.", gate: 'exchange' },
  },
  holiday_let: {
    id: 'holiday_let', label: 'Holiday Let', sides: ['buyer'],
    summary: "Purchase as a holiday let: end of the tax regime, second-home premiums, Welsh planning classes and short-let bans.",
    issue: { kind: 'buy_to_let_conditions', title: "Holiday let: tax, council tax premiums, planning and short-let bans", detail: "The furnished holiday let regime ended in April 2025. Councils may charge second-home premiums (up to 100% in England, 300% in Wales). Wales has use classes C5 and C6 and Article 4 directions. Leases and covenants may ban short lets. The lender must allow holiday letting.", gate: 'exchange' },
  },
  repossession: {
    id: 'repossession', label: 'Repossession Or Probate Sale', sides: ['buyer'],
    summary: "A lender or personal representatives selling: no TA6, limited title guarantee, sold as seen.",
    issue: { kind: 'mortgagee_sale', title: "Repossession or probate sale: limited seller information", detail: "The seller (a lender selling under its power of sale, LPA 1925 ss.101 and 103, or personal representatives) did not live there: expect no TA6 or a limited one, and no title guarantee. Check the power of sale (the charge and the default) or the grant; the mortgagee's transfer overreaches the borrower. Order more searches, obtain indemnities where needed, and recommend a full survey. Advise the client in writing that they have little remedy for anything not disclosed. Check for occupiers.", gate: 'exchange' },
  },
  equity_loan_redemption: {
    id: 'equity_loan_redemption', label: 'Help To Buy Loan To Repay', sides: ['seller', 'owner'],
    summary: "A Help to Buy equity loan to repay on a sale or remortgage: RICS valuation, redemption figure and Homes England's consent.",
    charge: 'Homes England (Help to Buy equity loan)',
    issue: { kind: 'equity_loan_redemption', title: "Help to Buy equity loan: valuation, redemption figure and consent", detail: "The loan is repaid as a share of the value, not the sum borrowed. The client instructs a RICS valuation (valid three months, and it must still be valid when the redemption is paid), sends it to the scheme administrator, and requests the redemption figure. Put the figure on the statement before exchange, pay it on completion, and obtain Homes England's release. On a remortgage that keeps the loan, obtain a deed of postponement instead.", gate: 'exchange' },
  },
  second_charge: {
    id: 'second_charge', label: 'Second Charge / Equity Loan', sides: ['buyer'],
    summary: "A Help to Buy equity loan, shared-equity or other second lender behind the mortgage: both lenders' consents, the deed of postponement and the second deed.",
    issue: { kind: 'second_charge_consent', title: "Second charge: consents, postponement and second deed", detail: "Report the second loan to the first lender under its instructions and obtain its written consent. Obtain the second lender's offer, deed and consent to the first charge, and the executed deed of postponement. A Help to Buy equity loan needs the agency's authority to proceed and its solicitor's form before completion. Register both charges in order with the AP1.", gate: 'completion' },
  },
  shared_ownership: {
    id: 'shared_ownership', label: 'Shared Ownership', sides: ['buyer'],
    summary: "A housing association shared-ownership lease: the share, the rent on the remainder, staircasing, the resale nomination and the mortgagee protection clause.",
    issue: { kind: 'shared_ownership_terms', title: "Shared ownership: lease terms, provider approval, rent and staircasing", detail: "The lease must be the model form with the mortgagee protection clause the lender requires. The provider approves the buyer (eligibility, affordability) and the lender. Advise on the initial share and price, the rent on the unsold share and its review, the service charge, staircasing, the pre-emption / nomination on resale and any restriction on subletting. Check the lender's Part 2 requirements for shared ownership.", gate: 'exchange' },
  },
  unrepresented_counterparty: {
    id: 'unrepresented_counterparty', label: 'Unrepresented Other Side', sides: ['buyer', 'seller'],
    summary: "The other party has no solicitor: no undertakings, identity checked against the title, lender informed, no advice to them.",
    issue: { kind: 'unrepresented_counterparty', title: "Unrepresented other side: identity, undertakings and lender", detail: "Verify the other party's identity and entitlement against the register (the HMLR PG 67 conveyancer's confirmation cannot be relied on; use your own checks). Undertakings are not available: completion money, keys and deeds move only on the day against the executed deed. Tell them in writing that we do not advise them and recommend they instruct a solicitor. Tell the lender.", gate: 'exchange' },
  },
  court_order_transfer: {
    id: 'court_order_transfer', label: 'Transfer Under A Court Order', sides: ['owner'],
    summary: "A transfer of equity on divorce, dissolution or separation under a court order: sealed order, no consideration, SDLT exemption, outgoing owner released by the lender.",
    issue: { kind: 'court_order_transfer', title: "Court order transfer: sealed order, lender's release and SDLT exemption", detail: "Obtain a sealed copy of the order (or the consent order / financial remedy order) and draw the transfer to give effect to it. The lender must release the outgoing owner from the mortgage covenant and consent to the transfer; if it will not, a remortgage in the remaining owner's name is needed. Transfers in connection with divorce or dissolution are exempt from SDLT (FA 2003 Sch 3 para 3): record that no return is due, with that reason. The outgoing owner should take independent legal advice.", gate: 'completion' },
  },
  right_to_buy: {
    id: 'right_to_buy', label: 'Right To Buy', sides: ['buyer', 'seller'],
    summary: "Bought from the council or housing association under the Right to Buy: discount repayment for five years and right of first refusal for ten.",
    issue: { kind: 'right_to_buy_terms', title: "Right to Buy: discount repayment and right of first refusal", detail: "Selling: within five years of the Right to Buy purchase the discount is repaid on a sliding scale (100% in year one, 80% in year two … 20% in year five) as a charge on the title. Within ten years the former landlord has the right of first refusal and must be served notice before the property is marketed, and the restriction on the title needs its certificate. Buying: check the charge and the restriction are discharged or complied with, or the price allows for them. Some lenders will not lend while a repayment charge subsists.", gate: 'exchange' },
  },
  flying_freehold: {
    id: 'flying_freehold', label: 'Flying Freehold', sides: ['buyer', 'seller', 'owner'],
    summary: "Part of the property lies over or under another's land: the lender's limit, rights of support and access, an indemnity policy.",
    issue: { kind: 'flying_freehold', title: "Flying freehold: extent, rights of support and access, lender's requirements", detail: "Establish from the plans how much of the property is flying (a room over a passageway, a cellar under a neighbour). The lender's Part 2 usually sets a maximum proportion (often 15 to 25%) and requires the title to contain mutual rights of support and protection and a right of access to repair. Where the title does not, the usual remedy is an indemnity policy, which the lender must confirm it accepts.", gate: 'exchange' },
  },
  commonhold: {
    id: 'commonhold', label: 'Commonhold', sides: ['buyer', 'seller'],
    summary: "A commonhold unit: the community statement and the association replace the lease and the management pack.",
    issue: { kind: 'commonhold_terms', title: "Commonhold: community statement, association and lender", detail: "Obtain the commonhold community statement (the rules, the commonhold assessment and reserve fund contributions), the association's memorandum, accounts and the unit information certificate (the equivalent of the LPE1). Confirm the lender lends on commonhold before relying on the offer: many do not. There is no ground rent, forfeiture or lease term.", gate: 'exchange' },
  },
  help_to_buy_isa: {
    id: 'help_to_buy_isa', label: 'Help To Buy ISA', sides: ['buyer'],
    summary: "A Help to Buy ISA bonus: the client's closing statement, our claim through the scheme portal, and payment to us before completion.",
    issue: { kind: 'isa_bonus', title: "Help to Buy ISA: closing statement and bonus claim", detail: "Eligibility: first-time buyer, price at or below £250,000 (£450,000 in London), a residential mortgage, the bonus claimed by 1 December 2030. The client closes the ISA and sends us the closing statement. We claim the bonus through the scheme portal and it is paid to our client account, usually within days. The bonus is for completion, not the deposit at exchange. Two ISAs (two buyers) are two claims.", gate: 'completion' },
    fundsFrom: 'isa_provider',
  },
};

export const shapesFor = (side: Side): ShapeSpec[] => CASE_SHAPES.map((s) => SHAPE_SPEC[s]).filter((s) => s.sides.includes(side));
export const shapeLabel = (s: CaseShape): string => SHAPE_SPEC[s]?.label ?? s;
/** The funds roles a case can be paid by: the type's, plus what its shapes add. */
export const fundsFromFor = (base: FundsRole[], shapes: readonly CaseShape[]): FundsRole[] => [...new Set<FundsRole>([...base, ...shapes.map((s) => SHAPE_SPEC[s]?.fundsFrom).filter((r): r is FundsRole => !!r)])];
