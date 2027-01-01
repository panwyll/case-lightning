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
  other: 'Other',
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
  { kind: 'title_defect', group: 'title', label: 'Title defect / discrepancy', arisesFrom: 'the register: possessory or qualified title, a missing deed, an unregistered part, an undated or unsigned deed, a name that does not match', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['indemnity_policy', 'deed_or_declaration', 'evidence_provided', 'document_reexecuted', 'accepted_as_is', 'other'], note: 'Rectified by indemnity, a statutory declaration, a deed of grant or first registration; these are the gaps HM Land Registry later requisitions on.' },
  { kind: 'title_restriction', group: 'title', label: 'Restriction on title', arisesFrom: 'a Form A / B / L restriction in the proprietorship register (co-owners, a management company, a lender, a s.106 or overage restriction) whose terms must be complied with before the transfer registers', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['restriction_complied', 'consent_obtained', 'deed_or_declaration', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'The certificate or consent the restriction demands is often in a third party\'s hands (management company, chargee) — a classic slow item; HMLR rejects the AP1 without it.', overlaps: 'the title sub-flow flags the entry as a decision; the issue tracks getting what the restriction demands' },
  { kind: 'missing_easement', group: 'title', label: 'Missing easement / right', arisesFrom: 'no right of way over a private road or shared drive, no right for services (drains, pipes) across a neighbour\'s land, a CON29 2.1 "not adopted" answer', gate: 'exchange', stages: PRE, resolutions: ['deed_or_declaration', 'indemnity_policy', 'evidence_provided', 'accepted_as_is', 'other'], note: 'A lender may find the title unacceptable without a legal right of access; a deed of grant from the neighbour or a 20-year statutory declaration fixes it, an indemnity insures it.' },
  { kind: 'restrictive_covenant', group: 'title', label: 'Restrictive covenant', arisesFrom: 'the charges register (no alterations without consent, use restrictions, a covenant already breached by the extension)', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['indemnity_policy', 'retrospective_consent', 'deed_of_variation', 'accepted_as_is', 'other'], note: 'The trap: once the covenantee is asked for retrospective consent, an indemnity policy is no longer available because they know. Decide the route before anyone writes to them.' },
  { kind: 'boundary_discrepancy', group: 'title', label: 'Boundary discrepancy', arisesFrom: 'the title plan against the survey / the fence line / the estate agent\'s particulars; a strip of land in a neighbour\'s title', gate: 'exchange', stages: PRE, resolutions: ['deed_or_declaration', 'evidence_provided', 'indemnity_policy', 'price_reduced', 'accepted_as_is', 'other'], note: 'Usually resolved by a statutory declaration or a determined-boundary application later; a lender will want the land the house sits on to be in the title.' },
  { kind: 'missing_consent', group: 'title', label: 'Missing consent', arisesFrom: 'works or a use that needed a third party\'s consent under the title (landlord, management company, covenantee, estate rentcharge owner) and got none', gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'retrospective_consent', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'Same indemnity-versus-approach choice as a covenant breach.' },
  // ── leasehold ──
  { kind: 'lease_defect', group: 'leasehold', label: 'Lease defect', arisesFrom: 'a defective lease: no forfeiture-on-insolvency protection, missing repairing or insurance provisions, no rights over common parts', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'indemnity_policy', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'Lenders (UK Finance Handbook) list what a lease must contain; a deed of variation needs the landlord and every lender to sign.', overlaps: 'leasehold tenure puts the matter into manual handling in v1; the issue records the defect' },
  { kind: 'short_lease', group: 'leasehold', label: 'Short lease', arisesFrom: 'an unexpired term below the lender\'s minimum (typically 70–85 years at completion) or approaching 80 years (marriage value)', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['lease_extended', 'price_reduced', 'new_lender', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'A statutory extension takes months; the common route is the seller serving the s.42 notice and assigning the benefit on completion.' },
  { kind: 'service_charge_issue', group: 'leasehold', label: 'Service charge issue', arisesFrom: 'arrears, a disputed demand, a large planned major works bill, an unclear reserve fund in the management pack', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['retention_agreed', 'price_reduced', 'evidence_provided', 'accepted_as_is', 'other'], note: 'Retention from the price for the next demand is the usual fix; arrears must be cleared before the landlord will register the assignment.' },
  { kind: 'ground_rent_issue', group: 'leasehold', label: 'Ground rent issue', arisesFrom: 'escalating (doubling) ground rent, rent above £250 / £1,000 in London (assured tenancy risk), arrears', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'indemnity_policy', 'lender_confirmed', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: 'Many lenders refuse doubling rents; a deed of variation from the freeholder or a lender-approved indemnity is the route.' },
  { kind: 'freeholder_info_outstanding', group: 'leasehold', label: 'Freeholder / managing-agent information outstanding', arisesFrom: 'the LPE1 / management pack not yet supplied (fees unpaid, agent slow), missing accounts, insurance or fire-risk assessment', gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['received', 'accepted_as_is', 'other'], note: 'The single most-cited leasehold delay: packs take 2–8 weeks and the seller must pay for them; chase early, in writing.' },
  // ── planning & regs ──
  { kind: 'planning_permission_missing', group: 'planning_regs', label: 'Planning permission missing', arisesFrom: 'works with no decision notice (extension, conversion, change of use), a CON29 3.7 enforcement entry, a TA6 answer that contradicts the survey', gate: 'exchange', stages: PRE, resolutions: ['indemnity_policy', 'retrospective_consent', 'evidence_provided', 'works_before_exchange', 'price_reduced', 'accepted_as_is', 'other'], note: 'Enforcement is time-limited (4 years / 10 years, now 10 for most breaches) — an indemnity is available only if the authority has not been approached.' },
  { kind: 'building_regs_missing', group: 'planning_regs', label: 'Building-regs approval missing', arisesFrom: 'an extension, loft, knocked-through wall, new boiler or windows with no completion certificate / FENSA / Gas Safe', gate: 'exchange', stages: PRE, resolutions: ['indemnity_policy', 'regularisation_certificate', 'evidence_provided', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: 'One of the most common hold-ups. Lenders accept an indemnity or a regularisation certificate, but some insist on regularisation for structural or recent work; an indemnity needs lender approval (days to weeks).' },
  // ── searches ──
  { kind: 'search_adverse_entry', group: 'searches', label: 'Search adverse entry', arisesFrom: 'a search result the client or lender needs to act on: flood risk, contaminated land, a road scheme, a chancel liability, a mining report, no public sewer connection', gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'specialist_report_clear', 'indemnity_policy', 'lender_confirmed', 'price_reduced', 'accepted_as_is', 'other'], note: 'Flood risk must be reported to the lender, who may withdraw; insurability is the practical test.', overlaps: 'the search sub-flow raises the flag as a decision; the issue tracks what the decision started (a further report, the lender\'s view)' },
  { kind: 'search_delayed', group: 'searches', label: 'Search delayed', arisesFrom: 'a local authority running weeks behind, a provider outage, a search that has to be re-ordered for freshness', gate: 'none', stages: PRE, resolutions: ['received', 'indemnity_policy', 'dates_replanned', 'accepted_as_is', 'other'], note: 'Search indemnity insurance is the usual workaround when a council is slow and the lender allows it.', overlaps: 'the search wait timer chases at day 10 and escalates at day 18; raise the issue when the delay changes the plan (indemnity, new target dates)' },
  { kind: 'search_out_of_date', group: 'searches', label: 'Search out of date', arisesFrom: 'a search result older than the lender allows (usually six months) before exchange', gate: 'exchange', stages: PRE, resolutions: ['received', 'lender_confirmed', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'Most lenders will not lend on searches over six months old at exchange; re-order (or update) them, or get the lender\'s agreement or a no-search indemnity.' },
  // ── enquiries ──
  { kind: 'enquiry_unanswered', group: 'enquiries', label: 'Enquiry unanswered', arisesFrom: 'the other side has gone quiet: the seller\'s solicitor has not replied, or has replied to everything but the one that matters', gate: 'none', stages: PRE, resolutions: ['received', 'accepted_as_is', 'other'], note: 'The "enquiry stalemate" is the forum staple: weeks of "we are waiting for our client".', overlaps: 'the enquiry wait timer chases at day 5 and escalates at day 15' },
  { kind: 'enquiry_unsatisfactory', group: 'enquiries', label: 'Unsatisfactory enquiry response', arisesFrom: '"the buyer must rely on their own survey / searches", a refusal to give a statement of truth, an executor who will not answer', gate: 'exchange', stages: PRE, resolutions: ['received', 'evidence_provided', 'indemnity_policy', 'price_reduced', 'accepted_as_is', 'other'], note: 'Executors and attorneys legitimately cannot answer TA6 questions; the client is advised and decides.', overlaps: 'the enquiry sub-flow flags partial / refused replies as a decision; "request further" raises a tracked follow-up' },
  // ── funds & AML ──
  { kind: 'source_of_funds', group: 'funds_aml', label: 'Source-of-funds evidence outstanding', arisesFrom: 'a gifted deposit not declared early, an inheritance, crypto or overseas funds, savings with no paper trail', gate: 'exchange', stages: PRE_ALL, resolutions: ['evidence_provided', 'other'], note: 'The single most common self-inflicted delay: the gift is mentioned late and the donor is elderly or abroad; the lender must be told of a gift too.' },
  { kind: 'aml_kyc_problem', group: 'funds_aml', label: 'AML / KYC problem', arisesFrom: 'a referred or failed electronic check, a PEP or sanctions hit, an ID that will not verify, a client abroad who cannot be met', gate: 'exchange', stages: PRE_ALL, resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Enhanced due diligence is a compliance decision; the matter cannot progress to money moving without it.', overlaps: 'the ID/AML sub-flow flags the provider result as a decision; rejecting it halts automation' },
  // ── mortgage ──
  { kind: 'mortgage_offer_outstanding', group: 'mortgage', label: 'Mortgage offer outstanding', arisesFrom: 'the application is stuck: underwriting queries, a valuation not yet booked, a broker waiting on documents', gate: 'exchange', stages: PRE, resolutions: ['received', 'new_lender', 'dates_replanned', 'other'], note: 'Nothing exchanges without the offer; the chain waits.', overlaps: 'mortgage.status = awaiting already blocks pre_contract; the issue is where the handler records why' },
  { kind: 'mortgage_condition_outstanding', group: 'mortgage', label: 'Mortgage condition outstanding', arisesFrom: 'a special condition on the offer: a retention, works, an occupier\'s consent, an indemnity approval, insurance, proof of deposit', gate: 'exchange', stages: PRE, resolutions: ['condition_satisfied', 'retention_agreed', 'lender_confirmed', 'evidence_provided', 'other'], note: 'Exchange with an unsatisfied condition risks funds not being released on the day.', overlaps: 'the mortgage sub-flow flags each special condition as a decision' },
  { kind: 'mortgage_offer_expiring', group: 'mortgage', label: 'Mortgage offer expiring', arisesFrom: 'the offer\'s expiry date closing in on a matter that is not ready to exchange', gate: 'none', stages: PRE, resolutions: ['offer_extended', 'received', 'dates_replanned', 'new_lender', 'other'], note: 'Lenders extend once, sometimes twice, for a few weeks; a re-issue means re-underwriting on today\'s rates.', overlaps: 'the deadline timer raises this 15 working days out; the issue tracks the extension request' },
  { kind: 'mortgage_offer_expired', group: 'mortgage', label: 'Mortgage offer expired', arisesFrom: 'the offer lapsed before exchange', gate: 'exchange', stages: PRE, resolutions: ['received', 'new_lender', 'other'], note: 'A fresh application, valuation and offer; rates may have moved.', overlaps: 'record mortgage_offer_withdrawn (the sub-flow reopens and blocks exchange); the issue tracks the re-application' },
  { kind: 'mortgage_offer_expiry_unknown', group: 'mortgage', label: 'Offer expiry date not known', arisesFrom: 'a mortgage offer read without an expiry date: the expiry warnings cannot run until it is known', gate: 'none', stages: PRE, resolutions: ['expiry_recorded', 'other'], note: 'Most offers run three to six months from issue; the date is on the offer itself or the lender\'s portal.' },
  { kind: 'valuation_issue', group: 'mortgage', label: 'Valuation issue', arisesFrom: 'a down-valuation below the agreed price, a valuer\'s retention or "further reports required" (roof, damp, timber), a nil valuation (spray foam, cladding, knotweed)', gate: 'exchange', stages: PRE, resolutions: ['price_reduced', 'buyer_covers_shortfall', 'new_lender', 'revaluation_upheld', 'specialist_report_clear', 'retention_agreed', 'accepted_as_is', 'other'], note: 'Options are renegotiate, make up the shortfall, a fresh valuation with another lender, or a challenge; a price change must be reported to the lender and can change the offer.' },
  { kind: 'lender_approval', group: 'mortgage', label: 'Lender approval needed', arisesFrom: 'anything the lender must be told: a price change, an indemnity policy, a retention, flood risk, a change of circumstances', gate: 'exchange', stages: PRE, resolutions: ['lender_confirmed', 'new_lender', 'other'], note: 'Raised automatically by the machine when a price change or an indemnity resolution needs the lender\'s confirmation; days to weeks in practice.' },
  // ── money ──
  { kind: 'deposit_issue', group: 'money', label: 'Deposit issue', arisesFrom: 'a deposit below 10%, a deposit funded by the sale in a chain, a deposit not yet in cleared funds, a gifted deposit not yet evidenced', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deposit_agreed', 'funds_in_place', 'evidence_provided', 'other'], note: 'A reduced deposit needs the seller\'s agreement in the contract; a deposit "up the chain" is normal but must be agreed.' },
  { kind: 'completion_funds_shortfall', group: 'money', label: 'Completion funds shortfall', arisesFrom: 'the client balance is short of the completion statement: SDLT underestimated, a bonus or ISA not yet released, a sale proceeds shortfall in the chain', gate: 'completion', stages: ['pre_exchange', ...POST_EX], resolutions: ['funds_in_place', 'evidence_provided', 'other'], note: 'Before exchange it is a plan; after exchange it is a completion failure in waiting.' },
  { kind: 'lender_funds_delayed', group: 'money', label: 'Lender funds delayed', arisesFrom: 'the advance not released: the certificate of title sent late, a condition unsatisfied, the lender\'s cut-off missed', gate: 'completion', stages: POST_EX, resolutions: ['received', 'completed_late', 'other'], note: 'Most lenders need the COT 5 working days before completion; a late advance means late completion interest.', overlaps: 'the funds wait timer chases the lender from day 2' },
  { kind: 'redemption_statement_expired', group: 'money', label: 'Redemption statement out of date', arisesFrom: 'the redemption statement is only good until a date that falls before completion', gate: 'completion', stages: ['pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['received', 'other'], note: 'Redeeming on a stale figure leaves the mortgage undischarged (interest accrues daily); ask the lender for a statement dated for completion.' },
  // ── parties & chain ──
  { kind: 'chain_dependency', group: 'parties_chain', label: 'Chain dependency', arisesFrom: 'the top or bottom of the chain is not ready: their management pack, their enquiries, their buyer pulled out, their mortgage', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['chain_ready', 'dates_replanned', 'other'], note: 'Agents say "ready" a week before solicitors are; a link dropping out costs ~10 weeks; the collapse is often discovered on exchange day.' },
  { kind: 'seller_delay', context: true, group: 'parties_chain', label: 'Seller delay', arisesFrom: 'the seller has not returned the protocol forms, signed the contract, provided documents, or instructed their solicitor on a point', gate: 'none', stages: PRE, resolutions: ['received', 'dates_replanned', 'accepted_as_is', 'other'], note: 'The commonest reason a matter sits: nothing is technically wrong, someone is just not doing it.' },
  { kind: 'buyer_delay', context: true, group: 'parties_chain', label: 'Buyer delay', arisesFrom: 'our own client: survey not booked, documents not returned, the deposit not sent, the mortgage application not made', gate: 'none', stages: PRE_ALL, resolutions: ['received', 'dates_replanned', 'other'], note: 'Record it so the file shows who was waiting for whom.' },
  { kind: 'company_buyer_checks', group: 'funds_aml', label: 'Company buyer checks', arisesFrom: 'the buyer is a company (enrolment shape): Companies House, directors and PSCs, authority to buy, the company\'s source of funds', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Treat every director and PSC as a client for identity; the company\'s own money is the source of funds.' },
  { kind: 'buy_to_let_conditions', group: 'mortgage', label: 'Buy-to-let conditions', arisesFrom: 'a buy-to-let purchase (enrolment shape): the offer\'s rental cover and letting conditions, a sitting tenancy, deposit protection, licensing', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'A sitting tenant needs the lender\'s consent and the tenancy papers before exchange; higher-rate SDLT applies.' },
  { kind: 'new_build_pack', group: 'property', label: 'New build pack', arisesFrom: 'a new build (enrolment shape): the developer\'s contract, warranty cover note, planning and building regulations, roads and sewers agreements, CIL, completion on notice', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'The developer sets the exchange deadline; the lender will not lend without the warranty.' },
  { kind: 'auction_conditions', group: 'other', label: 'Auction conditions', arisesFrom: 'an auction sale or purchase (enrolment shape): the legal pack, the special conditions, the deposit at the fall of the hammer, the completion deadline', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'The hammer is the exchange: everything the buyer needs to know is known before the auction or not at all.' },
  { kind: 'isa_bonus', group: 'money', label: 'ISA bonus', arisesFrom: 'a Lifetime ISA or Help to Buy ISA (enrolment shape): the declarations, the eligibility limits and the bonus paid to us by the ISA manager', gate: 'completion', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'The ISA manager pays within 30 days of the declaration; the money is for completion, not the exchange deposit.' },
  { kind: 'third_party_consent', group: 'parties_chain', label: 'Third-party consent required', arisesFrom: 'a landlord\'s licence to assign, a management company\'s consent, a chargee\'s consent to a transfer, a Help to Buy redemption / consent, a shared-ownership provider', gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'accepted_as_is', 'other'], note: 'Third parties work to their own clock and fee; a Help to Buy redemption needs a RICS valuation and 4–6 weeks.' },
  { kind: 'document_execution_problem', group: 'parties_chain', label: 'Document execution problem', arisesFrom: 'a deed signed but not witnessed, a witness who is a party, a wrong name, an electronic signature the other side or HMLR will not accept, a signatory abroad', gate: 'exchange', stages: ['contract_review', 'pre_exchange', ...POST_EX], resolutions: ['document_reexecuted', 'evidence_provided', 'other'], note: 'Re-execution is the only fix and takes as long as the post takes.' },
  { kind: 'occupier_consent', group: 'parties_chain', label: 'Occupier consent required', arisesFrom: 'an adult occupier (partner, adult child, lodger) who must sign a consent / deed of postponement for the lender', gate: 'exchange', stages: PRE, resolutions: ['consent_obtained', 'condition_satisfied', 'other'], note: 'A standard mortgage condition; the occupier is advised separately.' },
  { kind: 'probate_issue', group: 'parties_chain', label: 'Probate issue', arisesFrom: 'the grant not yet issued, executors not all signing, an intestacy, a sale by a personal representative before the grant', gate: 'exchange', stages: PRE, resolutions: ['grant_obtained', 'evidence_provided', 'other'], note: 'Everything but exchange can proceed before the grant; the grant itself can take 12 weeks to many months.' },
  { kind: 'power_of_attorney_issue', group: 'parties_chain', label: 'Power-of-attorney issue', arisesFrom: 'an LPA not registered, a donor whose capacity is in doubt, an attorney signing beyond their authority, an unregistered general power', gate: 'exchange', stages: PRE, resolutions: ['attorney_verified', 'evidence_provided', 'other'], note: 'HMLR and lenders want the registered LPA (or certified copy) and evidence it is still valid.' },
  { kind: 'bankruptcy_insolvency', group: 'parties_chain', label: 'Bankruptcy / insolvency issue', arisesFrom: 'a K16 bankruptcy search hit against the buyer, a seller with a bankruptcy restriction on the title, a company seller in liquidation', gate: 'exchange', stages: PRE, resolutions: ['insolvency_cleared', 'evidence_provided', 'other'], note: 'A hit against a borrower stops the lender; a trustee in bankruptcy must sign for an insolvent seller.' },
  // ── the property itself ──
  { kind: 'survey_defect', group: 'property', label: 'Survey defect', arisesFrom: 'the client\'s survey (damp, roof, subsidence, electrics, asbestos, timber, knotweed, spray foam)', gate: 'exchange', stages: PRE, resolutions: ['price_reduced', 'works_before_exchange', 'retention_agreed', 'specialist_report_clear', 'accepted_as_is', 'other'], note: 'Most renegotiations settle at 1–5% off; lenders may impose a retention (knotweed, spray foam); the seller may refuse and the buyer walks.' },
  { kind: 'environmental_risk', group: 'property', label: 'Environmental risk', arisesFrom: 'environmental / flood / mining / radon reports the client and lender must accept', gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'lender_confirmed', 'specialist_report_clear', 'retention_agreed', 'price_reduced', 'accepted_as_is', 'other'], note: 'Flood risk must be reported to the lender, who may withdraw; insurability is the practical test.' },
  { kind: 'third_party_encumbrance', group: 'property', label: 'Third-party arrangement', arisesFrom: 'a solar-panel roof lease, a septic tank (general binding rules), overage, a s.106, a rentcharge, a guarantee that must be assigned', gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'lender_confirmed', 'works_before_exchange', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'A solar lease must be assignable and lender-acceptable; a non-compliant septic tank must be replaced or the price reflect it.' },
  { kind: 'document_missing', group: 'property', label: 'Document missing', arisesFrom: 'FENSA / gas / electrical certificates, guarantees, the EPC, planning decision notices the seller cannot find', gate: 'exchange', stages: PRE, resolutions: ['received', 'evidence_provided', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'Often ends in a cheap indemnity or acceptance; sometimes the first sign of a bigger regs problem.' },
  { kind: 'disclosure_concern', group: 'property', label: 'Disclosure concern', arisesFrom: 'TA6 answers that contradict the survey or searches, an undisclosed neighbour dispute, a complaint history, a death at the property', gate: 'exchange', stages: PRE, resolutions: ['evidence_provided', 'price_reduced', 'accepted_as_is', 'other'], note: 'Misrepresentation exposure after completion; further enquiries first, then advice.' },
  { kind: 'share_of_freehold', group: 'leasehold', label: 'Share of freehold', arisesFrom: 'an enrolment shape: a flat sold with a share in the company that owns the freehold (or the freehold held by the leaseholders jointly)', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'Two titles and a company: the leasehold title, the freehold title in the company or the leaseholders\' names, the share certificate, a signed stock transfer form, the articles and register of members, the company\'s filings up to date. The lender usually needs both titles and the share.' },
  { kind: 'mortgagee_sale', group: 'title', label: 'Sale by a lender or personal representative', arisesFrom: 'an enrolment shape: buying from a lender in possession, a receiver or executors who never lived there', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'indemnity_policy', 'accepted_as_is', 'other'], note: 'No property forms worth relying on and a limited (or no) title guarantee: the power of sale must have arisen and be exercisable, vacant possession must be given, and missing building regulations or planning evidence is usually covered by indemnity.' },
  { kind: 'equity_loan_redemption', group: 'money', label: 'Help to Buy equity loan to repay', arisesFrom: 'an enrolment shape: a Help to Buy equity loan (Homes England / Target) secured as a second charge, repaid on sale or remortgage', gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['received', 'evidence_provided', 'accepted_as_is', 'other'], note: 'The repayment is the loan\'s share of the market value on an independent RICS valuation (valid three months), applied for through the redemption portal; the redemption statement comes from Homes England\'s administrator and the charge is discharged after completion.' },
  { kind: 'undervalue_transfer', group: 'title', label: 'Transfer at an undervalue', arisesFrom: 'an enrolment shape: a sale or gift of equity below market value', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['indemnity_policy', 'lender_confirmed', 'evidence_provided', 'accepted_as_is', 'other'], note: 'If the seller becomes insolvent within five years the transaction can be set aside (Insolvency Act 1986 s.339 / s.238): the usual protection is an insolvency-act indemnity policy, the seller\'s solvency declaration, and the lender told of the true price.' },
  // ── completion ──
  { kind: 'completion_failure', group: 'completion', label: 'Completion failure', arisesFrom: 'lender funds late, the CHAPS cut-off missed, chain money not through, keys not released, a removal van on the drive and no money', gate: 'completion', stages: ['pre_completion'], resolutions: ['completed_late', 'funds_in_place', 'other'], note: 'Late-completion interest under the standard conditions; a notice to complete if it slips further.' },
  { kind: 'survey_report_outstanding', group: 'property', label: 'Survey done, report not on file', arisesFrom: 'the client or the agent says the survey has been carried out, but no report has been filed', gate: 'none', stages: PRE, resolutions: ['received', 'accepted_as_is', 'other'], note: 'Raised from an email or a note. The surveyor reports to the client, not to us: ask the client for it. Nothing about the physical condition is recorded until the report itself is on file and read.' },
  { kind: 'minor_party', group: 'parties_chain', label: "Client under 18", arisesFrom: "a date of birth on the ID, or the enrolment answer", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "A minor cannot hold a legal estate: a transfer to them takes effect as a declaration of trust. Adults hold on trust for them, or the purchase waits." },
  { kind: 'trust_client', group: 'funds_aml', label: "Trust as client", arisesFrom: "trustees buying or selling", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "Two or more trustees identified, the trust deed seen, the beneficial owners identified and the Trust Registration Service entry checked (MLR 2017 reg 30A)." },
  { kind: 'charity_terms', group: 'parties_chain', label: "Charity", arisesFrom: "a charity as seller or buyer", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'other'], note: "Charities Act 2011 s.122 statements in the contract and transfer; on a sale the trustees' report from a qualified surveyor (s.119) and the best terms reasonably obtainable." },
  { kind: 'vulnerable_client', group: 'parties_chain', label: "Vulnerable client", arisesFrom: "age, illness, bereavement, language, someone else driving the transaction", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Record the vulnerability and the adjustments (how we contact them, plain letters, seeing them alone, an interpreter); check for undue influence." },
  { kind: 'related_party', group: 'funds_aml', label: "Related-party sale", arisesFrom: "buyer and seller are family, employer and employee, landlord and tenant; or the price is under value", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['lender_confirmed', 'evidence_provided', 'accepted_as_is', 'other'], note: "Tell the lender (non-arm's-length; any gifted equity is the deposit); SDLT on what is actually given; independent advice for the seller where pressure is possible; at an undervalue, the insolvency risk if the seller goes bankrupt within five years (title insurance)." },
  { kind: 'referral_fee', group: 'other', label: "Referral fee", arisesFrom: "an agent, broker or introducer paid for the introduction", gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'other'], note: "The fee and who pays it disclosed to the client in writing before we act; the client's interests are not affected (SRA Code 5.1)." },
  { kind: 'retention_held', group: 'other', label: "Retention held", arisesFrom: "a retention agreed in the contract: snagging, an indemnity, an apportionment, a service charge year-end", gate: 'none', stages: ['exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['received', 'other'], note: "Keep it on the ledger and release it when the condition is met, with the other side's written agreement." },
  { kind: 'complaint', group: 'other', label: 'Complaint', arisesFrom: 'a client says they are unhappy with the service, the cost or the outcome', gate: 'none', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Acknowledge it, investigate under the firm\'s procedure and reply in writing within eight weeks; the final letter names the Legal Ombudsman and its time limits.' },
  { kind: 'joint_client_conflict', group: 'parties_chain', label: 'Joint clients disagree', arisesFrom: 'one joint client authorises exchange and another withdraws it, or they separate and want different things', gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Joint clients have no confidentiality from each other. If their instructions cannot be reconciled we may have to stop acting for one or both (SRA Code 6.2); nothing exchanges until both instruct the same thing.' },
  { kind: 'seller_identity_risk', group: 'funds_aml', label: 'Seller identity risk', arisesFrom: "the register's red flags for seller impersonation: no mortgage, the owner's address elsewhere or abroad, owned for many years", gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: "Ask the seller's solicitor how they verified their client's identity and ownership (and check the firm on the SRA register); the buyer's firm is liable if the money goes to an impostor (Dreamvar)." },
  { kind: 'co_ownership_advice', group: 'parties_chain', label: 'Co-ownership advice', arisesFrom: 'buyers putting in unequal money but holding as joint tenants', gate: 'exchange', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['accepted_as_is', 'evidence_provided', 'other'], note: 'Joint tenants: the survivor takes all on a death, and on a split each is presumed to own half (Stack v Dowden). Advise tenants in common with a declaration of trust, or record that they have chosen joint tenancy knowing this.' },
  { kind: 'cgt_flag', group: 'other', label: 'Capital Gains Tax flag', arisesFrom: "the seller's answers: not their main home throughout, or not UK resident", gate: 'none', stages: ['instruction', 'pre_contract', 'contract_review', 'pre_exchange', 'exchanged', 'pre_completion', 'completed', 'post_completion'], resolutions: ['accepted_as_is', 'other'], note: 'Never advice and never a figure: tell the client in writing that a 60-day report and payment may be due and to speak to their accountant.' },
  { kind: 'contract_term', group: 'parties_chain', label: 'Contract term', arisesFrom: 'a special condition that changes the standard bargain: late-completion compensation excluded, a short notice to complete, no requisitions, the buyer relying on its own survey, a conditional contract, a sale "as seen"', gate: 'exchange', stages: ['contract_review', 'pre_exchange'], resolutions: ['deed_of_variation', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'Ask for it to be amended or struck out; if it stays, advise the client in writing before they sign and tell the lender where it touches the security.' },
  { kind: 'client_change', group: 'parties_chain', label: 'Change to the clients', arisesFrom: 'a client added or taken off the case, before or after exchange: the contract and transfer parties, the lender, the funds and the tax all rest on who the clients are', gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Before exchange: amend the draft contract and the TR1, re-take instructions on how they will own it. After exchange: the contract binds every original buyer, so a change needs the seller\'s agreement (a deed of variation or assignment) and the lender\'s consent.' },
  { kind: 'transaction_at_risk', group: 'parties_chain', label: 'Transaction at risk', arisesFrom: 'someone says a party is pulling out, the chain has broken or the sale has fallen through', gate: 'exchange', stages: PRE, resolutions: ['proceeding_confirmed', 'chain_ready', 'dates_replanned', 'accepted_as_is', 'other'], note: 'Raised from an email or a note. Confirm with the solicitors, never on an agent\'s word alone. Abandoning the file is a separate, deliberate step a person takes.' },
  { kind: 'mortgage_at_risk', group: 'mortgage', label: 'Mortgage at risk', arisesFrom: 'a change in the client\'s circumstances (job, income, credit) or word that the lender is reconsidering', gate: 'exchange', stages: PRE, resolutions: ['lender_confirmed', 'new_lender', 'offer_extended', 'accepted_as_is', 'other'], note: 'Raised from an email or a note. A material change must be reported to the lender before exchange; exchanging on an offer that is about to be withdrawn is the classic disaster.' },
  { kind: 'document_revised', group: 'other', label: 'Revised document', arisesFrom: 'a new version of a document already read on the case (a revised contract, re-issued search, updated replies, an edited file in the case folder) that the system could not simply re-apply because that step had moved on', gate: 'none', stages: PRE, resolutions: ['accepted_as_is', 'evidence_provided', 'other'], note: 'Revisions are normal. The new version is filed, read and compared with the one it replaces; what changed is shown on the Documents tab. A person decides what the change means.' },
  { kind: 'unknown_correspondent', group: 'parties_chain', label: 'Someone not on the file wrote in', arisesFrom: 'an email on the case from an address the case does not know: a spouse, a relative, a new agent, a scammer', gate: 'none', stages: PRE, resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Never buried: it is put to a person every time. Nothing they say counts as the client\'s until the client confirms it, and bank details from an unknown address are the classic fraud.' },
  { kind: 'survey_further_investigation', group: 'property', label: 'Further investigation recommended', arisesFrom: 'the survey (or a specialist report) recommends a further specialist investigation before exchange: damp, timber, drainage, structural, electrical, roof', gate: 'exchange', stages: PRE, resolutions: ['specialist_report_clear', 'accepted_as_is', 'price_reduced', 'retention_agreed', 'works_before_exchange', 'other'], note: 'Raised automatically from the survey facts, one per recommendation. A specialist report that finds nothing resolves it (a fact); the client\'s satisfaction with the property is a separate client decision.' },
  { kind: 'document_mismatch', group: 'other', label: 'Documents disagree', arisesFrom: 'the same fact (price, names, address, title number, lender, completion date) reading differently on two documents or against the case record', gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: [...ISSUE_RESOLUTIONS], note: 'A cross-check the register runs after every read; resolves itself when the documents agree again.' },
  { kind: 'second_charge_consent', group: 'mortgage', label: 'Second charge / equity loan', arisesFrom: 'an enrolment shape: a Help to Buy equity loan, a shared-equity or a second lender behind the first charge; the first lender must consent and the second charge is postponed', gate: 'completion', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['lender_confirmed', 'evidence_provided', 'other'], note: 'Both lenders\' consents, the deed of postponement and the second charge\'s own deed before completion; report the second loan under the first lender\'s instructions.' },
  { kind: 'shared_ownership_terms', group: 'leasehold', label: 'Shared ownership lease', arisesFrom: 'an enrolment shape: a housing association shared-ownership lease (the share bought, rent on the rest, staircasing, the nomination / pre-emption on sale, the lender\'s mortgagee protection clause)', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'The lease must be the model form with the mortgagee protection clause; the provider\'s approval of the buyer and of the lender; rent and service charge from completion.' },
  { kind: 'unrepresented_counterparty', group: 'parties_chain', label: 'Unrepresented other side', arisesFrom: 'an enrolment shape: the buyer or seller on the other side has no solicitor', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'No undertakings can be taken; identify the other party against their title (HMLR PG 67); the lender must be told; no advice may be given to them.' },
  { kind: 'court_order_transfer', group: 'parties_chain', label: 'Transfer under a court order', arisesFrom: 'an enrolment shape: a transfer of equity on divorce, dissolution or separation under a court order', gate: 'completion', stages: ['instruction', 'pre_contract', 'pre_completion'], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'The sealed order on file; the lender releases the outgoing owner or a remortgage is needed; SDLT exemption recorded with its reason; independent advice for the outgoing owner.' },
  { kind: 'right_to_buy_terms', group: 'title', label: 'Right to Buy discount', arisesFrom: 'an enrolment shape: a property bought under the Right to Buy within the last five years (discount repayment charge) or ten years (right of first refusal to the landlord)', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'The discount is repaid on a sale within five years (tapering); within ten years the former landlord must be offered the property first; both appear as a charge and a restriction on the title.' },
  { kind: 'flying_freehold', group: 'title', label: 'Flying freehold', arisesFrom: 'an enrolment shape or the title: part of the property is over or under land in another title', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['indemnity_policy', 'deed_or_declaration', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'The lender\'s Part 2 usually sets a maximum proportion and requires mutual rights of support, protection and access, or an indemnity policy.' },
  { kind: 'commonhold_terms', group: 'title', label: 'Commonhold', arisesFrom: 'an enrolment shape: a commonhold unit with a commonhold community statement and association', gate: 'exchange', stages: ['instruction', ...PRE], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'Few lenders lend on commonhold; the community statement, the association\'s accounts and the commonhold assessment take the place of the lease and the pack.' },
  { kind: 'sdlt_basis', group: 'money', label: 'SDLT basis', arisesFrom: 'the client\'s declaration at enrolment: first-time buyer relief, the higher rates for an additional property, the non-UK resident surcharge', gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Confirm the basis against the facts before the return; the client signs the return\'s declaration.' },
  { kind: 'cdd_refresh', group: 'funds_aml', label: 'CDD refresh due', arisesFrom: 'a client identified more than a year ago on a matter still open (LSAG 6.21 ongoing monitoring)', gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'accepted_as_is', 'other'], note: 'Re-check the electronic verification, confirm the address, refresh sanctions and PEP screening; record it.' },
  { kind: 'building_safety', group: 'leasehold', label: 'Building Safety Act', arisesFrom: 'the management pack: a relevant building (11 m / 5 storeys) without a leaseholder deed of certificate or landlord\'s certificate, or with remediation outstanding', gate: 'exchange', stages: ['pre_contract', 'contract_review', 'pre_exchange'], resolutions: ['evidence_provided', 'lender_confirmed', 'accepted_as_is', 'other'], note: 'The lender will need the certificates (and possibly an EWS1) before it lends; the buyer inherits the leaseholder protections only if the certificate chain is intact.' },
  { kind: 'file_locked', group: 'other', label: 'Password-protected file', arisesFrom: 'a PDF that arrived password-protected (bank statements, ID scans, reports); the password usually comes separately, by email, text or phone', gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'other'], note: 'Nothing can be read from it until it is unlocked; the unlocked copy is kept, the password is not.' },
  { kind: 'send_failed', group: 'other', label: 'Message could not be sent', arisesFrom: 'an email, WhatsApp message, form or order the engine or a person tried to send and the mailbox or provider refused (an expired Microsoft 365 connection, no address on the case, a provider outage)', gate: 'none', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['sent_another_way', 'evidence_provided', 'accepted_as_is', 'other'], note: 'Never silent: the failure is a task with the fix and the message to send by hand.' },
  { kind: 'other', group: 'other', label: 'Other', arisesFrom: 'anything else the handler needs the matter to wait for', gate: 'exchange', stages: ['instruction', ...PRE, ...POST_EX], resolutions: ['evidence_provided', 'received', 'consent_obtained', 'dates_replanned', 'accepted_as_is', 'other'], note: '' },
];

/** Behaviour per kind (docs/case-model.md §5). Severity / escalation / owner / actions are the MLRO's and the head of conveyancing's to tune. */
const BEHAVIOUR: Record<IssueKind, { severity: IssueSeverity; workstreams: Workstream[]; threatens: Array<'exchange' | 'completion' | 'registration'>; actions: string[]; responsible: ResponsibleParty; escalateAfterWorkingDays: number | null }> = {
  title_defect: { severity: 'warning', workstreams: ['title'], threatens: ['exchange', 'registration'], actions: ['Identify the defect precisely against the register', 'Decide the route: indemnity, rectification, statutory declaration, first registration', 'Raise the enquiry / request the deed', 'Report to the lender if the title is unacceptable'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  title_restriction: { severity: 'warning', workstreams: ['title'], threatens: ['exchange', 'registration'], actions: ['Read the restriction\'s terms', 'Request the certificate / consent the restriction demands', 'Chase the third party', 'Check the AP1 will not be rejected'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  missing_easement: { severity: 'warning', workstreams: ['title'], threatens: ['exchange'], actions: ['Establish who owns the servient land', 'Request a deed of grant or a statutory declaration', 'Quote an indemnity policy', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  restrictive_covenant: { severity: 'warning', workstreams: ['title'], threatens: ['exchange'], actions: ['Decide indemnity versus consent BEFORE anyone approaches the covenantee', 'Quote the indemnity', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  boundary_discrepancy: { severity: 'warning', workstreams: ['title', 'survey'], threatens: ['exchange'], actions: ['Compare the title plan with the survey and the particulars', 'Raise the enquiry', 'Consider a statutory declaration or a determined-boundary application', 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  missing_consent: { severity: 'warning', workstreams: ['title', 'leasehold'], threatens: ['exchange'], actions: ['Identify whose consent was needed', 'Decide indemnity versus retrospective consent', 'Request / quote'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  lease_defect: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Check the lease against the UK Finance Handbook requirements', 'Request a deed of variation or quote an indemnity', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  short_lease: { severity: 'critical', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ['Confirm the unexpired term', 'Check the lender\'s minimum', 'Advise on a s.42 notice served by the seller and assigned on completion', 'Renegotiate if needed'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  service_charge_issue: { severity: 'warning', workstreams: ['leasehold'], threatens: ['exchange'], actions: ['Get the demands and accounts', 'Agree a retention for planned works', 'Confirm arrears are cleared before completion'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  ground_rent_issue: { severity: 'warning', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ['Read the review clause', 'Check lender acceptability', 'Request a deed of variation or quote an indemnity'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  freeholder_info_outstanding: { severity: 'warning', workstreams: ['leasehold'], threatens: ['exchange'], actions: ['Chase the seller\'s solicitor for the pack', 'Confirm the fee has been paid', 'Ask for the managing agent\'s expected date'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  planning_permission_missing: { severity: 'warning', workstreams: ['searches', 'title'], threatens: ['exchange'], actions: ['Check the planning register', 'Establish the date of the works and the enforcement window', 'Decide indemnity versus retrospective consent BEFORE approaching the authority', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  building_regs_missing: { severity: 'warning', workstreams: ['searches', 'survey'], threatens: ['exchange'], actions: ['Ask for the completion certificate / FENSA / Gas Safe', 'Quote an indemnity or a regularisation certificate', 'Report to the lender; some insist on regularisation'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  search_adverse_entry: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Read the entry against the property', 'Obtain a specialist report or an indemnity', 'Report to the lender where required (flood)', 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  search_delayed: { severity: 'info', workstreams: ['searches'], threatens: ['exchange'], actions: ['Chase the provider / council', 'Consider search indemnity if the lender allows', 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 5 },
  search_out_of_date: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Re-order or update the search', 'Or get the lender\'s agreement / a no-search indemnity'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  redemption_statement_expired: { severity: 'warning', workstreams: ['redemption'], threatens: ['completion'], actions: ['Ask the lender for a redemption statement dated for completion'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  enquiry_unanswered: { severity: 'info', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Chase the seller\'s solicitor in writing', 'Escalate to the agent', 'Re-plan target dates'], responsible: 'seller_side', escalateAfterWorkingDays: 5 },
  enquiry_unsatisfactory: { severity: 'warning', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Raise the further enquiry', 'Obtain the evidence another way (search, indemnity)', 'Advise the client and record their decision'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  source_of_funds: { severity: 'warning', workstreams: ['source_of_funds'], threatens: ['exchange'], actions: ['Send / re-send the proof-of-funds form', 'Query the unusual transactions', 'Record the MLRO\'s view for EDD cases'], responsible: 'client', escalateAfterWorkingDays: 5 },
  company_buyer_checks: { severity: 'warning', workstreams: ['id_aml', 'source_of_funds'], threatens: ['exchange'], actions: ['Companies House check and filing history', 'Identity of every director and PSC', 'Board resolution and signatories', 'The company\'s source of funds'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  buy_to_let_conditions: { severity: 'warning', workstreams: ['mortgage', 'contract'], threatens: ['exchange'], actions: ['Confirm the offer is a buy-to-let product and its conditions', 'Tenancy, deposit protection and right-to-rent papers for a sitting tenant', 'Licensing check with the council', 'Higher-rate SDLT on the statement'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  new_build_pack: { severity: 'warning', workstreams: ['contract', 'title'], threatens: ['exchange'], actions: ['Warranty cover note on file', 'Planning, building regulations, roads and sewers agreements, CIL', 'Long-stop date and completion-on-notice terms reported to the client and lender', 'Exchange by the developer\'s deadline'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  auction_conditions: { severity: 'warning', workstreams: ['contract', 'searches', 'title'], threatens: ['exchange'], actions: ['Legal pack reviewed and reported before the auction', 'Special conditions, fees and premium explained to the client', 'Deposit and completion deadline diarised'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  isa_bonus: { severity: 'warning', workstreams: ['deposit', 'completion'], threatens: ['completion'], actions: ['Eligibility confirmed against the scheme limits', 'Investor declaration signed; conveyancer declaration or bonus claim sent', 'Bonus received on client account before completion'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  aml_kyc_problem: { severity: 'critical', workstreams: ['id_aml'], threatens: ['exchange'], actions: ['Obtain the further identity evidence', 'Enhanced due diligence where required', 'MLRO decision; consider reporting obligations'], responsible: 'mlro', escalateAfterWorkingDays: 5 },
  mortgage_offer_outstanding: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Chase the broker / lender', 'Establish what the underwriter is waiting for', 'Re-plan target dates'], responsible: 'client', escalateAfterWorkingDays: 5 },
  mortgage_condition_outstanding: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ['Satisfy the condition and report to the lender', 'Confirm the lender is content before exchange'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  mortgage_offer_expiring: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ['Contact the broker / lender', 'Determine the extension requirements and timing', 'Plan exchange and completion inside the offer, or start a re-issue'], responsible: 'client', escalateAfterWorkingDays: 3 },
  mortgage_offer_expired: { severity: 'critical', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ['Fresh application, valuation and offer', 'Tell the chain the timetable has moved'], responsible: 'client', escalateAfterWorkingDays: 3 },
  mortgage_offer_expiry_unknown: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange', 'completion'], actions: ['Read the expiry date from the offer or the lender\'s portal', 'Record it'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  valuation_issue: { severity: 'warning', workstreams: ['mortgage', 'survey'], threatens: ['exchange'], actions: ['Get the valuation figure and the reason', 'Renegotiate, top up, challenge, or move lender', 'Report a price change to the lender'], responsible: 'client', escalateAfterWorkingDays: 5 },
  lender_approval: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Report to the lender through the panel portal', 'Chase for confirmation the offer stands'], responsible: 'lender', escalateAfterWorkingDays: 5 },
  deposit_issue: { severity: 'warning', workstreams: ['deposit'], threatens: ['exchange'], actions: ['Agree a reduced deposit or a deposit up the chain in the contract', 'Confirm cleared funds before exchange'], responsible: 'client', escalateAfterWorkingDays: 5 },
  completion_funds_shortfall: { severity: 'critical', workstreams: ['completion', 'deposit'], threatens: ['completion'], actions: ['Recalculate the completion statement', 'Establish where the shortfall is coming from and evidence it', 'Warn the chain if completion may move'], responsible: 'client', escalateAfterWorkingDays: 2 },
  lender_funds_delayed: { severity: 'critical', workstreams: ['completion', 'mortgage'], threatens: ['completion'], actions: ['Chase the lender\'s completions team', 'Check the certificate of title and the conditions', 'Warn the seller\'s solicitor'], responsible: 'lender', escalateAfterWorkingDays: 1 },
  minor_party: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange'], actions: ["Confirm the date of birth", "Restructure: adults take the legal title on trust for the minor, or wait", "Tell the lender (it will not lend to a minor)"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  trust_client: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["See the trust deed and the trustees' power to buy or sell", "Identify every trustee and the beneficial owners", "Check the Trust Registration Service entry"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  charity_terms: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Check the charity's register entry and its power", "Get the s.119 surveyor's report (a sale)", "Put the s.122 statements in the contract and transfer"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  vulnerable_client: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Record the adjustments agreed with the client", "See the client alone at least once and note it", "Check instructions are the client's own"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  related_party: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Tell the lender and get its confirmation", "Record the real consideration for SDLT", "Advise on independent advice and the undervalue risk"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  referral_fee: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Disclose the fee to the client in writing", "Record the client's acknowledgment"], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  retention_held: { severity: 'warning', workstreams: ['contract'], threatens: ['completion'], actions: ["Keep the retention on the ledger", "Release it when the condition is met, with the other side's written agreement"], responsible: 'conveyancer', escalateAfterWorkingDays: 20 },
  complaint: { severity: 'warning', workstreams: ['contract'], threatens: ['completion'], actions: ['Acknowledge the complaint in writing', "Investigate under the firm's complaints procedure (a person not involved, where possible)", 'Reply in full within eight weeks, naming the Legal Ombudsman'], responsible: 'conveyancer', escalateAfterWorkingDays: 40 },
  joint_client_conflict: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange', 'completion'], actions: ['Speak to each client: tell both what the other has said (no confidentiality between joint clients)', 'If they cannot agree, consider whether we can act for either (SRA Code 6.2)', 'Record both instructions in writing'], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  seller_identity_risk: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ["Ask the seller's solicitor how they verified their client's identity and title (an enquiry)", "Check the seller's solicitor on the SRA register / Lawyer Checker", 'Record what was done before the deposit is sent'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  co_ownership_advice: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ['Explain joint tenancy and tenancy in common to every buyer, separately if their interests differ', 'Offer a declaration of trust recording who put in what', 'Record their decision and the advice in writing'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  cgt_flag: { severity: 'info', workstreams: ['completion'], threatens: ['completion'], actions: ['Tell the client in writing: a CGT report and payment may be due within 60 days of completion', 'Suggest they speak to their accountant now'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  contract_term: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ['Ask for the condition to be amended or struck out', 'If it stays, advise the client in writing before they sign', 'Tell the lender if it touches the security'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  client_change: { severity: 'critical', workstreams: ['contract'], threatens: ['exchange', 'completion'], actions: ['Amend the draft contract and the transfer (TR1) to the new parties', 'Take instructions from every client on how they will own it', 'Agree the change with the other side (after exchange: a deed of variation or assignment)'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  chain_dependency: { severity: 'warning', workstreams: ['chain'], threatens: ['exchange', 'completion'], actions: ['Get the chain position from the agents', 'Confirm with the solicitors, not the agents', 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 5 },
  seller_delay: { severity: 'info', workstreams: ['chain', 'enquiries'], threatens: ['exchange'], actions: ['Chase the seller\'s solicitor', 'Escalate via the agent'], responsible: 'seller_side', escalateAfterWorkingDays: 5 },
  buyer_delay: { severity: 'info', workstreams: ['chain'], threatens: ['exchange'], actions: ['Tell the client what is waiting on them and by when'], responsible: 'client', escalateAfterWorkingDays: 5 },
  third_party_consent: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Apply for the consent with the fee', 'Chase the third party', 'Re-plan target dates'], responsible: 'third_party', escalateAfterWorkingDays: 10 },
  document_execution_problem: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange', 'completion', 'registration'], actions: ['Re-execute with a proper witness', 'Allow for the post'], responsible: 'client', escalateAfterWorkingDays: 3 },
  occupier_consent: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Identify every adult occupier', 'Have the consent signed with separate advice'], responsible: 'client', escalateAfterWorkingDays: 5 },
  probate_issue: { severity: 'warning', workstreams: ['chain', 'title'], threatens: ['exchange'], actions: ['Confirm the grant has been applied for and the expected date', 'Progress everything else', 'Re-plan target dates'], responsible: 'seller_side', escalateAfterWorkingDays: 15 },
  power_of_attorney_issue: { severity: 'warning', workstreams: ['title', 'id_aml'], threatens: ['exchange', 'registration'], actions: ['Obtain the registered LPA / certified copy', 'Verify the attorney', 'Confirm the lender accepts'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  bankruptcy_insolvency: { severity: 'critical', workstreams: ['id_aml', 'title'], threatens: ['exchange'], actions: ['Establish whether the hit is our client', 'Trustee\'s signature / discharge evidence', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  survey_defect: { severity: 'warning', workstreams: ['survey'], threatens: ['exchange'], actions: ['Get the surveyor\'s estimate', 'Renegotiate or agree works / retention', 'Record the client\'s decision'], responsible: 'client', escalateAfterWorkingDays: 5 },
  environmental_risk: { severity: 'warning', workstreams: ['searches'], threatens: ['exchange'], actions: ['Obtain the further report', 'Check insurability', 'Report to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  third_party_encumbrance: { severity: 'warning', workstreams: ['title', 'searches'], threatens: ['exchange'], actions: ['Get the agreement / lease', 'Check assignability and lender acceptability', 'Advise the client'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  document_missing: { severity: 'info', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Ask the seller', 'Quote an indemnity', 'Advise the client'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  disclosure_concern: { severity: 'warning', workstreams: ['enquiries'], threatens: ['exchange'], actions: ['Raise the specific further enquiry', 'Advise the client on misrepresentation', 'Record the client\'s decision'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  completion_failure: { severity: 'critical', workstreams: ['completion'], threatens: ['completion'], actions: ['Establish where the money is', 'Agree the new time / date with the other side', 'Calculate late-completion interest', 'Consider a notice to complete'], responsible: 'conveyancer', escalateAfterWorkingDays: 1 },
  survey_report_outstanding: { severity: 'info', workstreams: ['survey'], threatens: ['exchange'], actions: ['Ask the client for the report (the surveyor sends it to them, not to us)', 'File it when it arrives; it is read automatically', 'Record nothing about the physical condition until the report is on file'], responsible: 'client', escalateAfterWorkingDays: 5 },
  transaction_at_risk: { severity: 'critical', workstreams: ['chain'], threatens: ['exchange', 'completion'], actions: ['Confirm the position with the other side\'s solicitor, not the agent', 'Tell the client and record what they want to do', 'Stop incurring disbursements until it is clear', 'Abandon the file only as a deliberate step'], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  mortgage_at_risk: { severity: 'warning', workstreams: ['mortgage'], threatens: ['exchange'], actions: ['Ask the client exactly what changed and when', 'Confirm with the broker whether the offer stands', 'Report the change to the lender if an offer is issued', 'Do not exchange until the lender confirms'], responsible: 'client', escalateAfterWorkingDays: 3 },
  document_revised: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ['Open the new version and read what changed (Documents: Since The Last Read)', 'Decide whether the change affects advice, enquiries or the report', 'Tell the client if it does'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  unknown_correspondent: { severity: 'info', workstreams: ['id_aml'], threatens: ['exchange'], actions: ['Work out who they are and set their role on the case contacts', 'Treat nothing they say as the client\'s until the client confirms it', 'Verify by phone before acting on any instruction or bank details from them'], responsible: 'conveyancer', escalateAfterWorkingDays: 3 },
  survey_further_investigation: { severity: 'warning', workstreams: ['survey'], threatens: ['exchange'], actions: ['Instruct the specialist named by the surveyor', 'File the report when it arrives (it is read automatically)', 'Put the outcome to the client'], responsible: 'client', escalateAfterWorkingDays: 10 },
  document_mismatch: { severity: 'warning', workstreams: ['contract'], threatens: ['exchange'], actions: ['Open both sources at the cited pages', 'Decide which is right and have the other corrected', 'Record the outcome'], responsible: 'conveyancer', escalateAfterWorkingDays: 5 },
  second_charge_consent: { severity: 'warning', workstreams: ['mortgage', 'completion'], threatens: ['completion'], actions: ['Report the second loan to the first lender', 'Obtain both consents and the deed of postponement', 'Second charge deed executed'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  shared_ownership_terms: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Check the lease is the model form with the mortgagee protection clause', 'Provider\'s approval of the buyer and the lender', 'Advise on rent, staircasing and the resale nomination'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  unrepresented_counterparty: { severity: 'warning', workstreams: ['chain', 'id_aml'], threatens: ['exchange'], actions: ['Verify the other party against the title', 'Tell the lender', 'Plan for no undertakings on the day'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  right_to_buy_terms: { severity: 'warning', workstreams: ['title', 'completion'], threatens: ['exchange', 'completion'], actions: ['Find the discount repayment charge and the pre-emption restriction on the title', 'Work out the repayable discount at the completion date', 'Offer the property to the former landlord if inside ten years'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  flying_freehold: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ['Measure the flying part against the lender\'s limit', 'Check the title for rights of support, protection and access', 'Quote an indemnity policy'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  commonhold_terms: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ['Obtain the commonhold community statement and the association\'s accounts', 'Confirm the lender lends on commonhold'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  court_order_transfer: { severity: 'warning', workstreams: ['title', 'completion'], threatens: ['completion'], actions: ['Sealed copy of the order on file', "Lender's release of the outgoing owner, or a remortgage", 'sdlt_not_required recorded with the exemption', 'Independent advice for the outgoing owner'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  sdlt_basis: { severity: 'info', workstreams: ['completion'], threatens: ['registration'], actions: ['Check every buyer against the relief or surcharge conditions', 'Confirm the figure with the client before the return'], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  cdd_refresh: { severity: 'info', workstreams: ['id_aml'], threatens: ['completion'], actions: ['Re-run electronic verification', 'Refresh PEP / sanctions screening', 'Record the review'], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  building_safety: { severity: 'warning', workstreams: ['leasehold', 'mortgage'], threatens: ['exchange'], actions: ['Obtain the leaseholder deed of certificate and the landlord\'s certificate', 'Ask the lender what it requires (EWS1, remediation evidence)', 'Advise the client on the protections'], responsible: 'seller_side', escalateAfterWorkingDays: 10 },
  file_locked: { severity: 'warning', workstreams: [], threatens: [], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  send_failed: { severity: 'warning', workstreams: [], threatens: [], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: 2 },
  other: { severity: 'warning', workstreams: [], threatens: ['exchange'], actions: [], responsible: 'conveyancer', escalateAfterWorkingDays: null },
  share_of_freehold: { severity: 'warning', workstreams: ['leasehold', 'title'], threatens: ['exchange'], actions: ['Read both titles', 'Get the share certificate, the stock transfer form, the articles and the register of members', 'Report both titles and the share to the lender'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  mortgagee_sale: { severity: 'warning', workstreams: ['title', 'contract'], threatens: ['exchange'], actions: ['Confirm the power of sale has arisen and is exercisable', 'Advise the client on buying without the seller\'s knowledge', 'Quote indemnities for what cannot be answered'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
  equity_loan_redemption: { severity: 'warning', workstreams: ['completion'], threatens: ['exchange', 'completion'], actions: ['Client books the RICS valuation and applies to redeem', 'Get the redemption statement before exchange', 'Repay on completion and get the discharge'], responsible: 'client', escalateAfterWorkingDays: 10 },
  undervalue_transfer: { severity: 'warning', workstreams: ['title', 'mortgage'], threatens: ['exchange'], actions: ['Quote an insolvency-act indemnity', 'Get the seller\'s solvency declaration', 'Tell the lender the true price'], responsible: 'conveyancer', escalateAfterWorkingDays: 10 },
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
  buyer_covers_shortfall: 'buyer makes up the shortfall',
  retention_agreed: 'retention agreed',
  works_before_exchange: 'works done by the seller before exchange',
  indemnity_policy: 'indemnity policy obtained',
  regularisation_certificate: 'regularisation certificate obtained',
  retrospective_consent: 'retrospective consent obtained',
  consent_obtained: 'consent obtained',
  specialist_report_clear: 'specialist report satisfactory',
  evidence_provided: 'evidence / documents provided',
  sent_another_way: 'sent another way (post, by hand or our own mailbox)',
  deed_or_declaration: 'deed or statutory declaration obtained',
  deed_of_variation: 'deed of variation completed',
  lease_extended: 'lease extended (or extension assigned)',
  restriction_complied: 'restriction complied with (certificate / consent)',
  document_reexecuted: 'document re-executed',
  received: 'received (the awaited thing arrived)',
  offer_extended: 'offer extended by the lender',
  expiry_recorded: 'offer expiry date recorded',
  condition_satisfied: 'condition satisfied',
  new_lender: 'new lender / fresh valuation',
  revaluation_upheld: 'valuation challenged and upheld',
  lender_confirmed: 'lender confirmed the offer stands',
  chain_ready: 'chain confirmed ready',
  proceeding_confirmed: 'the other side confirmed they are proceeding',
  grant_obtained: 'grant of probate obtained',
  attorney_verified: 'attorney\'s authority verified',
  insolvency_cleared: 'insolvency cleared (trustee / discharge / not our client)',
  deposit_agreed: 'deposit arrangement agreed in the contract',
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
export const REOPENS_OFFER: ReadonlySet<IssueResolution> = new Set(['new_lender']);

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
  buyer_covers_shortfall: 'Buyer Covers The Shortfall',
  retention_agreed: 'Retention Agreed',
  works_before_exchange: 'Seller Did The Works',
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
  lender_confirmed: 'Lender Confirmed',
  chain_ready: 'Chain Ready',
  proceeding_confirmed: 'They Are Proceeding',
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
export type ResolutionFieldType = 'money' | 'date' | 'text' | 'lender' | 'document' | 'confirm' | 'payer' | 'channel';
export interface ResolutionField { key: string; label: string; type: ResolutionFieldType; required: boolean }
const f = (key: string, label: string, type: ResolutionFieldType, required = true): ResolutionField => ({ key, label, type, required });
const PAYER = f('paidBy', 'Paid By', 'payer');
export const RESOLUTION_FIELDS: Record<IssueResolution, ResolutionField[]> = {
  price_reduced: [f('newPrice', 'New Price', 'money')],
  buyer_covers_shortfall: [f('cost', 'Shortfall', 'money')],
  retention_agreed: [f('cost', 'Retention', 'money'), f('releasedWhen', 'Released When', 'text'), PAYER],
  works_before_exchange: [f('works', 'Works Done', 'text'), f('documentId', 'Evidence', 'document', false), f('cost', 'Cost', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  indemnity_policy: [f('insurer', 'Insurer', 'text'), f('cost', 'Premium', 'money'), PAYER, f('documentId', 'Policy', 'document', false)],
  regularisation_certificate: [f('documentId', 'Certificate', 'document'), f('cost', 'Fee', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  retrospective_consent: [f('documentId', 'Consent', 'document'), f('cost', 'Fee', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  consent_obtained: [f('documentId', 'Consent', 'document'), f('cost', 'Fee', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  specialist_report_clear: [f('documentId', 'Report', 'document')],
  evidence_provided: [f('documentId', 'Evidence', 'document')],
  deed_or_declaration: [f('documentId', 'Deed Or Declaration', 'document'), f('cost', 'Cost', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  deed_of_variation: [f('documentId', 'Deed Of Variation', 'document'), f('cost', 'Cost', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  lease_extended: [f('newTerm', 'New Term', 'text'), f('cost', 'Premium', 'money', false), f('paidBy', 'Paid By', 'payer', false)],
  restriction_complied: [f('documentId', 'Certificate Or Consent', 'document')],
  document_reexecuted: [f('documentId', 'Re-Executed Document', 'document')],
  received: [f('documentId', 'What Arrived', 'document', false)],
  offer_extended: [f('newExpiry', 'New Expiry', 'date')],
  expiry_recorded: [f('newExpiry', 'Expiry Date', 'date')],
  sent_another_way: [f('how', 'How It Went', 'channel'), f('documentId', 'Copy Of What Was Sent', 'document', false)],
  condition_satisfied: [f('documentId', 'Evidence', 'document', false)],
  new_lender: [f('lender', 'New Lender', 'lender')],
  revaluation_upheld: [f('valuation', 'Valuation', 'money')],
  lender_confirmed: [f('documentId', "Lender's Confirmation", 'document', false)],
  chain_ready: [],
  proceeding_confirmed: [f('documentId', 'Their Confirmation', 'document', false)],
  grant_obtained: [f('documentId', 'Grant', 'document')],
  attorney_verified: [f('documentId', 'Registered LPA Or Deputy Order', 'document')],
  insolvency_cleared: [f('documentId', 'Evidence', 'document')],
  deposit_agreed: [f('deposit', 'Deposit Agreed', 'money')],
  funds_in_place: [f('documentId', 'Evidence', 'document', false)],
  completed_late: [],
  dates_replanned: [f('targetExchangeDate', 'Target Exchange', 'date', false), f('targetCompletionDate', 'Target Completion', 'date', false)],
  accepted_as_is: [f('advised', 'Client Advised In Writing', 'confirm')],
  other: [],
};
/** Kinds closed by their own action (Try Again, the password), not by the resolve form. */
export const FORMLESS_KINDS: ReadonlySet<IssueKind> = new Set(['file_locked']);
/** Outcomes whose note is required (the only record of what happened). */
export const NOTE_REQUIRED: ReadonlySet<IssueResolution> = new Set(['other', 'accepted_as_is']);
/** What recording the outcome does to the rest of the case, in a few words. */
export const RESOLUTION_EFFECT: Partial<Record<IssueResolution, string>> = {
  price_reduced: 'Updates the price',
  indemnity_policy: 'Adds a task to tell the lender',
  retention_agreed: 'Adds a task to tell the lender',
  new_lender: 'Sets the current offer aside',
  offer_extended: 'Moves the offer expiry',
  expiry_recorded: 'Sets the offer expiry',
  sent_another_way: 'Records it as sent, so the case moves on as if we had sent it',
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
  mortgage_offer_expired: 'Offer Expired', mortgage_offer_expiry_unknown: 'Offer Expiry', search_out_of_date: 'Search Out Of Date', redemption_statement_expired: 'Redemption Statement', valuation_issue: 'Valuation', lender_approval: 'Tell The Lender', deposit_issue: 'Deposit',
  completion_funds_shortfall: 'Shortfall', lender_funds_delayed: 'Lender Funds', chain_dependency: 'Chain', seller_delay: 'Seller Delay', buyer_delay: 'Buyer Delay',
  third_party_consent: 'Consent', document_execution_problem: 'Signing', occupier_consent: 'Occupier', probate_issue: 'Probate', power_of_attorney_issue: 'Attorney',
  bankruptcy_insolvency: 'Insolvency', survey_defect: 'Survey', environmental_risk: 'Environmental', third_party_encumbrance: 'Encumbrance', document_missing: 'Missing Document',
  disclosure_concern: 'Disclosure', completion_failure: 'Completion', survey_further_investigation: 'Further Investigation', survey_report_outstanding: 'Survey Report',
  transaction_at_risk: 'At Risk', mortgage_at_risk: 'Mortgage At Risk', unknown_correspondent: 'Unknown Sender', document_revised: 'Revised Document',
  document_mismatch: 'Mismatch', file_locked: 'Locked File', send_failed: 'Unsuccessful', other: 'Issue',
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
export const REFER_LABEL: Record<ReferTo, string> = { mlro: 'The MLRO', partner: 'A Partner', colp: 'The COLP' };

const msg = (to: MessageParty, label: string, purpose: string, sentence: string): IssueStep => ({ id: `msg:${to}:${label.toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'message', to, label, purpose, sentence });
const ASK_OTHER_SIDE = msg('seller_solicitor', 'Write To The Other Side', 'Raise the issue with the other side and ask how and when they will resolve it', 'We write regarding {issue}. Please let us know how and when your client will resolve it.');
const UPDATE_CLIENT = msg('client', 'Update The Client', 'Tell the client about the issue plainly, what we are doing about it and when they will next hear from us', 'A point has come up on your transaction: {issue}. We are dealing with it and will update you as soon as we have more.');
const ASK_CLIENT = msg('client', 'Ask The Client', 'Tell the client about the point on their sale and ask them for what we need to answer it', 'A point has come up on your sale: {issue}. Please let us have what you have on this (any documents or information) so we can answer it.');
const TELL_OTHER_SIDE = msg('seller_solicitor', 'Update The Other Side', 'Tell the other side we are taking our client\'s instructions on the point and will come back to them', 'We write regarding {issue}. We are taking our client\'s instructions and will come back to you.');
const DATES: IssueStep = { id: 'dates', kind: 'dates', label: 'Agree New Dates' };
const NEGOTIATING: IssueStep = { id: 'negotiating', kind: 'negotiating', label: 'Mark Negotiating' };
const FATAL: IssueStep = { id: 'fatal', kind: 'fatal', label: 'It Has Fallen Through' };

/** One outcome can be offered under different names (Client Accepts It, Client Advised In Writing): the name keeps their ids apart. */
const outcome = (label: string, resolution: IssueResolution, icon: StepIcon = 'doc', named = false): IssueStep => ({ id: named ? `out:${resolution}:${label.toLowerCase().replace(/[^a-z]+/g, '_')}` : `out:${resolution}`, kind: 'outcome', label, icon, resolution });
const NOTE = (label = 'Why', required = true): StepField => ({ key: 'note', label, type: 'note', required });
/** Hand it to someone in the firm: it stays on the Tasks list, chipped as theirs. */
const refer = (to: ReferTo, label = `Refer To ${REFER_LABEL[to]}`): IssueStep => ({ id: `refer:${to}`, kind: 'action', label, icon: to === 'mlro' ? 'shield' : 'refer', command: 'update_issue', args: { issueId: '$issue', status: '$status', referredTo: to }, fields: [NOTE('What They Need To Decide')] });
/** A date it must be dealt with by (the complaint's eight weeks, the grant expected). */
const deadline = (label: string, days: number | null): IssueStep => ({ id: `deadline:${label.toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'action', label, icon: 'calendar', command: 'update_issue', args: { issueId: '$issue', status: '$status', dateLabel: label }, fields: [{ key: 'resolveBy', label: 'Date', type: 'date', required: true, ...(days ? { inWorkingDays: days } : {}) }, NOTE('Note', false)] });
const closeCase = (reason: AbandonReasonLike, label = 'Close The Case'): IssueStep => ({ id: `close:${reason}`, kind: 'action', label, icon: 'stop', command: 'abandon_matter', args: { reason }, fields: [{ key: 'detail', label: 'Why', type: 'note', required: true }], danger: true, confirm: 'The case stops: nothing more is sent or chased, and any money held is accounted for on the Tasks list.' });
const TAKE_OVER: IssueStep = { id: 'take_over', kind: 'action', label: 'Take Over Manually', icon: 'pause', command: 'mark_manual_handling', fields: [{ key: 'reason', label: 'Why', type: 'note', required: true }], log: 'Taken over by hand' };
/** An ID check for the person it is about when they have their own check on the case (a co-client, a donor, an attorney); otherwise the clients'. */
const ID_CHECK: IssueStep = { id: 'id_check', kind: 'action', label: 'Send An ID Check', icon: 'people', command: 'request_id_check', args: { party: '$partyCheck' }, log: 'ID check sent' };
const POF: IssueStep = { id: 'pof', kind: 'action', label: 'Ask For Proof Of Funds', icon: 'money', command: 'request_proof_of_funds', fields: [{ key: 'noteToClient', label: 'What We Need', type: 'note', required: false }], log: 'Proof of funds asked for' };
const ENQUIRY: IssueStep = { id: 'enquiry', kind: 'action', label: 'Raise An Enquiry', icon: 'search', command: 'raise_enquiry', args: { origin: { issueId: '$issue' } }, fields: [{ key: 'subject', label: 'The Enquiry', type: 'note', required: true }] };
const CHANGE_CLIENTS: IssueStep = { id: 'set_clients', kind: 'action', label: 'Change The Clients', icon: 'people', command: 'set_clients', fields: [{ key: 'names', label: 'The Clients Now (Comma Separated)', type: 'names', required: true }, { key: 'reason', label: 'Why', type: 'note', required: false }], log: 'Clients changed' };
type AbandonReasonLike = 'client_withdrew' | 'conflict' | 'client_died' | 'capacity' | 'aml' | 'fraud_suspected' | 'other';
/** Something done off the system (a call, a report to the police), recorded on the issue with its reference. */
const done = (label: string, field: string, icon: StepIcon = 'check'): IssueStep => ({ id: `done:${label.toLowerCase().replace(/[^a-z]+/g, '_')}`, kind: 'action', label, icon, command: 'update_issue', args: { issueId: '$issue', status: '$status' }, fields: [{ key: 'note', label: field, type: 'text', required: true }], prefix: label });
const INDEMNITY = outcome('Record An Indemnity Policy', 'indemnity_policy', 'shield');
const REDUCE = outcome('Record A Price Reduction', 'price_reduced', 'money');
const ACCEPTS = (label = 'Client Accepts It'): IssueStep => outcome(label, 'accepted_as_is', 'check', true);
const EVIDENCE = (label: string): IssueStep => outcome(label, 'evidence_provided', 'doc', true);
const LENDER_OK = outcome("Upload The Lender's Answer", 'lender_confirmed');
const TELL_LENDER = msg('lender', 'Report To The Lender', "Report the point to the lender under the Lenders' Handbook (or their own instructions) and ask whether they are content to lend on it", "We report the following under the Lenders' Handbook: {issue}. Please confirm you are content to proceed.");
const SPECIALIST = outcome('Upload The Specialist Report', 'specialist_report_clear');

const STEPS_BY_KIND: Partial<Record<IssueKind, IssueStep[]>> = {
  // Someone the case does not know wrote in: never act on it until we know who they are (a changed account is the classic fraud).
  unknown_correspondent: [
    done('Phoned The Client On A Number We Hold', 'What They Said', 'people'),
    msg('client', 'Ask The Client Who This Is', 'Ask the client whether they know the sender, without repeating anything the email asks for', 'We have had an email about your matter from someone who is not on our file: {issue}. Do you know who this is? Please do not reply to them or act on anything they ask until we have spoken.'),
    refer('colp', 'Report To The COLP As Possible Fraud'),
    outcome('Checked: They Are Genuine', 'other', 'check', true),
    outcome('Not Genuine: Nothing Acted On', 'other', 'stop', true),
  ],
  // A file came in again with different content: does it change advice, enquiries or the report?
  document_revised: [
    msg('client', 'Tell The Client What Changed', 'Tell the client plainly what the revised document changes and whether it affects them', 'A revised version of a document on your matter has come in: {issue}. We have checked what changed and will let you know if it affects anything you need to do.'),
    msg('seller_solicitor', 'Ask The Other Side Why It Changed', 'Ask the other side what changed in the revised document and why', 'We have received a revised document: {issue}. Please confirm what has changed and why.'),
    outcome('Checked: Nothing Changes', 'other', 'check', true),
  ],
  company_buyer_checks: [
    msg('client', 'Ask For The Company Documents', 'Ask the company for its certificate of incorporation, articles, register of persons with significant control, the board minute approving the purchase and who will sign; and whether the lender wants personal guarantees', 'Please send the certificate of incorporation, articles, the register of people with significant control and the board minute approving this purchase, and tell us who will sign for the company.'),
    EVIDENCE('Upload The Company Documents'), ID_CHECK, refer('mlro'),
  ],
  buy_to_let_conditions: [
    msg('lender', "Confirm The Lender's Letting Terms", 'Ask the lender to confirm its letting conditions (tenancy type, minimum term, who may be tenants) and that a buy-to-let or consent-to-let is in place', 'Please confirm your letting conditions for this property and that the loan permits it to be let.'),
    msg('client', 'Advise On The Letting Terms', 'Tell the client the lender\'s letting conditions plainly and what they must do (the tenancy they may grant, licensing, the deposit scheme, the gas and electrical certificates)', 'Your lender allows the property to be let on these conditions: {issue}. Please make sure any tenancy fits them.'),
    EVIDENCE('Upload The Consent Or Tenancy'), ACCEPTS('Client Advised In Writing'),
  ],
  new_build_pack: [
    ENQUIRY, EVIDENCE('Upload The Warranty And Pack'),
    msg('lender', 'Send The Incentives Form', "Send the lender the developer's Disclosure of Incentives form (UK Finance) and the warranty details", "Please find the developer's Disclosure of Incentives form and the new home warranty details for this purchase."),
    deadline('Exchange Deadline', 20), ACCEPTS('Client Advised In Writing'),
  ],
  auction_conditions: [
    msg('client', 'Report On The Legal Pack', 'Report on the auction legal pack before the sale: in a traditional auction the buyer is bound on the fall of the hammer and completion is usually 20 working days later; in a modern-method auction they pay a reservation fee and are bound only when contracts are exchanged, but lose the fee if they pull out or run out of time; then the special conditions, the buyer\'s premium and costs, and that the mortgage and funds must be ready', 'Before you bid: in a traditional auction you are bound when the hammer falls and completion is usually 20 working days later. In a modern-method (online, reservation fee) auction you are bound only when contracts are exchanged, but you lose the fee if you pull out or run out of time. Either way the special conditions and buyer\'s fees apply, and your funds and any mortgage must be ready.'),
    POF, EVIDENCE('Upload The Signed Memorandum'), deadline('Completion Due', 20),
  ],
  isa_bonus: [
    msg('client', 'Tell The Client How The Bonus Is Claimed', 'Tell the client how the ISA bonus reaches completion: for a Lifetime ISA we ask the ISA manager for the funds in good time (they can take 15 working days); for a Help to Buy ISA we send the closing statement and we claim the bonus before completion, so it arrives in time (it cannot be used for the exchange deposit)', 'Your ISA bonus: we will ask your ISA manager for the funds in good time before completion. Please make sure the account details we hold are right.'),
    EVIDENCE('Upload The Bonus Confirmation'), deadline('Claim By', 10),
  ],
  second_charge_consent: [
    msg('lender', 'Ask The Second Lender', "Ask the second-charge lender for its consent (or a redemption figure) and the terms on which it gives it", 'Please confirm whether you consent to this transaction, or send a redemption figure to the completion date.'),
    LENDER_OK, deadline('Consent Expected By', 10),
  ],
  shared_ownership_terms: [
    ENQUIRY, EVIDENCE("Upload The Provider's Consent"),
    msg('client', 'Explain The Shared Ownership Lease', 'Explain the shared ownership lease plainly: the share bought, the rent on the rest, staircasing, the provider\'s right to find a buyer first, repairs, and the service charge', "You are buying a share of the property under a shared ownership lease. You own that share and pay rent to the housing provider on the rest; the rent normally goes up each year as the lease says. You pay the service charge and, in most leases, the repairs in full, not just for your share. You can usually buy more shares later at the market value then (staircasing), and pay a valuation and legal fees each time. If you sell, the provider normally has a set time to find a buyer first. If you fall behind with the rent you can lose the home and the share you bought.\n\nPlease tell us if anything here is not what you expected."),
    ACCEPTS('Client Advised In Writing'),
  ],
  unrepresented_counterparty: [
    msg('seller_solicitor', 'Write To The Unrepresented Party', 'Write to the unrepresented party: we act only for our client and cannot advise them; recommend they take independent legal advice; set out what we need from them and how the money and the deed will be handled', 'We act only for our client and cannot advise you. We recommend you take independent legal advice. To proceed we will need the following from you.'),
    EVIDENCE('Upload Their Identity Evidence'), refer('partner'), TAKE_OVER,
  ],
  court_order_transfer: [
    EVIDENCE('Upload The Sealed Court Order'), CHANGE_CLIENTS, TELL_LENDER, LENDER_OK,
  ],
  right_to_buy_terms: [
    ENQUIRY, EVIDENCE("Upload The Landlord's Notice Or Consent"),
    msg('client', 'Explain The Discount Repayment', 'Explain the right to buy terms: the discount repayable if the property is sold within five years (on a sliding scale), the landlord\'s right of first refusal for ten years, and any service charge estimates', 'If you sell within five years some of the discount must be repaid, and for ten years the landlord must be offered the property first.'),
    ACCEPTS('Client Advised In Writing'),
  ],
  flying_freehold: [
    msg('seller_solicitor', 'Ask What Protects It', 'Ask how much of the property overhangs or lies under the neighbour, for the deed giving support, shelter and access for repair, and who insures each part', 'Part of the property lies over or under the neighbouring one: {issue}. Please send the deed that gives rights of support, shelter and access for repairs, with matching promises from both owners, and tell us how large the part is and how each part is insured.'),
    done('Share Of The Floor Area Worked Out', 'Percentage, And Who Measured It', 'doc'),
    msg('client', 'Explain A Flying Freehold', 'Explain that the part over or under the neighbour depends on them keeping theirs in repair, that some lenders refuse, and that the surveyor should look at it', 'Part of this property sits over or under the house next door: {issue}. It depends on your neighbour looking after their part, and some lenders will not accept it. Please ask your surveyor to look at it. We are checking what rights protect you.'),
    TELL_LENDER, LENDER_OK, outcome('Record A Deed Of Easements', 'deed_or_declaration'), INDEMNITY, ACCEPTS('Client Advised In Writing'),
  ],
  commonhold_terms: [ENQUIRY, EVIDENCE('Upload The Community Statement'), TELL_LENDER, LENDER_OK, ACCEPTS('Client Advised In Writing')],
  sdlt_basis: [
    msg('client', 'Ask The Client The Tax Questions', 'Ask the client the questions the tax basis turns on (other property owned worldwide, a home being replaced, residence, how the property is used), plainly', 'To work out the tax correctly, please tell us about any other property you or your spouse own anywhere, whether this replaces your main home, and whether you have lived in the UK for the last year.'),
    refer('partner', 'Refer To A Partner Or Tax Adviser'), EVIDENCE('Record The Basis Agreed'), ACCEPTS('Client Advised In Writing'),
  ],
  building_safety: [ENQUIRY, EVIDENCE('Upload The EWS1 Or Landlord Certificate'), TELL_LENDER, LENDER_OK, ACCEPTS('Client Advised In Writing')],
  boundary_discrepancy: [ENQUIRY, outcome('Record A Boundary Agreement', 'deed_or_declaration'), INDEMNITY, REDUCE, ACCEPTS('Client Advised In Writing')],
  missing_consent: [ENQUIRY, outcome('Upload The Consent', 'consent_obtained'), outcome('Record Retrospective Consent', 'retrospective_consent'), INDEMNITY, ACCEPTS('Client Advised In Writing')],
  share_of_freehold: [
    msg('seller_solicitor', 'Ask For The Share Documents', "Ask the seller's solicitor for the freehold title, the share certificate, a signed stock transfer form, the company's articles and register of members, confirmation its filings and accounts are up to date, and whether the lease is to be extended or varied on the sale", "Please let us have the freehold title, the share certificate, a signed stock transfer form, the company's articles and register of members, and confirmation that the company's filings are up to date."),
    EVIDENCE('Upload The Share Certificate And Transfer Form'), TELL_LENDER, LENDER_OK, ACCEPTS('Client Advised In Writing'),
  ],
  mortgagee_sale: [
    ENQUIRY,
    msg('client', 'Explain Buying From A Lender Or Executors', "Tell the client plainly what buying from a lender in possession or from executors means: the seller knows little about the property, the forms and replies may be thin, the title guarantee is limited, it is sold as seen, so the survey and searches matter more and some gaps are covered by indemnity", 'The seller is selling as a lender or personal representative and knows little about the property, so we rely more on the searches, your survey and indemnity cover for any gaps. We will tell you what is not covered.'),
    EVIDENCE("Upload The Evidence Of The Power Of Sale"), INDEMNITY, ACCEPTS('Client Advised In Writing'),
  ],
  equity_loan_redemption: [
    msg('client', 'Ask The Client To Start The Redemption', 'Ask the client to book an independent RICS valuation and apply to redeem the equity loan through the redemption portal now, since the statement is needed before exchange and the valuation lasts three months', 'Your Help to Buy equity loan is repaid when this completes, as a share of what the property is worth then rather than the sum you borrowed. Please book an independent RICS valuation and apply to redeem through the redemption portal now, and let us know when you have done so.'),
    outcome('Upload The Redemption Statement', 'received', 'money'), deadline('Valuation Expires', 60), ACCEPTS('Client Advised In Writing'),
  ],
  undervalue_transfer: [
    INDEMNITY, EVIDENCE("Upload The Seller's Solvency Declaration"),
    msg('lender', 'Tell The Lender The True Price', 'Tell the lender the transaction is at an undervalue (with the market value and the price) as the Lenders\' Handbook requires, and ask whether they are content to lend', 'We report that this transaction is at an undervalue. Please confirm you are content to proceed.'),
    LENDER_OK, refer('partner'), ACCEPTS('Client Advised In Writing'),
  ],
  lease_defect: [ENQUIRY, outcome('Record A Deed Of Variation', 'deed_of_variation'), INDEMNITY, TELL_LENDER, LENDER_OK],
  short_lease: [
    msg('client', 'Advise On The Short Lease', 'Advise the client plainly on the short lease: its effect on value and on mortgaging and selling later; that they can claim an extension as soon as they are registered as owner (the two-year wait ended on 31 January 2025), or the seller can serve the statutory notice now and assign its benefit; the likely premium, higher under 80 years', 'The lease has {issue}. This affects the value and future mortgages. It can be extended: either the seller serves the notice now and passes it to you, or you can claim one as soon as you are registered as the owner.'),
    ENQUIRY, outcome('Record The Lease Extended', 'lease_extended'), TELL_LENDER, REDUCE, ACCEPTS('Client Advised In Writing'),
  ],
  service_charge_issue: [ENQUIRY, outcome('Record A Retention', 'retention_agreed', 'money'), REDUCE, ACCEPTS('Client Advised In Writing')],
  ground_rent_issue: [ENQUIRY, outcome('Record A Deed Of Variation', 'deed_of_variation'), INDEMNITY, TELL_LENDER, LENDER_OK],
  freeholder_info_outstanding: [
    msg('seller_solicitor', 'Chase The Management Pack', "Ask the other side's solicitor when the landlord's or managing agent's pack (LPE1) will arrive, and who they have asked", "Please let us know when the management pack (LPE1) will be with us and whom you have asked for it."),
    outcome('Upload The Management Pack', 'received'), deadline('Pack Expected By', 10),
  ],
  search_adverse_entry: [ENQUIRY, SPECIALIST, INDEMNITY, TELL_LENDER, REDUCE, ACCEPTS('Client Advised In Writing')],
  search_delayed: [outcome('Upload The Search', 'received'), outcome('Record A No-Search Indemnity', 'indemnity_policy', 'shield'), deadline('Search Expected By', 10), UPDATE_CLIENT, DATES],
  search_out_of_date: [outcome('Upload The Updated Search', 'received'), INDEMNITY, TELL_LENDER, LENDER_OK],
  environmental_risk: [ENQUIRY, SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS('Client Advised In Writing')],
  third_party_encumbrance: [ENQUIRY, INDEMNITY, outcome('Record It Cleared Before Exchange', 'works_before_exchange', 'check'), TELL_LENDER, ACCEPTS('Client Advised In Writing')],
  disclosure_concern: [ENQUIRY, EVIDENCE('Upload Their Answer'), REDUCE, refer('partner'), ACCEPTS('Client Advised In Writing')],
  survey_further_investigation: [
    msg('client', 'Ask The Client To Instruct The Specialist', 'Ask the client to instruct the specialist the surveyor recommends before exchange, and explain that if they exchange first they take the risk', 'Your surveyor recommends a specialist look at this before you commit. Please arrange it; if you exchange first, you take the risk of what they would have found.'),
    SPECIALIST, outcome('Record A Retention', 'retention_agreed', 'money'), REDUCE, ACCEPTS('Client Accepts The Risk'),
  ],
  survey_report_outstanding: [
    msg('client', 'Ask For The Survey', 'Ask the client for a copy of their survey, or whether they have decided not to have one', 'Please send us a copy of your survey when you have it, or let us know if you have decided not to have one.'),
    outcome('Upload The Survey', 'received'), ACCEPTS('Going Ahead Without One'),
  ],
  contract_term: [
    msg('seller_solicitor', 'Propose The Amendment', "Propose the amendment to the draft contract to the other side's solicitor and ask them to agree it", 'We propose the following amendment to the draft contract: {issue}. Please confirm it is agreed.'),
    outcome('Record The Agreed Wording', 'deed_of_variation'), TELL_LENDER, ACCEPTS('Client Advised In Writing'),
  ],
  cgt_flag: [
    msg('client', 'Advise On Capital Gains Tax', 'Tell the client the sale may give rise to capital gains tax, that a UK property return and payment are due within 60 days of completion, and that they should take advice from an accountant now', 'This sale may give rise to capital gains tax. A return and payment are due within 60 days of completion. Please speak to your accountant now.'),
    ACCEPTS('Client Advised In Writing'),
  ],
  co_ownership_advice: [
    msg('client', 'Advise On Joint Ownership', 'Explain joint tenants and tenants in common plainly, what happens on a death or a split, and that unequal contributions are best recorded in a declaration of trust', 'You can own the property as joint tenants (it passes to the survivor) or tenants in common (each share passes under a will). If you put in unequal amounts, we recommend a declaration of trust.'),
    EVIDENCE('Upload The Declaration Of Trust'), ACCEPTS('Client Advised In Writing'),
  ],
  document_mismatch: [
    msg('client', 'Ask The Client Which Is Right', 'Tell the client which documents disagree and on what, and ask which is right', 'Two of the documents disagree: {issue}. Please confirm which is right.'),
    ENQUIRY, EVIDENCE('Upload The Corrected Document'),
  ],
  other: [ASK_OTHER_SIDE, UPDATE_CLIENT, refer('partner'), TAKE_OVER, NEGOTIATING],
  probate_issue: [
    outcome('Upload The Grant', 'grant_obtained'),
    msg('client', 'Ask The Executors For The Grant', 'Ask the personal representatives (through the client contact) when they expect the grant of probate or letters of administration, and to send a copy as soon as it issues', 'Please let us know when you expect the grant of probate (or letters of administration) to issue, and send us a copy as soon as you have it.'),
    deadline('Expected Grant Date', 60), TAKE_OVER,
  ],
  power_of_attorney_issue: [
    outcome('Upload The LPA Or Deputy Order', 'attorney_verified'),
    msg('client', 'Ask For The Authority', 'Ask the attorney or the family for the registered lasting power of attorney, or (with none) whether a Court of Protection deputy application has been made and when the order is expected', 'Please send us the registered lasting power of attorney, or tell us whether an application has been made to the Court of Protection for a deputy and when the order is expected.'),
    deadline('Order Expected By', 60), refer('partner'), TAKE_OVER,
  ],
  bankruptcy_insolvency: [
    outcome('Upload The Clear Search', 'insolvency_cleared'),
    msg('seller_solicitor', 'Ask Who Can Sell', "Ask the other side's solicitor whether the trustee in bankruptcy or the liquidator is now the seller, and for their authority", 'Please confirm whether the trustee in bankruptcy or liquidator now acts for the seller, and send their authority to sell.'),
    refer('partner'), FATAL,
  ],
  complaint: [
    msg('client', 'Acknowledge The Complaint', 'Acknowledge the complaint in writing, say who is handling it, and that we will send a final response within eight weeks; give the Legal Ombudsman route', 'Thank you for telling us. We are looking into your complaint and will send a full response within eight weeks. If you are not satisfied with that response, you can contact the Legal Ombudsman.'),
    refer('partner', 'Refer To The Complaints Partner'), deadline('Final Response Due', 40),
    outcome('Record The Final Response', 'evidence_provided'),
  ],
  aml_kyc_problem: [refer('mlro'), ID_CHECK, POF, outcome('Upload The Evidence', 'evidence_provided'), closeCase('aml', 'Stop Acting')],
  source_of_funds: [POF, refer('mlro'), outcome('Upload The Evidence', 'evidence_provided')],
  cdd_refresh: [msg('client', 'Ask The Client To Confirm Their Details', 'Ask the client to confirm their address and circumstances have not changed, or tell us what has, as part of our yearly money-laundering check', 'As part of our yearly check, please confirm your address and circumstances are unchanged, or tell us what has changed.'), outcome('Record It Refreshed', 'evidence_provided', 'check')],
  seller_identity_risk: [
    msg('seller_solicitor', 'Ask How They Verified Their Client', "Ask the seller's solicitor to confirm how they verified their client's identity and ownership, and that they are on the register as the seller's solicitor", "Please confirm how you have verified your client's identity and their ownership of the property."),
    refer('partner'), outcome('Upload Their Confirmation', 'evidence_provided'), closeCase('fraud_suspected', 'Stop: Suspected Fraud'),
  ],
  joint_client_conflict: [
    msg('client', 'Write To Both Clients', 'Write to both joint clients together: we act for both and cannot take sides; we need their joint instructions before we go further', 'We act for you both and need your joint instructions before we can go further. Please let us know how you both wish to proceed.'),
    refer('partner'), TAKE_OVER, closeCase('conflict', 'Stop Acting For Both'),
  ],
  client_change: [CHANGE_CLIENTS, ID_CHECK, msg('lender', 'Tell The Lender', 'Tell the lender who the borrowers now are and ask for their consent or a new offer', 'The parties to this purchase have changed. Please confirm whether you consent or need to reissue the offer.'), outcome('Record It Settled', 'evidence_provided', 'check')],
  vulnerable_client: [refer('partner'), msg('client', 'Check How They Want To Be Contacted', 'Ask the client how they would like us to contact them and whether they want someone with them when we explain the documents', 'Please let us know how you would like us to keep in touch, and whether you would like someone with you when we go through the documents.'), TAKE_OVER],
  minor_party: [outcome('Upload The Trust Or Court Paper', 'evidence_provided'), refer('partner')],
  trust_client: [outcome('Upload The Trust Deed', 'evidence_provided'), ID_CHECK, refer('partner')],
  charity_terms: [outcome('Upload The Section 117 Certificate', 'evidence_provided'), refer('partner')],
  related_party: [refer('partner'), msg('lender', 'Tell The Lender', 'Tell the lender the buyer and seller are related, as the Lenders\' Handbook requires, and ask whether they still lend', 'We report that the buyer and seller are related. Please confirm you are content to proceed.'), outcome('Upload The Lender\'s Answer', 'lender_confirmed')],
  referral_fee: [msg('client', 'Tell The Client About The Fee', 'Tell the client in writing about the referral fee: who receives it and how much, and that it does not change our advice', 'Your matter was referred to us by [name of the introducer]. We pay them a referral fee of [amount]. You do not pay this on top of our charges, and it does not affect the advice we give you. You are free to use another firm.'), outcome('Record It Disclosed', 'evidence_provided', 'check')],
  retention_held: [outcome('Record The Release', 'received', 'money'), deadline('Release By', 20)],
  third_party_consent: [outcome('Upload The Consent', 'consent_obtained'), ASK_OTHER_SIDE, deadline('Consent Expected By', 15)],
  occupier_consent: [outcome('Upload The Signed Consent', 'consent_obtained'), msg('client', 'Ask The Client', 'Ask the seller (through their solicitor if we act for the buyer) for the occupier to sign the occupier\'s consent form', 'Every adult living at the property must sign a form agreeing to leave on completion. Please arrange for it to be signed.'), FATAL],
  document_missing: [outcome('Upload It', 'received'), ASK_OTHER_SIDE, UPDATE_CLIENT],
  document_execution_problem: [outcome('Upload The Re-Signed Document', 'document_reexecuted'), msg('client', 'Ask The Client To Sign Again', 'Tell the client what went wrong with the signing and how to sign again (in front of an independent witness, dated, every page)', 'The document needs to be signed again. Please sign where marked, in front of an independent adult witness who also signs.')],
  enquiry_unanswered: [ASK_OTHER_SIDE, ENQUIRY, NEGOTIATING],
  enquiry_unsatisfactory: [ENQUIRY, UPDATE_CLIENT, outcome('Client Accepts It', 'accepted_as_is', 'check')],
  title_defect: [ENQUIRY, INDEMNITY, UPDATE_CLIENT, NEGOTIATING],
  missing_easement: [ENQUIRY, INDEMNITY, outcome('Record A Deed Or Declaration', 'deed_or_declaration'), UPDATE_CLIENT],
  restrictive_covenant: [ENQUIRY, INDEMNITY, outcome('Record Retrospective Consent', 'retrospective_consent'), UPDATE_CLIENT],
  planning_permission_missing: [ENQUIRY, INDEMNITY, outcome('Upload Retrospective Permission', 'retrospective_consent'), UPDATE_CLIENT],
  building_regs_missing: [ENQUIRY, INDEMNITY, outcome('Upload The Regularisation Certificate', 'regularisation_certificate'), UPDATE_CLIENT],
  title_restriction: [ENQUIRY, outcome('Upload The Certificate Or Consent', 'restriction_complied')],
  survey_defect: [msg('client', 'Ask What The Client Wants To Do', 'Explain the surveyor\'s finding plainly and ask whether the client wants to renegotiate, investigate further, or accept it', 'Your surveyor has reported: {issue}. Please let us know whether you would like to renegotiate, investigate further, or go ahead as things are.'), ENQUIRY, outcome('Record A Price Reduction', 'price_reduced', 'money'), outcome('Client Accepts It', 'accepted_as_is', 'check')],
  deposit_issue: [msg('client', 'Ask The Client', 'Ask the client how much deposit they can put down and when it will be in our account', 'Please confirm how much you can put down as the deposit and when it will reach our client account.'), outcome('Record The Deposit Agreed', 'deposit_agreed', 'money')],
  valuation_issue: [msg('lender', 'Ask The Lender', 'Ask the lender or broker whether they will reconsider the valuation and what the client\'s options are', 'Please confirm whether the valuation can be reconsidered and what the options are.'), outcome('Record A Price Reduction', 'price_reduced', 'money'), outcome('Record A New Lender', 'new_lender', 'money')],
  mortgage_condition_outstanding: [outcome('Record It Satisfied', 'condition_satisfied', 'check'), msg('lender', 'Ask The Lender', 'Ask the lender what they need to treat the condition as satisfied', 'Please let us know what you need to treat this condition as satisfied.')],
  mortgage_offer_outstanding: [outcome('Upload The Offer', 'received'), msg('lender', 'Chase The Lender', 'Ask the lender or broker when the mortgage offer will issue', 'Please confirm when the mortgage offer will issue.'), UPDATE_CLIENT],
  lender_approval: [msg('lender', 'Write To The Lender', 'Report the point to the lender under the Lenders\' Handbook and ask for their instructions', 'We report the following under the Lenders\' Handbook: {issue}. Please confirm your instructions.'), outcome('Upload The Lender\'s Answer', 'lender_confirmed'), outcome('The Lender Declined: Record A New Lender', 'new_lender', 'money'), FATAL],
  transaction_at_risk: [
    msg('seller_solicitor', 'Ask The Other Side Where Their Client Stands', "Ask the other side's solicitor to confirm in writing whether their client is still proceeding, and if so on what timescale", 'We have been told your client may not be proceeding. Please confirm in writing whether they are still proceeding and, if so, on what timescale.'),
    msg('client', 'Update The Client', 'Tell the client what we have been told, that we are confirming it with the other side\'s solicitor today, and that we will come back to them as soon as we hear; ask them not to incur further costs (such as a survey or mortgage fees) until it is clear', 'We have been told the other side may not be proceeding. We are confirming this with their solicitor today and will come back to you as soon as we hear. Please do not incur any further costs until it is clear.'),
    msg('estate_agent', 'Tell The Agent', 'Tell the estate agent what we have been told and ask what they know of the other party\'s position', 'We have been told the other party may not be proceeding. Please let us know what you know of their position.'),
    outcome('They Are Proceeding', 'proceeding_confirmed', 'check'), DATES, NEGOTIATING, FATAL,
  ],
  mortgage_at_risk: [
    msg('lender', 'Ask The Lender Or Broker', 'Ask the lender or broker whether the mortgage offer stands, and if not what is needed to reinstate it', 'Please confirm whether the mortgage offer on this purchase still stands and, if not, what is needed.'),
    msg('client', 'Ask The Client What Has Changed', 'Ask the client what has changed with their mortgage and whether they have another lender or broker in mind', 'We understand there may be a problem with your mortgage. Please let us know what has changed and whether you are looking at another lender.'),
    outcome('The Offer Stands', 'lender_confirmed', 'check'), outcome('Record A New Lender', 'new_lender', 'money'), DATES, FATAL,
  ],
  mortgage_offer_expiring: [
    msg('lender', 'Ask The Lender For An Extension', 'Ask the lender or broker to extend the mortgage offer beyond the expected completion date', 'The mortgage offer expires before the expected completion date. Please extend it.'),
    msg('client', 'Tell The Client', 'Tell the client the offer expires before the expected completion date and that we have asked the lender to extend it', 'Your mortgage offer expires before the expected completion date; we have asked the lender to extend it.'),
    outcome('Record The New Expiry', 'offer_extended', 'calendar'), outcome('Record A New Lender', 'new_lender', 'money'), DATES,
  ],
  mortgage_offer_expired: [
    msg('lender', 'Ask The Lender For An Extension', 'Ask the lender or broker to extend or reissue the expired mortgage offer', 'The mortgage offer has expired. Please extend or reissue it.'),
    msg('client', 'Tell The Client', 'Tell the client the mortgage offer has expired, that we cannot complete on it, and that we have asked the lender to extend or reissue it', 'Your mortgage offer has expired and we cannot complete on it; we have asked the lender to extend or reissue it.'),
    outcome('Upload The Reissued Offer', 'received'), outcome('Record A New Lender', 'new_lender', 'money'), DATES, FATAL,
  ],
  mortgage_offer_expiry_unknown: [
    outcome('Record The Expiry', 'expiry_recorded', 'calendar'),
    msg('lender', 'Ask The Lender For The Expiry', 'Ask the lender or broker for the date the mortgage offer expires', 'Please confirm the date the mortgage offer expires.'),
  ],
  seller_delay: [
    msg('seller_solicitor', 'Ask For Their Timescale', "Ask the other side's solicitor for their client's realistic timescale to exchange and complete", "Please let us know your client's realistic timescale to exchange and complete."),
    UPDATE_CLIENT, DATES,
  ],
  buyer_delay: [
    msg('seller_solicitor', 'Ask For Their Timescale', "Ask the other side's solicitor for their client's realistic timescale to exchange and complete", "Please let us know your client's realistic timescale to exchange and complete."),
    UPDATE_CLIENT, DATES,
  ],
  chain_dependency: [
    msg('seller_solicitor', 'Ask Where The Chain Stands', "Ask the other side's solicitor where the rest of the chain stands and when it will be ready to exchange", 'Please let us know where the rest of the chain stands and when it will be ready to exchange.'),
    outcome('The Chain Is Ready', 'chain_ready', 'check'), UPDATE_CLIENT, DATES, FATAL,
  ],
  completion_failure: [
    msg('seller_solicitor', 'Agree A New Completion Time', "Tell the other side's solicitor completion did not happen as agreed and ask to agree a new completion time", 'Completion has not taken place as agreed. Please contact us to agree a new completion time.'),
    msg('client', 'Tell The Client', 'Tell the client completion has been delayed, why, and what we are doing to agree a new time', 'Completion has been delayed; we are agreeing a new time with the other side and will confirm it to you.'),
    DATES, refer('colp', 'Report To The COLP'),
  ],
  redemption_statement_expired: [
    { id: 'redemption', kind: 'action', label: 'Request A Fresh Statement', icon: 'doc', command: 'request_redemption_statement', log: 'Fresh redemption statement requested' },
    outcome('Upload The Statement', 'received'),
  ],
  lender_funds_delayed: [
    msg('lender', 'Chase The Lender', 'Ask the lender when the mortgage advance will be released', 'Please confirm when the mortgage advance will be released.'),
    outcome('Record The Advance Received', 'received', 'money'), UPDATE_CLIENT, outcome('Completed Late', 'completed_late', 'check'),
  ],
  completion_funds_shortfall: [
    msg('client', 'Ask The Client For The Balance', 'Tell the client the amount still needed to complete and ask them to send it in cleared funds', 'We need the balance of funds to complete. Please send it in cleared funds.'),
    outcome('Record The Money In', 'funds_in_place', 'money'), deadline('Funds Needed By', 3), refer('partner'),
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
    msg('seller_solicitor', 'Ask Who Acts For The Estate', "Ask the other side's solicitor who the personal representatives are, whether the grant has been applied for and when it is expected, and whether the estate will proceed", 'We were sorry to hear of the death of your client. Please confirm who the personal representatives are, when the grant is expected, and whether the estate will proceed on the agreed terms.'),
    msg('client', 'Tell The Client', 'Tell the client the other party has died, that nothing can be signed on their side until the grant of probate is issued, and that we are asking when that will be', 'We are sorry to tell you that the other party to your transaction has died. Nothing can be signed on their side until the grant of probate is issued. We have asked their solicitor when that will be and will tell you as soon as we know.'),
    outcome('Upload The Grant', 'grant_obtained'), deadline('Grant Expected By', 40), DATES, FATAL,
  ],
  capacity_other: [
    msg('seller_solicitor', 'Ask Who Can Sign', "Ask the other side's solicitor who has authority to act for their client (a registered lasting power of attorney or a deputy order), for a certified copy, and when they will be able to sign", 'We understand your client is no longer able to give instructions. Please confirm who has authority to act and send a certified copy of the registered power of attorney or the Court of Protection order.'),
    msg('client', 'Tell The Client', 'Tell the client the other party cannot sign at present, that someone with legal authority must act for them, and that this can take time', 'The other party to your transaction cannot sign for themselves at present, so someone with legal authority must act for them. We have asked their solicitor who that is and how long it will take.'),
    outcome('Upload Their Authority', 'attorney_verified'), deadline('Authority Expected By', 40), DATES, FATAL,
  ],
  insolvent_other: [
    msg('seller_solicitor', 'Ask Who Can Deal With The Property', "Ask whether a trustee in bankruptcy, liquidator or the Crown now has their client's property or contract, and for that person's authority", 'Please confirm whether a trustee in bankruptcy or liquidator now acts for your client, and send evidence of their appointment and authority to proceed.'),
    msg('client', 'Tell The Client', 'Tell the client the other party is insolvent, that we will not exchange or pay any money until we know who can lawfully deal, and not to commit to further costs', 'The other party to your transaction appears to be insolvent. We will not exchange contracts or pay any money until we know who can lawfully deal with the property. Please do not commit to any further costs for now.'),
    outcome('Upload The Clear Search', 'insolvency_cleared'), EVIDENCE('Upload The Trustee Or Liquidator\'s Authority'), refer('partner'), FATAL,
  ],
  insolvent_ours: [
    msg('client', 'Ask For The Trustee\'s Details', 'Ask the client for the bankruptcy order (or the appointment of the liquidator), the trustee or Official Receiver\'s contact details and their reference, and explain we can only act on the trustee\'s instructions', 'We understand a bankruptcy or insolvency order has been made. Please send us the order and the details of your trustee or the Official Receiver. We cannot exchange or pay out any money until we have heard from them.'),
    done('Trustee Or Official Receiver Contacted', 'Who, Their Reference', 'people'),
    outcome('Upload The Clear Search', 'insolvency_cleared'), EVIDENCE('Upload The Trustee\'s Authority'), refer('partner'), FATAL,
  ],
  capacity_lost: [
    outcome('Upload The LPA Or Deputy Order', 'attorney_verified'),
    done('Family Or Attorney Contacted', 'Who, And What They Hold', 'people'),
    deadline('Order Expected By', 60), refer('partner'), TAKE_OVER,
  ],
  capacity_doubt: [
    done('Client Seen On Their Own', 'When, And How They Understood It', 'people'),
    EVIDENCE('Upload The Medical Evidence Of Capacity'),
    outcome('Upload The LPA Or Deputy Order', 'attorney_verified'),
    refer('partner'), TAKE_OVER,
  ],
  donor_died: [
    done('Attorney Told The Power Has Ended', 'Who You Told And When', 'people'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the other side our client has died, that the power of attorney has ended and the personal representatives will act once they have the grant", 'We are sorry to tell you that our client has died. The power of attorney has ended and the personal representatives will act once the grant has been issued. We will let you know the expected timing.'),
    outcome('Upload The Grant', 'grant_obtained'), deadline('Grant Expected By', 40), TAKE_OVER,
  ],
  // We cannot reach our own client: try them, tell the other side only that we await instructions.
  uncontactable: [
    done('Every Number And Address Tried', 'What You Tried And When', 'people'),
    msg('client', 'Write To The Client', 'Ask the client to contact us urgently, say what is waiting on them and what happens if we do not hear by a date', 'We have been trying to reach you about your transaction. We cannot go any further without hearing from you, so please call or reply as soon as you can.'),
    msg('estate_agent', 'Ask The Agent', 'Ask the agent whether they have been in touch with our client and to ask them to call us', 'We have not been able to reach our client. If you are in touch with them, please ask them to call us today.'),
    msg('seller_solicitor', 'Tell The Other Side We Await Instructions', "Tell the other side only that we are awaiting our client's instructions; do not say we cannot reach them", "We are awaiting our client's instructions and will come back to you as soon as we have them."),
    deadline('Hear From Them By', 5), outcome('Client Has Been In Touch', 'proceeding_confirmed', 'check', true), FATAL,
  ],
  // The client's own authority first: what they tell us is confidential until they agree, and we cannot act for the lender if they refuse.
  withhold_from_lender: [
    msg('client', 'Explain We Must Tell The Lender', 'Explain that we also act for the lender and must tell it anything that affects its decision to lend; that we need the client\'s written agreement to do so; and that without it we must stop acting for the lender and may have to stop acting for them', 'We also act for your lender and must tell it anything that could affect its decision to lend. Please confirm in writing that we may do so. If you do not agree, we cannot continue to act for the lender and may not be able to act for you.'),
    done('Client Agrees We Tell The Lender', 'How And When They Agreed', 'check'),
    msg('lender', 'Report It (Once The Client Agrees)', "Report the point to the lender, now the client has agreed, and ask for its instructions", 'We report the following, with our client\'s agreement: {issue}. Please confirm your instructions.'),
    LENDER_OK, refer('colp'), closeCase('conflict', 'Stop Acting'),
  ],
  sanctions_designated: [
    refer('mlro'),
    done('Reported To OFSI', 'Reference And When', 'shield'),
    done('Money Held Frozen', 'Amount And Ledger', 'pause'),
    EVIDENCE('Upload The OFSI Licence Or The Cleared Match'), TAKE_OVER, closeCase('aml', 'Stop Acting'),
  ],
  cash_paid_in: [
    refer('mlro'),
    done('Cash Refused Or Returned To The Payer', 'Amount, To Whom, How', 'money'),
    msg('client', 'Tell The Client We Do Not Take Cash', 'Tell the client the firm does not accept cash and that the money must come by bank transfer from an account in their own name; do not say anything about a report', 'We cannot accept cash. Please send any money by bank transfer from an account in your own name.'),
    EVIDENCE('Upload The Evidence'), closeCase('aml', 'Stop Acting'),
  ],
  instructing_for_client: [
    done('Phoned The Client On A Number We Hold', 'What They Said', 'people'),
    msg('client', 'Ask The Client To Confirm', 'Write to the client at the address we verified: someone else is giving us instructions for them; ask them to confirm in writing what they want and whether that person may speak for them', 'Someone else has been giving us instructions on your behalf. Please confirm in writing what you would like us to do, and whether you would like us to speak to them.'),
    EVIDENCE("Upload The Client's Written Authority"), refer('mlro'), refer('partner'),
  ],
  third_party_payment: [
    msg('client', 'Tell The Client Who We Can Pay', 'Explain we can only pay out what belongs to the transaction, and that the balance goes to the client\'s own account; ask why they want someone else paid', 'We can only make payments that are part of your transaction, and we send any balance to your own bank account. Please tell us why you would like someone else to be paid.'),
    refer('mlro'), EVIDENCE('Upload The Reason And The Approval'),
    outcome('Refused: Paid To The Client Only', 'other', 'stop', true),
  ],
  gift_lost: [
    msg('client', 'Ask How The Gap Will Be Filled', 'Tell the client the gift is no longer coming, how much is now missing, and ask how they will replace it and when; say that new money needs its own evidence', 'The gift towards your purchase is no longer available, so we need to know how the gap will be filled and when. Any new money will need its own evidence of where it came from.'),
    POF,
    msg('lender', 'Tell The Lender', 'Tell the lender the source of the deposit has changed and ask whether the offer stands', "The source of our client's deposit has changed: {issue}. Please confirm whether the offer stands."),
    deadline('Replacement Money By', 10), outcome('Record The Money In', 'funds_in_place', 'money'), refer('partner'),
  ],
  fee_dispute: [
    msg('client', 'Reply About The Bill', 'Acknowledge that the client disputes the bill, say which part is held until it is agreed, and explain how to complain (and the Legal Ombudsman)', 'Thank you for telling us you are unhappy with our bill. We will not take the disputed amount from your money until it is agreed. We will review it and write to you; if you are not satisfied you can use our complaints procedure and then the Legal Ombudsman.'),
    done('Disputed Amount Held Back', 'Amount', 'money'), refer('partner', 'Refer To The Complaints Partner'),
    EVIDENCE('Record What Was Agreed'), deadline('Final Response Due', 40),
  ],
  // ── Selling at auction: our client's pack, and what the hammer binds them to ──
  tax_refund_dates: [
    msg('client', 'Tell The Client The Dates', 'Tell the client in writing exactly when and how they can claim the extra tax back, that the claim is theirs to make after our file is closed, and to put the date in their diary', 'You may be able to claim some of the tax you paid back. {dates} Our file will be closed by then, so please keep this email and put the date in your diary.'),
    outcome('Client Has The Dates', 'other', 'check', true),
  ],
  no_survey: [
    msg('client', 'Advise On Having No Survey', "Tell the client in writing that they have chosen not to have a survey, that a lender's valuation is not one, that the seller need not point out defects, and that anything a survey would have found is theirs to pay for after exchange; they can still book one before exchange", 'You have told us you do not want a survey. Please be aware that a lender\'s valuation is not a survey, that the seller does not have to tell you about defects, and that after exchange any defect is yours to put right. You can still book a survey before we exchange.'),
    outcome('Advised: No Survey', 'accepted_as_is', 'check', true), deadline('Survey Booked For', 5),
  ],
  insurance_terms: [
    msg('client', 'Ask For The Policy To Be Corrected', 'Ask the client (or their broker) to have the buildings insurance corrected: every buyer insured, the lender\'s interest noted, cover starting by completion; and to send the new schedule', 'Your buildings insurance needs a change before we can complete: {issue}. Please ask your insurer to correct it and send us the new schedule.'),
    outcome('Policy Corrected', 'other', 'check', true), deadline('Corrected Schedule By', 3),
  ],
  register_wrong: [
    done('Correction Applied For', 'The HM Land Registry reference', 'doc'),
    msg('lender', 'Tell The Lender', 'Tell the lender what is wrong on the register, whether its charge is affected, and that we have applied to correct it', 'The register was completed with an error: {issue}. We are applying to HM Land Registry to correct it and will send you the corrected copy.'),
    msg('client', 'Tell The Client', 'Tell the client in plain words what is wrong on the register, that they own the home all the same, and that we are having it corrected', 'HM Land Registry has registered your application, but there is a mistake to put right: {issue}. We are having it corrected and will send you the corrected copy.'),
    deadline('Expect The Corrected Register By', 20),
    EVIDENCE('Upload The Corrected Register'),
  ],
  os1_again: [
    done('Fresh Priority Search Made', 'The OS1 result: reference and the day priority ends', 'search'),
    EVIDENCE('Upload The New Search Result'),
  ],
  os1_new_entry: [
    msg('seller_solicitor', 'Ask For It To Be Removed Or Explained', 'Raise the new entry on the register as a requisition on title: what it is, and that it must be removed or dealt with at completion', 'Our priority search shows an entry that was not on the official copies: {issue}. Please explain it and confirm it will be removed or dealt with on or before completion.'),
    msg('lender', 'Report It To The Lender', 'Report the new register entry to the lender, what we have asked the seller to do about it, and ask whether it will still lend', 'Our priority search shows a new entry on the title: {issue}. We have asked the seller to deal with it. Please confirm whether you are content to proceed.'),
    msg('client', 'Tell The Client', 'Tell the client something new has appeared on the title, what it means for completion, and what we have asked for', 'A new entry has appeared on the title since we first checked it: {issue}. We have asked the seller to deal with it and will not complete until it is safe to.'),
    EVIDENCE('Removed Or Explained: Upload The Reply'),
  ],
  charges_uncovered: [
    msg('seller_solicitor', 'Ask For An Undertaking On Each Charge', 'Ask the seller\'s solicitor to undertake to redeem every charge listed, or to hand over the DS1 (or the lender\'s own release) at completion', 'Your replies do not cover every charge on the register: {issue}. Please confirm in writing, charge by charge, that you undertake to redeem it and send us the discharge, or that the release will be handed over at completion.'),
    EVIDENCE('Every Charge Covered: Upload The Reply'),
    refer('partner'),
  ],
  redeem_direct: [
    msg('seller_solicitor', 'Ask The Seller For Their Redemption Statement', 'Ask the seller, who has no solicitor, for their lender\'s redemption statement for the completion date, and explain that their mortgage is paid straight to the lender out of the price. Suggest they take independent legal advice: we act only for the buyer', 'You have no solicitor, so at completion we must pay your mortgage straight to your lender out of the price. Please send us a redemption statement from your lender worked to the completion date. We act only for the buyer, so please take your own legal advice.'),
    msg('lender', 'Tell Our Lender How The Charges Come Off', 'Tell the lender the seller is not represented, so there is no undertaking, and that the redemption money will be paid direct to the seller\'s lender with the discharge obtained before the balance is released', 'The seller has no solicitor, so no undertaking to redeem can be given. We propose to pay the seller\'s lender directly against its redemption statement and obtain the discharge before releasing the balance. Please confirm you agree.'),
    EVIDENCE('Upload The Redemption Statement'),
    outcome('Agreed How It Is Redeemed', 'other', 'check', true),
    refer('partner'),
  ],
  sdlt_amended_up: [
    msg('client', 'Ask The Client For The Extra Tax', 'Ask the client for the extra Stamp Duty and interest now due, say why the return was amended, and by when it is needed', 'Your Stamp Duty return has been amended and more tax is due: {issue}. HMRC charges interest until it is paid, so please let us have the money as soon as you can. We will never send new bank details by email: call us on the number you already have to check them.'),
    deadline('Expect The Money By', 5),
    outcome('Paid To HMRC', 'other', 'check', true),
    refer('partner'),
  ],
  client_away: [
    msg('client', 'Have Them Sign Before They Go', 'Ask the client to sign and return the document before they go away (we hold it undated until they authorise its use), and to tell us how to reach them while away', 'You are away over an important date on your transaction: {issue}. Please sign and return the documents we have sent you before you go. We hold them, undated, until you tell us to use them.'),
    msg('seller_solicitor', 'Propose Another Date', 'Ask the other side to agree a different date because our client is away', 'Our client is away over the proposed date. Please let us know whether your client can agree a different date.'),
    outcome('Signed Before They Left', 'evidence_provided', 'check', true),
    outcome('An Attorney Will Sign', 'other', 'check', true),
  ],
  sdlt_difference: [
    msg('client', 'Explain The Tax Figure', 'Explain to the client why the tax filed differs from the estimate on their completion statement, and what happens to the difference (we return what was overpaid, or need the shortfall now because HMRC charges interest)', 'The Stamp Duty on your return is different from the estimate on your completion statement: {issue}. We will settle the difference with you.'),
    outcome('Settled With The Client', 'other', 'check', true),
  ],
  statement_changed: [
    msg('client', 'Send The New Figure', 'Tell the client the completion statement has changed, the new balance, why, and what they need to do and by when', 'The figure on your completion statement has changed: {issue}. We are sending the new statement with this.'),
    outcome('Client Has The New Figure', 'other', 'check', true),
  ],
  long_completion: [
    LENDER_OK,
    msg('client', 'Confirm The Long Gap With The Client', 'Confirm to the client the completion date, that the contract binds them until then, that the building must stay insured for the whole period, and that they must not change jobs or borrow without telling us', 'Completion is some months after exchange. You are bound by the contract until then, so please keep the building insured and tell us straight away if anything about your mortgage, job or plans changes.'),
    outcome('Everything Lasts Until Completion', 'other', 'check', true), DATES,
  ],
  auction_won: [
    msg('client', 'Tell The Client They Are Bound', 'Tell the client the contract is binding from the hammer, the completion date, that the building is at their risk so insurance is needed today, and what we need from them now (the balance, the mortgage deed, their mortgage offer)', 'Your bid was accepted, so you are now bound to buy. Please insure the building today: it is at your risk from now. We will send you what to sign and the amount to pay before the completion date.'),
    EVIDENCE('Upload The Signed Memorandum'),
    outcome('Insured And On The Timetable', 'evidence_provided', 'check', true),
  ],
  auction_not_sold: [
    msg('client', 'Ask The Client What They Want To Do', 'Ask the client what they want to do now the auction has passed: make or consider an offer, enter another auction, or stop, and what stopping costs', 'The auction has passed without a sale to or by you. Please tell us whether you want to make or consider an offer now, go to another auction, or stop here.'),
    outcome('Going Ahead Another Way', 'proceeding_confirmed', 'check', true), closeCase('other', 'Close The Case: Nothing More To Do'),
  ],
  auction_sale: [
    msg('client', 'Explain The Auction To The Seller', 'Explain that in a traditional auction the sale is binding when the hammer falls and completion is usually 20 working days later; in a modern-method auction the buyer pays a reservation fee for a period in which to exchange, and nobody is bound to the sale until contracts are exchanged; then who pays which fees, and what we need to finish the legal pack before it is published', 'In a traditional auction you are bound to sell when the hammer falls, and completion is usually 20 working days later. In a modern-method auction the buyer pays a reservation fee and the sale is binding only when contracts are exchanged. Before the auction we need to finish the legal pack, so please send us anything we have asked for as soon as you can.'),
    done('Legal Pack Sent To The Auctioneer', 'When', 'doc'),
    EVIDENCE('Upload The Signed Memorandum'), deadline('Completion Due', 20), outcome('Not Sold: The Lot Was Withdrawn Or Missed Its Reserve', 'other', 'stop', true),
  ],
  // Our own client acts as executor, or has adults at home who are not buying, or shows on the K16: ours to ask, whoever we act for.
  executor_client: [
    outcome('Upload The Grant', 'grant_obtained'),
    msg('client', 'Ask The Executors For The Grant', 'Ask the executors when the grant of probate (or letters of administration) is expected and for a copy when it issues', 'Please let us know when you expect the grant of probate (or letters of administration) to issue, and send us a copy as soon as you have it.'),
    deadline('Expected Grant Date', 40), TAKE_OVER,
  ],
  occupier_ours: [
    msg('client', 'Send The Occupier Consent Form', "Tell the client their lender needs every adult who will live there and is not a borrower to sign a consent form putting the lender's rights first, and that they should take independent advice before signing", 'Your lender needs every adult who will live at the property, but is not on the mortgage, to sign a consent form. It puts the lender\'s rights before theirs, so they should take independent legal advice before signing.'),
    done('Occupier Took Independent Advice', 'Who Advised Them And When', 'people'),
    outcome('Upload The Signed Consent', 'consent_obtained'), TELL_LENDER,
  ],
  k16_entry: [
    done('Full Entry Compared With The Client', 'Date Of Birth, Addresses, Occupation', 'search'),
    msg('client', 'Ask The Client To Confirm It Is Not Them', 'Ask the client to confirm in writing whether the bankruptcy entry is theirs, and for their previous names and addresses', 'A routine search has shown a bankruptcy entry in a name like yours. Please confirm in writing whether it is you, and list your previous names and addresses for the last ten years.'),
    outcome('A Different Person: Record The Evidence', 'insolvency_cleared', 'check', true),
    msg('lender', 'Report It To The Lender', 'Report that the bankruptcy search shows an entry that is, or may be, the borrower, and ask for written instructions; do not draw the advance', 'A bankruptcy search against our client shows an entry: {issue}. Please let us have your written instructions. We will not draw the advance until we do.'),
    refer('partner'), FATAL,
  ],
  acting_both_sides: [
    refer('colp', 'Ask The COLP Whether We Can Act'),
    msg('client', "Ask For The Client's Informed Consent", 'Explain the firm is also asked to act for the other party, what that means (separate lawyers in the firm, what we could not tell them, that we must stop if their interests conflict) and ask for their written consent or to choose another firm', 'We have also been asked to act for the other party. We can only do so if you both agree in writing, separate lawyers act for each of you and your interests do not conflict. You are free to use another firm. Please tell us what you would like to do.'),
    outcome("Upload Both Clients' Consents", 'consent_obtained'),
    done('Separate Lawyers And Files Set Up', 'Who Acts For Whom', 'shield'), closeCase('conflict', 'Stop Acting'),
  ],
  // The points the property forms raise, in one letter: of the seller's solicitor when we buy, of our client when we sell.
  forms_points: [
    msg('seller_solicitor', 'Send The Points As Enquiries', "Raise every numbered point from the property forms as an enquiry, each asking for the document or the answer that would settle it, keeping the numbering", 'We have reviewed the property forms and raise the following. Please answer each point and send the documents that support it.\n\n{points}'),
    EVIDENCE('Upload Their Answers'), ENQUIRY,
    msg('client', 'Tell The Client', 'Tell the client in plain words what the seller has disclosed on the forms, what we are asking about, and what could matter to them', 'The seller\'s forms raise some points we are asking about:\n\n{points}\n\nWe will tell you what they say and whether anything affects your decision.'),
    REDUCE, ACCEPTS('Client Advised In Writing'),
  ],
  forms_points_sale: [
    msg('client', 'Ask The Client For The Documents', 'Ask the client for the document or answer behind every numbered point on their property forms, keeping the numbering', 'Thank you for your property forms. The buyer will ask about the following, so please send us what you have on each.\n\n{points}'),
    EVIDENCE('Upload Their Documents'), deadline('Answers Due', 5),
    outcome('Checked: Ready To Send', 'evidence_provided', 'check', true),
  ],
  // ── The deal (record_deal_event) ──
  // Buying a property with a tenant in it: vacant possession on the day, or the tenancy taken over properly.
  sitting_tenant: [
    msg('seller_solicitor', 'Ask Whether It Is Sold With The Tenant', "Ask the seller's solicitor whether the sale is with vacant possession (what notice the tenant was given, and when they leave) or subject to the tenancy (the tenancy, the rent, the deposit protection and the safety certificates)", 'We understand a tenant is in occupation. Please confirm whether the sale is with vacant possession and, if so, what notice has been served and when the tenant will leave; or, if it is subject to the tenancy, send the tenancy agreement, the deposit protection certificate and the gas safety, EPC and electrical certificates.'),
    msg('client', 'Tell The Client', 'Tell the client there is a tenant in the property and what it means for them (vacant possession on the day, or becoming the landlord with the deposit transferred)', 'There is a tenant in the property: {issue}. We are confirming with the seller\'s solicitor whether they will have left by completion or whether you take the property with the tenancy, and will advise you on what that means.'),
    EVIDENCE('Upload The Notice Or The Tenancy'),
    done('Property Checked Empty On The Day', 'Who Checked And When'),
    TELL_LENDER, LENDER_OK,
  ],
  sitting_tenant_sale: [
    msg('client', 'Ask The Client About The Tenancy', 'Ask the client for the tenancy agreement, the deposit protection certificate, the safety certificates, and what notice the tenant has been given (if the sale is with vacant possession)', 'There is a tenant in the property. Please send us the tenancy agreement, the deposit protection certificate and the gas safety, EPC and electrical certificates, and tell us what notice the tenant has been given and when they will leave.'),
    msg('client', 'Explain Selling With The Tenant Gone', 'Explain how vacant possession is obtained from an assured tenant in England since 1 May 2026: section 21 has gone; the sale ground is Ground 1A, with at least four months\' notice that cannot end in the first 12 months of the tenancy, then a court order if the tenant does not go, and a ban on re-letting or marketing to let afterwards; that we should not exchange with vacant possession until the tenant has left; and that selling with the tenant in place is the alternative', 'To sell the property empty, the tenant has to be given the right notice. In England this is now at least four months, it cannot end in the first 12 months of the tenancy, and if the tenant does not leave you need a court order, which takes longer. You also cannot re-let the property for a period afterwards. We advise not exchanging contracts until the tenant has gone. You can instead sell with the tenant in place. Please tell us which you prefer.'),
    done('Notice Served On The Tenant', 'Which Notice, Served When'), deadline('Notice Ends', 85),
    EVIDENCE('Upload The Tenancy And Certificates'),
    msg('seller_solicitor', "Tell The Buyer's Solicitor", "Tell the buyer's solicitor whether the tenant will be gone by completion, or send the tenancy papers if it is sold subject to it", 'We write regarding the tenant in the property. We will confirm the position on vacant possession and send the tenancy papers shortly.'),
  ],
  // A contract race, selling: only with the client's consent, and the same terms to every buyer's solicitor.
  contract_race_sale: [
    msg('client', 'Ask For Consent To Disclose The Race', "Ask the client to confirm in writing that we may tell every buyer's solicitor there is a race and its terms (first to deliver a signed contract and the deposit wins)", 'You have asked us to send contracts to more than one buyer. We can only do this if you agree in writing that we tell every buyer\'s solicitor the terms of the race: the first to deliver a signed contract and the deposit wins. Please confirm you agree.'),
    done("Client's Written Consent Received", 'How And When Given'),
    done("Race Terms Sent To Every Buyer's Solicitor", 'Sent To'),
    outcome('Exchanged With One Buyer: The Others Told', 'other', 'check', true),
    FATAL,
  ],
  contract_race: [
    msg('client', 'Warn The Client About Wasted Costs', 'Tell the client in writing that the seller is dealing with another buyer, that the first to deliver a signed contract and the deposit wins, and that their costs may be wasted; take their instructions', 'The seller is dealing with another buyer as well as you: the first buyer to deliver a signed contract and the deposit wins. If the other buyer wins, the costs you have spent may be wasted. Please let us know whether you want to go ahead, and how quickly you can sign and send the deposit.'),
    msg('seller_solicitor', 'Ask For The Race Terms In Writing', "Ask the seller's solicitor to confirm the terms of the race in writing", 'We understand your client is dealing with more than one buyer. Please confirm the terms of the contract race in writing.'),
    ACCEPTS('Client Instructs Us To Race'),
    FATAL,
  ],
  // A lender that will not use us (we are not on its panel): its own solicitor must be satisfied before it releases the money.
  separate_lender_solicitor: [
    msg('lender', 'Ask Who Acts For You', "Ask the lender which firm acts for it, and send that firm's details to the case", 'We are not on your panel for this loan. Please tell us which firm acts for you so we can send them the title and our report.'),
    done('Title And Undertakings Sent To Their Solicitor', 'Sent To And When'),
    done('Their Requisitions Answered', 'What They Asked'),
    msg('client', 'Tell The Client About The Extra Fee', 'Tell the client the lender is separately represented, that its solicitor charges its own fee, and that it may take longer to release the money', 'Your lender uses its own solicitor for this loan. They will charge their own fee (usually added to your costs) and must be satisfied with the title before the lender releases the money, so we are sending them everything now.'),
    deadline('Funds Released By', 5),
    outcome('Their Solicitor Confirms The Money Will Be Released', 'lender_confirmed', 'check', true),
  ],
  // ── The property (record_property_event) ──
  adverse_possession: [
    msg('client', 'Advise The Client In Writing', 'Advise the client in writing that part of the property is held without title, what the statutory declaration and indemnity do and do not cover, and that the lender may not lend on it', 'Part of the property is held without paper title: {issue}. We will deal with it by a statutory declaration and an indemnity policy; please read our advice on what that does and does not protect, and let us have your instructions.'),
    outcome('Record The Statutory Declaration', 'deed_or_declaration', 'doc', true),
    done('Possessory Application Lodged', 'Reference'),
    INDEMNITY, TELL_LENDER,
  ],
  deeds_lost: [
    msg('seller_solicitor', 'Ask For A Statutory Declaration Of Loss', "Ask the seller's solicitor for a statutory declaration of ownership and of how the deeds were lost, with any copies and the land charges searches", 'The title deeds are lost or incomplete. Please let us have a statutory declaration of ownership and of the loss, any copies of the missing deeds, and clear land charges searches against the past owners.'),
    outcome('Record The Statutory Declaration', 'deed_or_declaration', 'doc', true),
    INDEMNITY, TELL_LENDER,
  ],
  searches_declined: [
    msg('client', 'Advise On The Risks In Writing', 'Advise the client in writing what searches would show (roads, planning, drainage, contamination, flooding) and what they risk by not having them', 'You have told us you do not want searches. Searches show whether the road is adopted, planning history and proposals, drainage, contamination and flood risk; without them you buy without knowing these. Please confirm in writing that you understand this and still do not want them.'),
    ACCEPTS('Client Declines Searches In Writing'),
    outcome('Record A No-Search Indemnity', 'indemnity_policy', 'shield', true),
    TELL_LENDER,
  ],
  landlord_missing: [
    done('Tracing Search Made', 'Who Was Searched And The Result', 'search'),
    msg('client', 'Advise The Client', 'Advise the client that the landlord cannot be found, what that means for consents, the lease and service charges, and the routes: a missing-landlord indemnity policy, or a vesting order to acquire the freehold or extend the lease (LRHUDA 1993 s.50)', 'The landlord of the flat cannot be traced: {issue}. That affects consents under the lease, its repair and any lease extension. We will advise you on the options, an indemnity policy or a court order.'),
    refer('partner', 'Refer To A Partner (Vesting Order Route)'),
    INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  spray_foam: [
    msg('seller_solicitor', 'Ask For The Installation Details', "Ask the seller's solicitor what foam was used (open or closed cell), when and by whom it was installed, any certificate, and whether it can be removed", 'The roof has spray foam insulation. Please let us know what type was used, who installed it and when, and any certificate or guarantee; and whether your client will remove it before exchange.'),
    msg('client', 'Tell The Client', 'Tell the client many lenders will not lend on a roof with spray foam, and that it may affect resale and insurance', 'The roof has spray foam insulation: {issue}. Many lenders will not lend against it and it can affect resale and insurance. We are getting the details and will advise you.'),
    SPECIALIST, outcome('Foam Removed Before Exchange', 'works_before_exchange', 'check', true), REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  non_standard_construction: [
    msg('seller_solicitor', 'Ask How It Is Built', "Ask the seller's solicitor for the construction type (concrete, steel or timber frame, RAAC) and any repair certificate or structural report", 'The property may be of non-standard construction. Please confirm how it is built and let us have any repair certificate (such as a PRC certificate) or structural engineer\'s report.'),
    msg('client', 'Tell The Client', 'Tell the client the construction may limit lenders and resale, and that a structural report is advisable', 'The property may be of non-standard construction: {issue}. That can limit which lenders will lend on it and its resale. We advise a structural engineer\'s report.'),
    SPECIALIST, REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  // ── After completion ──
  ap1_cancelled: [
    done('Fresh Priority Search Made', 'Reference And When Priority Ends', 'search'),
    done('Application Lodged Again', 'Reference'),
    deadline('Lodge Again By', 2),
    refer('partner'),
    TELL_LENDER,
    EVIDENCE('Upload The Completed Registration'),
  ],
  // ── Readings (findings.ts), acting for the buyer ──
  occupancy_tie: [
    msg('client', 'Ask Whether The Client Qualifies', 'Tell the client the planning permission limits who may live there, and ask them to confirm in writing how they meet it (work in agriculture or forestry, or the local connection)', 'The planning permission for the property limits who may live there: {issue}. Please tell us how you meet the condition (your work, or your connection to the area), as you must meet it to live there and most lenders will ask.'),
    ENQUIRY,
    EVIDENCE('Upload The Condition And The Evidence The Client Qualifies'),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), REDUCE, ACCEPTS(),
  ],
  planning_designation: [
    msg('client', 'Tell The Client What It Limits', 'Tell the client which works need consent because of the designation, before they plan any', 'The search shows {issue}. Works that are usually allowed may need consent here, so please speak to us or the council before planning any changes to the property.'),
    ENQUIRY,
    ACCEPTS('Client Told In Writing'),
  ],
  ground_rent_2022: [
    ENQUIRY,
    msg('client', 'Advise The Client', 'Tell the client the rent cannot lawfully be charged on a lease granted after 30 June 2022, unless an exception applies, and what we are asking for', 'The lease charges a ground rent although it was granted after 30 June 2022, when new long leases were limited to a peppercorn: {issue}. Unless an exception applies, the rent cannot be charged. We are asking the seller\'s solicitor to put it right.'),
    outcome('Deed Of Variation To A Peppercorn', 'deed_of_variation', 'doc', true),
    outcome('An Exception Applies: Recorded', 'other', 'check', true),
    TELL_LENDER,
  ],
  first_refusal: [
    msg('seller_solicitor', 'Ask For The Section 5 Notices', "Ask the seller's solicitor for the s.5 offer notices, proof they were served on every qualifying tenant, and confirmation the periods ran out with no acceptance", 'The freehold includes flats let on long leases. Please send copies of the notices served under section 5 of the Landlord and Tenant Act 1987, evidence of service on every qualifying tenant, and confirm the acceptance periods have expired without acceptance.'),
    EVIDENCE('Upload The Notices And Proof Of Service'),
    refer('partner'),
    ACCEPTS(),
  ],
  rights_of_light: [
    ENQUIRY,
    msg('client', 'Advise The Client', 'Tell the client a neighbour may have a right of light that limits building on the property, or that their own light may be blocked, and the routes (a deed of release, insurance, or specialist advice)', 'There is a question about rights of light: {issue}. It can limit what may be built, and claims are expensive. We will advise you on the routes, including insurance.'),
    EVIDENCE('Upload The Rights Of Light Report'), INDEMNITY, ACCEPTS(),
  ],
  listed_building: [
    ENQUIRY,
    EVIDENCE('Upload The Listed Building Consents'),
    msg('client', 'Advise On Listed Status', 'Advise the client that works without listed building consent are a criminal offence with no time limit, that an indemnity does not cover them, and that future works need consent', 'The property is listed: {issue}. Any alteration made without listed building consent is a criminal offence with no time limit, and an indemnity policy will not cover it, so we are checking every alteration the seller has made. Any works you plan will need consent too.'),
    refer('partner'), TELL_LENDER, ACCEPTS(),
  ],
  private_drainage: [
    ENQUIRY,
    EVIDENCE('Upload The Installation And Emptying Records'),
    SPECIALIST, REDUCE, TELL_LENDER, ACCEPTS(),
  ],
  rentcharge: [
    ENQUIRY,
    EVIDENCE('Upload The Last Receipt'),
    outcome('Deed Of Variation Excluding s.121 Recorded', 'evidence_provided', 'doc', true),
    INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  estate_charge: [
    ENQUIRY,
    EVIDENCE('Upload The Management Company Pack'),
    msg('client', 'Tell The Client What Is Payable', 'Tell the client what the estate charge is, how much, to whom, and that they sign a deed of covenant to the company', 'The property pays an estate charge: {issue}. We will tell you what it is and how much; you sign a deed of covenant to the management company on completion.'),
    TELL_LENDER, ACCEPTS(),
  ],
  possessory_title: [
    msg('seller_solicitor', 'Ask Why The Title Is Not Absolute', "Ask the seller's solicitor why the title is not absolute, for any evidence that would support an upgrade, and whether the seller will pay for an indemnity", 'The title is not absolute. Please let us know why, whether an application to upgrade it can be made, and whether your client will provide a defective title indemnity policy.'),
    INDEMNITY, done('Upgrade Application Lodged', 'Reference'), TELL_LENDER, ACCEPTS(),
  ],
  // ── The register (findings.ts titleFindings): buying, and the same entry selling (`_sale`) ──
  caution: [
    msg('seller_solicitor', 'Ask For The Caution To Be Withdrawn', "Ask the seller's solicitor who lodged the caution or inhibition, what it protects, and for its withdrawal (form WCT) or a court order before exchange", 'The register shows a caution or inhibition: {issue}. Please tell us who lodged it and why, and let us have its withdrawal (form WCT), or the court order removing an inhibition, before exchange.'),
    done('Cancellation Applied For (CCT / CCD)', 'Reference And The Date The Objection Period Ends', 'doc'),
    outcome('Withdrawn Or Cancelled', 'restriction_complied', 'check', true),
    refer('partner'), FATAL,
  ],
  caution_sale: [
    msg('client', 'Ask The Client About The Entry', 'Ask the client who lodged the caution or inhibition and why', 'The register of your property shows a caution or inhibition: {issue}. Please tell us anything you know about who lodged it and why; it must be removed before the sale.'),
    done('Withdrawal Asked For From The Cautioner', 'Who And When'),
    done('Cancellation Applied For (CCT / CCD)', 'Reference And The Date The Objection Period Ends', 'doc'),
    outcome('Withdrawn Or Cancelled', 'restriction_complied', 'check', true),
  ],
  charging_order: [
    msg('seller_solicitor', 'Ask For The Creditor\'s Figure And Undertaking', "Ask the seller's solicitor for the charging order creditor's redemption figure and their undertaking to pay it from the proceeds on completion", 'The register shows a charging order restriction: {issue}. Please let us have the creditor\'s redemption figure and your undertaking to pay it on completion and to apply to remove the restriction.'),
    outcome('Undertaking To Pay It Received', 'restriction_complied', 'check', true),
    TELL_LENDER, FATAL,
  ],
  charging_order_sale: [
    msg('client', 'Tell The Client It Is Paid From The Sale', 'Tell the client the charging order is paid from the proceeds and ask for the creditor\'s details', 'There is a charging order on your property: {issue}. It will be paid from the sale money on completion. Please send us the creditor\'s details and any correspondence.'),
    done('Redemption Figure Asked For', 'Creditor And Reference', 'money'),
    outcome('Figure Received And Undertaking Given', 'restriction_complied', 'check', true),
  ],
  form_ll: [
    msg('seller_solicitor', 'Ask Them To Confirm The Certificate', "Ask the seller's solicitor to confirm they will give the conveyancer's certificate the restriction needs, on completion", 'The register has a restriction requiring a conveyancer\'s certificate that the person signing the transfer is the owner. Please confirm you will provide it on completion.'),
    outcome('They Confirm They Will Certify', 'restriction_complied', 'check', true),
  ],
  form_ll_sale: [
    done('Owner Identified To The Restriction Standard', 'How (Seen In Person, Certified ID)', 'people'),
    outcome('Certificate Ready For Completion', 'restriction_complied', 'check', true),
  ],
  form_a_sale: [
    msg('client', 'Ask For A Second Trustee', 'Explain that the money must be paid to two trustees, and ask who will be appointed (a family member or the firm) and for the death certificate if the co-owner died', 'Because of the way the property is held, the sale money must be paid to two trustees. Please tell us who you would like to act as a second trustee alongside you (often a family member), and send the death certificate if your co-owner has died.'),
    outcome('Record The Deed Appointing The Second Trustee', 'deed_or_declaration', 'doc', true),
    msg('seller_solicitor', "Tell The Buyer's Solicitor", "Tell the buyer's solicitor a second trustee is being appointed and will sign the transfer", 'A second trustee is being appointed and will sign the transfer with our client.'),
  ],
  home_rights: [
    msg('seller_solicitor', 'Ask For The Release', "Ask the seller's solicitor for the spouse's signed release of home rights (with form HR4) before exchange, or the decree absolute or death certificate that ends them", 'The register shows a home rights notice: {issue}. Please let us have the signed release with form HR4 before exchange, or evidence the rights have ended.'),
    EVIDENCE('Upload The Release And HR4'),
    done('Occupier Waiver Signed', 'Who Signed'),
  ],
  home_rights_sale: [
    msg('client', 'Ask For The Spouse\'s Release', 'Explain the spouse or civil partner must release their home rights, and that they need separate advice', 'Your spouse or civil partner has registered home rights over the property. Before exchange they must sign a release; they should take their own legal advice first.'),
    EVIDENCE('Upload The Signed Release And HR4'),
  ],
  unilateral_notice: [
    msg('seller_solicitor', 'Ask What It Protects', "Ask the seller's solicitor what the unilateral notice protects and for its removal (UN2 by the beneficiary, or a UN4 application to cancel) before exchange", 'The register shows a unilateral notice: {issue}. Please tell us what it protects and let us have its removal before exchange.'),
    outcome('Removed Or Shown Not To Bind', 'evidence_provided', 'check', true),
    refer('partner'), INDEMNITY,
  ],
  court_order: [
    msg('seller_solicitor', 'Ask For The Order And Its Terms', "Ask the seller's solicitor for a copy of the order or claim, and the written consent of whoever registered it, before anything else", 'The register shows a court order or pending action: {issue}. Please send a copy of the order or claim and the written consent of the party who registered it to this sale. We cannot exchange until it is dealt with.'),
    refer('partner'),
    outcome('Consent Given Or Order Discharged', 'consent_obtained', 'doc', true),
    FATAL,
  ],
  restriction_consent: [
    msg('seller_solicitor', 'Ask For The Certificate Or Consent', "Ask the seller's solicitor who gives the certificate or consent the restriction needs, its fee and any deed of covenant, and check the company named still exists", 'The register has a restriction needing a certificate or consent: {issue}. Please confirm who will provide it, its fee, and whether a deed of covenant or a membership transfer is needed, and let us have it for completion.'),
    done('Company Checked At Companies House', 'Active, Or Dissolved (Then Restore Or Apply To Disapply On RX2)', 'search'),
    outcome('Certificate Or Consent Received', 'consent_obtained', 'check', true),
  ],
  restriction_consent_sale: [
    done('Certificate Or Consent Asked For', 'From Whom, The Fee', 'doc'),
    msg('client', 'Tell The Client About The Fee', 'Tell the client a certificate or consent is needed for the sale and what it costs', 'Your title has a restriction that needs a certificate or consent for the sale: {issue}. We have asked for it; its fee is paid from the sale.'),
    outcome('Certificate Or Consent Received', 'consent_obtained', 'check', true),
  ],
  option_preemption: [
    msg('seller_solicitor', 'Ask For The Release Or The Notice', "Ask the seller's solicitor for the release of the option or pre-emption, or the notice served under it with proof the period ran out unaccepted; check an option from before 6 April 2010 has not lapsed after 21 years", 'The register protects an option or right of pre-emption: {issue}. Please let us have its release, or the notice served under it and evidence the period has expired without acceptance.'),
    outcome('Released Or Expired', 'evidence_provided', 'check', true),
    TELL_LENDER,
  ],
  s157_resale: [
    msg('seller_solicitor', 'Ask For The Council\'s Consent Or Certificate', "Ask the seller's solicitor for the council's consent, or evidence the buyer has lived or worked in the area for three years: a sale in breach of a s.157 covenant is void", 'The title has a Housing Act 1985 s.157 resale covenant: {issue}. A sale in breach is void. Please let us have the council\'s consent, or confirm what the council requires to show our client qualifies.'),
    msg('client', 'Ask The Client For Their Local Connection', 'Ask the client for proof they have lived or worked in the designated area for the last three years', 'The property can only be sold to someone who has lived or worked in the area for the last three years. Please send us evidence of this (council tax bills, payslips or an employer\'s letter).'),
    EVIDENCE("Upload The Council's Consent"),
    TELL_LENDER,
  ],
  overage: [
    msg('seller_solicitor', 'Ask Whether This Sale Triggers It', "Ask the seller's solicitor to confirm whether this sale triggers the overage, what is payable, and whether a deed of covenant with the overage owner is needed", 'The title has an overage or clawback provision: {issue}. Please confirm whether this sale triggers any payment, and whether a deed of covenant with the overage owner is required.'),
    EVIDENCE('Upload The Certificate Or Deed Of Covenant'),
    msg('client', 'Tell The Client What It Means', 'Tell the client a future sale or planning permission may trigger a payment to someone else', 'The property is subject to overage: {issue}. A later planning permission or sale may mean a payment to the overage owner. We will explain what triggers it.'),
    TELL_LENDER,
  ],
  chancel: [
    msg('client', 'Advise On The Liability', 'Advise the client what chancel repair liability is, that a registered notice binds them, and the likely size; never contact the parish council ourselves first (it makes the risk known and uninsurable)', 'The property is recorded as liable to contribute to the repair of the parish church chancel: {issue}. We will advise you on what this may cost and the options.'),
    INDEMNITY, TELL_LENDER, ACCEPTS(),
  ],
  mines_minerals: [
    msg('client', 'Tell The Client', 'Tell the client someone else owns the mines and minerals (or has manorial rights) and whether they can work them from the surface', 'The title shows the mines and minerals under the property, or manorial rights, belong to someone else: {issue}. We will tell you whether they can be worked from the surface and whether insurance is worth having.'),
    INDEMNITY, ACCEPTS('Client Told'),
  ],
  positive_covenant: [
    msg('seller_solicitor', 'Ask About The Covenant Chain', "Ask the seller's solicitor whether the seller gave an indemnity covenant, whether a deed of covenant with the estate or management company is needed, its fee, and whether any charges are in arrears", 'The title has positive covenants: {issue}. Please confirm whether a deed of covenant is required, its fee, and that there are no arrears.'),
    msg('client', 'Tell The Client What They Must Do', 'Tell the client the covenants they take on (to maintain, contribute) and what they cost', 'The property comes with obligations to maintain or contribute: {issue}. We will explain what they are and what they cost.'),
    ACCEPTS(),
  ],
  common_land: [
    ENQUIRY,
    EVIDENCE('Upload The Commons Register Entry Against The Plan'),
    msg('client', 'Advise The Client', 'Advise the client what is registered, that it cannot be built on or fenced, and the access position', 'The search shows common land or a village green near or on the property: {issue}. It cannot be built on or fenced, and driving over it may need a right. We will advise you before exchange.'),
    refer('partner'), TELL_LENDER, FATAL,
  ],
  right_of_way: [
    ENQUIRY,
    msg('client', 'Tell The Client', 'Tell the client a public path crosses or adjoins the land, that it must be kept open, and that moving it needs a diversion order', 'A public right of way crosses or runs beside the property: {issue}. It must be kept open, and moving it needs a council order.'),
    ACCEPTS(),
  ],
  coastal_erosion: [
    ENQUIRY,
    msg('client', 'Advise The Client', 'Advise the client on the erosion risk, the shoreline policy, the expected life of the property, and that insurance will not cover it', 'The property is at risk of coastal erosion: {issue}. Insurance does not cover erosion and lenders may not lend. Please read our advice before deciding to go ahead.'),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), ACCEPTS(), FATAL,
  ],
  compulsory_purchase: [
    ENQUIRY,
    msg('client', 'Advise The Client', 'Advise the client on the scheme, the compensation they would get, and blight notices', 'The search shows a compulsory purchase or scheme affecting the property: {issue}. We will advise you on its extent, timing and compensation before you decide.'),
    refer('partner'), TELL_LENDER, ACCEPTS(), FATAL,
  ],
  // ── Leases (findings.ts leaseFindings, record_property_event) ──
  event_fee: [
    msg('seller_solicitor', 'Ask What The Fee Would Be', "Ask the seller's solicitor how the fee is worked out, what it would be on this sale and on a resale, who pays it, and whether the landlord gave the CMA undertakings", 'The lease charges a fee on resale or subletting: {issue}. Please tell us how it is calculated, what is payable on this sale and who pays it, and whether the landlord has given the CMA undertakings.'),
    msg('client', 'Advise The Client And Their Family', 'Advise the client in writing what the fee will cost them (or their estate) on a resale, with a worked figure', 'The lease charges a fee when the flat is sold or let: {issue}. We will set out what it is likely to cost on a resale so you (and your family) can decide.'),
    ACCEPTS(),
  ],
  reversionary_lease: [
    msg('seller_solicitor', 'Ask About The Term Dates', "Ask the seller's solicitor to confirm the grant date and the term start, and how a lease taking effect more than 21 years later can be valid", 'The lease appears to take effect more than 21 years after it was granted, which would make it void. Please confirm the dates and how the lease is valid.'),
    refer('partner'), outcome('Deed Of Rectification Or New Lease', 'deed_of_variation', 'doc', true), FATAL,
  ],
  lease_extension_notice: [
    msg('seller_solicitor', 'Ask For The Notice And Counter-Notice', "Ask the seller's solicitor for the s.42 notice, the landlord's counter-notice, the deposit paid, and the draft assignment of the benefit of the notice for the contract", 'Please send the section 42 notice, the counter-notice, confirmation of the deposit paid, and the draft deed assigning the benefit of the notice so it can be completed with the transfer.'),
    deadline('Tribunal Application Due (6 Months From The Counter-Notice)', 20),
    done('Assignment Of The Notice Completed With The Transfer', 'Date'),
    outcome('Record The Lease Extended', 'lease_extended', 'doc', true),
    TELL_LENDER,
  ],
  freeholder_dissolved: [
    done('Checked At Companies House', 'Dissolved On, Company Number', 'search'),
    msg('seller_solicitor', 'Ask How The Freehold Will Be Sorted', "Ask the seller's solicitor whether the company will be restored, the freehold bought from the Crown (form BVC4), or a vesting order sought; who gives consents and insures meanwhile", 'The freeholder (or management company) has been dissolved, so its property has passed to the Crown. Please tell us whether it will be restored, the freehold bought back from the Crown, or a court order sought, and who insures the building meanwhile.'),
    refer('partner'), INDEMNITY, TELL_LENDER, LENDER_OK,
  ],
  lease_breach: [
    msg('seller_solicitor', 'Ask For The Breach To Be Settled', "Ask the seller's solicitor for the landlord's notice, what the breach is, and the landlord's written confirmation it is remedied or waived before exchange", 'The landlord says there is a breach of the lease: {issue}. Please let us have the landlord\'s written confirmation that it is remedied, or a licence or waiver, before exchange.'),
    outcome('Landlord Confirms It Is Settled', 'other', 'check', true), INDEMNITY, TELL_LENDER,
  ],
  enfranchisement_in_progress: [
    msg('seller_solicitor', 'Ask Where The Claim Stands', "Ask the seller's solicitor for the initial notice, the participation agreement, what the client must contribute, and the election the buyer must make within 14 days of completion to take part", 'Please send the collective enfranchisement initial notice and participation agreement, the contributions due, and confirm how the buyer elects to participate (within 14 days of the assignment).'),
    deadline('Buyer Elects To Participate By (14 Days From Completion)', 10),
    msg('client', 'Advise The Client', 'Advise the client on joining the purchase of the freehold, its cost, and that buying the freehold collectively ends the building safety cost protections', 'The flat owners are buying the freehold together. We will advise you on whether to join, what it costs, and the effect on building safety cost protections.'),
    ACCEPTS(),
  ],
  lease_plan_mismatch: [
    msg('seller_solicitor', 'Ask For A Deed Of Rectification', "Ask the seller's solicitor for a deed of rectification with a corrected plan, signed by the landlord (and its lender), registered before or with our transfer", 'The lease plan does not match the flat as it is: {issue}. Please let us have a deed of rectification with a corrected plan, signed by the landlord, before exchange.'),
    outcome('Deed Of Rectification Recorded', 'deed_of_variation', 'doc', true), INDEMNITY, TELL_LENDER,
  ],
  // ── Shapes from the leasehold research ──
  'shape:park_home': [
    msg('seller_solicitor', 'Ask For The Sale Forms', "Ask for the buyer's information form, the written statement (the pitch agreement) with the date it was made or last assigned, the pitch fee, and, only if it has not been assigned since the 2013 rules (2014 in Wales), the notice of proposed sale", 'Please send the buyer\'s information form, the written statement showing when the agreement was made or last assigned, and the current pitch fee. If the agreement is an older one that has not been assigned since the 2013 rules (2014 in Wales), please also send the notice of proposed sale given to the site owner.'),
    deadline('Older Agreement Only: Site Owner\'s 21 Days To Object End', 15),
    done('Agreement Assigned', 'Date, And The Form Used', 'doc'),
    done('Commission Paid To The Site Owner', 'Amount (Up To 10%), Date And Reference', 'money'),
    deadline('Notice Of Assignment To The Site Owner By (7 Days After Completion)', 5),
    done('Notice Of Assignment Given', 'Date, How, And The Site Owner\'s Receipt', 'check'),
    msg('client', 'Advise The Client', 'Advise the client a park home is a chattel on a pitch, not land: no mortgage in the usual way, 10% commission to the site owner on sale, pitch fees rise yearly', 'A park home is not bought like a house: you buy the home and the right to keep it on the pitch. The site owner takes a commission (up to 10%) when it is sold, and the pitch fee rises each year.'),
    ACCEPTS(),
  ],
  'shape:discount_sale': [
    msg('client', 'Ask For The Eligibility Certificate', 'Ask the client for the council\'s eligibility certificate (local connection, first-time buyer, income cap) and explain the discount stays with the home for ever', 'This is a discounted home (First Homes or discount market sale). Please send the council\'s eligibility certificate. The discount stays with the property, so you must sell at the same discount later.'),
    EVIDENCE('Upload The Eligibility Certificate And s.106 Terms'),
    TELL_LENDER,
  ],
  'shape:retirement': [
    msg('seller_solicitor', 'Ask For The Age Rule And Fees', "Ask for the age and occupation rules, the event or exit fees, the service charge including the warden or care element, and any rules on who may buy", 'Please confirm the age and occupation restrictions, any event or exit fees payable on resale, and the service charge including any care or warden element.'),
    msg('client', 'Advise The Client And Their Family', 'Advise the client and family in writing about the age rule, resale (slow and to a limited market), event fees and service charges', 'Retirement homes have rules on who may live there and buy them, and usually fees when they are sold. We will set these out in writing for you and your family.'),
    ACCEPTS(),
  ],
  // ── Building safety (Building Safety Act 2022), each case its own steps ──
  bsa_non_qualifying: [
    msg('seller_solicitor', 'Ask For The Certificates And Remediation Position', "Ask for the leaseholder deed of certificate and the landlord's certificate, why the lease is not qualifying (granted after 14 February 2022 without replacing an older lease, or the owner then had more than three UK homes), the building's defects, the works planned and who is paying", 'We understand the lease may not be a qualifying lease under the Building Safety Act: {issue}. Please send the leaseholder deed of certificate, the landlord\'s certificate, the latest fire risk appraisal or EWS1, and details of any remediation works, their cost and how they are funded.'),
    msg('client', 'Advise On Uncapped Costs', 'Advise the client in writing that the leaseholder protections do not apply, so remediation costs (including cladding, in some cases) may be charged to them without a cap, and the options: price, a retention, a seller covenant, or not proceeding', 'The flat does not have the Building Safety Act protections, so you could be asked to pay remediation costs without a cap: {issue}. Please read our advice before deciding whether to go ahead and on what terms.'),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), ACCEPTS(), FATAL,
  ],
  bsa_landlord_certificate: [
    msg('seller_solicitor', "Chase The Landlord's Certificate", "Ask the seller's solicitor to chase the landlord's certificate (due within 4 weeks of the deed of certificate) and to send it, with its supporting reports, before exchange", 'We still need the landlord\'s certificate under the Building Safety Act, which the landlord must give within four weeks of the leaseholder\'s deed of certificate. Please chase it and send it with the supporting reports.'),
    deadline("Landlord's Certificate Due", 20),
    EVIDENCE("Upload The Landlord's Certificate"),
    TELL_LENDER,
  ],
  bsa_remediation: [
    msg('seller_solicitor', 'Ask For The Remediation Picture', "Ask for the remediation order, contribution order or scheme (Building Safety Fund, Cladding Safety Scheme, developer contract), the stage reached, what is not covered, interim costs like a waking watch, and who keeps any refunds", 'Please tell us the remediation position for the building: any remediation or contribution order, the funding scheme and its stage, what is not covered, any interim measures and their cost, and who will receive any refunds.'),
    msg('client', 'Advise The Client', 'Advise the client on the works, the disruption, what they may still pay (non-cladding defects within the cap, interim measures) and the timetable', 'The building is being remediated: {issue}. We will advise you on the works, the timetable and anything you may still be asked to pay.'),
    EVIDENCE('Upload The Scheme Or Order And Its Stage'),
    outcome('Record A Retention', 'evidence_provided', 'money', true),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true),
  ],
  bsa_higher_risk: [
    done('Building Safety Regulator Register Checked', 'Registered? Accountable Person', 'search'),
    msg('seller_solicitor', 'Ask For Registration And Certificates', "Ask for the building's registration with the Building Safety Regulator, the accountable person, any building assessment certificate, and (a new build) the completion certificate before anyone may move in", 'The building is 18 m or 7 storeys or more. Please confirm its registration with the Building Safety Regulator, the accountable person, and any building assessment certificate; for a new build, the completion certificate (occupation before it is an offence).'),
    EVIDENCE('Upload The Registration Or Completion Certificate'),
    TELL_LENDER, FATAL,
  ],
  ews1: [
    msg('seller_solicitor', 'Ask For The EWS1 Or Fire Risk Appraisal', "Ask for a current EWS1 (5 years' validity) by a qualified signatory, or a PAS 9980 fire risk appraisal summary where the lender accepts one", 'The lender needs evidence about the external walls. Please send a current EWS1 form (signed by a qualified assessor, within 5 years), or a PAS 9980 fire risk appraisal summary.'),
    EVIDENCE('Upload The EWS1 Or Appraisal'),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true),
  ],
  // ── Construction and the ground (record_property_event, findings.ts) ──
  raac_hac: [
    msg('seller_solicitor', 'Ask For The Structural Report', "Ask for any structural engineer's survey of the RAAC or high alumina cement, its condition category, and remediation done or planned", 'The property may contain RAAC or high alumina cement: {issue}. Please send any structural engineer\'s report and details of any remediation.'),
    SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS(), FATAL,
  ],
  mundic: [
    done('Mundic Screening Ordered (RICS Stage 1)', 'Reference', 'search'),
    SPECIALIST,
    msg('client', 'Advise The Client', 'Advise the client on the mundic classification: Class A is lendable, Class B usually is not', 'The property is in an area where mundic (concrete made with mine waste) is found: {issue}. A test classifies it; most lenders lend only on Class A.'),
    TELL_LENDER, REDUCE, ACCEPTS(), FATAL,
  ],
  knotweed: [
    msg('seller_solicitor', 'Ask For The Management Plan', "Ask for the specialist's survey, the RICS category, the management plan and its insurance-backed guarantee, and whether it transfers", 'The property has (or had) Japanese knotweed: {issue}. Please send the specialist\'s survey and management plan, its insurance-backed guarantee, and confirm it transfers to the buyer.'),
    SPECIALIST, TELL_LENDER, outcome('Record A Retention For Treatment', 'retention_agreed', 'money', true), REDUCE, ACCEPTS(),
  ],
  subsidence: [
    msg('seller_solicitor', 'Ask For The Claim File', "Ask for the insurance claim history, the certificate of structural adequacy, monitoring results, and whether the insurer will continue cover", 'The property has a history of subsidence or heave: {issue}. Please send the claim file, the certificate of structural adequacy, and any monitoring results.'),
    done('Buildings Insurance Quote Obtained', 'Insurer And Terms', 'shield'),
    SPECIALIST, TELL_LENDER, REDUCE, ACCEPTS(),
  ],
  green_deal: [
    msg('seller_solicitor', 'Ask For The Green Deal Plan', "Ask for the Green Deal plan, its balance and repayments; the buyer must acknowledge it in the contract (the debt stays with the meter)", 'The property has a Green Deal plan: {issue}. Please send the plan, its balance and repayments. The contract must contain the buyer\'s acknowledgement.'),
    msg('client', 'Tell The Client', 'Tell the client the Green Deal charge is paid through the electricity bill and stays with the property', 'The property has a Green Deal plan, repaid through the electricity bill: {issue}. It stays with the property, so you take it on.'),
    TELL_LENDER, outcome('Redeemed By The Seller', 'price_reduced', 'money', true), ACCEPTS(),
  ],
  failed_insulation: [
    msg('seller_solicitor', 'Ask For The Guarantee', "Ask for the cavity or external wall insulation guarantee (CIGA or SWIGA), the installer, and any damp or claim history", 'The property has retrofitted cavity or external wall insulation: {issue}. Please send the guarantee, the installer\'s details and any history of damp or claims.'),
    SPECIALIST, REDUCE, ACCEPTS(),
  ],
  oil_tank: [
    msg('seller_solicitor', 'Ask For The Tank Details', "Ask for the oil tank's installation certificate (OFTEC), age, bunding and any leak history", 'The property is heated by oil. Please send the tank\'s installation certificate, its age, whether it is bunded, and any history of leaks.'),
    EVIDENCE('Upload The Tank Certificate'), outcome('Record A Retention Or Price Change', 'price_reduced', 'money', true), ACCEPTS(),
  ],
  septic_discharge: [
    msg('seller_solicitor', 'Ask Who Replaces It', "A septic tank discharging to a watercourse breaks the General Binding Rules and must be replaced or upgraded: ask who will do it before completion, or agree a price reduction or retention", 'The septic tank discharges to surface water, which is no longer allowed. Please confirm whether your client will replace or upgrade it before completion, or propose a price reduction.'),
    SPECIALIST, outcome('Replaced Before Completion', 'evidence_provided', 'check', true), REDUCE, TELL_LENDER,
  ],
  mining: [
    done('Mining Report Ordered (CON29M)', 'Reference', 'search'),
    msg('client', 'Advise The Client', 'Advise the client on the mining report: mine entries within 20 m, past subsidence claims, and the right to claim for coal-mining subsidence damage', 'The property is in a mining area: {issue}. We will advise you on the report and any ground stability work recommended.'),
    SPECIALIST, TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), ACCEPTS(),
  ],
  contaminated_land: [
    msg('client', 'Advise On Liability', 'Advise the client that an owner can become liable to clean up contaminated land, and on the consultant\'s report', 'The search shows possible contamination: {issue}. An owner can be made to pay for clean-up, so we recommend the environmental consultant\'s report before you exchange.'),
    SPECIALIST, TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), REDUCE, ACCEPTS(), FATAL,
  ],
  flood_risk: [
    done('Buildings Insurance Quote Obtained', 'Insurer, Premium And Excess', 'shield'),
    msg('client', 'Advise The Client', 'Advise the client on the flood risk, insurance (Flood Re does not cover homes built after 2009 or most blocks of 4+ flats or lets) and flood resilience', 'The property is at high risk of flooding: {issue}. Please get a buildings insurance quote before exchange; we will advise you on Flood Re and what it does not cover.'),
    TELL_LENDER, outcome("The Lender's Answer", 'lender_confirmed', 'check', true), ACCEPTS(),
  ],
  planning_enforcement: [
    msg('seller_solicitor', 'Ask For The Notice And Its Status', "Ask for the enforcement or breach notice, what it requires, by when, and the council's current position: an indemnity does not cover live enforcement", 'The search shows planning enforcement: {issue}. Please send the notice and the council\'s current position on it.'),
    refer('partner'), outcome('Retrospective Permission Granted', 'retrospective_consent', 'doc', true), REDUCE, TELL_LENDER, FATAL,
  ],
  build_over: [
    msg('seller_solicitor', 'Ask For The Build-Over Agreement', "Ask for the water company's build-over agreement or consent for any extension over a public sewer (many pre-2011 private drains became public in 2011); an indemnity is only possible before the water company is approached", 'The search shows the property may be built over a public sewer. Please send the water company\'s build-over agreement, or confirm one is not needed.'),
    EVIDENCE('Upload The Build-Over Agreement'), INDEMNITY, TELL_LENDER,
  ],
  unadopted_road: [
    msg('seller_solicitor', 'Ask For The Right And The Upkeep', "Ask for the right of way over the road to the adopted highway, who maintains it, any s.38 adoption agreement and bond, and the costs", 'The road is not adopted. Please confirm the right of way to the adopted highway, who maintains the road and at what cost, and whether a section 38 adoption agreement and bond is in place.'),
    EVIDENCE('Upload The s.38 Agreement Or The Maintenance Terms'), INDEMNITY, TELL_LENDER,
  ],
  // ── Money and finance (shapes.ts, record_property_event) ──
  'shape:islamic_finance': [
    msg('lender', 'Ask For The Bank\'s Structure And Instructions', "Ask the bank whether it uses Ijara or diminishing musharaka, whether its own solicitors act, and for the lease or co-ownership agreement to complete with the purchase", 'Please confirm the structure of the home purchase plan (Ijara or diminishing musharaka), whether you are separately represented, and send the agreements that complete with the purchase.'),
    done('SDLT Alternative-Finance Relief Planned', 'Who Files, Which Relief', 'money'),
    done('First Transfer: Seller To The Bank', 'Who Signs, And The Date', 'doc'),
    done('Lease Or Co-Ownership Agreement Signed', 'Term, Rent And The Option To Buy', 'doc'),
    done('Both Registrations Planned', 'Bank As Owner, Client\'s Lease And Notice, In Order', 'case'),
    done('Client Had Independent Advice On The Bank\'s Papers', 'From Whom, And The Date', 'people'),
    msg('client', 'Explain The Structure', 'Explain that the bank (or its company) owns the property while the client pays rent and buys its share, and that insurance (Takaful) and SDLT follow that', 'With a home purchase plan the bank buys the property and you buy its share over time while paying rent. We will explain how this affects the paperwork, Stamp Duty and insurance.'),
    outcome("The Bank's Instructions Received", 'lender_confirmed', 'check', true),
  ],
  'shape:guarantor': [
    msg('client', 'Arrange Independent Advice For The Guarantor', 'Tell the client the guarantor (or a joint borrower who will not own the home) must have independent legal advice and their own ID check, and that they get no share in the property', 'Your guarantor (or the joint borrower who will not be an owner) must get independent legal advice before signing and have their identity checked. They will not own any share of the home unless you agree a separate declaration of trust.'),
    ID_CHECK,
    EVIDENCE('Upload The Independent Advice Certificate'),
  ],
  'shape:family_assist': [
    msg('client', 'Explain The Family Help', 'Explain that the family member\'s savings or a charge on their home secures the loan, that they need independent advice, and when it is released', 'Your family member\'s savings (or a charge on their home) will help secure your mortgage. They need independent legal advice, and we will note when the security is released.'),
    ID_CHECK,
    EVIDENCE('Upload The Independent Advice Certificate'),
    outcome('Security Registered And Release Diarised', 'lender_confirmed', 'check', true),
  ],
  'shape:bridging': [
    msg('lender', "Ask The Bridging Lender's Requirements", "Ask the bridging lender whether the loan is regulated, who acts for it, the exit plan it needs, and consent for any other charge", 'Please confirm whether the loan is regulated, who acts for you, the exit route you need evidenced, and any consents required.'),
    msg('client', 'Advise On The Exit And The Tax', 'Advise the client on the exit (the sale or refinance) and its deadline, and that buying before selling means the higher Stamp Duty rates now with a refund if the old home sells within 3 years', 'A bridging loan must be repaid by its end date, usually from your sale or a new mortgage. Buying before you sell means the higher Stamp Duty rates now; you can claim the extra back if you sell your old home within three years.'),
    deadline('Bridging Loan Ends', 60),
    outcome("The Lender's Instructions Received", 'lender_confirmed', 'check', true),
  ],
  'shape:hmo': [
    msg('seller_solicitor', 'Ask For The Licence And Certificates', "Ask for the HMO or selective licence, the planning position (C4 or sui generis, any Article 4), fire safety, gas and electrical certificates, and any rent repayment orders", 'Please send the HMO licence (or selective licence), the planning permission or lawful use for the HMO, the fire risk assessment and the gas and electrical certificates, and confirm there are no rent repayment orders or council notices.'),
    msg('client', 'Tell The Client The Licence Does Not Pass', 'Tell the client the licence is personal to the seller: they must apply (or get a temporary exemption notice) from completion', 'An HMO licence does not transfer with the property: you must apply for your own (or a temporary exemption) from completion.'),
    EVIDENCE('Upload The Licence And Planning Evidence'),
    TELL_LENDER,
  ],
  'shape:holiday_let': [
    msg('client', 'Advise On Holiday Letting', 'Advise on the end of the furnished holiday let tax regime (April 2025), second-home council tax premiums (up to 100% in England, 300% in Wales), planning (Wales use classes C5 and C6), and any lease or covenant ban on short lets', 'Holiday letting has changed: the special tax treatment ended in April 2025, councils can charge second-home premiums, and planning rules in Wales are stricter. We will also check the title and any lease for bans on short lets.'),
    ENQUIRY, TELL_LENDER, ACCEPTS(),
  ],
  care_charge: [
    msg('client', 'Ask For The Council\'s Figure', 'Ask the client (or their attorney) for the council deferred payment agreement and ask the council for its redemption figure', 'The council has a charge on the property for care fees under a deferred payment agreement. Please send the agreement; we will ask the council for its redemption figure to pay it on completion.'),
    done('Redemption Figure Asked For', 'Council And Reference', 'money'),
    EVIDENCE('Upload The Redemption Figure'),
  ],
  short_sale: [
    msg('client', 'Advise On The Shortfall', 'Advise the client the sale will not clear the mortgage: the lender must agree in writing to release its charge for less, the shortfall becomes an unsecured debt, and where to get debt advice', 'The sale price will not clear your mortgage. Your lender must agree in writing to release its charge, and the shortfall will remain a debt you owe. We recommend free debt advice.'),
    msg('lender', 'Ask For Short-Sale Consent', 'Ask every lender with a charge for its written consent to the sale at this price and to release its charge on receipt of the proceeds', 'Our client is selling for less than the amount secured. Please confirm in writing that you consent to the sale at this price and will release your charge on receipt of the net proceeds.'),
    EVIDENCE("Upload Every Lender's Written Consent"),
    FATAL,
  ],
  // ── The property (record_property_event), from the title research ──
  proprietor_dissolved: [
    done('Checked At Companies House', 'Dissolved On, Company Number', 'search'),
    msg('seller_solicitor', 'Ask How Title Will Be Made', "Ask the seller's solicitor whether the company will be restored to the register, or the property bought from the Crown (Treasury Solicitor or the Duchy)", 'The registered owner is a dissolved company, so the property has passed to the Crown. Please confirm whether the company will be restored before exchange or the property bought from the Crown.'),
    refer('partner'), EVIDENCE('Upload The Restoration Or The Crown Transfer'), FATAL,
  ],
  separate_title: [
    done('Official Copies Of The Other Title Obtained', 'Title Number And Owner', 'search'),
    msg('seller_solicitor', 'Ask That It Is In The Contract', "Ask the seller's solicitor to confirm the seller owns the separate title, that it is in the contract and the transfer, or how it is held (lease, licence)", 'The garage or parking space is on a separate title. Please confirm your client owns it and that it is included in the contract and the transfer; if it is held on a lease or licence, send the document.'),
    EVIDENCE('Upload The Other Title Or Its Lease'),
    TELL_LENDER,
  ],
  party_wall: [
    msg('seller_solicitor', 'Ask For The Notice Or Award', "Ask the seller's solicitor for the party wall notice and award, whether the works are finished and signed off, and whether the surveyor role passes to the buyer", 'Please send the party wall notice and award, confirm whether the works are complete and signed off, and whether any payment is outstanding.'),
    EVIDENCE('Upload The Award'),
    outcome('Record A Retention Or Indemnity', 'indemnity_policy', 'shield', true), ACCEPTS(),
  ],
  ransom_strip: [
    done('Highway Extent Plan Checked Against The Title Plan', 'What Lies Between The Boundary And The Road', 'search'),
    msg('seller_solicitor', 'Ask For The Strip Or A Right Over It', "Ask the seller's solicitor for the strip to be transferred into the sale, or an express right of way over it from its owner", 'There appears to be a strip of land between the property and the adopted road that the seller does not own. Please let us have a transfer of the strip, or a deed granting a right of way over it, before exchange.'),
    outcome('Strip Or Right Granted', 'deed_or_declaration', 'doc', true), INDEMNITY, TELL_LENDER, FATAL,
  ],
  cross_border: [
    done('Searches With Both Councils', 'Which Councils', 'search'),
    done('Price Split Between England And Wales', 'The Split And How It Was Worked Out', 'money'),
    msg('client', 'Tell The Client About The Two Taxes', 'Tell the client the property is partly in England and partly in Wales, so SDLT and Land Transaction Tax are each paid on their share', 'Your property crosses the England and Wales border, so Stamp Duty Land Tax is paid on the English part and Land Transaction Tax on the Welsh part. We will work out the split and file both returns.'),
    outcome('Both Returns Planned', 'evidence_provided', 'check', true),
  ],
  'shape:overseas_entity': [
    msg('client', 'Ask For The Overseas Entity ID', 'Ask for the overseas entity ID from the Register of Overseas Entities, the verified beneficial owners, the board resolution and who will sign', 'Please send the entity\'s overseas entity ID from Companies House, the list of its registered beneficial owners, the board resolution approving this transaction, and tell us who will sign for it.'),
    done('ID Checked On The Register', 'What The Register Shows'),
    ID_CHECK,
    EVIDENCE('Upload The Register Entry And Resolution'),
    refer('mlro'),
  ],
  'shape:client_abroad': [
    msg('client', 'Explain Signing Abroad', 'Tell the client how documents must be signed and witnessed abroad (a notary or consulate, an apostille where needed), and ask for certified ID and their country of residence', 'As you live outside the UK, documents will need to be signed in front of a notary or at a British consulate. Please send certified copies of your ID and proof of address, and tell us which country you live in and how long you have lived there.'),
    ID_CHECK,
    EVIDENCE('Upload The Certified ID'),
    msg('client', 'Confirm Residence For Tax', "Ask a buyer about UK residence in the last year (the non-resident Stamp Duty surcharge), or tell a seller about the 60-day Capital Gains Tax report", 'Please confirm how many days you spent in the UK in the 12 months before completion: it decides whether the non-resident Stamp Duty surcharge applies (or, on a sale, the Capital Gains Tax report due within 60 days).'),
  ],
  // Selling a leasehold flat: the seller gives the leaseholder deed of certificate (Building Safety Act 2022, Sch 8) for the buyer, the lender and the landlord.
  deed_of_certificate: [
    msg('client', 'Ask The Client For The Deed Of Certificate', "Ask the client to complete and sign, as a deed in front of a witness, the leaseholder deed of certificate (whether the building is 11 m or 5 storeys or more, whether the flat was their main home on 14 February 2022, and how many properties they owned then), with evidence of their address on that date; or tell us if the building is under 11 m and 5 storeys", 'The buyer and their lender will ask for the leaseholder deed of certificate under the Building Safety Act. Please complete and sign the enclosed deed in front of a witness and send it back with proof of your address on 14 February 2022, or let us know if the building is under 11 metres and under five storeys.'),
    EVIDENCE('Upload The Signed Deed Of Certificate'),
    msg('seller_solicitor', "Tell The Buyer's Solicitor", "Tell the buyer's solicitor the leaseholder deed of certificate is with us (or being signed) and will go to the landlord and to them", 'Our client has given the leaseholder deed of certificate. We are sending it to the landlord and enclose a copy for you.'),
    outcome('Not A Relevant Building (Under 11 m And 5 Storeys)', 'other', 'check', true),
  ],
  // Unregistered land, buying: the epitome examined, the two searches unregistered land needs, first registration after.
  unregistered_land: [
    msg('seller_solicitor', 'Ask For The Epitome And Deeds', "Ask the seller's solicitor for a full epitome: a good root of title at least 15 years old, every conveyance and mortgage since, each dated, stamped and executed, any receipted mortgages, and confirm the original deeds will be handed over on completion", 'The title is unregistered. Please let us have a full epitome from a good root at least 15 years old, with every conveyance and receipted mortgage since, and confirm the original deeds will be handed over on completion.'),
    done('Index Map Search (SIM) Ordered', 'Reference', 'search'),
    done('Land Charges Searches (K15) Ordered', 'Names Searched And The Years Each Owned It', 'search'),
    EVIDENCE('Upload The Clear Search Results'),
    outcome('Record A Statutory Declaration For Missing Deeds', 'deed_or_declaration', 'doc', true),
    INDEMNITY,
  ],
  // Unregistered land, selling: the epitome is ours to give from the client's deeds.
  unregistered_land_sale: [
    msg('client', 'Ask For The Original Deeds', 'Ask the client for every original deed they hold (conveyances, mortgages, receipts, statutory declarations), or where they are (a bank, a previous solicitor), and whether any are missing', 'Your property is not registered at HM Land Registry, so the buyer needs the original title deeds. Please send us every deed you hold, or tell us where they are kept.'),
    done('Epitome Sent To The Buyer\'s Solicitor', 'What Was Sent And When', 'doc'),
    EVIDENCE('Upload The Epitome'),
    outcome('Record A Statutory Declaration For Missing Deeds', 'deed_or_declaration', 'doc', true),
  ],
  // The title or lease read again after contracts were exchanged: the contract binds; what changed is put to the people who must know.
  late_title_information: [
    msg('seller_solicitor', 'Ask The Other Side To Explain', "Ask the other side's solicitor to explain the new entry and confirm it will be removed or dealt with by completion", 'A fresh copy of the title shows something we had not seen before exchange. Please explain it and confirm how it will be dealt with by completion.'),
    msg('client', 'Tell The Client', 'Tell the client plainly that a document read after exchange shows something new, what it means for them, and what we are doing about it', 'Something new has come up on the title since contracts were exchanged. We are looking into it with the other side and will advise you shortly.'),
    TELL_LENDER, INDEMNITY, refer('partner'),
    outcome('Checked: Nothing Changes', 'other', 'check', true),
  ],
  // The purchase is now funded by a mortgage: the lender's details, and the other side told the timing may move.
  funding_to_mortgage: [
    msg('client', 'Ask For The Lender And Broker', "Ask the client which lender and broker, when the application went in, and when the valuation is booked; tell them the lender's offer is now needed before exchange", 'You will now buy with a mortgage. Please let us know the lender, your broker and when your application went in; we need the mortgage offer before we can exchange.'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the seller's solicitor our client now buys with a mortgage and give a realistic view of the timing", 'Please note our client will now be buying with the help of a mortgage. We will keep you updated on the offer.'),
    outcome("Lender's Instructions Received", 'received', 'doc', true),
  ],
  // The purchase is now cash: the lender stood down, the other side told, the money evidenced again.
  funding_to_cash: [
    msg('lender', 'Tell The Lender We Do Not Need The Loan', 'Tell the lender (or the broker) the client is now buying without the mortgage and ask them to close our instructions', 'Our client will now complete this purchase without a mortgage. Please close your instructions to us on this matter.'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the seller's solicitor our client now buys without a mortgage", 'Please note our client will now be buying without a mortgage.'),
    outcome('Everyone Told', 'other', 'check', true),
  ],
  // The client takes the file to another firm: their authority, the bill, the file and the case closed here.
  moving_firm: [
    msg('client', 'Ask For Their Written Authority', "Ask the client to confirm in writing that they are moving the file, with the new firm's name and contact, and tell them what is owed on the bill", 'Please confirm in writing that you would like us to transfer your file, and let us have the details of your new solicitors. We will send our bill to date.'),
    EVIDENCE('Upload Their Authority'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the other side's solicitor our client is instructing another firm and give the new firm's details once known", 'Please note that our client is instructing new solicitors. We will let you have their details shortly.'),
    done('File Sent To The New Firm', 'How And When It Went'),
    closeCase('client_withdrew', 'Close The Case'),
  ],
  // We stop acting: notice to the client, the other side told, the file closed; an AML reason is never given.
  ceasing_to_act: [
    msg('client', 'Give The Client Notice', 'Give the client reasonable notice in writing that we will stop acting, with the date and what they must do next (never the reason where it is an AML matter)', 'We write to let you know that we will no longer be able to act for you on this matter. Please make arrangements for new representation.'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the other side's solicitor we are no longer acting, without giving a reason", 'Please note that we are no longer acting for our client in this matter.'),
    refer('colp', 'Refer To The COLP'),
    closeCase('other', 'Close The Case'),
  ],
  // A copy the client asked for that is not on the file: find it, or tell them where it is.
  copy_not_found: [
    outcome('Upload It', 'received'),
    msg('seller_solicitor', 'Ask The Other Side For A Copy', "Ask the other side's solicitor for a copy of the document the client asked for", 'Please could you let us have a further copy of the document?'),
    msg('client', 'Tell The Client', 'Tell the client we are getting the copy and when they will have it', 'We are obtaining a copy of the document you asked for and will send it to you shortly.'),
  ],
  // CONVEYi held back something it would have done: a person does it, or takes the case over.
  automation_blocked: [TAKE_OVER, refer('partner'), outcome('Done By Hand', 'evidence_provided', 'check', true)],
  // A client's proof-of-funds answers could not be saved: they are safe on the case; a person files them.
  pof_save_failed: [outcome('Filed By Hand', 'evidence_provided', 'check', true), TAKE_OVER],
  // InTouch says cancelled, but contracts are exchanged here: the contract binds; a partner decides.
  cancelled_after_exchange: [
    msg('seller_solicitor', 'Ask The Other Side', "Ask the other side's solicitor to confirm the position: contracts are exchanged, so ask whether completion is still intended or a notice to complete or rescission is in play", 'Our records show contracts were exchanged on this matter. Please confirm whether your client still intends to complete.'),
    msg('client', 'Tell The Client', 'Tell the client the case system shows the matter cancelled but contracts are exchanged and binding, and that we are confirming the position', 'We are confirming the position on your transaction with the other side. Contracts were exchanged, so they remain binding, and we will update you shortly.'),
    refer('partner'), DATES, FATAL,
  ],
  payment_misdirected: [
    done('Recall Requested From Our Bank', 'Who You Spoke To And The Reference', 'money'),
    done('Receiving Bank Asked To Freeze It', 'Bank And Reference', 'shield'),
    done('Reported To Report Fraud', 'Crime Reference Number', 'shield'),
    refer('colp', 'Report To The COLP'),
    done('Insurer Notified', 'Insurer And Reference', 'shield'),
    msg('client', 'Tell The Client', 'Tell the client calmly that completion money was sent to the wrong account, that we are recovering it, that the firm makes good any loss so their money is protected, and that we will confirm a new completion time', 'There has been a problem with the payment for your completion. We are dealing with it now, and the firm will make good any loss. We will confirm the new completion time as soon as we can.'),
    msg('seller_solicitor', 'Tell The Other Side', "Tell the other side's solicitor completion is delayed by a payment problem and agree a new completion time; do not give details of the fraud", 'Completion is delayed by a problem with the payment. Please contact us to agree a new completion time.'),
    outcome('Money Recovered Or Replaced', 'funds_in_place', 'money'), DATES,
  ],
  completion_missed: [
    msg('seller_solicitor', 'Agree A New Completion Time', "Tell the other side's solicitor completion did not happen today and agree a new time; reserve the position on compensation for late completion", 'Completion did not take place today. Please contact us to agree a new completion time; our client reserves its position on late completion.'),
    msg('client', 'Tell The Client', 'Tell the client today that completion did not happen, why, what it means for their move, and when we expect to complete', 'Completion did not happen today. We are agreeing a new time with the other side and will confirm it to you as soon as we have it.'),
    msg('estate_agent', 'Tell The Agent', 'Tell the estate agent completion did not happen today and not to release the keys', 'Completion has not taken place today. Please do not release the keys until we confirm completion.'),
    { id: 'move_date', kind: 'action', label: 'Move The Completion Date', icon: 'calendar', command: 'change_completion_date', fields: [{ key: 'completionDate', label: 'New Completion Date', type: 'date', required: true, inWorkingDays: 1 }, { key: 'reason', label: 'Why', type: 'note', required: false }], log: 'Completion date moved' },
    refer('partner', 'Refer To A Partner (Notice To Complete)'), outcome('Completed Late', 'completed_late', 'check'),
  ],
  keys_not_released: [
    msg('estate_agent', 'Ask The Agent To Release The Keys', 'Tell the agent completion took place (with the time) and ask them to release the keys to our client now', 'Completion took place today. Please release the keys to our client now.'),
    msg('seller_solicitor', 'Demand The Keys', "Tell the seller's solicitor completion took place and the seller must give vacant possession now; ask them to confirm when the keys will be released", 'Completion has taken place. Your client must give vacant possession now: please confirm when the keys will be released.'),
    msg('client', 'Tell The Client', 'Tell the client completion has happened, the property is theirs, and we are getting the keys released; ask them to tell us if someone is still living there', 'Completion has taken place and the property is yours. We are getting the keys released now; please tell us at once if anyone is still in the property.'),
    done('Keys Released', 'When And By Whom'), refer('partner', 'Refer To A Partner (Possession Claim)'),
  ],
  seller_unconfirmed: [
    done('Phoned Their Office', 'Who You Spoke To And When', 'people'),
    msg('seller_solicitor', 'Ask Them To Confirm Completion', "Ask the seller's solicitor to confirm completion now, giving the CHAPS reference and the time the money left", 'Our completion money was sent today (CHAPS reference given). Please confirm completion now.'),
    msg('estate_agent', 'Tell The Agent To Hold The Keys', 'Tell the agent completion is not yet confirmed and to hold the keys until we confirm', 'Completion is not yet confirmed. Please hold the keys until we confirm.'),
    // Confirming completion settles this issue (machine: completion_confirmed); its own checks still apply.
    { id: 'confirm_completion', kind: 'action', label: 'They Have Confirmed Completion', icon: 'check', command: 'completion_confirmed' },
    refer('partner'),
  ],
  redemption_returned: [
    msg('lender', 'Confirm The Redemption Details', "Ask the lender to confirm the account details and reference for the redemption, and today's figure with the daily interest", "The redemption money was returned. Please confirm the account details, the reference and today's figure with the daily interest."),
    done('Details Verified By Phone', 'Number Rung (From The Lender\'s Website) And Who Confirmed', 'shield'),
    done('Sent Again', 'CHAPS Reference', 'money'),
    EVIDENCE("Upload The Lender's Confirmation"),
  ],
  undertaking_chased: [
    msg('lender', 'Chase The DS1', 'Ask the lender for the DS1 or confirmation the e-DS1 has gone to HM Land Registry, as the mortgage was redeemed on completion', 'The mortgage was redeemed on completion. Please send the DS1, or confirm the e-DS1 has gone to HM Land Registry.'),
    msg('seller_solicitor', "Tell The Buyer's Solicitor When", "Tell the buyer's solicitor when the discharge will come and that our undertaking stands", 'We are chasing the lender for the discharge and will send it as soon as it arrives; our undertaking stands.'),
    EVIDENCE('Upload The DS1'), deadline('DS1 Expected By', 10),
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
  adverse_possession: ['Ask The Client How Long They Have Used It', 'Ask the client how long they (and the owners before them) have used and enclosed the land, whether anyone has objected, and for photographs, so a statutory declaration can be prepared', 'Part of the property is not within your registered title. Please tell us how long you have used it, whether it has been fenced, and whether anyone has ever objected, and send any photographs. We will prepare a statutory declaration for you to sign.'],
  deeds_lost: ['Ask The Client For The Deeds', 'Ask the client where the deeds were last held (a bank, a lender, a former solicitor), for any copies, and for how long they have owned the property', 'We need the title deeds to your property. Please tell us where they were last kept (a bank, a lender or a former solicitor) and send any copies you have. If they cannot be found you will need to sign a statutory declaration.'],
  landlord_missing: ['Ask The Client About The Landlord', 'Ask the client when they last heard from the landlord, who they pay ground rent and service charge to, and for the last demand', 'We cannot trace the landlord of your flat. Please tell us when you last heard from them and who you pay, and send the last ground rent or service charge demand you received.'],
  spray_foam: ['Ask The Client For The Installation Papers', 'Ask the client what foam was used, who installed it and when, for the certificate and guarantee, and whether they would remove it', 'Your roof has spray foam insulation. Please send us the installer\'s details, the certificate and any guarantee, and tell us whether you would be willing to have it removed, as many lenders will not lend against it.'],
  non_standard_construction: ['Ask The Client How It Is Built', 'Ask the client how the property is built and for any repair certificate or structural report', 'We have been told your property may be of non-standard construction. Please send us any repair certificate or structural engineer\'s report you have.'],
  occupancy_tie: ['Ask The Client How They Have Met The Condition', 'Ask the client how they have complied with the occupancy condition and since when, and whether they have any certificate of lawful use', 'The planning permission for your property limits who may live there. Please tell us how you have met that condition, and since when, and send any certificate or letter from the council.'],
  ground_rent_2022: ['Tell The Client The Rent Cannot Be Charged', 'Explain that a ground rent on a lease granted after 30 June 2022 is generally prohibited, ask what they have paid and to whom, and that we will ask the landlord to vary it', 'Your lease charges a ground rent although it was granted after 30 June 2022, when new long leases were limited to a peppercorn. Please tell us what you have paid and to whom; you may be owed it back, and we will ask the landlord to put the lease right.'],
  first_refusal: ['Ask The Client About The Tenants\' Notices', 'Explain the flat owners have a right of first refusal, that selling without serving section 5 notices is a criminal offence, and ask whether notices have been served', 'The flats in your building are let on long leases, so the flat owners must be offered the freehold first. Selling without doing so is an offence. Please tell us whether any notices have been served and send us copies; if not, we will prepare them.'],
  rights_of_light: ['Ask The Client What They Know', 'Ask the client about any agreement, dispute or correspondence on rights of light', 'A question about rights of light affects your property. Please send us any deed, agreement or correspondence with your neighbours about it.'],
  listed_building: ['Ask The Client For Every Listed Building Consent', 'Ask the client to list every alteration made in their ownership and before, and for the listed building consents', 'Your property is listed, so every alteration needed listed building consent. Please list the works done by you (and any you know were done before) and send us the consents.'],
  private_drainage: ['Ask The Client About The Drainage', 'Ask the client for the type and age of the system, where it discharges, the emptying records and any permit', 'Your property has private drainage. Please tell us what the system is, how old it is and where it drains to, and send us the last emptying receipts and any permit.'],
  rentcharge: ['Ask The Client For The Rentcharge Receipt', 'Ask the client who collects the rentcharge, the amount, and for the last receipt', 'Your property pays a rentcharge. Please tell us who you pay it to and send us the last demand and receipt.'],
  estate_charge: ['Ask The Client For The Estate Charge Papers', 'Ask the client who the management company is and for the last demand and accounts', 'Your property pays an estate charge. Please send us the management company\'s details and the latest demand and receipt.'],
  possessory_title: ['Tell The Client We Can Apply To Upgrade The Title', 'Explain the title is not absolute, ask how they came to own it and for any deeds, and that an upgrade can be applied for once it has been held long enough', 'Your title is registered as less than absolute. Please tell us how you came to own the property and send any old deeds; we may be able to apply to have it upgraded.'],
  unilateral_notice: ['Ask The Client What It Protects', 'Ask the client about the agreement behind the unilateral notice and whether it has ended', 'There is a notice on your title: {issue}. Please tell us what it is about, whether that arrangement has ended, and send us any papers.'],
  court_order: ['Ask The Client About The Order', 'Ask the client for the order or claim and where it stands; nothing can be sold until it is dealt with', 'There is a court order or claim registered against your property: {issue}. Please send us the order and tell us where the case stands. We cannot exchange until it is dealt with.'],
  option_preemption: ['Ask The Client About The Option', 'Ask the client for the option or pre-emption agreement and whether notice has been given under it', 'Someone may have a right to buy your property first: {issue}. Please send us the agreement and tell us whether they have been offered it.'],
  s157_resale: ['Tell The Client Who They Can Sell To', 'Explain the restriction on selling a former council home in a rural area, and that we need the council\'s consent or a qualifying buyer', 'Your home can only be sold to someone who meets the council\'s local connection rule, or with the council\'s consent. Please tell us anything you know about your buyer\'s connection to the area while we write to the council.'],
  overage: ['Ask The Client About The Overage', 'Ask the client for the overage deed and who benefits, and whether the sale triggers a payment', 'Your title has an overage or clawback provision: {issue}. Please send us the deed and tell us who it is owed to, so we can check whether this triggers a payment.'],
  chancel: ['Ask The Client About Chancel Repair', 'Ask the client whether they have ever been asked to contribute and for any policy', 'Your property may be liable to contribute to church repairs. Please tell us whether you have ever been asked to, and send any insurance policy you were given when you bought.'],
  mines_minerals: ['Ask The Client What They Know', 'Ask the client whether they know of any workings or claims', 'Your title excludes the mines and minerals. Please tell us whether you know of any workings or claims, and send any insurance policy you were given.'],
  positive_covenant: ['Ask The Client About The Payments', 'Ask the client what they pay under the covenant, to whom, and that nothing is owed', 'Your title carries obligations to maintain or contribute: {issue}. Please tell us what you pay and to whom, and send the last receipt.'],
  common_land: ['Ask The Client How The Land Is Used', 'Ask the client how the common land affects access and use', 'Part of the land near your property is registered as common land or a village green. Please tell us how you reach the property and whether you have any consent to cross it.'],
  right_of_way: ['Ask The Client About The Right Of Way', 'Ask the client about the public right of way and any diversion', 'A public right of way crosses or runs beside your property. Please tell us whether it is used and whether it has ever been moved or blocked.'],
  event_fee: ['Ask The Client About The Exit Fee', 'Ask the client for the lease terms and any statement of the fee payable on this sale', 'Your lease charges a fee when the flat is sold: {issue}. Please send us any statement you have from the landlord; it is usually paid from the sale.'],
  reversionary_lease: ['Ask The Client For Every Version Of The Lease', 'Ask the client for the original lease and any later deed', 'There is a problem with the dates in your lease. Please send us every version of it you hold, including any deed that changed it.'],
  lease_extension_notice: ['Ask The Client For The Notice', 'Ask the client for the section 42 notice, the counter-notice and proof of the deposit, so its benefit can be assigned', 'Please send us the lease extension notice, the landlord\'s reply and proof of the deposit you paid, so that we can pass the benefit to the buyer.'],
  freeholder_dissolved: ['Tell The Client About The Freeholder', 'Explain the freeholder (or management company) has been dissolved and its property has passed to the Crown; ask who insures and manages the building now', 'The freeholder or management company of your building has been dissolved. Please tell us who insures and looks after the building now, and send the latest insurance schedule.'],
  lease_breach: ['Ask The Client To Settle The Breach', 'Tell the client what the landlord says, and ask for their account and any licence or consent', 'The landlord says there is a breach of your lease: {issue}. Please tell us what happened and send any consent you were given. It needs to be settled before we can exchange.'],
  enfranchisement_in_progress: ['Ask The Client About The Freehold Purchase', 'Ask the client for the initial notice, the participation agreement and what they have paid', 'The flat owners are buying the freehold. Please send us the notice, the participation agreement and a note of what you have paid, as the buyer must decide whether to join.'],
  lease_plan_mismatch: ['Ask The Client About The Layout', 'Ask the client whether they altered the flat and for any licence; explain a deed of rectification is needed', 'Your lease plan does not match the flat: {issue}. Please tell us whether you have changed the layout and send any licence from the landlord. A corrected plan signed by the landlord may be needed.'],
  bsa_non_qualifying: ['Ask The Client For The Building Safety Papers', 'Ask the client for the leaseholder deed of certificate, when they bought, whether it was their main home on 14 February 2022 and how many properties they owned then', 'Your lease may not have the Building Safety Act protections. Please tell us whether the flat was your main home on 14 February 2022 and how many other properties you owned then, and send any certificate from you or the landlord.'],
  bsa_landlord_certificate: ['Tell The Client The Certificate Is Awaited', 'Explain the landlord must give its certificate within four weeks and ask the client to chase the managing agent', 'We need the landlord\'s building safety certificate, which the landlord must give within four weeks of being asked. Please also ask your managing agent for it.'],
  bsa_remediation: ['Ask The Client For The Works Papers', 'Ask the client for every letter about the remediation works, the funding and any demand', 'Your building is being repaired under the building safety rules. Please send us every letter you have about the works, who is paying, and any bills.'],
  bsa_higher_risk: ['Ask The Client For The Building\'s Registration', 'Ask the client for the accountable person\'s details and the resident engagement information', 'Your building must be registered with the Building Safety Regulator. Please send us the managing agent\'s details and anything they have sent you about building safety.'],
  ews1: ['Ask The Client For The EWS1', 'Ask the client for the EWS1 form or fire risk appraisal, or the managing agent who holds it', 'The buyer\'s lender needs evidence about the building\'s external walls. Please send us the EWS1 form if you have it, or the managing agent\'s contact details so we can ask them.'],
  raac_hac: ['Ask The Client For The Structural Report', 'Ask the client for any structural report and repairs', 'We have been told the property may contain RAAC or high alumina cement. Please send us any engineer\'s report and details of any repairs.'],
  mundic: ['Ask The Client For The Mundic Test', 'Ask the client for any earlier mundic test certificate', 'Properties in your area are tested for mundic block. Please send us any test certificate you were given when you bought.'],
  knotweed: ['Ask The Client For The Treatment Plan', 'Ask the client for the knotweed management plan, the guarantee and when it was last treated; explain the TA6 question must be answered truthfully', 'Please send us the Japanese knotweed treatment plan and its insurance-backed guarantee, and tell us when it was last treated. You must answer the knotweed question on the property form fully, as a wrong answer can lead to a claim after the sale.'],
  subsidence: ['Ask The Client For The Claim File', 'Ask the client for the subsidence claim, the certificate of structural adequacy and the current insurance', 'Please send us the papers from the subsidence claim, including the certificate of structural adequacy, and your current buildings insurance schedule.'],
  green_deal: ['Ask The Client For The Green Deal Plan', 'Ask the client for the plan, its balance and whether they will repay it', 'Your property has a Green Deal plan. Please send us the plan and the current balance, and tell us whether you will pay it off or pass it to the buyer.'],
  failed_insulation: ['Ask The Client For The Guarantee', 'Ask the client for the insulation guarantee and any history of damp', 'Please send us the guarantee and installer\'s details for your wall insulation, and tell us whether you have had any damp.'],
  oil_tank: ['Ask The Client For The Tank Papers', 'Ask the client for the tank\'s certificate, age and any leak', 'Please send us the installation certificate for your oil tank, and tell us its age and whether it has ever leaked.'],
  septic_discharge: ['Ask The Client Whether They Will Replace It', 'Explain a septic tank may not discharge to a watercourse and ask whether they will replace it or agree a price change', 'Your septic tank drains to a watercourse, which is no longer allowed. Please tell us whether you will replace or upgrade it before completion, or would rather agree a price change.'],
  planning_enforcement: ['Ask The Client For The Notice', 'Ask the client for the enforcement notice and what has been done about it', 'The council has taken planning enforcement action on your property. Please send us the notice and tell us what has been done about it.'],
  build_over: ['Ask The Client For The Build-Over Agreement', 'Ask the client for the water company\'s build-over agreement', 'Part of your property may be built over a public sewer. Please send us the water company\'s agreement if you have it.'],
  unadopted_road: ['Ask The Client Who Maintains The Road', 'Ask the client who maintains the road and what they pay', 'The road to your property is not maintained by the council. Please tell us who looks after it and what you pay.'],
  proprietor_dissolved: ['Ask The Client About The Company', 'Ask the client about the dissolved company and whether it will be restored', 'The registered owner of the property is a dissolved company, so the property has passed to the Crown. Please tell us who the directors were and whether you want the company restored to the register.'],
  separate_title: ['Ask The Client About The Garage Or Parking', 'Ask the client for the title, lease or licence of the garage or parking space', 'Your garage or parking space is on a separate title. Please tell us how you hold it and send any lease or licence, so we can include it.'],
  party_wall: ['Ask The Client For The Notice Or Award', 'Ask the client for the party wall notice and award and whether anything is unpaid', 'Please send us the party wall notice and award, and tell us whether the works are finished and anything is still to be paid.'],
  ransom_strip: ['Ask The Client How They Reach The Road', 'Ask the client how access has been used and for how long, and whether anyone has claimed the strip', 'There is a strip of land between your property and the public road that is not in your title. Please tell us how long you have used it, and whether anyone has ever objected or asked you to pay.'],
  'shape:park_home': ['Ask The Client For The Site Papers', 'Ask the client for the written statement, the pitch fee and the site owner\'s details, and explain the commission and that only an older agreement, not assigned since the 2013 rules (2014 in Wales), needs a notice to the site owner before the sale', 'Please send us your written statement, the current pitch fee and the site owner\'s details. The site owner is paid a commission of up to 10% of the price. We will check the date of your agreement, as that decides whether the site owner must be told before the sale or after it.'],
  'shape:discount_sale': ['Tell The Client How The Sale Works', 'Explain that the discount must be passed on, that the council must approve the buyer, and ask for the section 106 papers', 'You bought at a discount, so you must sell at the same discount to a buyer the council approves. Please send us the papers from your purchase and any letter from the council about selling.'],
  'shape:retirement': ['Ask The Client For The Scheme Papers', 'Ask the client for the scheme\'s rules, service charge and any exit fee', 'Please send us the retirement scheme\'s rules, the latest service charge statement and details of any fee payable when you sell.'],
  'shape:hmo': ['Ask The Client For The Licence And Certificates', 'Ask the client for the HMO licence, tenancies, deposits and safety certificates', 'Please send us the licence, the tenancy agreements, the deposit certificates, the fire risk assessment and the gas and electrical certificates.'],
  late_title_information: ['Ask The Client About The New Entry', 'Ask the client what they know about the new entry on their title', 'Something new has appeared on your title since contracts were exchanged: {issue}. Please tell us what you know about it today.'],
};
/** The same by kind, where the general question would not do. */
const OWNER_KIND_ASKS: Partial<Record<IssueKind, Ask>> = {
  flying_freehold: ['Ask The Client For The Support And Access Deed', 'Ask the client for any deed giving rights of support, shelter and access for repairs with the neighbour, how large the part over or under next door is, how it is insured, and whether the neighbour would sign a deed if there is none', 'Part of your property lies over or under the one next door: {issue}. Please send us any deed about support and access for repairs, tell us which rooms it affects and how they are insured. If there is no deed, tell us whether your neighbour would sign one: the buyer and their lender will ask.'],
  building_regs_missing: ['Ask The Client For The Certificate', 'Ask the client for the building regulations completion certificate for the works, when they were done and by whom; tell them not to contact the council first, as that can stop an indemnity policy', 'We need the building regulations certificate for work on your property: {issue}. Please send it, or tell us when the work was done and by whom. Please do not contact the council until we have spoken, as that can prevent us arranging insurance.'],
  planning_permission_missing: ['Ask The Client For The Permission', 'Ask the client for the planning permission, when the works were done; tell them not to contact the council first, as that can stop an indemnity policy', 'We need the planning permission for work on your property: {issue}. Please send it, or tell us when the work was done. Please do not contact the council until we have spoken, as that can prevent us arranging insurance.'],
  restrictive_covenant: ['Ask The Client About The Covenant', 'Ask the client whether the covenant has been kept or consent given; tell them not to contact whoever benefits, as that can stop an indemnity policy', 'Your title has a covenant that may have been broken: {issue}. Please tell us what was done and when, and send any consent. Please do not contact your neighbours or the developer about it until we have spoken.'],
  title_restriction: ['Tell The Client About The Restriction', 'Explain the restriction on the title and what or who is needed to satisfy it', 'Your title has a restriction that must be dealt with before the transfer can be registered: {issue}. Please send us anything you have about it.'],
  occupier_consent: ['Ask For The Occupier\'s Signature', 'Explain that every adult living there who is not an owner must sign to confirm they will leave on completion, and should be able to take their own advice', 'Every adult living at the property who is not an owner must sign to confirm they will leave on completion. Please tell us their full names; they may wish to take their own legal advice first.'],
  service_charge_issue: ['Ask The Client About The Service Charge', 'Ask the client for the last demands, proof of payment and any dispute', 'There is a question about your service charge: {issue}. Please send us the latest demand, proof you have paid, and anything about a dispute.'],
  short_lease: ['Ask The Client About Extending The Lease', 'Explain that a short lease limits who can buy, and ask whether they have started or would start an extension to pass to the buyer', 'The term left on your lease limits which buyers can get a mortgage: {issue}. Please tell us whether you have started to extend it, or would like to start now so the buyer can take it over.'],
  enquiry_unanswered: ['Chase The Client For Their Answer', "Ask the client again for their answers to the buyer's enquiries and say the sale is waiting on them", "We still need your answers to the buyer's questions: {issue}. The sale is waiting on these, so please let us have them as soon as you can."],
  survey_defect: ['Ask The Client For Instructions', "Tell the client what the buyer's survey found and ask whether they will repair, reduce the price or hold firm", "The buyer's survey has raised a point: {issue}. Please tell us whether you would do the work, agree a price change, or leave things as they are."],
};
const ownerAsk = (a: Ask): IssueStep => msg('client', ...a);
/** What only a buyer does. */
const BUYER_ONLY_ACTION: ReadonlySet<string> = new Set(['raise_enquiry', 'request_proof_of_funds']);
const BUYER_ACCEPTS = outcome('The Buyer Accepts It As It Is', 'other', 'check', true);

/** A kind's steps where the buyer's own would be wrong for the seller. */
const SELLER_STEPS: Partial<Record<IssueKind, IssueStep[]>> = {
  freeholder_info_outstanding: [
    msg('client', 'Ask The Client To Chase The Agent', "Ask the client whether the managing agent's fee has been paid and to chase them for the management pack", 'We are still waiting for the management pack from your managing agent. Please check their fee has been paid and ask them when it will be sent; the sale cannot go ahead without it.'),
    done('Managing Agent Chased', 'Who You Spoke To And What They Said', 'people'),
    msg('seller_solicitor', "Tell The Buyer's Solicitor", "Tell the buyer's solicitor the management pack has been ordered and when it is expected", 'The management pack has been ordered and we will send it as soon as it arrives.'),
    outcome('Upload The Management Pack', 'received'), deadline('Pack Expected By', 10),
  ],
  deposit_issue: [
    msg('client', 'Advise The Client About The Deposit', 'Explain what the buyer offers as a deposit, what the client risks if the buyer does not complete, and ask whether they accept it', "There is a point about the buyer's deposit: {issue}. If the buyer failed to complete, the deposit is what protects you, so please tell us whether you accept this."),
    msg('seller_solicitor', "Write To The Buyer's Solicitor", "Put our client's position on the deposit to the buyer's solicitor", 'We write regarding the deposit: {issue}. Please confirm the amount, when it will be paid and that it will be held as the contract provides.'),
    outcome('Record The Deposit Agreed', 'deposit_agreed'), NEGOTIATING,
  ],
  completion_funds_shortfall: [
    msg('client', 'Tell The Client What Is Short', 'Tell the client the sale money will not cover everything that must be paid on completion, by how much, and ask how they will make it up', 'The sale money will not cover everything that has to be paid on completion: {issue}. Please tell us how you will make up the difference; we need it here in cleared funds before exchange.'),
    outcome('Record The Money In', 'funds_in_place', 'money'), deadline('Funds Needed By', 3), refer('partner'),
  ],
  auction_conditions: [],
  equity_loan_redemption: [],
  client_change: [CHANGE_CLIENTS, ID_CHECK, msg('seller_solicitor', "Tell The Buyer's Solicitor", "Tell the buyer's solicitor who is now selling, so the contract can be corrected", 'The sellers on this matter have changed: {issue}. Please amend the contract and the transfer.'), EVIDENCE('Record It Settled')],
  charity_terms: [
    EVIDENCE('Upload The Surveyor\'s Report And Trustees\' Decision'),
    done('Charities Act Statements In The Contract And Transfer', 'Who Drafted Them And When', 'doc'), refer('partner'),
  ],
};
SELLER_STEPS.auction_conditions = STEPS_BY_EVENT.auction_sale;
delete SELLER_STEPS.equity_loan_redemption;
/** A charity buying needs its power to buy and the trustees' decision; the surveyor's report is for a disposal. */
const BUYER_STEPS: Partial<Record<IssueKind, IssueStep[]>> = {
  charity_terms: [EVIDENCE("Upload The Trustees' Resolution And Power To Buy"), ID_CHECK, done('Charity Checked On The Register', 'Number And Who Can Sign', 'search'), refer('partner')],
  probate_issue: STEPS_BY_EVENT.died_other,
  occupier_consent: [
    msg('seller_solicitor', 'Ask For The Occupiers To Sign', 'Ask for every adult occupier who is not a seller to sign the contract, agreeing to leave on completion and giving up any rights in the property', 'We understand adults other than your client live at the property: {issue}. Please let us have each of them as a party to the contract, releasing any rights and agreeing to leave on completion.'),
    outcome('Upload The Signed Consent', 'consent_obtained'), UPDATE_CLIENT, FATAL,
  ],
};

/**
 * The next steps offered on an issue, for whoever we act for. The steps are written as the buyer's: a problem with
 * the property is the other side's to answer. Acting for the seller it is our client's (we ask them for the papers,
 * and tell the buyer's solicitor we are on it). On a remortgage or a transfer there is no other side to ask.
 */
export function issueSteps(kind: IssueKind, side: StepSide = 'buyer', event?: string | null): IssueStep[] {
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
  if (byKind && side === 'owner') return withoutOtherSide(byKind, ENQUIRED_OF_SELLER.has(kind) ? OWNER_KIND_ASKS[kind] ?? ['Ask The Client', 'Ask the client for what we need to settle the point', 'A point has come up on your property: {issue}. Please send us anything you have about it.'] : undefined);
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
