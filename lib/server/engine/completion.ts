/**
 * Completion contracts: what a person must supply to record a milestone by hand.
 *
 * A bare button records nothing but a click. Each contracted command declares the
 * evidence its completion carries — a document of the right kind, a figure, a date, a
 * reference, who confirmed — and the machine refuses the command without it. The Work
 * tab renders a completion sheet from the same contract, so the UI and the server can't
 * drift. Keys of figures/dates/text fields are the command's own fields, so the sheet
 * fills the command directly; `completion` on the command carries the rest.
 */
import type { CommandType } from './machine';
import { asHeading, deedJob } from './deed-jobs';
import { profileOf } from './transactions';
import { contractMismatches } from './contract-terms';
import { isUnregistered, type MatterState } from './types';

export type FieldKind = 'money' | 'date' | 'datetime' | 'text' | 'names' | 'flag' | 'number' | 'choice';
export interface Field {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  hint?: string;
  /** What a reference must look like (spaces ignored), and what to say when it does not. */
  pattern?: string;
  patternSays?: string;
  /** Asked only on a case with this shape (shapes.ts). */
  shape?: string;
  /** Rarely needed: folded away under "Less Common" unless it has an answer. */
  more?: boolean;
  /** A choice field's options: the value sent, and the words shown (Title Case). */
  options?: Array<{ value: string; label: string }>;
}
export interface ChecklistItem {
  key: string;
  label: string;
  /** Asked only on a case with this shape (shapes.ts). */
  shape?: string;
  /** Asked only where there is a lender. */
  lender?: boolean;
  /** Answered by another part of the sheet, so it is not a tick of its own: the named signatories, the witness, or a field's key. */
  from?: string;
}
export interface CompletionContract {
  /** The sheet's heading, in Title Case. */
  label: string;
  /** What the button says; "Record" and the label when unset. */
  submit?: string;
  /** Who has to have signed the document: one tick each, by name. */
  signatories?: 'clients' | 'sellers';
  /** A deed: the witness's name and address. */
  witness?: boolean;
  /** The other answer the sheet can give (the register is wrong): the flag it sets and the field that says why. */
  wrong?: { key: string; note: string; label: string; submit: string };
  /** Classifier roles or doc types that satisfy the document slot; empty = any document. */
  documentRoles?: string[];
  documentLabel?: string;
  documentRequired?: boolean;
  fields?: Field[];
  /** Every item must be ticked. */
  checklist?: ChecklistItem[];
  /** Who confirmed, how, when. */
  party?: { label: string };
  /** What recording it means: the button's tooltip. */
  effect: string;
}

export interface Completion {
  documentId?: string | null;
  checklist?: Record<string, boolean> | null;
  party?: { who: string; channel: string; at: string } | null;
  note?: string | null;
  /** The document was open beside the form when it was recorded. */
  readDocument?: boolean | null;
  /** Who signed the document, as the person recorded it, and who witnessed it. */
  signatories?: string[] | null;
  witness?: string | null;
}

const money = (key: string, label: string, required = true): Field => ({ key, label, kind: 'money', required });
const date = (key: string, label: string, required = true): Field => ({ key, label, kind: 'date', required });
const text = (key: string, label: string, required = true, hint?: string): Field => ({ key, label, kind: 'text', required, hint });
const flag = (key: string, label: string): Field => ({ key, label, kind: 'flag', required: false });
const num = (key: string, label: string, required = false): Field => ({ key, label, kind: 'number', required });
const choice = (key: string, label: string, options: Array<[string, string]>, required = true): Field => ({ key, label, kind: 'choice', required, options: options.map(([value, l]) => ({ value, label: l })) });
const names = (key: string, label: string): Field => ({ key, label, kind: 'names', required: true });
const rare = (...fs: Field[]): Field[] => fs.map((f) => ({ ...f, more: true }));

