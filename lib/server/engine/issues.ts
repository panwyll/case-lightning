/**
 * Issues: the things that go wrong on a real purchase and change what the matter needs
 * before it can move. The kind list is the practitioner's list (title, lease, planning,
 * searches, enquiries, funds/AML, mortgage, money, parties/chain, completion) built from
 * what buyers, sellers and conveyancers actually report (docs/engine-issues.md).
 *
 * An issue is not a sub-flow (nothing is ordered and extracted) and not a decision
 * (no AI summary of a source). It is a typed, person-raised situation with a lifecycle
 * (open → negotiating → resolved / withdrawn / fatal), a gate effect (which stage exit
 * it holds), a set of realistic resolutions, and effects on the rest of the machine
 * when it resolves (a price change, a lender that has to be told, an offer that has to
 * be re-issued). Everything is on the log like every other transition.
 *
 * Some kinds overlap with what the machine already does on its own (a delayed search is
 * chased by the search wait timer; an expiring offer is raised by the deadline timer).
 * They are still in the catalogue because a person needs a place to record that the
 * situation has become a problem for the plan — `overlaps` says what the machine already
 * covers so nothing is double-counted.
 */
import { SCENARIO_IDS, scenarioEvent, scenarioSteps } from './case-scenarios';
import { DEED_JOB_IDS, jobEvent, jobSteps } from './deed-jobs';
import type { MessageParty, Stage } from './types';

export const ISSUE_GROUPS = ['title', 'leasehold', 'planning_regs', 'searches', 'enquiries', 'funds_aml', 'mortgage', 'money', 'parties_chain', 'property', 'completion', 'other'] as const;
export type IssueGroup = (typeof ISSUE_GROUPS)[number];
export const ISSUE_GROUP_LABEL: Record<IssueGroup, string> = {
  title: 'Title',
  leasehold: 'Leasehold',
  planning_regs: 'Planning & building regs',
  searches: 'Searches',
  enquiries: 'Enquiries',
  funds_aml: 'Source of funds & AML',
  mortgage: 'Mortgage',
  money: 'Deposit & completion money',
  parties_chain: 'Parties & chain',
  property: 'The property itself',
  completion: 'Completion',
  other: 'Resolved Another Way',
};

export const ISSUE_KINDS = [
  // case shapes (shapes.ts): the shape's own checklist, raised at enrolment
  'company_buyer_checks',
  'buy_to_let_conditions',
  'new_build_pack',
  'auction_conditions',
  'isa_bonus',
  'second_charge_consent',
  'shared_ownership_terms',
  'unrepresented_counterparty',
  'court_order_transfer',
  'right_to_buy_terms',
  'flying_freehold',
  'commonhold_terms',
  // tax
  'sdlt_basis',
  // ongoing CDD
  'cdd_refresh',
  // building safety
  'building_safety',
  // title
  'title_defect',
  'title_restriction',
  'missing_easement',
  'restrictive_covenant',
  'boundary_discrepancy',
  'missing_consent',
  // leasehold (v1 runs freehold; leasehold matters go to manual handling but the issue is still recorded)
  'lease_defect',
  'short_lease',
  'service_charge_issue',
  'ground_rent_issue',
  'freeholder_info_outstanding',
  // planning & regs
  'planning_permission_missing',
  'building_regs_missing',
  // searches
  'search_adverse_entry',
  'search_delayed',
  'search_out_of_date',
  // enquiries
  'enquiry_unanswered',
  'enquiry_unsatisfactory',
  // funds & AML
  'source_of_funds',
  'aml_kyc_problem',
  // mortgage
  'mortgage_offer_outstanding',
  'mortgage_condition_outstanding',
  'mortgage_offer_expiring',
  'mortgage_offer_expired',
  'mortgage_offer_expiry_unknown',
  'valuation_issue',
  'lender_approval',
  // money
  'deposit_issue',
  'completion_funds_shortfall',
  'lender_funds_delayed',
  'redemption_statement_expired',
  // parties & chain
  'chain_dependency',
  'seller_delay',
  'buyer_delay',
  'third_party_consent',
  'document_execution_problem',
  'occupier_consent',
  'probate_issue',
  'power_of_attorney_issue',
  'bankruptcy_insolvency',
  // the property itself
  'survey_defect',
  'environmental_risk',
  'third_party_encumbrance',
  'document_missing',
  'disclosure_concern',
  'share_of_freehold',
  'mortgagee_sale',
  'equity_loan_redemption',
  'undervalue_transfer',
  // completion
  'completion_failure',
  // survey / physical condition
  'survey_further_investigation',
  // said in an email or a note, never established by it
  'survey_report_outstanding',
  'transaction_at_risk',
  // a fact the case rests on changed, and something built on it must be done again (consequences.ts)
  'client_change',
  // a term of the draft contract the client must be advised on before exchange (findings.ts)
  'contract_term',
  // the seller's CGT position: a flag for the client's accountant (sdlt-facts.ts)
  'cgt_flag',
  // co-owners whose money and ownership do not match (co-owners.ts)
  'co_ownership_advice',
  // the seller may not be who they say (Dreamvar / P&P v Owen White: findings.ts)
  'seller_identity_risk',
  // joint clients whose instructions diverge (parties.md 2.5-2.10)
  'joint_client_conflict',
  // a client's complaint, on its eight-week clock (parties.md 8.4)
  'complaint',
  // a client under 18 (parties.md 1.2)
  'minor_party',
  // trustees as the client (parties.md 1.9)
  'trust_client',
  // a charity buying or selling (parties.md 1.11)
  'charity_terms',
  // a vulnerable client (parties.md 1.15)
  'vulnerable_client',
  // a sale between related people or at an undervalue (parties.md 1.20, 1.21)
  'related_party',
  // an introducer paid a fee (parties.md 1.18)
  'referral_fee',
  // money held back under the contract until a condition is met (completion.md 7.2, property.md 9.2)
  'retention_held',
  'mortgage_at_risk',
  'unknown_correspondent',
  'document_revised',
  'document_mismatch',
  'file_locked',
  'send_failed',
  'other',
] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

/** Which stage exit an open blocking issue holds. */
export type IssueGate = 'exchange' | 'completion' | 'none';

