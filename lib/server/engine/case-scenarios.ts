/**
 * The register of things that can happen on a case beyond its ordinary course (docs/spec/scenarios.md).
 *
 * One entry is the whole scenario: who it applies to, when it can be recorded, what it means and the steps that deal
 * with it. The command (`record_scenario`), the Raise Issue form, the issue's steps and the tests all read this list,
 * so a scenario cannot be offered without being handled. Add one here and nowhere else.
 *
 * Steps are written for the side they name; `buyer`, `seller` and `owner` fall back to `any`.
 */
import type { IssueGate, IssueKind, IssueResolution, IssueSeverity, IssueStep, StepIcon } from './issues';
import type { MessageParty, TransactionType } from './types';

type Side = 'buyer' | 'seller' | 'owner';
export type ScenarioGroup = 'client' | 'death' | 'aml' | 'mortgage' | 'property' | 'build' | 'services' | 'plans' | 'lease' | 'deal' | 'completion' | 'after' | 'firm';
/** pre: before exchange (or completion, where there is no exchange); open: before completion; exchanged: between the two; post: after completion. */
export type ScenarioWhen = 'pre' | 'open' | 'exchanged' | 'post' | 'any';
type BySide<T> = Partial<Record<Side | 'any', T>>;
export interface Scenario {
  label: string;
  /** Replaced by another entry: kept for the cases that have it, no longer offered. */
  retired?: true;
  group: ScenarioGroup;
  sides: Side[];
  when: ScenarioWhen;
  /** Only on these types (a lease, a remortgage). */
  only?: 'leasehold' | TransactionType[];
  kind: IssueKind;
  title: string;
  detail: BySide<string>;
  gate: IssueGate;
  severity: IssueSeverity;
  /** Calendar days the law or the scheme gives, and what they run from (asked when it is recorded). */
  dueInDays?: number;
  dueFrom?: string;
  steps: BySide<IssueStep[]>;
}

const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '_');
const write = (to: MessageParty, label: string, purpose: string, sentence: string): IssueStep => ({ id: `msg:${to}:${slug(label)}`, kind: 'message', to, label, purpose, sentence });
const client = (label: string, purpose: string, sentence: string) => write('client', label, purpose, sentence);
const other = (label: string, purpose: string, sentence: string) => write('seller_solicitor', label, purpose, sentence);
const lender = (purpose: string, sentence: string, label = 'Report To Lender') => write('lender', label, purpose, sentence);
const agent = (label: string, purpose: string, sentence: string) => write('managing_agent', label, purpose, sentence);
const settle = (label: string, resolution: IssueResolution, icon: StepIcon = 'doc'): IssueStep => ({ id: `out:${resolution}:${slug(label)}`, kind: 'outcome', label, icon, resolution });
/** The notice and the model cancellation form (Consumer Contracts Regulations 2013): set wording, never redrafted. */
const CANCELLATION_NOTICE = `You have the right to cancel your instructions to us within 14 days, without giving a reason. The 14 days start the day after you agreed our terms.

To cancel, send us a clear statement by email, post or phone before the 14 days end. You may use the form at the end of this email, but it is not compulsory. We will refund what you have paid within 14 days of hearing from you.

If you want us to start work within the 14 days, please reply asking us to do so. If you then cancel, you must pay a fair share of our charges for the work done up to that point.

CANCELLATION FORM
(Fill this in and return it only if you want to cancel.)

To the firm named at the end of this email
I / We hereby give notice that I / we cancel my / our contract for the supply of the following service: ____________________
Ordered on: ____________________
Name of consumer(s): ____________________
Address of consumer(s): ____________________
Signature of consumer(s) (only if sent on paper): ____________________
Date: ____________________`;
const proof = (label: string) => settle(label, 'evidence_provided');
const policy = settle('Record Indemnity Policy', 'indemnity_policy', 'shield');
const cut = settle('Record Price Reduction', 'price_reduced', 'money');
const accepts = settle('Record Client Acceptance', 'accepted_as_is', 'check');
const answered = settle("Upload Lender's Answer", 'lender_confirmed');
const did = (label: string, field: string, icon: StepIcon = 'check'): IssueStep => ({ id: `done:${slug(label)}`, kind: 'action', label, icon, command: 'update_issue', args: { issueId: '$issue', status: '$status' }, fields: [{ key: 'note', label: field, type: 'text', required: true }], prefix: label.replace(/^Record /, '') });
/** A date to watch. No number when the law or the contract fixes it: it is typed from the document, never guessed. */
const by = (label: string, days: number | null): IssueStep => ({ id: `deadline:${slug(label)}`, kind: 'action', label, icon: 'calendar', command: 'update_issue', args: { issueId: '$issue', status: '$status', dateLabel: label }, fields: [{ key: 'resolveBy', label: 'Date', type: 'date', required: true, ...(days ? { inWorkingDays: days } : {}) }, { key: 'note', label: 'Note', type: 'note' }] });
const ask = (to: 'mlro' | 'partner' | 'colp', label: string): IssueStep => ({ id: `refer:${to}`, kind: 'action', label, icon: to === 'mlro' ? 'shield' : 'refer', command: 'update_issue', args: { issueId: '$issue', status: '$status', referredTo: to }, fields: [{ key: 'note', label: 'Decision Needed', type: 'note', required: true }] });
const enquiry: IssueStep = { id: 'enquiry', kind: 'action', label: 'Raise Enquiry', icon: 'search', command: 'raise_enquiry', args: { origin: { issueId: '$issue' } }, fields: [{ key: 'subject', label: 'Enquiry', type: 'note', required: true }] };
const dates: IssueStep = { id: 'dates', kind: 'dates', label: 'Agree New Dates' };
const over: IssueStep = { id: 'fatal', kind: 'fatal', label: 'Mark Fallen Through' };

const ALL: Side[] = ['buyer', 'seller', 'owner'];
const DEAL: Side[] = ['buyer', 'seller'];
const say = (any: string): BySide<string> => ({ any });