export const COMPLETION_CONTRACTS: Partial<Record<CommandType, CompletionContract>> = {
  contract_pack_sent: { label: 'Contract Pack Sent', documentRoles: ['contract', 'CONTRACT', 'CONTRACT_PACK'], documentLabel: 'Draft Contract', documentRequired: true, effect: "The buyer's solicitor has the pack; their enquiries follow." },
  auction_result: { label: 'Auction Result', documentRoles: ['contract', 'CONTRACT', 'MEMORANDUM_OF_SALE'], documentLabel: 'Signed Memorandum Of Sale', documentRequired: false, fields: [choice('result', 'Result', [['hammer', 'Sold At The Hammer'], ['reservation', 'Reserved (Modern Method)'], ['not_sold', 'Not Sold To Or By Our Client']]), date('on', 'Auction Date'), date('completionDate', 'Completion Date In The Conditions', false), money('depositPennies', 'Deposit Paid', false)], effect: 'Sold at the hammer, contracts are exchanged that day. Completion is 20 working days later unless the conditions say otherwise.' },
  contract_approved: { label: 'Contract Approved', documentRoles: ['contract', 'CONTRACT'], documentLabel: 'Approved Contract', documentRequired: true, fields: [text('note', 'Approved Subject To', false)], effect: 'The contract can go for signature.' },
  signed_contract_held: { label: 'Signed Contract', submit: 'Record Signed Contract', documentRoles: ['contract', 'CONTRACT', 'SIGNED_CONTRACT'], documentLabel: 'Signed Contract', documentRequired: true, signatories: 'clients', checklist: [{ key: 'every_signatory', label: 'Signed By Every Client', from: 'signatories' }, { key: 'dated', label: 'Undated' }], effect: 'The signed part is held, ready to exchange.' },
  deposit_received: { label: 'Deposit Received', documentLabel: 'Remittance Or Bank Receipt', fields: [money('amountPennies', 'Amount Received')], effect: 'The deposit is held on client account.' },
  contracts_exchanged: { label: 'Exchange', submit: 'Record Exchange', fields: [{ ...date('completionDate', 'Completion Date'), required: false }, { ...flag('onNotice', 'Completion On Notice'), shape: 'new_build' }, { key: 'exchangedAt', label: 'Exchanged At', kind: 'datetime', required: false }, text('spokeWith', 'Exchanged With'), choice('formula', 'How', [['B', 'By Phone, Each Side Holds Its Own Signed Contract (Formula B)'], ['A', 'By Phone, One Side Holds Both (Formula A)'], ['C', 'Chain, Released Then Exchanged The Same Day (Formula C)']]), choice('depositRoute', 'Deposit Goes', [['sent_to_seller_solicitor', "To The Seller's Solicitor"], ['held_by_us', 'Stays With Us, To Their Order'], ['up_the_chain', 'Up The Chain']], false)], checklist: [{ key: 'deposit_held', label: 'Deposit Held Or Sent As Agreed' }], effect: 'The contract is binding from this moment.' },
  completion_statement_generated: { label: 'Completion Statement', submit: 'Record Statement', documentRoles: ['COMPLETION_STATEMENT', 'completion_statement'], documentLabel: 'Completion Statement', documentRequired: true, fields: [money('balancePennies', 'Balance On The Statement')], effect: 'Funds can be requested against it.' },
  funds_requested: { label: 'Request Funds', submit: 'Request Funds', fields: [money('amountPennies', 'Amount')], effect: 'Asks for the money to our verified client account. What arrives is checked against this figure.' },
  funds_received: { label: 'Funds Received', documentLabel: 'Bank Receipt', fields: [money('amountPennies', 'Amount Received'), text('remitter', 'Name On The Sending Account', false), flag('uncleared', 'Not Cleared Yet')], effect: 'Checked against the amount requested and the source of funds evidence.' },
  charge_statement_received: { label: 'Redemption Figure', submit: 'Record Figure', documentLabel: 'Redemption Statement', fields: [money('redemptionPennies', 'Redemption Figure'), date('validUntil', 'Valid Until', false)], effect: 'The figure goes on the completion statement.' },
  charge_redeemed: { label: 'Charge Paid Off', fields: [money('amountPennies', 'Amount Paid')], effect: 'The discharge is chased until it arrives.' },
  charge_discharged: { label: 'Discharge Received', documentRoles: ['DS1', 'EDS1', 'DISCHARGE', 'discharge'], documentLabel: 'Discharge (DS1, e-DS1 Or Release)', fields: [text('reference', 'Reference', false)], effect: 'The charge is off the title.' },
  completion_information_replied: { label: 'Completion Information Replies', submit: 'Record Replies Sent', documentRoles: ['TA13', 'COMPLETION_INFORMATION'], documentLabel: 'Replies As Sent (TA13)', checklist: [{ key: 'account', label: 'Our Verified Client Account Given' }, { key: 'keys', label: 'Keys And Vacant Possession Arranged' }], effect: "The buyer's solicitor has what they need to complete." },
  undertaking_given: { label: 'Undertaking', submit: 'Give Undertaking', fields: [text('to', 'Given To'), text('terms', 'Terms')], effect: 'Binds the firm to redeem every charge and send the discharges.' },
  draft_transfer_sent: { label: 'Draft Transfer Sent', documentRoles: ['TR1'], documentLabel: 'Draft Transfer (TR1)', effect: "The seller's solicitor has the draft to approve." },
  draft_transfer_approved: { label: 'Draft Transfer', submit: 'Approve Draft Transfer', documentRoles: ['TR1'], documentLabel: "Buyer's Draft Transfer (TR1)", fields: [text('amendments', 'Amendments Agreed', false)], checklist: [{ key: 'names', label: 'Owners Named As On The Register' }, { key: 'title', label: 'Title Number, Property And Price Match The Contract' }, { key: 'covenants', label: 'Indemnity Covenant Included Where The Contract Requires It' }], effect: 'The transfer goes to our client to sign.' },
  completed_transfer_received: { label: 'Dated Transfer', submit: 'Record Dated Transfer', documentRoles: ['TR1', 'TRANSFER_DEED'], documentLabel: 'Dated Transfer (TR1)', documentRequired: true, signatories: 'sellers', witness: true, fields: [date('datedOn', 'Date On The Transfer', false)], checklist: [{ key: 'signed', label: 'Signed By Every Seller And Witnessed', from: 'signatories' }, { key: 'dated', label: 'Dated', from: 'datedOn' }], effect: 'The application to HM Land Registry can go in.' },
  completion_information_received: { label: 'Completion Information', submit: 'Record Replies', documentRoles: ['TA13', 'COMPLETION_INFORMATION'], documentLabel: 'Replies (TA13)', fields: [flag('undertakingToRedeem', 'Undertaking To Redeem Every Charge'), flag('transferHeld', 'Signed Transfer Held, Released On Completion'), { ...names('chargesCovered', 'Charges The Undertaking Names'), required: false }], effect: "Completion can go ahead once the undertaking covers the seller's charges." },
  record_sdlt_facts: { label: 'SDLT Answers', submit: 'Record Answers', fields: [flag('mainResidence', 'Only Or Main Home Of The Buyers'), flag('anyEverOwned', 'A Buyer Has Owned A Home Before, Anywhere'), flag('anyOwnsOther', 'A Buyer Or Spouse Will Own Another Home Worth £40,000 Or More'), flag('replacing', 'A Buyer Is Selling Their Main Home'), flag('replacingFirst', 'That Sale Completes On Or Before This Purchase'), flag('soldMainHome', 'Last Main Home Sold In The Last Three Years, No Share Kept And None Bought Since'), choice('otherHomeIs', 'Other Home', [['dwelling', 'Home Worth £40,000 Or More'], ['under_40k', 'Home Worth Under £40,000'], ['share', 'Share In A Home'], ['inherited_share', 'Share Of Half Or Less, Inherited In The Last Three Years'], ['abroad', 'Home Abroad'], ['childs', 'Home Held For A Child'], ['commercial', 'Commercial Property'], ['caravan', 'Caravan Or Houseboat'], ['short_lease', 'Lease Of 21 Years Or Less'], ['partnership_or_trust', 'Through A Partnership Or Trust']], false), flag('anyNonResident', 'A Buyer Spent Fewer Than 183 Days In The UK In The Last 12 Months'), flag('mixedUse', 'Part Of The Property Is Non-Residential'), { ...choice('companyRelief', 'Company Relief Claimed', [['rental', 'Property Rental Business'], ['development', 'Development For Sale'], ['trading', 'Property Trading'], ['employee', 'Home For Employees'], ['public', 'Business Open To The Public'], ['farmhouse', 'Farmhouse'], ['lender', 'Lender, Through Its Lending'], ['housing_cooperative', 'Housing Co-operative']], false), shape: 'company_buyer' }, { ...flag('soMarketValue', 'Shared Ownership: Market Value Election'), shape: 'shared_ownership' }, { ...money('soMarketValuePennies', 'Shared Ownership: Full Market Value', false), shape: 'shared_ownership' }, ...rare(
    choice('wales', 'Country', [['wales', 'Wales (Land Transaction Tax)'], ['england', 'England (Stamp Duty Land Tax)']], false), choice('buyerType', 'Buyer Is', [['discretionary_trust', 'Trustees Of A Discretionary Trust'], ['bare_trust', 'Bare Trust Or Life Interest'], ['personal_representatives', 'Personal Representatives'], ['partnership', 'Partnership'], ['charity', 'Charity']], false), flag('spouseOwns', 'A Spouse Or Civil Partner Not Buying Owns A Home'), flag('spouseSeparated', 'Separated By Court Order, By Deed Or Permanently'), flag('nonResidentCouple', 'Each Non-Resident Buyer Is Buying With A UK-Resident Spouse Or Civil Partner They Live With'), flag('crownEmployee', 'Non-Resident Buyer Is A Crown Employee Or In The Forces Abroad'), num('dwellingsInPurchase', 'Dwellings In This Purchase'), flag('annexeUnderThird', 'Second Dwelling Is An Annexe Worth Under A Third Of The Whole'), money('linkedConsiderationPennies', 'Linked Purchase Price', false), flag('linkedGroundsOnly', 'Linked Purchase Is Only Garden, Grounds Or Rights'), money('partExchangePennies', 'Part-Exchange Value', false), money('vatPennies', 'VAT On The Price', false), money('debtAssumedPennies', 'Mortgage Debt Taken On (Transfer Of Equity)', false), money('connectedMarketValuePennies', 'Market Value, Where The Buyer Is A Company The Client Controls', false), money('newLeaseRentPennies', 'New Lease: Annual Rent', false), num('newLeaseTermYears', 'New Lease: Term In Years'), flag('statutoryExtension', "Statutory Extension Of The Buyer's Own Lease"), flag('addingToOwnHome', 'Adding To A Share Of A Quarter Or More In A Home Lived In For Three Years'), flag('betweenSpouses', 'Between Spouses Or Civil Partners'), flag('uninhabitableClaim', 'Claimed Not Suitable As A Dwelling'), num('welshPercent', 'Percentage Of The Land In Wales'))], effect: 'The SDLT basis and estimate follow from these answers.' },
  record_cgt_facts: { label: 'Capital Gains Tax Answers', submit: 'Record Answers', fields: [flag('mainResidenceThroughout', 'Only Or Main Home Throughout'), flag('ukResident', 'UK Resident For Tax'), flag('absencesOrLet', 'Periods Away Or Let'), flag('businessUse', 'Part Used For Business'), flag('groundsOverHalfHectare', 'Grounds Over Half A Hectare'), flag('anotherResidence', 'Another Residence Owned'), flag('partOfGarden', 'Sale Of Part Of The Garden Or A Plot'), flag('giftToConnected', 'Gift Or Sale To Family Below Value'), money('taxRetentionPennies', 'Retention For Tax', false)], effect: 'Flags the 60-day report to HMRC where it may be due. Not tax advice.' },
  completion_payment_sent: { label: 'CHAPS Payment', submit: 'Record CHAPS Payment', fields: [text('reference', 'CHAPS Reference'), { key: 'sentAt', label: 'Sent At', kind: 'datetime', required: false }], effect: 'Money arriving after 2pm counts as late completion (SCS 6.1.2).' },
  retention_released: { label: 'Retention Released', documentLabel: "Lender's Release", fields: [money('amountPennies', 'Amount Released')], effect: 'Passed to whoever paid for the works.' },
  formula_c_release_given: { label: 'Chain Release (Formula C)', submit: 'Record Release', fields: [{ key: 'until', label: 'Released Until', kind: 'datetime', required: true }, text('givenTo', 'Given To')], effect: 'Until then we must exchange if called.' },
  formula_c_release_lapsed: { label: 'Chain Release Lapsed', submit: 'Record Lapse', fields: [text('reason', 'Reason')], effect: 'No contract was made. Exchange is planned again.' },
  terms_agreed: { label: 'Terms Agreed', documentRoles: ['CLIENT_CARE', 'TERMS'], documentLabel: 'Signed Letter Or Email', fields: [choice('how', 'Agreed', [['signed', 'Signed Letter'], ['email', 'By Email'], ['in_person', 'In Person']]), date('agreedOn', 'Date Agreed'), flag('startNow', 'Asked In Writing To Start Within The 14-Day Cancellation Period')], effect: 'Our terms are on file as agreed.' },
  client_money_reviewed: { label: 'Client Money Held', submit: 'Record Reason', fields: [text('reason', 'Reason Held'), date('reviewOn', 'Review On')], effect: 'Returns to the Tasks list on the review date.' },
  records_destroyed: { label: 'Records Destroyed', checklist: [{ key: 'no_hold', label: 'No Claim, Complaint Or Hold' }, { key: 'originals', label: 'Original Deeds And Wills Returned' }, { key: 'everywhere', label: 'Paper, Folders And Email All Destroyed' }], effect: 'Records the destruction. CONVEYi does not delete the records.' },
  records_kept_longer: { label: 'Records Kept Longer', submit: 'Keep Longer', fields: [text('reason', 'Reason'), date('until', 'Keep Until')], effect: 'Returns to the Tasks list on that date.' },
  lender_panel_checked: { label: 'Lender Panel', submit: 'Record Panel Check', fields: [text('lender', 'Lender'), choice('onPanel', "On This Lender's Panel", [['yes', 'Yes'], ['no', 'No']]), text('panelNumber', 'Panel Number', false)], effect: "Kept in the Lender Directory for the lender's next case. If the firm is not on the panel, the lender's own solicitor is asked for." },
  final_bill_delivered: { label: 'Final Bill', submit: 'Record Final Bill', documentLabel: 'Final Bill', fields: [money('amountPennies', 'Bill Total, With VAT And Disbursements'), money('balanceLeftPennies', 'Balance Left On Client Account', false)], effect: 'Fees can be taken from client money once the bill is delivered.' },
  register_checked: { label: 'New Register', submit: 'Register Correct', documentRoles: ['TITLE_REGISTER', 'OFFICIAL_COPY', 'title'], documentLabel: 'New Official Copy', wrong: { key: 'wrong', note: 'note', label: 'Register Incorrect', submit: 'Raise Issue' }, fields: [flag('wrong', 'Register Wrong'), text('note', 'Discrepancy', false), flag('lenderTold', 'Lender Told Of Registration')], checklist: [{ key: 'second_charge', label: 'Both Charges Registered, The Second Behind The First', shape: 'second_charge' }], effect: 'Correct, the file can close. Wrong, an issue is raised to put the register right.' },
  ap1_cancelled: { label: 'Application Cancelled', documentLabel: "HM Land Registry's Notice", fields: [text('reason', 'Reason Given')], effect: 'Priority is lost. A new priority search and application are needed, and the lender told.' },
  requisition_extended: { label: 'Requisition Extended', submit: 'Record Extension', documentLabel: "HM Land Registry's Agreement", fields: [date('deadline', 'New Reply Date'), text('note', 'Awaiting')], effect: 'The new date replaces the old one.' },
  seller_discharge_received: { label: "Seller's Discharge", submit: 'Record Discharge', documentRoles: ['DS1', 'EDS1', 'DISCHARGE', 'discharge'], documentLabel: 'Discharge (DS1 Or e-DS1)', fields: [text('reference', 'Reference', false)], effect: "The seller's solicitor has met their undertaking." },
  longstop_date_recorded: { label: 'Long-Stop Date', fields: [date('date', 'Long-Stop Date')], effect: 'After it, either side may rescind.' },
  refund_paid: { label: 'Refund Sent', fields: [text('reference', 'Payment Reference')], effect: 'The money is back in the account it came from.' },
  completion_confirmed: { label: 'Completion', submit: 'Confirm Completion', fields: [{ key: 'completedAt', label: 'Completed At', kind: 'datetime', required: false }], checklist: [{ key: 'monies_sent', label: "Money Received By Seller's Solicitor" }, { key: 'keys', label: 'Keys Released' }], effect: 'The SDLT and registration deadlines run from this date.' },
  mortgage_deed_executed: { label: 'Signed Mortgage Deed', submit: 'Record Signed Mortgage Deed', documentRoles: ['MORTGAGE_DEED', 'mortgage_deed', 'DEED', 'SIGNED_DEED'], documentLabel: 'Signed Mortgage Deed', documentRequired: true, signatories: 'clients', witness: true, checklist: [{ key: 'every_borrower', label: 'Signed By Every Borrower', from: 'signatories' }, { key: 'witnessed', label: 'Witnessed', from: 'witness' }, { key: 'original_held', label: 'Signed Original Received' }], effect: 'The deed is held for completion.' },
  lender_instructions_received: { label: 'Mortgage Deed From Lender', submit: 'File Mortgage Deed', documentRoles: ['MORTGAGE_DEED', 'mortgage_deed', 'CHARGE', 'LENDER_INSTRUCTIONS'], documentLabel: 'Mortgage Deed', documentRequired: true, fields: [text('accountNumber', 'Mortgage Account Number', false), { ...num('noticeDays', 'Notice For The Advance (Working Days)'), required: false }, choice('certificateVia', 'Certificate Of Title Goes By', [['lender_portal', "Lender's Own Portal"], ['lms', 'LMS'], ['lender_exchange', 'Lender Exchange'], ['email', 'Email Or Post']], false)], effect: 'The deed can go to the client to sign.' },
  signed_contract_sent: { label: 'Signed Contract', submit: 'Record Sent', documentRoles: ['SIGNED_CONTRACT', 'CONTRACT', 'contract'], documentLabel: 'Signed Contract', effect: "The other side's solicitor has our client's part." },
  transfer_sent: { label: 'Dated Transfer (TR1)', submit: 'Record Sent', documentRoles: ['TR1', 'TRANSFER_DEED', 'SIGNED_DEED', 'transfer'], documentLabel: 'Dated TR1', effect: "The buyer's solicitor can register the transfer." },
  advance_returned: { label: 'Mortgage Advance', submit: 'Record Returned', documentLabel: 'Payment Confirmation', fields: [money('amountPennies', 'Amount Returned'), date('returnedOn', 'Returned On'), text('reference', 'Payment Reference', false)], effect: 'A fresh certificate of title asks for the advance again.' },
  advance_held: { label: 'Lender\'s Agreement To Hold', submit: 'Record Agreement', fields: [date('until', 'May Be Held Until')], effect: 'The advance stays on client account until this date.' },
  order_completion_search: { label: 'Search', submit: 'Record Ordered', fields: [choice('via', 'Ordered Through', [['infotrack', 'InfoTrack'], ['hmlr_portal', 'HM Land Registry Portal'], ['search_provider', 'Another Search Provider'], ['case_system', 'Case Management System'], ['post', 'Post']]), text('reference', 'Reference', false)], effect: 'The result is recorded when it comes back.' },
  certificate_of_title_sent: { label: 'Certificate Of Title', submit: 'Record Submitted', documentRoles: ['CERTIFICATE_OF_TITLE', 'certificate_of_title'], documentLabel: 'Certificate Of Title', fields: [date('completionDate', 'Completion Date'), choice('via', 'Submitted By', [['lender_portal', "Lender's Own Portal"], ['lms', 'LMS'], ['lender_exchange', 'Lender Exchange'], ['email', 'Email Or Post']], false), text('reference', 'Reference', false)], effect: 'Asks the lender to release the advance for completion.' },
  transfer_deed_executed: { label: 'Signed Transfer', submit: 'Record Signed Transfer', documentRoles: ['TR1', 'TRANSFER_DEED', 'transfer_deed', 'DEED', 'SIGNED_DEED'], documentLabel: 'Signed Transfer (TR1)', documentRequired: true, signatories: 'clients', witness: true, fields: [names('parties', 'Signed By')], checklist: [{ key: 'witnessed', label: 'Witnessed', from: 'witness' }, { key: 'original_held', label: 'Signed Original Received' }], effect: 'The transfer is held for completion.' },
  deed_of_trust_executed: { label: 'Signed Declaration Of Trust', submit: 'Record Signed Declaration', documentRoles: ['DEED_OF_TRUST', 'deed_of_trust', 'DEED', 'SIGNED_DEED'], documentLabel: 'Signed Declaration Of Trust', documentRequired: true, signatories: 'clients', witness: true, fields: [names('parties', 'Signed By'), text('shares', 'Shares', false)], checklist: [{ key: 'witnessed', label: 'Witnessed', from: 'witness' }, { key: 'original_held', label: 'Signed Original Received' }], effect: "The clients' shares in the property are on record." },
  property_forms_received: { label: 'Property Forms', submit: 'Record Property Forms', documentRoles: ['TA6', 'TA10', 'TA7', 'PROPERTY_FORMS', 'property_forms'], documentLabel: 'Completed Forms', documentRequired: true, checklist: [{ key: 'TA6', label: 'Property Information (TA6)' }, { key: 'TA10', label: 'Fittings And Contents (TA10)' }], effect: 'The forms go into the contract pack.' },
  enquiry_replies_sent: { label: 'Enquiry Replies', submit: 'Record Replies Sent', documentRoles: ['ENQUIRY_REPLIES', 'enquiry_replies'], documentLabel: 'Replies As Sent', effect: "The buyer's enquiries are answered." },
  redemption_statement_received: { label: 'Redemption Statement', submit: 'Record Redemption Statement', documentRoles: ['REDEMPTION_STATEMENT', 'redemption_statement'], documentLabel: 'Redemption Statement', documentRequired: true, fields: [money('redemptionPennies', 'Redemption Figure'), date('validUntil', 'Valid Until', false), money('dailyInterestPennies', 'Daily Interest', false)], effect: 'The figure goes on the completion statement.' },
  mortgage_redeemed: { label: 'Mortgage Redeemed', documentLabel: "Lender's Confirmation", fields: [money('amountPennies', 'Amount Paid')], effect: 'The mortgage is paid off. The discharge is awaited.' },
  discharge_confirmed: { label: 'Discharge', submit: 'Record Discharge', documentRoles: ['DS1', 'EDS1', 'DISCHARGE', 'discharge'], documentLabel: 'Discharge (DS1 Or e-DS1)', documentRequired: true, fields: [text('reference', "Lender's Reference", false)], effect: 'The charge is off the title.' },
  lender_consent_received: { label: 'Lender Consent', submit: 'Record Consent', documentRoles: ['LENDER_CONSENT', 'lender_consent'], documentLabel: "Lender's Consent Letter", documentRequired: true, fields: [text('conditions', 'Conditions', false)], effect: 'The lender agrees to the transfer.' },
  bankruptcy_search_clear: { label: 'Bankruptcy Search (K16)', submit: 'Record Clear', documentRoles: ['K16', 'BANKRUPTCY_SEARCH'], documentLabel: 'Search Result (K16)', documentRequired: true, fields: [names('subjects', 'Searched Against')], effect: 'No entries against the borrowers.' },
  bankruptcy_search_entry: { label: 'Bankruptcy Search Entry (K16)', submit: 'Record Entry', documentRoles: ['K16', 'BANKRUPTCY_SEARCH'], documentLabel: 'Search Result (K16)', documentRequired: true, fields: [text('subject', 'Name'), text('entry', 'Entry')], effect: 'Holds the certificate of title until the entry is shown not to be the client, or the lender instructs.' },
  priority_search_made: { label: 'Priority Search (OS1)', submit: 'Record Priority Search', documentRoles: ['OS1', 'OS2', 'PRIORITY_SEARCH'], documentLabel: 'Search Result (OS1)', documentRequired: true, fields: [date('expiresAt', 'Priority Ends'), text('titleNumber', 'Title Number', false), { ...names('applicants', 'Applicants'), required: false }, text('newEntries', 'New Entries Since The Official Copies', false)], effect: 'The registration application must be lodged before priority ends.' },
  buildings_insurance_confirmed: { label: 'Buildings Insurance', submit: 'Record Insurance', documentRoles: ['INSURANCE', 'insurance'], documentLabel: 'Policy Schedule', documentRequired: false, fields: [text('insurer', 'Insurer'), date('fromDate', 'Cover From', false), { ...names('insuredNames', 'Insured'), required: false }], effect: 'The property is insured from exchange, as the lender requires.' },
  management_pack_requested: { label: 'Management Pack', submit: 'Request Management Pack', fields: [text('from', 'Managing Agent Or Landlord'), text('reference', 'Their Reference', false)], effect: 'Emails the managing agent for the pack, and chases until it arrives.' },
  close_matter: { label: 'Close File', submit: 'Close File', effect: 'The file is closed and kept until its destruction date.' },
  sdlt_not_required: { label: 'No SDLT Return Due', submit: 'Record No Return Due', fields: [text('reason', 'Reason')], effect: 'The registration application can go without an SDLT certificate.' },
  sdlt_submitted: { label: 'SDLT Return', submit: 'Record Return Filed', documentRoles: ['SDLT5', 'SDLT', 'sdlt'], documentLabel: 'SDLT Certificate (SDLT5)', documentRequired: true, fields: [{ ...text('reference', 'Return Reference (UTRN)'), pattern: '^(\\d{9}[A-Za-z]{2}|\\d{12})$', patternSays: '9 digits and 2 letters, or 12 digits in Wales.' }, money('amountPennies', 'Tax Filed', false), date('paidOn', 'Paid To HMRC On', false)], effect: 'The certificate is held for HM Land Registry.' },
  ap1_submitted: { label: 'Registration Application (AP1)', submit: 'Record Application Lodged', documentLabel: 'Application Receipt', fields: [text('reference', 'HM Land Registry Reference')], effect: 'Registration is applied for within the priority period.' },
  ap1_confirmed: { label: 'Registration', submit: 'Record Registration', documentRoles: ['title', 'TITLE', 'OFFICIAL_COPY'], documentLabel: 'New Official Copy', documentRequired: true, fields: [text('titleNumber', 'Title Number', false)], effect: 'The client is the registered owner.' },
  notice_of_assignment_served: { label: 'Notice Of Assignment', submit: 'Record Notice Served', documentRoles: ['NOTICE_OF_ASSIGNMENT', 'notice'], documentLabel: 'Notice As Served', fields: [text('servedOn', 'Served On'), text('reference', 'Reference', false)], checklist: [{ key: 'notice_of_charge', label: "Notice Of The Lender's Charge Served With It", lender: true }], effect: 'The landlord or managing agent has notice of the new owner.' },
  client_decision_recorded: { label: 'Client Decision', submit: 'Record Decision', documentLabel: 'Email Or Signed Instruction', party: { label: 'Confirmed By' }, effect: "The client's own decision, in their words." },
};