export const ISSUE_STATUSES = ['open', 'negotiating', 'resolved', 'withdrawn', 'fatal'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

/** The workstreams an issue can affect (the case model's concurrent lanes, docs/case-model.md). */
export const WORKSTREAMS = ['id_aml', 'source_of_funds', 'title', 'searches', 'enquiries', 'mortgage', 'survey', 'leasehold', 'contract', 'deposit', 'chain', 'report_on_title', 'co_ownership', 'property_forms', 'redemption', 'lender_consent', 'completion', 'registration', 'discharge'] as const;
export type Workstream = (typeof WORKSTREAMS)[number];

export const RESPONSIBLE_PARTIES = ['conveyancer', 'client', 'seller_side', 'lender', 'third_party', 'mlro'] as const;
export type ResponsibleParty = (typeof RESPONSIBLE_PARTIES)[number];

export const ISSUE_RESOLUTIONS = [
  'price_reduced',
  'buyer_covers_shortfall',
  'retention_agreed',
  'works_before_exchange',
  'indemnity_policy',
  'regularisation_certificate',
  'retrospective_consent',
  'consent_obtained',
  'specialist_report_clear',
  'evidence_provided',
  'deed_or_declaration',
  'deed_of_variation',
  'lease_extended',
  'restriction_complied',
  'document_reexecuted',
  'received',
  'offer_extended',
  'expiry_recorded',
  'sent_another_way',
  'condition_satisfied',
  'new_lender',
  'revaluation_upheld',
  'lender_confirmed',
  'lender_conditions',
  'revised_offer',
  'chain_ready',
  'proceeding_confirmed',
  'grant_obtained',
  'attorney_verified',
  'insolvency_cleared',
  'deposit_agreed',
  'funds_in_place',
  'completed_late',
  'dates_replanned',
  'accepted_as_is',
  'other',
] as const;
export type IssueResolution = (typeof ISSUE_RESOLUTIONS)[number];

export interface IssueKindSpec {
  kind: IssueKind;
  group: IssueGroup;
  label: string;
  /** Where it typically comes from (the trigger a handler is reacting to). */
  arisesFrom: string;
  /** Default gate effect when raised (a person may override). */
  gate: IssueGate;
  /** Stages in which it is normally raised (informational; any enrolled stage before completion is accepted). */
  stages: Stage[];
  /** Resolutions that make sense for this kind (the machine refuses others). */
  resolutions: IssueResolution[];
  /** What the research says happens. */
  note: string;
  /** What the machine already does about this situation without an issue being raised. */
  overlaps?: string;
  /** Context, not a problem to solve: who is running late and why. It holds nothing and makes no task; it is on the file and in answers to "any update?". */
  context?: boolean;
  /** Behaviour (docs/case-model.md §5): default severity, the workstreams affected, the milestones threatened, the standard actions, who owns the next step, when it escalates. */
  severity: IssueSeverity;
  workstreams: Workstream[];
  threatens: Array<'exchange' | 'completion' | 'registration'>;
  actions: string[];
  responsible: ResponsibleParty;
  /** After this many working days without movement the severity is raised one step by the timer (null = the generic stale rule only). */
  escalateAfterWorkingDays: number | null;
}

const PRE: Stage[] = ['pre_contract', 'contract_review', 'pre_exchange'];
const PRE_ALL: Stage[] = ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'];
const POST_EX: Stage[] = ['exchanged', 'pre_completion'];

const KIND_SPECS_BASE: Array<Omit<IssueKindSpec, 'severity' | 'workstreams' | 'threatens' | 'actions' | 'responsible' | 'escalateAfterWorkingDays'>> = [
  // ── title ──
  { kind: 'title_defect', group: 'title', label: 'Title defect / discrepancy', arisesFrom: 'the register: possessory or qualified title, a missing deed, an unregistered part, an undated or unsigned deed, a name that does not match', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['indemnity_policy', 'deed_or_declaration', 'evidence_provided', 'document_reexecuted', 'accepted_as_is', 'other'], note: "Dealt with by indemnity, statutory declaration, deed of grant or first registration. HM Land Registry will requisition on any gap left." },
  { kind: 'title_restriction', group: 'title', label: 'Restriction on title', arisesFrom: "a Form A, B or L restriction in the proprietorship register (co-owners, management company, lender, s.106 or overage) whose terms must be met before the transfer registers", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['restriction_complied', 'consent_obtained', 'deed_or_declaration', 'indemnity_policy', 'accepted_as_is', 'other'], note: "The certificate or consent is often held by a third party (management company, chargee). HMLR rejects the AP1 without it.", overlaps: "the title review flags the entry as a decision; the issue tracks obtaining what the restriction requires" },
  { kind: 'missing_easement', group: 'title', label: 'Missing easement / right', arisesFrom: 'no right of way over a private road or shared drive, no right for services (drains, pipes) across a neighbour\'s land, a CON29 2.1 "not adopted" answer', gate: 'exchange', stages: PRE, resolutions: ['deed_or_declaration', 'indemnity_policy', 'evidence_provided', 'accepted_as_is', 'other'], note: "A lender may find the title unacceptable without a legal right of access. Cured by a deed of grant from the neighbour or a 20-year statutory declaration; otherwise insured by indemnity." },
  { kind: 'restrictive_covenant', group: 'title', label: 'Restrictive covenant', arisesFrom: "the charges register (no alterations without consent, use restrictions, an existing breach by the extension)", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['indemnity_policy', 'retrospective_consent', 'deed_of_variation', 'accepted_as_is', 'other'], note: "Approaching the covenantee for retrospective consent makes indemnity cover unavailable. Decide the route before any contact." },
  { kind: 'boundary_discrepancy', group: 'title', label: 'Boundary discrepancy', arisesFrom: "the title plan against the survey, the fence line or the estate agent's particulars; a strip of land in a neighbour's title", gate: 'exchange', stages: PRE, resolutions: ['deed_or_declaration', 'evidence_provided', 'indemnity_policy', 'price_reduced', 'accepted_as_is', 'other'], note: "Usually dealt with by statutory declaration, or a determined-boundary application later. The lender requires the land under the house to be within the title." },
  { kind: 'missing_consent', group: 'title', label: 'Missing consent', arisesFrom: "works or a use without the third-party consent the title requires (landlord, management company, covenantee, estate rentcharge owner)", gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'retrospective_consent', 'indemnity_policy', 'accepted_as_is', 'other'], note: "Approaching the third party makes indemnity cover unavailable, as with a covenant breach." },
  // ── leasehold ──
  { kind: 'lease_defect', group: 'leasehold', label: 'Lease defect', arisesFrom: "a defective lease: no protection against forfeiture on insolvency, missing repairing or insurance provisions, no rights over common parts", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'indemnity_policy', 'lender_confirmed', 'accepted_as_is', 'other'], note: "The UK Finance Handbook lists what a lease must contain. A deed of variation must be signed by the landlord and every lender.", overlaps: "leasehold tenure puts the matter into manual handling in v1; the issue records the defect" },
  { kind: 'short_lease', group: 'leasehold', label: 'Short lease', arisesFrom: "an unexpired term below the lender's minimum (typically 70 to 85 years at completion) or approaching 80 years (marriage value)", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['lease_extended', 'price_reduced', 'new_lender', 'lender_confirmed', 'accepted_as_is', 'other'], note: "A statutory extension takes months. Usual route: the seller serves the s.42 notice and assigns its benefit on completion." },
  { kind: 'service_charge_issue', group: 'leasehold', label: 'Service charge issue', arisesFrom: "arrears, a disputed demand, a large major works bill, an unclear reserve fund in the management pack", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['retention_agreed', 'price_reduced', 'evidence_provided', 'accepted_as_is', 'other'], note: "Usually dealt with by a retention against the next demand. Arrears must be cleared before the landlord will register the assignment." },
  { kind: 'ground_rent_issue', group: 'leasehold', label: 'Ground rent issue', arisesFrom: 'escalating (doubling) ground rent, rent above £250 / £1,000 in London (assured tenancy risk), arrears', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'indemnity_policy', 'lender_confirmed', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: "Many lenders refuse doubling rents. Route: a deed of variation from the freeholder or a lender-approved indemnity." },
  { kind: 'freeholder_info_outstanding', group: 'leasehold', label: "Management information outstanding", arisesFrom: "the LPE1 or management pack not supplied (fee unpaid, agent slow), missing accounts, insurance or fire risk assessment", gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['received', 'accepted_as_is', 'other'], note: "Packs take 2 to 8 weeks and the seller pays. Chase early, in writing." },
  // ── planning & regs ──
  { kind: 'planning_permission_missing', group: 'planning_regs', label: 'Planning permission missing', arisesFrom: "works with no decision notice (extension, conversion, change of use), a CON29 3.7 enforcement entry, a TA6 answer that contradicts the survey", gate: 'exchange', stages: PRE, resolutions: ['indemnity_policy', 'retrospective_consent', 'evidence_provided', 'works_before_exchange', 'price_reduced', 'accepted_as_is', 'other'], note: "Enforcement is time-limited (4 years / 10 years, now 10 for most breaches). Indemnity cover is available only if the authority has not been approached." },
  { kind: 'building_regs_missing', group: 'planning_regs', label: "Building regulations approval missing", arisesFrom: 'an extension, loft, knocked-through wall, new boiler or windows with no completion certificate / FENSA / Gas Safe', gate: 'exchange', stages: PRE, resolutions: ['indemnity_policy', 'regularisation_certificate', 'evidence_provided', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: "Lenders accept an indemnity or a regularisation certificate; some insist on regularisation for structural or recent work. An indemnity needs lender approval (days to weeks)." },
  // ── searches ──
  { kind: 'search_adverse_entry', group: 'searches', label: 'Search adverse entry', arisesFrom: "a search result the client or lender must act on: flood risk, contaminated land, a road scheme, chancel liability, a mining report, no public sewer connection", gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'specialist_report_clear', 'indemnity_policy', 'lender_confirmed', 'price_reduced', 'accepted_as_is', 'other'], note: "Flood risk must be reported to the lender, who may withdraw. Confirm the property is insurable.", overlaps: "the search review raises the flag as a decision; the issue tracks what follows (a further report, the lender's view)" },
  { kind: 'search_delayed', group: 'searches', label: 'Search delayed', arisesFrom: "a local authority weeks behind, a provider outage, a search re-ordered for freshness", gate: 'none', stages: PRE, resolutions: ['received', 'indemnity_policy', 'dates_replanned', 'accepted_as_is', 'other'], note: "Search indemnity insurance is the usual alternative where the lender allows it.", overlaps: "the search timer chases at day 10 and escalates at day 18; raise the issue when the delay changes the plan (indemnity, new target dates)" },
  { kind: 'search_out_of_date', group: 'searches', label: 'Search out of date', arisesFrom: 'a search result older than the lender allows (usually six months) before exchange', gate: 'exchange', stages: PRE, resolutions: ['received', 'lender_confirmed', 'indemnity_policy', 'accepted_as_is', 'other'], note: "Most lenders will not accept searches over six months old at exchange. Re-order or update them, or obtain the lender's agreement or a no-search indemnity." },
  // ── enquiries ──
  { kind: 'enquiry_unanswered', group: 'enquiries', label: 'Enquiry unanswered', arisesFrom: "no reply from the seller's solicitor, or a reply that omits the material point", gate: 'none', stages: PRE, resolutions: ['received', 'accepted_as_is', 'other'], note: "A frequent cause of delay while the other side awaits its client's instructions.", overlaps: 'the enquiry wait timer chases at day 5 and escalates at day 15' },
  { kind: 'enquiry_unsatisfactory', group: 'enquiries', label: 'Unsatisfactory enquiry response', arisesFrom: "\"the buyer must rely on their own survey / searches\", a refusal to give a statement of truth, an executor unable to answer", gate: 'exchange', stages: PRE, resolutions: ['received', 'evidence_provided', 'indemnity_policy', 'price_reduced', 'accepted_as_is', 'other'], note: "Executors and attorneys may be unable to answer TA6 questions. Advise the client and record their decision.", overlaps: "the enquiry review flags partial and refused replies as a decision; \"request further\" raises a tracked follow-up" },
  // ── funds & AML ──
  { kind: 'source_of_funds', group: 'funds_aml', label: "Source of funds evidence outstanding", arisesFrom: "a gifted deposit declared late, an inheritance, crypto or overseas funds, savings with no supporting statements", gate: 'exchange', stages: PRE_ALL, resolutions: ['evidence_provided', 'other'], note: "Gifts are often disclosed late, and donors may be elderly or abroad. The lender must also be told of a gift." },
  { kind: 'aml_kyc_problem', group: 'funds_aml', label: "AML / KYC problem", arisesFrom: "a referred or failed electronic check, a PEP or sanctions match, an ID that does not verify, a client abroad who cannot be met", gate: 'exchange', stages: PRE_ALL, resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Enhanced due diligence is a compliance decision. No money moves without it.", overlaps: "the ID/AML review flags the provider result as a decision; rejecting it halts automation" },
  // ── mortgage ──
  { kind: 'mortgage_offer_outstanding', group: 'mortgage', label: 'Mortgage offer outstanding', arisesFrom: "the application is held up: underwriting queries, a valuation not booked, a broker awaiting documents", gate: 'exchange', stages: PRE, resolutions: ['received', 'new_lender', 'dates_replanned', 'other'], note: "Contracts cannot be exchanged without the offer.", overlaps: "mortgage.status = awaiting already blocks pre_contract; the issue records the reason" },
  { kind: 'mortgage_condition_outstanding', group: 'mortgage', label: 'Mortgage condition outstanding', arisesFrom: 'a special condition on the offer: a retention, works, an occupier\'s consent, an indemnity approval, insurance, proof of deposit', gate: 'exchange', stages: PRE, resolutions: ['condition_satisfied', 'retention_agreed', 'lender_confirmed', 'evidence_provided', 'other'], note: "Exchanging with a condition unsatisfied risks the advance not being released on completion.", overlaps: "the mortgage review flags each special condition as a decision" },
  { kind: 'mortgage_offer_expiring', group: 'mortgage', label: 'Mortgage offer expiring', arisesFrom: "the offer expires before the matter is likely to be ready to exchange", gate: 'none', stages: PRE, resolutions: ['offer_extended', 'received', 'dates_replanned', 'new_lender', 'other'], note: "Lenders extend once, sometimes twice, for a few weeks. A re-issue means re-underwriting at current rates.", overlaps: "the deadline timer raises this 15 working days before expiry; the issue tracks the extension request" },
  { kind: 'mortgage_offer_expired', group: 'mortgage', label: 'Mortgage offer expired', arisesFrom: 'the offer lapsed before exchange', gate: 'exchange', stages: PRE, resolutions: ['received', 'new_lender', 'other'], note: "Requires a fresh application, valuation and offer, at current rates.", overlaps: "record mortgage_offer_withdrawn (the mortgage step reopens and blocks exchange); the issue tracks the re-application" },
  { kind: 'mortgage_offer_expiry_unknown', group: 'mortgage', label: "Offer expiry date not known", arisesFrom: "a mortgage offer read without an expiry date: expiry warnings cannot run until it is recorded", gate: 'none', stages: PRE, resolutions: ['expiry_recorded', 'other'], note: "Most offers run three to six months from issue. The date is on the offer or the lender's portal." },
  { kind: 'valuation_issue', group: 'mortgage', label: 'Valuation issue', arisesFrom: "a down-valuation, a valuer's retention or \"further reports required\" (roof, damp, timber), a nil valuation (spray foam, cladding, knotweed)", gate: 'exchange', stages: PRE, resolutions: ['price_reduced', 'buyer_covers_shortfall', 'new_lender', 'revaluation_upheld', 'specialist_report_clear', 'retention_agreed', 'accepted_as_is', 'other'], note: "Options: renegotiate, make up the shortfall, apply to another lender, or challenge the valuation. A price change must be reported to the lender and may change the offer." },
  { kind: 'lender_approval', group: 'mortgage', label: "Lender approval required", arisesFrom: "anything reportable to the lender: a price change, an indemnity policy, a retention, flood risk, a change of circumstances", gate: 'exchange', stages: PRE, resolutions: ['lender_confirmed', 'lender_conditions', 'revised_offer', 'new_lender', 'other'], note: "Raised automatically when a price change or indemnity needs the lender's confirmation, which takes days to weeks." },
  // ── money ──
  { kind: 'deposit_issue', group: 'money', label: 'Deposit issue', arisesFrom: "a deposit below 10%, a deposit funded by the related sale, funds not cleared, a gifted deposit without evidence", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deposit_agreed', 'funds_in_place', 'evidence_provided', 'other'], note: "A reduced deposit needs the seller's agreement in the contract, as does passing a deposit up the chain." },
  { kind: 'completion_funds_shortfall', group: 'money', label: 'Completion funds shortfall', arisesFrom: "the client balance is below the completion statement: SDLT underestimated, an ISA or bonus not released, a shortfall in the sale proceeds", gate: 'completion', stages: ['pre_exchange', ...POST_EX], resolutions: ['funds_in_place', 'evidence_provided', 'other'], note: "Before exchange, re-plan the funding. After exchange, a shortfall leads to a failed completion." },
  { kind: 'lender_funds_delayed', group: 'money', label: 'Lender funds delayed', arisesFrom: "the advance not released: certificate of title sent late, a condition unsatisfied, the lender's cut-off missed", gate: 'completion', stages: POST_EX, resolutions: ['received', 'completed_late', 'other'], note: "Most lenders need the certificate of title 5 working days before completion. A late advance incurs late completion interest.", overlaps: "the funds timer chases the lender from day 2" },
  { kind: 'redemption_statement_expired', group: 'money', label: 'Redemption statement out of date', arisesFrom: "the redemption statement expires before completion", gate: 'completion', stages: ['pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['received', 'other'], note: "Redeeming on an expired figure leaves the mortgage undischarged, as interest accrues daily. Ask the lender for a statement dated for completion." },
  // ── parties & chain ──
  { kind: 'chain_dependency', group: 'parties_chain', label: 'Chain dependency', arisesFrom: "another link in the chain is not ready: management pack, enquiries, mortgage, or a buyer who has withdrawn", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['chain_ready', 'dates_replanned', 'other'], note: "Confirm readiness with the solicitors, not the agents. Losing a link costs about 10 weeks." },
  { kind: 'seller_delay', context: true, group: 'parties_chain', label: 'Seller delay', arisesFrom: "the seller has not returned the protocol forms, signed the contract, supplied documents or given instructions", gate: 'none', stages: PRE, resolutions: ['received', 'dates_replanned', 'accepted_as_is', 'other'], note: "Records that the seller's side is the cause of the delay." },
  { kind: 'buyer_delay', context: true, group: 'parties_chain', label: 'Buyer delay', arisesFrom: "our client has not booked the survey, returned documents, paid the deposit or applied for the mortgage", gate: 'none', stages: PRE_ALL, resolutions: ['received', 'dates_replanned', 'other'], note: "Records that our client is the cause of the delay." },
  { kind: 'company_buyer_checks', group: 'funds_aml', label: 'Company buyer checks', arisesFrom: "a company buyer: Companies House, directors and PSCs, authority to buy, source of funds", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Identify every director and PSC as a client. The company's own money is the source of funds." },
  { kind: 'buy_to_let_conditions', group: 'mortgage', label: 'Buy-to-let conditions', arisesFrom: "a buy-to-let purchase: rental cover and letting conditions, a sitting tenancy, deposit protection, licensing", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "A sitting tenancy needs the lender's consent and the tenancy documents before exchange. Higher-rate SDLT applies." },
  { kind: 'new_build_pack', group: 'property', label: 'New build pack', arisesFrom: "a new build: the developer's contract, warranty cover note, planning and building regulations, roads and sewers agreements, CIL, completion on notice", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "The developer sets the exchange deadline. The lender will not lend without the warranty." },
  { kind: 'auction_conditions', group: 'other', label: 'Auction conditions', arisesFrom: "an auction sale or purchase: legal pack, special conditions, deposit on the fall of the hammer, completion deadline", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Contracts are exchanged on the fall of the hammer. All due diligence must be complete before the auction." },
  { kind: 'isa_bonus', group: 'money', label: 'ISA bonus', arisesFrom: "a Lifetime ISA or Help to Buy ISA: declarations, eligibility limits, and the bonus paid by the ISA manager", gate: 'completion', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "The ISA manager pays within 30 days of the declaration. The bonus is for completion, not the exchange deposit." },
  { kind: 'third_party_consent', group: 'parties_chain', label: "Third-party consent required", arisesFrom: "a landlord's licence to assign, a management company's or chargee's consent, Help to Buy redemption or consent, a shared ownership provider's consent", gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'accepted_as_is', 'other'], note: "Third parties set their own timescales and fees. A Help to Buy redemption needs a RICS valuation and 4 to 6 weeks." },
  { kind: 'document_execution_problem', group: 'parties_chain', label: 'Document execution problem', arisesFrom: "a deed not witnessed, a witness who is a party, a wrong name, an electronic signature not accepted by the other side or HMLR, a signatory abroad", gate: 'exchange', stages: ['contract_review', 'pre_exchange', ...POST_EX], resolutions: ['document_reexecuted', 'evidence_provided', 'other'], note: "The document must be re-executed. Allow for postage." },
  { kind: 'occupier_consent', group: 'parties_chain', label: 'Occupier consent required', arisesFrom: "an adult occupier (partner, adult child, lodger) who must sign a consent or deed of postponement for the lender", gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'condition_satisfied', 'other'], note: "A standard mortgage condition. The occupier needs separate legal advice." },
  { kind: 'probate_issue', group: 'parties_chain', label: 'Probate issue', arisesFrom: "the grant not issued, executors not all signing, an intestacy, a sale by a personal representative before the grant", gate: 'exchange', stages: PRE, resolutions: ['grant_obtained', 'evidence_provided', 'other'], note: "Everything except exchange can proceed before the grant, which takes from 12 weeks to many months." },
  { kind: 'power_of_attorney_issue', group: 'parties_chain', label: 'Power-of-attorney issue', arisesFrom: "an unregistered LPA, doubt about the donor's capacity, an attorney acting beyond their authority, an unregistered general power", gate: 'exchange', stages: PRE, resolutions: ['attorney_verified', 'evidence_provided', 'other'], note: "HMLR and lenders require the registered LPA (or certified copy) and evidence that it remains valid." },
  { kind: 'bankruptcy_insolvency', group: 'parties_chain', label: 'Bankruptcy / insolvency issue', arisesFrom: "a K16 bankruptcy search entry against the buyer, a bankruptcy restriction on the seller's title, a company seller in liquidation", gate: 'exchange', stages: PRE, resolutions: ['insolvency_cleared', 'evidence_provided', 'other'], note: "An entry against a borrower stops the lender. A trustee in bankruptcy must sign for an insolvent seller." },
  // ── the property itself ──
  { kind: 'survey_defect', group: 'property', label: 'Survey defect', arisesFrom: 'the client\'s survey (damp, roof, subsidence, electrics, asbestos, timber, knotweed, spray foam)', gate: 'exchange', stages: PRE, resolutions: ['price_reduced', 'works_before_exchange', 'retention_agreed', 'specialist_report_clear', 'accepted_as_is', 'other'], note: "Most renegotiations settle at 1% to 5% below the price. The lender may impose a retention (knotweed, spray foam)." },
  { kind: 'environmental_risk', group: 'property', label: 'Environmental risk', arisesFrom: 'environmental / flood / mining / radon reports the client and lender must accept', gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'lender_confirmed', 'specialist_report_clear', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: "Flood risk must be reported to the lender, who may withdraw. Confirm the property is insurable." },
  { kind: 'third_party_encumbrance', group: 'property', label: 'Third-party arrangement', arisesFrom: "a solar panel roof lease, a septic tank (general binding rules), overage, a s.106 agreement, a rentcharge, a guarantee requiring assignment", gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'lender_confirmed', 'works_before_exchange', 'indemnity_policy', 'accepted_as_is', 'other'], note: "A solar lease must be assignable and acceptable to the lender. A non-compliant septic tank must be replaced or reflected in the price." },
  { kind: 'document_missing', group: 'property', label: 'Document missing', arisesFrom: "FENSA, gas or electrical certificates, guarantees, the EPC or planning decision notices the seller cannot supply", gate: 'exchange', stages: PRE, resolutions: ['received', 'evidence_provided', 'indemnity_policy', 'accepted_as_is', 'other'], note: "Usually dealt with by indemnity or acceptance. It can indicate a wider building regulations problem." },
  { kind: 'disclosure_concern', group: 'property', label: 'Disclosure concern', arisesFrom: "TA6 answers that contradict the survey or searches, an undisclosed neighbour dispute, a complaint history, a death at the property", gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'price_reduced', 'accepted_as_is', 'other'], note: "Possible misrepresentation claim after completion. Raise further enquiries, then advise." },
  { kind: 'share_of_freehold', group: 'leasehold', label: 'Share of freehold', arisesFrom: "a flat sold with a share in the company that owns the freehold, or with the freehold held jointly by the leaseholders", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: "Required: the leasehold title, the freehold title, the share certificate, a signed stock transfer form, the articles and register of members, and up-to-date company filings. The lender usually needs both titles and the share." },
  { kind: 'mortgagee_sale', group: 'title', label: 'Sale by a lender or personal representative', arisesFrom: "buying from a lender in possession, a receiver or executors who never lived there", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'indemnity_policy', 'accepted_as_is', 'other'], note: "No reliable property forms and limited or no title guarantee. The power of sale must have arisen and be exercisable, and vacant possession must be given. Missing building regulations or planning evidence is usually covered by indemnity." },
  { kind: 'equity_loan_redemption', group: 'money', label: "Help to Buy equity loan", arisesFrom: "a Help to Buy equity loan (Homes England / Target) secured as a second charge, repaid on sale or remortgage", gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['received', 'evidence_provided', 'accepted_as_is', 'other'], note: "The repayment is the loan's share of market value on an independent RICS valuation (valid three months), applied for through the redemption portal. Homes England's administrator issues the redemption statement, and the charge is discharged after completion." },
  { kind: 'undervalue_transfer', group: 'title', label: 'Transfer at an undervalue', arisesFrom: "a sale or gift of equity below market value", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['indemnity_policy', 'lender_confirmed', 'evidence_provided', 'accepted_as_is', 'other'], note: "The transaction can be set aside if the seller becomes insolvent within five years (Insolvency Act 1986 s.339 / s.238). Usual protection: an insolvency act indemnity policy, the seller's solvency declaration, and the true price reported to the lender." },
  // ── completion ──
  { kind: 'completion_failure', group: 'completion', label: 'Completion failure', arisesFrom: "lender funds late, the CHAPS cut-off missed, chain money not received, keys not released", gate: 'completion', stages: ['pre_completion'], resolutions: ['completed_late', 'funds_in_place', 'other'], note: "Late completion interest under the standard conditions, then a notice to complete." },
  { kind: 'survey_report_outstanding', group: 'property', label: "Survey report outstanding", arisesFrom: "the client or agent says the survey has been carried out, but no report is on file", gate: 'none', stages: PRE, resolutions: ['received', 'accepted_as_is', 'other'], note: "Raised from an email or note. The surveyor reports to the client: request a copy. Nothing about the property's condition is recorded until the report is on file." },
  { kind: 'minor_party', group: 'parties_chain', label: "Client under 18", arisesFrom: "a date of birth on the ID, or the enrolment answer", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "A minor cannot hold a legal estate: a transfer to them takes effect as a declaration of trust. Adults hold on trust for them, or the purchase waits." },
  { kind: 'trust_client', group: 'funds_aml', label: "Trust as client", arisesFrom: "trustees buying or selling", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "Required: two or more trustees identified, the trust deed, the beneficial owners identified and the Trust Registration Service entry (MLR 2017 reg 30A)." },
  { kind: 'charity_terms', group: 'parties_chain', label: "Charity", arisesFrom: "a charity as seller or buyer", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "Charities Act 2011 s.122 statements in the contract and transfer. On a sale, the trustees' report from a qualified surveyor (s.119) and the best terms reasonably obtainable." },
  { kind: 'vulnerable_client', group: 'parties_chain', label: "Vulnerable client", arisesFrom: "age, illness, bereavement, language, or another person directing the transaction", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Record the vulnerability and the adjustments (contact method, plain letters, seeing them alone, an interpreter). Check for undue influence." },
  { kind: 'related_party', group: 'funds_aml', label: "Related-party sale", arisesFrom: "buyer and seller are family, employer and employee, or landlord and tenant; or the price is below market value", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['lender_confirmed', 'evidence_provided', 'accepted_as_is', 'other'], note: "Tell the lender (not at arm's length; any gifted equity is the deposit). SDLT is due on the actual consideration. Independent legal advice for the seller where pressure is possible. At an undervalue, insolvency risk if the seller is made bankrupt within five years (title insurance)." },
  { kind: 'referral_fee', group: 'other', label: "Referral fee", arisesFrom: "a fee paid to an agent, broker or introducer", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'other'], note: "The fee and who pays it must be disclosed to the client in writing before we act, and the client's interests must not be affected (SRA Code 5.1)." },
  { kind: 'retention_held', group: 'other', label: "Retention held", arisesFrom: "a retention agreed in the contract: snagging, an indemnity, an apportionment, a service charge year-end", gate: 'none', stages: ['exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['received', 'other'], note: "Hold on the ledger. Release when the condition is met, with the other side's written agreement." },
  { kind: 'complaint', group: 'other', label: 'Complaint', arisesFrom: "a client is dissatisfied with the service, the cost or the outcome", gate: 'none', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Acknowledge, investigate under the firm's procedure and reply in writing within eight weeks. The final letter names the Legal Ombudsman and its time limits." },
  { kind: 'joint_client_conflict', group: 'parties_chain', label: "Joint client conflict", arisesFrom: "one joint client authorises exchange and another withdraws it, or they separate and give different instructions", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Joint clients have no confidentiality from each other. If their instructions cannot be reconciled we may have to cease acting for one or both (SRA Code 6.2). No exchange until both give the same instructions." },
  { kind: 'seller_identity_risk', group: 'funds_aml', label: 'Seller identity risk', arisesFrom: "register indicators of seller impersonation: no mortgage, an owner's address elsewhere or abroad, long ownership", gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Ask the seller's solicitor how they verified their client's identity and ownership, and check the firm on the SRA register. The buyer's firm is liable if the money is paid to an impostor (Dreamvar)." },
  { kind: 'co_ownership_advice', group: 'parties_chain', label: 'Co-ownership advice', arisesFrom: "buyers contributing unequal sums but holding as joint tenants", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['accepted_as_is', 'evidence_provided', 'other'], note: "Joint tenants: the survivor takes all on a death, and on separation each is presumed to own half (Stack v Dowden). Advise a tenancy in common with a declaration of trust, or record an informed choice of joint tenancy." },
  { kind: 'cgt_flag', group: 'other', label: 'Capital Gains Tax flag', arisesFrom: "the seller's answers: not their main home throughout, or not UK resident", gate: 'none', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['accepted_as_is', 'other'], note: "Tell the client in writing that a 60-day report and payment may be due and that they should consult an accountant. Do not give tax advice or a figure." },
  { kind: 'contract_term', group: 'parties_chain', label: 'Contract term', arisesFrom: "a non-standard special condition: late completion compensation excluded, a short notice to complete, no requisitions, the buyer relying on its own survey, a conditional contract, a sale \"as seen\"", gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'lender_confirmed', 'accepted_as_is', 'other'], note: "Ask for it to be amended or struck out. If it remains, advise the client in writing before signing and tell the lender where it affects the security." },
  { kind: 'client_change', group: 'parties_chain', label: "Change of clients", arisesFrom: "a client added or removed, before or after exchange: affects the contract and transfer, the lender, the funds and the tax", gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Before exchange: amend the draft contract and TR1, and retake instructions on ownership. After exchange: the contract binds every original buyer, so a change needs the seller's agreement (a deed of variation or assignment) and the lender's consent." },
  { kind: 'transaction_at_risk', group: 'parties_chain', label: 'Transaction at risk', arisesFrom: "a report that a party is withdrawing, the chain has broken or the sale has fallen through", gate: 'exchange', stages: PRE, resolutions: ['proceeding_confirmed', 'chain_ready', 'dates_replanned', 'accepted_as_is', 'other'], note: "Raised from an email or note. Confirm with the solicitors, not the agent. Abandoning the file is a separate step." },
  { kind: 'mortgage_at_risk', group: 'mortgage', label: 'Mortgage at risk', arisesFrom: "a change in the client's circumstances (job, income, credit), or a report that the lender is reconsidering", gate: 'exchange', stages: PRE, resolutions: ['lender_confirmed', 'new_lender', 'offer_extended', 'accepted_as_is', 'other'], note: "Raised from an email or note. A material change must be reported to the lender before exchange." },
  { kind: 'document_revised', group: 'other', label: 'Revised document', arisesFrom: "a new version of a document already read (revised contract, re-issued search, updated replies, an edited file in the case folder) received after that step was completed", gate: 'none', stages: PRE, resolutions: ['accepted_as_is', 'evidence_provided', 'other'], note: "The new version is filed and compared with the one it replaces. The changes are on the Documents tab." },
  { kind: 'unknown_correspondent', group: 'parties_chain', label: "Unknown sender", arisesFrom: "an email on the case from an unrecognised address: a spouse, a relative, a new agent, a fraudster", gate: 'none', stages: PRE, resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Nothing the sender says is the client's instruction until the client confirms it. Bank details from an unknown address are a common fraud." },
  { kind: 'survey_further_investigation', group: 'property', label: "Further investigation recommended", arisesFrom: "the survey or a specialist report recommends specialist investigation before exchange: damp, timber, drainage, structural, electrical, roof", gate: 'exchange', stages: PRE, resolutions: ['specialist_report_clear', 'accepted_as_is', 'price_reduced', 'retention_agreed', 'works_before_exchange', 'other'], note: "Raised from the survey, one per recommendation. A clear specialist report resolves it. The client's satisfaction with the property is a separate decision." },
  { kind: 'document_mismatch', group: 'other', label: "Document discrepancy", arisesFrom: "the same fact (price, names, address, title number, lender, completion date) differs between two documents or from the case record", gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'document_reexecuted', 'received', 'other'], note: "Checked after every document read. Resolves itself when the documents agree." },
  { kind: 'second_charge_consent', group: 'mortgage', label: 'Second charge / equity loan', arisesFrom: "a Help to Buy equity loan, shared equity or second lender behind the first charge; the first lender must consent and the second charge is postponed", gate: 'completion', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['lender_confirmed', 'evidence_provided', 'other'], note: "Required before completion: both lenders' consents, the deed of postponement and the second charge deed. Report the second loan under the first lender's instructions." },
  { kind: 'shared_ownership_terms', group: 'leasehold', label: 'Shared ownership lease', arisesFrom: "a housing association shared ownership lease (share bought, rent on the remainder, staircasing, nomination or pre-emption on sale, mortgagee protection clause)", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "The lease must be the model form with the mortgagee protection clause. The provider approves the buyer and the lender. Rent and service charge run from completion." },
  { kind: 'unrepresented_counterparty', group: 'parties_chain', label: 'Unrepresented other side', arisesFrom: "the buyer or seller on the other side has no solicitor", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "No undertakings can be taken. Identify the other party against their title (HMLR PG 67) and tell the lender. We cannot advise them." },
  { kind: 'court_order_transfer', group: 'parties_chain', label: 'Transfer under a court order', arisesFrom: "a transfer of equity on divorce, dissolution or separation under a court order", gate: 'completion', stages: ['instruction', 'pre_contract', 'pre_completion'], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: "Required: the sealed order; the lender's release of the outgoing owner, or a remortgage; the SDLT exemption and its reason; independent legal advice for the outgoing owner." },
  { kind: 'right_to_buy_terms', group: 'title', label: 'Right to Buy discount', arisesFrom: "a property bought under the Right to Buy within the last five years (discount repayment charge) or ten years (landlord's right of first refusal)", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "The discount is repayable on a sale within five years (tapering). Within ten years the property must first be offered to the former landlord. Both appear on the title as a charge and a restriction." },
  { kind: 'flying_freehold', group: 'title', label: 'Flying freehold', arisesFrom: "part of the property is over or under land in another title", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['indemnity_policy', 'deed_or_declaration', 'lender_confirmed', 'accepted_as_is', 'other'], note: "The lender's Part 2 instructions usually set a maximum proportion and require mutual rights of support, protection and access, or an indemnity policy." },
  { kind: 'commonhold_terms', group: 'title', label: 'Commonhold', arisesFrom: "a commonhold unit with a community statement and a commonhold association", gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: "Few lenders accept commonhold. The community statement, the association's accounts and the commonhold assessment replace the lease and management pack." },
  { kind: 'sdlt_basis', group: 'money', label: 'SDLT basis', arisesFrom: "the client's declaration at enrolment: first-time buyer relief, higher rates for an additional property, the non-UK resident surcharge", gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Confirm the basis before the return is filed. The client signs the return's declaration." },
  { kind: 'cdd_refresh', group: 'funds_aml', label: 'CDD refresh due', arisesFrom: "a client identified over a year ago on an open matter (LSAG 6.21 ongoing monitoring)", gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Repeat the electronic verification, confirm the address, refresh sanctions and PEP screening, and record it." },
  { kind: 'building_safety', group: 'leasehold', label: 'Building Safety Act', arisesFrom: "the management pack: a relevant building (11 m / 5 storeys) without a leaseholder deed of certificate or landlord's certificate, or with remediation outstanding", gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: "The lender requires the certificates (and possibly an EWS1) before it lends. The buyer inherits the leaseholder protections only if the certificate chain is intact." },
  { kind: 'file_locked', group: 'other', label: 'Password-protected file', arisesFrom: "a password-protected PDF (bank statements, ID scans, reports); the password usually arrives separately by email, text or phone", gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'other'], note: "The file cannot be read until it is unlocked. The unlocked copy is kept; the password is not." },
  { kind: 'send_failed', group: 'other', label: "Message not sent", arisesFrom: "an email, WhatsApp message, form or order refused by the mailbox or provider (expired Microsoft 365 connection, no address on the case, a provider outage)", gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['sent_another_way', 'evidence_provided', 'accepted_as_is', 'other'], note: "Recorded as a task, with the cause and the message to send manually." },
  { kind: 'other', group: 'other', label: 'Other', arisesFrom: "any other matter the case must wait for", gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'received', 'consent_obtained', 'dates_replanned', 'accepted_as_is', 'other'], note: '' },
];

/** Behaviour per kind (docs/case-model.md §5). Severity / escalation / owner / actions are the MLRO's and the head of conveyancing's to tune. */
const BEHAVIOUR: Record<IssueKind, { severity: IssueSeverity; workstreams: Workstream[]; threatens: Array<'exchange' | 'completion' | 'registration'>; actions: string[]; responsible: ResponsibleParty; escalateAfterWorkingDays: number | null }> = {
  title_defect: { severity: 'warning', workstreams: ['title'], threatens: ['exchange', 'registration'], actions: ["Identify the defect against the register", "Decide the route: indemnity, rectification, statutory declaration or first registration", "Raise the enquiry or request the deed", "Report to the lender if the title is unacceptable"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  title_restriction: { severity: 'warning', workstreams: ['title'], threatens: ['exchange', 'registration'], actions: ["Read the restriction's terms", "Request the certificate or consent required", "Chase the third party", "Confirm the AP1 will be accepted"], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  missing_easement: { severity: 'warning', workstreams: ['title'], threatens: ['exchange'], actions: ['Establish who owns the servient land', 'Request a deed of grant or a statutory declaration', 'Quote an indemnity policy', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  restrictive_covenant: { severity: 'warning', workstreams: ['title'], threatens: ['exchange'], actions: ["Decide between indemnity and consent before any approach to the covenantee", 'Quote the indemnity', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  boundary_discrepancy: { severity: 'warning', workstreams: ['title', 'survey'], threatens: ['exchange'], actions: ["Compare the title plan with the survey and particulars", 'Raise the enquiry', 'Consider a statutory declaration or a determined-boundary application', 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  missing_consent: { severity: 'warning', workstreams: ['title', 'leasehold'], threatens: ['exchange'], actions: ["Identify whose consent was required", "Decide between indemnity and retrospective consent", "Request the consent or quote the indemnity"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  lease_defect: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ["Check the lease against the UK Finance Handbook", 'Request a deed of variation or quote an indemnity', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  short_lease: { severity: 'critical', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ['Confirm the unexpired term', 'Check the lender\'s minimum', 'Advise on a s.42 notice served by the seller and assigned on completion', "Renegotiate if required"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  service_charge_issue: { severity: 'warning', workstreams: ['leasehold'], threatens: ['exchange'], actions: ["Obtain the demands and accounts", 'Agree a retention for planned works', 'Confirm arrears are cleared before completion'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  ground_rent_issue: { severity: 'warning', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ['Read the review clause', "Check the lender's requirements", 'Request a deed of variation or quote an indemnity'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  freeholder_info_outstanding: { severity: 'warning', workstreams: ['leasehold'], threatens: ['exchange'], actions: ['Chase the seller\'s solicitor for the pack', 'Confirm the fee has been paid', "Obtain the managing agent's expected date"], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  planning_permission_missing: { severity: 'warning', workstreams: ['searches', 'title'], threatens: ['exchange'], actions: ['Check the planning register', "Establish the date of the works and the enforcement period", "Decide between indemnity and retrospective consent before approaching the authority", 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  building_regs_missing: { severity: 'warning', workstreams: ['searches', 'survey'], threatens: ['exchange'], actions: ["Request the completion certificate, FENSA or Gas Safe certificate", "Quote an indemnity or obtain a regularisation certificate", "Report to the lender, which may require regularisation"], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  search_adverse_entry: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Read the entry against the property', 'Obtain a specialist report or an indemnity', "Report to the lender where required (flood)", 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  search_delayed: { severity: 'info', workstreams: ['searches'], threatens: ['exchange'], actions: ["Chase the provider or council", "Consider search indemnity if the lender permits", 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 5 },
  search_out_of_date: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Re-order or update the search', "Obtain the lender's agreement or a no-search indemnity"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  redemption_statement_expired: { severity: 'warning', workstreams: ['redemption'], threatens: ['completion'], actions: ["Request a redemption statement dated for completion"], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  enquiry_unanswered: { severity: 'info', workstreams: ['enquiries'], threatens: ['exchange'], actions: ["Chase the seller's solicitor in writing", "Escalate to the agent", 'Re-plan target dates'], responsible: 'seller_side', escalateAfterWorkingDays: 5 },
  enquiry_unsatisfactory: { severity: 'warning', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Raise the further enquiry', "Obtain the evidence by search or indemnity", 'Advise the client and record their decision'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  source_of_funds: { severity: 'warning', workstreams: ['source_of_funds'], threatens: ['exchange'], actions: ["Send the proof of funds form", 'Query the unusual transactions', "Record the MLRO's view where EDD applies"], responsible: 'client', escalateAfterWorkingDays: 5 },
  company_buyer_checks: { severity: 'warning', workstreams: ['id_aml', 'source_of_funds'], threatens: ['exchange'], actions: ["Check Companies House and filing history", "Identify every director and PSC", "Obtain the board resolution and signatories", "Evidence the company's source of funds"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  buy_to_let_conditions: { severity: 'warning', workstreams: ['mortgage', 'contract'], threatens: ['exchange'], actions: ["Confirm the offer is a buy-to-let product and check its conditions", "Obtain the tenancy, deposit protection and right-to-rent documents for a sitting tenant", "Check licensing with the council", "Include higher-rate SDLT on the statement"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  new_build_pack: { severity: 'warning', workstreams: ['contract', 'title'], threatens: ['exchange'], actions: ["Obtain the warranty cover note", "Obtain planning, building regulations, roads and sewers agreements and CIL", "Report the long-stop date and completion-on-notice terms to the client and lender", "Exchange by the developer's deadline"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  auction_conditions: { severity: 'warning', workstreams: ['contract', 'searches', 'title'], threatens: ['exchange'], actions: ["Review and report on the legal pack before the auction", "Advise the client on the special conditions, fees and premium", "Diarise the deposit and completion deadline"], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  isa_bonus: { severity: 'warning', workstreams: ['deposit', 'completion'], threatens: ['completion'], actions: ["Confirm eligibility against the scheme limits", "Obtain the signed investor declaration; send the conveyancer declaration or bonus claim", "Confirm the bonus is in client account before completion"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  aml_kyc_problem: { severity: 'critical', workstreams: ['id_aml'], threatens: ['exchange'], actions: ['Obtain the further identity evidence', "Carry out enhanced due diligence where required", "Obtain the MLRO's decision; consider reporting obligations"], responsible: 'mlro', escalateAfterWorkingDays: 5 },
  mortgage_offer_outstanding: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ["Chase the broker or lender", "Establish the outstanding underwriting requirement", 'Re-plan target dates'], responsible: 'client', escalateAfterWorkingDays: 5 },
  mortgage_condition_outstanding: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ["Satisfy the condition and report to the lender", "Obtain the lender's confirmation before exchange"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  mortgage_offer_expiring: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ["Contact the broker or lender", "Establish the extension requirements and timing", "Plan exchange and completion within the offer, or request a re-issue"], responsible: 'client', escalateAfterWorkingDays: 3 },
  mortgage_offer_expired: { severity: 'critical', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ["Obtain a fresh application, valuation and offer", "Notify the chain of the revised timetable"], responsible: 'client', escalateAfterWorkingDays: 3 },
  mortgage_offer_expiry_unknown: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ["Read the expiry date from the offer or the lender's portal", "Record it"], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  valuation_issue: { severity: 'warning', workstreams: ['mortgage', 'survey'], threatens: ['exchange'], actions: ["Obtain the valuation figure and reason", "Renegotiate, make up the shortfall, challenge, or change lender", 'Report a price change to the lender'], responsible: 'client', escalateAfterWorkingDays: 5 },
  lender_approval: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Report to the lender through the panel portal', "Obtain confirmation that the offer stands"], responsible: 'lender', escalateAfterWorkingDays: 5 },
  deposit_issue: { severity: 'warning', workstreams: ['deposit'], threatens: ['exchange'], actions: ["Agree a reduced deposit, or a deposit passed up the chain, in the contract", 'Confirm cleared funds before exchange'], responsible: 'client', escalateAfterWorkingDays: 5 },
  completion_funds_shortfall: { severity: 'critical', workstreams: ['completion', 'deposit'], threatens: ['completion'], actions: ['Recalculate the completion statement', "Identify the source of the shortfall funds and evidence it", "Warn the chain if completion may move"], responsible: 'client', escalateAfterWorkingDays: 2 },
  lender_funds_delayed: { severity: 'critical', workstreams: ['completion', 'mortgage'], threatens: ['completion'], actions: ["Chase the lender's completions team", 'Check the certificate of title and the conditions', 'Warn the seller\'s solicitor'], responsible: 'lender', escalateAfterWorkingDays: 1 },
  minor_party: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange'], actions: ["Confirm the date of birth", "Restructure: adults hold the legal title on trust for the minor, or the purchase waits", "Notify the lender (it will not lend to a minor)"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  trust_client: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Obtain the trust deed and check the trustees' power to buy or sell", "Identify every trustee and the beneficial owners", "Check the Trust Registration Service entry"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  charity_terms: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Check the charity's register entry and its power", "Obtain the s.119 surveyor's report (on a sale)", "Include the s.122 statements in the contract and transfer"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  vulnerable_client: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Record the adjustments agreed with the client", "See the client alone at least once and record it", "Confirm the instructions are the client's own"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  related_party: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Notify the lender and obtain its confirmation", "Record the actual consideration for SDLT", "Advise on independent legal advice and the undervalue risk"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  referral_fee: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Disclose the fee to the client in writing", "Record the client's acknowledgment"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  retention_held: { severity: 'warning', workstreams: ['contract'], threatens: ['completion'], actions: ["Hold the retention on the ledger", "Release it when the condition is met, with the other side's written agreement"], responsible: 'conveyancer', escalateAfterWorkingDays: 20 },
  complaint: { severity: 'warning', workstreams: ['contract'], threatens: ['completion'], actions: ['Acknowledge the complaint in writing', "Investigate under the firm's complaints procedure (by someone not involved, where possible)", "Reply in full within eight weeks, naming the Legal Ombudsman"], responsible: 'conveyancer', escalateAfterWorkingDays: 40 },
  joint_client_conflict: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange', 'completion'], actions: ["Tell each client what the other has said (no confidentiality between joint clients)", "If they cannot agree, consider whether we can act for either (SRA Code 6.2)", 'Record both instructions in writing'], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  seller_identity_risk: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Ask the seller's solicitor how they verified their client's identity and title (an enquiry)", "Check the seller's solicitor on the SRA register and Lawyer Checker", "Record the checks before the deposit is sent"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  co_ownership_advice: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Advise every buyer on joint tenancy and tenancy in common, separately if their interests differ", "Offer a declaration of trust recording the contributions", "Record the advice and their decision in writing"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  cgt_flag: { severity: 'info', workstreams: ['completion'], threatens: ['completion'], actions: ["Tell the client in writing that a CGT report and payment may be due within 60 days of completion", "Recommend advice from an accountant"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  contract_term: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Ask for the condition to be amended or struck out", "If it remains, advise the client in writing before signing", "Tell the lender if it affects the security"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  client_change: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange', 'completion'], actions: ["Amend the draft contract and transfer (TR1) to the new parties", "Take instructions from every client on ownership", 'Agree the change with the other side (after exchange: a deed of variation or assignment)'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  chain_dependency: { severity: 'warning', workstreams: ['chain'], threatens: ['exchange', 'completion'], actions: ["Obtain the chain position from the agents", 'Confirm with the solicitors, not the agents', 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 5 },
  seller_delay: { severity: 'info', workstreams: ['chain', 'enquiries'], threatens: ['exchange'], actions: ['Chase the seller\'s solicitor', "Escalate to the agent"], responsible: 'seller_side', escalateAfterWorkingDays: 5 },
  buyer_delay: { severity: 'info', workstreams: ['chain'], threatens: ['exchange'], actions: ["Tell the client what is outstanding and by when"], responsible: 'client', escalateAfterWorkingDays: 5 },
  third_party_consent: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Apply for the consent with the fee', 'Chase the third party', 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 10 },
  document_execution_problem: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange', 'completion', 'registration'], actions: ['Re-execute with a proper witness', 'Allow for the post'], responsible: 'client', escalateAfterWorkingDays: 3 },
  occupier_consent: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Identify every adult occupier', "Obtain the signed consent, with separate legal advice"], responsible: 'client', escalateAfterWorkingDays: 5 },
  probate_issue: { severity: 'warning', workstreams: ['chain', 'title'], threatens: ['exchange'], actions: ["Confirm the grant has been applied for and the expected date", "Progress all other steps", 'Re-plan target dates'], responsible: 'seller_side', escalateAfterWorkingDays: 15 },
  power_of_attorney_issue: { severity: 'warning', workstreams: ['title', 'id_aml'], threatens: ['exchange', 'registration'], actions: ["Obtain the registered LPA or certified copy", 'Verify the attorney', "Confirm the lender's acceptance"], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  bankruptcy_insolvency: { severity: 'critical', workstreams: ['id_aml', 'title'], threatens: ['exchange'], actions: ["Establish whether the entry is our client", "Obtain the trustee's signature or evidence of discharge", 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  survey_defect: { severity: 'warning', workstreams: ['survey'], threatens: ['exchange'], actions: ["Obtain the surveyor's estimate", "Renegotiate, or agree works or a retention", 'Record the client\'s decision'], responsible: 'client', escalateAfterWorkingDays: 5 },
  environmental_risk: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Obtain the further report', 'Check insurability', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  third_party_encumbrance: { severity: 'warning', workstreams: ['title', 'searches'], threatens: ['exchange'], actions: ["Obtain the agreement or lease", "Check assignability and the lender's requirements", 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  document_missing: { severity: 'info', workstreams: ['enquiries'], threatens: ['exchange'], actions: ["Ask the seller", 'Quote an indemnity', 'Advise the client'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  disclosure_concern: { severity: 'warning', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Raise the specific further enquiry', "Advise the client on misrepresentation", 'Record the client\'s decision'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  completion_failure: { severity: 'critical', workstreams: ['completion'], threatens: ['completion'], actions: ["Establish where the money is", "Agree the new time or date with the other side", 'Calculate late-completion interest', 'Consider a notice to complete'], responsible: 'conveyancer', escalateAfterWorkingDays: 1 },
  survey_report_outstanding: { severity: 'info', workstreams: ['survey'], threatens: ['exchange'], actions: ["Ask the client for the report (the surveyor sends it to them)", "File it on receipt", "Record nothing about the property's condition until the report is on file"], responsible: 'client', escalateAfterWorkingDays: 5 },
  transaction_at_risk: { severity: 'critical', workstreams: ['chain'], threatens: ['exchange', 'completion'], actions: ["Confirm the position with the other side's solicitor, not the agent", "Tell the client and record their instructions", "Incur no further disbursements until the position is confirmed", "Treat abandoning the file as a separate step"], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  mortgage_at_risk: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ["Ask the client what changed and when", "Confirm with the broker whether the offer stands", 'Report the change to the lender if an offer is issued', 'Do not exchange until the lender confirms'], responsible: 'client', escalateAfterWorkingDays: 3 },
  document_revised: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Open the new version and read what changed (Documents: Since The Last Read)", "Decide whether the change affects advice, enquiries or the report", 'Tell the client if it does'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  unknown_correspondent: { severity: 'info', workstreams: ['id_aml'], threatens: ['exchange'], actions: ["Identify the sender and set their role on the case contacts", "Do not treat what they say as the client's instruction until the client confirms it", "Verify by phone before acting on any instruction or bank details from them"], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  survey_further_investigation: { severity: 'warning', workstreams: ['survey'], threatens: ['exchange'], actions: ['Instruct the specialist named by the surveyor', "File the report on receipt", "Report the outcome to the client"], responsible: 'client', escalateAfterWorkingDays: 10 },
  document_mismatch: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Open both sources at the cited pages", "Decide which is right and have the other corrected", 'Record the outcome'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  second_charge_consent: { severity: 'warning', workstreams: ['mortgage', 'completion'], threatens: ['completion'], actions: ['Report the second loan to the first lender', 'Obtain both consents and the deed of postponement', "Have the second charge deed executed"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  shared_ownership_terms: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Check the lease is the model form with the mortgagee protection clause', "Obtain the provider's approval of the buyer and the lender", 'Advise on rent, staircasing and the resale nomination'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  unrepresented_counterparty: { severity: 'warning', workstreams: ['chain', 'id_aml'], threatens: ['exchange'], actions: ['Verify the other party against the title', 'Tell the lender', "Plan completion without undertakings"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  right_to_buy_terms: { severity: 'warning', workstreams: ['title', 'completion'], threatens: ['exchange', 'completion'], actions: ["Find the discount repayment charge and pre-emption restriction on the title", "Calculate the discount repayable at the completion date", "Offer the property to the former landlord if within ten years"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  flying_freehold: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ["Measure the flying part against the lender's limit", 'Check the title for rights of support, protection and access', 'Quote an indemnity policy'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  commonhold_terms: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ["Obtain the community statement and the association's accounts", 'Confirm the lender lends on commonhold'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  court_order_transfer: { severity: 'warning', workstreams: ['title', 'completion'], threatens: ['completion'], actions: ["Obtain the sealed order", "Obtain the lender's release of the outgoing owner, or a remortgage", "Record that no SDLT return is due (divorce or dissolution)", "Recommend independent legal advice for the outgoing owner"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  sdlt_basis: { severity: 'info', workstreams: ['completion'], threatens: ['registration'], actions: ["Check every buyer against the relief or surcharge conditions", 'Confirm the figure with the client before the return'], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  cdd_refresh: { severity: 'info', workstreams: ['id_aml'], threatens: ['completion'], actions: ["Repeat electronic verification", "Refresh PEP and sanctions screening", 'Record the review'], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  building_safety: { severity: 'warning', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ["Obtain the leaseholder deed of certificate and the landlord's certificate", "Ask the lender for its requirements (EWS1, remediation evidence)", 'Advise the client on the protections'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  file_locked: { severity: 'warning', workstreams: [], threatens: [], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  send_failed: { severity: 'warning', workstreams: [], threatens: [], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  other: { severity: 'warning', workstreams: [], threatens: ['exchange'], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  share_of_freehold: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Read both titles', "Obtain the share certificate, stock transfer form, articles and register of members", 'Report both titles and the share to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  mortgagee_sale: { severity: 'warning', workstreams: ['title', 'contract'], threatens: ['exchange'], actions: ['Confirm the power of sale has arisen and is exercisable', "Advise the client on the seller's limited knowledge", "Quote indemnities for what cannot be answered"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  equity_loan_redemption: { severity: 'warning', workstreams: ['completion'], threatens: ['exchange', 'completion'], actions: ["Ask the client to book the RICS valuation and apply to redeem", "Obtain the redemption statement before exchange", "Repay on completion and obtain the discharge"], responsible: 'client', escalateAfterWorkingDays: 10 },
  undervalue_transfer: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ["Quote an insolvency act indemnity", "Obtain the seller's solvency declaration", "Report the true price to the lender"], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
};

/** Kinds that are context: they never hold a gate or make a task. */
export const isContextKind = (kind: string): boolean => !!KIND_SPECS_BASE.find((k) => k.kind === kind && (k as { context?: boolean }).context);
export const ISSUE_KIND_SPECS: IssueKindSpec[] = KIND_SPECS_BASE.map((k) => ({ ...k, ...BEHAVIOUR[k.kind] }));

/** Time-based issues the timer raises itself (docs/case-model.md §6). */
export const MORTGAGE_EXPIRY_WARNING_DAYS = 30;
export const MORTGAGE_EXPIRY_CRITICAL_DAYS = 14;

export const ISSUE_KIND_SPEC: Record<IssueKind, IssueKindSpec> = Object.fromEntries(ISSUE_KIND_SPECS.map((s) => [s.kind, s])) as Record<IssueKind, IssueKindSpec>;

export const RESOLUTION_LABEL: Record<IssueResolution, string> = {
  price_reduced: 'price reduced',
  buyer_covers_shortfall: "buyer covers the shortfall",
  retention_agreed: 'retention agreed',
  works_before_exchange: "works completed by the seller before exchange",
  indemnity_policy: 'indemnity policy obtained',
  regularisation_certificate: 'regularisation certificate obtained',
  retrospective_consent: 'retrospective consent obtained',
  consent_obtained: 'consent obtained',
  specialist_report_clear: 'specialist report satisfactory',
  evidence_provided: "evidence provided",
  sent_another_way: "sent another way (post, by hand or own mailbox)",
  deed_or_declaration: 'deed or statutory declaration obtained',
  deed_of_variation: 'deed of variation completed',
  lease_extended: 'lease extended (or extension assigned)',
  restriction_complied: "restriction complied with (certificate or consent)",
  document_reexecuted: 'document re-executed',
  received: "received",
  offer_extended: 'offer extended by the lender',
  expiry_recorded: 'offer expiry date recorded',
  condition_satisfied: 'condition satisfied',
  new_lender: "new lender or fresh valuation",
  revaluation_upheld: 'valuation challenged and upheld',
  lender_confirmed: 'lender confirmed the offer stands',
  lender_conditions: 'lender confirmed the offer stands, with conditions',
  revised_offer: 'lender to issue a revised offer',
  chain_ready: 'chain confirmed ready',
  proceeding_confirmed: "transaction confirmed as proceeding",
  grant_obtained: 'grant of probate obtained',
  attorney_verified: 'attorney\'s authority verified',
  insolvency_cleared: "insolvency cleared (trustee, discharge or not our client)",
  deposit_agreed: "deposit agreed in the contract",
  funds_in_place: 'funds in place',
  completed_late: 'completed late',
  dates_replanned: 'target dates re-planned',
  accepted_as_is: 'client accepts as is (advised in writing)',
  other: 'other (see note)',
};

/** Resolutions that change the price (the machine records price_changed). */
export const PRICE_RESOLUTIONS: ReadonlySet<IssueResolution> = new Set(['price_reduced']);
/** Resolutions a lender must be told about on a lender-funded purchase (the machine raises a lender_approval issue). */
export const LENDER_NOTIFY_RESOLUTIONS: ReadonlySet<IssueResolution> = new Set(['price_reduced', 'indemnity_policy', 'retention_agreed']);
/** Resolutions that reopen the mortgage sub-flow (the current offer no longer applies). */
export const REOPENS_OFFER: ReadonlySet<IssueResolution> = new Set(['new_lender', 'revised_offer']);

/** What abandonment reason an issue of this group implies when it proves fatal (a person may override). */
export const FATAL_ABANDON_REASON_BY_GROUP: Record<IssueGroup, 'client_withdrew' | 'seller_withdrew' | 'chain_collapsed' | 'gazumped' | 'survey' | 'finance_failed' | 'conflict' | 'other'> = {
  title: 'other',
  leasehold: 'other',
  planning_regs: 'survey',
  searches: 'survey',
  enquiries: 'other',
  funds_aml: 'finance_failed',
  mortgage: 'finance_failed',
  money: 'finance_failed',
  parties_chain: 'chain_collapsed',
  property: 'survey',
  completion: 'other',
  other: 'other',
};

/** The name of an outcome on a button or a picker. */
export const RESOLUTION_TITLE: Record<IssueResolution, string> = {
  price_reduced: 'Price Reduced',
  buyer_covers_shortfall: "Shortfall Covered By Buyer",
  retention_agreed: 'Retention Agreed',
  works_before_exchange: "Works Completed By Seller",
  indemnity_policy: 'Indemnity Policy',
  regularisation_certificate: 'Regularisation Certificate',
  retrospective_consent: 'Retrospective Consent',
  consent_obtained: 'Consent Obtained',
  specialist_report_clear: 'Specialist Report Clear',
  evidence_provided: 'Evidence Provided',
  sent_another_way: 'Sent Another Way',
  deed_or_declaration: 'Deed Or Declaration',
  deed_of_variation: 'Deed Of Variation',
  lease_extended: 'Lease Extended',
  restriction_complied: 'Restriction Complied With',
  document_reexecuted: 'Document Re-Executed',
  received: 'Received',
  offer_extended: 'Offer Extended',
  expiry_recorded: 'Expiry Recorded',
  condition_satisfied: 'Condition Satisfied',
  new_lender: 'New Lender',
  revaluation_upheld: 'Valuation Upheld',
  lender_confirmed: 'Lender Confirmed Offer Stands',
  lender_conditions: 'Confirmed With Conditions',
  revised_offer: 'Revised Offer To Follow',
  chain_ready: 'Chain Ready',
  proceeding_confirmed: "Confirmed Proceeding",
  grant_obtained: 'Grant Obtained',
  attorney_verified: 'Attorney Verified',
  insolvency_cleared: 'Insolvency Cleared',
  deposit_agreed: 'Deposit Agreed',
  funds_in_place: 'Funds In Place',
  completed_late: 'Completed Late',
  dates_replanned: 'Dates Re-Planned',
  accepted_as_is: 'Accepted As Is',
  other: 'Other',
};

/**
 * What each outcome asks for when someone records it: the form differs by outcome, and the
 * machine refuses a person's resolution missing a required field. `cost` and `newPrice` land on
 * the issue's cost and the price; `paidBy` is who paid; everything else is kept on the event.
 * A `document` is a file on the case (picked, or uploaded there and then).
 */
export type ResolutionFieldType = 'money' | 'date' | 'text' | 'lender' | 'document' | 'confirm' | 'payer' | 'channel' | 'choice' | 'note';
export interface ResolutionField { key: string; label: string; type: ResolutionFieldType; required: boolean; options?: Array<[string, string]> }
const f = (key: string, label: string, type: ResolutionFieldType, required = true): ResolutionField => ({ key, label, type, required });
const PAYER = f('paidBy', 'Paid By', 'payer');
const ON = (label: string): ResolutionField => f('on', label, 'date', false);
const BY = (options: Array<[string, string]>, label = 'Confirmed By'): ResolutionField => ({ ...f('confirmedBy', label, 'choice', false), options });
const WHO_SAYS: Array<[string, string]> = [['solicitor', "Other Side's Solicitor"], ['agent', 'Estate Agent'], ['client', 'Our Client']];
/** What a paper costs and who paid: asked only where somebody pays. */
const PAID = (label: string): ResolutionField[] => [f('cost', label, 'money', false), f('paidBy', 'Paid By', 'payer', false)];
export const RESOLUTION_FIELDS: Record<IssueResolution, ResolutionField[]> = {
  price_reduced: [f('newPrice', 'New Price', 'money')],
  buyer_covers_shortfall: [f('cost', 'Shortfall', 'money')],
  retention_agreed: [f('cost', 'Retention', 'money'), { ...f('heldBy', 'Held By', 'choice', false), options: [['seller_solicitor', "Seller's Solicitor"], ['buyer_solicitor', "Buyer's Solicitor"], ['lender', 'Lender']] }, f('releasedWhen', 'Released When', 'text'), { ...PAYER, label: 'Retained From' }],
  works_before_exchange: [f('works', "Works Completed", 'text'), ON('Completed On'), f('documentId', 'Evidence', 'document', false), ...PAID('Cost')],
  indemnity_policy: [f('insurer', 'Insurer', 'text'), f('cover', 'Limit Of Indemnity', 'money', false), f('cost', 'Premium', 'money'), PAYER, f('documentId', 'Policy', 'document', false)],
  regularisation_certificate: [f('documentId', 'Certificate', 'document'), f('reference', 'Certificate Number', 'text', false), ON('Date Of Certificate'), ...PAID('Fee')],
  retrospective_consent: [f('documentId', 'Consent', 'document'), f('reference', 'Reference', 'text', false), ON('Date Of Consent'), ...PAID('Fee')],
  consent_obtained: [f('documentId', 'Consent', 'document'), ON('Date Of Consent'), ...PAID('Fee')],
  specialist_report_clear: [f('documentId', 'Report', 'document'), f('preparedBy', 'Prepared By', 'text', false), ON('Date Of Report')],
  evidence_provided: [f('documentId', 'Document', 'document'), ON('Received On')],
  deed_or_declaration: [f('documentId', 'Deed Or Declaration', 'document'), f('madeBy', 'Made By', 'text', false), ON('Dated'), ...PAID('Cost')],
  deed_of_variation: [f('documentId', 'Deed Of Variation', 'document'), ON('Dated'), ...PAID('Cost')],
  lease_extended: [f('newTerm', 'New Term', 'text'), f('documentId', 'Deed Or New Lease', 'document', false), ...PAID('Premium')],
  restriction_complied: [f('documentId', 'Certificate Or Consent', 'document'), ON('Dated')],
  document_reexecuted: [f('documentId', 'Re-Executed Document', 'document'), ON('Received On')],
  received: [f('documentId', "Document Received", 'document', false), ON('Received On')],
  offer_extended: [f('newExpiry', 'New Expiry', 'date'), f('documentId', "Lender's Confirmation", 'document', false)],
  expiry_recorded: [f('newExpiry', 'Expiry Date', 'date')],
  sent_another_way: [f('how', "How It Was Sent", 'channel'), ON('Sent On'), f('documentId', "Copy Sent", 'document', false)],
  condition_satisfied: [f('documentId', 'Evidence', 'document', false), ON('Satisfied On')],
  new_lender: [f('lender', 'New Lender', 'lender')],
  revaluation_upheld: [f('valuation', 'Valuation', 'money'), f('documentId', 'Valuation Report', 'document', false)],
  lender_confirmed: [ON('Date Of Reply'), f('documentId', "Lender's Reply", 'document', false)],
  lender_conditions: [f('conditions', 'Conditions (One Per Line)', 'note'), ON('Date Of Reply'), f('documentId', "Lender's Reply", 'document', false)],
  revised_offer: [ON('Date Of Reply'), f('documentId', "Lender's Reply", 'document', false)],
  chain_ready: [BY(WHO_SAYS), ON('Confirmed On')],
  proceeding_confirmed: [BY(WHO_SAYS), ON('Confirmed On'), f('documentId', "Written Confirmation", 'document', false)],
  grant_obtained: [f('documentId', 'Grant', 'document'), ON('Date Of Grant')],
  attorney_verified: [f('documentId', 'Registered LPA Or Deputy Order', 'document')],
  insolvency_cleared: [f('documentId', 'Evidence', 'document')],
  deposit_agreed: [f('deposit', 'Deposit Agreed', 'money')],
  funds_in_place: [f('amount', 'Amount', 'money', false), ON('Received On'), f('documentId', 'Evidence', 'document', false)],
  completed_late: [ON('Completed On'), f('compensation', 'Compensation Paid', 'money', false)],
  dates_replanned: [f('targetExchangeDate', 'Target Exchange', 'date', false), f('targetCompletionDate', 'Target Completion', 'date', false)],
  accepted_as_is: [ON('Advised On'), f('documentId', 'Letter Of Advice', 'document', false), f('advised', 'Client Advised In Writing', 'confirm')],
  other: [],
};
/** What the written record of an outcome is called, where the outcome needs one. */
export const RESOLUTION_NOTE: Partial<Record<IssueResolution, string>> = { accepted_as_is: 'Advice Given', other: 'How It Was Resolved' };
/** Kinds closed by their own action (Try Again, the password), not by the resolve form. */
export const FORMLESS_KINDS: ReadonlySet<IssueKind> = new Set(['file_locked']);
/** Outcomes whose note is required (the only record of what happened). */
export const NOTE_REQUIRED: ReadonlySet<IssueResolution> = new Set(['other', 'accepted_as_is']);
/** What recording the outcome does to the rest of the case, in a few words. */
export const RESOLUTION_EFFECT: Partial<Record<IssueResolution, string>> = {
  price_reduced: 'Updates the price',
  indemnity_policy: "Adds a task to notify the lender",
  retention_agreed: "Adds a task to notify the lender",
  new_lender: 'Sets the current offer aside',
  revised_offer: 'Sets the current offer aside until the revised offer is reviewed',
  lender_conditions: 'Adds a task for each condition',
  offer_extended: 'Moves the offer expiry',
  expiry_recorded: 'Sets the offer expiry',
  sent_another_way: "Records it as sent and continues the case",
  dates_replanned: 'Moves the target dates',
};
/** The working days an issue of this kind is given to be sorted, when nobody sets a date. */
export const resolveWithinWorkingDays = (kind: IssueKind): number => ISSUE_KIND_SPEC[kind]?.escalateAfterWorkingDays ?? 10;

/** A kind's name on a chip: short, Title Case. */
export const ISSUE_CHIP: Record<IssueKind, string> = {
  minor_party: "Minor", trust_client: "Trust", charity_terms: "Charity", vulnerable_client: "Vulnerable", related_party: "Related Party", referral_fee: "Referral Fee", retention_held: "Retention", client_change: 'Client Change', contract_term: 'Contract Term', cgt_flag: 'CGT Flag', co_ownership_advice: 'Co-Ownership', seller_identity_risk: 'Seller Identity', joint_client_conflict: 'Client Conflict', complaint: 'Complaint',
  company_buyer_checks: 'Company Buyer', buy_to_let_conditions: 'Buy To Let', new_build_pack: 'New Build', auction_conditions: 'Auction', isa_bonus: 'ISA Bonus',
  second_charge_consent: 'Second Charge', shared_ownership_terms: 'Shared Ownership', unrepresented_counterparty: 'Unrepresented', court_order_transfer: 'Court Order',
  right_to_buy_terms: 'Right To Buy', flying_freehold: 'Flying Freehold', commonhold_terms: 'Commonhold', sdlt_basis: 'SDLT', cdd_refresh: 'CDD Refresh',
  building_safety: 'Building Safety', title_defect: 'Title', title_restriction: 'Restriction', missing_easement: 'Easement', restrictive_covenant: 'Covenant',
  boundary_discrepancy: 'Boundary', missing_consent: 'Consent', lease_defect: 'Lease', short_lease: 'Short Lease', service_charge_issue: 'Service Charge',
  ground_rent_issue: 'Ground Rent', freeholder_info_outstanding: 'Management Pack', planning_permission_missing: 'Planning', building_regs_missing: 'Building Regs',
  search_adverse_entry: 'Search', search_delayed: 'Search Delayed', enquiry_unanswered: 'Enquiry', enquiry_unsatisfactory: 'Enquiry', source_of_funds: 'Source Of Funds',
  aml_kyc_problem: 'AML', mortgage_offer_outstanding: 'Mortgage Offer', mortgage_condition_outstanding: 'Mortgage Condition', mortgage_offer_expiring: 'Offer Expiring',
  mortgage_offer_expired: 'Offer Expired', mortgage_offer_expiry_unknown: 'Offer Expiry', search_out_of_date: 'Search Out Of Date', redemption_statement_expired: 'Redemption Statement', valuation_issue: 'Valuation', lender_approval: "Notify Lender", deposit_issue: 'Deposit',
  completion_funds_shortfall: 'Shortfall', lender_funds_delayed: 'Lender Funds', chain_dependency: 'Chain', seller_delay: 'Seller Delay', buyer_delay: 'Buyer Delay',
  third_party_consent: 'Consent', document_execution_problem: 'Signing', occupier_consent: 'Occupier', probate_issue: 'Probate', power_of_attorney_issue: 'Attorney',
  bankruptcy_insolvency: 'Insolvency', survey_defect: 'Survey', environmental_risk: 'Environmental', third_party_encumbrance: 'Encumbrance', document_missing: 'Missing Document',
  disclosure_concern: 'Disclosure', completion_failure: 'Completion', survey_further_investigation: 'Further Investigation', survey_report_outstanding: 'Survey Report',
  transaction_at_risk: 'At Risk', mortgage_at_risk: 'Mortgage At Risk', unknown_correspondent: 'Unknown Sender', document_revised: 'Revised Document',
  document_mismatch: 'Mismatch', file_locked: 'Locked File', send_failed: "Not Sent", other: 'Issue',
  share_of_freehold: 'Share Of Freehold', mortgagee_sale: 'Lender Or Executor Sale', equity_loan_redemption: 'Equity Loan', undervalue_transfer: 'Undervalue',
};

/**
 * What a person does about an issue, from the issue itself (docs/spec/issues.md "Next steps"):
 * write to someone (drafted from the case, edited, sent, logged on the issue), agree new dates,
 * mark it negotiating, or say it has fallen through. Every issue has at least one, so the form is
 * never just an outcome picker.
 */
export type IssueStep =
  | { id: string; kind: 'message'; to: MessageParty; label: string; /** What the message must do (the drafter's brief). */ purpose: string; /** The same, as a sentence, when there is no drafter; `{issue}` is the issue's title. */ sentence: string; /** Set wording (a statutory notice): it goes as written, never redrafted. */ fixed?: boolean }
  | { id: 'dates'; kind: 'dates'; label: string }
  | { id: 'negotiating'; kind: 'negotiating'; label: string }
  | { id: 'fatal'; kind: 'fatal'; label: string }
  /** Record what settles it (the grant, the consent, the evidence): the resolve form, opened on that outcome with its fields (a file is uploaded there). */
  | { id: string; kind: 'outcome'; label: string; icon: StepIcon; resolution: IssueResolution }
  /**
   * Do something on the case: one engine command, from a small form in place. `args` values '$issue' and
   * '$party' are the issue's id and party; `fields` are asked for and added. `log` is noted on the issue
   * after (a command that is not about the issue); `resolves` closes it with that outcome.
   */
  | { id: string; kind: 'action'; label: string; icon: StepIcon; command: string; args?: Record<string, unknown>; fields?: StepField[]; confirm?: string; danger?: boolean; log?: string; resolves?: IssueResolution; /** Put before the note (what was done: "Recall requested from our bank"). */ prefix?: string };
export type StepIcon = 'doc' | 'check' | 'money' | 'refer' | 'case' | 'people' | 'calendar' | 'shield' | 'stop' | 'pause' | 'search';
export interface StepField { key: string; label: string; type: 'text' | 'note' | 'date' | 'money' | 'names'; required?: boolean; /** A date field's default, in working days from today. */ inWorkingDays?: number }
/** Who an issue can be referred to inside the firm. */
export const REFER_TO = ['mlro', 'partner', 'colp'] as const;
export type ReferTo = (typeof REFER_TO)[number];
export const REFER_LABEL: Record<ReferTo, string> = { mlro: "MLRO", partner: "Partner", colp: "COLP" };

const msg = (to: MessageParty, label: string, purpose: string, sentence: string): IssueStep => ({ id: `msg:${to}:${label.toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'message', to, label, purpose, sentence });
const ASK_OTHER_SIDE = msg('seller_solicitor', "Write To Other Side", "Raise the issue and ask how and when it will be resolved", "We refer to {issue}. Please confirm how and when your client will resolve it.");
const UPDATE_CLIENT = msg('client', "Update Client", "State the issue, what we are doing and when they will next hear from us", "An issue has arisen on your transaction: {issue}. We are dealing with it and will update you when we have a response.");
const ASK_CLIENT = msg('client', "Ask Client", "State the point raised on the client's sale and request what is needed to answer it", "A point has been raised on your sale: {issue}. Please send any documents or information you have on this so that we can reply.");
const TELL_OTHER_SIDE = msg('seller_solicitor', "Update Other Side", "State that we are taking our client's instructions and will revert", "We refer to {issue}. We are taking our client's instructions and will revert.");
const DATES: IssueStep = { id: 'dates', kind: 'dates', label: "Agree New Dates" };
const NEGOTIATING: IssueStep = { id: 'negotiating', kind: 'negotiating', label: 'Mark Negotiating' };
const FATAL: IssueStep = { id: 'fatal', kind: 'fatal', label: "Record Fall-Through" };

/** One outcome can be offered under different names (Client Accepts It, Client Advised In Writing): the name keeps their ids apart. */
const outcome = (label: string, resolution: IssueResolution, icon: StepIcon = 'doc', named = false): IssueStep => ({ id: named ? `out:${resolution}:${label.toLowerCase().replace(/[^a-z]+/g, '_')}` : `out:${resolution}`, kind: 'outcome', label, icon, resolution });
const NOTE = (label = "Reason", required = true): StepField => ({ key: 'note', label, type: 'note', required });
/** Hand it to someone in the firm: it stays on the Tasks list, chipped as theirs. */
const refer = (to: ReferTo, label = `Refer To ${REFER_LABEL[to]}`): IssueStep => ({ id: `refer:${to}`, kind: 'action', label, icon: to === 'mlro' ? 'shield' : 'refer', command: 'update_issue', args: { issueId: '$issue', status: '$status', referredTo: to }, fields: [NOTE("Decision Required")] });
/** A date it must be dealt with by (the complaint's eight weeks, the grant expected). */
const deadline = (label: string, days: number | null): IssueStep => ({ id: `deadline:${label.toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'action', label, icon: 'calendar', command: 'update_issue', args: { issueId: '$issue', status: '$status', dateLabel: label }, fields: [{ key: 'resolveBy', label: 'Date', type: 'date', required: true, ...(days ? { inWorkingDays: days } : {}) }, NOTE('Note', false)] });
const closeCase = (reason: AbandonReasonLike, label = "Close Case"): IssueStep => ({ id: `close:${reason}`, kind: 'action', label, icon: 'stop', command: 'abandon_matter', args: { reason }, fields: [{ key: 'detail', label: "Reason", type: 'note', required: true }], danger: true, confirm: "The case stops. Nothing further is sent or chased. Any money held becomes a task to account for." });
const TAKE_OVER: IssueStep = { id: 'take_over', kind: 'action', label: 'Take Over Manually', icon: 'pause', command: 'mark_manual_handling', fields: [{ key: 'reason', label: "Reason", type: 'note', required: true }], log: "Taken over manually" };
/** An ID check for the person it is about when they have their own check on the case (a co-client, a donor, an attorney); otherwise the clients'. */
const ID_CHECK: IssueStep = { id: 'id_check', kind: 'action', label: "Send ID Check", icon: 'people', command: 'request_id_check', args: { party: '$partyCheck' }, fields: [{ key: 'email', label: "Email (If Not On Case)", type: 'text', required: false }], log: 'ID check sent' };
const POF: IssueStep = { id: 'pof', kind: 'action', label: "Request Proof Of Funds", icon: 'money', command: 'request_proof_of_funds', fields: [{ key: 'noteToClient', label: "Evidence Required", type: 'note', required: false }], log: "Proof of funds requested" };
const ENQUIRY: IssueStep = { id: 'enquiry', kind: 'action', label: "Raise Enquiry", icon: 'search', command: 'raise_enquiry', args: { origin: { issueId: '$issue' } }, fields: [{ key: 'subject', label: "Enquiry", type: 'note', required: true }] };
const CHANGE_CLIENTS: IssueStep = { id: 'set_clients', kind: 'action', label: "Change Clients", icon: 'people', command: 'set_clients', fields: [{ key: 'names', label: "Current Clients (Comma Separated)", type: 'names', required: true }, { key: 'reason', label: "Reason", type: 'note', required: false }], log: 'Clients changed' };
type AbandonReasonLike = 'client_withdrew' | 'conflict' | 'client_died' | 'capacity' | 'aml' | 'fraud_suspected' | 'other';
/** Something done off the system (a call, a report to the police), recorded on the issue with its reference. */
const DONE_WAS: Record<string, string> = {
  "Record Requisitions Answered": "Answered Requisitions",
  "Record Cancellation Application (CCT / CCD)": "Applied For Cancellation (CCT / CCD)",
  "Record Correction Application": "Applied For Correction",
  "Record Price Apportioned Between England And Wales": "Apportioned Price Between England And Wales",
  "Record Freeze Request To Receiving Bank": "Asked Receiving Bank To Freeze Funds",
  "Record Agreement Assigned": "Assigned Agreement",
  "Record Share Of Floor Area": "Calculated Share Of Floor Area",
  "Record Managing Agent Chased": "Chased Managing Agent",
  "Record Building Safety Regulator Register Check": "Checked Building Safety Regulator Register",
  "Record Charity Register Check": "Checked Charity Register",
  "Record Companies House Check": "Checked Companies House",
  "Record Companies House Check On Company": "Checked Company At Companies House",
  "Record ID Check On Register": "Checked ID On Register",
  "Record Offer And Handbook Part 2 Check": "Checked Offer And Handbook Part 2",
  "Record Entry Compared With Client": "Compared Entry With Client",
  "Record Highway Plan Compared With Title Plan": "Compared Highway Extent Plan With Title Plan",
  "Record Incentives Compared With Offer": "Compared Incentives With Offer",
  "Record Assignment Of Notice": "Completed Assignment Of Notice",
  "Record Client's Independent Legal Advice": "Confirmed Client's Independent Legal Advice",
  "Record Occupier's Independent Legal Advice": "Confirmed Occupier Took Independent Legal Advice",
  "Record Property Vacant On Completion": "Confirmed Property Vacant On Completion",
  "Record Contact With Family Or Attorney": "Contacted Family Or Attorney",
  "Record Contact With Trustee Or Official Receiver": "Contacted Trustee Or Official Receiver",
  "Record Money Frozen": "Froze Money Held",
  "Record Notice Of Assignment Given": "Gave Notice Of Assignment",
  "Record Disputed Amount Held Back": "Held Back Disputed Amount",
  "Record Owner Identified To Restriction Standard": "Identified Owner To Restriction Standard",
  "Record Charities Act Statements Included": "Included Charities Act Statements",
  "Record Application Lodged Again": "Lodged Application Again",
  "Record Possessory Application Lodged": "Lodged Possessory Application",
  "Record Upgrade Application Lodged": "Lodged Upgrade Application",
  "Record Fresh Priority Search": "Made Fresh Priority Search",
  "Record Searches With Both Councils": "Made Searches With Both Councils",
  "Record Tracing Search": "Made Tracing Search",
  "Record Insurer Notified": "Notified Insurer",
  "Record Buildings Insurance Quote": "Obtained Buildings Insurance Quote",
  "Record Client's Agreement To Disclose": "Obtained Client's Agreement To Disclose",
  "Record Client's Consent To Report": "Obtained Client's Consent To Report",
  "Record Official Copies Of Other Title": "Obtained Official Copies Of Other Title",
  "Record Signed Occupier Waiver": "Obtained Signed Occupier Waiver",
  "Record Index Map Search Ordered (SIM)": "Ordered Index Map Search (SIM)",
  "Record Land Charges Searches Ordered (K15)": "Ordered Land Charges Searches (K15)",
  "Record Mining Report Ordered (CON29M)": "Ordered Mining Report (CON29M)",
  "Record Mundic Screening Ordered (RICS Stage 1)": "Ordered Mundic Screening (RICS Stage 1)",
  "Record Commission Paid To Site Owner": "Paid Commission To Site Owner",
  "Record Call To Client On Verified Number": "Phoned Client On Verified Number",
  "Record Call To Seller's Solicitor": "Phoned Seller's Solicitor",
  "Record Plan For Both Registrations": "Planned Both Registrations",
  "Record SDLT Alternative Finance Relief": "Planned SDLT Alternative Finance Relief",
  "Record First Transfer Prepared (Seller To Bank)": "Prepared First Transfer (Seller To Bank)",
  "Record Client's Written Consent": "Received Client's Written Consent",
  "Record Cash Refused Or Returned": "Refused Or Returned Cash",
  "Record Keys Released": "Released Keys",
  "Record Report To OFSI": "Reported To OFSI",
  "Record Report To Report Fraud": "Reported To Report Fraud",
  "Record Certificate Or Consent Requested": "Requested Certificate Or Consent",
  "Record Recall Requested From Bank": "Requested Recall From Bank",
  "Record Redemption Figure Requested": "Requested Redemption Figure",
  "Record Second Lender's Consent Or Figure Requested": "Requested Second Lender's Consent Or Redemption Figure",
  "Record Withdrawal Requested From Cautioner": "Requested Withdrawal From Cautioner",
  "Record Redemption Money Sent Again": "Resent Redemption Money",
  "Record Meeting With Client Alone": "Saw Client Alone",
  "Record Epitome Sent To Buyer's Solicitor": "Sent Epitome To Buyer's Solicitor",
  "Record File Sent To New Firm": "Sent File To New Firm",
  "Record Legal Pack Sent To Auctioneer": "Sent Legal Pack To Auctioneer",
  "Record Race Terms Sent To All Buyers' Solicitors": "Sent Race Terms To All Buyers' Solicitors",
  "Record Title And Undertakings Sent": "Sent Title And Undertakings",
  "Record Notice Served On Tenant": "Served Notice On Tenant",
  "Record Separate Lawyers And Files": "Set Up Separate Lawyers And Files",
  "Record Lease Or Co-Ownership Agreement Signed": "Signed Lease Or Co-Ownership Agreement",
  "Record Attorney Told Power Has Ended": "Told Attorney Power Has Ended",
  "Record Contact Attempts": "Tried All Contact Details",
  "Record Details Verified By Phone": "Verified Details By Phone",
};
const done = (label: string, field: string, icon: StepIcon = 'check'): IssueStep => ({ id: `done:${(DONE_WAS[label] ?? label).toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'action', label, icon, command: 'update_issue', args: { issueId: '$issue', status: '$status' }, fields: [{ key: 'note', label: field, type: 'text', required: true }], prefix: label.replace(/^Record /, '') });
const INDEMNITY = outcome("Record Indemnity Policy", 'indemnity_policy', 'shield');
const REDUCE = outcome("Record Price Reduction", 'price_reduced', 'money');
const ACCEPTS = (label = "Record Client Acceptance"): IssueStep => outcome(label, 'accepted_as_is', 'check', true);
const EVIDENCE = (label: string): IssueStep => outcome(label, 'evidence_provided', 'doc', true);
const LENDER_OK = outcome("Upload Lender's Response", 'lender_confirmed');
const TELL_LENDER = msg('lender', "Report To Lender", "Report the point under the Lenders' Handbook (or the lender's own instructions) and ask whether the lender will proceed", "We report the following under the Lenders' Handbook: {issue}. Please confirm that you are content to proceed.");
/** The lender's reply that settles nothing yet: what it asks for, or that it will not lend. The issue stays, and the next step follows from it. */
const LENDER_ASKS: IssueStep = { id: 'reply:information', kind: 'action', label: "More Information Required", icon: 'search', command: 'update_issue', args: { issueId: '$issue', status: '$status', lenderReply: 'information' }, fields: [{ key: 'note', label: "Information Requested", type: 'note', required: true }] };
const LENDER_DECLINES: IssueStep = { id: 'reply:declined', kind: 'action', label: "Declined", icon: 'stop', command: 'update_issue', args: { issueId: '$issue', status: '$status', lenderReply: 'declined' }, fields: [{ key: 'note', label: "Reason Given", type: 'note', required: true }] };
const SPECIALIST = outcome("Upload Specialist Report", 'specialist_report_clear');

const STEPS_BY_KIND: Partial<Record<IssueKind, IssueStep[]>> = {
  // Someone the case does not know wrote in: never act on it until we know who they are (a changed account is the classic fraud).
  unknown_correspondent: [
    done("Record Call To Client On Verified Number", "Client's Response", 'people'),
    msg('client', "Ask Client To Identify Sender", "Ask the client whether they know the sender, without repeating anything the email asks for", "We have received an email about your matter from a sender not known to us: {issue}. Please confirm whether you know them. Do not reply to them or act on any request they make until you have spoken to us."),
    refer('colp', "Report Suspected Fraud To COLP"),
    outcome("Confirm Sender Genuine", 'other', 'check', true),
    outcome("Confirm Not Genuine, Not Acted On", 'other', 'stop', true),
  ],
  // A file came in again with different content: does it change advice, enquiries or the report?
  document_revised: [
    msg('client', "Notify Client Of Change", "State what the revised document changes and whether it affects the client", "We have received a revised document on your matter: {issue}. We have reviewed the changes and will tell you if you need to take any action."),
    msg('seller_solicitor', "Query Change With Other Side", "Ask what changed in the revised document and why", "We have received a revised document: {issue}. Please confirm what has changed and why."),
    outcome("Confirm No Effect", 'other', 'check', true),
  ],
  // What is public is read at Companies House; the client is asked only for what is not (companies keep no register of owners of their own since November 2025).
  company_buyer_checks: [
    done("Record Companies House Check", "Number, Status, Directors, Owners, Charges", 'search'),
    msg('client', "Request Company Authority", "Request the signed board minute approving the purchase, the signatories, the name and contact details of each director and of anyone who owns more than a quarter of the company (for identity checks), and whether the lender has required a personal guarantee. Do not request anything on the public record at Companies House", "Please send us the signed board minute approving this purchase and confirm who will sign for the company. We must also verify the identity of each director and of anyone who owns more than a quarter of the company: please provide their name, email address and phone number. If your lender requires a personal guarantee, please confirm from whom."),
    EVIDENCE("Upload Board Minute"), ID_CHECK, refer('mlro'),
  ],
  // The letting terms are in the offer and Part 2 of the Handbook: the lender is written to only where those leave a doubt.
  buy_to_let_conditions: [
    done("Record Offer And Handbook Part 2 Check", "Letting Terms", 'doc'),
    msg('client', "Advise On Letting Terms", "State the lender's letting conditions and what the client must do (permitted tenancy, licensing, deposit scheme, gas and electrical certificates)", "Your lender permits the property to be let on these conditions: {issue}. Any tenancy you grant must comply with them."),
    msg('lender', "Query Letting Terms With Lender", "State that the offer and Part 2 of the Handbook do not settle the letting point, identify the point and request instructions", "The offer and your Part 2 instructions do not settle the following point on letting the property: {issue}. Please confirm your instructions."),
    EVIDENCE("Upload Consent Or Tenancy"), ACCEPTS("Record Written Advice"),
  ],
  // The developer completes the incentives form; the lender is told only if it asks for a copy or the figures differ from its offer.
  new_build_pack: [
    msg('seller_solicitor', "Request Incentives Form", "Request the completed UK Finance disclosure form showing every incentive, and the warranty cover note", "Please send us the completed UK Finance disclosure form, showing the price and every incentive offered to our client, and the new home warranty cover note."),
    ENQUIRY, EVIDENCE("Upload Warranty And Pack"),
    done("Record Incentives Compared With Offer", "Same Or Different, And Whether Lender Requires A Copy", 'check'),
    msg('lender', "Report Incentives To Lender", "Send the developer's disclosure form, because Part 2 requires it or because the price or incentives differ from the offer; state which, and request instructions", "We attach the developer's disclosure form for this purchase. Please compare it with your offer and confirm your instructions."),
    deadline("Exchange Deadline", 20), ACCEPTS("Record Written Advice"),
  ],
  auction_conditions: [
    msg('client', "Report On Legal Pack", "Report on the legal pack before the sale. Traditional auction: the buyer is bound on the fall of the hammer and completion is usually 20 working days later. Modern-method auction: a reservation fee is paid, the buyer is bound only on exchange, and the fee is lost if they withdraw or run out of time. Then the special conditions, the buyer's premium and costs, and the need for the mortgage and funds to be in place", "Before you bid, note the following. In a traditional auction you are bound when the hammer falls, and completion is usually 20 working days later. In a modern-method (online, reservation fee) auction you are bound only when contracts are exchanged, but you lose the fee if you withdraw or run out of time. In both cases the special conditions and buyer's fees apply, and your funds and any mortgage must be in place."),
    POF, EVIDENCE("Upload Signed Memorandum"), deadline("Completion Due", 20),
  ],
  isa_bonus: [
    msg('client', "Explain ISA Bonus Claim", "Explain the claim. Lifetime ISA: we request the funds from the ISA manager in advance (up to 15 working days). Help to Buy ISA: the client sends the closing statement and we claim the bonus before completion. It cannot be used for the exchange deposit", "We will request your ISA bonus from your ISA manager before completion. Please confirm that the account details we hold are correct."),
    EVIDENCE("Upload Bonus Confirmation"), deadline('Claim By', 10),
  ],
  // The case holds one lender, so the second lender is written to from the client's details and what was sent is recorded.
  second_charge_consent: [
    msg('client', "Request Second Lender Details", "Request the second lender's name, the account number, a recent statement and the client's signed authority for the lender to deal with us", "There is a second loan secured on the property. Please send us the lender's name, the account number and a recent statement, and your written authority for the lender to discuss the loan with us."),
    done("Record Second Lender's Consent Or Figure Requested", "Lender, Reference And Date", 'people'),
    LENDER_OK, deadline("Consent Expected By", 10),
  ],
  shared_ownership_terms: [
    ENQUIRY, EVIDENCE("Upload Provider's Consent"),
    msg('client', "Advise On Shared Ownership Lease", "Advise on the shared ownership lease: the share bought, the rent on the remainder, staircasing, the provider's right to find a buyer first, repairs and the service charge", "You are buying a share of the property under a shared ownership lease and will pay rent to the housing provider on the remainder. The main terms are:\n\nRent: normally increases each year as the lease provides.\nService charge and repairs: you pay the service charge in full and, under most leases, the repairs in full, not in proportion to your share.\nBuying more shares (staircasing): usually permitted, at the market value at that time. You pay a valuation fee and legal fees each time.\nSelling: the provider normally has a set period in which to find a buyer first.\nArrears: if you fall behind with the rent you can lose the home and the share you bought.\n\nPlease tell us if any of this differs from what you expected."),
    ACCEPTS("Record Written Advice"),
  ],
  unrepresented_counterparty: [
    msg('seller_solicitor', "Write To Unrepresented Party", "State that we act only for our client and cannot advise them; recommend independent legal advice; set out what we need and how the money and the deed will be handled", "We act only for our client and cannot advise you. We recommend that you take independent legal advice. To proceed we need the following from you."),
    EVIDENCE("Upload Identity Evidence"), refer('partner'), TAKE_OVER,
  ],
  court_order_transfer: [
    EVIDENCE("Upload Sealed Order"), CHANGE_CLIENTS, TELL_LENDER, LENDER_OK,
  ],
  right_to_buy_terms: [
    ENQUIRY, EVIDENCE("Upload Landlord's Notice Or Consent"),
    msg('client', "Advise On Discount Repayment", "Advise on the right to buy terms: discount repayable on a sale within five years (sliding scale), the landlord's right of first refusal for ten years, and any service charge estimates", "If you sell within five years, part of the discount must be repaid. For ten years, the property must first be offered to the landlord."),
    ACCEPTS("Record Written Advice"),
  ],
  flying_freehold: [
    msg('seller_solicitor', "Request Rights Of Support", "Ask how much of the property overhangs or underlies the neighbour, for the deed granting support, shelter and access for repair, and who insures each part", "Part of the property lies over or under the neighbouring property: {issue}. Please send the deed granting rights of support, shelter and access for repairs, with reciprocal covenants by both owners, and confirm the extent of the part and how each part is insured."),
    done("Record Share Of Floor Area", "Percentage And Who Measured It", 'doc'),
    msg('client', "Advise On Flying Freehold", "Advise that the part over or under the neighbour depends on the neighbour's repair, that some lenders refuse, and that the surveyor should inspect it", "Part of this property lies over or under the neighbouring house: {issue}. It relies on your neighbour keeping their part in repair, and some lenders will not accept it. Please ask your surveyor to inspect it. We are checking the rights that protect you."),
    TELL_LENDER, LENDER_OK, outcome("Record Deed Of Easements", 'deed_or_declaration'), INDEMNITY, ACCEPTS("Record Written Advice"),
  ],
  commonhold_terms: [ENQUIRY, EVIDENCE("Upload Community Statement"), TELL_LENDER, LENDER_OK, ACCEPTS("Record Written Advice")],
  sdlt_basis: [
    msg('client', "Request SDLT Information", "Ask the questions that determine the tax basis: other property owned worldwide, replacement of a main home, residence, use of the property", "To calculate Stamp Duty Land Tax, please confirm: any other property you or your spouse own anywhere in the world; whether this purchase replaces your main home; and whether you have lived in the UK for the last year."),
    refer('partner', "Refer To Partner Or Tax Adviser"), EVIDENCE("Record Agreed Basis"), ACCEPTS("Record Written Advice"),
  ],
  building_safety: [ENQUIRY, EVIDENCE("Upload EWS1 Or Landlord's Certificate"), TELL_LENDER, LENDER_OK, ACCEPTS("Record Written Advice")],
  boundary_discrepancy: [ENQUIRY, outcome("Record Boundary Agreement", 'deed_or_declaration'), INDEMNITY, REDUCE, ACCEPTS("Record Written Advice")],
  missing_consent: [ENQUIRY, outcome("Upload Consent", 'consent_obtained'), outcome("Record Retrospective Consent", 'retrospective_consent'), INDEMNITY, ACCEPTS("Record Written Advice")],
  share_of_freehold: [
    msg('seller_solicitor', "Request Share Documents", "Request the freehold title, the share certificate, a signed stock transfer form, the company's articles and register of members, confirmation that its filings and accounts are up to date, and whether the lease is to be extended or varied on the sale", "Please send us the freehold title, the share certificate, a signed stock transfer form, the company's articles and register of members, and confirmation that the company's filings are up to date."),
    EVIDENCE("Upload Share Certificate And Transfer Form"), TELL_LENDER, LENDER_OK, ACCEPTS("Record Written Advice"),
  ],
  mortgagee_sale: [
    ENQUIRY,
    msg('client', "Advise On Lender Or Executor Sale", "Advise on buying from a lender in possession or executors: the seller has limited knowledge, the forms and replies may be incomplete, the title guarantee is limited and the property is sold as seen, so the survey and searches carry more weight and some gaps are covered by indemnity", "The seller is selling as a lender or personal representative and has limited knowledge of the property. We will therefore rely on the searches, your survey and indemnity cover for any gaps, and will tell you what is not covered."),
    EVIDENCE("Upload Evidence Of Power Of Sale"), INDEMNITY, ACCEPTS("Record Written Advice"),
  ],
  equity_loan_redemption: [
    msg('client', "Request Equity Loan Redemption", "Ask the client to book an independent RICS valuation and apply to redeem the equity loan through the redemption portal now: the statement is needed before exchange and the valuation lasts three months", "Your Help to Buy equity loan is repayable on completion, as a share of the property's current value rather than the sum you borrowed. Please book an independent RICS valuation and apply to redeem through the redemption portal now, and confirm when you have done so."),
    outcome("Upload Redemption Statement", 'received', 'money'), deadline("Valuation Expires", 60), ACCEPTS("Record Written Advice"),
  ],
  undervalue_transfer: [
    INDEMNITY, EVIDENCE("Upload Seller's Solvency Declaration"),
    msg('lender', "Report True Price To Lender", "Report that the transaction is at an undervalue (with the market value and price) as the Lenders' Handbook requires, and ask whether the lender will proceed", "We report that this transaction is at an undervalue. Please confirm that you are content to proceed."),
    LENDER_OK, refer('partner'), ACCEPTS("Record Written Advice"),
  ],
  lease_defect: [ENQUIRY, outcome("Record Deed Of Variation", 'deed_of_variation'), INDEMNITY, TELL_LENDER, LENDER_OK],
  short_lease: [
    msg('client', "Advise On Short Lease", "Advise on the short lease: its effect on value, mortgaging and resale; that the client can claim an extension once registered as owner (the two-year requirement ended on 31 January 2025), or the seller can serve the statutory notice now and assign its benefit; the likely premium, higher under 80 years", "We have identified the following on the lease: {issue}. This affects the property's value and your ability to mortgage it. The lease can be extended in one of two ways: the seller serves notice now and assigns its benefit to you, or you claim an extension once you are registered as the owner."),
    ENQUIRY, outcome("Record Lease Extension", 'lease_extended'), TELL_LENDER, REDUCE, ACCEPTS("Record Written Advice"),
  ],
  service_charge_issue: [ENQUIRY, outcome("Record Retention", 'retention_agreed', 'money'), REDUCE, ACCEPTS("Record Written Advice")],
  ground_rent_issue: [ENQUIRY, outcome("Record Deed Of Variation", 'deed_of_variation'), INDEMNITY, TELL_LENDER, LENDER_OK],
  freeholder_info_outstanding: [
    msg('seller_solicitor', "Chase Management Pack", "Ask when the landlord's or managing agent's pack (LPE1) will be available, and from whom it was requested", "Please confirm when we will receive the management pack (LPE1) and from whom it has been requested."),
    outcome("Upload Management Pack", 'received'), deadline("Pack Expected By", 10),
  ],
  search_adverse_entry: [ENQUIRY, SPECIALIST, INDEMNITY, TELL_LENDER, REDUCE, ACCEPTS("Record Written Advice")],
  search_delayed: [outcome("Upload Search", 'received'), outcome("Record No-Search Indemnity", 'indemnity_policy', 'shield'), deadline("Search Expected By", 10), UPDATE_CLIENT, DATES],
  search_out_of_date: [outcome("Upload Updated Search", 'received'), INDEMNITY, TELL_LENDER, LENDER_OK],
  environmental_risk: [ENQUIRY, SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS("Record Written Advice")],
  third_party_encumbrance: [ENQUIRY, INDEMNITY, outcome("Record Cleared Before Exchange", 'works_before_exchange', 'check'), TELL_LENDER, ACCEPTS("Record Written Advice")],
  disclosure_concern: [ENQUIRY, EVIDENCE("Upload Response"), REDUCE, refer('partner'), ACCEPTS("Record Written Advice")],
  survey_further_investigation: [
    msg('client', "Request Specialist Report", "Ask the client to instruct the specialist recommended by the surveyor before exchange, and advise that after exchange the risk is theirs", "Your surveyor recommends a specialist inspection. Please arrange it before exchange of contracts. After exchange you are bound to complete whatever the inspection would have found."),
    SPECIALIST, outcome("Record Retention", 'retention_agreed', 'money'), REDUCE, ACCEPTS("Record Client Accepts Risk"),
  ],
  survey_report_outstanding: [
    msg('client', "Request Survey", "Request a copy of the survey, or confirmation that the client has decided not to have one", "Please send us a copy of your survey, or confirm that you have decided not to have one."),
    outcome("Upload Survey", 'received'), ACCEPTS("Proceed Without Survey"),
  ],
  contract_term: [
    msg('seller_solicitor', "Propose Amendment", "Propose the amendment to the draft contract and ask the other side to agree it", "We propose the following amendment to the draft contract: {issue}. Please confirm that it is agreed."),
    outcome("Record Agreed Wording", 'deed_of_variation'), TELL_LENDER, ACCEPTS("Record Written Advice"),
  ],
  cgt_flag: [
    msg('client', "Advise On Capital Gains Tax", "Advise that the sale may give rise to capital gains tax, that a UK property return and payment are due within 60 days of completion, and that the client should consult an accountant now", "This sale may give rise to capital gains tax. A return and payment are due within 60 days of completion. Please consult an accountant before completion."),
    ACCEPTS("Record Written Advice"),
  ],
  co_ownership_advice: [
    msg('client', "Advise On Co-Ownership", "Explain joint tenancy and tenancy in common, the effect of a death or separation, and that unequal contributions should be recorded in a declaration of trust", "You can own the property as joint tenants (on a death it passes to the survivor) or as tenants in common (each share passes under the owner's will). If your contributions are unequal, we recommend a declaration of trust."),
    EVIDENCE("Upload Declaration Of Trust"), ACCEPTS("Record Written Advice"),
  ],
  document_mismatch: [
    ENQUIRY,
    msg('client', "Confirm Correct Details With Client", "Identify the documents that disagree and the point, and ask which is correct", "Two documents on your matter disagree: {issue}. Please confirm which is correct."),
    EVIDENCE("Upload Corrected Document"),
  ],
  other: [ASK_OTHER_SIDE, UPDATE_CLIENT, refer('partner'), TAKE_OVER, NEGOTIATING],
  probate_issue: [
    outcome("Upload Grant", 'grant_obtained'),
    msg('client', "Request Grant From Executors", "Ask the personal representatives (through the client contact) when the grant of probate or letters of administration is expected, and for a copy on issue", "Please confirm when you expect the grant of probate (or letters of administration) to be issued, and send us a copy on receipt."),
    deadline("Expected Grant Date", 60), TAKE_OVER,
  ],
  power_of_attorney_issue: [
    outcome("Upload LPA Or Deputy Order", 'attorney_verified'),
    msg('client', "Request Evidence Of Authority", "Request the registered lasting power of attorney or, if there is none, whether a Court of Protection deputy application has been made and when the order is expected", "Please send us the registered lasting power of attorney. If there is none, please confirm whether an application has been made to the Court of Protection for a deputy and when the order is expected."),
    deadline("Order Expected By", 60), refer('partner'), TAKE_OVER,
  ],
  bankruptcy_insolvency: [
    outcome("Upload Clear Search", 'insolvency_cleared'),
    msg('seller_solicitor', "Confirm Who Can Sell", "Ask whether the trustee in bankruptcy or liquidator is now the seller, and for their authority", "Please confirm whether a trustee in bankruptcy or liquidator is now the seller, and send us their authority to sell."),
    refer('partner'), FATAL,
  ],
  complaint: [
    msg('client', "Acknowledge Complaint", "Acknowledge the complaint in writing, name who is handling it, state that a final response will be sent within eight weeks, and give the Legal Ombudsman route", "We acknowledge your complaint. We are investigating it and will send a full response within eight weeks. If you are not satisfied with that response, you can contact the Legal Ombudsman."),
    refer('partner', "Refer To Complaints Partner"), deadline("Final Response Due", 40),
    outcome("Record Final Response", 'evidence_provided'),
  ],
  aml_kyc_problem: [refer('mlro'), ID_CHECK, POF, outcome("Upload Evidence", 'evidence_provided'), closeCase('aml', "Cease Acting")],
  source_of_funds: [POF, refer('mlro'), outcome("Upload Evidence", 'evidence_provided')],
  cdd_refresh: [msg('client', "Request Confirmation Of Details", "Ask the client to confirm that their address and circumstances are unchanged, or what has changed, for the yearly money laundering review", "As required by the Money Laundering Regulations 2017, we must keep your details up to date. Please confirm that your address and circumstances are unchanged, or tell us what has changed."), outcome("Record CDD Refreshed", 'evidence_provided', 'check')],
  seller_identity_risk: [
    msg('seller_solicitor', "Request Verification Of Seller", "Ask how the seller's solicitor verified their client's identity and ownership, and for confirmation that they are on the register as the seller's solicitor", "Please confirm how you verified your client's identity and their ownership of the property."),
    refer('partner'), outcome("Upload Confirmation", 'evidence_provided'), closeCase('fraud_suspected', "Stop: Suspected Fraud"),
  ],
  joint_client_conflict: [
    msg('client', "Write To Both Clients", "Write to both clients together: we act for both and cannot prefer either, and need their joint instructions before proceeding", "We act for you both and need your joint instructions before we can proceed. Please confirm how you both wish to proceed."),
    refer('partner'), TAKE_OVER, closeCase('conflict', "Cease Acting For Both"),
  ],
  client_change: [CHANGE_CLIENTS, ID_CHECK, msg('lender', "Notify Lender", "State who the borrowers now are and request consent or a new offer", "The parties to this purchase have changed. Please confirm whether you consent or will reissue the offer."), outcome("Record Settled", 'evidence_provided', 'check')],
  vulnerable_client: [refer('partner'), msg('client', "Ask Client's Contact Preferences", "Ask how the client wishes to be contacted and whether they want someone present when the documents are explained", "Please confirm how you would like us to contact you, and whether you would like someone with you when we explain the documents."), TAKE_OVER],
  minor_party: [outcome("Upload Trust Or Court Document", 'evidence_provided'), refer('partner')],
  trust_client: [outcome("Upload Trust Deed", 'evidence_provided'), ID_CHECK, refer('partner')],
  charity_terms: [outcome("Upload Charities Act Certificate", 'evidence_provided'), refer('partner')],
  related_party: [refer('partner'), msg('lender', "Notify Lender", "Report that the buyer and seller are related, as the Lenders' Handbook requires, and ask whether the lender will proceed", "We report that the buyer and seller are related. Please confirm that you are content to proceed."), outcome("Upload Lender's Response", 'lender_confirmed')],
  referral_fee: [msg('client', "Disclose Referral Fee", "Disclose the referral fee in writing: who receives it, how much, and that it does not affect our advice", "Your matter was referred to us by [name of the introducer]. We pay them a referral fee of [amount]. This is not added to our charges and does not affect the advice we give you. You are free to instruct another firm."), outcome("Record Disclosure", 'evidence_provided', 'check')],
  retention_held: [outcome("Record Release", 'received', 'money'), deadline('Release By', 20)],
  third_party_consent: [outcome("Upload Consent", 'consent_obtained'), ASK_OTHER_SIDE, deadline("Consent Expected By", 15)],
  occupier_consent: [outcome("Upload Signed Consent", 'consent_obtained'), msg('client', "Request Occupier's Consent", "Ask the seller (through their solicitor if we act for the buyer) to have the occupier sign the consent form", "Every adult living at the property must sign a form agreeing to leave on completion. Please arrange for it to be signed and returned to us."), FATAL],
  document_missing: [outcome("Upload Document", 'received'), ASK_OTHER_SIDE, UPDATE_CLIENT],
  // Whose document it is decides who is asked. Nobody but us dates a document, and only a deed needs a witness.
  document_execution_problem: [
    outcome("Upload Re-Signed Document", 'document_reexecuted'),
    msg('client', "Request Re-Signing By Client", "State what was wrong with the signing and how to sign again: sign where marked, leave the date blank (we date it), and only for a deed, sign before an independent adult who then signs as witness", "The document must be signed again. Please sign where marked and leave the date blank; we will date it. If there is a space for a witness, sign in the presence of an adult who is not a relative and is not involved in the transaction, and ask them to sign as witness."),
    msg('seller_solicitor', "Request Re-Signing By Other Side", "State what is wrong with the document their client signed and request re-signing", "The document signed by your client has not been correctly executed: {issue}. Please arrange for it to be signed again and confirm when you hold it."),
  ],
  enquiry_unanswered: [ASK_OTHER_SIDE, ENQUIRY, NEGOTIATING],
  enquiry_unsatisfactory: [ENQUIRY, UPDATE_CLIENT, outcome("Record Client Acceptance", 'accepted_as_is', 'check')],
  title_defect: [ENQUIRY, INDEMNITY, UPDATE_CLIENT, NEGOTIATING],
  missing_easement: [ENQUIRY, INDEMNITY, outcome("Record Deed Or Declaration", 'deed_or_declaration'), UPDATE_CLIENT],
  restrictive_covenant: [ENQUIRY, INDEMNITY, outcome("Record Retrospective Consent", 'retrospective_consent'), UPDATE_CLIENT],
  planning_permission_missing: [ENQUIRY, INDEMNITY, outcome("Upload Retrospective Permission", 'retrospective_consent'), UPDATE_CLIENT],
  building_regs_missing: [ENQUIRY, INDEMNITY, outcome("Upload Regularisation Certificate", 'regularisation_certificate'), UPDATE_CLIENT],
  title_restriction: [ENQUIRY, outcome("Upload Certificate Or Consent", 'restriction_complied')],
  survey_defect: [msg('client', "Request Client's Instructions", "State the surveyor's finding and ask whether the client wishes to renegotiate, investigate further or accept it", "Your surveyor has reported: {issue}. Please confirm whether you wish to renegotiate, investigate further or proceed."), ENQUIRY, outcome("Record Price Reduction", 'price_reduced', 'money'), outcome("Record Client Acceptance", 'accepted_as_is', 'check')],
  deposit_issue: [msg('client', "Ask Client", "Ask how much deposit the client can pay and when it will be in client account", "Please confirm the amount you can pay as the deposit and when it will reach our client account."), outcome("Record Agreed Deposit", 'deposit_agreed', 'money')],
  // The borrower's broker challenges a valuation; the lender hears from us only when the price changes (the machine raises that).
  valuation_issue: [msg('client', "Refer Client To Broker", "State the valuation issue and ask the client to have their broker (or the lender, if they applied direct) challenge it or advise on the options", "There is an issue with your lender's valuation: {issue}. Please ask your mortgage broker, or the lender if you applied directly, whether the valuation can be reviewed and what your options are, and send us their reply."), outcome("Record Price Reduction", 'price_reduced', 'money'), outcome("Record Revised Valuation", 'revaluation_upheld', 'check'), outcome("Record New Lender", 'new_lender', 'money')],
  mortgage_condition_outstanding: [outcome("Record Condition Satisfied", 'condition_satisfied', 'check'), msg('lender', "Ask Lender", "Ask what the lender requires to treat the condition as satisfied", "Please confirm what you require to treat this condition as satisfied.")],
  // Until the offer is out the lender deals with the borrower and the broker, not with us.
  mortgage_offer_outstanding: [outcome("Upload Offer", 'received'), msg('client', "Ask Client To Chase Broker", "Ask the client to establish from their broker (or the lender, if they applied direct) when the mortgage offer will be issued and whether anything is outstanding from them", "We have not received your mortgage offer. Please ask your broker, or the lender if you applied directly, when it will be issued and whether anything is outstanding from you, and send us their reply."), deadline("Offer Expected By", 5), DATES],
  lender_approval: [msg('lender', "Write To Lender", "Report the point under the Lenders' Handbook and request instructions", 'We report the following under the Lenders\' Handbook: {issue}. Please confirm your instructions.'), msg('client', "Notify Client Of Refusal", "State that the lender will not proceed on this point, the reason it gave, and ask whether the client wishes to approach another lender through their broker", "Your lender has confirmed that it will not proceed with the mortgage on the present terms: {issue}. Please speak to your broker and confirm whether you wish to apply to another lender. Do not commit to any further costs until you have done so."), LENDER_ASKS, outcome("Offer Stands", 'lender_confirmed', 'check'), outcome("Offer Stands With Conditions", 'lender_conditions', 'check'), outcome("Revised Offer To Follow", 'revised_offer'), LENDER_DECLINES, outcome("New Lender", 'new_lender', 'money'), FATAL],
  transaction_at_risk: [
    msg('seller_solicitor', "Confirm Other Side's Position", "Ask for written confirmation of whether their client is proceeding and, if so, the timescale", "We have been told that your client may not be proceeding. Please confirm in writing whether they are proceeding and, if so, the timescale."),
    msg('client', "Update Client", "State what we have been told, that we are confirming it with the other side's solicitor today and will report their reply; ask the client to incur no further costs (such as a survey or mortgage fees) until then", "We have been told that the other side may not be proceeding. We are asking their solicitor to confirm the position today and will report their reply. Please do not incur any further costs until then."),
    msg('estate_agent', "Ask Agent", "State what we have been told and ask what the agent knows of the other party's position", "We have been told that the other party may not be proceeding. Please confirm what you know of their position."),
    outcome("Record Proceeding", 'proceeding_confirmed', 'check'), DATES, NEGOTIATING, FATAL,
  ],
  mortgage_at_risk: [
    msg('lender', "Ask Lender Or Broker", "Ask whether the mortgage offer stands and, if not, what is needed to reinstate it", "Please confirm whether the mortgage offer on this purchase stands and, if not, what is required to reinstate it."),
    msg('client', "Ask Client What Changed", "Ask what has changed with the mortgage and whether the client has another lender or broker in mind", "We have been told that there may be an issue with your mortgage. Please confirm what has changed and whether you are approaching another lender."),
    outcome("Record Offer Stands", 'lender_confirmed', 'check'), outcome("Record New Lender", 'new_lender', 'money'), DATES, FATAL,
  ],
  // Often the broker's to arrange, though some lenders take it from us: both are offered.
  mortgage_offer_expiring: [
    msg('client', "Request Extension Via Client", "State that the offer expires before the expected completion date and ask the client to have their broker (or the lender, if they applied direct) request an extension now", "Your mortgage offer expires before the expected completion date. Please ask your broker, or the lender if you applied directly, to extend it, and send us the written confirmation."),
    msg('lender', "Request Extension From Lender", "Request an extension of the offer beyond the expected completion date", "The mortgage offer expires before the expected completion date. Please extend it, or confirm if the request must come from the borrower or their broker."),
    outcome("Record New Expiry", 'offer_extended', 'calendar'), outcome("Upload Reissued Offer", 'received'), outcome("Record New Lender", 'new_lender', 'money'), DATES,
  ],
  mortgage_offer_expired: [
    msg('client', "Request Renewal Via Client", "State that the offer has expired and we cannot complete on it; ask the client to have their broker (or the lender, if they applied direct) extend or reissue it", "Your mortgage offer has expired and we cannot complete on it. Please ask your broker, or the lender if you applied directly, to extend or reissue it, and confirm how long that will take."),
    msg('lender', "Request Extension From Lender", "Request an extension or reissue of the expired offer", "The mortgage offer has expired. Please extend or reissue it, or confirm if the request must come from the borrower or their broker."),
    outcome("Upload Reissued Offer", 'received'), outcome("Record New Lender", 'new_lender', 'money'), DATES, FATAL,
  ],
  mortgage_offer_expiry_unknown: [
    outcome("Record Expiry", 'expiry_recorded', 'calendar'),
    msg('lender', "Request Expiry Date", "Ask for the date the mortgage offer expires", 'Please confirm the date the mortgage offer expires.'),
  ],
  seller_delay: [
    msg('seller_solicitor', "Request Timescale", "Ask for their client's timescale to exchange and complete", "Please confirm your client's timescale to exchange and complete."),
    UPDATE_CLIENT, DATES,
  ],
  buyer_delay: [
    msg('seller_solicitor', "Request Timescale", "Ask for their client's timescale to exchange and complete", "Please confirm your client's timescale to exchange and complete."),
    UPDATE_CLIENT, DATES,
  ],
  chain_dependency: [
    msg('seller_solicitor', "Request Chain Update", "Ask for the position of the rest of the chain and when it will be ready to exchange", "Please confirm the position of the rest of the chain and when it will be ready to exchange."),
    outcome("Record Chain Ready", 'chain_ready', 'check'), UPDATE_CLIENT, DATES, FATAL,
  ],
  completion_failure: [
    msg('seller_solicitor', "Agree New Completion Time", "State that completion did not take place as agreed and ask to agree a new time", "Completion has not taken place as agreed. Please contact us today to agree a new time."),
    msg('client', "Notify Client", "State that completion is delayed, why, and that we are agreeing a new time", "Completion has been delayed. We are agreeing a new time with the other side and will confirm it to you."),
    outcome("Record Late Completion", 'completed_late', 'check'), DATES, refer('colp', "Report To COLP"),
  ],
  redemption_statement_expired: [
    { id: 'redemption', kind: 'action', label: "Request Fresh Statement", icon: 'doc', command: 'request_redemption_statement', log: 'Fresh redemption statement requested' },
    outcome("Upload Statement", 'received'),
  ],
  lender_funds_delayed: [
    msg('lender', "Chase Lender", "Ask when the mortgage advance will be released", 'Please confirm when the mortgage advance will be released.'),
    outcome("Record Advance Received", 'received', 'money'), UPDATE_CLIENT, outcome("Record Late Completion", 'completed_late', 'check'),
  ],
  completion_funds_shortfall: [
    msg('client', "Request Balance From Client", "State the amount outstanding and request it in cleared funds", "We require the balance of funds to complete. Please send it in cleared funds."),
    outcome("Record Money Received", 'funds_in_place', 'money'), deadline("Funds Needed By", 3), refer('partner'),
  ],
};
/**
 * Steps for an issue raised by a recorded event that needs its own (a payment to the wrong account is not
 * handled like a missed completion, though both are completion failures). Keyed by the event (issue.event).
 */
const STEPS_BY_EVENT: Record<string, IssueStep[]> = {
  // ── People (record_party_event; people.ts gives each its tag) ──
  // The other side has died, or cannot instruct: their solicitor answers, never our client.
  died_other: [
    msg('seller_solicitor', "Request Estate Details", "Ask who the personal representatives are, whether the grant has been applied for and when it is expected, and whether the estate will proceed", "We were sorry to hear of the death of your client. Please confirm who the personal representatives are, when the grant is expected, and whether the estate will proceed on the agreed terms."),
    msg('client', "Notify Client", "State that the other party has died, that nothing can be signed on their side until the grant of probate is issued, and that we have asked when that will be", "We are sorry to tell you that the other party to your transaction has died. Nothing can be signed on their side until the grant of probate is issued. We have asked their solicitor when it is expected and will report their reply."),
    outcome("Upload Grant", 'grant_obtained'), deadline("Grant Expected By", 40), DATES, FATAL,
  ],
  capacity_other: [
    msg('seller_solicitor', "Request Authority To Sign", "Ask who has authority to act for their client (a registered lasting power of attorney or deputy order), for a certified copy, and when they will be able to sign", "We have been told that your client is no longer able to give instructions. Please confirm who has authority to act, send a certified copy of the registered power of attorney or Court of Protection order, and confirm when they will be able to sign."),
    msg('client', "Notify Client", "State that the other party cannot sign at present, that someone with legal authority must act for them, and that this can take time", "The other party to your transaction is unable to sign at present, so someone with legal authority must act for them. We have asked their solicitor who that is and how long it will take."),
    outcome("Upload Evidence Of Authority", 'attorney_verified'), deadline("Authority Expected By", 40), DATES, FATAL,
  ],
  insolvent_other: [
    msg('seller_solicitor', "Confirm Who Can Deal With Property", "Ask whether a trustee in bankruptcy, liquidator or the Crown now holds their client's property or contract, and for that person's authority", "Please confirm whether a trustee in bankruptcy or liquidator has been appointed for your client, and send evidence of their appointment and authority to proceed."),
    msg('client', "Notify Client", "State that the other party is insolvent, that we will not exchange or pay any money until we know who can lawfully deal, and that the client should commit to no further costs", "The other party to your transaction appears to be insolvent. We will not exchange contracts or pay any money until we have established who can lawfully deal with the property. Please do not commit to any further costs until we confirm the position."),
    outcome("Upload Clear Search", 'insolvency_cleared'), EVIDENCE("Upload Trustee Or Liquidator's Authority"), refer('partner'), FATAL,
  ],
  insolvent_ours: [
    msg('client', "Request Trustee's Details", "Request the bankruptcy order (or liquidator's appointment) and the contact details and reference of the trustee or Official Receiver; state that we can act only on the trustee's instructions", "We have been told that a bankruptcy or insolvency order has been made. Please send us the order and the contact details of your trustee or the Official Receiver. We cannot exchange contracts or pay out any money until we have their instructions."),
    done("Record Contact With Trustee Or Official Receiver", "Name And Reference", 'people'),
    outcome("Upload Clear Search", 'insolvency_cleared'), EVIDENCE("Upload Trustee's Authority"), refer('partner'), FATAL,
  ],
  capacity_lost: [
    outcome("Upload LPA Or Deputy Order", 'attorney_verified'),
    done("Record Contact With Family Or Attorney", "Name And Authority Held", 'people'),
    deadline("Order Expected By", 60), refer('partner'), TAKE_OVER,
  ],
  capacity_doubt: [
    done("Record Meeting With Client Alone", "Date, And Client's Understanding", 'people'),
    EVIDENCE("Upload Medical Evidence Of Capacity"),
    outcome("Upload LPA Or Deputy Order", 'attorney_verified'),
    refer('partner'), TAKE_OVER,
  ],
  donor_died: [
    done("Record Attorney Told Power Has Ended", "Name And Date", 'people'),
    msg('seller_solicitor', "Notify Other Side", "State that our client has died, that the power of attorney has ended, and that the personal representatives will act once they have the grant", "We are sorry to tell you that our client has died. The power of attorney has ended, and the personal representatives will act once the grant has been issued. We will confirm the expected timing."),
    outcome("Upload Grant", 'grant_obtained'), deadline("Grant Expected By", 40), TAKE_OVER,
  ],
  // We cannot reach our own client: try them, tell the other side only that we await instructions.
  uncontactable: [
    done("Record Contact Attempts", "Details Tried And When", 'people'),
    msg('client', "Write To Client", "Ask the client to contact us urgently, state what is outstanding from them and the consequence if we do not hear by a date", "We have been unable to reach you about your transaction and cannot proceed without your instructions. Please call or reply on receipt of this message."),
    msg('estate_agent', "Ask Agent", "Ask whether the agent has been in contact with our client and request that they ask the client to call us", "We have been unable to reach our client. If you are in contact with them, please ask them to call us today."),
    msg('seller_solicitor', "Tell Other Side Instructions Awaited", "State only that we are awaiting our client's instructions; do not say that we cannot reach them", "We are awaiting our client's instructions and will revert when we have them."),
    deadline("Response Due From Client", 5), outcome("Record Client Contact", 'proceeding_confirmed', 'check', true), FATAL,
  ],
  // The client's own authority first: what they tell us is confidential until they agree, and we cannot act for the lender if they refuse.
  withhold_from_lender: [
    msg('client', "Request Consent To Report", "State that we also act for the lender and must report anything that affects its decision to lend; that we need the client's written agreement to do so; and that without it we must cease acting for the lender and may have to cease acting for the client", "We also act for your lender and must report anything that could affect its decision to lend. Please confirm in writing that we may do so. If you do not agree, we cannot continue to act for the lender and may not be able to act for you."),
    done("Record Client's Consent To Report", "How And When Given", 'check'),
    msg('lender', "Report To Lender (With Consent)", "Report the point, state that the client has agreed, and request instructions", "We report the following with our client's agreement: {issue}. Please confirm your instructions."),
    LENDER_OK, refer('colp'), closeCase('conflict', "Cease Acting"),
  ],
  // Selling, the lender is not our client: nothing is reported to it, and nothing we say may mislead it or the buyer.
  withhold_from_lender_sale: [
    msg('client', "Advise On Confidentiality", "State that what the client tells us is confidential, that we cannot say anything untrue or misleading to their lender or the buyer, and ask whether they agree to disclosure if we are asked", "What you tell us is confidential. We cannot, however, say anything untrue or misleading to your lender or the buyer. Please confirm whether you agree to our giving a full answer if we are asked about this."),
    done("Record Client's Agreement To Disclose", "How And When Given", 'check'),
    refer('partner'), refer('colp'), outcome("Record Resolved, No Party Misled", 'other', 'check', true), closeCase('conflict', "Cease Acting"),
  ],
  sanctions_designated: [
    refer('mlro'),
    done("Record Report To OFSI", "Reference And Date", 'shield'),
    done("Record Money Frozen", "Amount And Ledger", 'pause'),
    EVIDENCE("Upload OFSI Licence Or Cleared Match"), TAKE_OVER, closeCase('aml', "Cease Acting"),
  ],
  cash_paid_in: [
    refer('mlro'),
    done("Record Cash Refused Or Returned", "Amount, Payee And Method", 'money'),
    msg('client', "Notify Client Cash Not Accepted", "State that the firm does not accept cash and that money must come by bank transfer from an account in the client's own name; say nothing about a report", 'We cannot accept cash. Please send any money by bank transfer from an account in your own name.'),
    EVIDENCE("Upload Evidence"), closeCase('aml', "Cease Acting"),
  ],
  instructing_for_client: [
    done("Record Call To Client On Verified Number", "Client's Response", 'people'),
    msg('client', "Confirm Instructions With Client", "Write to the client at the verified address: another person is giving us instructions for them; ask for written confirmation of their instructions and of whether that person may speak for them", "We have received instructions from another person on your behalf. Please confirm in writing your own instructions, and whether you authorise us to speak to them."),
    EVIDENCE("Upload Client's Written Authority"), refer('mlro'), refer('partner'),
  ],
  third_party_payment: [
    msg('client', "Advise On Payments Out", "State that we can pay out only what belongs to the transaction and that the balance goes to the client's own account; ask why they want someone else paid", "We can only make payments that form part of your transaction. Any balance must be paid to your own bank account. Please confirm why you have asked for another person to be paid."),
    refer('mlro'), EVIDENCE("Upload Reason And Approval"),
    outcome("Record Refused, Paid To Client Only", 'other', 'stop', true),
  ],
  gift_lost: [
    msg('client', "Request Replacement Funds", "State that the gift is no longer available, the amount now missing, and ask how and when it will be replaced; new money needs its own evidence", "The gift towards your purchase is no longer available. Please confirm how and when the shortfall will be met. We will need evidence of the source of any replacement money."),
    POF,
    msg('lender', "Notify Lender", "State that the source of the deposit has changed and ask whether the offer stands", "The source of our client's deposit has changed: {issue}. Please confirm whether the offer stands."),
    deadline("Replacement Money By", 10), outcome("Record Money Received", 'funds_in_place', 'money'), refer('partner'),
  ],
  fee_dispute: [
    msg('client', "Reply On Bill", "Acknowledge the dispute, state which part is held until agreed, and give the complaints procedure and Legal Ombudsman route", "We acknowledge that you dispute our bill. We will not deduct the disputed amount from your money until it is agreed. We will review the bill and write to you. If you are not satisfied you can use our complaints procedure and then the Legal Ombudsman."),
    done("Record Disputed Amount Held Back", 'Amount', 'money'), refer('partner', "Refer To Complaints Partner"),
    EVIDENCE("Record Agreement"), deadline("Final Response Due", 40),
  ],
  // ── Selling at auction: our client's pack, and what the hammer binds them to ──
  tax_refund_dates: [
    msg('client', "Advise On Refund Dates", "State in writing when and how the client can claim the additional tax back, that the claim is theirs to make after our file is closed, and that they should diarise the date", "You may be able to claim back some of the tax you paid. {dates} Our file will be closed by then, so please keep this email and diarise the date."),
    outcome("Record Client Advised", 'other', 'check', true),
  ],
  no_survey: [
    msg('client', "Advise On Risk Of No Survey", "Record in writing that the client has chosen not to have a survey: a lender's valuation is not a survey, the seller need not disclose defects, and after exchange the cost of any defect is the client's. A survey can still be booked before exchange", "You have told us that you do not want a survey. A lender's valuation is not a survey, and the seller is not obliged to tell you about defects. After exchange, the cost of putting right any defect is yours. You can still book a survey before exchange."),
    outcome("Record Advice Given", 'accepted_as_is', 'check', true), deadline("Survey Booked For", 5),
  ],
  landlord_deed: [
    msg('client', "Send Deed For Signature", "Ask the client to sign the deed of covenant before a witness, leave it undated and return the original", "The deed of covenant with your landlord or management company is now ready to sign. Please sign it in the presence of an independent adult witness, leave it undated, and return the original to us."),
    msg('managing_agent', "Send Signed Deed", "Send the signed deed of covenant with the fee and ask for the completed part", "Please find the signed deed of covenant. Please confirm receipt of your fee and return the completed part to us."),
    deadline("Completed Deed Expected By", 10), outcome("Upload Completed Deed", 'consent_obtained'),
  ],
  landlord_share: [
    msg('managing_agent', "Send Stock Transfer Form", "Send the signed stock transfer form and the old certificate, and ask for the buyer to be entered in the register of members", "Please find the signed stock transfer form and the previous share certificate. Please enter our client in the register of members and send us the new certificate."),
    deadline("New Certificate Expected By", 10), outcome("Upload New Share Certificate", 'consent_obtained'),
  ],
  landlord_certificate: [
    msg('managing_agent', "Request Certificate", "Ask for the certificate of compliance the restriction on the register requires, and the fee", "Our client has completed the purchase. Please send us the certificate of compliance required by the restriction on the register, and confirm your fee."),
    deadline("Certificate Expected By", 10), outcome("Upload Certificate Of Compliance", 'consent_obtained'),
  ],
  insurance_terms: [
    msg('client', "Request Corrected Policy", "Ask the client (or their broker) to have the buildings insurance corrected: every buyer insured, the lender's interest noted, cover starting by completion; and to send the new schedule", "Your buildings insurance must be amended before completion: {issue}. Please ask your insurer to correct it and send us the new schedule."),
    outcome("Record Policy Corrected", 'other', 'check', true), deadline("Corrected Schedule By", 3),
  ],
  register_wrong: [
    done("Record Correction Application", "HM Land Registry Reference", 'doc'),
    msg('lender', "Notify Lender", "State the error on the register, whether the lender's charge is affected, and that we have applied to correct it", "The register contains an error: {issue}. We are applying to HM Land Registry to correct it and will send you the corrected copy."),
    msg('client', "Notify Client", "State the error on the register, that the client's ownership is not affected, and that we are having it corrected", "HM Land Registry has registered your application, but the register contains an error: {issue}. We are having it corrected and will send you the corrected copy."),
    deadline("Corrected Register Expected By", 20),
    EVIDENCE("Upload Corrected Register"),
  ],
  os1_again: [
    done("Record Fresh Priority Search", "OS1 Reference And Priority Expiry", 'search'),
    EVIDENCE("Upload Search Result"),
  ],
  // Our own copies have aged: new ones are downloaded. There is nothing to ask the seller's solicitor.
  stale_copies: [EVIDENCE("Upload New Official Copies")],
  os1_new_entry: [
    msg('seller_solicitor', "Request Removal Or Explanation", "Raise the new register entry as a requisition on title: what it is, and that it must be removed or dealt with at completion", "Our priority search shows an entry that was not on the official copies: {issue}. Please explain it and confirm that it will be removed or dealt with on or before completion."),
    msg('lender', "Report To Lender", "Report the new register entry and what we have asked the seller to do, and ask whether the lender will proceed", "Our priority search shows a new entry on the title: {issue}. We have asked the seller to deal with it. Please confirm whether you are content to proceed."),
    msg('client', "Notify Client", "State that a new entry has appeared on the title, its effect on completion, and what we have requested", "A new entry has appeared on the title since our first check: {issue}. We have asked the seller to deal with it and will not complete until it is resolved."),
    EVIDENCE("Upload Reply (Removed Or Explained)"),
  ],
  charges_uncovered: [
    msg('seller_solicitor', "Request Undertaking For Each Charge", "Request an undertaking to redeem every charge listed, or to hand over the DS1 (or the lender's own release) at completion", "Your replies do not cover every charge on the register: {issue}. Please confirm in writing, for each charge, that you undertake to redeem it and send us the discharge, or that the release will be handed over at completion."),
    EVIDENCE("Upload Reply Covering All Charges"),
    refer('partner'),
  ],
  redeem_direct: [
    msg('seller_solicitor', "Request Redemption Statement From Seller", "Ask the seller, who is unrepresented, for their lender's redemption statement to the completion date; explain that their mortgage is paid direct to the lender from the price. Recommend independent legal advice: we act only for the buyer", "As you have no solicitor, we must pay your mortgage direct to your lender from the price at completion. Please send us a redemption statement from your lender calculated to the completion date. We act only for the buyer and recommend that you take independent legal advice."),
    msg('lender', "Notify Lender Of Redemption Arrangements", "State that the seller is unrepresented, so no undertaking is available, and that the redemption money will be paid direct to the seller's lender with the discharge obtained before the balance is released", "The seller is unrepresented, so no undertaking to redeem can be given. We propose to pay the seller's lender direct against its redemption statement and obtain the discharge before releasing the balance. Please confirm that you agree."),
    EVIDENCE("Upload Redemption Statement"),
    outcome("Record Redemption Arrangements Agreed", 'other', 'check', true),
    refer('partner'),
  ],
  sdlt_amended_up: [
    msg('client', "Request Additional SDLT", "Request the additional Stamp Duty and interest due, state why the return was amended and when payment is needed", "Your Stamp Duty return has been amended and more tax is due: {issue}. HMRC charges interest until it is paid, so please send us the money as soon as possible. We will never send new bank details by email: call us on the number you already have to check them."),
    deadline("Money Expected By", 5),
    outcome("Record Payment To HMRC", 'other', 'check', true),
    refer('partner'),
  ],
  client_away: [
    msg('client', "Request Signature Before Absence", "Ask the client to sign and return the document before they leave (held undated until they authorise its use) and to confirm how to contact them while away", "You will be away on an important date in your transaction: {issue}. Please sign and return the documents we have sent before you leave, and confirm how we can contact you. We will hold the documents undated until you authorise us to use them."),
    msg('seller_solicitor', "Propose Another Date", "Ask the other side to agree a different date because our client is away", "Our client is away on the proposed date. Please confirm whether your client can agree a different date."),
    outcome("Record Documents Signed", 'evidence_provided', 'check', true),
    outcome("Record Attorney Will Sign", 'other', 'check', true),
  ],
  sdlt_difference: [
    msg('client', "Explain SDLT Difference", "Explain why the tax filed differs from the estimate on the completion statement and what happens to the difference (an overpayment is returned; a shortfall is needed now because HMRC charges interest)", "The Stamp Duty on your return differs from the estimate on your completion statement: {issue}. We will settle the difference with you."),
    outcome("Record Settled With Client", 'other', 'check', true),
  ],
  statement_changed: [
    msg('client', "Send Revised Figure", "State that the completion statement has changed, the new balance, the reason, and what the client must do and by when", "The balance on your completion statement has changed: {issue}. We are sending the revised statement with this."),
    outcome("Record Client Notified", 'other', 'check', true),
  ],
  long_completion: [
    LENDER_OK,
    msg('client', "Advise On Delayed Completion", "Confirm the completion date, that the contract binds the client until then, that the building must stay insured throughout, and that they must not change jobs or borrow without telling us", "Completion is some months after exchange. You are bound by the contract until then. Please keep the building insured throughout, and tell us immediately if your mortgage, employment or plans change."),
    outcome("Record All Valid Until Completion", 'other', 'check', true), DATES,
  ],
  auction_won: [
    msg('client', "Notify Client Contract Binding", "State that the contract has been binding since the fall of the hammer, the completion date, that the building is at the client's risk so insurance is needed today, and what we need now (the balance, the mortgage deed, the mortgage offer)", "Your bid was accepted and you are now bound to buy. The building is at your risk from today, so please insure it today. We will send you the documents to sign and the amount payable before the completion date."),
    EVIDENCE("Upload Signed Memorandum"),
    outcome("Record Insured And On Timetable", 'evidence_provided', 'check', true),
  ],
  auction_not_sold: [
    msg('client', "Request Client's Instructions", "Ask whether the client wishes to make or consider an offer, enter another auction, or stop, and state the cost of stopping", "The auction has closed without a sale. Please confirm whether you wish to make or consider an offer, enter another auction, or stop."),
    outcome("Record Proceeding Another Way", 'proceeding_confirmed', 'check', true), closeCase('other', "Close Case"),
  ],
  auction_sale: [
    msg('client', "Advise On Auction Sale", "Explain. Traditional auction: the sale binds when the hammer falls and completion is usually 20 working days later. Modern-method auction: the buyer pays a reservation fee for a period in which to exchange, and nobody is bound until contracts are exchanged. Then who pays which fees, and what we need to finish the legal pack before publication", "In a traditional auction you are bound to sell when the hammer falls, and completion is usually 20 working days later. In a modern-method auction the buyer pays a reservation fee and the sale is binding only when contracts are exchanged. The legal pack must be complete before the auction, so please send us any outstanding documents as soon as possible."),
    done("Record Legal Pack Sent To Auctioneer", "Date", 'doc'),
    EVIDENCE("Upload Signed Memorandum"), deadline("Completion Due", 20), outcome("Record Not Sold", 'other', 'stop', true),
  ],
  // Our own client acts as executor, or has adults at home who are not buying, or shows on the K16: ours to ask, whoever we act for.
  executor_client: [
    outcome("Upload Grant", 'grant_obtained'),
    msg('client', "Request Grant From Executors", "Ask when the grant of probate (or letters of administration) is expected, and for a copy on issue", "Please confirm when you expect the grant of probate (or letters of administration) to be issued, and send us a copy on receipt."),
    deadline("Expected Grant Date", 40), TAKE_OVER,
  ],
  occupier_ours: [
    msg('client', "Send Occupier Consent Form", "State that the lender requires every adult who will live at the property and is not a borrower to sign a consent form giving the lender's rights priority, and that they should take independent legal advice before signing", "Your lender requires every adult who will live at the property but is not on the mortgage to sign a consent form. The form gives the lender's rights priority over theirs, so they should take independent legal advice before signing."),
    done("Record Occupier's Independent Legal Advice", "Adviser And Date", 'people'),
    outcome("Upload Signed Consent", 'consent_obtained'), TELL_LENDER,
  ],
  k16_entry: [
    done("Record Entry Compared With Client", "Date Of Birth, Addresses, Occupation", 'search'),
    msg('client', "Query Bankruptcy Entry With Client", "Ask the client to confirm in writing whether the bankruptcy entry is theirs, with their previous names and addresses", "A bankruptcy search has shown an entry in a name similar to yours. Please confirm in writing whether it relates to you, and list your previous names and your addresses for the last ten years."),
    outcome("Record Different Person", 'insolvency_cleared', 'check', true),
    msg('lender', "Report To Lender", "Report that the bankruptcy search shows an entry that is, or may be, the borrower, and request written instructions; the advance is not to be drawn", "A bankruptcy search against our client shows an entry: {issue}. Please send us your written instructions. We will not draw the advance until we have them."),
    refer('partner'), FATAL,
  ],
  acting_both_sides: [
    refer('colp', "Refer To COLP: Acting For Both"),
    msg('client', "Request Informed Consent", "State that the firm is also asked to act for the other party and what that means (separate lawyers, what we could not tell them, that we must cease if their interests conflict); request written consent, or that they instruct another firm", "We have also been asked to act for the other party. We can do so only if you both agree in writing, a separate lawyer acts for each of you and your interests do not conflict. You are free to instruct another firm. Please confirm how you wish to proceed."),
    outcome("Upload Both Clients' Consents", 'consent_obtained'),
    done("Record Separate Lawyers And Files", "Who Acts For Whom", 'shield'), closeCase('conflict', "Cease Acting"),
  ],
  // The points the property forms raise, in one letter: of the seller's solicitor when we buy, of our client when we sell.
  forms_points: [
    msg('seller_solicitor', "Send Points As Enquiries", "Raise every numbered point from the property forms as an enquiry, each requesting the document or answer that would settle it, keeping the numbering", "We have reviewed the property forms and raise the following enquiries. Please reply to each and send the supporting documents.\n\n{points}"),
    EVIDENCE("Upload Replies"), ENQUIRY,
    msg('client', "Update Client", "State what the seller has disclosed on the forms, what we are asking about, and what could affect the client", "We have raised the following points on the seller's property forms:\n\n{points}\n\nWe will report the replies to you and advise on anything that affects your decision."),
    REDUCE, ACCEPTS("Record Written Advice"),
  ],
  forms_points_sale: [
    msg('client', "Request Documents From Client", "Request the document or answer for every numbered point on the property forms, keeping the numbering", "We have reviewed your property forms. The buyer's solicitor will raise the following points. Please send us the documents or information you have on each.\n\n{points}"),
    EVIDENCE("Upload Client's Documents"), deadline("Answers Due", 5),
    outcome("Confirm Ready To Send", 'evidence_provided', 'check', true),
  ],
  // ── The deal (record_deal_event) ──
  // Buying a property with a tenant in it: vacant possession on the day, or the tenancy taken over properly.
  sitting_tenant: [
    msg('seller_solicitor', "Query Vacant Possession", "Ask whether the sale is with vacant possession (what notice was given and when the tenant leaves) or subject to the tenancy (the agreement, rent, deposit protection and safety certificates)", "We have been told that a tenant is in occupation. Please confirm whether the sale is with vacant possession and, if so, what notice has been served and when the tenant will leave. If the sale is subject to the tenancy, please send the tenancy agreement, the deposit protection certificate and the gas safety, EPC and electrical certificates."),
    msg('client', "Notify Client", "State that there is a tenant in the property and the effect (vacant possession on completion, or becoming the landlord with the deposit transferred)", "There is a tenant in the property: {issue}. We are confirming with the seller's solicitor whether the tenant will leave before completion or whether you would buy subject to the tenancy, and will then advise you on the effect."),
    EVIDENCE("Upload Notice Or Tenancy"),
    done("Record Property Vacant On Completion", "Checked By And When"),
    TELL_LENDER, LENDER_OK,
  ],
  sitting_tenant_sale: [
    msg('client', "Request Tenancy Documents", "Request the tenancy agreement, the deposit protection certificate, the safety certificates, and the notice given to the tenant (if the sale is with vacant possession)", "There is a tenant in the property. Please send us the tenancy agreement, the deposit protection certificate and the gas safety, EPC and electrical certificates, and confirm what notice the tenant has been given and when they will leave."),
    msg('client', "Advise On Vacant Possession", "Explain how vacant possession is obtained from an assured tenant in England since 1 May 2026: section 21 is abolished; the sale ground is Ground 1A, with at least four months' notice that cannot end in the first 12 months of the tenancy, then a court order if the tenant does not leave, and a ban on re-letting or marketing to let afterwards; that we should not exchange with vacant possession until the tenant has left; and that the alternative is to sell with the tenant in place", "To sell the property with vacant possession, you must give the tenant the correct notice. In England this is now at least four months and cannot end in the first 12 months of the tenancy. If the tenant does not leave you will need a court order, which takes longer. You also cannot re-let the property for a period afterwards. We advise you not to exchange contracts until the tenant has left. The alternative is to sell with the tenant in place. Please confirm which you prefer."),
    done("Record Notice Served On Tenant", "Notice And Date Served"), deadline("Notice Ends", 85),
    EVIDENCE("Upload Tenancy And Certificates"),
    msg('seller_solicitor', "Update Buyer's Solicitor", "State whether the tenant will have left by completion, or send the tenancy documents if the sale is subject to the tenancy", "We refer to the tenant in the property. We will confirm the position on vacant possession and send the tenancy documents."),
  ],
  // A contract race, selling: only with the client's consent, and the same terms to every buyer's solicitor.
  contract_race_sale: [
    msg('client', "Request Consent To Disclose", "Request written confirmation that we may tell every buyer's solicitor of the race and its terms (first to deliver a signed contract and the deposit)", "You have asked us to send contracts to more than one buyer. We can do this only if you agree in writing that we tell every buyer's solicitor the terms of the race: the first to deliver a signed contract and the deposit wins. Please confirm that you agree."),
    done("Record Client's Written Consent", "How And When Given"),
    done("Record Race Terms Sent To All Buyers' Solicitors", "Sent To"),
    outcome("Record Exchanged, Other Buyers Notified", 'other', 'check', true),
    FATAL,
  ],
  contract_race: [
    msg('client', "Advise On Contract Race", "State in writing that the seller is dealing with another buyer, that the first to deliver a signed contract and the deposit wins, and that costs may be wasted; request instructions", "The seller is also dealing with another buyer. The first buyer to deliver a signed contract and the deposit wins. If the other buyer does so first, your costs to date may be wasted. Please confirm whether you wish to proceed, and when you can sign and send the deposit."),
    msg('seller_solicitor', "Request Written Race Terms", "Ask for the terms of the race in writing", "We have been told that your client is dealing with more than one buyer. Please confirm the terms of the contract race in writing."),
    ACCEPTS("Record Instructions To Race"),
    FATAL,
  ],
  // A lender that will not use us (we are not on its panel): its own solicitor must be satisfied before it releases the money.
  separate_lender_solicitor: [
    msg('lender', "Request Lender's Solicitor", "Ask which firm acts for the lender, and for its contact details", "We are not on your panel for this loan. Please confirm which firm acts for you, so that we can send them the title and our report."),
    done("Record Title And Undertakings Sent", "Sent To And When"),
    done("Record Requisitions Answered", "Requisitions Raised"),
    msg('client', "Notify Client Of Additional Fee", "State that the lender is separately represented, that its solicitor charges its own fee, and that release of the money may take longer", "Your lender is using its own solicitor for this loan. That firm will charge its own fee (usually added to your costs) and must be satisfied with the title before the lender releases the money. We are sending them the documents now."),
    deadline("Funds Released By", 5),
    outcome("Record Release Confirmed", 'lender_confirmed', 'check', true),
  ],
  // ── The property (record_property_event) ──
  adverse_possession: [
    msg('client', "Advise Client In Writing", "Advise that part of the property is held without title, what the statutory declaration and indemnity do and do not cover, and that the lender may not lend on it", "Part of the property is held without paper title: {issue}. We propose a statutory declaration and an indemnity policy. Please read our advice on what these do and do not cover, and confirm your instructions."),
    outcome("Record Statutory Declaration", 'deed_or_declaration', 'doc', true),
    done("Record Possessory Application Lodged", 'Reference'),
    INDEMNITY, TELL_LENDER,
  ],
  deeds_lost: [
    msg('seller_solicitor', "Request Declaration Of Loss", "Request a statutory declaration of ownership and of how the deeds were lost, with any copies and the land charges searches", "The title deeds are lost or incomplete. Please send us a statutory declaration of ownership and of the loss, any copies of the missing deeds, and clear land charges searches against the past owners."),
    outcome("Record Statutory Declaration", 'deed_or_declaration', 'doc', true),
    INDEMNITY, TELL_LENDER,
  ],
  searches_declined: [
    msg('client', "Advise On Risk Of No Searches", "Advise in writing what searches would show (roads, planning, drainage, contamination, flooding) and the risk of proceeding without them", "You have told us that you do not want searches. Searches show whether the road is adopted, planning history and proposals, drainage, contamination and flood risk. Without them you would buy without knowing these. Please confirm in writing that you understand this and do not want searches."),
    ACCEPTS("Record Searches Declined In Writing"),
    outcome("Record No-Search Indemnity", 'indemnity_policy', 'shield', true),
    TELL_LENDER,
  ],
  landlord_missing: [
    done("Record Tracing Search", "Searches And Result", 'search'),
    msg('client', "Advise Client", "Advise that the landlord cannot be found, the effect on consents, the lease and service charges, and the routes: a missing-landlord indemnity policy, or a vesting order to acquire the freehold or extend the lease (LRHUDA 1993 s.50)", "The landlord of the flat cannot be traced: {issue}. This affects consents under the lease, repairs and any lease extension. The options are an indemnity policy or a court order, and we will advise you on each."),
    refer('partner', "Refer To Partner (Vesting Order)"),
    INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  spray_foam: [
    msg('seller_solicitor', "Request Installation Details", "Ask what foam was used (open or closed cell), when and by whom it was installed, for any certificate, and whether it can be removed", "The roof has spray foam insulation. Please confirm the type used, who installed it and when, send any certificate or guarantee, and confirm whether your client will remove it before exchange."),
    msg('client', "Notify Client", "State that many lenders will not lend on a roof with spray foam, and that it may affect resale and insurance", "The roof has spray foam insulation: {issue}. Many lenders will not lend against it, and it can affect resale and insurance. We have requested the details and will advise you on receipt."),
    SPECIALIST, outcome("Record Foam Removed", 'works_before_exchange', 'check', true), REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  non_standard_construction: [
    msg('seller_solicitor', "Query Construction", "Request the construction type (concrete, steel or timber frame, RAAC) and any repair certificate or structural report", "The property may be of non-standard construction. Please confirm the construction type and send us any repair certificate (such as a PRC certificate) or structural engineer's report."),
    msg('client', "Notify Client", "State that the construction may limit lenders and resale, and that a structural report is advisable", "The property may be of non-standard construction: {issue}. This can limit the lenders available and affect resale. We advise you to obtain a structural engineer's report."),
    SPECIALIST, REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  // ── After completion ──
  ap1_cancelled: [
    done("Record Fresh Priority Search", "Reference And Priority Expiry", 'search'),
    done("Record Application Lodged Again", 'Reference'),
    deadline("Lodge Again By", 2),
    refer('partner'),
    TELL_LENDER,
    EVIDENCE("Upload Completed Registration"),
  ],
  // ── Readings (findings.ts), acting for the buyer ──
  occupancy_tie: [
    msg('client', "Confirm Client Qualifies", "State that the planning permission limits who may occupy, and ask the client to confirm in writing how they meet the condition (agricultural or forestry work, or local connection)", "The planning permission limits who may live at the property: {issue}. You must meet this condition to live there, and most lenders will ask for evidence. Please confirm in writing how you meet it (your work, or your connection to the area)."),
    ENQUIRY,
    EVIDENCE("Upload Condition And Evidence"),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), REDUCE, ACCEPTS(),
  ],
  planning_designation: [
    msg('client', "Advise On Restrictions", "State which works need consent because of the designation", "The search shows {issue}. Works that are usually permitted may need consent here. Please consult us or the council before planning any changes to the property."),
    ENQUIRY,
    ACCEPTS("Record Written Advice"),
  ],
  ground_rent_2022: [
    ENQUIRY,
    msg('client', "Advise Client", "State that ground rent cannot lawfully be charged on a lease granted after 30 June 2022 unless an exception applies, and what we have requested", "The lease was granted after 30 June 2022, when ground rent on new long leases was limited to a peppercorn, but it reserves a ground rent: {issue}. Unless an exception applies, the rent cannot be charged. We have asked the seller's solicitor to correct the lease."),
    outcome("Record Variation To Peppercorn", 'deed_of_variation', 'doc', true),
    outcome("Record Exception Applies", 'other', 'check', true),
    TELL_LENDER,
  ],
  first_refusal: [
    msg('seller_solicitor', "Request Section 5 Notices", "Request the s.5 offer notices, proof of service on every qualifying tenant, and confirmation that the periods expired without acceptance", "The freehold includes flats let on long leases. Please send copies of the notices served under section 5 of the Landlord and Tenant Act 1987 and evidence of service on every qualifying tenant, and confirm that the acceptance periods expired without acceptance."),
    EVIDENCE("Upload Notices And Proof Of Service"),
    refer('partner'),
    ACCEPTS(),
  ],
  rights_of_light: [
    ENQUIRY,
    msg('client', "Advise Client", "State that a neighbour may have a right of light that limits building on the property, or that the client's own light may be obstructed, and the routes (deed of release, insurance or specialist advice)", "A rights of light issue has been identified: {issue}. It can limit what may be built, and claims are costly. The options are a deed of release, insurance or specialist advice, and we will advise you on each."),
    EVIDENCE("Upload Rights Of Light Report"), INDEMNITY, ACCEPTS(),
  ],
  listed_building: [
    ENQUIRY,
    EVIDENCE("Upload Listed Building Consents"),
    msg('client', "Advise On Listed Status", "Advise that works without listed building consent are a criminal offence with no time limit, that an indemnity does not cover them, and that future works need consent", "The property is listed: {issue}. Altering it without listed building consent is a criminal offence with no time limit, and an indemnity policy will not cover it. We are checking every alteration the seller has made. Any works you plan will also need consent."),
    refer('partner'), TELL_LENDER, ACCEPTS(),
  ],
  private_drainage: [
    ENQUIRY,
    EVIDENCE("Upload Installation And Emptying Records"),
    SPECIALIST, REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  rentcharge: [
    ENQUIRY,
    EVIDENCE("Upload Last Receipt"),
    outcome("Record Variation Excluding s.121", 'evidence_provided', 'doc', true),
    INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  estate_charge: [
    ENQUIRY,
    EVIDENCE("Upload Management Company Pack"),
    msg('client', "Advise On Estate Charge", "State what the estate charge is, the amount and payee, and that the client enters a deed of covenant with the company", "The property is subject to an estate charge: {issue}. You must sign a deed of covenant with the management company on completion. We will confirm the amount and what it covers."),
    TELL_LENDER, ACCEPTS(),
  ],
  possessory_title: [
    msg('seller_solicitor', "Query Class Of Title", "Ask why the title is not absolute, for any evidence supporting an upgrade, and whether the seller will pay for an indemnity", "The title is not absolute. Please confirm the reason, whether an application to upgrade it can be made, and whether your client will provide a defective title indemnity policy."),
    INDEMNITY, done("Record Upgrade Application Lodged", 'Reference'), TELL_LENDER, ACCEPTS(),
  ],
  // ── The register (findings.ts titleFindings): buying, and the same entry selling (`_sale`) ──
  caution: [
    msg('seller_solicitor', "Request Withdrawal Of Caution", "Ask who lodged the caution or inhibition and what it protects, and for its withdrawal (form WCT) or a court order before exchange", "The register shows a caution or inhibition: {issue}. Please confirm who lodged it and why, and send us its withdrawal (form WCT), or the court order removing an inhibition, before exchange."),
    done("Record Cancellation Application (CCT / CCD)", "Reference And End Of Objection Period", 'doc'),
    outcome("Record Withdrawn Or Cancelled", 'restriction_complied', 'check', true),
    refer('partner'), FATAL,
  ],
  caution_sale: [
    msg('client', "Request Information From Client", "Ask who lodged the caution or inhibition and why", "The register of your property shows a caution or inhibition: {issue}. It must be removed before the sale. Please tell us what you know about who lodged it and why."),
    done("Record Withdrawal Requested From Cautioner", "Name And Date"),
    done("Record Cancellation Application (CCT / CCD)", "Reference And End Of Objection Period", 'doc'),
    outcome("Record Withdrawn Or Cancelled", 'restriction_complied', 'check', true),
  ],
  charging_order: [
    msg('seller_solicitor', "Request Creditor's Figure And Undertaking", "Request the charging order creditor's redemption figure and an undertaking to pay it from the proceeds on completion", "The register shows a charging order restriction: {issue}. Please send us the creditor's redemption figure and your undertaking to pay it on completion and to apply to remove the restriction."),
    outcome("Record Undertaking Received", 'restriction_complied', 'check', true),
    TELL_LENDER, FATAL,
  ],
  charging_order_sale: [
    msg('client', "Notify Client Of Repayment", "State that the charging order is paid from the proceeds, and request the creditor's details", "There is a charging order on your property: {issue}. It will be repaid from the sale proceeds on completion. Please send us the creditor's details and any correspondence."),
    done("Record Redemption Figure Requested", "Creditor And Reference", 'money'),
    outcome("Record Figure And Undertaking", 'restriction_complied', 'check', true),
  ],
  form_ll: [
    msg('seller_solicitor', "Request Confirmation Of Certificate", "Ask for confirmation that the conveyancer's certificate required by the restriction will be given on completion", "The register contains a restriction requiring a conveyancer's certificate that the person signing the transfer is the owner. Please confirm that you will provide it on completion."),
    outcome("Record Certificate Confirmed", 'restriction_complied', 'check', true),
  ],
  form_ll_sale: [
    done("Record Owner Identified To Restriction Standard", "Method (In Person, Certified ID)", 'people'),
    outcome("Record Certificate Ready", 'restriction_complied', 'check', true),
  ],
  form_a_sale: [
    msg('client', "Request Second Trustee", "Explain that the money must be paid to two trustees; ask who will be appointed (a family member or the firm), and for the death certificate if the co-owner has died", "Because of the way the property is held, the sale proceeds must be paid to two trustees. Please confirm who will act as second trustee with you (often a family member), and send us the death certificate if your co-owner has died."),
    outcome("Record Deed Of Appointment", 'deed_or_declaration', 'doc', true),
    msg('seller_solicitor', "Update Buyer's Solicitor", "State that a second trustee is being appointed and will sign the transfer", 'A second trustee is being appointed and will sign the transfer with our client.'),
  ],
  home_rights: [
    msg('seller_solicitor', "Request Release", "Request the spouse's signed release of home rights (with form HR4) before exchange, or the decree absolute or death certificate ending them", "The register shows a home rights notice: {issue}. Please send us the signed release with form HR4 before exchange, or evidence that the rights have ended."),
    EVIDENCE("Upload Release And HR4"),
    done("Record Signed Occupier Waiver", "Signatory"),
  ],
  home_rights_sale: [
    msg('client', "Request Spouse's Release", "State that the spouse or civil partner must release their home rights and needs independent legal advice", "Your spouse or civil partner has registered home rights over the property. They must sign a release before exchange and should take independent legal advice first."),
    EVIDENCE("Upload Signed Release And HR4"),
  ],
  unilateral_notice: [
    msg('seller_solicitor', "Query Unilateral Notice", "Ask what the unilateral notice protects, and for its removal (UN2 by the beneficiary, or a UN4 application to cancel) before exchange", "The register shows a unilateral notice: {issue}. Please confirm what it protects and arrange its removal before exchange."),
    outcome("Record Removed Or Not Binding", 'evidence_provided', 'check', true),
    refer('partner'), INDEMNITY,
  ],
  court_order: [
    msg('seller_solicitor', "Request Order And Terms", "Request a copy of the order or claim and the written consent of the party who registered it", "The register shows a court order or pending action: {issue}. Please send a copy of the order or claim, and the written consent to this sale of the party who registered it. We cannot exchange until it is dealt with."),
    refer('partner'),
    outcome("Record Consent Or Discharge", 'consent_obtained', 'doc', true),
    FATAL,
  ],
  restriction_consent: [
    msg('seller_solicitor', "Request Certificate Or Consent", "Ask who gives the certificate or consent the restriction requires, its fee and any deed of covenant, and check that the company named still exists", "The register contains a restriction requiring a certificate or consent: {issue}. Please confirm who will provide it, the fee, and whether a deed of covenant or membership transfer is required, and provide it for completion."),
    done("Record Companies House Check On Company", "Active, Or Dissolved (Then Restore Or Apply To Disapply On RX2)", 'search'),
    outcome("Record Certificate Or Consent", 'consent_obtained', 'check', true),
  ],
  restriction_consent_sale: [
    done("Record Certificate Or Consent Requested", "Requested From, And Fee", 'doc'),
    msg('client', "Notify Client Of Fee", "State that a certificate or consent is needed for the sale, and its cost", "Your title contains a restriction requiring a certificate or consent for the sale: {issue}. We have requested it. The fee will be paid from the sale proceeds."),
    outcome("Record Certificate Or Consent", 'consent_obtained', 'check', true),
  ],
  option_preemption: [
    msg('seller_solicitor', "Request Release Or Notice", "Request the release of the option or pre-emption, or the notice served under it with proof that the period expired without acceptance; check whether an option from before 6 April 2010 has lapsed after 21 years", "The register protects an option or right of pre-emption: {issue}. Please send us its release, or the notice served under it and evidence that the period expired without acceptance."),
    outcome("Record Released Or Expired", 'evidence_provided', 'check', true),
    TELL_LENDER,
  ],
  s157_resale: [
    msg('seller_solicitor', "Request Council's Consent", "Request the council's consent, or evidence that the buyer has lived or worked in the area for three years: a sale in breach of a s.157 covenant is void", "The title contains a Housing Act 1985 s.157 resale covenant: {issue}. A sale in breach is void. Please send us the council's consent, or confirm what the council requires to show that our client qualifies."),
    msg('client', "Request Evidence Of Local Connection", "Request proof that the client has lived or worked in the designated area for the last three years", "The property can be sold only to someone who has lived or worked in the area for the last three years. Please send us evidence of this (council tax bills, payslips or an employer's letter)."),
    EVIDENCE("Upload Council's Consent"),
    TELL_LENDER,
  ],
  overage: [
    msg('seller_solicitor', "Query Overage", "Ask whether this sale triggers the overage, what is payable, and whether a deed of covenant with the overage owner is needed", "The title contains an overage or clawback provision: {issue}. Please confirm whether this sale triggers any payment, and whether a deed of covenant with the overage owner is required."),
    EVIDENCE("Upload Certificate Or Deed Of Covenant"),
    msg('client', "Advise On Overage", "State that a future sale or planning permission may trigger a payment to a third party", "The property is subject to overage: {issue}. A later planning permission or sale may require a payment to the overage owner. We will confirm what triggers it."),
    TELL_LENDER,
  ],
  chancel: [
    msg('client', "Advise On Chancel Liability", "Explain chancel repair liability, that a registered notice binds the client, and the likely amount; do not contact the parish council first (it makes the risk known and uninsurable)", "The property is registered as liable to contribute to the repair of the parish church chancel: {issue}. We will advise you on the possible cost and the options."),
    INDEMNITY, TELL_LENDER, ACCEPTS(),
  ],
  mines_minerals: [
    msg('client', "Notify Client", "State that a third party owns the mines and minerals (or has manorial rights), and whether they can be worked from the surface", "The mines and minerals under the property, or manorial rights, belong to a third party: {issue}. We will confirm whether they can be worked from the surface and whether insurance is advisable."),
    INDEMNITY, ACCEPTS("Record Client Advised"),
  ],
  positive_covenant: [
    msg('seller_solicitor', "Query Covenant Chain", "Ask whether the seller gave an indemnity covenant, whether a deed of covenant with the estate or management company is needed, its fee, and whether any charges are in arrears", "The title contains positive covenants: {issue}. Please confirm whether your client gave an indemnity covenant, whether a deed of covenant is required, its fee, and that there are no arrears."),
    msg('client', "Advise On Covenants", "State the covenants the client takes on (to maintain, to contribute) and their cost", "The property is subject to obligations to maintain or contribute: {issue}. They will bind you as owner. We will confirm the cost."),
    ACCEPTS(),
  ],
  common_land: [
    ENQUIRY,
    EVIDENCE("Upload Commons Entry Against Plan"),
    msg('client', "Advise Client", "Advise on what is registered, that it cannot be built on or fenced, and the access position", "The search shows common land or a village green near or on the property: {issue}. It cannot be built on or fenced, and a right may be needed to drive over it. We will advise you before exchange."),
    refer('partner'), TELL_LENDER, FATAL,
  ],
  right_of_way: [
    ENQUIRY,
    msg('client', "Notify Client", "State that a public path crosses or adjoins the land, must be kept open, and can be moved only by a diversion order", "A public right of way crosses or adjoins the property: {issue}. It must be kept open and can be moved only by a council order."),
    ACCEPTS(),
  ],
  coastal_erosion: [
    ENQUIRY,
    msg('client', "Advise Client", "Advise on the erosion risk, the shoreline policy, the expected life of the property, and that insurance will not cover it", "The property is at risk of coastal erosion: {issue}. Insurance does not cover erosion and lenders may not lend. Please read our advice before deciding whether to proceed."),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), ACCEPTS(), FATAL,
  ],
  compulsory_purchase: [
    ENQUIRY,
    msg('client', "Advise Client", "Advise on the scheme, the compensation payable and blight notices", "The search shows a compulsory purchase or scheme affecting the property: {issue}. We will advise you on its extent, timing and compensation before you decide whether to proceed."),
    refer('partner'), TELL_LENDER, ACCEPTS(), FATAL,
  ],
  // ── Leases (findings.ts leaseFindings, record_property_event) ──
  event_fee: [
    msg('seller_solicitor', "Query Fee", "Ask how the fee is calculated, the amount on this sale and on a resale, who pays it, and whether the landlord gave the CMA undertakings", "The lease charges a fee on resale or subletting: {issue}. Please confirm how it is calculated, the amount payable on this sale and who pays it, and whether the landlord has given the CMA undertakings."),
    msg('client', "Advise Client On Resale Fee", "State in writing the cost of the fee to the client (or their estate) on a resale, with a worked figure", "The lease charges a fee when the flat is sold or let: {issue}. The fee would be payable by you or your estate on a resale. We will confirm the likely amount in writing."),
    ACCEPTS(),
  ],
  reversionary_lease: [
    msg('seller_solicitor', "Query Term Dates", "Ask for the grant date and the term start date, and how a lease taking effect more than 21 years later can be valid", "The lease appears to take effect more than 21 years after it was granted, which would make it void. Please confirm the dates and the basis on which the lease is valid."),
    refer('partner'), outcome("Record Rectification Or New Lease", 'deed_of_variation', 'doc', true), FATAL,
  ],
  lease_extension_notice: [
    msg('seller_solicitor', "Request Notice And Counter-Notice", "Request the s.42 notice, the landlord's counter-notice, the deposit paid, and the draft assignment of the benefit of the notice for the contract", "Please send us the section 42 notice, the counter-notice, confirmation of the deposit paid, and the draft deed assigning the benefit of the notice, to be completed with the transfer."),
    deadline("Tribunal Application Due (6 Months From Counter-Notice)", 20),
    done("Record Assignment Of Notice", "Date"),
    outcome("Record Lease Extension", 'lease_extended', 'doc', true),
    TELL_LENDER,
  ],
  freeholder_dissolved: [
    done("Record Companies House Check", "Dissolution Date, Company Number", 'search'),
    msg('seller_solicitor', "Query Freehold Position", "Ask whether the company will be restored, the freehold bought from the Crown (form BVC4) or a vesting order sought, and who gives consents and insures meanwhile", "The freeholder (or management company) has been dissolved, so its property has passed to the Crown. Please confirm whether the company will be restored, the freehold bought from the Crown, or a court order sought, and who gives consents and insures the building meanwhile."),
    refer('partner'), INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  lease_breach: [
    msg('seller_solicitor', "Request Remedy Of Breach", "Request the landlord's notice, details of the breach, and the landlord's written confirmation before exchange that it is remedied or waived", "The landlord alleges a breach of the lease: {issue}. Please send us the landlord's notice and, before exchange, the landlord's written confirmation that the breach is remedied, or a licence or waiver."),
    outcome("Record Breach Resolved", 'other', 'check', true), INDEMNITY, TELL_LENDER,
  ],
  enfranchisement_in_progress: [
    msg('seller_solicitor', "Request Enfranchisement Update", "Request the initial notice, the participation agreement, the contribution due from the client, and the election the buyer must make within 14 days of completion to participate", "Please send us the collective enfranchisement initial notice and participation agreement, confirm the contributions due, and confirm how the buyer elects to participate (within 14 days of the assignment)."),
    deadline("Election To Participate Due (14 Days From Completion)", 10),
    msg('client', "Advise Client", "Advise on joining the freehold purchase, its cost, and that collective purchase of the freehold ends the building safety cost protections", "The flat owners are buying the freehold together. We will advise you on whether to participate, the cost, and the effect on the building safety cost protections."),
    ACCEPTS(),
  ],
  lease_plan_mismatch: [
    msg('seller_solicitor', "Request Deed Of Rectification", "Request a deed of rectification with a corrected plan, signed by the landlord (and its lender), registered before or with our transfer", "The lease plan does not match the flat: {issue}. Please provide a deed of rectification with a corrected plan, signed by the landlord, before exchange."),
    outcome("Record Deed Of Rectification", 'deed_of_variation', 'doc', true), INDEMNITY, TELL_LENDER,
  ],
  // ── Shapes from the leasehold research ──
  'shape:park_home': [
    msg('seller_solicitor', "Request Sale Forms", "Request the buyer's information form, the written statement (pitch agreement) with the date it was made or last assigned, the pitch fee and, only if it has not been assigned since the 2013 rules (2014 in Wales), the notice of proposed sale", "Please send us the buyer's information form, the written statement showing when the agreement was made or last assigned, and the current pitch fee. If the agreement has not been assigned since the 2013 rules (2014 in Wales), please also send the notice of proposed sale given to the site owner."),
    deadline("Older Agreement Only: Site Owner's 21-Day Objection Period Ends", 15),
    done("Record Agreement Assigned", "Date And Form Used", 'doc'),
    done("Record Commission Paid To Site Owner", "Amount (Up To 10%), Date And Reference", 'money'),
    deadline("Notice Of Assignment Due To Site Owner (7 Days After Completion)", 5),
    done("Record Notice Of Assignment Given", "Date, Method, And Site Owner's Receipt", 'check'),
    msg('client', "Advise Client", "Advise that a park home is a chattel on a pitch, not land: no conventional mortgage, 10% commission to the site owner on sale, pitch fees rise yearly", "A park home is not land. You would buy the home and the right to keep it on the pitch, and a conventional mortgage is not available. The site owner takes a commission of up to 10% when it is sold, and the pitch fee increases each year."),
    ACCEPTS(),
  ],
  'shape:discount_sale': [
    msg('client', "Request Eligibility Certificate", "Request the council's eligibility certificate (local connection, first-time buyer, income cap) and explain that the discount applies to every future sale", "This is a discounted home (First Homes or discount market sale). Please send us the council's eligibility certificate. The discount is permanent: you must sell at the same discount."),
    EVIDENCE("Upload Eligibility Certificate And s.106 Terms"),
    TELL_LENDER,
  ],
  'shape:retirement': [
    msg('seller_solicitor', "Request Age Restrictions And Fees", "Request the age and occupation restrictions, the event or exit fees, the service charge including any warden or care element, and any restrictions on buyers", "Please confirm the age and occupation restrictions, any event or exit fees payable on resale, the service charge including any care or warden element, and any restrictions on who may buy."),
    msg('client', "Advise On Retirement Terms", "Advise in writing on the age restriction, resale (slow, to a limited market), event fees and service charges", "Retirement properties have restrictions on who may live in and buy them, and usually charge a fee on resale. We will set out the terms for this property in writing."),
    ACCEPTS(),
  ],
  // ── Building safety (Building Safety Act 2022), each case its own steps ──
  bsa_non_qualifying: [
    msg('seller_solicitor', "Request Certificates And Remediation Position", "Request the leaseholder deed of certificate and the landlord's certificate, the reason the lease is not qualifying (granted after 14 February 2022 without replacing an older lease, or the owner then had more than three UK homes), the building's defects, the works planned and who is paying", "The lease may not be a qualifying lease under the Building Safety Act 2022: {issue}. Please send us the leaseholder deed of certificate, the landlord's certificate, the latest fire risk appraisal or EWS1, and details of any remediation works, their cost and funding."),
    msg('client', "Advise On Uncapped Costs", "Advise in writing that the leaseholder protections do not apply, so remediation costs (including cladding, in some cases) may be charged without a cap, and the options: price, a retention, a seller covenant, or not proceeding", "The flat does not have the Building Safety Act protections, so you could be charged remediation costs without a cap: {issue}. Please read our advice before deciding whether, and on what terms, to proceed."),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), ACCEPTS(), FATAL,
  ],
  bsa_landlord_certificate: [
    msg('seller_solicitor', "Chase Landlord's Certificate", "Ask the seller's solicitor to chase the landlord's certificate (due within 4 weeks of the deed of certificate) and send it with its supporting reports before exchange", "The landlord's certificate under the Building Safety Act is outstanding. It is due within four weeks of the leaseholder's deed of certificate. Please chase it and send it to us with the supporting reports before exchange."),
    deadline("Landlord's Certificate Due", 20),
    EVIDENCE("Upload Landlord's Certificate"),
    TELL_LENDER,
  ],
  bsa_remediation: [
    msg('seller_solicitor', "Request Remediation Position", "Request the remediation order, contribution order or scheme (Building Safety Fund, Cladding Safety Scheme, developer contract), the stage reached, what is not covered, interim costs such as a waking watch, and who keeps any refunds", "Please confirm the remediation position for the building: any remediation or contribution order, the funding scheme and its stage, what is not covered, any interim measures and their cost, and who will receive any refunds."),
    msg('client', "Advise Client", "Advise on the works, the disruption, what the client may still pay (non-cladding defects within the cap, interim measures) and the timetable", "The building is being remediated: {issue}. We will advise you on the works, the timetable and any cost you may still be charged."),
    EVIDENCE("Upload Scheme Or Order"),
    outcome("Record Retention", 'evidence_provided', 'money', true),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true),
  ],
  bsa_higher_risk: [
    done("Record Building Safety Regulator Register Check", "Registration Status, Accountable Person", 'search'),
    msg('seller_solicitor', "Request Registration And Certificates", "Request the building's registration with the Building Safety Regulator, the accountable person, any building assessment certificate and (for a new build) the completion certificate required before occupation", "The building is 18 m or 7 storeys or more. Please confirm its registration with the Building Safety Regulator, the accountable person, and any building assessment certificate. For a new build, please send the completion certificate: occupation before it is issued is an offence."),
    EVIDENCE("Upload Registration Or Completion Certificate"),
    TELL_LENDER, FATAL,
  ],
  ews1: [
    msg('seller_solicitor', "Request EWS1 Or Fire Risk Appraisal", "Request a current EWS1 (valid for 5 years) by a qualified signatory, or a PAS 9980 fire risk appraisal summary where the lender accepts one", "The lender requires evidence on the external walls. Please send us a current EWS1 form (signed by a qualified assessor within the last 5 years) or a PAS 9980 fire risk appraisal summary."),
    EVIDENCE("Upload EWS1 Or Appraisal"),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true),
  ],
  // ── Construction and the ground (record_property_event, findings.ts) ──
  raac_hac: [
    msg('seller_solicitor', "Request Structural Report", "Request any structural engineer's survey of the RAAC or high alumina cement, its condition category, and remediation carried out or planned", "The property may contain RAAC or high alumina cement: {issue}. Please send us any structural engineer's report and details of any remediation."),
    SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS(), FATAL,
  ],
  mundic: [
    done("Record Mundic Screening Ordered (RICS Stage 1)", 'Reference', 'search'),
    SPECIALIST,
    msg('client', "Advise On Mundic Test", "Explain the mundic classification: Class A is lendable, Class B usually is not", "The property is in an area where mundic (concrete made with mine waste) is found: {issue}. A test is needed to classify it. Most lenders lend only on Class A."),
    TELL_LENDER, REDUCE, ACCEPTS(), FATAL,
  ],
  knotweed: [
    msg('seller_solicitor', "Request Management Plan", "Request the specialist's survey, the RICS category, the management plan and its insurance-backed guarantee, and whether the guarantee transfers", "The property has, or had, Japanese knotweed: {issue}. Please send us the specialist's survey, the management plan and its insurance-backed guarantee, and confirm that the guarantee transfers to the buyer."),
    SPECIALIST, TELL_LENDER, outcome("Record Retention For Treatment", 'retention_agreed', 'money', true), REDUCE, ACCEPTS(),
  ],
  subsidence: [
    msg('seller_solicitor', "Request Claim File", "Request the insurance claim history, the certificate of structural adequacy, monitoring results, and whether the insurer will continue cover", "The property has a history of subsidence or heave: {issue}. Please send us the claim file, the certificate of structural adequacy and any monitoring results, and confirm whether the insurer will continue cover."),
    done("Record Buildings Insurance Quote", "Insurer And Terms", 'shield'),
    SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS(),
  ],
  green_deal: [
    msg('seller_solicitor', "Request Green Deal Plan", "Request the Green Deal plan, its balance and repayments; the buyer must acknowledge it in the contract (the debt stays with the meter)", "The property has a Green Deal plan: {issue}. Please send us the plan, its balance and repayments. The contract must contain the buyer's acknowledgement."),
    msg('client', "Notify Client", "State that the Green Deal charge is paid through the electricity bill and stays with the property", "The property has a Green Deal plan, repaid through the electricity bill: {issue}. The plan stays with the property, so you would take over the repayments."),
    TELL_LENDER, outcome("Record Redeemed By Seller", 'price_reduced', 'money', true), ACCEPTS(),
  ],
  failed_insulation: [
    msg('seller_solicitor', "Request Guarantee", "Request the cavity or external wall insulation guarantee (CIGA or SWIGA), the installer's details, and any damp or claim history", "The property has retrofitted cavity or external wall insulation: {issue}. Please send us the guarantee, the installer's details and any history of damp or claims."),
    SPECIALIST, REDUCE, ACCEPTS(),
  ],
  oil_tank: [
    msg('seller_solicitor', "Request Tank Details", "Request the oil tank's installation certificate (OFTEC), age, bunding and any leak history", "The property is heated by oil. Please send us the tank's installation certificate, and confirm its age, whether it is bunded, and any history of leaks."),
    EVIDENCE("Upload Tank Certificate"), outcome("Record Retention Or Price Change", 'price_reduced', 'money', true), ACCEPTS(),
  ],
  septic_discharge: [
    msg('seller_solicitor', "Request Replacement Of Septic Tank", "A septic tank discharging to a watercourse breaches the General Binding Rules and must be replaced or upgraded: ask who will do so before completion, or agree a price reduction or retention", "The septic tank discharges to surface water, in breach of the General Binding Rules. Please confirm whether your client will replace or upgrade it before completion, or propose a price reduction."),
    SPECIALIST, outcome("Record Replaced Before Completion", 'evidence_provided', 'check', true), REDUCE, TELL_LENDER,
  ],
  mining: [
    done("Record Mining Report Ordered (CON29M)", 'Reference', 'search'),
    msg('client', "Advise Client", "Advise on the mining report: mine entries within 20 m, past subsidence claims, and the right to claim for coal mining subsidence damage", "The property is in a mining area: {issue}. We will advise you on the report and any ground stability work recommended."),
    SPECIALIST, TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), ACCEPTS(),
  ],
  contaminated_land: [
    msg('client', "Advise On Liability", "Advise that an owner can become liable to clean up contaminated land, and on the consultant's report", "The search shows possible contamination: {issue}. An owner can be made liable for the cost of clean-up. We recommend an environmental consultant's report before exchange."),
    SPECIALIST, TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), REDUCE, ACCEPTS(), FATAL,
  ],
  flood_risk: [
    done("Record Buildings Insurance Quote", "Insurer, Premium And Excess", 'shield'),
    msg('client', "Advise On Flood Risk", "Advise on the flood risk, insurance (Flood Re does not cover homes built after 2009, or most blocks of 4+ flats or lets) and flood resilience", "The property is at high risk of flooding: {issue}. Please obtain a buildings insurance quote before exchange. Flood Re does not cover homes built after 2009, or most blocks of 4 or more flats or lets."),
    TELL_LENDER, outcome("Record Lender's Response", 'lender_confirmed', 'check', true), ACCEPTS(),
  ],
  planning_enforcement: [
    msg('seller_solicitor', "Request Notice And Status", "Request the enforcement or breach notice, its requirements and deadline, and the council's current position: an indemnity does not cover live enforcement", "The search shows planning enforcement: {issue}. Please send us the notice and confirm the council's current position."),
    refer('partner'), outcome("Record Retrospective Permission", 'retrospective_consent', 'doc', true), REDUCE, TELL_LENDER, FATAL,
  ],
  build_over: [
    msg('seller_solicitor', "Request Build-Over Agreement", "Request the water company's build-over agreement or consent for any extension over a public sewer (many pre-2011 private drains became public in 2011); an indemnity is available only before the water company is approached", "The search shows that the property may be built over a public sewer. Please send us the water company's build-over agreement, or confirm one is not required."),
    EVIDENCE("Upload Build-Over Agreement"), INDEMNITY, TELL_LENDER,
  ],
  unadopted_road: [
    msg('seller_solicitor', "Query Access And Maintenance", "Request the right of way over the road to the adopted highway, who maintains it, any s.38 adoption agreement and bond, and the costs", "The road is not adopted. Please confirm the right of way to the adopted highway, who maintains the road and at what cost, and whether a section 38 adoption agreement and bond is in place."),
    EVIDENCE("Upload s.38 Agreement Or Maintenance Terms"), INDEMNITY, TELL_LENDER,
  ],
  // ── Money and finance (shapes.ts, record_property_event) ──
  'shape:islamic_finance': [
    msg('lender', "Request Structure And Instructions", "Ask whether the bank uses Ijara or diminishing musharaka, whether its own solicitors act, and for the lease or co-ownership agreement to complete with the purchase", "Please confirm the structure of the home purchase plan (Ijara or diminishing musharaka) and whether you are separately represented, and send us the agreements that complete with the purchase."),
    done("Record SDLT Alternative Finance Relief", "Who Files, And Which Relief", 'money'),
    done("Record First Transfer Prepared (Seller To Bank)", "Signatory And Date", 'doc'),
    done("Record Lease Or Co-Ownership Agreement Signed", "Term, Rent And Option To Buy", 'doc'),
    done("Record Plan For Both Registrations", "Bank As Owner, Client's Lease And Notice, In Order", 'case'),
    done("Record Client's Independent Legal Advice", "Adviser And Date", 'people'),
    msg('client', "Advise On Structure", "Explain that the bank (or its company) owns the property while the client pays rent and buys its share, and the effect on insurance (Takaful) and SDLT", "Under a home purchase plan the bank buys the property, and you pay rent and buy the bank's share over time. This affects the documents, Stamp Duty and insurance, and we will advise you on each."),
    outcome("Record Bank's Instructions", 'lender_confirmed', 'check', true),
  ],
  'shape:guarantor': [
    msg('client', "Arrange Guarantor's Independent Legal Advice", "State that the guarantor (or joint borrower who will not own the home) must have independent legal advice and their own ID check, and takes no share in the property", "Your guarantor (or the joint borrower who will not be an owner) must obtain independent legal advice before signing, and we must verify their identity. They will not own a share of the property unless you agree a separate declaration of trust."),
    ID_CHECK,
    EVIDENCE("Upload Independent Legal Advice Certificate"),
  ],
  'shape:family_assist': [
    msg('client', "Advise On Family Security", "Explain that the family member's savings or a charge on their home secures the loan, that they need independent legal advice, and when the security is released", "Your family member's savings, or a charge on their home, will help secure your mortgage. They need independent legal advice. We will confirm when the security is released."),
    ID_CHECK,
    EVIDENCE("Upload Independent Legal Advice Certificate"),
    outcome("Record Security Registered And Release Diarised", 'lender_confirmed', 'check', true),
  ],
  'shape:bridging': [
    msg('lender', "Request Lender's Requirements", "Ask whether the loan is regulated, who acts for the lender, the exit evidence required, and the consents needed for any other charge", "Please confirm whether the loan is regulated, who acts for you, the exit route you need evidenced, and any consents required."),
    msg('client', "Advise On Exit And SDLT", "Advise on the exit (sale or refinance) and its deadline, and that buying before selling means the higher Stamp Duty rates now, refundable if the old home sells within 3 years", "A bridging loan must be repaid by its end date, usually from your sale or a new mortgage. If you buy before you sell, the higher Stamp Duty rates apply now. You can reclaim the additional amount if you sell your old home within three years."),
    deadline("Bridging Loan Ends", 60),
    outcome("Record Lender's Instructions", 'lender_confirmed', 'check', true),
  ],
  'shape:hmo': [
    msg('seller_solicitor', "Request Licence And Certificates", "Request the HMO or selective licence, the planning position (C4 or sui generis, any Article 4), fire safety, gas and electrical certificates, and any rent repayment orders", "Please send us the HMO licence (or selective licence), the planning permission or evidence of lawful use as an HMO, the fire risk assessment and the gas and electrical certificates, and confirm that there are no rent repayment orders or council notices."),
    msg('client', "Advise On New Licence", "State that the licence is personal to the seller: the client must apply (or obtain a temporary exemption notice) from completion", "An HMO licence does not transfer with the property. You must apply for your own licence (or a temporary exemption notice) from completion."),
    EVIDENCE("Upload Licence And Planning Evidence"),
    TELL_LENDER,
  ],
  'shape:holiday_let': [
    msg('client', "Advise On Holiday Letting", "Advise on the end of the furnished holiday let tax regime (April 2025), second-home council tax premiums (up to 100% in England, 300% in Wales), planning (Wales use classes C5 and C6), and any lease or covenant restriction on short lets", "The furnished holiday let tax regime ended in April 2025, councils can charge a council tax premium on second homes (up to 100% in England and 300% in Wales), and planning rules in Wales are stricter. We will check the title and any lease for restrictions on short lets."),
    ENQUIRY, TELL_LENDER, ACCEPTS(),
  ],
  care_charge: [
    msg('client', "Request Deferred Payment Agreement", "Request the council's deferred payment agreement from the client (or their attorney), and the council's redemption figure", "The council has a charge on the property for care fees under a deferred payment agreement. Please send us the agreement. We will request the council's redemption figure so that it can be paid on completion."),
    done("Record Redemption Figure Requested", "Council And Reference", 'money'),
    EVIDENCE("Upload Redemption Figure"),
  ],
  short_sale: [
    msg('client', "Advise On Shortfall", "Advise that the sale will not clear the mortgage: the lender must agree in writing to release its charge for less, the shortfall becomes an unsecured debt, and where to obtain debt advice", "The sale price will not clear your mortgage. Your lender must agree in writing to release its charge, and you will remain liable for the shortfall as an unsecured debt. We recommend that you obtain free debt advice."),
    msg('lender', "Request Short Sale Consent", "Request each chargee's written consent to the sale at this price and to release of its charge on receipt of the proceeds", "Our client is selling for less than the amount secured. Please confirm in writing that you consent to the sale at this price and will release your charge on receipt of the net proceeds."),
    EVIDENCE("Upload Every Lender's Written Consent"),
    FATAL,
  ],
  // ── The property (record_property_event), from the title research ──
  proprietor_dissolved: [
    done("Record Companies House Check", "Dissolution Date, Company Number", 'search'),
    msg('seller_solicitor', "Query Title", "Ask whether the company will be restored to the register, or the property bought from the Crown (Treasury Solicitor or the Duchy)", "The registered owner is a dissolved company, so the property has passed to the Crown. Please confirm whether the company will be restored before exchange or the property bought from the Crown."),
    refer('partner'), EVIDENCE("Upload Restoration Or Crown Transfer"), FATAL,
  ],
  separate_title: [
    done("Record Official Copies Of Other Title", "Title Number And Owner", 'search'),
    msg('seller_solicitor', "Confirm Included In Contract", "Ask for confirmation that the seller owns the separate title and that it is in the contract and transfer, or how it is held (lease, licence)", "The garage or parking space is on a separate title. Please confirm that your client owns it and that it is included in the contract and transfer. If it is held on a lease or licence, please send the document."),
    EVIDENCE("Upload Other Title Or Lease"),
    TELL_LENDER,
  ],
  party_wall: [
    msg('seller_solicitor', "Request Notice Or Award", "Request the party wall notice and award, whether the works are finished and signed off, and whether the surveyor's appointment passes to the buyer", "Please send us the party wall notice and award, and confirm whether the works are complete and signed off and whether any payment is outstanding."),
    EVIDENCE("Upload Award"),
    outcome("Record Retention Or Indemnity", 'indemnity_policy', 'shield', true), ACCEPTS(),
  ],
  ransom_strip: [
    done("Record Highway Plan Compared With Title Plan", "Land Between Boundary And Road", 'search'),
    msg('seller_solicitor', "Request Strip Or Right Of Way", "Ask for the strip to be transferred as part of the sale, or an express right of way over it from its owner", "There appears to be a strip of land between the property and the adopted road that your client does not own. Please arrange a transfer of the strip, or a deed granting a right of way over it, before exchange."),
    outcome("Record Strip Or Right Granted", 'deed_or_declaration', 'doc', true), INDEMNITY, TELL_LENDER, FATAL,
  ],
  cross_border: [
    done("Record Searches With Both Councils", "Councils Searched", 'search'),
    done("Record Price Apportioned Between England And Wales", "Apportionment And Basis", 'money'),
    msg('client', "Advise On SDLT And LTT", "State that the property is partly in England and partly in Wales, so SDLT and Land Transaction Tax are each paid on the relevant share", "The property crosses the border between England and Wales. Stamp Duty Land Tax is payable on the English part and Land Transaction Tax on the Welsh part. We will calculate the apportionment and file both returns."),
    outcome("Record Both Returns Planned", 'evidence_provided', 'check', true),
  ],
  'shape:overseas_entity': [
    msg('client', "Request Overseas Entity ID", "Request the overseas entity ID from the Register of Overseas Entities, the verified beneficial owners, the board resolution and the signatories", "Please send us the entity's overseas entity ID from Companies House, the list of its registered beneficial owners and the board resolution approving this transaction, and confirm who will sign for it."),
    done("Record ID Check On Register", "Register Entry"),
    ID_CHECK,
    EVIDENCE("Upload Register Entry And Resolution"),
    refer('mlro'),
  ],
  'shape:client_abroad': [
    msg('client', "Advise On Signing Abroad", "State how documents must be signed and witnessed abroad (notary or consulate, apostille where needed), and request certified ID and country of residence", "As you live outside the UK, your documents must be signed before a notary or at a British consulate. Please send us certified copies of your ID and proof of address, and confirm which country you live in and for how long."),
    ID_CHECK,
    EVIDENCE("Upload Certified ID"),
    msg('client', "Confirm Tax Residence", "Ask a buyer about UK residence in the last year (non-resident Stamp Duty surcharge), or tell a seller about the 60-day Capital Gains Tax report", "Please confirm how many days you spent in the UK in the 12 months before completion. This determines whether the non-resident Stamp Duty surcharge applies (or, on a sale, the Capital Gains Tax report due within 60 days)."),
  ],
  // Selling a leasehold flat: the seller gives the leaseholder deed of certificate (Building Safety Act 2022, Sch 8) for the buyer, the lender and the landlord.
  deed_of_certificate: [
    msg('client', "Request Deed Of Certificate", "Ask the client to sign as a deed, before a witness, the leaseholder deed of certificate (whether the building is 11 m or 5 storeys or more, whether the flat was their main home on 14 February 2022, and how many properties they owned then), with evidence of their address on that date; or to confirm that the building is under 11 m and 5 storeys", "The buyer and their lender require a leaseholder deed of certificate under the Building Safety Act 2022. Please complete and sign the enclosed deed before a witness and return it with proof of your address on 14 February 2022. If the building is under 11 metres and under five storeys, please confirm this instead."),
    EVIDENCE("Upload Signed Deed Of Certificate"),
    msg('seller_solicitor', "Update Buyer's Solicitor", "State that we hold the leaseholder deed of certificate (or that it is being signed) and that it will go to the landlord and to them", "Our client has given the leaseholder deed of certificate. We are sending it to the landlord and enclose a copy for you."),
    outcome("Record Not Relevant Building (Under 11 m And 5 Storeys)", 'other', 'check', true),
  ],
  // Unregistered land, buying: the epitome examined, the two searches unregistered land needs, first registration after.
  unregistered_land: [
    msg('seller_solicitor', "Request Epitome And Deeds", "Request a full epitome: a good root of title at least 15 years old, every conveyance and mortgage since, each dated, stamped and executed, any receipted mortgages, and confirmation that the original deeds will be handed over on completion", "The title is unregistered. Please send us a full epitome from a good root at least 15 years old, with every conveyance and receipted mortgage since, and confirm that the original deeds will be handed over on completion."),
    done("Record Index Map Search Ordered (SIM)", 'Reference', 'search'),
    done("Record Land Charges Searches Ordered (K15)", "Names Searched And Years Of Ownership", 'search'),
    EVIDENCE("Upload Clear Search Results"),
    outcome("Record Statutory Declaration For Missing Deeds", 'deed_or_declaration', 'doc', true),
    INDEMNITY,
  ],
  // Unregistered land, selling: the epitome is ours to give from the client's deeds.
  unregistered_land_sale: [
    msg('client', "Request Original Deeds", "Request every original deed the client holds (conveyances, mortgages, receipts, statutory declarations), or their location (a bank, a previous solicitor), and whether any are missing", "Your property is not registered at HM Land Registry, so the buyer requires the original title deeds. Please send us every deed you hold, or tell us where they are kept and whether any are missing."),
    done("Record Epitome Sent To Buyer's Solicitor", "Documents And Date", 'doc'),
    EVIDENCE("Upload Epitome"),
    outcome("Record Statutory Declaration For Missing Deeds", 'deed_or_declaration', 'doc', true),
  ],
  // The title or lease read again after contracts were exchanged: the contract binds; what changed is put to the people who must know.
  late_title_information: [
    msg('seller_solicitor', "Query New Entry", "Ask for an explanation of the new entry and confirmation that it will be removed or dealt with by completion", "A fresh copy of the title shows an entry that was not disclosed before exchange. Please explain it and confirm how it will be dealt with by completion."),
    msg('client', "Notify Client", "State that a document read after exchange shows a new point, its effect on the client, and what we are doing", "A new point has arisen on the title since contracts were exchanged. We have raised it with the other side and will advise you when we have their reply."),
    TELL_LENDER, INDEMNITY, refer('partner'),
    outcome("Confirm No Effect", 'other', 'check', true),
  ],
  // The purchase is now funded by a mortgage: the lender's details, and the other side told the timing may move.
  funding_to_mortgage: [
    msg('client', "Request Lender And Broker Details", "Ask which lender and broker, when the application was made and when the valuation is booked; state that the mortgage offer is now needed before exchange", "You will now be buying with a mortgage, so we need your mortgage offer before exchange. Please confirm the lender, your broker, the date of your application and the date of the valuation."),
    msg('seller_solicitor', "Notify Other Side", "State that our client is now buying with a mortgage, and the expected timing", "Our client will now be buying with a mortgage. We will update you when the offer is issued."),
    outcome("Record Lender's Instructions", 'received', 'doc', true),
  ],
  // The purchase is now cash: the lender stood down, the other side told, the money evidenced again.
  funding_to_cash: [
    msg('lender', "Notify Lender Loan Not Required", "State that the client is buying without the mortgage and ask the lender (or broker) to close our instructions", "Our client will complete this purchase without a mortgage. Please close your instructions to us on this matter."),
    msg('seller_solicitor', "Notify Other Side", "State that our client is now buying without a mortgage", "Our client will now be buying without a mortgage."),
    outcome("Record All Parties Notified", 'other', 'check', true),
  ],
  // The client takes the file to another firm: their authority, the bill, the file and the case closed here.
  moving_firm: [
    msg('client', "Request Written Authority", "Ask for written confirmation that the client is moving the file, with the new firm's name and contact, and state what is owed on the bill", "Please confirm in writing that you authorise us to transfer your file, and provide the name and contact details of your new solicitors. We will send our bill to date."),
    EVIDENCE("Upload Authority"),
    msg('seller_solicitor', "Notify Other Side", "State that our client is instructing another firm, and give its details once known", "Our client is instructing new solicitors. We will send you their details when we have them."),
    done("Record File Sent To New Firm", "Method And Date"),
    closeCase('client_withdrew', "Close Case"),
  ],
  // We stop acting: notice to the client, the other side told, the file closed; an AML reason is never given.
  ceasing_to_act: [
    msg('client', "Give Notice To Client", "Give reasonable written notice that we will cease acting, with the date and what the client must do next (never the reason where it is an AML matter)", "We can no longer act for you on this matter. Please instruct another firm."),
    msg('seller_solicitor', "Notify Other Side", "State that we are no longer acting, without giving a reason", "We are no longer acting for our client in this matter."),
    refer('colp', "Refer To COLP"),
    outcome("Record File Transferred", 'evidence_provided', 'doc', true), outcome("Record Continuing To Act", 'other', 'check', true),
    closeCase('other', "Close Case"),
  ],
  // A copy the client asked for that is not on the file: find it, or tell them where it is.
  copy_not_found: [
    outcome("Upload Document", 'received'),
    msg('seller_solicitor', "Request Copy From Other Side", "Request a copy of the document the client asked for", "Please send us a further copy of the document."),
    msg('client', "Notify Client", "State that we are obtaining the copy and when the client will have it", "We are obtaining a copy of the document you asked for and will send it to you on receipt."),
  ],
  // CONVEYi held back something it would have done: a person does it, or takes the case over.
  automation_blocked: [TAKE_OVER, refer('partner'), outcome("Record Done Manually", 'evidence_provided', 'check', true)],
  // A client's proof-of-funds answers could not be saved: they are safe on the case; a person files them.
  pof_save_failed: [outcome("Record Filed Manually", 'evidence_provided', 'check', true), TAKE_OVER],
  // InTouch says cancelled, but contracts are exchanged here: the contract binds; a partner decides.
  cancelled_after_exchange: [
    msg('seller_solicitor', "Confirm Position With Other Side", "Ask for confirmation of the position: contracts are exchanged, so ask whether completion is still intended or a notice to complete or rescission is in contemplation", "Contracts have been exchanged on this matter. Please confirm whether your client intends to complete."),
    msg('client', "Notify Client", "State that the case system shows the matter cancelled but contracts are exchanged and binding, and that we are confirming the position", "Contracts have been exchanged on your transaction and remain binding. We are confirming the position with the other side and will report their reply."),
    refer('partner'), DATES, FATAL,
  ],
  payment_misdirected: [
    done("Record Recall Requested From Bank", "Contact And Reference", 'money'),
    done("Record Freeze Request To Receiving Bank", 'Bank And Reference', 'shield'),
    done("Record Report To Report Fraud", 'Crime Reference Number', 'shield'),
    refer('colp', "Report To COLP"),
    done("Record Insurer Notified", 'Insurer And Reference', 'shield'),
    msg('client', "Notify Client", "State that completion money was sent to the wrong account, that we are recovering it, that the firm makes good any loss, and that we will confirm a new completion time", "The payment for your completion was sent to the wrong account. We are recovering it, and the firm will make good any loss. We will confirm the new completion time as soon as possible."),
    msg('seller_solicitor', "Notify Other Side", "State that completion is delayed by a payment problem and agree a new time; give no details of the fraud", "Completion is delayed by a problem with the payment. Please contact us to agree a new completion time."),
    outcome("Record Money Recovered Or Replaced", 'funds_in_place', 'money'), DATES,
  ],
  // The keys are the seller's: only the seller's solicitor tells the agent to hold or release them, so a buyer asks their solicitor.
  completion_missed: [
    msg('seller_solicitor', "Agree New Completion Time", "State that completion did not take place today and agree a new time; reserve the position on compensation for late completion", "Completion did not take place today. Please contact us to agree a new completion time. Our client reserves its position on compensation for late completion."),
    msg('client', "Notify Client", "State today that completion did not take place, why, the effect on the client's move, and when we expect to complete", "Completion did not take place today. We are agreeing a new time with the other side and will confirm it to you."),
    msg('estate_agent', "Notify Agent", "State that completion did not take place today and that a new time is being agreed. Give no instruction about the keys: those are for the seller to release", 'Completion has not taken place today. We are agreeing a new time with the seller\'s solicitor.'),
    { id: 'move_date', kind: 'action', label: "Change Completion Date", icon: 'calendar', command: 'change_completion_date', fields: [{ key: 'completionDate', label: 'New Completion Date', type: 'date', required: true, inWorkingDays: 1 }, { key: 'reason', label: "Reason", type: 'note', required: false }], log: 'Completion date moved' },
    refer('partner', "Refer To Partner (Notice To Complete)"), outcome("Record Late Completion", 'completed_late', 'check'),
  ],
  completion_missed_sale: [
    msg('seller_solicitor', "Agree New Completion Time", "State that completion did not take place today and agree a new time; reserve the position on compensation for late completion", "Completion did not take place today. Please contact us to agree a new completion time. Our client reserves its position on compensation for late completion."),
    msg('client', "Notify Client", "State today that completion did not take place, why, the effect on the client's move, and when we expect to complete", "Completion did not take place today. We are agreeing a new time with the other side and will confirm it to you."),
    msg('estate_agent', "Notify Agent", "State that completion did not take place today and that the keys must not be released", 'Completion has not taken place today. Please do not release the keys until we confirm completion.'),
    { id: 'move_date', kind: 'action', label: "Change Completion Date", icon: 'calendar', command: 'change_completion_date', fields: [{ key: 'completionDate', label: 'New Completion Date', type: 'date', required: true, inWorkingDays: 1 }, { key: 'reason', label: "Reason", type: 'note', required: false }], log: 'Completion date moved' },
    refer('partner', "Refer To Partner (Notice To Complete)"), outcome("Record Late Completion", 'completed_late', 'check'),
  ],
  keys_not_released: [
    msg('seller_solicitor', "Demand Keys", "State that completion has taken place, ask the seller's solicitor to phone the agent now to authorise release of the keys, and state that the seller must give vacant possession", "Completion has taken place. Please telephone the estate agent now and authorise release of the keys to our client. Your client must give vacant possession today. Please confirm when this is done."),
    done("Record Call To Seller's Solicitor", "Contact And Time", 'people'),
    msg('client', "Notify Client", "State that completion has taken place, the property is theirs and we are obtaining release of the keys; ask the client to tell us if anyone is still living there", "Completion has taken place and the property is yours. We are arranging release of the keys. Please tell us immediately if anyone is still in the property."),
    done("Record Keys Released", "When And By Whom"), refer('partner', "Refer To Partner (Possession Claim)"),
  ],
  seller_unconfirmed: [
    done("Record Call To Seller's Solicitor", "Contact And Time", 'people'),
    msg('seller_solicitor', "Request Confirmation Of Completion", "Ask for confirmation of completion now, giving the CHAPS reference and the time the money was sent", 'Our completion money was sent today (CHAPS reference given). Please confirm completion now.'),
    // Confirming completion settles this issue (machine: completion_confirmed); its own checks still apply.
    { id: 'confirm_completion', kind: 'action', label: "Record Completion Confirmed", icon: 'check', command: 'completion_confirmed' },
    refer('partner'),
  ],
  redemption_returned: [
    msg('lender', "Confirm Redemption Details", "Ask for confirmation of the account details and reference for the redemption, and today's figure with the daily interest", "The redemption money was returned. Please confirm the account details, the reference and today's figure with the daily interest."),
    done("Record Details Verified By Phone", "Number Called (From Lender's Website) And Contact", 'shield'),
    done("Record Redemption Money Sent Again", 'CHAPS Reference', 'money'),
    EVIDENCE("Upload Lender's Confirmation"),
  ],
  undertaking_chased: [
    msg('lender', "Chase DS1", "Ask for the DS1, or confirmation that the e-DS1 has gone to HM Land Registry, as the mortgage was redeemed on completion", "The mortgage was redeemed on completion. Please send us the DS1, or confirm that the e-DS1 has been sent to HM Land Registry."),
    msg('seller_solicitor', "Update Buyer's Solicitor", "State when the discharge is expected and that our undertaking stands", "We have chased the lender for the discharge and will send it on receipt. Our undertaking stands."),
    EVIDENCE("Upload DS1"), deadline("DS1 Expected By", 10),
  ],
};

/** Kinds whose own steps are the buyer's (an enquiry of the other side): acting for the seller, they are put to our client. */
const ENQUIRED_OF_SELLER: ReadonlySet<IssueKind> = new Set<IssueKind>(['share_of_freehold', 'new_build_pack', 'shared_ownership_terms', 'right_to_buy_terms', 'flying_freehold', 'commonhold_terms', 'building_safety', 'boundary_discrepancy', 'missing_consent', 'lease_defect', 'short_lease', 'service_charge_issue', 'ground_rent_issue', 'search_adverse_entry', 'environmental_risk', 'third_party_encumbrance', 'disclosure_concern', 'contract_term', 'title_defect', 'missing_easement', 'restrictive_covenant', 'planning_permission_missing', 'building_regs_missing', 'title_restriction', 'enquiry_unanswered', 'enquiry_unsatisfactory', 'survey_defect', 'document_missing', 'third_party_consent', 'occupier_consent']);
const CLIENT_ONLY: ReadonlySet<IssueGroup> = new Set(['funds_aml']);
const NO_STEPS: ReadonlySet<IssueKind> = new Set(['file_locked', 'send_failed']);

/** Whose lawyer we are. An owner (a remortgage, a transfer of equity) has no seller to ask. */
export type StepSide = 'buyer' | 'seller' | 'owner';
type Ask = [label: string, purpose: string, sentence: string];
/**
 * What our own client is asked when the property is theirs: selling, the papers the buyer's steps ask the other
 * side for are our client's to give; on a remortgage there is no other side. By event, then by kind.
 */
const OWNER_ASKS: Record<string, Ask> = {
  adverse_possession: ["Request Evidence Of Use", "Ask how long the client (and previous owners) have used and enclosed the land, whether anyone has objected, and for photographs, so that a statutory declaration can be prepared", "Part of the property is not within your registered title. Please tell us how long you have used it, whether it is fenced and whether anyone has objected, and send any photographs. We will prepare a statutory declaration for you to sign."],
  deeds_lost: ["Request Title Deeds", "Ask where the deeds were last held (a bank, a lender, a former solicitor), for any copies, and how long the client has owned the property", "We need the title deeds to your property. Please tell us where they were last held (a bank, a lender or a former solicitor) and how long you have owned the property, and send any copies you have. If the deeds cannot be found you will need to sign a statutory declaration."],
  landlord_missing: ["Request Landlord Details", "Ask when the client last heard from the landlord, to whom they pay ground rent and service charge, and for the last demand", "The landlord of your flat cannot be traced. Please tell us when you last heard from them and whom you pay, and send us the last ground rent or service charge demand."],
  spray_foam: ["Request Installation Documents", "Ask what foam was used, who installed it and when, for the certificate and guarantee, and whether the client would remove it", "Your roof has spray foam insulation, and many lenders will not lend against it. Please send us the installer's details, the certificate and any guarantee, and confirm whether you would have it removed."],
  non_standard_construction: ["Request Construction Details", "Ask how the property is built, and for any repair certificate or structural report", "We have been told that your property may be of non-standard construction. Please confirm how it is built and send us any repair certificate or structural engineer's report."],
  occupancy_tie: ["Request Evidence Of Compliance", "Ask how the client has complied with the occupancy condition and since when, and for any certificate of lawful use", "The planning permission for your property limits who may live there. Please tell us how you have met that condition and since when, and send us any certificate or letter from the council."],
  ground_rent_2022: ["Advise On Prohibited Ground Rent", "State that ground rent on a lease granted after 30 June 2022 is generally prohibited and that we will ask the landlord to vary the lease; ask what has been paid and to whom", "Your lease was granted after 30 June 2022, when ground rent on new long leases was limited to a peppercorn, but it reserves a ground rent. Please tell us what you have paid and to whom, as you may be entitled to a refund. We will ask the landlord to vary the lease."],
  first_refusal: ["Request Tenants' Notices", "State that the flat owners have a right of first refusal and that selling without serving section 5 notices is a criminal offence; ask whether notices have been served", "The flats in your building are let on long leases, so the freehold must first be offered to the flat owners. Selling without doing so is a criminal offence. Please confirm whether notices have been served and send us copies. If not, we will prepare them."],
  rights_of_light: ["Request Information From Client", "Ask about any agreement, dispute or correspondence on rights of light", "A rights of light issue affects your property. Please send us any deed, agreement or correspondence with your neighbours about it."],
  listed_building: ["Request Listed Building Consents", "Ask the client to list every alteration made during and before their ownership, and for the listed building consents", "Your property is listed, so every alteration required listed building consent. Please list the works you have carried out, and any you know were done before you bought, and send us the consents."],
  private_drainage: ["Request Drainage Details", "Ask for the type and age of the system, where it discharges, the emptying records and any permit", "Your property has private drainage. Please confirm the type and age of the system and where it discharges, and send us the last emptying receipts and any permit."],
  rentcharge: ["Request Rentcharge Receipt", "Ask who collects the rentcharge, the amount, and for the last receipt", "Your property is subject to a rentcharge. Please confirm whom you pay and the amount, and send us the last demand and receipt."],
  estate_charge: ["Request Estate Charge Documents", "Ask who the management company is, and for the last demand and accounts", "Your property is subject to an estate charge. Please send us the management company's details and the latest demand, receipt and accounts."],
  possessory_title: ["Advise On Title Upgrade", "State that the title is not absolute and that an upgrade can be applied for once it has been held long enough; ask how the client came to own it, and for any deeds", "Your title is registered as less than absolute. We may be able to apply to have it upgraded. Please tell us how you came to own the property and send us any old deeds."],
  unilateral_notice: ["Query Unilateral Notice", "Ask about the agreement behind the unilateral notice and whether it has ended", "There is a notice on your title: {issue}. Please tell us what it relates to and whether that arrangement has ended, and send us any documents."],
  court_order: ["Request Order Or Claim", "Request the order or claim and its current status; the property cannot be sold until it is dealt with", "A court order or claim is registered against your property: {issue}. We cannot exchange until it is dealt with. Please send us the order and confirm the current status of the case."],
  option_preemption: ["Request Option Agreement", "Request the option or pre-emption agreement, and ask whether notice has been given under it", "Your title shows that another person may have a right to buy your property first: {issue}. Please send us the agreement and confirm whether the property has been offered to them."],
  s157_resale: ["Advise On Resale Restriction", "Explain the restriction on selling a former council home in a rural area, and that we need the council's consent or a qualifying buyer", "Your home can be sold only to someone who meets the council's local connection rule, or with the council's consent. We are writing to the council. Please tell us what you know of your buyer's connection to the area."],
  overage: ["Request Overage Deed", "Request the overage deed and the identity of the beneficiary, and establish whether the sale triggers a payment", "Your title contains an overage or clawback provision: {issue}. Please send us the deed and confirm who benefits from it, so that we can check whether this sale triggers a payment."],
  chancel: ["Query Chancel Repair Liability", "Ask whether the client has ever been asked to contribute, and for any policy", "Your property may be liable to contribute to church repairs. Please confirm whether you have ever been asked to contribute, and send us any insurance policy you received when you bought."],
  mines_minerals: ["Request Information From Client", "Ask whether the client knows of any workings or claims", "Your title excludes the mines and minerals. Please confirm whether you know of any workings or claims, and send us any insurance policy you received when you bought."],
  positive_covenant: ["Request Payment Details", "Ask what the client pays under the covenant and to whom, and for confirmation that there are no arrears", "Your title contains obligations to maintain or contribute: {issue}. Please confirm what you pay and to whom and that there are no arrears, and send us the last receipt."],
  common_land: ["Request Details Of Use", "Ask how the common land affects access and use", "Land near your property is registered as common land or a village green. Please tell us how you reach the property and whether you have consent to cross it."],
  right_of_way: ["Request Details Of Right Of Way", "Ask about the public right of way and any diversion", "A public right of way crosses or adjoins your property. Please confirm whether it is used and whether it has ever been moved or blocked."],
  event_fee: ["Request Exit Fee Statement", "Request the lease terms and any statement of the fee payable on this sale", "Your lease charges a fee when the flat is sold: {issue}. It is usually paid from the sale proceeds. Please send us any statement you have from the landlord."],
  reversionary_lease: ["Request All Lease Documents", "Request the original lease and any later deed", "There is a defect in the dates in your lease. Please send us every version of the lease you hold, including any later deed."],
  lease_extension_notice: ["Request Section 42 Notice", "Request the section 42 notice, the counter-notice and proof of the deposit, so that the benefit can be assigned", "Please send us the lease extension notice, the landlord's counter-notice and proof of the deposit you paid, so that the benefit can be assigned to the buyer."],
  freeholder_dissolved: ["Request Building Management Details", "State that the freeholder (or management company) has been dissolved and its property has passed to the Crown; ask who insures and manages the building now", "The freeholder or management company of your building has been dissolved and its property has passed to the Crown. Please confirm who now insures and manages the building, and send us the latest insurance schedule."],
  lease_breach: ["Request Remedy Of Breach", "State the landlord's allegation, and ask for the client's account and any licence or consent", "The landlord alleges a breach of your lease: {issue}. It must be resolved before exchange. Please tell us what happened and send us any consent you were given."],
  enfranchisement_in_progress: ["Request Freehold Purchase Documents", "Request the initial notice, the participation agreement and details of payments made", "The flat owners are buying the freehold, and the buyer must decide whether to participate. Please send us the notice, the participation agreement and details of what you have paid."],
  lease_plan_mismatch: ["Query Layout With Client", "Ask whether the client altered the flat, and for any licence; state that a deed of rectification is needed", "Your lease plan does not match the flat: {issue}. Please confirm whether you have changed the layout and send us any licence from the landlord. A deed of rectification with a corrected plan, signed by the landlord, may be required."],
  bsa_non_qualifying: ["Request Building Safety Documents", "Request the leaseholder deed of certificate, when the client bought, whether the flat was their main home on 14 February 2022, and how many properties they owned then", "Your lease may not have the Building Safety Act protections. Please confirm when you bought the flat, whether it was your main home on 14 February 2022 and how many other properties you owned then, and send us any certificate given by you or the landlord."],
  bsa_landlord_certificate: ["Request Client Chase Landlord", "State that the landlord must give its certificate within four weeks, and ask the client to chase the managing agent", "We need the landlord's certificate under the Building Safety Act. The landlord must provide it within four weeks of being asked. Please ask your managing agent for it as well."],
  bsa_remediation: ["Request Remediation Documents", "Request all correspondence on the remediation works, the funding and any demand", "Your building is being remediated under the Building Safety Act. Please send us all correspondence about the works, who is funding them, and any demands for payment."],
  bsa_higher_risk: ["Request Building Registration Details", "Request the accountable person's details and the resident engagement information", "Your building must be registered with the Building Safety Regulator. Please send us the managing agent's details and any building safety information they have sent you."],
  ews1: ["Request EWS1", "Request the EWS1 form or fire risk appraisal, or details of the managing agent who holds it", "The buyer's lender requires evidence on the building's external walls. Please send us the EWS1 form or fire risk appraisal, or the managing agent's contact details so that we can request it."],
  raac_hac: ["Request Structural Report", "Request any structural report and details of repairs", "We have been told that the property may contain RAAC or high alumina cement. Please send us any engineer's report and details of any repairs."],
  mundic: ["Request Mundic Test Certificate", "Request any earlier mundic test certificate", "Lenders require properties in your area to be tested for mundic block. Please send us any test certificate you received when you bought."],
  knotweed: ["Request Treatment Plan", "Request the knotweed management plan, the guarantee and the date of last treatment; state that the TA6 question must be answered truthfully", "Please send us the Japanese knotweed treatment plan and its insurance-backed guarantee, and confirm when it was last treated. You must answer the knotweed question on the property form in full: an incorrect answer can lead to a claim after the sale."],
  subsidence: ["Request Claim File", "Request the subsidence claim, the certificate of structural adequacy and the current insurance", "Please send us the documents from the subsidence claim, including the certificate of structural adequacy, and your current buildings insurance schedule."],
  green_deal: ["Request Green Deal Plan", "Request the plan and its balance, and ask whether the client will repay it", "Your property has a Green Deal plan. Please send us the plan and the current balance, and confirm whether you will repay it or transfer it to the buyer."],
  failed_insulation: ["Request Guarantee", "Request the insulation guarantee and any history of damp", "Please send us the guarantee and installer's details for your wall insulation, and confirm whether there has been any damp."],
  oil_tank: ["Request Tank Documents", "Request the tank's certificate, its age and details of any leak", "Please send us the installation certificate for your oil tank, and confirm its age and whether it has ever leaked."],
  septic_discharge: ["Request Instructions On Septic Tank", "State that a septic tank may not discharge to a watercourse, and ask whether the client will replace it or agree a price change", "Your septic tank discharges to a watercourse, which is no longer permitted. Please confirm whether you will replace or upgrade it before completion, or agree a price change."],
  planning_enforcement: ["Request Enforcement Notice", "Request the enforcement notice and details of what has been done about it", "The council has taken planning enforcement action on your property. Please send us the notice and tell us what has been done in response."],
  build_over: ["Request Build-Over Agreement", "Request the water company's build-over agreement", "Part of your property may be built over a public sewer. Please send us the water company's build-over agreement if you have it."],
  unadopted_road: ["Request Road Maintenance Details", "Ask who maintains the road and what the client pays", "The road to your property is not maintained by the council. Please confirm who maintains it and what you pay."],
  proprietor_dissolved: ["Request Company Details", "Ask about the dissolved company and whether it will be restored", "The registered owner of the property is a dissolved company, so the property has passed to the Crown. Please confirm who the directors were and whether you want the company restored to the register."],
  separate_title: ["Request Garage Or Parking Documents", "Request the title, lease or licence of the garage or parking space", "Your garage or parking space is on a separate title. Please tell us how you hold it and send us any lease or licence, so that it can be included in the sale."],
  party_wall: ["Request Notice Or Award", "Request the party wall notice and award, and ask whether anything is unpaid", "Please send us the party wall notice and award, and confirm whether the works are finished and whether any payment is outstanding."],
  ransom_strip: ["Request Details Of Access", "Ask how access has been used and for how long, and whether anyone has claimed the strip", "There is a strip of land between your property and the public road that is not in your title. Please tell us how long you have used it, and whether anyone has objected or asked for payment."],
  'shape:park_home': ["Request Site Documents", "Request the written statement, the pitch fee and the site owner's details; explain the commission, and that only an older agreement, not assigned since the 2013 rules (2014 in Wales), needs a notice to the site owner before the sale", "Please send us your written statement, the current pitch fee and the site owner's details. The site owner is entitled to a commission of up to 10% of the price. The date of your agreement determines whether the site owner must be given notice before or after the sale, and we will check this."],
  'shape:discount_sale': ["Advise On Discounted Sale", "State that the discount must be passed on and that the council must approve the buyer; request the section 106 documents", "You bought at a discount, so you must sell at the same discount to a buyer approved by the council. Please send us the documents from your purchase and any letter from the council about selling."],
  'shape:retirement': ["Request Scheme Documents", "Request the scheme's rules, service charge and any exit fee", "Please send us the retirement scheme's rules, the latest service charge statement and details of any fee payable on sale."],
  'shape:hmo': ["Request Licence And Certificates", "Request the HMO licence, tenancies, deposit certificates and safety certificates", "Please send us the HMO licence, the tenancy agreements, the deposit certificates, the fire risk assessment and the gas and electrical certificates."],
  late_title_information: ["Query New Entry With Client", "Ask what the client knows about the new entry on their title", "A new entry has appeared on your title since contracts were exchanged: {issue}. Please tell us today what you know about it."],
};
/** The same by kind, where the general question would not do. */
const OWNER_KIND_ASKS: Partial<Record<IssueKind, Ask>> = {
  flying_freehold: ["Request Support And Access Deed", "Request any deed granting rights of support, shelter and access for repairs, the extent of the part over or under the neighbour, how it is insured, and whether the neighbour would sign a deed if there is none", "Part of your property lies over or under the neighbouring property: {issue}. Please send us any deed about support and access for repairs, and tell us which rooms are affected and how they are insured. If there is no deed, please confirm whether your neighbour would sign one. The buyer and their lender will require this."],
  building_regs_missing: ["Request Completion Certificate", "Request the building regulations completion certificate, when the works were done and by whom; tell the client not to contact the council first, as that can prevent an indemnity policy", "We need the building regulations certificate for work on your property: {issue}. Please send it, or confirm when the work was done and by whom. Do not contact the council before speaking to us, as doing so can prevent us arranging insurance."],
  planning_permission_missing: ["Request Planning Permission", "Request the planning permission and when the works were done; tell the client not to contact the council first, as that can prevent an indemnity policy", "We need the planning permission for work on your property: {issue}. Please send it, or confirm when the work was done. Do not contact the council before speaking to us, as doing so can prevent us arranging insurance."],
  restrictive_covenant: ["Query Covenant With Client", "Ask whether the covenant has been complied with or consent given; tell the client not to contact whoever benefits, as that can prevent an indemnity policy", "Your title contains a covenant that may have been breached: {issue}. Please tell us what was done and when, and send us any consent. Do not contact your neighbours or the developer about it before speaking to us, as doing so can prevent us arranging insurance."],
  title_restriction: ["Notify Client Of Restriction", "Explain the restriction on the title and what or who is needed to satisfy it", "Your title contains a restriction that must be dealt with before the transfer can be registered: {issue}. Please send us any documents you have about it."],
  occupier_consent: ["Request Occupier's Signature", "State that every adult living there who is not an owner must sign to confirm they will leave on completion, and may take independent legal advice", "Every adult living at the property who is not an owner must sign to confirm that they will leave on completion. Please send us their full names. They may wish to take independent legal advice before signing."],
  service_charge_issue: ["Request Service Charge Documents", "Request the last demands, proof of payment and details of any dispute", "The buyer's solicitor has raised a point on your service charge: {issue}. Please send us the latest demand, proof of payment and details of any dispute."],
  short_lease: ["Query Lease Extension With Client", "State that a short lease limits who can buy, and ask whether the client has started or would start an extension to assign to the buyer", "The term remaining on your lease limits the mortgages available to buyers: {issue}. Please confirm whether you have started to extend it, or wish to start now so that the benefit can be assigned to the buyer."],
  enquiry_unanswered: ["Chase Client For Answers", "Request the outstanding answers to the buyer's enquiries and state that the sale cannot proceed without them", "We have not received your answers to the buyer's enquiries: {issue}. The sale cannot proceed without them. Please send them as soon as possible."],
  survey_defect: ["Request Client's Instructions", "State the buyer's survey finding, and ask whether the client will repair, reduce the price or hold the price", "The buyer's survey has raised the following: {issue}. Please confirm whether you will carry out the work, agree a price change or hold to the agreed terms."],
};
const ownerAsk = (a: Ask): IssueStep => msg('client', ...a);
/** What only a buyer does. */
const BUYER_ONLY_ACTION: ReadonlySet<string> = new Set(['raise_enquiry', 'request_proof_of_funds']);
const BUYER_ACCEPTS = outcome("Record Buyer Accepts", 'other', 'check', true);

const buyersMortgage = (label: string, purpose: string, sentence: string): IssueStep => msg('seller_solicitor', label, purpose, sentence);
const OWN_DELAY_ASK = msg('client', "Chase Client", "State what is outstanding from the client, ask when it will be done, and ask whether anything is preventing it", "We are waiting for the following from you: {issue}. Please confirm when you will be able to deal with this, and tell us if anything is preventing it.");
const OWN_DELAY_TELL = msg('seller_solicitor', "Give Our Timescale", "State when we expect to be ready; do not give the reason or say that our client is late", "We are finalising outstanding points with our client and will confirm when we expect to be ready.");
/** A kind's steps where the buyer's own would be wrong for the seller. */
const SELLER_STEPS: Partial<Record<IssueKind, IssueStep[]>> = {
  // The mortgage is the buyer's, not ours: their solicitor is asked, and our seller's own lender hears nothing about it.
  mortgage_offer_outstanding: [outcome("Record Offer Issued", 'received', 'check'), buyersMortgage("Request Offer Date", "Ask when the buyer's mortgage offer is expected", "Please confirm when your client's mortgage offer is expected."), UPDATE_CLIENT, DATES],
  mortgage_condition_outstanding: [outcome("Record Condition Satisfied", 'condition_satisfied', 'check'), buyersMortgage("Query Condition", "Ask what is outstanding to satisfy the mortgage condition and when it will be done", "We refer to {issue}. Please confirm what is outstanding and when it will be dealt with."), UPDATE_CLIENT, DATES],
  mortgage_offer_expiring: [outcome("Record New Expiry", 'offer_extended', 'calendar'), buyersMortgage("Query Extension", "Ask whether the mortgage offer is being extended, and to what date", "We have been told that your client's mortgage offer is close to expiry. Please confirm whether it is being extended, and to what date."), UPDATE_CLIENT, DATES],
  mortgage_offer_expired: [outcome("Record New Offer Issued", 'received', 'check'), buyersMortgage("Request New Offer Date", "Ask whether the expired mortgage offer will be extended or replaced, and when", "We have been told that your client's mortgage offer has expired. Please confirm whether it will be extended or replaced, and when."), UPDATE_CLIENT, DATES, FATAL],
  mortgage_offer_expiry_unknown: [outcome("Record Expiry", 'expiry_recorded', 'calendar'), buyersMortgage("Request Expiry Date", "Ask for the date the mortgage offer expires", "Please confirm the date your client's mortgage offer expires.")],
  mortgage_at_risk: [buyersMortgage("Query Mortgage Offer", "Ask whether the mortgage offer stands and, if not, what the buyer intends to do and by when", "We have been told that there may be a problem with your client's mortgage. Please confirm whether the offer stands and, if not, what your client intends to do and by when."), outcome("Record Offer Stands", 'lender_confirmed', 'check'), UPDATE_CLIENT, DATES, FATAL],
  valuation_issue: [
    msg('client', "Request Client's Instructions", "State that the buyer's lender has valued the property below the price, and ask whether the client would reduce it or wait while the buyer challenges the valuation", "There is an issue with the valuation by the buyer's lender: {issue}. Please confirm whether you would consider a lower price, or prefer to wait while the buyer challenges the valuation."),
    buyersMortgage("Write To Buyer's Solicitor", "Ask what the buyer proposes on the valuation, and by when", "We refer to {issue}. Please confirm what your client proposes and by when."),
    outcome("Record Price Reduction", 'price_reduced', 'money'), outcome("Record Revised Valuation", 'revaluation_upheld', 'check'), NEGOTIATING,
  ],
  lender_approval: [buyersMortgage("Notify Buyer's Solicitor", "State the point so that it can be reported to the buyer's lender, and ask for the lender's response", "The following may need to be reported to your client's lender: {issue}. Please confirm the lender's response."), outcome("Record Buyer's Lender Content", 'lender_confirmed', 'check'), UPDATE_CLIENT, FATAL],
  lender_funds_delayed: [buyersMortgage("Request Date Of Funds", "Ask when the mortgage advance will be received and when they will complete", "Please confirm when you will receive the mortgage advance and when you will send the completion money."), outcome("Record Money Received", 'received', 'money'), UPDATE_CLIENT, outcome("Record Late Completion", 'completed_late', 'check')],
  related_party: [refer('partner'), buyersMortgage("Notify Buyer's Solicitor", "State that the buyer and seller are related, so that any lender can be told", "The buyer and seller are related. Any lender must be told. Please confirm that you will report this."), EVIDENCE("Record Basis Of Price"), ACCEPTS("Record Written Advice")],
  // Our own client is the one holding things up: they are asked, and the other side is given our timescale, never asked for theirs.
  seller_delay: [OWN_DELAY_ASK, OWN_DELAY_TELL, DATES],
  freeholder_info_outstanding: [
    msg('client', "Ask Client To Chase Agent", "Ask whether the managing agent's fee has been paid, and for the client to chase the management pack", "We have not received the management pack from your managing agent, and the sale cannot proceed without it. Please confirm that their fee has been paid and ask them when the pack will be sent."),
    done("Record Managing Agent Chased", "Contact And Response", 'people'),
    msg('seller_solicitor', "Update Buyer's Solicitor", "State that the management pack has been ordered and when it is expected", "The management pack has been ordered. We will send it to you on receipt."),
    outcome("Upload Management Pack", 'received'), deadline("Pack Expected By", 10),
  ],
  deposit_issue: [
    msg('client', "Advise On Deposit", "State what the buyer offers as a deposit and the client's risk if the buyer does not complete, and ask whether the client accepts it", "We refer to the buyer's deposit: {issue}. The deposit is your protection if the buyer fails to complete. Please confirm whether you accept this."),
    msg('seller_solicitor', "Write To Buyer's Solicitor", "State our client's position on the deposit", "We refer to the deposit: {issue}. Please confirm the amount, when it will be paid and that it will be held as the contract provides."),
    outcome("Record Agreed Deposit", 'deposit_agreed'), NEGOTIATING,
  ],
  completion_funds_shortfall: [
    msg('client', "Notify Client Of Shortfall", "State that the sale proceeds will not cover the payments due on completion, the amount of the shortfall, and ask how the client will meet it", "The sale proceeds will not cover the payments due on completion: {issue}. Please confirm how you will meet the shortfall. We need it in cleared funds before exchange."),
    outcome("Record Money Received", 'funds_in_place', 'money'), deadline('Funds Needed By', 3), refer('partner'),
  ],
  auction_conditions: [],
  equity_loan_redemption: [],
  client_change: [CHANGE_CLIENTS, ID_CHECK, msg('seller_solicitor', "Notify Buyer's Solicitor", "State who is now selling, so that the contract can be corrected", "The sellers on this matter have changed: {issue}. Please amend the contract and transfer."), EVIDENCE("Record Settled")],
  charity_terms: [
    EVIDENCE("Upload Surveyor's Report And Trustees' Decision"),
    done("Record Charities Act Statements Included", "Drafted By And When", 'doc'), refer('partner'),
  ],
};
SELLER_STEPS.auction_conditions = STEPS_BY_EVENT.auction_sale;
delete SELLER_STEPS.equity_loan_redemption;
/** A charity buying needs its power to buy and the trustees' decision; the surveyor's report is for a disposal. */
const BUYER_STEPS: Partial<Record<IssueKind, IssueStep[]>> = {
  buyer_delay: [OWN_DELAY_ASK, OWN_DELAY_TELL, DATES],
  charity_terms: [EVIDENCE("Upload Trustees' Resolution And Power To Buy"), ID_CHECK, done("Record Charity Register Check", "Number And Signatories", 'search'), refer('partner')],
  probate_issue: STEPS_BY_EVENT.died_other,
  occupier_consent: [
    msg('seller_solicitor', "Request Occupiers' Signatures", "Ask for every adult occupier who is not a seller to sign the contract, agreeing to leave on completion and releasing any rights in the property", "We have been told that adults other than your client live at the property: {issue}. Please arrange for each of them to join in the contract, releasing any rights and agreeing to leave on completion."),
    outcome("Upload Signed Consent", 'consent_obtained'), UPDATE_CLIENT, FATAL,
  ],
};

/**
 * The next steps offered on an issue, for whoever we act for. The steps are written as the buyer's: a problem with
 * the property is the other side's to answer. Acting for the seller it is our client's (we ask them for the papers,
 * and tell the buyer's solicitor we are on it). On a remortgage or a transfer there is no other side to ask.
 */
export function issueSteps(kind: IssueKind, side: StepSide = 'buyer', event?: string | null): IssueStep[] {
  const steps = stepsOnSide(kind, side, event);
  return side === 'seller' && !SELLERS_LENDER.has(event ?? '') ? withoutLender(steps) : steps;
}
/**
 * On a sale the only lender on the case is the one our seller is paying off: it is written to about being repaid and
 * releasing its charge, in these events. What a buyer's lender must be told is the buyer's solicitor's to report.
 */
export const SELLERS_LENDER: ReadonlySet<string> = new Set(['short_sale', 'redemption_returned', 'undertaking_chased', 'sc:sale_of_part', 'sc:arrears_sale', 'sc:old_charge', 'sc:discharge_lost', 'sc:ported_mortgage', 'sc:abortive_costs']);
/** No letter to a lender and, where something else settles it, no lender's answer to upload. */
function withoutLender(steps: IssueStep[]): IssueStep[] {
  if (!steps.some((x) => x.kind === 'message' && x.to === 'lender')) return steps;
  const kept = steps.filter((x) => !(x.kind === 'message' && x.to === 'lender'));
  const settled = kept.filter((x) => !(x.kind === 'outcome' && x.resolution === 'lender_confirmed'));
  return settled.some((x) => x.kind === 'outcome') ? settled : kept;
}
/**
 * Whether the other side's solicitor is asked if their client is still proceeding when this is raised. Not where the
 * doubt is about our own client (`party` names them), and not where what happened has its own steps (`event`: we cannot
 * reach our client, they are having doubts, a contract race, the other firm has closed): those letters are on the issue.
 */
export const asksIfProceeding = (i: { kind: IssueKind; event?: string | null; party?: string | null }, clients: string[]): boolean =>
  i.kind === 'transaction_at_risk' && !i.event && !clients.some((n) => n.trim().toLowerCase() === (i.party ?? '').trim().toLowerCase());
function stepsOnSide(kind: IssueKind, side: StepSide, event?: string | null): IssueStep[] {
  const job = jobSteps(event);
  if (job) return job;
  const scenario = scenarioSteps(event, side);
  if (scenario) return scenario;
  if (NO_STEPS.has(kind)) return [];
  const bare = event?.replace(/_sale$/, '') ?? null;
  // Steps written for this side of this event come first.
  if (bare && side !== 'buyer' && STEPS_BY_EVENT[`${bare}_sale`] && side === 'seller') return STEPS_BY_EVENT[`${bare}_sale`];
  const own = (event && STEPS_BY_EVENT[event]) || (bare && STEPS_BY_EVENT[bare]) || null;
  const ask = bare ? OWNER_ASKS[bare] : undefined;
  // The same event can be raised as more than one kind (with or without a lender): an outcome the kind cannot record is not offered.
  const can = (x: IssueStep) => event !== 'long_completion' || x.kind !== 'outcome' || (ISSUE_KIND_SPEC[kind]?.resolutions ?? []).includes(x.resolution);
  if (own) return (side === 'buyer' || !ask ? (side === 'owner' ? withoutOtherSide(own) : own) : forOwner(own, ask, side)).filter(can);
  if (side === 'seller' && SELLER_STEPS[kind]) return SELLER_STEPS[kind]!;
  if (side === 'buyer' && BUYER_STEPS[kind]) return BUYER_STEPS[kind]!;
  const byKind = STEPS_BY_KIND[kind];
  if (byKind && side === 'seller' && ENQUIRED_OF_SELLER.has(kind)) {
    const settles = settling(byKind);
    // Nothing to record but the answer itself: the answer is ours to give, by a date.
    return [OWNER_KIND_ASKS[kind] ? ownerAsk(OWNER_KIND_ASKS[kind]!) : ASK_CLIENT, TELL_OTHER_SIDE, ...(settles.length ? settles : [deadline('Answer Due', 5)]), NEGOTIATING];
  }
  if (byKind && side === 'owner') return withoutOtherSide(byKind, ENQUIRED_OF_SELLER.has(kind) ? OWNER_KIND_ASKS[kind] ?? ["Ask Client", "Request what is needed to settle the point", "A point has arisen on your property: {issue}. Please send us any documents or information you have about it."] : undefined);
  if (byKind) return side === 'seller' ? byKind.filter((x) => !(x.kind === 'action' && BUYER_ONLY_ACTION.has(x.command))) : byKind;
  const spec = ISSUE_KIND_SPEC[kind];
  if (!spec) return [];
  if (CLIENT_ONLY.has(spec.group)) return [UPDATE_CLIENT];
  if (spec.gate === 'none') return [UPDATE_CLIENT];
  return side === 'seller' ? [ASK_CLIENT, TELL_OTHER_SIDE, NEGOTIATING] : side === 'owner' ? [UPDATE_CLIENT] : [ASK_OTHER_SIDE, UPDATE_CLIENT, NEGOTIATING];
}
/** The outcomes a seller records: the buyer's acceptance is the buyer's, and the lender asked is the buyer's. */
const settling = (steps: IssueStep[]): IssueStep[] => {
  const kept = steps.filter((x) => x.kind === 'outcome' && x.resolution !== 'accepted_as_is' && x.resolution !== 'lender_confirmed');
  return steps.some((x) => x.kind === 'outcome' && x.resolution === 'accepted_as_is') ? [...kept, BUYER_ACCEPTS] : kept;
};
/** The buyer's steps for a point on the property, turned round: our client is asked, the other side told, what settles it kept. */
function forOwner(steps: IssueStep[], ask: Ask, side: 'seller' | 'owner'): IssueStep[] {
  const acts = steps.filter((x) => (x.kind === 'action' && !BUYER_ONLY_ACTION.has(x.command)) || x.kind === 'fatal');
  const lender = side === 'owner' ? steps.filter((x) => (x.kind === 'message' && x.to === 'lender') || (x.kind === 'outcome' && x.resolution === 'lender_confirmed')) : [];
  const settles = side === 'seller' ? settling(steps) : steps.filter((x) => x.kind === 'outcome' && x.resolution !== 'price_reduced' && x.resolution !== 'lender_confirmed');
  return [ownerAsk(ask), ...(side === 'seller' ? [TELL_OTHER_SIDE] : []), ...acts.filter((x) => x.kind !== 'fatal'), ...settles, ...lender, ...acts.filter((x) => x.kind === 'fatal')];
}
/** No seller, no agent, no price: what is left of the steps, with our client asked where the other side would have been. */
function withoutOtherSide(steps: IssueStep[], ask?: Ask): IssueStep[] {
  const kept = steps.filter((x) => !(x.kind === 'message' && (x.to === 'seller_solicitor' || x.to === 'estate_agent')) && !(x.kind === 'action' && x.command === 'raise_enquiry') && !(x.kind === 'outcome' && x.resolution === 'price_reduced') && x.kind !== 'negotiating');
  return ask && !kept.some((x) => x.kind === 'message' && x.to === 'client') ? [ownerAsk(ask), ...kept] : kept;
}

/** Every event with steps of its own. */
/** Every event whose issue has steps of its own: recorded events, the scenario register and the deed jobs. The browser is sent the steps of exactly these. */
export const EVENTS_WITH_STEPS = [...Object.keys(STEPS_BY_EVENT), ...SCENARIO_IDS.map(scenarioEvent), ...DEED_JOB_IDS.map(jobEvent)];

/** Kinds a case has at most one of open at a time: a second report of the same thing is the same issue. */
const ONE_PER_CASE: ReadonlySet<IssueKind> = new Set<IssueKind>(['transaction_at_risk', 'mortgage_at_risk', 'mortgage_offer_expiring', 'mortgage_offer_expired', 'mortgage_offer_expiry_unknown', 'completion_failure', 'chain_dependency', 'seller_delay', 'buyer_delay', 'lender_funds_delayed', 'completion_funds_shortfall', 'redemption_statement_expired', 'survey_report_outstanding']);
const STOP = new Set(['the', 'and', 'for', 'with', 'not', 'yet', 'has', 'have', 'from', 'that', 'this', 'are', 'was', 'our', 'their', 'unless', 'client', 'reports', 'says']);
const words = (t: string) => new Set(t.toLowerCase().replace(/\[[^\]]*\]/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
/**
 * The open issue a new one would duplicate: the same kind, about the same party, and either a kind a
 * case has only one of (the deal at risk, the offer expiring) or the same problem in other words
 * (most of the meaningful words shared). Timer-keyed issues (`[key:…]` in the title) keep their own
 * idempotence and are never matched here.
 */
export function duplicateIssue<T extends { id: string; kind: IssueKind; title: string; party: string | null; status: string }>(issues: T[], kind: IssueKind, title: string, party: string | null = null): T | null {
  if (/\[[a-z-]+:[^\]]*\]/.test(title)) return null;
  const mine = words(title);
  for (const i of issues) {
    if (i.kind !== kind || (i.status !== 'open' && i.status !== 'negotiating') || (i.party ?? null) !== (party?.trim() || null) || /\[[a-z-]+:[^\]]*\]/.test(i.title)) continue;
    if (ONE_PER_CASE.has(kind)) return i;
    const theirs = words(i.title);
    const shared = [...mine].filter((w) => theirs.has(w)).length;
    const union = new Set([...mine, ...theirs]).size;
    if (union && shared / union >= 0.6) return i;
  }
  return null;
}