export const SCENARIOS = {
  // ── The client and how we act for them ──
  cancellation_right: {
    label: 'Instructed At A Distance Or At Home', group: 'client', sides: ALL, when: 'open', kind: 'other', gate: 'none', severity: 'warning', dueInDays: 14, dueFrom: 'Date Terms Agreed',
    title: '14-day right to cancel: instructed away from our office',
    detail: say('A consumer instructing by phone, online or off our premises can cancel within 14 days (Consumer Contracts Regulations 2013). Give written notice with the cancellation form. No charge can be made for work in the 14 days unless the client asked in writing for it to start. Without notice, the period runs on for up to a year.'),
    steps: { any: [{ ...client('Send Cancellation Notice', 'Give notice of the 14-day right to cancel and ask for a written request to start now', CANCELLATION_NOTICE), fixed: true } as IssueStep, proof('Upload Request To Start'), settle('Record 14-Day Expiry', 'other', 'calendar')] },
  },
  costs_changed: {
    label: 'Increase In Our Costs', group: 'client', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Costs estimate: increase',
    detail: say('The client must have the best possible costs information as the matter progresses (SRA Code for Solicitors 8.7). Obtain agreement before the extra work, or the cost may not be recoverable.'),
    steps: { any: [client('Send Revised Estimate', 'State the new total including VAT and the extra work, and ask for agreement first', 'Additional work is needed that was not in our quote: {issue}. The additional cost is [amount] including VAT. Please confirm you agree before we start.'), proof('Upload Client Agreement'), settle('Waive Extra Cost', 'other', 'money')] },
  },
  on_hold: {
    label: 'Client Wants To Pause', group: 'client', sides: ALL, when: 'open', kind: 'other', gate: 'exchange', severity: 'warning',
    title: 'Matter paused by client',
    detail: { any: 'Agree an end date and notify everyone waiting. Before restarting, check the offer expiry, the age of the searches and the other side\'s position.' },
    steps: { any: [client('Confirm Pause', 'Confirm the pause, its end date and the risks: offer expiry, stale searches, withdrawal', 'We have paused your matter. Your mortgage offer and searches have expiry dates that continue to run, and the other side may withdraw. Please tell us when you want to restart.'), other('Notify Other Side', 'Say our client has asked for a pause and when we expect to be in touch', 'Our client has asked for a short pause. We will contact you when we have instructions to continue.'), by('Review Date', 10), dates, settle('Confirm Restart', 'other', 'check'), over], owner: [client('Confirm Pause', 'Confirm the pause and its end date in writing, and the risk of the offer expiring', 'As instructed, we have paused your matter. Your mortgage offer has an expiry date that continues to run. Please tell us when you want to restart.'), by('Review Date', 10), settle('Confirm Restart', 'other', 'check')] },
  },
  protected_address: {
    label: 'Client\'s Address To Be Kept Private', group: 'client', sides: ALL, when: 'any', kind: 'vulnerable_client', gate: 'none', severity: 'critical',
    title: 'Client address: not to be disclosed',
    detail: say('Disclose no address or phone number to the other side, a co-owner or the agent: check the contract, transfer and copied emails. The register is public: use a solicitor\'s address for service. If the other owner is also our client, we probably cannot act for both.'),
    steps: { any: [client('Agree Safe Contact', 'Ask for a safe email, number and times; confirm the address is withheld', 'We will not disclose your address to the other side. Please send us an email address only you can see, and a phone number with safe times to call.'), did('Record Our Address For Service', 'Documents', 'shield'), did('Record Email Recipient Check', 'Changes Made', 'people'), ask('partner', 'Refer To Partner: Acting For Both'), proof('Upload Agreed Arrangements')] },
  },
  signs_by_mark: {
    label: 'Client Cannot Read Or Sign In The Usual Way', group: 'client', sides: ALL, when: 'open', kind: 'document_execution_problem', gate: 'completion', severity: 'warning',
    title: 'Execution by client unable to read or sign',
    detail: say('A client who is blind, cannot read English or signs by a mark can execute a deed once it is read over (and interpreted where needed), with an attestation clause to that effect. Another person may sign at their direction, in their presence and that of two witnesses (LP(MP)A 1989 s.1(3)). See the client alone.'),
    steps: { any: [client('Arrange Signing', 'Ask for an appointment to read the documents through, and whether an interpreter is needed', 'We will read each document through with you before you sign. Please tell us when you are available, and whether you need an interpreter or other help.'), did('Record Documents Read Over', 'By Whom, And When', 'people'), did('Record Special Attestation Clause', 'Deeds', 'doc'), settle('Upload Signed Deeds', 'document_reexecuted'), ask('partner', 'Refer To Partner')] },
  },
  severance: {
    label: 'Joint Owner Wants To Sever', group: 'client', sides: ['seller', 'owner'], when: 'open', kind: 'co_ownership_advice', gate: 'none', severity: 'critical',
    title: 'Severance of joint tenancy',
    detail: say('Until severance the survivor takes everything. Written notice is enough (LPA 1925 s.36(2)) without agreement. Register a Form A restriction (form SEV) to prevent a sale by a sole survivor. If both owners are our clients, they now conflict and we probably cannot act for both. Recommend a new will.'),
    steps: { any: [client('Advise Client', 'Explain the separate share, that the notice cannot be reversed alone, and the need for a will', 'On your death your share of the property would pass automatically to the other owner. A notice of severance gives you a separate share that passes under your will, which you should make or update now. Please confirm you want us to serve it.'), did('Record Notice Of Severance', 'Date And Method Of Service', 'doc'), did('Record SEV Application', 'Application Reference', 'case'), ask('partner', 'Refer To Partner: Acting For Both'), proof('Upload Notice And Form A')] },
  },
  missing_owner: {
    label: 'Co-Owner Cannot Be Found', group: 'client', sides: ['seller', 'owner'], when: 'pre', kind: 'document_execution_problem', gate: 'exchange', severity: 'critical',
    title: 'Missing co-owner',
    detail: say('No sale or charge without them. After reasonable tracing, the court can appoint a trustee (Trustee Act 1925 s.41), make a vesting order or order a sale (TOLATA 1996 s.14), and direct where the missing share is held. Allow months.'),
    steps: { any: [client('Request Contact Details', 'Ask for the owner\'s last address, family, employer and contact; explain the court route', 'We cannot complete without the other owner or a court order. Please send us their last known address, phone number, email, employer and family contacts. If they cannot be found, a court application usually takes several months.'), other('Notify Other Side', 'Give notice of a delay while a co-owner is traced, without details about them', 'One of the owners has not been available to sign. We are dealing with this and will update you on timing.'), did('Record Tracing Agent\'s Findings', 'Agent And Findings', 'search'), did('Record Court Application', 'Claim Number', 'case'), proof('Upload Court Order'), settle('Record Owner Found And Signed', 'document_reexecuted', 'check'), over] },
  },
  iva_dro: {
    label: 'Client Has An IVA Or Debt Relief Order', group: 'death', sides: ALL, when: 'open', kind: 'bankruptcy_insolvency', gate: 'exchange', severity: 'critical',
    title: 'Client IVA or debt relief order',
    detail: { buyer: 'An IVA does not prevent a purchase, but may require the supervisor\'s agreement. Tell the lender. Ask whether any purchase money is due to creditors.', any: 'The supervisor must usually agree to the sale or remortgage and state the sum due to them. Check the register for a restriction in their favour.' },
    steps: { seller: [client('Request Arrangement', 'Ask for the arrangement and the supervisor\'s contact details', 'Please send us your IVA or debt relief order, and its supervisor\'s name and contact details. They may have to agree to the sale and may be entitled to some of the proceeds.'), did('Record Supervisor\'s Agreement', 'Requirements, And Amount Payable To Them', 'people'), settle('Upload Supervisor\'s Consent', 'insolvency_cleared')], any: [client('Request Arrangement', 'Ask for the arrangement and the supervisor\'s contact details', 'Please send us your IVA or debt relief order, and the name and contact details of its supervisor. We need to check whether their agreement is required.'), did('Record Supervisor\'s Agreement', 'Requirements', 'people'), lender('Report the arrangement and ask whether the lender will still lend', 'One of the borrowers has an individual voluntary arrangement or debt relief order. Please confirm whether you are content to proceed.'), settle('Upload Supervisor\'s Consent', 'insolvency_cleared')] },
  },
  visa_status: {
    label: 'Mortgage Offer Depends On Visa', group: 'mortgage', sides: ['buyer'], when: 'open', kind: 'mortgage_condition_outstanding', gate: 'completion', severity: 'warning',
    title: 'Mortgage condition: immigration status',
    detail: say('Lenders often require a minimum period on the visa at completion, or a larger deposit. Report any expiry or change before completion. Time abroad also decides the 2% non-resident Stamp Duty surcharge.'),
    steps: { any: [client('Request Immigration Status', 'Ask for a share code or visa with its expiry date, and notice of any change', 'Your mortgage offer depends on your immigration status. Please send us your share code or visa, showing its expiry date, and tell us immediately of any change before completion.'), lender('Confirm the visa type and expiry date and ask whether the condition is met', 'We have seen the borrower\'s current visa. Please confirm that the immigration condition in your offer is met.', 'Confirm Status To Lender'), settle('Confirm Condition Met', 'condition_satisfied', 'check'), answered] },
  },
  // ── Money and mortgage ──
  down_valuation: {
    label: 'Lender Valued Below The Price', group: 'mortgage', sides: ['buyer'], when: 'pre', kind: 'valuation_issue', gate: 'exchange', severity: 'critical',
    title: 'Down-valuation by lender',
    detail: say('The loan is based on the valuation, leaving a shortfall. Do not exchange until it is covered by a price reduction, the client\'s own money (with proof of source), a successful challenge through the broker or a new lender.'),
    steps: { any: [client('Advise Client On Options', 'Explain the shortfall and the options: lower price, own money, a challenge or another lender', 'Your lender has valued the property below the agreed price and will lend less. You can ask for a price reduction, pay the difference, challenge the valuation through your broker with recent local sale prices, or change lender. Please tell us which you prefer, and do not commit until the shortfall is covered.'), other('Request Price Reduction', 'Report the valuation and ask for a price reduction', 'Our client\'s lender has valued the property below the agreed price. Please take your client\'s instructions on a reduction.'), cut, settle('Record Client Paying Difference', 'buyer_covers_shortfall', 'money'), { id: 'pof', kind: 'action', label: 'Request Proof Of Extra Funds', icon: 'money', command: 'request_proof_of_funds', fields: [{ key: 'noteToClient', label: 'Details Needed', type: 'note' }], log: 'Proof of funds requested' }, settle('Record Revised Valuation', 'revaluation_upheld', 'check'), settle('Record Change Of Lender', 'new_lender', 'case'), over] },
  },
  ported_mortgage: {
    label: 'Client Porting Their Mortgage', group: 'mortgage', sides: DEAL, when: 'open', kind: 'mortgage_condition_outstanding', gate: 'completion', severity: 'warning',
    title: 'Mortgage porting: linked sale and purchase',
    detail: { buyer: 'Sale and purchase must complete together or within the lender\'s permitted gap (often 30 to 90 days). Otherwise the early repayment charge is payable, though it may be refundable. Extra borrowing is usually a separate part on its own rate. Check the offer states it is a port.', seller: 'The redemption figure usually includes the early repayment charge. Ask for a figure without it for same-day completion, or the refund procedure if there is a gap. Budget for the charge until the lender confirms in writing.' },
    steps: { any: [lender('Ask for confirmation of the port, the longest gap allowed and the charge refund procedure', 'Our client is porting the mortgage. Please confirm the longest gap allowed between redemption and the new advance, and whether the early repayment charge is waived or refunded.', 'Request Porting Terms'), client('Advise Client On Gap', 'Explain when the early repayment charge applies', 'An early repayment charge applies unless your sale and purchase complete on the same day or within your lender\'s permitted gap. If there is a gap, you may have to pay it and reclaim it. Please tell us if either date may change.'), dates, settle('Record Lender\'s Terms', 'lender_confirmed'), settle('Confirm Completion Within Gap', 'condition_satisfied', 'check')] },
  },
  raising_money: {
    label: 'Loan Raises Extra Money', group: 'mortgage', sides: ['owner'], when: 'open', only: ['remortgage', 'transfer_of_equity'], kind: 'co_ownership_advice', gate: 'completion', severity: 'warning',
    title: 'Additional borrowing: purpose and benefit',
    detail: say('Check the purpose matches what the lender was told, and report any difference. Borrowing for one owner only (their business or debts) raises undue influence (RBS v Etridge): the other needs independent legal advice, face to face and alone, and the lender needs the solicitor\'s certificate.'),
    steps: { any: [client('Request Purpose Of Borrowing', 'Ask what the extra borrowing is for and whether every owner benefits', 'Your new mortgage is larger than your existing one. Please tell us what the extra money is for and whether all owners benefit. We must check this matches your mortgage application.'), lender('Report the purpose of the extra money if it differs from the application', 'We are instructed that the additional borrowing is for the following purpose: {issue}. Please confirm you are content to proceed.'), did('Record Independent Advice', 'Person Advised, And Solicitor', 'people'), proof('Upload Certificate Of Advice'), settle('Confirm All Owners Benefit', 'accepted_as_is', 'check')] },
  },
  owner_occupiers: {
    label: 'Other Adults Live At The Property', group: 'mortgage', sides: ['owner'], when: 'open', only: ['remortgage', 'transfer_of_equity'], kind: 'occupier_consent', gate: 'completion', severity: 'warning',
    title: 'Adult occupiers: consent to mortgage',
    detail: say('An occupier aged 17 or over who is not a borrower may have rights that bind the lender (LRA 2002 Sch.3 para.2). Each signs the lender\'s consent or deed of postponement after being told to take independent legal advice. We do not act for them.'),
    steps: { any: [client('Request Occupier Details', 'Ask for the name, date of birth and relationship of each occupier aged 17 or over not on the mortgage', 'Everyone aged 17 or over who lives at the property and is not on the new mortgage must sign your lender\'s consent form. Please send us their full names, dates of birth and relationship to you.'), did('Record Consent Forms Sent', 'Recipients, And Independent Advice Recommended', 'people'), lender('Report the occupiers and ask for the consent form', 'The following adults live at the property and are not borrowers: {issue}. Please send us your form of consent for them to sign.', 'Request Lender\'s Consent Form'), settle('Upload Signed Consents', 'consent_obtained'), settle('Confirm No Other Occupiers', 'condition_satisfied', 'check')] },
  },
  lifetime_mortgage: {
    label: 'Lifetime Mortgage (Equity Release)', group: 'mortgage', sides: ['owner', 'buyer'], when: 'open', kind: 'mortgage_condition_outstanding', gate: 'completion', severity: 'critical',
    title: 'Equity release: advice in person and solicitor\'s certificate',
    detail: say('Equity Release Council rules: advice in person by the client\'s own solicitor, alone if there is concern about pressure or understanding. Cover rolled-up interest, no negative equity, benefits, care, inheritance, moving home and early repayment. Other occupiers sign a waiver after independent legal advice. Any existing mortgage is repaid first.'),
    steps: { any: [client('Arrange Advice Meeting', 'Arrange a meeting in person and suggest they speak to family first', 'We must advise you in person on equity release: its cost over time and its effect on your benefits and inheritance. Please tell us when you are available. You may wish to speak to your family first.'), did('Record Advice Given In Person', 'Date, Place And Those Present', 'people'), did('Record Occupier Waivers', 'Occupiers, And Their Advisers', 'people'), proof('Upload Solicitor\'s Certificate'), settle('Confirm Lender\'s Conditions Met', 'condition_satisfied', 'check'), over] },
  },
  private_lender: {
    label: 'Private Or Specialist Lender', group: 'mortgage', sides: ['buyer', 'owner'], when: 'open', kind: 'lender_approval', gate: 'completion', severity: 'warning',
    title: 'Lender outside the UK Finance Handbook',
    detail: say('The lender\'s own instructions govern what we check and report. A family or private lender needs its own solicitor, ID and source of funds checks, and a registered charge. Lending to a consumer on a home as a business needs FCA authorisation.'),
    steps: { any: [lender('Ask for written instructions, the lender\'s solicitor and the form of charge', 'Please send us your written instructions, your solicitor\'s details and the form of mortgage deed you require.', 'Request Lender\'s Instructions'), did('Record Lender ID And Funds Check', 'Evidence Seen', 'shield'), client('Advise Client On Terms', 'Explain the rate, repayment date, default and the lender\'s separate solicitor', 'Your lender does not use the standard mortgage rules. Please check the interest rate, repayment date and consequences of default. The lender has its own solicitor; we act only for you.'), settle('Confirm Instructions Followed', 'lender_confirmed'), settle('Record Change Of Lender', 'new_lender', 'case')] },
  },
  staged_release: {
    label: 'Loan Paid In Stages (Self-Build)', group: 'mortgage', sides: ['buyer'], when: 'open', kind: 'mortgage_condition_outstanding', gate: 'completion', severity: 'warning',
    title: 'Self-build: staged release of loan',
    detail: say('Check the first stage covers the land price; later stages follow inspection. Check planning permission and conditions, a warranty or architect\'s certificate, and services. The Community Infrastructure Levy self-build exemption must be granted before work starts or it is lost.'),
    steps: { any: [lender('Ask for the first stage payment and the conditions of each later one', 'Please confirm the amount to be released on completion and your requirements for each later stage.', 'Request Stage Payments'), client('Advise Client On Stages', 'Explain the first payment, what they must fund, and the CIL exemption deadline', 'Only the first stage of your loan is available on completion. Please confirm you can fund the rest of the land price and the first works. If your council charges the Community Infrastructure Levy, your self-build exemption must be confirmed before work starts or it is lost.'), proof('Upload Planning Permission And Warranty'), settle('Confirm First Stage Covers Price', 'condition_satisfied', 'check')] },
  },
  company_charge: {
    label: 'Company Giving A Mortgage', group: 'mortgage', sides: ['buyer', 'owner'], when: 'any', kind: 'other', gate: 'none', severity: 'critical', dueInDays: 21, dueFrom: 'Date Charge Created',
    title: 'Company charge: registration at Companies House within 21 days',
    detail: say('Register within 21 days of the day after creation (Companies Act 2006 s.859A). If missed, the charge is void against a liquidator and creditors, the loan is repayable at once and only the court can extend time. Lodge on completion and send the certificate with the AP1.'),
    steps: { any: [did('Record MR01 Filing', 'Filing Reference And Date', 'case'), proof('Upload Certificate Of Registration'), lender('Confirm the charge is registered at Companies House', 'We confirm the charge has been registered at Companies House.', 'Notify Lender'), ask('colp', 'Refer Missed Deadline To COLP')] },
  },
  // ── The property and its title ──
  freehold_flat: {
    label: 'Freehold Flat Or Maisonette', group: 'property', sides: ALL, when: 'pre', kind: 'title_defect', gate: 'exchange', severity: 'critical',
    title: 'Freehold flat: unenforceable repair obligations',
    detail: { any: 'Repair and contribution covenants do not bind later freeholders (Rhone v Stephens). Most lenders refuse, and indemnity insurance alone rarely satisfies them. The remedy is a lease of each flat, with the freehold in a shared company or cross-leases.' },
    steps: { buyer: [lender('Report the freehold flat and ask whether the lender will accept it and on what terms', 'The property is a freehold flat or maisonette. Please confirm whether you will lend on it and, if so, your requirements.'), other('Request Leases', 'Ask for leases or a shared freehold before completion, and any mutual covenants', 'The property is a freehold flat. Please confirm the arrangements for repair, insurance and support, and whether your client will put leases in place before completion.'), client('Advise Client', 'Explain that freehold flats are hard to mortgage and repairs cannot be enforced', 'This flat is freehold, so the other owners cannot be made to repair the building or share the cost. Most lenders will not lend on it, which affects resale. We have asked the seller to correct this before you commit.'), settle('Upload New Leases Or Deed', 'deed_or_declaration'), accepts, over], any: [client('Advise Client On Leases', 'Explain that most lenders refuse freehold flats and that leases would cure it', 'Your flat is freehold, and most lenders will not lend on one. Leases agreed with the other flat\'s owner would resolve this. Please tell us whether they would agree, and send us any agreement on repairs and insurance.'), settle('Upload New Leases Or Deed', 'deed_or_declaration'), policy, ask('partner', 'Refer To Partner')] },
  },
  crossover_lease: {
    label: 'Two Flats Each Owning The Other\'s Freehold', group: 'property', sides: ALL, when: 'pre', kind: 'title_defect', gate: 'exchange', severity: 'warning',
    title: 'Crossover (Tyneside) leases: two titles',
    detail: say('Each owner holds their own lease and the other flat\'s freehold. Both titles must be sold, bought and charged together, or the lease becomes unenforceable. Lodge identity evidence for both.'),
    steps: { buyer: [other('Request Both Titles', 'Ask for official copies of both titles, and that both are in the contract', 'This appears to be a crossover lease. Please send us official copies of your client\'s leasehold title and of the other flat\'s freehold title, and confirm both are in the sale.'), lender('Report the crossover lease and confirm both titles will be charged', 'The property is held on a crossover lease: the borrower will own the flat\'s lease and the other flat\'s freehold. Your charge will cover both titles. Please confirm you are content.'), did('Record Both Titles In Contract, Transfer And Mortgage', 'Title Numbers', 'doc'), proof('Upload Both Titles')], any: [did('Record Both Titles In Documents', 'Title Numbers', 'doc'), client('Request Freehold Papers', 'Explain that they own the freehold of the other flat and ask for any papers about it', 'You own the lease of your flat and the freehold of the other flat, and must transfer both. Please send us any papers on the other flat, including its insurance and letters with its owner.'), proof('Upload Both Titles')] },
  },
  coach_house: {
    label: 'Coach House Over Garages', group: 'property', sides: DEAL, when: 'pre', kind: 'title_defect', gate: 'exchange', severity: 'warning',
    title: 'Coach house: garages let to others',
    detail: say('The garages are usually let on long leases. Check who insures (normally the coach house owner), the garage owners\' contributions, support and repair. Report the lettings to the lender.'),
    steps: { buyer: [other('Request Garage Leases', 'Ask for the garage leases, building insurance schedule and contributions', 'Please send us the garage leases and the insurance schedule for the whole building, and confirm how the garage owners contribute.'), lender('Report the garages let on long leases', 'The property is a coach house above garages let on long leases. Please confirm you are content to proceed.'), client('Advise Client On Obligations', 'Explain the duty to insure the whole building and collect contributions', 'You will own the whole building, including garages let to others. You must insure all of it and collect the garage owners\' contributions. We have asked for the leases to confirm the amounts.'), proof('Upload Garage Leases'), accepts], any: [client('Request Garage Papers', 'Ask for the garage leases, insurance and contributions received', 'Please send us the leases of the garages under your home, your buildings insurance schedule, and a note of what the garage owners pay towards it.'), proof('Upload Garage Leases')] },
  },
  telecoms_wayleave: {
    label: 'Mast, Pylon Or Cable On The Land', group: 'property', sides: ALL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Wayleave or telecoms agreement',
    detail: say('A wayleave is usually personal, with a small annual rent; an easement is permanent. Telecoms Code rights bind a buyer even if unregistered (Communications Act 2003 Sch.3A) and take at least 18 months\' notice to end. Some lenders refuse homes near pylons or masts.'),
    steps: { buyer: [other('Request Agreement', 'Ask for the wayleave, easement or telecoms agreement, the rent and who receives it', 'There is equipment on or over the property. Please send us the agreement for it, and confirm the amount paid, when and to whom.'), lender('Report the equipment and the associated rights', 'There is electricity or telecoms equipment on or near the property. Please confirm you are content to proceed.'), client('Advise Client', 'Explain the operator\'s rights to keep equipment and enter, and what it pays', 'The owner of a pole, cable or mast on or near the property has the right to keep it there and to enter the land to maintain it. We have asked for the agreement and will report the terms and payments to you.'), proof('Upload Agreement'), answered, accepts], any: [client('Request Agreement', 'Ask for the agreement and the last payment', 'Please send us any agreement for the pole, cable or mast on your land, and details of the last payment you received.'), proof('Upload Agreement')] },
  },
  waterside: {
    label: 'Beside A River, Canal Or The Sea', group: 'property', sides: DEAL, when: 'pre', kind: 'environmental_risk', gate: 'exchange', severity: 'warning',
    title: 'Waterside property: bank, flooding and boundary',
    detail: say('The owner maintains the bank and watercourse, usually to the middle of the stream. Check liability for walls, drainage board rates, mooring and fishing rights, a moving boundary, and the cost of flood insurance. On the coast, check the shoreline management plan.'),
    steps: { buyer: [enquiry, client('Request Insurance Quote', 'Ask for a flood insurance quote and explain a riverside owner\'s duties', 'The property adjoins water. Before you commit, please obtain a buildings insurance quote that includes flooding, and check the excess. You would also have to maintain the bank and keep the water flowing.'), lender('Report the waterside position and flood risk', 'The property adjoins water. Insurance including flood cover is being confirmed. Please confirm you are content to proceed.'), proof('Upload Insurance Quote'), settle('Upload Bank Survey', 'specialist_report_clear'), accepts, over], any: [client('Request Flood And Insurance Details', 'Ask about floods, insurance and repairs to the bank', 'Please tell us whether the property has ever flooded and who repairs the bank or wall, and send us your buildings insurance schedule.'), proof('Upload Client\'s Papers')] },
  },
  conservation_covenant: {
    label: 'Conservation Covenant Or Biodiversity Land', group: 'property', sides: DEAL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Conservation covenant or biodiversity net gain obligation',
    detail: say('A conservation covenant (Environment Act 2021 Part 7) is a local land charge binding later owners, often for 30 years or indefinitely. Biodiversity net gain land must be managed to a plan for at least 30 years. Establish the land affected, duties, cost and monitoring.'),
    steps: { buyer: [other('Request Covenant And Plan', 'Ask for the covenant, its plan, the management plan and proof of compliance', 'The search shows a conservation covenant or biodiversity obligation. Please send us the agreement with its plan, the management plan and proof of your client\'s compliance.'), client('Advise Client On Restrictions', 'Explain the land affected, the restrictions and the maintenance duty', 'Part of the land is subject to a nature conservation obligation, which may restrict building or changes and require long-term management. We have asked for the details. Please tell us of any plans for that land.'), proof('Upload Agreement'), accepts, over], any: [client('Request Agreement', 'Ask for the agreement and the compliance records', 'Please send us the agreement for the protected land and any reports or inspection records since it was signed.'), proof('Upload Agreement')] },
  },
  past_gift: {
    label: 'Gift Or Cheap Sale In The Last Five Years', group: 'property', sides: ALL, when: 'pre', kind: 'undervalue_transfer', gate: 'exchange', severity: 'critical',
    title: 'Transaction at an undervalue within five years',
    detail: say('The transfer can be set aside if the donor becomes bankrupt within five years (Insolvency Act 1986 ss.339, 341). A later buyer for value in good faith is mostly protected (s.342), but lenders want bankruptcy searches against the donor, a declaration of solvency made at the time, or indemnity insurance.'),
    steps: { buyer: [other('Request Gift Evidence', 'Ask for the transfer, any declaration of solvency and indemnity insurance', 'The register suggests a transfer at less than market value within the last five years. Please send us the declaration of solvency made at the time, or confirm your client will provide an indemnity policy.'), lender('Report the transaction at an undervalue within five years', 'The property was transferred at less than its value within the last five years. We propose to rely on a declaration of solvency or an indemnity policy. Please confirm you are content.'), did('Record Bankruptcy Search Against Donor', 'Result And Date', 'search'), policy, proof('Upload Declaration Of Solvency')], any: [client('Request Gift Evidence', 'Ask who made the gift, when, whether they had debts, and for any declaration', 'You received the property as a gift or for less than its value within the last five years. Please tell us who transferred it and send us any statement they signed about their finances. The buyer or lender will require this.'), did('Record Bankruptcy Search Against Donor', 'Result And Date', 'search'), policy, proof('Upload Declaration Of Solvency')] },
  },
  shared_drive: {
    label: 'Shared Drive, Path Or Drain', group: 'property', sides: DEAL, when: 'pre', kind: 'missing_easement', gate: 'exchange', severity: 'warning',
    title: 'Shared drive, path or drain: rights and maintenance',
    detail: say('Check for a registered right covering every use needed (on foot, vehicles, pipes), a binding repair obligation, and others\' rights over our land. A duty to pay does not pass automatically between freeholders. Long use can create a right after 20 years.'),
    steps: { buyer: [other('Request Right And Costs', 'Ask for the deed granting the right, who repairs, recent costs and any dispute', 'Please identify the right your client relies on for the shared drive, path or drain, and confirm who repairs it, the cost in the last five years and any dispute.'), client('Request Client\'s Inspection', 'Ask for an inspection of the access and explain the repair position', 'The property shares a drive, path or drain with others. Please check on your next visit who uses it, its condition and whether anything blocks it. We are checking your right of use and who pays for repairs.'), settle('Upload Deed Or Declaration', 'deed_or_declaration'), policy, proof('Confirm Right In Title'), accepts], any: [client('Request History Of Use', 'Ask who uses and repairs it and about disputes', 'Please tell us who uses the shared drive, path or drain, who has paid for repairs, and whether there has been any dispute about it.'), settle('Upload Declaration Of Use', 'deed_or_declaration'), policy, proof('Upload Client\'s Papers')] },
  },
  estate_scheme: {
    label: 'Estate Management Scheme', group: 'property', sides: DEAL, when: 'pre', kind: 'missing_consent', gate: 'exchange', severity: 'warning',
    title: 'Estate management scheme: consents and charges',
    detail: say('Enfranchised houses on some estates (Hampstead Garden Suburb, Grosvenor, Dulwich) remain under a scheme approved under the Leasehold Reform Act 1967 s.19. Works need its consent as well as planning permission, and there is an annual charge. Check consent for past works.'),
    steps: { buyer: [other('Request Scheme Papers', 'Ask for the scheme, proof the charge is paid, and consents for past works', 'The property is subject to an estate management scheme. Please send us a copy, a receipt for the latest charge, and the scheme\'s consent for any alterations.'), client('Advise Client On Scheme', 'Explain that works need the scheme\'s consent and that there is an annual charge', 'The property is subject to an estate management scheme. External changes need its consent as well as planning permission, and there is an annual charge. Please tell us of any planned work.'), settle('Upload Consent', 'consent_obtained'), settle('Record Retrospective Consent', 'retrospective_consent'), policy, accepts], any: [client('Request Scheme Papers', 'Ask for the last bill and any consents', 'Please send us your latest estate charge bill and the estate\'s consent for any work you have carried out.'), settle('Upload Consent', 'consent_obtained'), settle('Record Retrospective Consent', 'retrospective_consent'), policy] },
  },
  sale_of_part: {
    label: 'Sale Of Part', group: 'property', sides: DEAL, when: 'pre', kind: 'contract_term', gate: 'exchange', severity: 'critical',
    title: 'Sale of part: plan, rights and lender\'s release',
    detail: { seller: 'Use a TP1 with a plan to HM Land Registry standards. Settle the rights over each part (access, pipes, light) and new covenants. The lender must agree to release this part (DS3) and may require some of the price. Check planning permission for the split and any overage.', buyer: 'Check the TP1 and plan grant every right needed over the retained land, the new covenants are acceptable, and the seller\'s lender will release this part (DS3). Make the priority search on form OS2 with the plan. Address and council tax entries may be new.' },
    steps: { seller: [client('Request Plan And Rights', 'Ask for a scale plan, the rights needed and the restrictions on the buyer', 'Please send us an accurate scale plan showing the new boundary. Please also tell us which drives, pipes, cables or drains cross it, and any restrictions you want on the buyer\'s use.'), lender('Ask the lender to release the part being sold (DS3), and on what terms', 'Our client is selling part of the charged property, as shown on the attached plan. Please confirm you will release it with a DS3, and any payment you require.', 'Request Lender\'s Release'), did('Record TP1 Drafted', 'Drafted By', 'doc'), did('Record Plan Compliance', 'Checked By', 'search'), settle('Record Lender\'s Agreement To Release', 'lender_confirmed')], buyer: [other('Request TP1 And Rights', 'Ask for a compliant plan, the rights granted and reserved, and the lender\'s release', 'Please send us the TP1 with a plan that meets HM Land Registry\'s requirements, and confirm the rights granted over the retained land and that the lender will give a DS3.'), client('Request Client\'s Plan Check', 'Ask the client to check the plan against the land on the ground', 'Please check the plan against what you saw on site, including the boundary, access, pipes and cables, and tell us of any difference.'), did('Record TP1 Rights Check', 'Access, Services, Support', 'check'), settle('Record Agreed TP1 And Plan', 'deed_of_variation'), accepts, over], any: [ask('partner', 'Refer To Partner')] },
  },
  contents_dispute: {
    label: 'Dispute Over Contents', group: 'deal', sides: DEAL, when: 'pre', kind: 'disclosure_concern', gate: 'exchange', severity: 'warning',
    title: 'Fixtures and contents: not agreed',
    detail: say('The TA10 forms part of the contract: settle it before exchange. Fixtures pass with the land; contents only if listed. Separate items must be at a fair second-hand price: inflating it to reduce Stamp Duty is tax evasion.'),
    steps: { buyer: [other('Send List To Seller', 'List what our client expects to be included and ask for an amended TA10', 'Our client understood the following is included: {issue}. Please confirm, and send us an amended TA10.'), client('Request Client\'s List', 'Ask what the client was told was included and how important each item is', 'The seller\'s list does not match what you expected to be included. Please tell us which items you were told would stay, and how important each is to you.'), cut, proof('Upload Amended TA10'), accepts], seller: [client('Agree List With Client', 'Ask the client to confirm what is included and excluded', 'The buyer says the following should be included: {issue}. Please tell us which items you are leaving, and which you would sell and at what price.'), other('Send Amended List', 'Confirm what our client will leave and send the amended TA10', 'We confirm our client\'s position on the items you raise. An amended TA10 is enclosed.'), proof('Upload Amended TA10')] },
  },
  // ── What the client plans to do with it ──
  buyer_plans: {
    label: 'Plans To Extend, Let Or Run A Business', group: 'plans', sides: ['buyer'], when: 'pre', kind: 'restrictive_covenant', gate: 'exchange', severity: 'warning',
    title: 'Client\'s intended use: title and planning restrictions',
    detail: say('Compare the plans with the covenants, lease, planning (and any Article 4 direction), mortgage and insurance. A covenant may need the beneficiary\'s consent, a policy (not after contact with them) or the Upper Tribunal (LPA 1925 s.84). Planning permission does not override it.'),
    steps: { any: [client('Request Client\'s Plans', 'Ask what they intend, when, and whether they would buy without it', 'Please tell us what you plan to do with the property (building work, letting, a business), when, and whether you would still buy if it were not possible. We will check your plans against the title and planning rules.'), enquiry, client('Report Findings', 'State which plans are permitted, need consent or are not possible', 'We have checked your plans against the title. {issue}. Planning permission alone may not be enough. Please confirm how you want to proceed.'), settle('Upload Consent', 'retrospective_consent'), policy, settle('Confirm Plans Permitted', 'other', 'check'), accepts, over] },
  },
  planning_running_out: {
    label: 'Relying On Unused Planning Permission', group: 'plans', sides: ['buyer'], when: 'pre', kind: 'planning_permission_missing', gate: 'exchange', severity: 'warning',
    title: 'Unimplemented planning permission: expiry and conditions',
    detail: say('Permission lapses if work has not begun in time (usually three years) and cannot simply be extended. Work begun before pre-commencement conditions are discharged does not count. Check copyright in the drawings, Community Infrastructure Levy, section 106 and biodiversity net gain.'),
    steps: { any: [other('Request Permission And Conditions', 'Ask for the decision notice, plans, discharged conditions, CIL, s.106 and rights in the drawings', 'Our client is relying on the planning permission. Please send us the decision notice and plans, proof of discharged conditions and any CIL notices or section 106 agreement, and confirm the drawings can be assigned.'), client('Advise Client On Time Limit', 'State when the permission lapses, what must be done first and the likely cost', 'Your planning permission has an expiry date, and some conditions must be met before work starts. If it expires, a new application may be refused. We are confirming the date and the costs.'), by('Planning Permission Expiry', 60), proof('Upload Permission And Discharged Conditions'), cut, accepts, over] },
  },
  annexe: {
    label: 'Annexe', group: 'plans', sides: DEAL, when: 'pre', kind: 'planning_permission_missing', gate: 'exchange', severity: 'warning',
    title: 'Annexe: planning conditions, council tax and mortgage',
    detail: say('Planning conditions often restrict an annexe to use with the main house, so it cannot be let or sold separately. Check its council tax band, utilities and building regulations history. The mortgage may prohibit letting. Stamp Duty can also depend on it.'),
    steps: { buyer: [other('Request Annexe Papers', 'Ask for planning conditions, building regulations certificate, council tax band and occupation history', 'Please send us the planning permission and completion certificate for the annexe, and confirm its council tax band and who has used it.'), client('Request Intended Use', 'Ask who will live in it and explain that letting may be prohibited', 'Please tell us how you plan to use the annexe. Planning conditions and your mortgage may restrict it to use as part of your own home and prohibit letting.'), lender('Report the annexe and its intended use', 'The property includes an annexe. Please confirm you are content with its intended use.'), proof('Upload Annexe Papers'), policy, accepts], any: [client('Request Annexe Papers', 'Ask for the permissions and how it was used', 'Please send us the planning and building regulations papers for the annexe, and tell us who has used it and whether it has a separate council tax bill.'), proof('Upload Annexe Papers'), policy] },
  },
  loft_basement: {
    label: 'Loft Or Basement Room Without Sign-Off', group: 'plans', sides: DEAL, when: 'pre', kind: 'building_regs_missing', gate: 'exchange', severity: 'critical',
    title: 'Loft or basement conversion: no building regulations certificate',
    detail: say('The issue is safety: fire escape, stairs, floors and damp. Without a certificate it should not be called a bedroom, which affects the lender\'s valuation. Regularisation needs an inspection and may mean opening up. Insurance covers enforcement only.'),
    steps: { buyer: [other('Request Building Regulations Certificate', 'Ask for the conversion date and the building regulations or regularisation certificate', 'Please send us the building regulations completion certificate for the converted room, or confirm when the work was done and whether your client will apply for a regularisation certificate.'), client('Warn Client', 'Explain the safety risk and recommend a surveyor\'s inspection', 'One of the rooms was converted without building regulations approval. It may not be safe to sleep in and may be worth less than an approved bedroom. We recommend a surveyor checks the stairs, floor and fire escape before you commit.'), lender('Report that the room has no building regulations certificate', 'A loft or basement room has no building regulations certificate and may have been valued as a bedroom. Please confirm you are content to proceed.'), settle('Upload Regularisation Certificate', 'regularisation_certificate'), cut, policy, accepts, over], any: [client('Request Building Regulations Certificate', 'Ask when and by whom it was done, and explain the options', 'The buyer will ask for the building regulations certificate for your converted room. Please send it, or tell us when and by whom the work was done. Without one, the options are an application to the council or insurance.'), settle('Upload Regularisation Certificate', 'regularisation_certificate'), policy, proof('Upload Building Regulations Certificate')] },
  },
  wales_planning: {
    label: 'Property In Wales', group: 'plans', sides: DEAL, when: 'pre', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Property in Wales: differences in law',
    detail: say('Land Transaction Tax, not Stamp Duty (30 days to file). Planning enforcement: four years for building work and change to a single home, not England\'s ten. New homes: sustainable drainage approval. Septic tanks: registration with Natural Resources Wales. Lettings: Renting Homes (Wales) Act 2016, six months\' notice, and Rent Smart Wales registration.'),
    steps: { any: [did('Record Welsh Law Check', 'Points That Applied', 'check'), did('Record Date Of Building Work', 'Date Of Work, And Whether The Welsh Time Limit Has Passed', 'calendar'), other('Request Drainage Approval', 'Ask for the sustainable drainage approval: needed since January 2019 for more than one home, or 100 square metres or more', 'If the property was built since January 2019 as one of several homes, or is 100 square metres or more, please send the council\'s sustainable drainage approval, and confirm who maintains the drainage and the cost.'), client('Advise Client On Welsh Law', 'Explain Land Transaction Tax and any other Welsh law that affects them', 'The property is in Wales. Purchases are subject to Land Transaction Tax, and the rules on letting and drainage differ from England\'s. We will report any point that affects you.'), enquiry, settle('Confirm Nothing Further Applies', 'other', 'check')] , seller: [did('Record Welsh Law Check', 'Points That Applied', 'check'), settle('Confirm Nothing Further Applies', 'other', 'check')] },
  },
  // ── Construction, services ──
  no_warranty: {
    label: 'Under Ten Years Old: Warranty', group: 'build', sides: DEAL, when: 'pre', kind: 'document_missing', gate: 'exchange', severity: 'critical',
    title: 'New-build warranty or consultant\'s certificate: built or converted within ten years',
    detail: say('Most lenders require a recognised new-home warranty or a professional consultant\'s certificate. Cover passes to a buyer, except for faults the seller knew about. Check building regulations sign-off and claims. A consultant\'s certificate lasts six years and is only as good as their insurance.'),
    steps: { buyer: [other('Request Warranty', 'Ask for the warranty or consultant\'s certificate, and any claims', 'The property was built or converted within the last ten years. Please send us the new-home warranty certificate and policy, or the consultant\'s certificate, and details of any claims.'), lender('Report the warranty or certificate available and ask whether it is acceptable', 'The property is under ten years old. We have been given the following: {issue}. Please confirm this is acceptable.'), client('Advise Client On Cover', 'Explain the remaining warranty period and its exclusions', 'The property is under ten years old and should have a building warranty. We have asked for it, to confirm the remaining period and your lender\'s approval. It excludes faults the seller already knew about.'), settle('Upload Warranty', 'received'), policy, accepts, over], any: [client('Request Warranty', 'Ask for the certificate, policy and claims', 'Your home is less than ten years old, so the buyer will require the building warranty. Please send us the certificate and policy, and details of any claims.'), settle('Upload Warranty', 'received'), policy] },
  },
  estate_roads: {
    label: 'Estate Roads Or Sewers Not Adopted', group: 'build', sides: DEAL, when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'warning',
    title: 'Unadopted roads or sewers',
    detail: say('Until adoption, frontagers can be charged for making up. Look for an agreement with a bond (Highways Act 1980 s.38, Water Industry Act 1991 s.104), or ask for a retention. If private, there should be a right of way and a management company with a known charge.'),
    steps: { buyer: [other('Request Agreements And Bonds', 'Ask for the s.38 and s.104 agreements, the bonds and the expected adoption date', 'The roads or sewers are not adopted. Please send us the section 38 and section 104 agreements with their bonds, and confirm the expected adoption date.'), client('Advise Client', 'Explain the possible charge if never adopted, and the protection available', 'The road or sewer serving the property has not been adopted by the council or water company. If it never is, the owners may have to pay. We are checking whether a bond covers this.'), lender('Report that the roads or sewers are not adopted and the protection available', 'The roads or sewers serving the property are not adopted. Please confirm you are content to proceed.'), proof('Upload Agreement And Bond'), policy, accepts], any: [client('Request Adoption Papers', 'Ask for anything from the developer about adoption', 'Please send us anything the developer gave you about the adoption of the road and sewers, and details of any charge you pay towards them.'), proof('Upload Agreement And Bond'), policy] },
  },
  conversion_pcc: {
    label: 'Developer Out Of Business', group: 'build', sides: ['buyer'], when: 'open', retired: true, kind: 'bankruptcy_insolvency', gate: 'completion', severity: 'critical',
    title: 'Developer insolvency',
    detail: say('Send no more money. Before exchange, withdraw or deal only with the insolvency practitioner. After exchange, the warranty usually protects the deposit up to a limit, and an administrator can decide not to complete. Claim at once, tell the lender, and check who holds the deposit and in what capacity.'),
    steps: { any: [client('Notify Client', 'Report the insolvency, tell the client to pay nothing, and explain the warranty claim', 'The developer is insolvent. Do not pay them anything. We are finding out who is in control and whether the home will be finished. If necessary, we will claim any deposit under your building warranty.'), did('Record Warranty Claim', 'Claim Reference', 'shield'), did('Record Letter To Insolvency Practitioner', 'Name, And Reply', 'people'), lender('Report the insolvency and ask that no advance is released', 'The developer is insolvent. Please do not release the advance until we confirm the position.', 'Notify Lender'), settle('Confirm Administrator Will Complete', 'insolvency_cleared', 'check'), proof('Record Deposit Recovered'), over] },
  },
  leased_solar: {
    label: 'Solar Panels On A Lease', group: 'services', sides: DEAL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'critical',
    title: 'Leased solar panels: lease of roof',
    detail: say('The company owns the panels, leases the roof and airspace (usually for 25 years) and keeps the feed-in payments. Many lenders require free removal for repairs and the lender\'s consent at the start. A buy-out can cost thousands.'),
    steps: { buyer: [other('Request Roof Lease', 'Ask for the lease, lender\'s consent, installation certificate and buy-out cost', 'We understand the solar panels are on a lease of the roof. Please send us the lease, the mortgage lender\'s consent, the installation certificate and the buy-out cost.'), lender('Report the roof lease and ask whether it meets the lender\'s requirements', 'The roof is subject to a lease for solar panels. Please confirm it is acceptable to you.'), client('Advise Client On Panels', 'Explain who owns the panels and the restrictions on the roof', 'The solar panels belong to a company with a lease of the roof, usually for 25 years. You may get cheaper electricity but not the payments, and need its agreement to alter the roof. We have asked whether your lender accepts this.'), proof('Upload Roof Lease'), answered, accepts, over], any: [client('Request Panel Papers', 'Ask for the lease, certificates and lender consent', 'Please send us the agreement for your solar panels, the installation certificate and any consent from your mortgage lender.'), proof('Upload Roof Lease')] },
  },
  heat_network: {
    label: 'Shared Heat Network', group: 'services', sides: DEAL, when: 'open', kind: 'document_missing', gate: 'completion', severity: 'warning',
    title: 'Heat network: supply agreement and costs',
    detail: say('The owner cannot switch supplier. Ofgem regulates heat networks from 27 January 2026. Check the supply agreement, a year of bills, standing charge, arrears and repair of the unit. The agreement usually transfers on completion.'),
    steps: { buyer: [other('Request Supply Agreement', 'Ask for the supply agreement, last year\'s bills, arrears and the transfer procedure', 'The property is heated by a shared heat network. Please send us the supply agreement and the last 12 months of bills, and confirm there are no arrears and how the supply is transferred.'), client('Advise Client On Supply', 'Explain that the supplier cannot be changed, and the annual cost', 'Heating and hot water come from a shared system and you cannot change supplier. Please check the annual cost before you commit, and register with the supplier when you move in.'), settle('Upload Supply Agreement', 'received'), accepts], any: [client('Request Heating Bills', 'Ask for the agreement and bills', 'Please send us your heating supply agreement and the last 12 months of bills, and a final reading on the day you move.'), settle('Upload Supply Agreement', 'received')] },
  },
  // ── Leases ──
  self_managed: {
    label: 'No Management Company: Run By The Flats', group: 'lease', sides: DEAL, when: 'pre', only: 'leasehold', kind: 'freeholder_info_outstanding', gate: 'exchange', severity: 'warning',
    title: 'Informal management by flat owners',
    detail: say('No LPE1, accounts or reserve fund. Obtain the owners\' written answers on insurance, spending in the last three years, planned works, fire safety in the common parts and sums owed. Use insurance only for what cannot be answered.'),
    steps: { buyer: [other('Request Building Information', 'Ask for insurance, three years\' spending, planned works, fire risk assessment and the owners\' letter', 'As there is no managing agent, please send us the buildings insurance schedule, spending on the building in the last three years, any planned works, the fire risk assessment for the common parts, and the other owners\' written confirmation that nothing is owed.'), lender('Report that the building has no formal management', 'The building has no management company or agent and is run by the owners. It is insured as follows: {issue}. Please confirm you are content to proceed.'), client('Advise Client On Management', 'Explain that the owners share management and that there is no reserve fund', 'This building has no management company: the owners manage it and share repair costs as they arise. There is no reserve fund, so a major repair could mean a large bill at short notice.'), settle('Upload Replies', 'received'), accepts], any: [client('Request Client\'s Papers', 'Ask for insurance, spending and planned work', 'Your building has no managing agent. Please send us the insurance schedule, spending on the building in the last three years and who paid, any planned work, and a letter from the other owners confirming nothing is owed.'), settle('Upload Replies', 'received')] },
  },
  rtm_company: {
    label: 'Right To Manage Company', group: 'lease', sides: DEAL, when: 'pre', only: 'leasehold', kind: 'freeholder_info_outstanding', gate: 'exchange', severity: 'info',
    title: 'Right to manage company in control',
    detail: say('The company collects service charges, insures and gives most consents (with notice to the landlord). Ground rent goes to the landlord: serve notices on both. The client can become a member. Check the company is active at Companies House.'),
    steps: { buyer: [other('Request RTM And Landlord Information', 'Ask for accounts, membership form, insurance and ground rent receipts', 'A right to manage company runs the building. Please send us its last three years of accounts, insurance schedule and membership form, and a ground rent receipt from the landlord.'), client('Advise Client On Company', 'Explain that they can join the company and vote on management', 'The building is managed by a company owned by the flat owners. You can join it and vote on how it is run. Any ground rent is still payable to the landlord.'), did('Record Companies House Check', 'Company Number', 'search'), settle('Upload Company\'s Replies', 'received'), accepts], any: [agent('Request Management Pack', 'Ask the right to manage company for the LPE1, accounts and insurance', 'Our client is selling a flat in the building. Please send us a completed LPE1 with three years of accounts and the insurance schedule, and confirm your fee.'), settle('Upload Company\'s Replies', 'received')] },
  },
  superior_lease: {
    label: 'Headlease Above The Lease', group: 'lease', sides: DEAL, when: 'pre', only: 'leasehold', kind: 'lease_defect', gate: 'exchange', severity: 'warning',
    title: 'Underlease: headlease to be checked',
    detail: say('The underlease cannot outlast the headlease and falls with it on forfeiture (the sub-tenant can apply for relief). Check the headlease for term, covenants and superior landlord\'s consent. Serve notice on both. An extension may need the freeholder.'),
    steps: { buyer: [other('Request Headlease', 'Ask for the headlease and its title, and proof the rent is paid', 'The property is held on an underlease. Please send us the headlease and its official copies, and proof that its rent and covenants are up to date.'), lender('Report that the property is held on an underlease', 'The property is held on an underlease. We have checked the headlease. Please confirm you are content to proceed.'), client('Advise Client On Headlease', 'Explain that there is a superior lease and its effect', 'There is another lease between yours and the owner of the building, and yours depends on it. We are checking both. Some changes may need consent from both landlords.'), answered, policy, accepts], any: [client('Request Client\'s Papers', 'Ask for the headlease or any papers about it', 'There is another lease above yours. Please send us anything you were given about it when you bought.'), policy, settle('Record Headlease Sent', 'other', 'check')] },
  },
  landlord_deed: {
    label: 'Landlord Requires Deed Of Covenant Or Licence', group: 'lease', sides: ALL, when: 'open', only: 'leasehold', kind: 'third_party_consent', gate: 'completion', severity: 'warning',
    title: 'Deed of covenant or licence to assign',
    detail: say('The buyer covenants directly with the landlord, who gives consent or the certificate HM Land Registry requires. Obtain the form and fee now. Arrears must be paid first. Lodge the certificate with the AP1.'),
    steps: { buyer: [agent('Request Form And Fee', 'Ask for the deed of covenant, the notice fee and the certificate to be given', 'Our client is buying the flat. Please send us your deed of covenant or licence to assign and your fees, and confirm you will give the certificate HM Land Registry requires.'), client('Send Deed To Client', 'Explain the deed and how to sign it', 'The landlord requires a deed in which you agree to comply with the lease. Please sign it in front of an independent adult, who must add their name and address, and return the original to us. Do not date it.'), other('Request Clearance Of Arrears', 'Ask for arrears to be cleared and any licence to be applied for', 'The landlord requires a deed of covenant or licence. Please confirm your client will clear any arrears and has applied for any consent needed.'), settle('Upload Signed Deed And Certificate', 'consent_obtained')], any: [agent('Request Form And Fee', 'Ask for the landlord\'s requirements on the change of owner', 'The ownership of the flat is changing. Please confirm your requirements (a licence, a deed of covenant, a notice) and your fees.'), client('Advise Client On Cost', 'Explain the landlord\'s fee and that arrears must be cleared', 'The landlord must consent to the change and will charge a fee. Any service charge or ground rent arrears must be paid first. We will confirm the amount.'), settle('Upload Consent', 'consent_obtained')] },
  },
  service_charge_arrears: {
    label: 'Client Owes Service Charge Or Ground Rent', group: 'lease', sides: ['seller', 'owner'], when: 'open', only: 'leasehold', kind: 'service_charge_issue', gate: 'completion', severity: 'critical',
    title: 'Service charge or ground rent arrears',
    detail: say('The landlord will not give a clear receipt or consent until paid, and the buyer will not complete without one. Pay now or from the proceeds. A disputed sum can be paid under protest and taken to the tribunal.'),
    steps: { any: [client('Request Payment Instructions', 'State the arrears and ask whether they are agreed, and when to pay', 'The managing agent claims the following arrears: {issue}. Please confirm whether you agree, and whether to pay now or from the completion money. You can still challenge the sum after paying.'), agent('Request Statement Of Account', 'Ask for an itemised statement to the completion date', 'Please send us an itemised statement of all sums due on the flat to completion, and the account for payment.'), other('Confirm Arrears Will Be Cleared', 'Undertake only what we are instructed to: that arrears will be cleared on completion', 'Our client\'s service charge account will be brought up to date on or before completion. We will send you the receipt.'), proof('Upload Clear Receipt'), settle('Record Agreed Retention', 'retention_agreed', 'money')] },
  },
  major_works: {
    label: 'Major Works Planned (Section 20)', group: 'lease', sides: DEAL, when: 'open', only: 'leasehold', kind: 'service_charge_issue', gate: 'exchange', severity: 'critical',
    title: 'Major works: liability for cost',
    detail: say('The owner when the demand is issued pays, unless the contract says otherwise. Without proper section 20 consultation each flat\'s share is capped at £250. Agree a retention, a price reduction or payment by the seller.'),
    steps: { buyer: [other('Request Section 20 Notices', 'Ask for the s.20 notices, this flat\'s share and payment or a retention', 'Major works are planned. Please send us the section 20 notices, the estimated share for this flat and the dates, and confirm your client will pay it or agree a retention.'), client('Advise Client On Cost', 'State the likely share, when it falls due and what has been asked of the seller', 'You could be billed for your share of major works after you buy. We have asked the seller to pay it or agree a retention. Do not commit until this is agreed.'), settle('Record Agreed Retention', 'retention_agreed', 'money'), cut, proof('Record Payment By Seller'), accepts, over], any: [client('Request Notices', 'Ask for the notices and whether they will pay', 'The buyer will ask who pays for the major works. Please send us every notice received, and confirm whether you would pay your share or agree a retention.'), agent('Request Flat\'s Share', 'Ask for the estimated share and timetable', 'Please confirm this flat\'s estimated share of the planned works, the demand date, and that consultation is complete.'), settle('Record Agreed Retention', 'retention_agreed', 'money'), cut, proof('Record Payment By Client')] },
  },
  flat_alterations: {
    label: 'Altered Without Landlord\'s Licence', group: 'lease', sides: ALL, when: 'pre', only: 'leasehold', kind: 'missing_consent', gate: 'exchange', severity: 'warning',
    title: 'Alterations without landlord\'s licence',
    detail: say('The breach passes to the next owner, and the landlord could require reinstatement. A retrospective licence takes weeks and has a fee. Insurance is available only if the landlord has not been contacted. Removal of a structural wall needs building regulations approval.'),
    steps: { buyer: [other('Request Licence', 'Ask for the licence and building regulations certificate', 'The flat appears to have been altered. Please send us the landlord\'s licence and the building regulations certificate. If there is no licence, do not contact the landlord until we have agreed how to proceed.'), lender('Report the alterations without licence and the proposed remedy', 'The flat was altered without the landlord\'s licence. We propose to deal with this as follows: {issue}. Please confirm you are content.'), client('Advise Client On Risk', 'Explain that the landlord could require reinstatement, and the protection available', 'The flat was altered without the landlord\'s consent. Once you own it, the landlord could require you to reinstate it. We have asked the seller to obtain consent or pay for insurance.'), settle('Upload Licence', 'retrospective_consent'), policy, accepts], any: [client('Request Alteration Details', 'Ask what was altered, when, and for any licence; say not to contact the landlord yet', 'Please tell us what was altered in the flat and when, and send any written consent from the landlord. Do not contact the landlord about it: this can prevent us arranging insurance.'), settle('Upload Licence', 'retrospective_consent'), policy] },
  },
  landlord_receipt: {
    label: 'Landlord Has Not Receipted Notice', group: 'after', sides: ['buyer', 'owner'], when: 'post', only: 'leasehold', kind: 'document_missing', gate: 'none', severity: 'info',
    title: 'Landlord\'s receipt for notice outstanding',
    detail: say('The notice is effective on service: keep proof of posting. The receipt is needed on resale, and the lender may require it.'),
    steps: { any: [agent('Chase Receipt', 'Ask for the receipted notice of transfer and charge', 'We served notice of transfer and charge on you and sent your fee. Please return the receipted copy.'), settle('Upload Receipt', 'received'), settle('Record Proof Of Service', 'accepted_as_is', 'check')] },
  },
  landlord_notice_owner: {
    label: 'Notice To Landlord Of New Mortgage Or Owner', group: 'after', sides: ['owner'], when: 'any', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Notice to landlord after completion',
    detail: say('Most leases require notice of a new mortgage or owner, with a fee, usually within a month of completion. Failure is a breach and delays the next sale.'),
    steps: { any: [agent('Request Fee And Address', 'Ask for the address for service and the fee', 'The flat is being remortgaged or transferred. Please confirm the address for service of notice and your fee.'), agent('Serve Notice', 'Serve notice of the charge or transfer, and ask for a receipted copy', 'Take this as notice that the lease has been charged or transferred: {issue}. The fee has been sent. Please return a receipted copy.'), proof('Upload Receipted Notice'), settle('Record Notice Served', 'other', 'check')] },
  },
  // ── The deal ──
  other_side_withdrew: {
    label: 'Buyer Withdrew: Client Still Selling', group: 'deal', sides: ['seller'], when: 'pre', kind: 'transaction_at_risk', gate: 'exchange', severity: 'critical',
    title: 'Buyer withdrawal: new buyer needed',
    detail: say('Keep the case open. ID checks, title, property forms and management pack remain valid if still current. The buyer\'s enquiries, approved contract, authority to exchange and dates do not.'),
    steps: { any: [client('Notify Client', 'Report the withdrawal and ask for the property to be remarketed', 'Your buyer has withdrawn. The work done so far can be used for the next one. Please ask your agent to remarket the property, and tell us if anything about it changes.'), write('estate_agent', 'Request Remarketing', 'Report the withdrawal and ask for a new memorandum of sale when there is a buyer', 'The buyer has withdrawn and our client still wants to sell. Please put the property back on the market and send us a new memorandum of sale when you have a buyer.'), other('Request Return Of Papers', 'Ask for the contract papers to be destroyed or returned', 'We understand your client is not proceeding. Please confirm you will destroy the contract papers we sent. No contract exists between our clients.'), { id: 'new_buyer', kind: 'action', label: 'Record New Buyer', icon: 'people', command: 'replace_buyer', fields: [{ key: 'buyerName', label: 'New Buyer', type: 'text', required: true }, { key: 'pricePennies', label: 'Agreed Price', type: 'money' }], resolves: 'other' }, over] },
  },
  client_having_doubts: {
    label: 'Client May Not Proceed', group: 'deal', sides: ALL, when: 'pre', kind: 'transaction_at_risk', gate: 'exchange', severity: 'critical',
    title: 'Client\'s instructions to proceed: uncertain',
    detail: { any: 'Confidential: say nothing to the other side, the agent or the lender without the client\'s consent. Until exchange the client can withdraw without breach, paying only for work done and disbursements. Do not exchange without fresh instructions.', owner: 'Confidential: say nothing to the lender or anyone else without the client\'s consent. Until completion the client can withdraw, paying only for work done and disbursements. Do not complete without fresh instructions.' },
    steps: { any: [client('Request Client\'s Instructions', 'Explain that they are not yet bound, and ask for their concerns and whether to proceed, wait or stop', 'We understand you may not want to proceed. You are not yet legally committed. Please tell us your concerns, and whether you want to proceed, wait or stop. We will not tell anyone else until you have decided.'), did('Record Call With Client', 'Client\'s Decision', 'people'), other('Say Instructions Awaited', 'Say only that we await our client\'s instructions, and do not say why', 'We await our client\'s instructions and will contact you when we have them.'), by('Decision Deadline', 5), settle('Confirm Client Proceeding', 'proceeding_confirmed', 'check'), dates, over] },
  },
  client_wants_out_after_exchange: {
    label: 'Client Wants To Withdraw After Exchange', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'transaction_at_risk', gate: 'completion', severity: 'critical',
    title: 'Client refusing to complete after exchange',
    detail: { buyer: 'The client is bound. The seller can serve notice to complete, keep the deposit and claim further loss. Say nothing to the other side or the agent until the client is advised and has decided.', seller: 'The client is bound. The buyer can serve notice to complete, recover the deposit and claim loss, or seek an order for sale. Say nothing to the other side or the agent until the client is advised and has decided.' },
    steps: { buyer: [client('Advise Client Today', 'Explain that they are bound, what they could lose, and ask them to call first', 'You have exchanged contracts and are legally committed to buying. If you do not complete, you would lose your deposit and could have to pay the seller more. Please call us today, before you discuss this with anyone else.'), ask('partner', 'Refer To Partner'), did('Record Call With Client', 'Client\'s Decision', 'people'), settle('Confirm Client Will Complete', 'proceeding_confirmed', 'check'), over], seller: [client('Advise Client Today', 'Explain that they are bound, what the buyer could claim, and ask them to call first', 'You have exchanged contracts and are legally committed to selling. If you do not complete, the buyer could claim their losses or ask a court to order the sale. Please call us today, before you discuss this with anyone else.'), ask('partner', 'Refer To Partner'), did('Record Call With Client', 'Client\'s Decision', 'people'), settle('Confirm Client Will Complete', 'proceeding_confirmed', 'check'), over] },
  },
  linked_purchase_changes: {
    label: 'Client Wants A Different Property', group: 'deal', sides: ['buyer'], when: 'pre', kind: 'transaction_at_risk', gate: 'exchange', severity: 'critical',
    title: 'Change of property by client',
    detail: say('Open a new case: title, searches and enquiries do not transfer. Recent ID checks and proof of funds do, if nothing has changed. The broker must transfer the mortgage. Cancel outstanding searches and bill the work done.'),
    steps: { any: [client('Advise Client On Transfer', 'Explain what can be reused, and ask for the new memorandum of sale', 'We can reuse your ID check and proof of funds for the new property, but new searches and title checks are needed. Please ask your broker to transfer the mortgage and the new agent to send us the memorandum of sale.'), other('Notify Seller\'s Solicitor', 'Say our client is not proceeding', 'Our client has decided not to proceed with this purchase. Please treat the matter as at an end. No contract exists between our clients.'), did('Record New Case', 'Case Reference', 'case'), { id: 'close:client_withdrew', kind: 'action', label: 'Close Case', icon: 'stop', command: 'abandon_matter', args: { reason: 'client_withdrew' }, fields: [{ key: 'detail', label: 'Reason', type: 'note', required: true }], danger: true, confirm: 'This case stops: nothing more is sent or chased, and any money held is listed to return.' }, settle('Confirm Client Staying With This Property', 'other', 'check')] },
  },
  other_firm_closed: {
    label: 'Other Side\'s Firm Has Closed', group: 'deal', sides: DEAL, when: 'open', kind: 'transaction_at_risk', gate: 'completion', severity: 'critical',
    title: 'Closure or intervention: other side\'s solicitor',
    detail: say('Send no money and rely on no undertaking from them. Take the intervention agent\'s details from the SRA or CLC website, never an email: this is a known fraud. A deposit they held may be frozen. Re-verify any new bank details in full.'),
    steps: { any: [did('Record Regulator Check', 'Intervention Agent And Number', 'shield'), client('Notify Client', 'Report the closure and likely delay, and warn them not to act on new bank details', 'The other side\'s solicitors have closed and another firm will take over, so a delay is likely. If anyone contacts you with new bank details, do not act on them: phone us on the number you already have.'), { id: 'dates', kind: 'dates', label: 'Agree New Dates' }, ask('colp', 'Notify COLP'), settle('Record New Solicitors', 'other', 'check'), over] },
  },
  developer_notice: {
    label: 'Developer\'s Notice To Complete', group: 'completion', sides: ['buyer'], when: 'open', kind: 'new_build_pack', gate: 'completion', severity: 'critical', dueInDays: 14,
    title: 'Developer\'s notice to complete: completion date fixed',
    detail: say('Usually 10 working days from notice. Fix the date, request the advance (and any re-inspection), check the offer is in date, and obtain the warranty cover note and building regulations certificate. Late payment carries daily interest.'),
    steps: { any: [by('Completion Deadline', 10), { id: 'completion_date', kind: 'action', label: 'Set Completion Date', icon: 'calendar', command: 'change_completion_date', fields: [{ key: 'completionDate', label: 'Completion Date', type: 'date', required: true, inWorkingDays: 10 }, { key: 'reason', label: 'Reason', type: 'note', required: true }], log: 'Completion date set from developer\'s notice' } as IssueStep, client('Notify Client And Request Inspection', 'Give the date, ask for the balance, and recommend a snagging inspection now', 'The developer has given notice to complete on your new home. Please inspect it now and send us a list of anything unfinished, arrange removals and have your money available. Late payment carries daily interest.'), other('Request Final Papers', 'Ask for the cover note, building regulations certificate and completion statement', 'We have received your client\'s notice. Please send us the warranty cover note, the building regulations completion certificate and your completion statement.'), proof('Upload Cover Note And Certificate')] },
  },
  snagging: {
    label: 'Snags On A New Home', group: 'completion', sides: ['buyer'], when: 'any', kind: 'new_build_pack', gate: 'none', severity: 'info',
    title: 'Snagging: unfinished or defective items',
    detail: say('Snags rarely justify refusing to complete. The developer remedies them under the New Homes Quality Code or the two-year warranty period. Send the list in writing before completion. Most developers refuse a retention, but ask for one on a significant item.'),
    steps: { any: [client('Request Snagging List', 'Ask for a list with photographs and explain who remedies what and when', 'Please send us a list of everything unfinished or faulty, with photographs. Minor faults do not usually delay completion, but the developer should remedy them. For the first two years, report faults to the developer in writing and keep a copy.'), other('Send Snagging List', 'Send the list and ask for dates', 'Our client has identified the following items to be remedied: {issue}. Please confirm when each will be done.'), proof('Record Developer\'s Dates'), settle('Record Client Dealing Direct', 'accepted_as_is', 'check')] },
  },
  bank_outage: {
    label: 'Payments Or Systems Down', group: 'completion', sides: ALL, when: 'open', kind: 'completion_failure', gate: 'completion', severity: 'critical',
    title: 'Payment or systems failure on completion day',
    detail: say('Phone the other side before the contractual cut-off. Use the bank\'s manual payment route, and agree any waiver of interest in writing. If a cyber attack is possible, stop all payments, tell the COLP and insurer, and accept no changed bank details.'),
    steps: { any: [other('Notify Other Side', 'Report the delay and ask for interest to be waived', 'A banking fault is delaying payment today. Our client\'s funds are in place and we will update you by phone. Please confirm your client will not claim interest if completion is late for this reason.'), client('Notify Client', 'Report the delay and its effect on keys and removals', 'A banking system fault is delaying your completion today. Your money is safe. Please warn your removal firm. We will call you when the payment has been made.'), did('Record Manual Payment', 'Payment Reference', 'money'), ask('colp', 'Refer Possible Cyber Attack To COLP'), dates, settle('Record Late Completion', 'completed_late', 'check')], owner: [client('Notify Client', 'Report the delay', 'A banking system fault is delaying your completion today. Your money is safe. We will call you when it is resolved.'), did('Record Manual Payment', 'Payment Reference', 'money'), ask('colp', 'Refer Possible Cyber Attack To COLP'), settle('Record Late Completion', 'completed_late', 'check')] },
  },
  // ── After completion ──
  expedite_registration: {
    label: 'Urgent Registration', group: 'after', sides: ['buyer', 'owner'], when: 'post', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Registration: request to expedite',
    detail: say('Free of charge where delay puts a sale or other transaction at risk or causes real hardship. Evidence: the memorandum of sale, a letter from the new lender or buyer\'s solicitor, and the date. The client can sell meanwhile with proof the application is pending.'),
    steps: { any: [client('Request Evidence Of Urgency', 'Ask for proof of what depends on the registration', 'We can ask HM Land Registry to expedite your registration. Please send us evidence of the urgency, such as a pending sale, a mortgage offer or a letter explaining the problem.'), did('Record Expedite Request', 'Application Reference And Date', 'case'), by('Expected Reply Date', 10), settle('Record Registration', 'other', 'check')] },
  },
  post_completion_claim: {
    label: 'Problem Found After Moving In', group: 'after', sides: DEAL, when: 'post', kind: 'disclosure_concern', gate: 'none', severity: 'warning',
    title: 'Post-completion claim about the property',
    detail: { buyer: 'Items left or removed are a breach of contract: claim the reasonable cost promptly, with photographs. A hidden defect is actionable only on misrepresentation. A claim is a new instruction with its own costs letter. If our advice is in question, stop and tell the COLP.', seller: 'Take the client\'s account before replying and admit nothing: a wrong reply on a form can lead to damages. A claim is a new instruction with its own costs letter.' },
    steps: { buyer: [client('Request Photographs And Quotes', 'Ask for photographs, dates, quotes and what the seller said', 'Please send us photographs, the date you found the problem and a repair quote. The seller is liable for items left or removed in breach of contract. Defects are usually the buyer\'s risk unless the seller gave a wrong answer about them.'), other('Send Claim To Seller', 'Set out the breach and the cost claimed, with photographs', 'Since completion our client has found the following breach of contract: {issue}. Please take your client\'s instructions on paying the reasonable cost of remedying it.'), ask('colp', 'Refer Complaint About Our Advice'), proof('Upload Settlement'), settle('Record No Further Action', 'accepted_as_is', 'check')], any: [client('Request Client\'s Account', 'Ask what happened, and ask them not to reply to the buyer direct', 'The buyer has complained: {issue}. Please tell us what happened and send any supporting evidence. Do not reply to the buyer yourself.'), other('Reply To Buyer', 'Reply on instructions without admitting liability', 'We refer to your letter about {issue}. We have taken our client\'s instructions. This reply is not an admission of liability.'), ask('colp', 'Refer Complaint About Our Advice'), proof('Upload Settlement'), settle('Record No Further Contact', 'accepted_as_is', 'check')] },
  },
  money_unclaimed: {
    label: 'Money Held And Client Cannot Be Traced', group: 'after', sides: ALL, when: 'post', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Unclaimed client money',
    detail: say('Return client money as soon as there is no reason to hold it (SRA Accounts Rules 2.5). Record every tracing attempt. If untraced, £500 or less can go to charity if the conditions are met; more needs the SRA\'s permission first.'),
    steps: { any: [client('Request Bank Details', 'Say money is held and ask them to phone us to confirm where to send it', 'We are holding money that belongs to you. Please phone us on the number you already have for us to confirm where to send it.'), did('Record Tracing Attempts', 'Steps Taken, And Dates', 'search'), ask('colp', 'Refer SRA Consent To COLP'), did('Record Payment To Charity', 'Charity, Amount And Receipt', 'money'), settle('Record Payment To Client', 'other', 'check')] },
  },
  cgt_sixty_days: {
    label: 'Capital Gains Tax Due On Sale', group: 'after', sides: ['seller'], when: 'post', kind: 'cgt_flag', gate: 'none', severity: 'warning', dueInDays: 60, dueFrom: 'Completion Date',
    title: 'Capital Gains Tax: 60-day return and payment',
    detail: say('A UK resident with tax due must report and pay within 60 days of completion; a non-resident reports every sale. Penalties run from day 61. This is the client\'s duty: we do not calculate the tax. Refer them to an accountant.'),
    steps: { any: [client('Remind Client Of Deadline', 'Give the 60-day deadline with its date and how to report', 'Any Capital Gains Tax on your sale must be reported to HMRC and paid within 60 days of completion, through a Capital Gains Tax on UK property account on GOV.UK or an accountant. Penalties apply if it is late. Please confirm when this is done.'), settle('Confirm Client Has Reported', 'other', 'check')] },
  },
  refund_firm: {
    label: 'Approach From Tax Refund Firm', group: 'after', sides: ['buyer'], when: 'post', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Stamp Duty refund firm: approach to client',
    detail: say('These firms usually allege disrepair or an annexe. HMRC warns most claims are wrong, with court support (Mudan v HMRC). The client, not the firm, repays any refund with interest and penalties, on top of the firm\'s fee.'),
    steps: { any: [client('Warn Client', 'Warn of repayment with interest and penalties, and offer to check the return', 'HMRC has warned that many Stamp Duty refund claims are wrong. You would have to repay a wrong claim in full with interest and a penalty, and the firm would keep its fee. Please send us the letter and we will check the tax you paid.'), did('Record Return Check', 'Result', 'search'), settle('Confirm No Claim Available', 'other', 'check')] },
  },
  // ── Our own firm ──
  our_mistake: {
    label: 'Error By This Firm', group: 'firm', sides: ALL, when: 'any', kind: 'complaint', gate: 'none', severity: 'critical',
    title: 'Possible error by this firm',
    detail: say('Be open with the client about an error that may harm them and tell them of their right to independent legal advice (SRA Code for Solicitors 7.11). Notify the COLP and our insurer before admitting or offering anything: an admission can void cover. We often cannot continue to act.'),
    steps: { any: [ask('colp', 'Notify COLP'), did('Record Insurer Notification', 'Reference And Date', 'shield'), client('Notify Client', 'State what happened, their right to independent legal advice and the next step, without admitting liability', 'We must tell you about a problem on your matter: {issue}. You are entitled to independent legal advice, which we recommend. We will write to you with the next steps.'), did('Record Decision On Acting', 'Decision And Reasons', 'people'), proof('Upload Record Of Correction')] },
  },
  data_breach: {
    label: 'Information Sent To The Wrong Person', group: 'firm', sides: ALL, when: 'any', kind: 'complaint', gate: 'none', severity: 'critical', dueInDays: 3,
    title: 'Data breach: information sent to wrong person',
    detail: say('Obtain written confirmation of deletion today. If individuals are at risk, tell the Information Commissioner within 72 hours of discovery, and those affected without delay if the risk is high. Record it in the breach log either way. If bank details were included, treat the payment as at risk of fraud.'),
    steps: { any: [did('Record Deletion Request', 'Recipient, Date And Reply', 'shield'), ask('colp', 'Notify COLP'), did('Record ICO Report', 'Reference, Or Why It Was Not Needed', 'case'), client('Notify Client', 'State what was sent, the action taken and what to watch for', 'We apologise: information about your matter was sent to the wrong person: {issue}. We have asked them to delete it. Be alert to any message about bank details, and phone us on the number you already have before acting on one.'), proof('Upload Breach Record')] },
  },
  subject_access: {
    label: 'Request For Personal Data', group: 'firm', sides: ALL, when: 'any', kind: 'complaint', gate: 'none', severity: 'warning', dueInDays: 30,
    title: 'Subject access request',
    detail: say('Reply within one month, free of charge, after verifying the requester. Give their own data only, removing other people\'s details and privileged material, including a client\'s from the other side. Never mention a money-laundering report.'),
    steps: { any: [did('Record Requester\'s Identity', 'Name, And How Verified', 'people'), ask('colp', 'Refer To COLP'), client('Acknowledge Client\'s Request', 'Only if our client made the request: acknowledge it and say when we will reply', 'We have received your request for the personal information we hold about you and will reply within one month. We may first ask you to confirm your identity.'), did('Record COLP Reply To Third Party', 'Recipient And Date', 'shield'), proof('Upload Reply Sent')] },
  },
  handler_away: {
    label: 'Case Handler Away', group: 'firm', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Case handler absence: cover',
    detail: say('Every open case needs a named contact. Review outstanding work and forthcoming dates, then tell the client and the other side who to contact.'),
    steps: { any: [client('Notify Client Of Cover', 'Give the name and contact details of the person covering', 'The person handling your matter is away and a colleague is dealing with it. Please reply to this email as usual, or call the office if it is urgent.'), other('Notify Other Side', 'Say who is covering', 'The person handling this matter is away. Please continue to write to this address; a colleague is dealing with it.'), did('Record File Review', 'Covered By', 'people'), settle('Record Return Or Reassignment', 'other', 'check')], owner: [client('Notify Client Of Cover', 'Give the name of the person covering', 'The person handling your matter is away and a colleague is dealing with it. Please reply to this email as usual, or call the office if it is urgent.'), did('Record File Review', 'Covered By', 'people'), settle('Record Return Or Reassignment', 'other', 'check')] },
  },
  // ── Money laundering, tax and rents ──
  transfer_to_company: {
    label: 'Transfer To Client\'s Own Company', group: 'deal', sides: ['owner'], when: 'open', only: ['transfer_of_equity'], kind: 'sdlt_basis', gate: 'completion', severity: 'critical',
    title: 'Transfer to client\'s company: tax on market value',
    detail: say('Stamp Duty is charged on market value even if nothing is paid (Finance Act 2003 s.53), normally at the higher rates; Capital Gains Tax can be due on the same value. The company needs its own mortgage. Obtain a valuation and refer the client to an accountant before signing.'),
    steps: { any: [client('Advise Client On Tax', 'Explain tax on market value and recommend an accountant', 'Stamp Duty on a transfer to your own company is due on market value, even if the company pays nothing. Capital Gains Tax may also be due. Please send us a valuation, and consult an accountant before you sign anything.'), did('Record Valuation', 'Value And Date', 'money'), did('Record Stamp Duty On Market Value', 'Amount', 'money'), settle('Confirm Client Advised And Proceeding', 'accepted_as_is', 'check')] },
  },
  regulated_tenant: {
    label: 'Long-Standing Protected Tenant', group: 'property', sides: DEAL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'critical',
    title: 'Regulated (Rent Act) tenancy',
    detail: say('A tenancy begun before 15 January 1989 is probably regulated: occupation for life, sometimes passing to a family member, at a registered fair rent. It reduces value substantially and ordinary mortgages prohibit it. Do not promise vacant possession.'),
    steps: { buyer: [other('Request Tenancy Details', 'Ask for the start date, the rent register entry and the occupiers', 'Please send us the tenancy agreement and the rent register entry, and confirm when the tenancy first began and who lives there.'), lender('Report the regulated tenancy', 'The property is subject to a tenancy that began before 15 January 1989 and may be protected under the Rent Act 1977. Please confirm whether you will lend.'), client('Advise Client On Tenant\'s Rights', 'Explain the tenant\'s security and the controlled rent', 'The tenant probably has the right to stay for life at a controlled rent. You could not move in or require them to leave. Please confirm whether you still want to buy, and at what price.'), proof('Upload Tenancy'), answered, accepts, over], any: [client('Request Tenancy Details', 'Ask when they moved in, the rent and who lives there', 'Please tell us when your tenant moved in, the rent and who lives with them, and send us any agreement. A tenant who moved in before 15 January 1989 may have the right to stay.'), proof('Upload Tenancy')] },
  },
  welsh_tenancy: {
    label: 'Tenant In A Property In Wales', group: 'property', sides: DEAL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Occupation contract (Wales)',
    detail: say('The tenant is a contract-holder (Renting Homes (Wales) Act 2016). A no-fault notice needs six months and cannot be given in the first six. A written statement and Rent Smart Wales registration (landlord and agent) are required. A buyer needs the statement, the protected deposit and new registration.'),
    steps: { buyer: [other('Request Contract Papers', 'Ask for the written statement, deposit protection, registration number and any notice', 'The property is let. Please send us the written statement of the occupation contract, proof of deposit protection, the Rent Smart Wales number and any notice given.'), client('Advise Client On Letting', 'Explain that they become the landlord unless the tenant has left, and must register', 'Unless the tenant leaves before completion, you will become their landlord and must register with Rent Smart Wales. Ending the contract takes at least six months.'), proof('Upload Contract Papers'), accepts, over], any: [client('Request Contract Papers', 'Ask for the written statement, deposit and registration', 'Please send us your tenant\'s written statement, proof of deposit protection, your Rent Smart Wales number and any notice you have given.'), proof('Upload Contract Papers')] },
  },
  // ── Less common, still met on a residential desk ──
  farmland: {
    label: 'Farmland, Paddocks Or Equestrian Use', group: 'property', sides: ['buyer', 'seller'], when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Agricultural or equestrian land',
    detail: say('A grazing licence or farm tenancy can bind the buyer. Leisure use for horses usually needs planning permission. Check water, access, environmental schemes and whether the lender will lend on all of it. Take advice before claiming mixed use for Stamp Duty.'),
    steps: { buyer: [other('Request Land Use Details', 'Ask for any licence, tenancy, scheme or planning permission, and the water supply', 'Please confirm who uses the land and on what terms, and send us any grazing licence, tenancy or environmental scheme agreement, the planning permission for its present use and details of the water supply.'), lender('Ask whether the lender will lend on the land as well as the house', 'The property includes land as follows: {issue}. Please confirm you will lend on the whole of it.'), client('Request Intended Use', 'Ask how the client will use the land, and explain the permission and tax points', 'Please tell us how you plan to use the land, including any horses or letting, so that we can check the permissions needed.'), proof('Upload Replies'), accepts], any: [client('Request Land Use Details', 'Ask about grazing, tenancies, schemes and permission', 'Please tell us who uses the land, send us any written agreement, and confirm whether it is in a farming or environmental scheme.'), proof('Upload Agreements'), settle('Confirm No Other Users', 'accepted_as_is', 'check')] },
  },
  church_land: {
    label: 'Former Church, Chapel Or School, Or Burials', group: 'property', sides: ['buyer'], when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Former church, chapel or school, or burials on land',
    detail: say('Expect strict covenants on use and alteration, rights to visit graves and heritage controls. Disturbing human remains needs authority. Former school sites may revert to the original donor\'s family. Report to the lender.'),
    steps: { buyer: [other('Request Covenants And Rights', 'Ask for covenants, rights to visit graves, conversion consents and any reverter claim', 'Please send us every document restricting the use or alteration of the property, details of any burials and rights to visit them, and the consents for the conversion.'), lender('Report the former use and its restrictions', 'The property has a former use with the following restrictions: {issue}. Please confirm this is acceptable.'), client('Advise Client On Restrictions', 'Explain the restrictions on the property and who may visit', 'Restrictions from the property\'s former use still apply. We have asked for the details and will report to you before you commit.'), proof('Upload Documents'), policy, accepts, over] },
  },
  energy_site: {
    label: 'Wind, Solar Or Energy Site Nearby', group: 'property', sides: ['buyer'], when: 'pre', kind: 'environmental_risk', gate: 'exchange', severity: 'info',
    title: 'Energy site nearby',
    detail: say('May affect views, noise and resale value, rarely the title. Check the planning register for approved and proposed schemes, and the title for cables or access. Obtain the client\'s written decision.'),
    steps: { buyer: [client('Send Details To Client', 'Report the result and ask whether to proceed', 'The search shows an energy site near the property: {issue}. The plans are on the council\'s planning website. Please confirm whether you want to proceed.'), enquiry, accepts, over] },
  },
  ground_instability: {
    label: 'Mining Or Unstable Ground Other Than Coal', group: 'property', sides: ['buyer'], when: 'pre', kind: 'environmental_risk', gate: 'exchange', severity: 'warning',
    title: 'Non-coal mining or ground instability',
    detail: say('The coal search does not cover tin, clay, limestone, chalk, gypsum or brine. Order the specialist report where indicated. An inspection may be needed. Report any risk to the building to the lender.'),
    steps: { buyer: [did('Record Specialist Search', 'Search And Provider', 'search'), lender('Report the specialist search result', 'A specialist ground search shows the following: {issue}. Please confirm you are content to proceed.'), client('Advise Client On Result', 'Explain the risk and recommend the surveyor and a buildings insurer', 'The area has a history of mining or unstable ground. We have a specialist report. Please show it to your surveyor and confirm you can obtain buildings insurance.'), settle('Upload Specialist Report', 'specialist_report_clear'), accepts, over] },
  },
  control_rights: {
    label: 'Option Or Other Control Over The Land', group: 'property', sides: DEAL, when: 'pre', kind: 'title_restriction', gate: 'exchange', severity: 'critical',
    title: 'Option, pre-emption or other contractual control',
    detail: say('A protected option or right of first refusal binds a buyer until released or ended. Check the dates and whether this sale triggers it. Do not exchange without a release or written confirmation of lapse. From 6 April 2027 a developer holding one must also report it to HM Land Registry (practice guide 84).'),
    steps: { seller: [client('Request Agreement From Client', 'Ask for the agreement, the holder\'s details, and whether they know of the sale', 'Someone may hold a right over your property: {issue}. It must be released, or shown to have ended, before you can sell. Please send us the agreement and the holder\'s contact details, and tell us whether they know of the sale.'), did('Record Request For Release', 'Holder, And Reply', 'people'), other('Notify Buyer\'s Solicitor', 'Say the right is being dealt with and the release will follow', 'The property is subject to the following right: {issue}. We have asked for its release and will send you the evidence when we have it.'), by('Expiry Of Right', null), settle('Upload Release', 'consent_obtained'), settle('Upload Evidence Of Expiry', 'restriction_complied'), over], any: [other('Request Agreement And Release', 'Ask for the agreement and the holder\'s release, or proof it has ended', 'The property is subject to the following right: {issue}. Please send us the agreement, and the holder\'s written release or proof that it has ended.'), did('Record Request To Holder', 'Holder, And Reply', 'people'), by('Expiry Of Right', null), settle('Upload Release', 'consent_obtained'), settle('Upload Evidence Of Expiry', 'restriction_complied'), over] },
  },
  short_or_expired_lease: {
    label: 'Lease Expired Or Nearly Expired', group: 'lease', sides: ALL, when: 'pre', only: 'leasehold', kind: 'short_lease', gate: 'exchange', severity: 'critical',
    title: 'Lease expired or near expiry',
    detail: say('The leaseholder may hold over after expiry and may still be able to claim a new lease, depending on dates and notices: take specialist advice. No lender will lend until there is a new lease.'),
    steps: { buyer: [other('Request New Lease From Seller', 'Ask for a new lease before completion, or a statutory notice with its benefit assigned', 'The lease is at or near expiry: {issue}. Our client cannot proceed on it. Please confirm whether your client will agree a new lease with the landlord before completion, or serve notice claiming one and assign its benefit to our client.'), client('Advise Client To Wait', 'Explain that only the seller can claim a new lease, and that they must wait', 'The lease is at or near expiry: {issue}. Your lender will not lend on it, and only the seller can ask for a new one at present. We have asked for their proposals. Do not commit or spend more money until this is settled.'), lender('Report the lease term', 'The lease is at or near expiry: {issue}. We have asked the seller for a new lease and will not request the advance until you confirm your instructions.'), ask('partner', 'Refer To Partner'), settle('Upload New Lease', 'lease_extended'), over], any: [client('Advise Client On Lease', 'Explain that a new lease and specialist advice are needed', 'Your lease is at or near expiry and the matter cannot proceed without a new one. We will obtain advice on your right to a new lease and report the likely cost and time.'), ask('partner', 'Refer To Partner'), did('Record Request For New Lease', 'Terms Offered', 'people'), settle('Upload New Lease', 'lease_extended'), over] },
  },
  merge_lease: {
    label: 'Merger Of Lease And Freehold', group: 'lease', sides: ['buyer', 'owner'], when: 'open', kind: 'title_defect', gate: 'none', severity: 'info',
    title: 'Merger of lease with freehold',
    detail: say('The lease title can be closed where one owner holds both. Do not merge without the consent of any lender with a charge on the lease, or where the lease carries rights the freehold lacks. The application deals with any charge.'),
    steps: { any: [client('Request Merger Instructions', 'Explain the effect of merger and ask whether the client wants it', 'You will own both the freehold and the lease. HM Land Registry can close the lease title, which simplifies a future sale. Please confirm whether you want this.'), lender('Ask whether the lender consents to closure of the lease', 'Our client will own both the freehold and the lease and would like to close the lease. Please confirm you consent, and whether you require a charge over the freehold.', 'Request Lender\'s Consent'), settle('Record Merger Application', 'other', 'check'), settle('Confirm Both Titles Kept', 'accepted_as_is', 'check')] },
  },
  tenant_purchase: {
    label: 'Tenant Buying From Council Or Housing Association', group: 'deal', sides: ['buyer'], when: 'pre', kind: 'right_to_buy_terms', gate: 'exchange', severity: 'warning',
    title: 'Right to Buy: purchase by sitting tenant',
    detail: say('Check the offer notice: price, discount, known defects, deadlines and, for a flat, estimated service charges. Most proceed straight to completion: record exchange and completion for the same day. Check the mortgage is sufficient, and be alert to pressure on the client to buy. On delay, the landlord can serve a first notice to complete (at least 56 days, and not in the first three months after the offer notice), then a final one (at least 56 more days), after which the claim is treated as withdrawn. Tax relief code 22.'),
    steps: { buyer: [client('Request Offer Notice', 'Ask for the landlord\'s offer notice, the other occupiers, and who is paying', 'Please send us your landlord\'s offer notice, and tell us who lives in the property with you and whether anyone is contributing to the purchase.'), did('Record Offer Notice Check', 'Price, Discount And Acceptance Deadline'), by('Landlord\'s First Notice To Complete: Expiry', null), by('Landlord\'s Final Notice To Complete: Expiry', null), client('Advise Client On Discount', 'Explain discount repayment, the landlord\'s first refusal and service charges', 'If you sell within the first few years, you may have to repay some of the discount and must first offer the home back to the landlord. We will confirm the dates and figures.'), other('Request Draft Transfer Or Lease', 'Ask the landlord for the draft transfer or lease and its completion requirements', 'Our client has accepted the offer. Please send us the draft transfer or lease, the title and your completion requirements.'), proof('Upload Offer Notice'), over] },
  },
  developer_insolvent: {
    label: 'Developer Or Seller Company Insolvent', group: 'build', sides: ['buyer'], when: 'open', kind: 'bankruptcy_insolvency', gate: 'completion', severity: 'critical',
    title: 'Insolvency of developer or seller company',
    detail: say('Pay nothing more until it is clear who can sell. The office-holder may complete or disclaim. Check where the deposit is held and whether the warranty protects it, and register the contract against the title.'),
    steps: { buyer: [other('Request Evidence Of Appointment', 'Ask who has been appointed, their authority, and whether they will complete', 'We understand the seller is insolvent. Please send us evidence of the appointment, and confirm who has been appointed and whether they will complete the contract.'), did('Record Warranty Claim', 'Claim Reference', 'shield'), lender('Report the seller\'s insolvency', 'The seller is insolvent: {issue}. We will not request the advance until we know who can complete.'), client('Advise Client On Deposit', 'Explain who controls the sale, where the deposit is and what protects it', 'The company selling the property is insolvent. We are establishing who can complete the sale and how your deposit is protected. Do not send any more money.'), dates, proof('Upload Appointment'), over] },
  },
  self_build: {
    label: 'Self-Build Or Converted Building', group: 'build', sides: DEAL, when: 'pre', kind: 'building_regs_missing', gate: 'exchange', severity: 'warning',
    title: 'Self-build or conversion: planning and completion certificates',
    detail: say('Check planning permission with conditions met, the completion certificate, and the warranty or consultant\'s certificate. If Community Infrastructure Levy relief was claimed, an early sale can make the levy payable.'),
    steps: { buyer: [other('Request Build Papers', 'Ask for planning, the completion certificate, the warranty and any levy relief', 'Please send us the planning permission with proof its conditions were met, the completion certificate and any warranty or consultant\'s certificate, and confirm whether Community Infrastructure Levy relief was claimed.'), lender('Report the certificates available', 'The property was self-built or converted. We hold the following: {issue}. Please confirm this is acceptable.'), proof('Upload Build Papers'), policy, accepts, over], any: [client('Request Build Papers', 'Ask for all papers from the build', 'Please send us the planning permission, completion certificate and any warranty from the build, and tell us whether you claimed relief from the Community Infrastructure Levy.'), proof('Upload Build Papers'), policy] },
  },
  buyer_pays_costs: {
    label: 'Agreement To Pay The Other Side\'s Costs', group: 'deal', sides: DEAL, when: 'pre', kind: 'contract_term', gate: 'exchange', severity: 'info',
    title: 'Payment of other side\'s costs',
    detail: say('State the amount and a cap in the contract, whether payable if the matter aborts, and include it in the completion statement. A seller\'s cost paid by the buyer can count towards the price for Stamp Duty and must be reported to the lender.'),
    steps: { any: [other('Agree Costs In Writing', 'Agree the amount, a cap, and whether it is due if the matter aborts', 'It has been agreed that costs will be paid as follows: {issue}. Please confirm the amount including VAT, and whether it is due if the matter does not complete.'), client('Confirm Costs With Client', 'Confirm what the client is paying or receiving and when', 'We understand it has been agreed that costs will be paid as follows: {issue}. Please confirm this is correct before we include it in the contract.'), settle('Record Agreed Clause', 'deed_of_variation'), accepts] },
  },
  part_held_back: {
    label: 'Deferred Or Conditional Price', group: 'deal', sides: DEAL, when: 'pre', kind: 'contract_term', gate: 'exchange', severity: 'warning',
    title: 'Deferred or conditional payment of price',
    detail: say('The contract must state the amount, date, trigger, holder and dispute procedure. A seller should have security. Stamp Duty is usually due on the whole now, with possible deferral where a payment is uncertain. Report to the lender.'),
    steps: { buyer: [other('Agree Payment Terms', 'Agree the amount, the trigger, who holds it and the dispute procedure', 'Part of the price is to be paid later: {issue}. Please confirm the amount, the trigger for payment, who holds the money and how a dispute is settled.'), lender('Report the deferred payment', 'Part of the price will be paid after completion: {issue}. Please confirm this is acceptable.'), client('Advise Client On Deferred Payment', 'Explain what will be owed later and the tax due now', 'Part of the price will be paid later, but tax may be due on all of it now. We will send you the figures.'), settle('Record Agreed Clause', 'deed_of_variation'), accepts], any: [other('Agree Terms And Security', 'Agree the amount, trigger and security', 'Part of the price is to be paid later: {issue}. Please confirm the amount, the trigger for payment, and that it will be secured.'), client('Advise Client On Risk', 'Explain that payment is deferred and how it is protected', 'Part of the price will be paid to you later. The contract will state when, and we recommend that the payment is secured.'), settle('Record Agreed Clause', 'deed_of_variation'), accepts] },
  },
  foreign_money: {
    label: 'Funds In A Foreign Currency', group: 'aml', sides: ['buyer'], when: 'open', kind: 'completion_funds_shortfall', gate: 'completion', severity: 'warning',
    title: 'Purchase funds in foreign currency',
    detail: say('The sterling sum depends on the rate on the day, and transfers can take days. Funds must come from the client\'s own account with a trail to the source. A mortgage on foreign income may carry its own condition.'),
    steps: { buyer: [client('Request Early Conversion', 'Ask when and through whom they will convert, and explain the risk of a shortfall', 'Part of your money is in another currency. Exchange rates move and transfers can take days, so please convert it early and allow a margin. Please tell us which provider you will use, and send us the statement showing the money leaving your own account.'), { id: 'pof', kind: 'action', label: 'Request Proof Of Funds', icon: 'money', command: 'request_proof_of_funds', fields: [{ key: 'noteToClient', label: 'Details Needed', type: 'note', required: false }], log: 'Proof of funds requested' }, settle('Confirm Sterling Received', 'funds_in_place', 'money')] },
  },
  consent_to_let: {
    label: 'Client Wants To Let The Property', group: 'mortgage', sides: ['buyer', 'owner'], when: 'any', kind: 'lender_approval', gate: 'none', severity: 'warning',
    title: 'Consent to let',
    detail: say('Letting needs the lender\'s written consent, and may need the landlord\'s consent and a council licence. If letting was always intended, the mortgage was obtained on the wrong basis and must be corrected before completion. Stamp Duty can also change.'),
    steps: { any: [client('Advise Client On Consents', 'Explain lender, landlord and licensing consent, and ask when they plan to let', 'Before letting your home you need your lender\'s written consent, and may need your landlord\'s consent and a council licence. Please tell us when you plan to let it, and to whom.'), lender('Ask for consent to let', 'Our client would like to let the property: {issue}. Please confirm whether you consent and on what terms.', 'Request Consent To Let'), answered, settle('Confirm Client Not Letting', 'other', 'check')] },
  },
  guarantee_advice: {
    label: 'Independent Legal Advice Needed', group: 'client', sides: ALL, when: 'open', kind: 'co_ownership_advice', gate: 'completion', severity: 'critical',
    title: 'Independent legal advice before signing',
    detail: say('A guarantor, a parent on the mortgage but not the title, a person giving up rights, or a partner charging their home for another\'s debt must be advised alone by a different firm. Lenders usually require the certificate. We cannot give it where we act for the person who benefits.'),
    steps: { any: [client('Request Independent Solicitor', 'Say who needs separate advice, why we cannot give it, and the certificate needed', 'The following person needs independent legal advice before they sign, which we cannot give: {issue}. Please send us their solicitor\'s details. We will send that solicitor the papers and the lender\'s certificate.'), did('Record Papers Sent To Solicitor', 'Firm', 'people'), settle('Upload Certificate Of Advice', 'evidence_provided')] },
  },
  new_second_charge: {
    label: 'Second Loan Secured On The Property', group: 'mortgage', sides: ['buyer', 'owner'], when: 'open', kind: 'second_charge_consent', gate: 'completion', severity: 'warning',
    title: 'Second charge: first lender\'s consent',
    detail: say('The first lender\'s consent is usually needed, and often a deed of priority. Obtain the second lender\'s offer and deed, and register the charge with the application.'),
    steps: { any: [lender('Ask the first lender to consent', 'Our client is taking a second loan secured on the property: {issue}. Please confirm you consent, and send any deed of priority you require.', 'Request First Lender\'s Consent'), client('Advise Client On Risk', 'Explain that both loans are secured on the home and the order of repayment', 'A second loan will also be secured on your home. If either loan is not paid, your home is at risk. Please send us the second lender\'s offer and contact details.'), settle('Upload Consent', 'evidence_provided'), answered] },
  },
  inherited_property: {
    label: 'Inherited Property', group: 'death', sides: ['seller', 'owner'], when: 'pre', kind: 'probate_issue', gate: 'exchange', severity: 'warning',
    title: 'Inherited property: grant and authority to sell',
    detail: say('Until the property is assented, only the personal representatives can sell. Obtain the grant and check every proving executor will sign. A deed of variation must be made within two years of the death to be effective for tax.'),
    steps: { any: [client('Request Grant', 'Ask for the grant and whether the property has been transferred', 'Please send us the grant of probate or letters of administration, and tell us whether the property has already been transferred to anyone.'), did('Record Executors', 'Signatories', 'people'), settle('Upload Grant', 'evidence_provided')] },
  },
  trust_change: {
    label: 'Transfer Into Or Out Of A Trust', group: 'plans', sides: ['buyer', 'owner'], when: 'open', kind: 'trust_client', gate: 'completion', severity: 'warning',
    title: 'Transfer into or out of trust',
    detail: say('Identify everyone who benefits or has control. Most trusts owning land must be on HMRC\'s Trust Registration Service. The type of trust decides who is the buyer for Stamp Duty: a tax adviser should confirm. A lender must normally agree first.'),
    steps: { any: [client('Request Trust Deed', 'Ask for the deed, parties and trust registration, and recommend tax advice', 'Please send us the trust deed, the names of all trustees and beneficiaries, and proof of registration with HMRC. We cannot advise on the trust\'s tax effect: please take tax advice before you proceed.'), ask('mlro', 'Refer Parties To MLRO'), proof('Upload Trust Deed')] },
  },
  sub_sale: {
    label: 'Buyer Selling On Before Completion', group: 'deal', sides: DEAL, when: 'open', kind: 'third_party_encumbrance', gate: 'completion', severity: 'critical',
    title: 'Sub-sale or assignment by buyer',
    detail: say('Check the contract permits it, who the new buyer is, who pays whom and why the price has changed: this is a known mortgage fraud pattern. Lenders must be told where the seller has owned for under six months or is not registered; many will not lend. The first buyer files a return even if they never take the property, claiming relief (code 34; full relief where the whole is sold on at the same time and there is no tax avoidance). The final buyer pays tax on the total given. A tax adviser should confirm.'),
    steps: { seller: [other('Request Full Chain', 'Ask for the final buyer, every price, and copies of each contract', 'We understand the property is being sold on: {issue}. Please confirm the final buyer and the price at each step, and send us the contracts.'), ask('mlro', 'Refer To MLRO'), proof('Upload Contracts'), client('Advise Client On Assignment', 'Report the proposed assignment and ask whether they agree', 'Your buyer wants to pass the contract to someone else before completion: {issue}. The price you receive does not change. We are checking the new buyer. Please tell us whether you agree, and do not sign anything new until then.'), accepts, over], any: [other('Request Full Chain', 'Ask for the final buyer, every price, and copies of each contract', 'We understand the property is being sold on: {issue}. Please confirm the final buyer and the price at each step, and send us the contracts.'), ask('mlro', 'Refer To MLRO'), lender('Report the sale on', 'The property is being sold on before completion: {issue}. Please confirm your instructions.'), proof('Upload Contracts'), did('Record Returns And Reliefs', 'Who Files Each Return, And Relief Claimed', 'money'), client('Advise Client On Tax', 'Explain that each buyer files a return and that relief must be claimed', 'The contract is being passed on before completion: {issue}. Each buyer must file a tax return, and the first must claim a relief or pay tax as well. Please take tax advice before we proceed.'), over] },
  },
  boundary_or_possession: {
    label: 'Occupied Land Outside The Title', group: 'property', sides: ALL, when: 'pre', kind: 'boundary_discrepancy', gate: 'exchange', severity: 'warning',
    title: 'Occupied land outside the title',
    detail: say('A claim to registered land usually needs ten years, and the owner is notified and can object. Contact with the owner can rule out insurance and start a dispute. Choose the route first: purchase, a boundary agreement, or sale of the registered land only with a statement of the use.'),
    steps: { buyer: [other('Request Statutory Declaration', 'Ask for a statutory declaration of the use and whether the seller will include it', 'Part of the land in use is not in the title: {issue}. Please confirm whether your client claims it, and send us a statutory declaration of how long and how it has been used.'), client('Advise Client On Land', 'Explain which part is not owned and the possible consequences', 'Part of the land you saw is not in the seller\'s title: {issue}. You could lose the use of it. Please tell us how important it is to you.'), lender('Report the land outside the title', 'Part of the property is not in the title: {issue}. Please confirm you are content to lend on the registered land.'), proof('Upload Statutory Declaration'), policy, accepts, over], any: [client('Request History Of Use', 'Ask how long it has been used and enclosed; no contact with the owner yet', 'Part of the land you use is not in your title: {issue}. Please tell us how long you have used it and whether it is fenced in. Do not contact the owner until we have spoken.'), proof('Upload Statutory Declaration'), policy, settle('Confirm Sale Without Land', 'accepted_as_is', 'check')] },
  },
  banned_landlord: {
    label: 'Landlord Registration Or Licence Missing', group: 'plans', sides: DEAL, when: 'pre', kind: 'planning_permission_missing', gate: 'exchange', severity: 'warning',
    title: 'Landlord registration or licence missing',
    detail: say('Some lets need a council licence, and every landlord in Wales must be registered. Licences do not pass to a buyer. Breach can mean rent repayment and a penalty. England\'s national landlord database opened by region from 15 December 2026 (West Midlands first, by 14 March 2027; everyone by November 2027); ombudsman membership is expected to be compulsory in 2028. Check GOV.UK for the region and date.'),
    steps: { buyer: [other('Request Licence', 'Ask for the licence or registration and any notices', 'The property is let. Please send us the licence or landlord registration and any notices from the council.'), client('Advise Client To Apply', 'Explain that the client needs their own licence before letting', 'If you plan to let the property you need your own licence or registration: the seller\'s does not pass to you. Please contact the council now, as it can take weeks.'), did('Record Database And Ombudsman Check', 'Commencement, And Registration Numbers', 'search'), proof('Upload Licence'), accepts], any: [client('Request Licence', 'Ask for the licence, registration and any notices', 'Your property is let. Please send us your licence or landlord registration, and any letters from the council about it.'), proof('Upload Licence'), accepts] },
  },
  // ── Found by the recount against outside sources (docs/eventualities/README.md) ──
  short_lease_owner: {
    label: 'Client\'s Lease Short Or Ground Rent Rising', group: 'lease', sides: ['seller', 'owner'], when: 'open', only: 'leasehold', kind: 'lease_defect', gate: 'none', severity: 'warning',
    title: 'Client\'s lease: short term or onerous ground rent',
    detail: { seller: 'A buyer\'s lender may refuse a short term or a ground rent that doubles or rises steeply. Extend, vary the rent, or start the statutory claim and assign its benefit on completion. The two-year wait before a claim was abolished in January 2025.', owner: 'The new lender has its own minimum term and ground rent rule. Check the lease against both before relying on the offer; extend or vary if it falls short.' },
    steps: { seller: [client('Advise Client On Options', 'Ask whether to extend, vary the rent or reflect it in the price', 'A buyer\'s lender is likely to object to the following point on your lease: {issue}. You can ask the landlord to correct it, start a claim and assign it to the buyer, or reflect it in the price. Please tell us which you prefer.'), agent('Request Landlord\'s Terms', 'Ask for the landlord\'s terms and costs to extend the lease or vary the ground rent', 'Our client would like to correct the following point on the lease: {issue}. Please confirm the landlord\'s terms, the premium and the costs.'), settle('Record Variation Or Extension', 'deed_of_variation', 'doc'), accepts], owner: [lender('Ask whether the lease is acceptable', 'The lease has the following point: {issue}. Please confirm you are content to lend on it.', 'Request Lender\'s Approval'), client('Advise Client On Options', 'Explain that the new lender may not accept the lease and the cost of correcting it', 'The new lender may not accept your lease as it stands: {issue}. We have asked them. If they refuse, the lease must first be extended or varied, which takes time and has a cost.'), settle('Record Variation Or Extension', 'deed_of_variation', 'doc'), answered, accepts] },
  },
  shared_resale: {
    label: 'Selling A Shared Ownership Share', group: 'deal', sides: ['seller'], when: 'pre', only: 'leasehold', kind: 'shared_ownership_terms', gate: 'exchange', severity: 'warning',
    title: 'Shared ownership resale: provider\'s nomination period',
    detail: say('The provider usually has a period to nominate a buyer (4, 8 or 12 weeks: check the lease), approves the buyer and is party to the documents. The price is a RICS valuation with a short life. The seller pays the provider\'s fees.'),
    steps: { any: [agent('Serve Notice On Provider', 'Give notice of sale, and ask for the resale pack, nomination period, valuation rules and fees', 'Our client wishes to sell their share. Please take this as their notice, send us the resale pack and confirm your nomination period, valuation requirements and fees.'), client('Request Valuation', 'Ask for a RICS valuation and explain the provider\'s first refusal', 'The housing provider has a set period to find a buyer before your share can be openly marketed. Please send us a valuation from a RICS surveyor. It is valid for only a few months.'), by('Nomination Period Expiry', null), by('Valuation Expiry', null), proof('Upload Provider\'s Approval')] },
  },
  final_staircasing: {
    label: 'Buying The Last Share (100%)', group: 'deal', sides: ALL, when: 'open', only: 'leasehold', kind: 'shared_ownership_terms', gate: 'completion', severity: 'warning',
    title: 'Final staircasing: freehold transfer or lease continuing',
    detail: say('On a house the freehold is normally transferred; on a flat the lease continues without the shared ownership terms. Rent ends and the provider\'s restriction is removed. Some rural leases cap the share below 100%: check first. For a sale on the same day, record Final Staircasing And Sale On The Same Day.'),
    steps: { any: [agent('Request Staircasing Documents', 'Ask for the memorandum, freehold transfer if a house, restriction removal form and confirmation of no cap', 'Our client is buying the final share. Please send us the memorandum of staircasing, the freehold transfer if it is a house, and the signed form removing your restriction, and confirm the lease does not cap the share.'), did('Record Share Cap Check', 'Lease Clause', 'doc'), proof('Upload Memorandum And RX3 Or RX4'), accepts] },
  },
  capped_staircasing: {
    label: 'Cap On The Share That Can Be Owned', group: 'lease', sides: ALL, when: 'open', only: 'leasehold', kind: 'shared_ownership_terms', gate: 'completion', severity: 'warning',
    title: 'Staircasing cap in lease',
    detail: say('In protected rural areas the lease can limit the share (often to 80%) or require the home to be offered back to the provider. Outright ownership is impossible, fewer lenders will lend, and resale can be slower.'),
    steps: { seller: [client('Advise Client On Cap', 'Explain that the cap must be disclosed and narrows the market', 'Your lease limits the share of the home that can be owned: {issue}. We must tell the buyer, and some lenders will not lend on it. Please send us any letters from the housing provider about this.'), other('Notify Buyer\'s Solicitor', 'Draw attention to the cap so they can advise the buyer and report to any lender', 'The lease caps the share that can be owned: {issue}. You will wish to advise your client and report to any lender.'), accepts], buyer: [client('Advise Client On Cap', 'Explain the limit on ownership and its effect on resale and borrowing', 'The lease limits the share of this home you can ever own: {issue}. You could not buy it outright, and it may be harder to sell or mortgage. Please confirm whether you want to proceed.'), lender('Report the cap', 'The lease caps the share that can be owned: {issue}. Please confirm you are content to lend.'), accepts, over], any: [client('Advise Client On Cap', 'Explain the cap and its effect on the sale or borrowing', 'Your lease limits the share that can be owned: {issue}. We will notify the other parties, and tell you if it affects your transaction.'), lender('Ask whether the cap is acceptable', 'The lease caps the share that can be owned: {issue}. Please confirm whether this affects your instructions.', 'Request Lender\'s Approval'), accepts] },
  },
  permitted_development: {
    label: 'Works Relied On As Permitted Development', group: 'plans', sides: DEAL, when: 'pre', kind: 'planning_permission_missing', gate: 'exchange', severity: 'warning',
    title: 'Works relied on as permitted development',
    detail: say('Check size, height, position, earlier extensions, and removal of rights by condition, Article 4 direction, conservation area or listing. A lawful development certificate settles it. Building regulations approval is separate.'),
    steps: { buyer: [other('Request Evidence', 'Ask for dates, measurements and the lawful development and building regulations certificates', 'Please confirm the dates and dimensions of the works and that permitted development rights had not been removed, and send us any lawful development certificate and the building regulations completion certificate for: {issue}.'), did('Record Permitted Development Check', 'Planning History And Article 4', 'search'), proof('Upload Certificate'), policy, cut, accepts], seller: [client('Request Details Of Works', 'Ask for dates, dimensions and any certificate; no contact with the council yet', 'The buyer will ask about these works: {issue}. Please tell us their dates and dimensions, and send any certificate. Do not contact the council until we have spoken: this can prevent us arranging insurance.'), other('Send Evidence Held', 'Send the dates, sizes and any certificate', 'Our client\'s position on the works is as follows: {issue}. We enclose what our client holds.'), proof('Upload Certificate'), policy, accepts] },
  },
  change_of_use: {
    label: 'Conversion Or Change Of Use Without Consent', group: 'plans', sides: DEAL, when: 'pre', kind: 'planning_permission_missing', gate: 'exchange', severity: 'critical',
    title: 'Change of use or conversion without planning consent',
    detail: say('Examples: a house split into flats, a garage or shop converted to a home, a garden extended beyond the plot. Enforcement limits: England ten years (four where building work was finished, or a building became a single home, before 25 April 2024); Wales four and ten. A certificate of lawful use needs evidence of continuous use. Check building regulations, council tax, lease and insurance. Report to the lender.'),
    steps: { buyer: [other('Request Consent Or Proof Of Use', 'Ask for the permission, a certificate of lawful use, or sworn evidence of continuous use', 'We cannot find consent for this use: {issue}. Please send the planning permission or certificate of lawful use, or a statutory declaration with evidence of when the use began and that it has been continuous.'), lender('Report the use', 'We have found no planning consent for the following: {issue}. Please confirm you are content to lend.'), client('Advise Client On Risk', 'Explain the enforcement risk and the effect of a certificate', 'We have found no consent for how this property is used: {issue}. The council could require it to be reversed. We have asked the seller for evidence and will advise you when we have it.'), proof('Upload Certificate Or Consent'), policy, cut, accepts, over], seller: [client('Request Proof Of Use', 'Ask for the start date and evidence of it; no contact with the council yet', 'The buyer will ask for consent for: {issue}. Please tell us when this began and send evidence of the dates, such as bills, tenancies or council tax records. Do not contact the council until we have spoken.'), did('Record Application For Certificate', 'Reference And Date', 'doc'), proof('Upload Certificate Or Consent'), policy, accepts] },
  },
  planning_charge: {
    label: 'Unpaid Planning Agreement Or Community Levy', group: 'plans', sides: DEAL, when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'critical',
    title: 'Section 106 or infrastructure levy: payment not evidenced',
    detail: say('A section 106 agreement binds successive owners unless it exempts individual plots, and unpaid infrastructure levy can be a charge on the land. A self-build exemption is lost, and the levy falls due, if the home is sold or let within three years.'),
    steps: { buyer: [other('Request Proof Of Payment', 'Ask for the agreement, the discharge or receipt, and who pays anything outstanding', 'The search shows the following: {issue}. Please send the agreement and the council\'s confirmation that everything due has been paid, or confirm your client will pay it on or before completion.'), proof('Upload Discharge Or Receipt'), policy, cut, accepts], seller: [client('Request Proof Of Payment', 'Ask for the receipt or discharge and, for a self-build exemption, the completion date', 'The buyer will ask for proof that this has been paid: {issue}. Please send any receipt or letter from the council. If you had a self-build exemption, please tell us when the home was finished.'), did('Record Discharge Request To Council', 'Contact And Date', 'search'), proof('Upload Discharge Or Receipt'), accepts] },
  },
  nearby_development: {
    label: 'Development Planned Nearby', group: 'plans', sides: ['buyer'], when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'warning',
    title: 'Development or transport scheme nearby',
    detail: say('The local search covers the property only, not a neighbour\'s permission, a housing site, a railway or HS2 safeguarding. Safeguarded land can give a right to require the authority to buy.'),
    steps: { any: [client('Offer Planning Search', 'Explain the limits of the local search and offer a planning search', 'The council search covers only the property, not surrounding land. Building work may be planned nearby: {issue}. Please tell us if you want a planning search of the area. We will confirm the cost first.'), did('Record Planning Search', 'Search And Date', 'search'), lender('Report the scheme', 'The following scheme may affect the property: {issue}. Please confirm you are content to lend.'), proof('Upload Result'), cut, accepts, over] },
  },
  block_insurance: {
    label: 'Block Insurance Not Confirmed', group: 'lease', sides: DEAL, when: 'open', only: 'leasehold', kind: 'document_missing', gate: 'exchange', severity: 'warning',
    title: 'Buildings insurance for the block: not confirmed',
    detail: say('Check the sum insured, risks, any large excess or exclusion (escape of water, cladding), the noted interests of lender and leaseholders, and payment of the premium. Most lenders refuse an uninsured building.'),
    steps: { buyer: [other('Request Insurance Policy', 'Ask for the current schedule, the claims history and proof the premium is paid', 'The management pack does not confirm the buildings insurance. Please send the current schedule, the claims history and confirmation that the premium has been paid.'), lender('Report the insurance position', 'The insurance for the building has not been confirmed: {issue}. We will report again when we have the schedule.'), settle('Upload Insurance Policy', 'received'), accepts], any: [agent('Request Insurance Policy', 'Ask for the current schedule, the claims history and proof the premium is paid', 'Please send us the current buildings insurance schedule, the claims history and confirmation that the premium has been paid.'), settle('Upload Insurance Policy', 'received'), accepts] },
  },
  rent_never_asked: {
    label: 'Ground Rent Never Demanded', group: 'lease', sides: DEAL, when: 'open', only: 'leasehold', kind: 'ground_rent_issue', gate: 'exchange', severity: 'warning',
    title: 'Ground rent: no demand or receipt',
    detail: say('Ground rent is payable only when demanded in the prescribed form, and only six years can be claimed. Without a receipt compliance with the lease is unproven: agree a retention of up to six years\' rent, with a policy if the landlord cannot be traced.'),
    steps: { buyer: [other('Request Statement And Retention', 'Ask for a statement that none has been demanded and a retention for six years\' rent', 'We have no ground rent receipt. Please confirm in writing that no rent has been demanded, and that your client agrees to a retention of up to six years\' rent.'), settle('Record Agreed Retention', 'retention_agreed', 'money'), policy, cut, accepts], seller: [client('Request Rent History', 'Ask for the payment history and warn of a retention', 'We have no receipt for your ground rent. Please tell us when you last heard from the landlord or paid anything. You may be asked to agree a retention of up to six years\' rent in case it is claimed.'), other('Offer Retention', 'Say no rent has been demanded and offer a retention', 'No ground rent has been demanded from our client. Our client will agree a retention to cover any that could be claimed.'), settle('Record Agreed Retention', 'retention_agreed', 'money'), policy, accepts] },
  },
  right_to_buy_resale: {
    label: 'Home Bought Under Right To Buy', group: 'deal', sides: DEAL, when: 'pre', kind: 'right_to_buy_terms', gate: 'exchange', severity: 'critical',
    title: 'Right to Buy resale: first refusal and discount',
    detail: say('On a sale within 10 years (purchases on or after 18 January 2005) the home must first be offered to the former landlord or another social landlord, who has 8 weeks to accept. Within 5 years the discount is repaid on the sale price: all in the first year, then 80%, 60%, 40% and 20%. The register usually has a charge and a restriction.'),
    steps: { buyer: [other('Request Refusal And Discount Figure', 'Ask for the written refusal and confirmation the discount will be repaid', 'The property was bought under Right to Buy. Please send the former landlord\'s written refusal, and confirm any discount due will be repaid on completion and the charge and restriction removed.'), by('Landlord\'s 8-Week Acceptance Deadline', null), proof('Upload Refusal'), accepts], seller: [did('Record Offer Notice Served', 'Recipient, Method And Date', 'doc'), client('Advise Client On Repayment', 'Explain the first refusal, the 8 weeks and the discount to repay', 'Your former landlord must be offered the home first and has 8 weeks to reply. If you sell within 5 years of buying, part of the discount is repaid from the proceeds. We have asked for the figure.'), by('Landlord\'s 8-Week Acceptance Deadline', null), did('Record Discount To Repay', 'Amount, And Valid Until', 'money'), proof('Upload Refusal')] },
  },
  buying_with_tenant: {
    label: 'Sale With Tenant In Place', group: 'deal', sides: DEAL, when: 'open', kind: 'occupier_consent', gate: 'exchange', severity: 'critical',
    title: 'Sale subject to tenancy',
    detail: say('The buyer becomes landlord on completion and the contract must say so. Transfer the protected deposit, apportion rent, and notify the tenant in writing of the new landlord and payment details. Check arrears, safety certificates, licences and any notice served.'),
    steps: { buyer: [other('Request Tenancy Papers', 'Ask for the tenancy, rent history, deposit and safety certificates, licences and notices', 'The property is being sold with a tenant. Please send the tenancy agreement, 12 months\' rent history, the deposit certificate, the gas, electrical and energy certificates, any licence and any notice served.'), client('Advise Client On Landlord\'s Duties', 'Explain the landlord\'s duties and the limits on ending the tenancy', 'You will become this tenant\'s landlord on completion, responsible for the deposit, repairs and safety checks. You can end the tenancy only on grounds the law allows. Please confirm you want to proceed, and where the rent should be paid.'), lender('Report the tenancy', 'The property is being bought subject to a tenancy: {issue}. Please confirm you are content to lend.'), did('Record Rent And Deposit Apportionment', 'Amounts', 'money'), did('Record New Landlord Notice', 'Recipient', 'doc'), settle('Confirm Tenancy Terms Agreed', 'condition_satisfied', 'check'), over], any: [client('Request Tenancy Papers', 'Ask for the tenancy, rent history, deposit certificate and safety certificates', 'Your tenant is staying. Please send us the tenancy agreement, 12 months\' rent history, the deposit certificate, and the gas, electrical and energy certificates.'), did('Record Rent And Deposit Apportionment', 'Amounts', 'money'), did('Record Tenant Notified', 'Date', 'people'), settle('Confirm Tenancy Terms Agreed', 'condition_satisfied', 'check')] },
  },
  lodger: {
    label: 'Lodger Or Worker In Occupation', group: 'deal', sides: ALL, when: 'open', kind: 'occupier_consent', gate: 'exchange', severity: 'warning',
    title: 'Lodger or service occupier',
    detail: say('A lodger sharing with the owner can usually be removed on reasonable notice. Self-contained or job-related occupation may be a tenancy or have agricultural worker protection. Obtain a signed release and proof of vacation.'),
    steps: { buyer: [other('Request Occupier\'s Details', 'Ask for the terms of occupation, a signed release and a leaving date', 'We understand someone other than the seller lives at the property: {issue}. Please confirm the terms and the date they will leave, and send us their signed release.'), settle('Upload Signed Release', 'consent_obtained'), over], any: [client('Request Occupation Terms', 'Ask for the terms, any shared rooms, any link to a job and the leaving date', 'Please tell us about the person living with you: what they pay, whether you share the kitchen or bathroom, whether the home comes with a job, and when they will leave. Please send us any written agreement.'), settle('Upload Signed Release', 'consent_obtained'), settle('Confirm Occupier Has Left', 'condition_satisfied', 'check')] },
  },
  sublet_consent: {
    label: 'Flat Let Without Landlord\'s Consent', group: 'lease', sides: ALL, when: 'open', only: 'leasehold', kind: 'missing_consent', gate: 'exchange', severity: 'warning',
    title: 'Subletting without landlord\'s consent',
    detail: say('Many leases require consent, a fee and registration for each letting. Breach passes to the new owner. Obtain retrospective consent, and if the buyer intends to let, check the lease permits it.'),
    steps: { buyer: [other('Request Consent', 'Ask for the landlord\'s consent and registration of the letting', 'The flat is let. Please send the landlord\'s consent and proof the letting was registered as the lease requires.'), client('Request Letting Intentions', 'Ask whether the client intends to let the flat and explain what the lease requires', 'The lease requires the landlord\'s consent to any letting. Please tell us whether you plan to let the flat, so that we can check this is permitted.'), settle('Upload Consent', 'retrospective_consent'), policy, accepts], any: [did('Record Policy Ruled Out', 'An approach to the landlord usually rules out a policy', 'shield'), agent('Request Retrospective Consent', 'Ask the landlord for consent to the existing letting and the fee', 'Our client\'s flat is let. Please confirm your consent to the letting and any registration fee.'), settle('Upload Consent', 'retrospective_consent'), policy, accepts] },
  },
  buy_the_freehold: {
    label: 'Leasehold House', group: 'lease', sides: ['buyer', 'owner'], when: 'open', only: 'leasehold', kind: 'lease_defect', gate: 'none', severity: 'warning',
    title: 'Leasehold house: purchase of freehold',
    detail: say('A leaseholder of a house can usually buy the freehold or claim a longer lease. Check the lease for fees on sale, alteration or letting. Many lenders scrutinise rising ground rents on leasehold houses.'),
    steps: { buyer: [client('Advise Client On Freehold', 'Explain the lease and the option to buy the freehold', 'This house is leasehold: you would pay ground rent and need consent for some changes. You can usually buy the freehold, now or later. Please tell us whether you want us to ask for the price.'), other('Request Freehold Price', 'Ask whether the freeholder will sell, the price, and the fees the lease allows', 'Please confirm whether the freeholder will sell the freehold of this house and at what price, and list every fee the lease allows.'), settle('Confirm Lender Accepts Lease', 'lender_confirmed'), accepts, over], owner: [client('Advise Client On Freehold', 'Explain that the freehold can usually be bought and ask whether they want the price', 'Your house is leasehold. You can usually buy the freehold from the landlord. Please confirm whether you want us to ask for the price.'), agent('Request Freehold Price', 'Ask whether the freeholder will sell and at what price', 'Our client may wish to buy the freehold of this house. Please confirm the price and your costs.'), accepts] },
  },
  lease_lost: {
    label: 'Lease Lost Or Illegible', group: 'lease', sides: ALL, when: 'open', only: 'leasehold', kind: 'document_missing', gate: 'exchange', severity: 'critical',
    title: 'Lease missing or illegible',
    detail: say('Sources for a copy: HM Land Registry (form OC2), the landlord, a neighbour with the same form of lease, or the first buyer\'s solicitor. Failing that: a statutory declaration with a sample lease and a policy the lender accepts, or a new lease.'),
    steps: { seller: [did('Record Copy Ordered From HM Land Registry', 'Reference (OC2)', 'search'), client('Request Client\'s Copy', 'Ask for the copy of the lease they were given when they bought', 'We do not have a full, legible copy of your lease. Please send us the copy you were given when you bought, with its plan.'), agent('Request Landlord\'s Copy', 'Ask the landlord or managing agent for a full copy of the lease and plan', 'We do not have a full, legible copy of the lease. Please send us one, with its plan.'), settle('Upload Lease', 'received'), policy, accepts], any: [did('Record Copy Ordered From HM Land Registry', 'Reference (OC2)', 'search'), agent('Request Landlord\'s Copy', 'Ask the landlord or managing agent for a full copy of the lease and plan', 'We do not have a full, legible copy of the lease. Please send us one, with its plan.'), other('Request Full Copy', 'Ask for a full, legible copy of the lease and plan', 'The copy of the lease we have is missing or illegible. Please send us a full, legible copy with its plan.'), settle('Upload Lease', 'received'), policy, accepts] },
  },
  receiver_sale: {
    label: 'Sale By A Receiver', group: 'deal', sides: ['buyer'], when: 'pre', kind: 'mortgagee_sale', gate: 'exchange', severity: 'critical',
    title: 'Sale by receiver: appointment and authority',
    detail: say('The receiver must show the mortgage, the deed of appointment and that the power had arisen. Their agency ends on the owner\'s insolvency, so the lender should usually sell or join in. No warranties or title guarantee. Later charges must be released: unlike a lender\'s sale, a receiver\'s does not clear them.'),
    steps: { any: [other('Request Evidence Of Authority', 'Ask for the mortgage, the deed of appointment, and releases of every later charge', 'Please send the mortgage and the deed of appointment, and confirm that the power to appoint had arisen and that each later charge will be released on completion.'), client('Advise Client On Terms Of Sale', 'Explain that no promises are given and recommend a full survey', 'The seller is a receiver and gives no promises about the property\'s condition or history. Please inspect it and obtain a full survey before you commit.'), proof('Upload Appointment'), policy, accepts, over] },
  },
  live_dispute: {
    label: 'Boundary Or Neighbour Dispute', group: 'property', sides: DEAL, when: 'open', kind: 'boundary_discrepancy', gate: 'exchange', severity: 'critical',
    title: 'Current dispute with neighbour',
    detail: say('It must be disclosed, and binds a buyer. Options: a boundary agreement noted on both titles, or a determined boundary (form DB with a plan accurate to 10mm, signed by the neighbour or supported by evidence). Agree who bears the cost before exchange.'),
    steps: { buyer: [other('Request Correspondence', 'Ask for the letters, each side\'s claim, and settlement before exchange', 'Please send all correspondence about the dispute, set out each side\'s claim, and confirm whether your client will settle it before exchange: {issue}.'), client('Advise Client On Risk', 'Explain that the client would take on the dispute and ask for instructions', 'There is a dispute with a neighbour: {issue}. If you buy, you would take it on. Please confirm whether you will proceed only if it is settled first.'), proof('Upload Agreement'), cut, accepts, over], seller: [client('Request Correspondence', 'Ask for all letters and explain that the dispute must be disclosed', 'You must disclose the dispute with your neighbour to the buyer: {issue}. Please send us all correspondence, and tell us whether you want to settle it before the sale.'), did('Record Boundary Agreement Or Form DB', 'Document And Date', 'doc'), proof('Upload Agreement'), accepts] },
  },
  title_mistake: {
    label: 'Error In Register Or Title Plan', group: 'property', sides: ALL, when: 'any', kind: 'title_defect', gate: 'exchange', severity: 'critical',
    title: 'Error in register or title plan',
    detail: say('Land omitted, titles overlapping, or an entry made by fraud or mistake. Correct by form AP1 with evidence; the affected owner is notified. A registered owner in possession is usually protected unless they caused the mistake by fraud or lack of care, or it would be unjust not to correct it. Compensation may be payable. An objection adds months.'),
    steps: { buyer: [other('Request Correction', 'Ask for it to be corrected before exchange, with their evidence', 'The register or plan appears to be wrong: {issue}. Please have it corrected before exchange, or confirm what evidence your client has.'), client('Advise Client On Error', 'Explain the error, that the seller must correct it, and the likely time', 'There is an error in the registered title to this property: {issue}. We have asked the seller\'s solicitor to have it corrected, which can take some time. Do not commit until we confirm it is settled.'), did('Record Seller\'s Correction Application', 'Form, Reference And Date', 'doc'), by('Review Date', 20), proof('Upload Corrected Register'), policy, accepts], seller: [did('Record Correction Application', 'Form, Reference And Date', 'doc'), client('Advise Client On Error', 'Explain the error and how it is corrected, and ask for their evidence', 'There is an error in the registered title to your property: {issue}. It must be corrected before you can sell. Please send us any plans, deeds or photographs you have.'), other('Notify Buyer\'s Solicitor', 'Report the error and say it is being corrected', 'We have found the following error in the register or plan and are applying to correct it: {issue}. We will send you the new register when it is done.'), by('Review Date', 20), proof('Upload Corrected Register'), policy, accepts], any: [did('Record Correction Application', 'Form, Reference And Date', 'doc'), client('Advise Client On Error', 'Explain the error, how it is corrected and the likely time', 'There is an error in the registered title to this property: {issue}. We are applying to HM Land Registry to correct it. This can take some time. We will report progress to you.'), by('Review Date', 20), proof('Upload Corrected Register'), policy, accepts] },
  },
  unknown_covenants: {
    label: 'Deed With Covenants Lost', group: 'property', sides: ALL, when: 'open', kind: 'restrictive_covenant', gate: 'exchange', severity: 'warning',
    title: 'Unknown covenants: deed not produced on first registration',
    detail: say('Ask HM Land Registry for any copy and check neighbouring titles. Failing that, an unknown covenants policy is usual. Do not contact anyone who may have the benefit.'),
    steps: { seller: [client('Request Old Deeds', 'Ask for any old deeds or a policy from their purchase', 'Your title refers to covenants in an old deed that HM Land Registry does not hold. Please send us any old deeds and insurance policy from when you bought. Do not contact anyone about it: this can prevent us arranging insurance.'), other('Notify Buyer\'s Solicitor', 'Say the deed is not available and offer a policy', 'The deed containing the covenants was not produced on first registration and our client does not hold it. Our client will provide an indemnity policy.'), policy, settle('Record Deed Found', 'other')], any: [did('Record Search Of Neighbouring Titles', 'Result', 'search'), other('Request Deed', 'Ask for a copy of the deed or any earlier policy', 'The register refers to covenants in a deed that was not produced. Please send a copy if your client has one, or any earlier insurance policy.'), client('Advise Client On Covenants', 'Explain that the covenants are unknown and that insurance can cover them', 'The title refers to restrictions on the property in a deed that has been lost. Insurance can cover the risk. Do not contact anyone about it.'), policy, accepts] },
  },
  narrow_access: {
    label: 'Right Of Way Does Not Cover The Use', group: 'property', sides: DEAL, when: 'pre', kind: 'missing_easement', gate: 'exchange', severity: 'critical',
    title: 'Right of way: insufficient for present use',
    detail: say('The right may be limited to foot, one house or farm use, and cannot be extended to other land. Options: a deed with the owner, sworn evidence of twenty years\' use, or a policy. Contact with the owner can rule out insurance.'),
    steps: { buyer: [other('Request Evidence Or New Deed', 'Ask for sworn evidence of the use or a deed widening the right', 'The right of way does not cover the present use: {issue}. Please send a statutory declaration of its use for the last twenty years, or arrange a deed that widens it.'), lender('Report the access', 'The right of way is narrower than the use made of it: {issue}. Please confirm you are content to lend.'), client('Advise Client On Risk', 'Explain the extent of the right and what could be stopped', 'The legal right of way is narrower than its actual use: {issue}. The owner could object. Please tell us how you plan to use the access.'), settle('Upload Deed', 'deed_or_declaration'), policy, accepts, over], seller: [client('Request History Of Use', 'Ask how long and how the access has been used; ask them not to contact the owner yet', 'The buyer will ask about your right of way: {issue}. Please tell us who has used it, how and for how long. Do not contact the owner of the land yet.'), settle('Upload Deed Or Declaration', 'deed_or_declaration'), policy, accepts] },
  },
  overriding_interests: {
    label: 'Rights Not Shown On The Register', group: 'property', sides: ALL, when: 'open', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Unregistered interests: short leases, occupiers and others',
    detail: say('Leases of seven years or less, occupiers with a share and some old rights bind a buyer without registration. Resolve each before exchange. Disclose those known on registration (form DI, with evidence).'),
    steps: { seller: [client('Request Details From Client', 'Ask who uses or claims the right and since when', 'We must tell the buyer about the following: {issue}. Please tell us who uses or claims it and since when, and send us any documents.'), other('Disclose To Buyer\'s Solicitor', 'Disclose the interest', 'Our client discloses the following, which is not on the register: {issue}. Please confirm if you need anything further.'), proof('Upload Papers'), accepts], any: [other('Request Details Of Rights', 'Ask who is in occupation or has an unregistered lease or right', 'Please tell us about anyone who lives at, rents or has rights over the property that the register does not show: {issue}. Please send the documents.'), client('Request Details From Client', 'Ask what the client knows or saw about anyone using the property', 'Please tell us about anyone you know of who lives at, rents or uses part of the property: {issue}.'), did('Record Interest For Form DI', 'Interest And Document', 'doc'), proof('Upload Document'), policy, accepts] },
  },
  index_map_result: {
    label: 'Unexpected Index Map Search Result', group: 'property', sides: ALL, when: 'open', kind: 'search_adverse_entry', gate: 'exchange', severity: 'warning',
    title: 'Index map search: unregistered land, other title or caution',
    detail: say('Unregistered land needs deeds; a second title means another owner or a separate transfer; a caution means a third-party claim. Check for pending applications.'),
    steps: { seller: [did('Record Explanation Or Correction', 'Explanation, And Action Taken', 'search'), client('Request Details From Client', 'Ask about the land and any other title', 'A search of the official map shows the following about your property: {issue}. Please tell us what you know and send us any deeds or plans you hold.'), other('Report To Buyer\'s Solicitor', 'Explain the result and the action being taken', 'The index map result shows the following: {issue}. We are dealing with it and will send you our evidence.'), proof('Upload Evidence'), accepts], any: [did('Record Titles Downloaded', 'Title Numbers', 'search'), other('Request Title To Extra Land', 'Ask for the deeds or title for the part not covered', 'The index map search shows the following: {issue}. Please send the deeds or title for that part and confirm it is included.'), client('Notify Client', 'Explain which part is affected', 'A search of the official map shows the following: {issue}. We are checking its effect and will report to you.'), proof('Upload Titles'), policy, accepts] },
  },
  squatters: {
    label: 'Squatters In The Property', group: 'deal', sides: ALL, when: 'open', kind: 'occupier_consent', gate: 'completion', severity: 'critical',
    title: 'Squatters in occupation',
    detail: say('Residential squatting is an offence: report to the police. Otherwise apply for an interim possession order within 28 days of discovery. Do not complete until vacant and secure. Notify the insurer: many policies exclude an empty home.'),
    steps: { buyer: [client('Notify Client', 'Say there are trespassers, that the seller must remove them, and not to enter', 'There are trespassers in the property, and the seller must remove them before completion. Do not go to the property or approach them. We will not complete until it is empty and secure.'), other('Request Proof Of Vacation', 'Ask what is being done and for proof the property is empty and secure', 'There are trespassers in the property. Please confirm the steps being taken to remove them. Our client will not complete until it is empty and secure.'), did('Record Vacant Inspection', 'Inspected By, And Date', 'people'), dates, settle('Confirm Property Empty And Secure', 'condition_satisfied', 'check'), over], owner: [client('Advise Client On Action', 'Tell the client to report it to the police and insurer today and not to force entry', 'There are trespassers in your property. Please report this to the police and your insurer today, and send us the police reference. Do not force entry.'), by('Last Day For Interim Possession Order', 20), settle('Confirm Property Empty And Secure', 'condition_satisfied', 'check'), over], any: [client('Advise Client On Action', 'Tell the client to report it to the police and insurer today and not to force entry', 'There are trespassers in the property. Please report this to the police and your insurer today, and send us the police reference. Do not force entry.'), other('Notify Other Side', 'Report the action being taken and ask for the dates to move if needed', 'There are trespassers in the property and our client is having them removed. We will confirm when it is empty and secure. Please confirm whether your client would agree a later date.'), by('Last Day For Interim Possession Order', 20), settle('Confirm Property Empty And Secure', 'condition_satisfied', 'check'), over] },
  },
  sporting_rights: {
    label: 'Fishing, Shooting Or Other Rights To Take From Land', group: 'property', sides: DEAL, when: 'pre', kind: 'third_party_encumbrance', gate: 'exchange', severity: 'warning',
    title: 'Fishing, shooting, grazing or mineral rights',
    detail: say('The right may burden the property or be sold with it over other land. Check the deed, who uses it, when, any rent, and whether it has its own title.'),
    steps: { seller: [client('Request Details From Client', 'Ask who uses it, when, and what is paid', 'The buyer will ask about the following right: {issue}. Please tell us who uses it, when, and what is paid, and send any agreement.'), other('Report To Buyer\'s Solicitor', 'Say who has the right and on what terms', 'Our client instructs us as follows on this right: {issue}. Please confirm if you need anything further.'), proof('Upload Deed'), accepts], any: [other('Request Deed', 'Ask for the deed, who uses the right and when, and any rent', 'Please send us the deed for the following right, and confirm who uses it, when, and what is paid: {issue}.'), client('Advise Client On Right', 'Explain who can enter the land and for what, or what the right includes', 'The property is subject to, or has the benefit of, the following right: {issue}. Please tell us if this affects your plans.'), proof('Upload Deed'), accepts] },
  },
  commonhold_arrears: {
    label: 'Commonhold Association Arrears', group: 'lease', sides: DEAL, when: 'open', kind: 'service_charge_issue', gate: 'completion', severity: 'warning',
    title: 'Commonhold: unpaid assessments',
    detail: say('A new unit-holder is liable for the former owner\'s arrears, capped at the figure in the unit information certificate (form 9). Pay from the proceeds and notify the association of the transfer after completion.'),
    steps: { seller: [agent('Request Unit Information Certificate', 'Ask the association for the certificate and the sums due', 'Please send us the commonhold unit information certificate for this unit, showing all sums due to completion.'), client('Notify Client Of Arrears', 'State the arrears and that they are paid from the proceeds', 'The commonhold association claims the following arrears on your unit: {issue}. They will be paid from the sale proceeds. Please tell us today if you disagree.'), other('Confirm Payment On Completion', 'Confirm arrears are cleared from the proceeds', 'All sums owed to the commonhold association will be paid from the sale proceeds on completion.'), proof('Upload Certificate'), settle('Record Agreed Retention', 'retention_agreed', 'money')], any: [agent('Request Unit Information Certificate', 'Ask the association for the certificate and the sums due', 'Please send us the commonhold unit information certificate for this unit, showing all sums due to completion.'), other('Request Payment On Completion', 'Confirm arrears are cleared from the proceeds', 'Please confirm that all sums owed to the commonhold association will be paid on or before completion.'), proof('Upload Certificate'), settle('Record Agreed Retention', 'retention_agreed', 'money'), accepts] },
  },
  drainage_rates: {
    label: 'Drainage Board Rates Or Ditches', group: 'property', sides: DEAL, when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'info',
    title: 'Internal drainage board area',
    detail: say('The board can charge rates, require ditches to be kept clear, and must consent to building near a watercourse. Obtain the last demand, apportion it, and check any extension had consent.'),
    steps: { seller: [client('Request Last Demand', 'Ask for the last rates demand and any consent for works near water', 'The property is in a drainage board area. Please send us the last demand you paid and any consent for work near a ditch or stream.'), proof('Upload Demand'), accepts], any: [other('Request Demand And Consents', 'Ask for the last rates demand and consent for any works near water', 'The property is in a drainage board area. Please send the last rates demand and the board\'s consent for any works near the watercourse.'), client('Advise Client On Obligations', 'Explain the annual charge and the duty to keep ditches clear', 'The property is in a drainage board area. There may be an annual charge, you must keep ditches clear, and building near them needs the board\'s consent.'), proof('Upload Demand'), accepts] },
  },
  property_history: {
    label: 'Fire, Drug Use, Death Or Crime At The Property', group: 'property', sides: DEAL, when: 'pre', kind: 'disclosure_concern', gate: 'exchange', severity: 'warning',
    title: 'Material incident at the property',
    detail: say('A seller must not mislead when asked, and an agent must disclose what would affect a decision. Fire damage or drug contamination also needs a survey and disclosure to the insurer.'),
    steps: { buyer: [other('Request Details', 'Ask what happened, when, the remedial work and the certificates', 'Please confirm what happened at the property, when, and the remedial work done, with any certificates: {issue}.'), client('Notify Client', 'Report the facts and ask whether they affect the decision to buy', 'We have been told the following about the property: {issue}. Please confirm whether you want to proceed, and that your insurer will cover the property.'), proof('Upload Reply'), cut, accepts, over], seller: [client('Request Client\'s Account', 'Ask for the facts and explain that the reply to the buyer must be true and complete', 'Please tell us what happened and what was done about it: {issue}. Any reply to the buyer must be true and complete, or they could claim against you.'), other('Disclose To Buyer\'s Solicitor', 'Disclose the facts agreed with the client', 'Our client instructs us to disclose the following about the property: {issue}.'), proof('Record Disclosure Made'), accepts] },
  },
  hard_to_insure: {
    label: 'Property Hard To Insure', group: 'property', sides: ['buyer'], when: 'pre', kind: 'environmental_risk', gate: 'exchange', severity: 'critical',
    title: 'Buildings insurance: terms needed before exchange',
    detail: say('Claims, flooding, subsidence, thatch or unusual construction can prevent cover or carry a large excess. Risk usually passes on exchange and the lender needs full cover: obtain a written quotation first.'),
    steps: { any: [client('Request Insurance Quote', 'Ask the client to obtain a written quote now with full disclosure to the insurer', 'This property may be hard to insure: {issue}. Please obtain a written quote now and disclose this to the insurer. Cover must be in place on the day contracts are exchanged.'), other('Request Claims History', 'Ask for the present insurer, the claims history and any special terms', 'Please confirm the property\'s present insurer, any claims made, and any special terms or excess.'), lender('Report the insurance terms', 'The property can only be insured on the following terms: {issue}. Please confirm you are content to lend.'), proof('Upload Insurance Quote'), cut, accepts, over] },
  },
  hazardous_materials: {
    label: 'Asbestos, Lead Or Unsafe Electrics', group: 'build', sides: DEAL, when: 'pre', kind: 'survey_defect', gate: 'exchange', severity: 'warning',
    title: 'Asbestos, lead or outdated electrics',
    detail: say('Common in homes built before 2000. Undisturbed asbestos is usually safe; planned work is the risk. Obtain a specialist\'s report and price before exchange. A landlord must hold a current electrical report.'),
    steps: { buyer: [client('Recommend Specialist Inspection', 'Recommend a specialist inspection before exchange and ask about planned work', 'The following was found: {issue}. We recommend a specialist inspection and quote before you commit, particularly if you plan any work. Please tell us how you want to proceed.'), other('Request Reports', 'Ask for any asbestos survey, electrical report or removal certificate', 'Please send any asbestos survey, electrical report or removal certificate for the property: {issue}.'), settle('Upload Clear Report', 'specialist_report_clear'), cut, accepts, over], seller: [client('Request Reports', 'Ask for any survey, electrical report or removal certificate', 'The buyer has asked about this: {issue}. Please send us any survey, electrical report or removal certificate you have.'), settle('Upload Clear Report', 'specialist_report_clear'), cut, accepts] },
  },
  radon_noise: {
    label: 'Radon, Noise Or Smoke Control Area', group: 'property', sides: ['buyer'], when: 'pre', kind: 'environmental_risk', gate: 'exchange', severity: 'warning',
    title: 'Radon, noise or smoke control',
    detail: say('Radon: obtain a test result, or agree a retention until a three-month test is done. Noise: ask for complaints and orders. Smoke control: a stove must be an exempt one. Advise the client before exchange.'),
    steps: { any: [other('Propose Radon Retention', 'Propose a retention until a three-month test, with its use and release', 'The property is in a radon area with no test result. We propose a retention until a three-month test after completion: {issue}. It pays for works if the level is high, and is otherwise released to your client. Please confirm agreement and the amount.'), did('Record Retention In Contract', 'Amount, Holder And Release Date', 'money'), by('Three-Month Radon Test Result Due', null), other('Request Test Results And Notices', 'Ask for a radon test, noise complaints, or the stove\'s certificate', 'The searches or forms show the following: {issue}. Please confirm what your client knows and send any test result, notice or certificate.'), client('Advise Client On Result', 'Explain the effect and the options', 'The searches or forms show the following: {issue}. Please confirm whether you want a test or further information before you commit.'), settle('Record Retention Until Test', 'retention_agreed', 'money'), proof('Upload Result'), cut, accepts] },
  },
  protected_tree: {
    label: 'Protected Tree', group: 'plans', sides: DEAL, when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'info',
    title: 'Tree preservation order',
    detail: say('Work to a protected tree without council consent is an offence; in a conservation area most trees need six weeks\' notice. Ask for consent for past work, and the insurer\'s view if the tree is close to the house.'),
    steps: { buyer: [other('Request Order And Consents', 'Ask for the order, its plan and consent for any past work', 'The search shows a tree preservation order. Please send the order with its plan, and the council\'s consent for any work done to the trees.'), client('Advise Client On Tree', 'Explain that consent is needed before any work to the tree', 'There is a protected tree at the property. Cutting or pruning it needs the council\'s consent. If it is close to the house, please tell your surveyor and insurer.'), proof('Upload Order'), accepts], seller: [client('Request Past Work Details', 'Ask whether any work was done and for the consent', 'There is a protected tree at your property. Please tell us of any work done to it and send us the council\'s consent.'), proof('Upload Consent'), accepts] },
  },
  estate_consent_fee: {
    label: 'Estate Fee For Past Works', group: 'property', sides: DEAL, when: 'open', kind: 'restrictive_covenant', gate: 'exchange', severity: 'warning',
    title: 'Estate or manor: fee for retrospective consent',
    detail: say('Check the covenant exists and the claimant still has the benefit before paying. After contact a policy is usually unavailable: negotiate who pays, and one consent for all past works.'),
    steps: { seller: [did('Record Check Of Benefit', 'Deed And Date', 'search'), client('Request Fee Instructions', 'Explain the fee and whether it is due, and ask for instructions', 'The estate owner is asking for a fee to approve past work: {issue}. We are checking whether it is due. If so, the buyer will expect you to pay. Please tell us whether you agree, and do not reply to them yourself.'), other('Notify Buyer\'s Solicitor', 'Say how the fee is being dealt with', 'The estate has asked for a fee for consent to past works. We will send you the consent, or confirm why none is needed.'), settle('Upload Consent', 'retrospective_consent'), accepts], any: [did('Record Check Of Benefit', 'Deed And Date', 'search'), other('Request Payment By Seller', 'Ask for payment by the seller for one consent covering all past works', 'The estate asks a fee for consent to past works: {issue}. Please confirm your client\'s position on paying for one consent covering all works to date.'), client('Advise Client On Fee', 'Explain the fee, whether it is due and who should pay', 'The estate owner is asking for a fee to approve past work: {issue}. We are checking whether it is due and who should pay.'), settle('Upload Consent', 'retrospective_consent'), accepts] },
  },
  houseboat: {
    label: 'Houseboat Or Floating Home', group: 'deal', sides: DEAL, when: 'open', kind: 'other', gate: 'exchange', severity: 'critical',
    title: 'Houseboat: bill of sale and mooring',
    detail: say('Not land: sold by bill of sale, without HM Land Registry or an ordinary mortgage. Check the mooring (owner, term, assignability, residential use), licence, safety certificate, hull survey, marine mortgage and register of ships. Check our own insurance covers the work.'),
    steps: { buyer: [other('Request Boat Papers', 'Ask for the bill of sale, mooring agreement, licence, safety certificate and proof of no debt', 'Please send the earlier bill of sale, the mooring agreement, the boat licence and safety certificate, proof of any registration, and confirmation that nothing is owed on the boat.'), client('Advise Client On Purchase', 'Explain that this is a boat and mooring, not land, and recommend a hull survey', 'You are buying a boat and the right to moor it, not land. Please obtain a hull survey, and check how long the mooring lasts and that living aboard is permitted.'), ask('partner', 'Refer To Partner: Ability To Act'), proof('Upload Mooring Agreement'), accepts, over], seller: [client('Request Boat Papers', 'Ask for the bill of sale, mooring agreement, licence and safety certificate', 'Please send us your bill of sale, the mooring agreement, the boat licence and safety certificate, and details of any loan on the boat.'), ask('partner', 'Refer To Partner: Ability To Act'), proof('Upload Mooring Agreement'), accepts] },
  },
  welsh_language: {
    label: 'Client Wants To Use Welsh', group: 'client', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'info',
    title: 'Documents in Welsh',
    detail: say('HM Land Registry accepts Welsh applications on its Welsh forms, for land in Wales. Agree which language prevails if the contract is in both, and use a qualified translator for anything the client relies on.'),
    steps: { any: [client('Request Language Preference', 'Ask which letters and documents they would like in Welsh', 'Please tell us which letters and documents you would like in Welsh, and whether you would prefer to speak to us in Welsh.'), did('Record Welsh Forms And Translator', 'Documents', 'doc'), other('Agree Contract Language', 'Agree which language version prevails', 'Our client would like to use Welsh. Please confirm you agree, and which version of the contract is to prevail.'), accepts] },
  },
  wales_drainage: {
    label: 'Private Drainage In Wales', group: 'services', sides: DEAL, when: 'pre', kind: 'search_adverse_entry', gate: 'exchange', severity: 'warning',
    title: 'Private drainage in Wales: registration',
    detail: say('A septic tank or treatment plant normally needs registration with Natural Resources Wales, or a permit, in the new owner\'s name after completion. Have it inspected. New homes and larger works may also need surface water drainage approval.'),
    steps: { buyer: [other('Request Drainage Registration', 'Ask for the Natural Resources Wales registration or permit and the servicing record', 'The property has private drainage. Please send the Natural Resources Wales registration or permit, a plan of the system, and the emptying and servicing record.'), client('Advise Client On Drainage', 'Explain that they are responsible for the system and should have it inspected', 'The property is not on mains drainage, and you would be responsible for the tank and its outfall. Please have it inspected, and transfer the registration to your name after completion.'), proof('Upload Registration'), cut, accepts], seller: [client('Request Drainage Registration', 'Ask for the registration or permit and the servicing record', 'The buyer will ask about your private drainage. Please send us the Natural Resources Wales registration and the emptying and servicing record, or tell us if it was never registered.'), proof('Upload Registration'), accepts] },
  },
  shop_with_flat: {
    label: 'Part Shop Or Business', group: 'deal', sides: DEAL, when: 'pre', kind: 'other', gate: 'exchange', severity: 'critical',
    title: 'Mixed use: commercial element',
    detail: say('Needs commercial enquiries (CPSE), the business lease, rates, planning use, fire and asbestos records, and an energy certificate for that part. VAT may be charged. A home loan may not be available. Mixed-use Stamp Duty rates apply only to genuine use.'),
    steps: { buyer: [other('Request Commercial Replies', 'Ask for commercial property replies, the business lease, rates and the VAT position', 'Part of the property is used for business. Please send replies to commercial enquiries, any business lease, the rates bill and the fire and asbestos records, and confirm whether VAT will be charged.'), lender('Report the business use', 'Part of the property is used for business: {issue}. Please confirm you are content to lend.'), ask('partner', 'Refer Allocation To Partner'), proof('Upload Replies'), accepts, over], seller: [client('Request Business Papers', 'Ask for the lease, rates, records and whether VAT was opted for', 'Part of your property is used for business. Please send us any lease, the rates bill, and the fire and asbestos records, and tell us whether you charge VAT on it.'), ask('partner', 'Refer Allocation To Partner'), proof('Upload Replies'), accepts] },
  },
  // People and how they hold it
  vulnerable: {
    label: 'Client May Need Extra Support', group: 'client', sides: ALL, when: 'any', kind: 'vulnerable_client', gate: 'none', severity: 'warning',
    title: 'Vulnerable client: capacity and support',
    detail: say('Indicators: age, illness, bereavement, language, or someone else giving instructions. See the client alone and record their understanding and own decision. A relative may pass on messages only with written authority; confirm instructions with the client.'),
    steps: { any: [client('Request Support Needs', 'Ask for their preferred contact method, support needs and any authorised helper', 'Please tell us how you prefer to be contacted, whether you need any support, and whether you would like us to speak to someone on your behalf.'), did('Record Meeting Alone', 'Date, And Seen By', 'people'), did('Record Client\'s Understanding', 'How It Was Checked', 'check'), proof('Upload Helper\'s Authority'), ask('partner', 'Refer To Partner'), accepts] },
  },
  home_to_child: {
    label: 'Gift Or Cheap Sale By Parent To Family', group: 'client', sides: ['seller', 'owner'], when: 'open', kind: 'undervalue_transfer', gate: 'completion', severity: 'critical',
    title: 'Gift of home to family: advice and undue influence',
    detail: say('See the giver alone and recommend independent legal advice: loss of control; care fee assessment; Inheritance Tax on death within seven years, or indefinitely if they stay rent-free; Capital Gains Tax on full value; reversal on bankruptcy. Greater care is needed where the giver relies on the recipient.'),
    steps: { any: [client('Advise Client On Gift', 'Explain loss of control, care fees and tax, and recommend independent legal advice', 'If you give your home away you lose control of it. The council may still count it for care fees, and Inheritance Tax and Capital Gains Tax may be due. We recommend independent legal advice. Please confirm whether you have taken it.'), did('Record Meeting Alone', 'Date, And Seen By', 'people'), did('Record Solvency Declaration', 'Date', 'doc'), proof('Upload Independent Advice Certificate'), ask('partner', 'Refer To Partner'), policy, accepts] },
  },
  deputy_sale: {
    label: 'Deputy Selling', group: 'death', sides: ['seller', 'owner'], when: 'open', kind: 'power_of_attorney_issue', gate: 'exchange', severity: 'critical',
    title: 'Deputy: authority under court order',
    detail: say('Check the sealed order: power to sell the home, minimum price, evidence required and security bond. A deputy cannot sign as trustee for a co-owner: the court appoints a replacement. The proceeds stay in the name of the person lacking capacity.'),
    steps: { any: [client('Request Court Order', 'Ask for the sealed order, proof the bond is in place, and a valuation', 'Please send us the sealed Court of Protection order, proof that the security bond is in place, and a valuation supporting the price.'), did('Record Authority To Sell', 'Paragraph Of Order', 'doc'), did('Record Replacement Trustee', 'Order And Date', 'people'), settle('Confirm Order Checked', 'attorney_verified'), proof('Upload Court Order'), ask('partner', 'Refer To Partner')] },
  },
  attorney_self_dealing: {
    label: 'Attorney Buying, Giving Or Selling Cheaply', group: 'death', sides: ALL, when: 'open', kind: 'power_of_attorney_issue', gate: 'exchange', severity: 'critical',
    title: 'Attorney benefiting from transaction',
    detail: say('An attorney must act in the donor\'s best interests and not profit. A sale to themselves or family below value, or a gift beyond small customary ones, normally needs the Court of Protection\'s prior permission. A donor with capacity can decide with independent legal advice: see them alone and record it. An independent valuation is the minimum.'),
    steps: { seller: [client('Request Independent Valuation', 'Ask for an independent valuation and explain that the court may have to approve', 'The attorney may benefit from this transaction, and the Court of Protection may have to approve it. Please send us an independent valuation and details of what has been agreed. Nothing can be signed until this is settled.'), ask('partner', 'Refer To Partner'), did('Record Donor Meeting Or Loss Of Capacity', 'Seen By, Date And What Was Said', 'people'), proof('Upload Court\'s Permission'), over], any: [client('Request Independent Valuation', 'Ask for an independent valuation and explain that the court may have to approve', 'The attorney stands to benefit, and the Court of Protection may have to approve the sale first. Please send us an independent valuation and details of what has been agreed.'), other('Request Court\'s Permission', 'Ask for the valuation and the court\'s permission', 'The attorney appears to benefit from this sale: {issue}. Please send an independent valuation and the Court of Protection\'s permission.'), ask('partner', 'Refer To Partner'), proof('Upload Court\'s Permission'), over] },
  },
  several_executors: {
    label: 'More Than One Executor Or Administrator', group: 'death', sides: DEAL, when: 'open', kind: 'probate_issue', gate: 'exchange', severity: 'warning',
    title: 'Executors and administrators: signatories',
    detail: say('Everyone named in the grant signs the contract and transfer; an executor who renounced or has power reserved does not. Two administrators are normally needed on intestacy where a beneficiary is under 18 or there is a life interest. If a named executor refuses, apply to court.'),
    steps: { buyer: [other('Request Grant And Signatories', 'Ask for the grant and confirmation that everyone named in it will sign', 'Please send an official copy of the grant and confirm that everyone named in it will sign the contract and the transfer.'), settle('Upload Grant', 'grant_obtained'), over], any: [client('Request Executors\' Details', 'Ask who is named, whether anyone stepped aside, and for contact details', 'Please send us the grant and contact details for everyone named in it, and tell us whether anyone named in the will chose not to act. Each must prove their identity and sign.'), did('Record Executors\' ID Checks', 'Names', 'people'), settle('Upload Grant', 'grant_obtained'), ask('partner', 'Refer To Partner')] },
  },
  beneficiary_objects: {
    label: 'Beneficiary In Occupation Or Objecting', group: 'death', sides: ['seller', 'owner'], when: 'open', kind: 'probate_issue', gate: 'exchange', severity: 'critical',
    title: 'Beneficiary in occupation or objecting to sale',
    detail: say('Executors can sell without every beneficiary\'s agreement, but must act for all at a fair price. A caveat stops the grant; a claim can freeze the proceeds. An occupier signs to leave, or a possession order is needed. Distribute nothing while a claim is threatened.'),
    steps: { any: [client('Request Details Of Objection', 'Ask who objects and why, and who lives there', 'Please tell us who objects to the sale and why, and whether anyone is living at the property: {issue}. An executor can usually sell, but must be fair to every beneficiary.'), did('Record Caveat Search', 'Result And Date', 'search'), proof('Upload Agreement Or Release'), ask('partner', 'Refer To Partner'), over] },
  },
  trustees_selling: {
    label: 'Trustees Selling Or Buying', group: 'client', sides: ALL, when: 'open', kind: 'trust_client', gate: 'exchange', severity: 'warning',
    title: 'Trustees: signatories and trust registration',
    detail: say('At least two trustees (or a trust corporation) must sign and give receipt to overreach the beneficial interests. Check every appointment. Most express trusts must be on HMRC\'s Trust Registration Service: obtain proof and report any discrepancy. Beneficiaries should be consulted.'),
    steps: { buyer: [other('Request Sellers\' Trust Papers', 'Ask for the trust deed, appointments, and two trustees (or a trust corporation) to sign and give receipt', 'We understand the sellers are trustees. Please send us the trust deed and every appointment, and confirm at least two trustees, or a trust corporation, will sign the transfer and give receipt.'), client('Request Our Clients\' Trust Papers', 'Only if our own clients buy as trustees: ask for the trust deed, appointments and registration proof', 'Please send us the trust deed, any document changing the trustees, proof of registration with HMRC\'s Trust Registration Service, and identification for each trustee.'), did('Record Two Trustees Signing', 'Names', 'people'), did('Record Trust Registration', 'Reference', 'shield'), proof('Upload Trust Papers'), ask('partner', 'Refer To Partner')], any: [client('Request Trust Papers', 'Ask for the trust deed, every appointment of trustees, and the trust register proof', 'Please send us the trust deed, any document changing the trustees, proof of registration with HMRC\'s Trust Registration Service, and identification for each trustee.'), did('Record Two Trustees Signing', 'Names', 'people'), did('Record Trust Registration', 'Reference', 'shield'), proof('Upload Trust Papers'), ask('partner', 'Refer To Partner')] },
  },
  company_client: {
    label: 'Company, LLP Or Partnership Client', group: 'client', sides: ALL, when: 'open', kind: 'company_buyer_checks', gate: 'exchange', severity: 'warning',
    title: 'Company, LLP or partnership: authority and ownership',
    detail: say('Check status, officers, charges and control at Companies House, and report any discrepancy to it. Obtain authority (board minutes, or members\' or partners\' resolution), ID for those owning or controlling more than 25%, and the signing clause. A partnership holds land through up to four named trustees.'),
    steps: { any: [client('Request Authority', 'Ask for the resolution, the signatories and the people who own or control it', 'Please send us the signed resolution approving this transaction, the names of the signatories, and details of everyone who owns or controls more than 25%.'), did('Record Companies House Check', 'Status, Officers And Charges', 'search'), did('Record Discrepancy Report', 'Reference, Or None Found', 'shield'), proof('Upload Resolution'), accepts] },
  },
  arrears_sale: {
    label: 'Mortgage Arrears Or Repossession', group: 'mortgage', sides: ['seller', 'owner'], when: 'open', kind: 'transaction_at_risk', gate: 'none', severity: 'critical',
    title: 'Mortgage arrears: risk of repossession',
    detail: say('A lender will often hold action if it sees a sale with dates. The client must attend any hearing or the order is made in their absence. Redemption includes arrears, fees and interest: check the sale covers it.'),
    steps: { owner: [client('Request Court Papers', 'Ask for letters and any court date, and refer them to free debt advice', 'Please send us today every letter from your lender and the date of any court hearing, which you must attend. Free debt advice is available from StepChange, National Debtline and Shelter.'), lender('Ask the lender to hold action while the new arrangement completes', 'Our client\'s account is in arrears and they are arranging to remedy this: {issue}. Please hold any action and send us the full redemption figure, including arrears and costs.', 'Request Hold On Action'), by('Court Hearing', null), settle('Record Lender\'s Agreement', 'proceeding_confirmed', 'check')], any: [client('Request Court Papers', 'Ask for letters and any court date, and refer them to free debt advice', 'Please send us today every letter from your lender and the date of any court hearing, which you must attend. Free debt advice is available from StepChange, National Debtline and Shelter.'), lender('Ask the lender to hold action while the sale proceeds', 'Our client is selling the property. Please hold any action while the sale proceeds, and send us the full redemption figure, including arrears and costs.', 'Request Hold On Action'), by('Court Hearing', null), settle('Record Lender\'s Agreement', 'proceeding_confirmed', 'check'), dates] },
  },
  partner_moving_in: {
    label: 'Partner Moving In Without A Share', group: 'client', sides: ['buyer', 'owner'], when: 'open', kind: 'occupier_consent', gate: 'completion', severity: 'warning',
    title: 'Non-owning partner in occupation',
    detail: say('The partner signs the lender\'s occupier form after independent legal advice. Contributions or promises can create a share later: recommend a declaration of trust or cohabitation agreement.'),
    steps: { any: [client('Advise Client On Agreement', 'Ask whether the partner is contributing and explain a written agreement', 'A partner who contributes to your home without owning it could later claim a share. A written agreement can prevent that. Please tell us what you have agreed, and their full name and date of birth for the lender\'s form.'), settle('Upload Signed Occupier Form', 'consent_obtained'), did('Record Agreement Offered', 'Client\'s Decision', 'doc'), settle('Confirm Not Needed', 'other', 'check')] },
  },
  forced_sale: {
    label: 'Co-Owner Will Not Agree To Sell', group: 'client', sides: ['seller', 'owner'], when: 'open', kind: 'joint_client_conflict', gate: 'exchange', severity: 'critical',
    title: 'Co-owner refusing to sell',
    detail: say('All owners must sign. Otherwise the court can order a sale (Trusts of Land and Appointment of Trustees Act 1996 s.14), as can a divorce court; this takes months. We cannot act for both, and may have to stop acting for either.'),
    steps: { any: [client('Advise Client On Options', 'Explain mediation and the court route, and that each owner needs their own solicitor', 'All owners must agree to a sale. Failing that, mediation is usually the quickest route, or a court can order a sale. Each of you would need your own solicitor.'), ask('partner', 'Refer To Partner: Ability To Act'), by('Review Date', 20), proof('Upload Agreement Or Order'), over] },
  },
  divorce_money: {
    label: 'Funds From A Divorce', group: 'aml', sides: ['buyer', 'owner'], when: 'open', kind: 'source_of_funds', gate: 'exchange', severity: 'warning',
    title: 'Source of funds: divorce settlement',
    detail: say('Check the sealed financial order, the completion statement for any home sold, and payment into the client\'s account. Do not exchange in reliance on an order that is not final.'),
    steps: { any: [client('Request Order And Statement', 'Ask for the sealed order and the statement showing the money arriving', 'Please send us the sealed court order for your settlement and a bank statement showing receipt of the money. If it has not been paid, please tell us when it is due.'), proof('Upload Order And Statement'), ask('mlro', 'Refer To MLRO')] },
  },
  false_application: {
    label: 'Lender Given Untrue Price, Income Or Use', group: 'aml', sides: ['buyer', 'owner'], when: 'open', kind: 'mortgage_at_risk', gate: 'completion', severity: 'critical',
    title: 'Mortgage application: suspected false information',
    detail: say('A false price, income not matching the statements, or an undisclosed letting. Do not exchange or draw the advance. Refer to the MLRO before saying anything to the client: a warning could be tipping off. We also act for the lender and may have to stop acting for both.'),
    steps: { any: [ask('mlro', 'Refer To MLRO First'), ask('partner', 'Refer To Partner: Ability To Act'), lender('Report the true position, with the client\'s consent', 'We are instructed of the following, which may differ from the application: {issue}. Please confirm your instructions.'), answered, settle('Record New Lender', 'new_lender'), over] },
  },
  identity_doubt: {
    label: 'Client May Not Be Who They Say', group: 'aml', sides: ALL, when: 'open', kind: 'aml_kyc_problem', gate: 'exchange', severity: 'critical',
    title: 'Client identity: suspected impersonation',
    detail: say('Indicators: never met, suspect video, mismatched documents, a let or empty home, urgency, or new bank details. Stop work. Use a live image and chip check, call an independently sourced number and ask a question only the owner could answer. Refer to the MLRO before telling the client why.'),
    steps: { any: [client('Request Identity Meeting', 'Ask for a meeting or certification by a local solicitor, without saying why', 'We need to meet you in person, or have your identity confirmed by a solicitor near you. Please tell us which you prefer and when you are available.'), did('Record Call To Verified Number', 'Number, And Question Asked', 'shield'), ask('mlro', 'Refer To MLRO'), proof('Upload New ID Check'), over] },
  },
  introducer_pressure: {
    label: 'Pressure From Agent Or Introducer', group: 'firm', sides: ALL, when: 'open', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Agent or introducer pressure',
    detail: say('Our duty is to the client, who alone instructs us and is free to choose another firm. Record the request, confirm the client\'s own wishes, and tell the compliance officer if it continues.'),
    steps: { any: [client('Confirm Client\'s Instructions', 'Ask the client directly for instructions and confirm we act only for them', 'We need your direct instructions on the following: {issue}. We act only for you and take instructions only from you. Please confirm how you want to proceed.'), write('estate_agent', 'Reply To Agent', 'Say we act for the client and will proceed when the legal work is done', 'We act for our client and will proceed when the legal work is complete. We will notify you of the dates.'), ask('colp', 'Refer To Compliance Officer'), proof('Upload Record Of Contact'), accepts] },
  },
  let_to_buy: {
    label: 'Keeping And Letting The Old Home', group: 'mortgage', sides: ['buyer', 'owner'], when: 'open', kind: 'lender_approval', gate: 'exchange', severity: 'critical',
    title: 'Let to buy: linked completions',
    detail: say('The old home\'s consent to let or buy-to-let loan usually funds the new deposit: both must complete together. Higher Stamp Duty rates apply, refundable if the old home is sold within three years.'),
    steps: { any: [client('Request Consent Or New Offer', 'Ask for the new loan or consent to let on the old home and explain the higher tax', 'Please send us your lender\'s consent to let your present home, or the new mortgage offer for it. Higher Stamp Duty is due on the new home, and can be reclaimed if you sell the old one within three years.'), lender('Report that the old home is being kept', 'Our client is keeping their present home and letting it. Please confirm you are aware and are content to proceed.', 'Notify Lender'), did('Record Linked Completions', 'Date', 'calendar'), answered, settle('Record New Lender', 'new_lender')] },
  },
  equity_loan_stays: {
    label: 'Help To Buy Loan Staying', group: 'mortgage', sides: ['owner'], when: 'open', kind: 'second_charge_consent', gate: 'completion', severity: 'critical',
    title: 'Help to Buy equity loan: deed of postponement',
    detail: say('The loan\'s administrator must sign a deed of postponement before completion. It has its own form, fee and limit on extra borrowing, and takes weeks. Do not redeem the loan.'),
    steps: { any: [did('Record Request For Postponement', 'Reference, Fee And Date', 'doc'), client('Notify Client Of Timescale', 'Explain that the administrator must agree first, the time and the fee', 'Your Help to Buy loan is staying in place, so its administrator must approve your new mortgage. This usually takes a few weeks and has a fee.'), lender('Report that the equity loan stays', 'The equity loan is to remain behind your charge. Please confirm you are content, subject to a deed of postponement.', 'Notify New Lender'), proof('Upload Deed Of Postponement'), answered] },
  },
  old_charge: {
    label: 'Paid-Off Mortgage Still On The Title', group: 'mortgage', sides: ALL, when: 'open', kind: 'title_defect', gate: 'completion', severity: 'warning',
    title: 'Redeemed mortgage still registered',
    detail: say('If on the redemption list, record its figure as £0 so that it does not hold exchange. The lender sends the discharge (DS1 or electronic). If it has merged, trace who holds its records; if dissolved, HM Land Registry will consider proof of payment.'),
    steps: { seller: [lender('Ask for the discharge', 'The following mortgage was paid off but is still on the title: {issue}. Please send the discharge to HM Land Registry, or send us a signed DS1.', 'Request Discharge'), client('Request Proof Of Payment', 'Ask for the closing statement or letter', 'A mortgage you have paid off is still on your title: {issue}. Please send us any letter or statement showing it was paid.'), proof('Upload Discharge'), accepts], owner: [client('Request Proof Of Payment', 'Ask for the closing statement or letter', 'A mortgage you have paid off is still on your title: {issue}. Please send us any letter or statement showing it was paid.'), did('Record Discharge Request', 'Contact And Date', 'search'), proof('Upload Discharge'), accepts], buyer: [other('Request Discharge', 'Ask for the discharge before completion or an undertaking', 'An old mortgage is still on the title: {issue}. Please send the discharge before completion, or your undertaking to do so.'), proof('Upload Discharge'), accepts] },
  },
  low_deposit: {
    label: 'Reduced Deposit, Guarantee Or Bond', group: 'deal', sides: DEAL, when: 'pre', kind: 'deposit_issue', gate: 'exchange', severity: 'warning',
    title: 'Reduced deposit: below 10%',
    detail: { buyer: 'The seller must agree. The contract should make the balance of 10% payable on default, so the client can lose more than they pay on exchange. In a chain the deposit may pass up. A bond or guarantee has its own terms and fee.', seller: 'A smaller deposit leaves less to keep on default. Obtain the client\'s written agreement and a term making the rest of 10% payable on default.' },
    steps: { buyer: [other('Request Reduced Deposit', 'Ask the seller to accept the smaller deposit or a bond', 'Our client asks to exchange on the following deposit: {issue}. Please confirm your client agrees.'), client('Advise Client On Liability', 'Explain that the balance of 10% is still due if they do not complete', 'We are asking the seller to accept a smaller deposit: {issue}. If you exchange and do not complete, you still owe the rest of the full 10%. Please confirm you accept this.'), settle('Record Agreed Deposit', 'deposit_agreed', 'check'), settle('Confirm Full Deposit Held', 'funds_in_place', 'money')], seller: [client('Request Client\'s Agreement', 'Explain the risk of a smaller deposit and ask for written agreement', 'The buyer has asked to pay a smaller deposit: {issue}. You would hold less on default, although they would still owe the balance. Please confirm in writing whether you agree.'), other('Reply On Deposit', 'State what the seller will accept and that the rest of 10% is due on default', 'Our client will accept the following deposit provided the balance of 10% is payable on default: {issue}.'), settle('Record Agreed Deposit', 'deposit_agreed', 'check')] },
  },
  deposit_released: {
    label: 'Release Of Deposit To Seller', group: 'deal', sides: DEAL, when: 'pre', kind: 'deposit_issue', gate: 'exchange', severity: 'critical',
    title: 'Release of deposit before completion',
    detail: { buyer: 'Normally usable only for the seller\'s own linked purchase, held as stakeholder further up. Any other release risks loss if the seller defaults. The lender may need telling. Obtain the client\'s written consent.', seller: 'The standard conditions allow use only towards the seller\'s own purchase in England or Wales. Any other use needs a special condition.' },
    steps: { buyer: [other('Request Destination Of Deposit', 'Ask who will hold the deposit and on what terms up the chain', 'Please confirm where the deposit will go, who will hold it and on what terms, and that it is only for your client\'s own purchase: {issue}.'), client('Advise Client On Risk', 'Explain that the deposit may be hard to recover if the seller defaults', 'The seller wants to use your deposit before completion: {issue}. It could be hard to recover if they do not complete. Please confirm whether you agree.'), settle('Record Written Agreement', 'deposit_agreed', 'check'), settle('Record Refusal: Held As Stakeholder', 'other', 'shield')], seller: [other('Request Buyer\'s Agreement', 'Ask the buyer to agree to the release and the wording', 'Our client asks for the deposit to be released as follows: {issue}. Please confirm your client agrees to a special condition.'), settle('Record Written Agreement', 'deposit_agreed', 'check'), settle('Record Refusal: Held As Stakeholder', 'other', 'shield')] },
  },
  client_money_breach: {
    label: 'Client Money Short Or Misplaced', group: 'firm', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Client money: breach of Accounts Rules',
    detail: say('Correct at once, from the firm\'s own money if necessary (SRA Accounts Rules 6.1), and tell the compliance officer for finance today, who decides whether to report to the SRA. Tell the client of any loss.'),
    steps: { any: [ask('colp', 'Notify Compliance Officer Today'), did('Record Money Replaced', 'Amount, Date And Source', 'money'), client('Notify Client', 'State what happened, that it has been corrected and that they have lost nothing', 'We apologise: we made an error with money we hold for you: {issue}. It has been corrected, you have not lost anything, and it is recorded with our compliance officer.'), proof('Upload Ledger'), settle('Confirm No Report Needed', 'other', 'check')] },
  },
  exchange_of_homes: {
    label: 'Exchange Of Homes', group: 'deal', sides: DEAL, when: 'open', kind: 'sdlt_basis', gate: 'completion', severity: 'warning',
    title: 'Exchange of properties: tax and linked completion',
    detail: say('Each side pays Stamp Duty on the greater of the market value received and the amount normally chargeable, not the cash difference. Obtain valuations of both. The contracts complete together and both lenders are told.'),
    steps: { any: [client('Advise Client On Tax', 'Explain that tax is on the full value of the home received, and ask for valuations', 'Stamp Duty on an exchange is charged on the full value of the home you receive, not the difference in price. Please send us a valuation of both homes.'), did('Record Valuations', 'Amounts And Date', 'money'), other('Agree Linked Completion', 'Agree that both contracts exchange and complete together', 'The two homes are being exchanged. Please confirm both contracts will exchange and complete together, and send your client\'s valuation.'), proof('Upload Valuations'), accepts] },
  },
  foreign_price: {
    label: 'Price In Another Currency', group: 'deal', sides: DEAL, when: 'open', kind: 'sdlt_basis', gate: 'completion', severity: 'warning',
    title: 'Price in foreign currency',
    detail: say('The return is in pounds, normally at the London closing rate on the effective date unless the parties agreed another: confirm before filing. Agree a fixed rate or who takes the risk. A foreign-currency loan or income gives the borrower extra rights, and the lender may cap the loan.'),
    steps: { seller: [client('Advise Client On Exchange Rate', 'Explain the exchange rate risk on the sum received and ask how to fix it', 'The price is not in pounds: {issue}. The amount you receive varies with the exchange rate. Please tell us whether you have agreed a fixed rate with the buyer.'), other('Agree Exchange Rate', 'Agree the rate and the date it is taken', 'The price is in another currency: {issue}. Please confirm the exchange rate to be used and the date it is taken.'), proof('Upload Rate Used'), accepts], any: [client('Advise Client On Exchange Rate', 'Explain the exchange rate risk on the cost and ask how to fix it', 'The price is not in pounds: {issue}. The amount you pay and the tax due vary with the exchange rate. Please tell us whether you have fixed a rate.'), other('Agree Exchange Rate', 'Agree the rate and the date it is taken', 'The price is in another currency: {issue}. Please confirm the exchange rate to be used and the date it is taken.'), did('Record Rate For Return', 'Rate, Source And Date', 'money'), proof('Upload Rate Used'), accepts] },
  },
  deed_of_variation: {
    label: 'Family Changing The Will', group: 'death', sides: ['seller', 'owner'], when: 'open', kind: 'probate_issue', gate: 'completion', severity: 'warning',
    title: 'Deed of variation: two-year limit',
    detail: say('Must be signed within two years of the death. With the right statements it is treated as the deceased\'s gift for Inheritance Tax and Capital Gains Tax. Everyone who loses must sign; anyone under 18 needs court approval.'),
    steps: { any: [client('Request Variation Details', 'Ask for the date of death, who is giving up what, and whether anyone is under 18', 'Please tell us the date of death, who is giving up what, and whether anyone affected is under 18. A deed of variation must be signed within two years of the death.'), by('Two-Year Limit From Death', null), did('Record Signatures Of Those Losing', 'Names', 'people'), proof('Upload Deed'), settle('Confirm Not Proceeding', 'other', 'check')] },
  },
  first_home_scheme: {
    label: 'Government First-Time Buyer Scheme', group: 'mortgage', sides: ['buyer'], when: 'open', kind: 'isa_bonus', gate: 'exchange', severity: 'warning',
    title: 'First-time buyer scheme: conditions',
    detail: say('For Your First Home, use its own entry. Check current rules: eligibility, price limit, applicant and deadline, our certification, payment date and repayment on sale. Obtain written confirmation of the money before exchange.'),
    steps: { any: [client('Request Scheme Approval', 'Ask for the approval letter and the conveyancer\'s pack', 'You are using a first-time buyer scheme: {issue}. Please send us the approval letter and any documents for your conveyancer.'), did('Record Scheme Rules Check', 'Price Limit, Deadline And Our Certification', 'doc'), lender('Report the scheme', 'Our client is using the following scheme: {issue}. Please confirm you are content to lend alongside it.', 'Notify Lender'), by('Scheme Deadline', 20), proof('Upload Confirmation'), accepts, over] },
  },
  landlord_tax_change: {
    label: 'Client Letting: Tax Question', group: 'client', sides: ['buyer', 'owner'], when: 'open', kind: 'other', gate: 'none', severity: 'info',
    title: 'Tax on rental income: outside our retainer',
    detail: say('We do not advise on income tax unless our terms say so. From April 2027 rent is to be taxed at its own rates (22%, 42% and 47%, 2025 Budget); mortgage interest relief is limited; a company buyer above £500,000 files an annual return. A council tax surcharge on homes over £2 million is planned for 2028.'),
    steps: { any: [client('Recommend Accountant', 'Say we do not advise on income tax and recommend an accountant before exchange', 'We do not advise on tax on rental income. The rules change from April 2027. Please consult an accountant before you commit.'), proof('Upload Record Of Advice'), accepts] },
  },
  occupation_statement: {
    label: 'Lease Or Loan Requires Client To Live There', group: 'mortgage', sides: ['buyer', 'owner'], when: 'open', kind: 'mortgage_at_risk', gate: 'exchange', severity: 'critical',
    title: 'Owner-occupation: client\'s intentions unclear',
    detail: say('Something contradicts the stated main residence: another home kept, a job elsewhere, a tenant arranged. It affects the loan, Stamp Duty and any scheme. Report the true position to the lender with the client\'s consent.'),
    steps: { any: [client('Request Occupation Details', 'Ask who will live there, from when, and what happens to their other home', 'Please tell us who will live at this property and from when, and what will happen to any other home you own. Your mortgage and your Stamp Duty depend on this.'), lender('Report who will live there', 'Our client instructs us as follows on who will live at the property: {issue}. Please confirm you are content to proceed.'), ask('mlro', 'Refer To MLRO'), answered, settle('Record New Lender', 'new_lender'), accepts, over] },
  },
  // How a case starts, stops and goes wrong
  terms_not_agreed: {
    label: 'Terms Not Signed By Client', group: 'client', sides: ALL, when: 'open', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Terms of business and costs: not agreed',
    detail: say('The client must have our terms, costs estimate, who does the work, complaints procedure and regulator in writing at the start. Without a signed copy our bill can be challenged.'),
    steps: { any: [client('Chase Signed Terms', 'Ask the client to sign and return the terms of business and costs estimate', 'We have not received your signed copy of our terms and costs. Please sign and return it so that we can continue. Please tell us if you have any questions on it.'), did('Record Terms Sent', 'Date And Amount', 'doc'), proof('Upload Signed Terms')] },
  },
  memorandum_differs: {
    label: 'Memorandum Of Sale Incorrect', group: 'deal', sides: DEAL, when: 'pre', kind: 'other', gate: 'exchange', severity: 'warning',
    title: 'Memorandum of sale: discrepancy',
    detail: say('Compare names, address and title, price, tenure, contents, any deposit paid and dates. Correct it now: the contract, mortgage and tax return rely on it.'),
    steps: { any: [write('estate_agent', 'Request Corrected Memorandum', 'State the error and ask for a corrected memorandum to both sides', 'The memorandum of sale does not match our instructions: {issue}. Please correct it and send it to both solicitors.'), client('Confirm Details With Client', 'Ask which version is correct', 'The estate agent\'s memorandum of sale differs from your instructions: {issue}. Please confirm which is correct.'), settle('Upload Corrected Memorandum', 'received'), accepts] },
  },
  abortive_costs: {
    label: 'Case Stopping: Bill And Refunds', group: 'client', sides: ALL, when: 'open', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Aborted matter: bill, cancelled searches and refunds',
    detail: say('Cancel searches not carried out. Bill only as the terms allow (some quotes are no completion, no fee), and before taking money held. Return the balance. Return the mortgage funds and tell the lender.'),
    steps: { any: [did('Record Searches Cancelled', 'Searches, And Refund Due', 'search'), client('Send Bill And Refund Details', 'Send the bill, and show the sums spent and the balance to be returned', 'Your matter is not proceeding. We enclose our bill for the work done and costs paid, and will return the balance of the money we hold. Please send us the account details; we will call you to verify them.'), lender('Report that the matter is not proceeding', 'Our client\'s matter is not proceeding. Please note your file, and confirm if you need anything further from us.', 'Notify Lender'), did('Record Balance Returned', 'Amount And Date', 'money'), settle('Confirm Accounts Settled', 'other', 'check')] },
  },
  file_taken_over: {
    label: 'Case Taken Over From Another Firm', group: 'client', sides: ALL, when: 'open', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Transfer of matter from another firm',
    detail: say('The former firm needs the client\'s signed authority and can hold the file until its bill is paid. Repeat ID and source of funds checks: we cannot rely on theirs. Establish every undertaking, deadline and sum to be transferred. The lender must instruct us afresh; the offer may need changing.'),
    steps: { seller: [client('Request Client\'s Authority', 'Ask the client to sign the authority for the former firm and settle its bill', 'We need your signed authority for your previous solicitor to send us the file. They may require payment of their bill first. Please sign and return the authority.'), did('Record Request For File And Money', 'Former Firm And Date', 'doc'), other('Notify Other Side', 'Say we now act and ask for a copy of anything outstanding', 'We now act in place of the previous solicitor. Please send all correspondence to us from today, with a copy of anything outstanding.'), proof('Upload File And Ledger')], any: [client('Request Client\'s Authority', 'Ask the client to sign the authority for the former firm and settle its bill', 'We need your signed authority for your previous solicitor to send us the file. They may require payment of their bill first. Please sign and return the authority.'), did('Record Request For File And Money', 'Former Firm And Date', 'doc'), other('Notify Other Side', 'Say we now act and ask for a copy of anything outstanding', 'We now act in place of the previous solicitor. Please send all correspondence to us from today, with a copy of anything outstanding.'), lender('Ask the lender to instruct us', 'We now act in place of the previous solicitor. Please instruct us and confirm the offer stands.', 'Request Lender\'s Instructions'), proof('Upload File And Ledger')] },
  },
  gazumped: {
    label: 'Seller Has A Higher Offer', group: 'deal', sides: ['buyer'], when: 'pre', kind: 'transaction_at_risk', gate: 'exchange', severity: 'critical',
    title: 'Higher offer to seller',
    detail: say('Neither side is bound before exchange. A higher price must be reported to the lender and reflected in the source of funds checks and tax. Some insurance covers wasted costs.'),
    steps: { any: [client('Advise Client On Options', 'Set out the options: match, quick exchange, exclusivity or withdrawal', 'The seller has received a higher offer: {issue}. You can increase yours, offer a quick exchange, ask for a period of exclusivity, or withdraw. Please tell us which you prefer, and check any buyer\'s protection insurance.'), other('Offer Quick Exchange', 'Say our client is ready and ask for a fixed period of exclusivity', 'Our client wishes to proceed and can exchange quickly. Please ask your client to agree a fixed period of exclusivity.'), settle('Confirm Seller Proceeding With Us', 'proceeding_confirmed', 'check'), dates, over] },
  },
  seller_not_registered: {
    label: 'Seller Not Yet On The Register', group: 'property', sides: ['buyer'], when: 'open', kind: 'title_defect', gate: 'completion', severity: 'critical',
    title: 'Seller\'s registration pending',
    detail: say('Our registration depends on theirs. Obtain their transfer, proof of tax paid, application number, discharge of the earlier mortgage and an undertaking to answer requisitions. Many lenders must be told of ownership under six months.'),
    steps: { any: [other('Request Registration Papers', 'Ask for the transfer, tax certificate, application number and requisitions undertaking', 'Your client is not yet registered. Please send their transfer, tax certificate and HM Land Registry application number, ask for it to be expedited, and give your undertaking to deal with any requisition.'), lender('Report the seller\'s title', 'The seller is not yet registered as owner: {issue}. Please confirm you are content to proceed.'), by('Review Date', 15), proof('Upload New Register'), accepts] },
  },
  sale_ready: {
    label: 'For Sale: No Buyer Yet', group: 'deal', sides: ['seller'], when: 'pre', kind: 'other', gate: 'none', severity: 'info',
    title: 'Sale preparation before buyer found',
    detail: say('Obtain forms, title, guarantees and certificates, order the management pack and resolve title points now. Agents need the material information for the listing. Leave searches, as they go out of date.'),
    steps: { any: [client('Request Sale Papers', 'Ask for the forms and certificates now and explain that this saves time later', 'Please complete the property forms now and send us any guarantees, planning papers and certificates. Preparing these before you have a buyer can save weeks.'), write('estate_agent', 'Request Listing Requirements', 'Ask what information the agent needs for the listing', 'We are preparing the sale papers. Please confirm the information you need for the listing, and notify us when there is an offer.'), settle('Record Buyer Found', 'other', 'check')] },
  },
  modern_auction: {
    label: 'Online Auction With Reservation Fee', group: 'deal', sides: DEAL, when: 'pre', kind: 'auction_conditions', gate: 'exchange', severity: 'critical', dueInDays: 28, dueFrom: 'Start Of 28-Day Period',
    title: 'Modern auction: 28 days to exchange',
    detail: say('The reservation fee is usually lost on withdrawal, and often on top of the price. The usual terms give 28 days to exchange and 28 more to complete: check these and the start date. A fee counting towards the price can affect the tax.'),
    steps: { any: [did('Record Auction Terms', 'Start Of 28 Days, And What Ends Them', 'doc'), by('Completion Deadline (Second Period)', null), did('Record Tax Treatment Of Fee', 'Whether It Counts Towards The Price, And The Taxable Figure', 'money'), client('Advise Client On Deadline', 'Explain that the fee may be lost, and give the exchange deadline', 'This auction has a reservation fee and a fixed time to exchange. If you miss it you could lose the fee or the property. Please tell us today of anything that may delay you.'), other('Request Extension', 'Ask for more time in writing, with reasons', 'We need a short extension to the reservation period for the following reason: {issue}. Please confirm the new date in writing.'), proof('Upload Agreed Extension'), accepts, over] },
  },
  deposit_bounced: {
    label: 'Deposit Unpaid Or Returned', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'deposit_issue', gate: 'completion', severity: 'critical',
    title: 'Deposit unpaid after exchange',
    detail: { seller: 'Under the standard conditions the seller can end the contract, but only within the time the condition gives: check it today. Until then the buyer is still bound.', buyer: 'The client is in breach and the seller may be able to end the contract. Pay by bank transfer now and obtain written confirmation that the contract continues.' },
    steps: { seller: [other('Demand Deposit', 'Ask for the deposit today and reserve the right to end the contract', 'The deposit has not been received. Please send it today by bank transfer. Our client reserves all rights, including the right to end the contract.'), client('Request Client\'s Instructions', 'Explain the right to end the contract, and its time limit', 'The buyer\'s deposit has not arrived. You may be able to end the contract, but only for a short time. Please call us today.'), by('Last Day To End The Contract', 5), settle('Confirm Deposit Received', 'funds_in_place', 'money'), over], buyer: [client('Request Deposit Today', 'Explain that the client is in breach and ask for the money today', 'The seller has not received your deposit and you could lose the property. Please send it today and call us when you have done so. Check our account details with us by phone first.'), other('Confirm Deposit On Its Way', 'Say when it will arrive and ask for confirmation that the contract continues', 'The deposit will be sent today. Please confirm your client treats the contract as continuing.'), settle('Confirm Deposit Received', 'funds_in_place', 'money')] },
  },
  late_completion_notice: {
    label: 'Serve Notice To Complete', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'completion_failure', gate: 'none', severity: 'critical',
    title: 'Notice to complete: default by other side',
    detail: say('Available after the completion date to the party ready, able and willing. Standard conditions: ten working days, excluding the day given, with time of the essence for both sides. Interest usually runs against the defaulting party: check the contract. On expiry the seller may keep the deposit and resell, or the buyer may recover it.'),
    steps: { any: [client('Request Instructions To Serve', 'Explain the effect of the notice on both sides and ask for written instructions', 'The other side has not completed. We can serve notice giving them ten working days, and you must also be ready to complete in that time. Please confirm in writing that you are ready and want us to serve it.'), ask('partner', 'Refer To Partner For Approval'), { id: 'do:draft_ntc', kind: 'action', label: 'Draft Notice', icon: 'doc', command: 'draft_notice_to_complete' }, { id: 'do:ntc_served', kind: 'action', label: 'Record Notice Served', icon: 'calendar', command: 'notice_to_complete_served', args: { servedBy: '$side' }, fields: [{ key: 'expiresAt', label: 'Expiry Date', type: 'date', required: true, inWorkingDays: 10 }], log: 'Notice to complete served' }, settle('Record Late Completion', 'completed_late', 'check'), over] },
  },
  seller_misled: {
    label: 'Untrue Statement By Seller', group: 'completion', sides: DEAL, when: 'any', kind: 'disclosure_concern', gate: 'none', severity: 'critical',
    title: 'Incorrect reply or statement by seller',
    detail: { buyer: 'If the client relied on it, they may claim damages or rescind (Misrepresentation Act 1967). Keep the reply, survey and repair costs. Reserve rights before completing, or the claim may be weakened. Do not threaten to withdraw after exchange without a partner\'s advice.', seller: 'Before exchange, correct it at once. After exchange, take the client\'s account, tell them to contact their insurer, and consider whether we can act if the error was ours.' },
    steps: { buyer: [client('Request Evidence', 'Ask what they were told, the true position and the cost', 'Please tell us what you were told and what you have found, and send photographs and quotes: {issue}. Do not carry out repairs until we have spoken, unless it is unsafe.'), other('Reserve Client\'s Rights', 'Set out the statement and the true position, and reserve all rights', 'Our client relied on a statement that is incorrect: {issue}. Please take your client\'s instructions. All of our client\'s rights are reserved.'), ask('partner', 'Refer To Partner'), cut, proof('Upload Agreement'), accepts], seller: [client('Request Client\'s Account', 'Ask what they knew and when', 'The buyer says one of your answers was wrong: {issue}. Please tell us what you knew and when, and send any supporting evidence.'), other('Send Correction Or Response', 'Correct the reply or set out our client\'s position', 'We have taken our client\'s instructions on the following: {issue}. Our client\'s position is set out here.'), ask('partner', 'Refer To Partner'), cut, proof('Upload Agreement'), accepts] },
  },
  contract_breached: {
    label: 'Contract Breached By Other Side', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'completion_failure', gate: 'none', severity: 'critical',
    title: 'Breach of contract by other side',
    detail: say('Options: specific performance or damages, notice to complete, or termination. Wrongful termination puts our client in breach: refer to a partner first. Keep a schedule of losses; the client must mitigate.'),
    steps: { any: [ask('partner', 'Refer To Partner First'), client('Advise Client On Options', 'Explain the options and the risk of termination, and ask for a list of losses', 'The other side has not done what the contract requires: {issue}. You may be able to enforce the contract or claim your losses. Do not tell them you are withdrawing. Please keep a list of every extra cost.'), other('Give Notice Of Breach', 'Set out the breach, require it to be remedied and reserve rights', 'Your client is in breach of the contract: {issue}. Please remedy this today. Our client\'s rights are reserved, including to claim losses and interest.'), settle('Record Breach Remedied', 'completed_late', 'check'), over] },
  },
  personal_completion: {
    label: 'Completion In Person', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'other', gate: 'completion', severity: 'warning',
    title: 'Completion by personal attendance',
    detail: say('Used where the usual undertakings cannot be relied on or deeds must be inspected. Take away the signed discharge or a written undertaking, and record everything promised.'),
    steps: { any: [other('Agree Completion Arrangements', 'Agree the time, place, documents to be handed over and release of the money', 'We propose to complete in person. Please confirm the time and place, the documents you will hand over, and how the money will be released.'), did('Record Documents Exchanged', 'Documents', 'doc'), did('Record Undertakings', 'Wording, Giver And Recipient', 'shield'), settle('Confirm Completion', 'other', 'check')] },
  },
  application_rejected: {
    label: 'Application Returned By HM Land Registry', group: 'after', sides: ['buyer', 'owner'], when: 'post', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Registration application rejected',
    detail: say('A rejected application has no priority: protection is the priority search, if still in date. Re-lodge today. If the search expires first, make a new one and check for intervening entries.'),
    steps: { any: [did('Record Priority Search Expiry', 'Expiry Date', 'calendar'), did('Record Application Re-Lodged', 'Date And Reference', 'doc'), other('Request Corrected Document', 'Ask for the rejected document, corrected', 'HM Land Registry has rejected our application for the following reason: {issue}. Please send us the corrected document today.'), client('Request Missing Item', 'Ask the client for the missing signature or document', 'HM Land Registry needs the following from you before it can register the property: {issue}. Please send it today.'), settle('Confirm Application Accepted', 'other', 'check')] },
  },
  undertaking_broken: {
    label: 'Undertaking Broken By Other Side', group: 'after', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Breach of undertaking by other side',
    detail: say('A solicitor\'s undertaking binds personally and the court can enforce it. Quote the exact words, with a short deadline. A serious breach must be reported whatever the reply: never use the report as a bargaining point. Tell the client and lender if registration is delayed.'),
    steps: { any: [other('Send Breach Letter To Partner', 'Quote the undertaking, and require compliance within seven days', 'Your firm gave the following undertaking and has not complied: {issue}. Please refer this to the responsible partner and confirm compliance within seven days. Our client\'s rights are reserved.'), by('Final Deadline', 5), ask('partner', 'Refer Reporting To Partner'), did('Record Report To Regulator', 'Reference And Date', 'shield'), client('Notify Client', 'State what is late and the action taken', 'The other solicitor has not complied with the following undertaking: {issue}. We have required them to do so. No action is needed from you.'), settle('Record Undertaking Performed', 'received')] },
  },
  discharge_lost: {
    label: 'Discharge Cannot Be Obtained', group: 'after', sides: ALL, when: 'any', kind: 'document_missing', gate: 'none', severity: 'critical',
    title: 'Missing mortgage discharge',
    detail: say('The Financial Services Register and Companies House show who holds a merged lender\'s records. A dissolved company\'s rights pass to the Crown. HM Land Registry will consider proof of payment. Ask it for more time before cancellation, or our client will be registered subject to the old charge.'),
    steps: { buyer: [other('Enforce Undertaking', 'Remind the seller\'s solicitor of what they undertook; ask for the discharge, or the redemption statement and proof of payment', 'We have not received the discharge of your client\'s mortgage: {issue}. You undertook on completion to redeem it and send us the discharge. Please send it today, or the redemption statement, proof of payment and your letters to the lender.'), did('Record Extension Request', 'New Date From HM Land Registry', 'calendar'), did('Record Holder Of Lender\'s Records', 'Name And Reference', 'search'), settle('Upload Discharge', 'received'), policy, ask('partner', 'Refer Undertaking To Partner')], seller: [did('Record Holder Of Lender\'s Records', 'Name And Reference', 'search'), lender('Ask again for the discharge', 'The discharge for this mortgage has not reached HM Land Registry: {issue}. Please send it today, or a signed DS1.', 'Chase Lender For Discharge'), other('Notify Buyer\'s Solicitor', 'State the action being taken to obtain the discharge and that our undertaking stands', 'We are awaiting the lender\'s discharge: {issue}. We are chasing the lender and our undertaking stands. We will send it on receipt.'), did('Record Agreed Extension', 'New Date, And Agreed With', 'calendar'), settle('Upload Discharge', 'received'), policy], any: [did('Record Holder Of Lender\'s Records', 'Name And Reference', 'search'), lender('Ask again for the discharge', 'The discharge for this mortgage has not reached HM Land Registry: {issue}. Please send it today, or a signed DS1.', 'Chase Lender For Discharge'), did('Record Proof Of Payment', 'Redemption Statement And Payment', 'money'), did('Record Extension Request', 'New Date From HM Land Registry', 'calendar'), settle('Upload Discharge', 'received'), policy] },
  },
  late_first_registration: {
    label: 'First Registration Late', group: 'after', sides: ['buyer', 'owner'], when: 'post', kind: 'other', gate: 'none', severity: 'critical',
    title: 'First registration: two-month limit missed',
    detail: say('Legal title has reverted to the seller on trust for our client, and the lender has no legal charge. Send the FR1 today with an explanation: HM Land Registry can accept it late for good reason. If refused, the seller must sign again. Notify a partner and the insurer before telling the client who was at fault or who pays.'),
    steps: { any: [did('Record Late Application', 'Date, Reference And Reason', 'doc'), ask('partner', 'Refer To Partner And Insurer'), other('Request Fresh Transfer If Needed', 'Ask whether the seller will sign again if required', 'Our application for first registration is late. Please confirm that your client will sign a fresh transfer if HM Land Registry refuses it.'), client('Notify Client', 'Say registration is late and the action taken; admit nothing until the insurer has answered', 'The registration of your property is late. We have applied with an explanation and will tell you when it is complete. You may wish to take independent legal advice about this.'), settle('Confirm Registration', 'other', 'check')] },
  },
  firm_closing: {
    label: 'Firm Closing Or Merging', group: 'firm', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Closure, merger or change of this firm',
    detail: say('Give the client timely notice and a choice of firm. Allocate undertakings, client money, deadlines, stored deeds and run-off insurance. Notify the SRA, lenders and HM Land Registry. Do not exchange if we cannot complete.'),
    steps: { any: [client('Request Client\'s Choice Of Firm', 'State the change and its date, and ask where they want their file to go', 'Our firm is changing: {issue}. You can choose which firm acts for you from then on. Please tell us your choice. Your money is safe and we will agree with you where it is sent.'), other('Notify Other Side', 'State who will act and from when', 'Our firm is changing: {issue}. We will confirm who acts for our client, and from which date.'), ask('colp', 'Notify Compliance Officer'), did('Record Transfer Of Money And Undertakings', 'Recipient And Date', 'money'), settle('Record Client\'s Choice', 'consent_obtained')] },
  },
  valuation_challenge: {
    label: 'Right To Buy Price Too High', group: 'deal', sides: ['buyer'], when: 'pre', kind: 'right_to_buy_terms', gate: 'exchange', severity: 'warning', dueInDays: 90, dueFrom: 'Date Of Landlord\'s Offer Notice',
    title: 'Right to Buy valuation: District Valuer\'s determination',
    detail: say('The tenant can require the District Valuer\'s figure, normally within three months of the landlord\'s offer notice. It replaces the landlord\'s, higher or lower, and either side can ask for a review. The client must still reply to the offer in time.'),
    steps: { any: [client('Advise Client On Risk', 'Explain that the new figure is binding either way and ask for local price evidence', 'You can ask for an independent valuation, but the new figure applies even if it is higher. Please send us details of similar homes sold nearby, and confirm you want us to ask.'), other('Request District Valuer\'s Determination', 'Tell the landlord the tenant requires the District Valuer\'s figure', 'Our client does not accept the valuation in the offer notice and asks for it to be determined by the District Valuer.'), proof('Upload New Valuation'), accepts] },
  },
  estate_plot: {
    label: 'Plot On A New Estate', group: 'build', sides: ['buyer'], when: 'pre', kind: 'new_build_pack', gate: 'exchange', severity: 'warning',
    title: 'New estate: developer\'s pack',
    detail: say('Check planning conditions, building regulations, section 106 and levy, road and sewer agreements with bonds, warranty, approved estate plan, management company charges and the restriction on sale. After completion: search by plot (OS2), lodge with the management company\'s certificate, and make the client a member.'),
    steps: { any: [other('Request Missing Documents', 'List what the pack lacks and ask for it', 'The following is missing from the pack: {issue}. Please send the planning permission with proof its conditions are met, the section 106 and levy position, the road and sewer agreements with their bonds, the approved estate plan, and the management company\'s papers.'), client('Advise Client On Estate Charge', 'Explain the management charge, the rules and the restriction on sale', 'This home is on an estate run by a management company. You must pay an annual charge, comply with its rules and obtain its certificate when you sell. Please tell us if you have any questions.'), did('Record OS2 Plot Details', 'Plot, Plan And Title Number', 'search'), did('Record Membership And Certificate', 'Arrangements For Completion', 'people'), proof('Upload Developer\'s Papers'), accepts] },
  },
  unpaid_transfer: {
    label: 'Gift Or Cheap Transfer: Protection For New Owner', group: 'client', sides: ['owner'], when: 'open', only: ['transfer_of_equity'], kind: 'undervalue_transfer', gate: 'completion', severity: 'warning',
    title: 'Transfer for little or no payment: insolvency risk',
    detail: say('A trustee in bankruptcy can set it aside if the transferor becomes bankrupt within five years, and a later buyer or lender will ask. Consider a policy. Make a priority search even with no new lender.'),
    steps: { any: [client('Request Declaration Of Solvency', 'Explain the reason and ask the transferor to sign it', 'The transfer could be set aside if the person giving up their share becomes bankrupt. Please ask them to sign the declaration we enclose, confirming they can pay their debts.'), did('Record Bankruptcy Search', 'Result And Date (K16)', 'search'), did('Record Priority Search', 'Result And Date (OS1)', 'search'), proof('Upload Declaration'), policy, accepts] },
  },
  lender_selling: {
    label: 'Acting For Selling Lender, Receiver Or Trustee', group: 'deal', sides: ['seller'], when: 'pre', kind: 'mortgagee_sale', gate: 'exchange', severity: 'critical',
    title: 'Sale under a power: proof of authority',
    detail: say('A lender sells by TR2, free of later charges, at the best price reasonably obtainable: keep the possession order, marketing and valuations. A receiver sells as agent; a trustee in bankruptcy proves their appointment. Exclude warranties in the contract.'),
    steps: { any: [client('Request Authority And Marketing Evidence', 'Ask for the charge, the possession order or appointment, and the marketing evidence', 'Please send us the charge, the possession order or your appointment, two valuations and the marketing record.'), other('Notify Buyer Of Sale Terms', 'State who sells, under what power, and that no promises are given', 'Our client sells under a power and can give no information about the property. The contract will say so. Please rely on your own searches and inspection.'), did('Record Power Of Sale Check', 'Date It Arose', 'doc'), proof('Upload Authority'), accepts] },
  },
  developer_client: {
    label: 'Client Selling Plots', group: 'build', sides: ['seller'], when: 'pre', kind: 'new_build_pack', gate: 'exchange', severity: 'warning',
    title: 'Developer client: estate set-up',
    detail: say('Before the first plot, settle the approved estate plan and transfer, management company, standard pack and the lender\'s release for each plot (DS3). The consumer code governs disclosure to buyers and deposit protection.'),
    steps: { any: [did('Record Estate Plan And Transfer Approval', 'HM Land Registry Reference', 'doc'), client('Request Estate Papers', 'Ask for the planning, road, sewer, warranty and management papers', 'Please send us the planning permission, section 106 agreement, road and sewer agreements, warranty details and the management company\'s papers for the standard plot pack.'), did('Record Plot Release', 'Lender And Date (DS3)', 'money'), did('Record Section 106 And Levy Position', 'Paid, Outstanding And Parties Released', 'case'), other('Send Standard Pack', 'Send the pack and state what cannot be changed', 'We enclose the estate pack. The form of transfer is the same for every plot and cannot be changed.'), proof('Upload Pack'), accepts] },
  },
  staircase_and_sell: {
    label: 'Final Staircasing And Sale On The Same Day', group: 'deal', sides: ALL, when: 'open', only: 'leasehold', kind: 'shared_ownership_terms', gate: 'completion', severity: 'critical',
    title: 'Simultaneous final staircasing and sale',
    detail: say('The seller buys the last share from the provider, then sells the whole. The buyer\'s money funds the first completion: release nothing until the provider confirms it will complete. Agree in writing the order, payments and position if the first fails. Report to both lenders. Two applications go to HM Land Registry, in order, with the restriction removed.'),
    steps: { buyer: [other('Request Completion Arrangements', 'Ask for confirmation that the provider completes first, the order of events and both sets of documents', 'We understand your client is buying the remaining share and selling the whole to ours on the same day. Please confirm in writing that the housing provider will complete first, the order of payments and documents, the position if the first completion fails, and that you will send us both sets of documents, including the form removing the provider\'s restriction.'), client('Advise Client On Completions', 'Explain the order of completions and the effect of a delay', 'The seller must buy the last share from the housing provider on the same day, before selling to you. If that is delayed, your completion will be too, and your money will be held safely until it takes place.'), lender('Report both completions', 'The seller is buying the remaining share and selling the whole on the same day. The advance will be used to complete both, one after the other. Please confirm you are content.'), did('Record First Completion', 'Time, And Confirmed By', 'check'), settle('Record Both Completions', 'other', 'check'), over], any: [agent('Agree Order With Provider', 'Ask for the price, the documents to be released, and that it completes first against our undertaking to pay', 'Our client is buying the remaining share and selling the whole on the same day. Please confirm the figure for that day and that you will complete first on receipt of our payment. Please send the signed memorandum or transfer and the form removing your restriction, to be held to our order.'), other('Agree Order With Other Side', 'Set out the order, the documents for both, and the position if the first fails', 'The purchase of the remaining share and this sale complete on the same day, one after the other, and the price for this sale funds the share. Please agree to hold your documents and money to order until the first completes, and confirm your lender accepts this.'), lender('Report both completions', 'The seller is buying the remaining share and selling the whole on the same day. The advance will be used to complete both, one after the other. Please confirm you are content.'), did('Record Completion Figures', 'Sale Price, Share Price, Redemption And Balance', 'money'), did('Record First Completion', 'Time, And Confirmed By', 'check'), settle('Record Both Completions', 'other', 'check'), over] },
  },
  child_buyer: {
    label: 'Child To Own Or Benefit', group: 'client', sides: ALL, when: 'open', kind: 'minor_party', gate: 'exchange', severity: 'critical',
    title: 'Beneficiary under 18: trust required',
    detail: say('A person under 18 cannot hold the legal title; a transfer to them operates only as a declaration of trust. Two to four adults hold it on trust, with a trust deed, ID, source of funds and a Form A restriction. HMRC registration may be needed. Parents can be treated as the buyer for higher-rate Stamp Duty. Few lenders will lend.'),
    steps: { any: [client('Advise Client On Trust', 'Explain the trust, and ask for the trustees, the child\'s date of birth and the source of funds', 'A person under 18 cannot own property, but two adults can hold it for them under a trust deed. Please tell us the child\'s date of birth, who the two adults will be and the source of the money, and take tax advice before you proceed.'), did('Record Trustees\' ID Checks', 'Names', 'people'), did('Record Trust Deed Drafted', 'Terms, And Age Of Entitlement', 'doc'), did('Record Higher Rates Check', 'Whether The Parents Own Another Home', 'money'), ask('partner', 'Refer To Partner'), did('Record Form A Restriction (RX1)', 'Application It Is Lodged With', 'shield'), proof('Upload Trust Deed')] },
  },
  insolvency_seller: {
    label: 'Seller In Administration, Liquidation Or Receivership', group: 'deal', sides: ['buyer'], when: 'open', kind: 'mortgagee_sale', gate: 'exchange', severity: 'critical',
    title: 'Purchase from administrator, liquidator or receiver',
    detail: say('No warranties or title guarantee. Check the appointment at Companies House and whether joint office-holders can sign alone. An administrator can sell free of a floating charge but needs the lender\'s release, or the court, for a fixed one. A receiver\'s sale does not by itself clear later charges. A liquidator can disclaim land. Settle each release and the signing clause before exchange. The deposit is protected only if held as stakeholder.'),
    steps: { buyer: [other('Request Appointment And Releases', 'Ask for the appointment, signatories, release of every charge and signing clause', 'Please send us the document of appointment, and confirm who may sign, whether one office-holder can sign alone, and how every charge on the title will be released on completion.'), did('Record Appointment Check', 'Names, Dates And Filing', 'search'), client('Advise Client On Terms Of Sale', 'Explain that the sale is as seen, without promises', 'The seller is insolvent, so the property is sold as seen. No promises will be given and you could not claim against the seller later. Your survey and our searches are especially important. Please confirm you accept this.'), lender('Report who is selling', 'The seller is acting by an insolvency office-holder: {issue}. No title guarantee is given. Please confirm you are content to proceed.'), proof('Upload Appointment And Releases'), policy, over] },
  },
  connected_company: {
    label: 'Sale Or Purchase With A Connected Company', group: 'deal', sides: DEAL, when: 'open', kind: 'sdlt_basis', gate: 'completion', severity: 'critical',
    title: 'Connected company transaction: tax on market value',
    detail: say('A company buying from a connected person pays Stamp Duty on at least market value, normally at the higher rates. The seller\'s Capital Gains Tax also uses market value. Tell the lender, and have an accountant confirm before exchange. A large sale to or from a director may need members\' approval.'),
    steps: { buyer: [client('Request Valuation And Tax Advice', 'Explain tax on market value, and ask for a valuation and the accountant\'s advice', 'As the buyer and seller are connected, a company buyer\'s Stamp Duty and the seller\'s Capital Gains Tax are based on at least market value, whatever is paid. Please send us an independent valuation and your accountant\'s confirmation of the tax before we exchange.'), lender('Report the connection', 'The buyer and the seller are connected: {issue}. Please confirm you are content to proceed.', 'Notify Lender'), did('Record Market Value For Tax', 'Value, Source And Tax Due', 'money'), did('Record Members\' Approval Check', 'Needed Or Not, And Date', 'doc'), proof('Upload Valuation'), accepts], seller: [client('Request Valuation And Tax Advice', 'Explain tax on market value, and ask for a valuation and the accountant\'s advice', 'As the buyer and seller are connected, a company buyer\'s Stamp Duty and the seller\'s Capital Gains Tax are based on at least market value, whatever is paid. Please send us an independent valuation and your accountant\'s confirmation of the tax before we exchange.'), did('Record Market Value For Tax', 'Value, Source And Tax Due', 'money'), did('Record Members\' Approval Check', 'Needed Or Not, And Date', 'doc'), proof('Upload Valuation'), accepts] },
  },
  council_landlord_lease: {
    label: 'Letting To A Welsh Council', group: 'deal', sides: ['buyer'], when: 'any', kind: 'sdlt_basis', gate: 'none', severity: 'info',
    title: 'Wales: higher rates refund on lease to council',
    detail: say('From 13 February 2026 the higher rates of Land Transaction Tax can be reclaimed from the Welsh Revenue Authority on a lease to a Welsh council under its leasing scheme. Price limit £400,000. As we understand it, the lease must be granted within 18 months of purchase and the claim made within 12 months of the lease: check both with the Authority. Pay first, then claim.'),
    steps: { any: [client('Advise Client On Refund', 'Explain that the higher rates are paid first and can be reclaimed', 'If you lease this home to the council under its scheme, you may be able to reclaim the higher-rate tax, which must be paid first. Please tell us if you plan to, and send us the lease when granted.'), did('Record Conditions Check', 'Price, Lease Length And Dates', 'doc'), did('Record Refund Claim', 'Reference And Amount', 'money'), by('Last Day To Claim', null), proof('Upload Refund Letter'), settle('Confirm Not Proceeding', 'other', 'check')] },
  },
  several_homes: {
    label: 'Several Homes, Or A Partnership', group: 'deal', sides: ['buyer'], when: 'open', kind: 'sdlt_basis', gate: 'completion', severity: 'warning',
    title: 'Multiple homes, buyers or partnership: tax basis',
    detail: say('England: multiple dwellings relief ended in June 2024. Two to five homes are taxed together, normally at the higher rates; six or more at non-residential rates. Wales keeps the relief for two or more homes, with a 3% minimum since 13 February 2026. If one joint buyer would pay the higher rates, the whole purchase does. A partnership\'s purchase counts as each partner\'s, and transfers in or out have their own rules.'),
    steps: { any: [client('Request Buyers\' Property Details', 'Ask what each buyer or partner owns, and whether any is a partnership', 'The tax depends on every buyer and the number of homes. Please tell us what other homes each of you owns anywhere in the world, and whether any of you is buying as a partnership.'), did('Record Number Of Homes And Buyers', 'Numbers Used', 'people'), ask('partner', 'Refer To Partner Or Tax Adviser'), did('Record Tax Calculation', 'Basis, Rate And Amount', 'money'), proof('Upload Calculation')] },
  },
  estate_varied_purchase: {
    label: 'Sellers\' Family Changing Who Inherits', group: 'death', sides: ['buyer'], when: 'open', kind: 'probate_issue', gate: 'completion', severity: 'warning',
    title: 'Purchase from estate during variation of will',
    detail: say('The executors named in the grant still sell. Check every proving executor signs and that no occupier has a claim. If the property has been assented to a beneficiary, that person sells. If our client is a family member taking it in place of money, no Stamp Duty is due where the variation is within two years of the death and nothing else is paid.'),
    steps: { buyer: [other('Request Grant And Seller Confirmation', 'Ask for the grant, whether the property has been assented, and that the sale is unaffected', 'We understand the family is varying the will. Please send us an official copy of the grant, and confirm that the executors remain the sellers, the property has not been transferred and nobody will claim a right to it.'), did('Record Sellers Checked Against Grant', 'Names', 'people'), did('Record Stamp Duty Check', 'Any Payment, And Date Of Death', 'money'), proof('Upload Grant'), over] },
  },
  builder_relief: {
    label: 'House Builder Or Trader Taking The Old Home', group: 'build', sides: DEAL, when: 'open', kind: 'sdlt_basis', gate: 'completion', severity: 'warning',
    title: 'Part exchange: builder\'s Stamp Duty relief',
    detail: say('A house builder has full relief if the individual lived in the old home as their main home in the last two years and will live in the new one, and the land is within the permitted area. Traders have similar relief on broken chains and from executors. Claim in the builder\'s return (relief code 08). Our client pays tax on the new home\'s full value. The contracts must be interdependent.'),
    steps: { buyer: [other('Agree Linked Contracts', 'Ask for the part-exchange contract, both values and a linking term', 'Our client is buying a new home and your client is taking the old one in part exchange. Please send both contracts, state the full price of each home, and confirm neither proceeds without the other.'), client('Advise Client On Tax And Figures', 'Explain that tax is on the full price of the new home, and check the allowance', 'Stamp Duty is due on the full price of your new home, not the difference after part exchange. Please confirm the builder\'s value for your present home is as agreed.'), lender('Report the part exchange and any incentive', 'The price is being met partly by part exchange: {issue}. Please confirm you are content to proceed.'), did('Record Full Price Of Each Home', 'Amounts', 'money'), proof('Upload Both Contracts')], seller: [client('Request Occupation Dates', 'Ask when they lived there and confirm they will live in the new home', 'The builder can claim tax relief if your home was your main home in the last two years. Please confirm the dates you lived there and that you will live in the new one.'), other('Send Relief Details', 'Confirm the facts the relief depends on', 'For your relief claim, our client confirms the following about occupation of the property and the new home: {issue}.'), did('Record Full Price Of Each Home', 'Amounts', 'money'), proof('Upload Both Contracts')] },
  },
  foreign_loan: {
    label: 'Mortgage Or Income In Another Currency', group: 'mortgage', sides: ['buyer', 'owner'], when: 'open', kind: 'mortgage_at_risk', gate: 'exchange', severity: 'warning',
    title: 'Foreign-currency mortgage: borrower\'s rights and conditions',
    detail: say('Applies where the loan is not in the currency the borrower is paid or lives in. The lender must allow a switch or otherwise limit the risk, and warn if the rate moves by 20%. Many cap the loan, discount the income or need more evidence. The sterling debt can rise.'),
    steps: { any: [lender('Ask how the currency is treated', 'Our client is paid, or is borrowing, in another currency: {issue}. Please confirm the offer allows for this, and any special condition to be met.', 'Request Currency Conditions'), client('Advise Client On Risk', 'Explain the exchange rate risk and the right to switch', 'Your income or your loan is in another currency, so exchange rates could increase your payments or the amount you owe. Your offer should explain your right to switch. Please speak to your mortgage adviser if you have concerns.'), did('Record Offer Condition Met', 'Condition', 'doc'), answered, settle('Record New Lender', 'new_lender'), accepts, over] },
  },
  landlord_remortgage: {
    label: 'Remortgage Of Let, Portfolio Or Company Property', group: 'mortgage', sides: ['owner'], when: 'open', only: ['remortgage'], kind: 'lender_approval', gate: 'completion', severity: 'warning',
    title: 'Landlord or company remortgage: lender\'s requirements',
    detail: say('Let property: tenancy, deposit protection, gas, electrical and energy certificates, and any council licence. Portfolio: every property in the charge, and releases from the old lender for each. Company: board minute, charges registered at Companies House within 21 days of signing (otherwise void against a liquidator), any debenture, and personal guarantees with independent legal advice.'),
    steps: { any: [client('Request Letting And Company Papers', 'Ask for tenancies, certificates, the licence and, for a company, the board minute and guarantors', 'Please send us each tenancy, the deposit protection certificate, the gas, electrical and energy certificates, and any council licence. If a company owns the property, please also send the board minute and any guarantors\' names.'), lender('Report the lettings and the security', 'The property is let or owned by a company: {issue}. Please confirm the tenancies are acceptable, and whether you require a debenture or guarantees.'), did('Record Certificates And Licence Check', 'Dates', 'doc'), did('Record Guarantors\' Independent Advice', 'Names And Dates', 'people'), by('Companies House Deadline (21 Days From Signing)', null), did('Record Registration At Companies House', 'Charge Code And Date', 'case'), did('Record Old Lender\'s Releases', 'Titles', 'money'), answered, settle('Record New Lender', 'new_lender')] },
  },
  new_loan_to_staircase: {
    label: 'Further Share Bought With A Mortgage', group: 'mortgage', sides: ['owner'], when: 'open', only: ['deed_registration'], kind: 'lender_approval', gate: 'completion', severity: 'critical',
    title: 'Staircasing with new or increased mortgage',
    detail: say('The present lender\'s charge normally covers a further advance: obtain its offer and conditions. A new lender needs an offer, mortgage deed, report on title, the housing provider\'s approval (or its mortgagee protection may not apply), and redemption of the old mortgage. The offer must cover the valuation price, which expires. Register a new mortgage after completion: its task opens then.'),
    steps: { any: [client('Request Mortgage Offer', 'Ask for the mortgage offer and the source of the balance', 'You are buying the further share with a mortgage. Please send us the offer and tell us the source of the rest of the money.'), agent('Request Provider\'s Loan Approval', 'Ask for written approval of the new lender and the amount', 'Our client is buying a further share with a mortgage: {issue}. Please approve the lender and the amount in writing.'), lender('Confirm the title and ask for the advance', 'Our client is buying a further share of this property. Please confirm the amount you will lend, your conditions, and the date you will send it.', 'Request Advance'), did('Record Certificate Of Title Sent', 'Date', 'doc'), did('Record Priority Search', 'Date, And Expiry', 'search'), did('Record Mortgage Deed Signed', 'Date And Witness', 'doc'), did('Record Redemption Figure', 'Amount', 'money'), did('Record Advance Received', 'Amount And Date', 'money'), settle('Upload Mortgage Offer', 'lender_confirmed'), settle('Confirm No Mortgage Needed', 'other', 'money')] },
  },
  your_first_home: {
    label: 'Your First Home (New-Build Scheme, England)', group: 'mortgage', sides: ['buyer'], when: 'open', kind: 'shared_ownership_terms', gate: 'exchange', severity: 'warning',
    title: 'Your First Home: scheme conditions',
    detail: say('Equity loan for first-time buyers of new-build homes in England: 10%, 15% or 20% of the price as a second charge, sharing in any change in value. As published: deposit 2.5% to 15%, household income up to £110,000 (£140,000 in London), and an area price limit. Applications are planned from February 2027 and first sales from April 2027. Not every rule was published at 1 January 2027: check GOV.UK before advising, and do not exchange without written approval.'),
    steps: { any: [client('Request Application And Approval', 'Ask whether they have applied, the reference and the approval', 'Your First Home lends part of the price, secured on your home. You repay a share of its value at the time, which can be more than you borrowed. Please send us your application reference, and the approval when received. We cannot exchange without it.'), did('Record Scheme Rules Check', 'Date, Eligibility, Price Limit And Our Certification', 'doc'), other('Request Scheme Pack From Developer', 'Ask for the scheme pack, and that the plot and developer are registered', 'Our client is buying through Your First Home. Please send the scheme pack and confirm the plot and your client are approved for it.'), lender('Report the scheme', 'Our client is buying through Your First Home. Please confirm you lend alongside it and any condition.', 'Notify Lender'), did('Record Second Charge And Priority', 'Scheme And Lender', 'shield'), did('Record Solicitor\'s Declaration Sent', 'Date', 'doc'), by('Approval Expiry', null), proof('Upload Approval'), over] },
  },
  notice_expired: {
    label: 'Notice To Complete Expired', group: 'completion', sides: DEAL, when: 'exchanged', kind: 'completion_failure', gate: 'none', severity: 'critical',
    title: 'Expired notice to complete: terminate or enforce',
    detail: { seller: 'The seller can end the contract, keep the deposit with interest, resell, and claim any further loss. Give one clear written notice. Negotiating without reserving rights can lose the right to terminate. The court can order repayment of a deposit.', buyer: 'The buyer can end the contract, recover the deposit with interest and claim losses, or seek an order for sale. Give one clear written notice. Ending the contract gives up the home.' },
    steps: { seller: [ask('partner', 'Refer To Partner For Approval'), client('Advise Client On Options', 'Explain the choice: terminate, keep the deposit and claim, or give more time', 'The buyer did not complete before our notice expired. You can end the contract, keep the deposit, resell and claim any further loss, or give them more time. Please confirm in writing which you want, and do not agree anything with the buyer yourself.'), other('End Contract', 'End the contract, keep the deposit and reserve all rights to claim', 'Our notice to complete has expired and your client has not completed. Our client now ends the contract and keeps the deposit. All rights to claim further losses are reserved. Please return the contract papers and remove any notice from the title.'), other('Offer Extension With Rights Reserved', 'Offer a short new date, with all rights reserved', 'Our notice to complete has expired. Our client is willing to complete if your client does so by the date we agree, with interest. This does not waive any right, including the right to end the contract.'), did('Record Deposit Released', 'Amount, Date And Authority', 'money'), did('Record Losses', 'Resale Price, Interest And Costs', 'money'), did('Record Referral To Litigator', 'Name And Date', 'case'), settle('Record Completion', 'other', 'check'), over], buyer: [ask('partner', 'Refer To Partner For Approval'), client('Advise Client On Options', 'Explain the choice: terminate and recover the deposit, or seek an order for sale', 'The seller did not complete before our notice expired. You can end the contract, recover your deposit with interest and claim your losses, or ask the court to order the sale. Please confirm in writing which you want.'), other('End Contract And Request Deposit', 'End the contract and ask for the deposit with interest', 'Our notice to complete has expired and your client has not completed. Our client now ends the contract. Please return the deposit with interest within seven days. All rights to claim losses are reserved.'), other('Offer Extension With Rights Reserved', 'Offer a short new date, with all rights reserved', 'Our notice to complete has expired. Our client is willing to complete if your client does so by the date we agree, with interest. This does not waive any right, including the right to end the contract.'), lender('Report the delay', 'The seller has failed to complete after our notice. Please confirm whether the offer and the funds remain available.', 'Notify Lender'), did('Record Deposit Returned', 'Amount And Date', 'money'), did('Record Referral To Litigator', 'Name And Date', 'case'), settle('Record Completion', 'other', 'check'), over] },
  },
  tax_adviser_registration: {
    label: 'HMRC Tax Adviser Registration', group: 'firm', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'warning',
    title: 'HMRC tax adviser registration for this firm',
    detail: say('Firms dealing with HMRC for clients, including filing Stamp Duty returns, must be registered as tax advisers. The windows opened on 18 May and 18 August 2026 and the last closed on 18 November 2026, so an unregistered firm is late and must register before filing another return. This is for the firm, not the client.'),
    steps: { any: [ask('colp', 'Refer To Compliance Officer'), did('Record Registration', 'Reference And Date', 'shield'), by('Registration Date', null), settle('Confirm Registration Recorded', 'other', 'check')] },
  },
  expensive_home: {
    label: 'Home Over £2 Million, Or Company Over £500,000', group: 'client', sides: ['buyer', 'owner'], when: 'any', kind: 'other', gate: 'none', severity: 'info',
    title: 'High-value home: ATED and council tax surcharge',
    detail: say('A company owning a home worth more than £500,000 normally files an annual return (ATED), with the tax or a relief claim: within 30 days of purchase, then by 30 April each year. A council tax surcharge on homes over £2 million, paid by the owner, is planned from April 2028. Neither is within our terms unless stated: tell the client in writing.'),
    steps: { any: [client('Advise Client On Annual Charges', 'Explain the company return, its 30-day limit and the surcharge planned from April 2028', 'A company owning a home worth over £500,000 must send HMRC a return within 30 days of buying and then every April, even if nothing is due. Homes over £2 million are expected to carry an extra council tax charge from April 2028. We do not deal with either: please consult an accountant.'), by('First Company Return Due (30 Days From Completion)', null), proof('Upload Record Of Advice'), accepts] },
  },
  land_control_report: {
    label: 'Option Or Land Contract To Be Reported', group: 'after', sides: ALL, when: 'any', kind: 'other', gate: 'none', severity: 'critical',
    title: 'Contractual control: report to HM Land Registry',
    detail: say('From 6 April 2027 an option, conditional contract, right of first refusal or promotion agreement over registered land must be reported within 60 days of grant, written variation or assignment; exercise or end must be reported too. Those granted from 8 June 2026 to 5 April 2027: by 6 October 2027. Exempt: rights that cannot last 18 months, rights not for development, overage, loan security, some small non-housing developments, and rights held by a person outside a business. A regulated conveyancer must report. Until then a notice or restriction will generally be refused, and failure without reasonable excuse is an offence (HM Land Registry practice guide 84).'),
    steps: { any: [did('Record Exemption Check', 'Type, Length, And Any Exemption', 'doc'), client('Request Agreement Details', 'Ask the holder for the details the register needs', 'Your agreement over this land must be reported to HM Land Registry within 60 days. Please confirm the parties, the dates, its length and any right to extend it.'), by('Report It By (60 Days)', null), did('Record Report', 'Reference And Date', 'case'), did('Record Notice On Title (AN1)', 'Reference', 'shield'), by('Expiry Of Right', null), settle('Confirm Reported And Protected', 'other', 'check'), settle('Confirm Exempt', 'accepted_as_is', 'check')] },
  },
  new_build_registration: {
    label: 'New Build: After Completion', group: 'build', sides: ['buyer'], when: 'post', kind: 'other', gate: 'none', severity: 'warning', dueInDays: 30,
    title: 'New-build registration: supporting documents',
    detail: say('Lodge the certificate for any restriction (often from the management company) and any deed of covenant required, and make the client a member or shareholder of the management company. Check any estate rentcharge is registered with the lender\'s required protection. File the warranty certificate for the lender.'),
    steps: { buyer: [other('Request Developer\'s Papers', 'Ask for the restriction, membership, DS3 and final warranty certificates', 'Please send us the certificate for the restriction on the title, our client\'s membership or share certificate in the management company, the release of your client\'s lender\'s charge (DS3) and the final warranty certificate.'), did('Record Restriction Certificate', 'Issued By, And Date', 'shield'), did('Record Client\'s Membership', 'Certificate And Date', 'people'), did('Record Rentcharge Check', 'None, Or Registered With The Lender\'s Protection', 'money'), proof('Upload Certificates')] },
  },
  register_new_charge: {
    label: 'Register New Mortgage On A Staircasing', group: 'after', sides: ['owner'], when: 'post', only: ['deed_registration'], kind: 'other', gate: 'none', severity: 'critical', dueInDays: 20,
    title: 'Registration of new mortgage after staircasing',
    detail: say('A further share is not registered, but until a new mortgage is, the lender has no legal charge. Apply (AP1) in the priority period with the mortgage deed, the discharge of the old one and the housing provider\'s certificate if there is a restriction. The same lender\'s further advance is normally covered by its registered charge.'),
    steps: { any: [did('Record Application To Register Charge (AP1)', 'Reference And Date', 'case'), by('Priority Period Expiry', null), did('Record Registration', 'Date', 'shield'), lender('Send the lender the new register', 'The mortgage has been registered. We enclose the register showing your charge.', 'Send Register To Lender'), settle('Confirm Registered And Reported', 'other', 'check'), settle('Confirm Same Lender\'s Further Advance', 'accepted_as_is', 'check')] },
  },
  plot_finished: {
    label: 'Plot Finished: Serve Notice To Complete', group: 'build', sides: ['seller'], when: 'exchanged', kind: 'other', gate: 'none', severity: 'warning',
    title: 'Plot completed: notice to buyer',
    detail: say('The buyer has a contractual period to complete after notice (often ten working days). First obtain the building control certificate and warranty cover note: the buyer\'s lender will not release money without them. Arrange the inspection and agree the snagging list.'),
    steps: { seller: [client('Request Certificates', 'Ask for the building control certificate and the warranty cover note for the plot', 'Please send us the building control completion certificate and the warranty cover note for this plot. We need them before we can require the buyer to complete.'), did('Record Certificates Received', 'Building Control And Warranty, With Dates', 'doc'), other('Serve Notice Of Completion Of Plot', 'Give notice of completion of the plot, enclose the certificates and give the date', 'This is notice under the contract that the plot is finished. We enclose the building control certificate and the warranty cover note. Please complete within the time the contract gives, and ask your client to arrange an inspection.'), by('Completion Deadline Under Notice', null), settle('Confirm Completion', 'other', 'check')] },
  },
} satisfies Record<string, Scenario>;