type Case = Pick<MatterState, 'transactionType' | 'deedJob' | 'title'> & Partial<Pick<MatterState, 'signing' | 'contractTerms' | 'readiness' | 'partyNames' | 'purchasePricePennies'>>;
/**
 * The same form as this case needs it. The list above is written for a purchase: on a sale the money comes in to us, a
 * remortgage has no keys, and a deed on its own is completed by dating it and lodged on its own form. Read by the screen,
 * the filled-in values and the check alike, so nobody is asked to tick what has not happened on their kind of case.
 */
export function contractFor(type: string, s: Case | null | undefined): CompletionContract | undefined {
  const c = COMPLETION_CONTRACTS[type as CommandType];
  if (!c || !s) return c;
  const side = profileOf(s.transactionType).side, job = deedJob(s.deedJob);
  const sale = side === 'seller';
  switch (type) {
    case 'completion_confirmed': {
      if (sale) return { ...c, checklist: [{ key: 'monies_in', label: "Completion Money Received From Buyer's Solicitor" }, { key: 'keys', label: 'Keys Released' }], effect: 'The mortgage is redeemed and the balance paid out from here.' };
      if (job) return { ...c, checklist: [...(job.deed ? [{ key: 'dated', label: `${asHeading(job.deed)} Signed And Dated` }] : []), ...(job.pays ? [{ key: 'paid', label: `Payment Received By ${asHeading(job.otherWord)}` }] : [])], effect: job.form ? 'The registration deadline runs from this date.' : 'The work is done. The file can be billed and closed.' };
      if (s.transactionType === 'remortgage') return { ...c, checklist: [{ key: 'advance', label: 'Mortgage Advance Received' }], effect: 'The old mortgage is redeemed and the new charge registered from here.' };
      if (side === 'owner') return { ...c, checklist: [{ key: 'dated', label: 'Transfer Signed And Dated' }], effect: 'The registration deadline runs from this date.' };
      return c;
    }
    case 'contracts_exchanged':
      // The deposit comes to the seller's side: where it goes next is the buyer's question.
      return sale ? { ...c, fields: c.fields?.filter((f) => f.key !== 'depositRoute'), checklist: [{ key: 'deposit_held', label: 'Deposit Received, Or Held To Our Order' }] } : c;
    case 'ap1_submitted': {
      const form = isUnregistered(s as MatterState) || s.deedJob === 'first_registration' ? 'FR1' : job?.form ?? 'AP1';
      return form === 'AP1' ? c : { ...c, label: form === 'FR1' ? 'First Registration Application (FR1)' : `Registration Application (${form.replace(' or ', ' Or ')})`, effect: 'The application is with HM Land Registry.' };
    }
    case 'contract_approved': {
      const off = s.contractTerms !== undefined && side === 'buyer' ? contractMismatches(s as MatterState) : [];
      return off.length ? { ...c, fields: [{ key: 'note', label: `How The ${off.map((m) => m.term).join(' And ')} ${off.length > 1 ? 'Were' : 'Was'} Settled`, kind: 'text', required: true }] } : c;
    }
    // Signed through the e-signing provider: there is no paper original to hold.
    case 'mortgage_deed_executed': case 'transfer_deed_executed': case 'deed_of_trust_executed': {
      const d = type === 'mortgage_deed_executed' ? 'mortgage_deed' : type === 'transfer_deed_executed' ? 'transfer' : 'deed_of_trust';
      return s.signing?.methods[d] === 'electronic' ? { ...c, checklist: c.checklist?.filter((x) => x.key !== 'original_held') } : c;
    }
    case 'order_completion_search': return c;
    case 'lender_consent_received': return s.transactionType === 'transfer_of_equity' ? c : { ...c, effect: "The lender's consent is on file." };
    default: return c;
  }
}
/** Every form, as this case needs it. */
export const contractsFor = (s: Case): Partial<Record<CommandType, CompletionContract>> => Object.fromEntries(Object.keys(COMPLETION_CONTRACTS).map((k) => [k, contractFor(k, s)!]));