export type ScenarioId = keyof typeof SCENARIOS;
export const SCENARIO_IDS = Object.keys(SCENARIOS) as ScenarioId[];
export const scenarioOf = (id: string): Scenario | null => (SCENARIOS as Record<string, Scenario>)[id] ?? null;
/** An issue raised from a scenario is tagged `sc:<id>`, and gets that scenario's steps. */
export const scenarioEvent = (id: ScenarioId) => `sc:${id}`;
export const scenarioSteps = (event: string | null | undefined, side: Side): IssueStep[] | null => {
  const sc = event?.startsWith('sc:') ? scenarioOf(event.slice(3)) : null;
  if (!sc) return null;
  if (sc.steps[side]) return sc.steps[side]!;
  // A remortgage or a transfer has no other side and no agent to write to.
  return (sc.steps.any ?? []).filter((x) => side !== 'owner' || !(x.kind === 'message' && (x.to === 'seller_solicitor' || x.to === 'estate_agent')));
};
export const scenarioDetail = (sc: Scenario, side: Side): string => sc.detail[side] ?? sc.detail.any ?? '';

/** How each detail began before it was reworded: live issues still hold that text after the person's note. */
const OLD_DETAILS: Record<string, string[]> = {
  cancellation_right: ['A consumer who instructs us by phone, onli'],
  costs_changed: ['The client must have the best information'],
  on_hold: ['Agree until when, and tell everyone waitin'],
  protected_address: ['Common where there has been abuse. Nothing'],
  signs_by_mark: ['A person who is blind, cannot read English'],
  severance: ['Until it is severed, the survivor takes ev'],
  missing_owner: ['The other owners cannot sell or charge the'],
  iva_dro: ['An individual voluntary arrangement does n', 'The property or its equity is often includ'],
  visa_status: ['Lenders often require a minimum time left'],
  down_valuation: ['The lender lends against its own valuation'],
  ported_mortgage: ['The old loan is repaid from the sale and a', 'The redemption statement will usually incl'],
  raising_money: ['Ask what the extra money is for, check it'],
  owner_occupiers: ['Anyone aged 17 or over who lives there and'],
  lifetime_mortgage: ['Equity Release Council rules: the client h'],
  private_lender: ['The UK Finance Handbook does not apply, so'],
  staged_release: ['Only the first stage is there on completio'],
  company_charge: ['A charge by a company must be registered a'],
  freehold_flat: ['The duty to repair and contribute does not'],
  crossover_lease: ['Each owner holds the lease of their own fl'],
  coach_house: ['The freehold usually includes the building'],
  telecoms_wayleave: ['A wayleave for poles or cables is usually'],
  waterside: ['The owner of a river bank must keep the wa'],
  conservation_covenant: ['A conservation covenant (Environment Act 2'],
  past_gift: ['If the person who gave it away becomes ban'],
  shared_drive: ['Three questions: is there a registered rig'],
  estate_scheme: ['On some estates (Hampstead Garden Suburb,'],
  sale_of_part: ['The transfer is a TP1 with a plan to HM La', 'The transfer is a TP1 with a plan. Check e'],
  contents_dispute: ['The TA10 becomes part of the contract, so'],
  buyer_plans: ['Compare what they want to do with the cove'],
  planning_running_out: ['Permission lapses if work has not begun in'],
  annexe: ['Planning permission for an annexe often sa'],
  loft_basement: ['The risk is fire escape, stairs, floors an'],
  wales_planning: ['Check separately: Land Transaction Tax, no'],
  no_warranty: ['Most lenders will not lend on a home under'],
  estate_roads: ['Until the council adopts the road and the'],
  conversion_pcc: ['Stop: send no more money. Before exchange,'],
  leased_solar: ['With "free" panels the company owns them a'],
  heat_network: ['The owner cannot switch supplier, so the p'],
  self_managed: ['There is nobody to fill in an LPE1, and no'],
  rtm_company: ['The company, not the landlord, collects se'],
  superior_lease: ['Our lease cannot be longer than the one ab'],
  landlord_deed: ['The buyer promises the landlord directly t'],
  service_charge_arrears: ['The landlord will not give a clear receipt'],
  major_works: ['Whoever owns the flat when the demand is s'],
  flat_alterations: ['A breach of the lease passes to whoever ow'],
  landlord_receipt: ['The notice counts once it is served, so ke'],
  landlord_notice_owner: ['Most leases require notice of any new mort'],
  other_side_withdrew: ['Keep the case open. The ID checks, the tit'],
  client_having_doubts: ['What the client tells us is confidential:'],
  client_wants_out_after_exchange: ['The client is bound. If they do not comple'],
  linked_purchase_changes: ['Open a new case for the new address, becau'],
  other_firm_closed: ['Send no money and rely on no undertaking f'],
  developer_notice: ['The contract usually gives 10 working days'],
  snagging: ['Snags do not usually let a buyer refuse to'],
  bank_outage: ['Phone the other side before the contract\'s'],
  expedite_registration: ['HM Land Registry will put an application f'],
  post_completion_claim: ['Rubbish left behind or items taken are a b', 'Our client sold on the forms they signed.'],
  money_unclaimed: ['Client money must be returned as soon as t'],
  cgt_sixty_days: ['A UK resident with tax to pay on a home mu'],
  refund_firm: ['These firms claim the tax was overpaid, of'],
  our_mistake: ['We must be open with the client when somet'],
  data_breach: ['Ask them to delete it and confirm in writi'],
  subject_access: ['Answer within one month, free of charge. C'],
  handler_away: ['Every open case needs a named person the c'],
  transfer_to_company: ['Stamp Duty is charged on the market value'],
  regulated_tenant: ['A tenancy that began before 15 January 198'],
  welsh_tenancy: ['The tenant is a contract-holder (Renting H'],
  farmland: ['Ask who uses the land and on what terms: a'],
  church_land: ['These titles often carry strict covenants'],
  energy_site: ['It may affect views, noise and resale valu'],
  ground_instability: ['The coal search does not cover tin, clay,'],
  control_rights: ['An option or right of first refusal protec'],
  short_or_expired_lease: ['A long lease that runs out does not always'],
  merge_lease: ['Where the same owner holds both, the lease'],
  tenant_purchase: ['The landlord\'s offer notice sets the price'],
  developer_insolvent: ['Pay nothing more until we know who can now'],
  self_build: ['Ask for the planning permission and proof'],
  buyer_pays_costs: ['Put the amount in the contract, with a cap'],
  part_held_back: ['The contract must say how much, when, what'],
  foreign_money: ['The pounds that arrive depend on the rate'],
  consent_to_let: ['A residential mortgage does not allow lett'],
  guarantee_advice: ['A guarantor, a parent on the mortgage but'],
  new_second_charge: ['The first lender\'s consent is usually need'],
  inherited_property: ['Only the personal representatives can sell'],
  trust_change: ['Get the trust deed and identify everyone w'],
  sub_sale: ['Check the contract allows it. The new buye'],
  boundary_or_possession: ['Land used for years is not owned until HM'],
  banned_landlord: ['Some lets need a council licence, and in W'],
  short_lease_owner: ['A buyer\'s lender may refuse a lease with f', 'The new lender has its own minimum years l'],
  shared_resale: ['The lease usually gives the housing provid'],
  final_staircasing: ['On a house the freehold is normally transf'],
  capped_staircasing: ['In protected rural areas a shared ownershi'],
  permitted_development: ['The seller says no permission was needed.'],
  change_of_use: ['A house split into flats, a garage or shop'],
  planning_charge: ['A section 106 agreement binds whoever owns'],
  nearby_development: ['The local search covers the property and n'],
  block_insurance: ['We need the current schedule: the sum insu'],
  rent_never_asked: ['Ground rent is not payable until it is dem'],
  right_to_buy_resale: ['A home bought under Right to Buy and sold'],
  buying_with_tenant: ['The buyer becomes the landlord on completi'],
  lodger: ['Someone sharing with the owner can usually'],
  sublet_consent: ['Many leases need consent, a fee and a regi'],
  buy_the_freehold: ['A leaseholder of a house can usually buy t'],
  lease_lost: ['Without a full copy nobody can say what wa'],
  receiver_sale: ['See the mortgage, the deed of appointment'],
  live_dispute: ['It must be disclosed, and a buyer takes it'],
  title_mistake: ['The plan cuts off part of the land, two ti'],
  unknown_covenants: ['The title refers to a deed that was not se'],
  narrow_access: ['The right may be on foot only, for one hou'],
  overriding_interests: ['Leases of seven years or less, people livi'],
  index_map_result: ['The index map shows whether all the land i'],
  squatters: ['Squatting in a home is a criminal offence:'],
  sporting_rights: ['Someone else may have the right to come on'],
  commonhold_arrears: ['A new unit-holder is liable for what the o'],
  drainage_rates: ['The board can charge rates, require ditche'],
  property_history: ['A seller must not mislead by words or sile'],
  hard_to_insure: ['A history of claims, flooding, subsidence,'],
  hazardous_materials: ['Common in homes built before 2000. Left al'],
  radon_noise: ['Radon: ask for a test result; with none, a'],
  protected_tree: ['Cutting a protected tree without the counc'],
  estate_consent_fee: ['Check the covenant is real and that they s'],
  houseboat: ['The boat is sold by a bill of sale; what m'],
  welsh_language: ['HM Land Registry accepts applications in W'],
  wales_drainage: ['The rules in Wales are its own: a septic t'],
  shop_with_flat: ['Needs commercial enquiries (CPSE), the bus'],
  vulnerable: ['Age, illness, grief, language, or someone'],
  home_to_child: ['See the giver alone and recommend their ow'],
  deputy_sale: ['Read the sealed order: does it allow a sal'],
  attorney_self_dealing: ['An attorney must act in the donor\'s best i'],
  several_executors: ['Everyone named in the grant signs the cont'],
  beneficiary_objects: ['The executors can sell without every benef'],
  trustees_selling: ['At least two trustees (or a trust corporat'],
  company_client: ['Check Companies House for status, officers'],
  arrears_sale: ['A lender will often hold off if it can see'],
  partner_moving_in: ['They sign the lender\'s occupier form, afte'],
  forced_sale: ['All owners must sign. Without agreement th'],
  divorce_money: ['See the sealed financial order, the comple'],
  false_application: ['A price that is not the real one, income t'],
  identity_doubt: ['Never met, video that looks wrong, documen'],
  introducer_pressure: ['Our duty is to the client alone. Instructi'],
  let_to_buy: ['The old home needs consent to let or a new'],
  equity_loan_stays: ['The equity loan stays on the title behind'],
  old_charge: ['Nothing is owed: if the charge is on the r'],
  low_deposit: ['The seller must agree. The contract should', 'A smaller deposit leaves less to keep if t'],
  deposit_released: ['Normally it may only be used as a deposit', 'The standard conditions let a seller use t'],
  client_money_breach: ['Put it right at once, from the firm\'s own'],
  exchange_of_homes: ['Each side is a buyer. Each pays Stamp Duty'],
  foreign_price: ['The return is in pounds, normally at the L'],
  deed_of_variation: ['Those who inherit can redirect it within t'],
  first_home_scheme: ['For Your First Home, use its own entry. Sc'],
  landlord_tax_change: ['We do not advise on income tax unless it i'],
  occupation_statement: ['The application, the lease or the tax answ'],
  terms_not_agreed: ['The client must have our terms, the costs'],
  memorandum_differs: ['Compare the names, the address and title,'],
  abortive_costs: ['Cancel any search not yet carried out and'],
  file_taken_over: ['The old firm needs the client\'s signed aut'],
  gazumped: ['Nothing binds either side before exchange.'],
  seller_not_registered: ['We cannot be registered until they are. Ge'],
  sale_ready: ['The weeks before an offer are free time. G'],
  modern_auction: ['The buyer pays a reservation fee that is u'],
  deposit_bounced: ['Under the standard conditions the seller c', 'The client is in breach from today and the'],
  late_completion_notice: ['It can be served once the completion date'],
  seller_misled: ['If the client relied on it, they may be ab', 'Correct it at once if the contract is not'],
  contract_breached: ['The choices are to hold them to it (specif'],
  personal_completion: ['Used where the usual undertakings cannot b'],
  application_rejected: ['A rejection means it was never entered, so'],
  undertaking_broken: ['A solicitor\'s undertaking is enforced pers'],
  discharge_lost: ['Find who holds the lender\'s records now (t'],
  late_first_registration: ['Legal ownership has gone back to the selle'],
  firm_closing: ['Tell the client in good time and let them'],
  valuation_challenge: ['The tenant can ask for the District Valuer'],
  estate_plot: ['Planning permission with its conditions me'],
  unpaid_transfer: ['If the person giving it up becomes bankrup'],
  lender_selling: ['A lender sells under its charge with form'],
  developer_client: ['Before the first plot: HM Land Registry ap'],
  staircase_and_sell: ['Two completions, one after the other: the'],
  child_buyer: ['A person under 18 cannot hold the legal ti'],
  insolvency_seller: ['The office-holder sells for the company an'],
  connected_company: ['When a company buys from someone connected'],
  council_landlord_lease: ['From 13 February 2026 a landlord who has p'],
  several_homes: ['England: multiple dwellings relief ended i'],
  estate_varied_purchase: ['The executors named in the grant still sel'],
  builder_relief: ['A house builder buying a person\'s old home'],
  foreign_loan: ['A loan counts as foreign currency where it'],
  landlord_remortgage: ['Let property: the tenancy, deposit protect'],
  new_loan_to_staircase: ['A further advance from the present lender'],
  your_first_home: ['An equity loan in England for first-time b'],
  notice_expired: ['If the buyer has not completed by the end', 'If the seller has not completed by the end'],
  tax_adviser_registration: ['Firms that deal with HMRC for clients, whi'],
  expensive_home: ['A company that owns a home worth more than'],
  land_control_report: ['From 6 April 2027 an option, conditional c'],
  new_build_registration: ['A plot is registered from a larger title,'],
  register_new_charge: ['A further share is not registered, but a n'],
  plot_finished: ['The contract gives the buyer a set time to'],
};