/** A label inside a sentence: lowered, except names and initials ("HM Land Registry reference", "SDLT certificate (SDLT5)"). */
const NAMES = /^(Land|Registry|Registry's|Wales|England)$/;
const low = (x: string): string => x.split(' ').map((w) => (/^\(?[A-Z][a-z'-]*[),]*$/.test(w) && !NAMES.test(w) ? w.toLowerCase() : w)).join(' ');
export class CompletionError extends Error {
  status = 400;
  constructor(msg: string) {
    super(msg);
    this.name = 'CompletionError';
  }
}

/** Refuse a contracted command that lacks what its contract asks for. Lists everything missing. */
export function assertCompletion(type: string, cmd: Record<string, unknown>, shapes: readonly string[] = [], hasLender = false, state: Case | null = null): void {
  const c = contractFor(type, state);
  if (!c) return;
  const completion = (cmd.completion ?? {}) as Completion;
  const missing: string[] = [];
  const docId = (cmd.documentId as string | undefined) ?? completion.documentId ?? null;
  if (c.documentRequired && !docId) missing.push(low(c.documentLabel ?? 'the document'));
  for (const f of c.fields ?? []) {
    if (!f.required || (f.shape && !shapes.includes(f.shape))) continue;
    const v = cmd[f.key];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (empty) missing.push(low(f.label));
  }
  for (const item of c.checklist ?? []) if ((!item.shape || shapes.includes(item.shape)) && (!item.lender || hasLender) && !completion.checklist?.[item.key]) missing.push(`confirm: ${low(item.label)}`);
  if (c.party && (!completion.party?.who?.trim() || !completion.party?.channel?.trim())) missing.push('who confirmed and how');
  if (missing.length) throw new CompletionError(`Still needed: ${missing.join(', ')}.`);
}