/** What the person wrote when they recorded it: a letter that names the point says this, not the scenario's heading. */
export function scenarioNote(event: string | null | undefined, detail: string | null | undefined, side: Side): string | null {
  const sc = event?.startsWith('sc:') ? scenarioOf(event.slice(3)) : null;
  if (!sc || !detail) return null;
  const law = scenarioDetail(sc, side);
  // An issue raised before the wording changed holds the old legal text, which must not reach a letter.
  const old = detail.includes(law) ? -1 : Math.max(-1, ...(OLD_DETAILS[event!.slice(3)] ?? []).map((x) => detail.lastIndexOf(x)));
  const said = (old >= 0 ? detail.slice(0, old) : detail.replace(law, '')).trim().replace(/\.$/, '');
  return said || null;
}

export interface ScenarioCase { side: Side; type: TransactionType; leasehold: boolean; exchanged: boolean; completed: boolean; hasExchange: boolean }
/** Could this be a lease? The form and the command both ask here. Work with no sale never says which it is, so it may be until its title says freehold. */
export const mayBeLease = (side: Side, type: TransactionType, tenure: string | null | undefined): boolean => /^leasehold/.test(type) || tenure === 'leasehold' || (side === 'owner' && tenure !== 'freehold');
/** Why a scenario cannot be recorded on this case now; null when it can. */
export function scenarioProblem(sc: Scenario, c: ScenarioCase): string | null {
  if (sc.retired || !sc.sides.includes(c.side)) return 'This does not apply to this kind of case.';
  if (sc.only === 'leasehold' && !c.leasehold) return 'This is about a lease.';
  if (Array.isArray(sc.only) && !sc.only.includes(c.type)) return 'This does not apply to this kind of case.';
  if (sc.when === 'post' && !c.completed) return 'This is recorded after completion.';
  if ((sc.when === 'open' || sc.when === 'pre' || sc.when === 'exchanged') && c.completed) return 'The case has completed.';
  if (sc.when === 'exchanged' && !c.exchanged) return 'Contracts are not exchanged yet.';
  if (sc.when === 'pre' && c.hasExchange && c.exchanged) return 'Contracts are exchanged.';
  return null;
}
