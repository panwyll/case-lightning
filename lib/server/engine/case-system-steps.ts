/**
 * The steps a firm's own case system (InTouch, Clio, Actionstep, LEAP) has tasks for, and what each means here
 * (docs/spec/case-systems.md). One list for both directions: a step done in CONVEYi ticks the firm's task, and a task
 * ticked there shows on the case. Pure data and pure functions.
 *
 * Every step the Tasks list can ask for (due.ts) belongs to one of these or to NOT_IN_CASE_SYSTEMS, by test
 * (tests/unit/integrations/case-system-steps.test.ts), so a new step cannot be added without deciding where it maps.
 */
import type { MatterState } from './types';
import { isResolved, openWaits } from './types';

export interface CaseSystemStep {
  key: string;
  label: string;
  /** Where it sits in a transaction: the mapping screen groups by this. */
  phase: 'Instruction' | 'Searches And Title' | 'Contract' | 'Exchange' | 'Before Completion' | 'Completion' | 'After Completion';
  /** The events that mean this step is done. */
  events: string[];
  /** Mark Complete steps that mean the same. */
  manual?: string[];
  /** A task name that reads as this step, in a firm's own words. */
  words: RegExp;
  /** Words that mean a different step ("search results" is not "order searches"). */
  not?: RegExp;
  /** The Tasks rows (due.ts keys, before any colon) this step is. A tick there shows on the row. */
  due?: string[];
  /** The reviews (decision kinds) this step is. */
  decisions?: string[];
  /** The drafted requests this step is (their template or kind). A tick there shows on the draft, so it is not sent twice: a step already done there needs no asking either. */
  requests?: string[];
  /** What the case waits for (wait keys, or key:subject) that a tick says is in. */
  waits?: string[];
  /** Nothing is ticked in the case system until this holds: one task for all the searches waits for the last of them. */
  whole?: (s: MatterState) => boolean;
}

const SEARCH = /\bsearch(es)?\b/i;
const everySearch = (ok: (st: string) => boolean) => (s: MatterState) => s.requiredSearches.every((t) => !!s.searches[t] && ok(s.searches[t]!.status));
/** A task for asking: "Request redemption statement" is not the statement being in. One that also says it came back is. */
const ASKING = /^(?!.*\b(sign(ed)?|receiv\w*|return\w*|back|in)\b).*\b(send|sent|issued?|request(ed)?|ask(ed)?|chase[d]?)\b/i;
const SPECIAL = /\b(os1|os2|k15|k16|bankruptcy|priority|land charges?|pre[- ]?completion)\b/i;

export const CASE_SYSTEM_STEPS: CaseSystemStep[] = [
  // ── Instruction ──
  { key: 'client_care_sent', label: 'Client Care Letter Sent', phase: 'Instruction', events: ['client_update_sent:terms_request'], words: /\b(send|sent|issued?)\b.*\b(client care|terms of (business|engagement)|engagement letter|retainer)\b|\b(client care|terms of (business|engagement)|engagement letter|retainer)\b.*\b(send|sent|issued?)\b/i, not: /\b(signed|return\w*|receiv\w*|back)\b/i, due: ['client_terms'] },
  { key: 'client_care', requests: ['terms_request'], label: 'Client Care Letter Signed', phase: 'Instruction', events: ['terms_agreed'], words: /\b(client care|terms of (business|engagement)|engagement letter|retainer)\b/i, not: ASKING, waits: ['terms'] },
  { key: 'id_check_requested', label: 'ID And AML Check Requested', phase: 'Instruction', events: ['id_check_requested'], words: /\b(send|sent|request(ed)?|ask(ed)?)\b.*\b(id|identity|aml|kyc)|\b(id|identity|aml|kyc)\b.*\b(send|sent|request(ed)?|ask(ed)?)\b/i, not: /\b(signed|return\w*|receiv\w*|back)\b/i, requests: ['id_check_request'] },
  { key: 'id_check', requests: ['id_check_request'], label: 'ID And AML Check Done', phase: 'Instruction', events: ['id_check_cleared', 'id_check_reviewed'], manual: ['id_check'], words: /\b(id|identity|aml|kyc|anti[- ]money)\b/i, not: /\bsource of (funds|wealth)\b|^(?!.*\b(receiv\w*|back)\b).*\b(send|sent|request(ed)?)\b/i, decisions: ['id_check'], waits: ['id_check'],
    whole: (s) => isResolved(s.idCheck.status) && Object.values(s.partyChecks).every((p) => isResolved(p.status)) },
  { key: 'source_of_funds_requested', label: 'Source Of Funds Requested', phase: 'Instruction', events: ['proof_of_funds_requested'], words: /\b(send|sent|request(ed)?|ask(ed)?)\b.*\b(source of (funds|wealth)|proof of funds|sof)|\b(source of (funds|wealth)|proof of funds|sof)\b.*\b(send|sent|request(ed)?|ask(ed)?)\b/i, not: /\b(signed|return\w*|receiv\w*|back)\b/i, due: ['proof_of_funds_request'], requests: ['proof_of_funds_request'] },
  { key: 'source_of_funds', requests: ['proof_of_funds_request'], label: 'Source Of Funds Signed Off', phase: 'Instruction', events: ['proof_of_funds_reviewed'], manual: ['proof_of_funds'], words: /\b(source of (funds|wealth)|proof of funds|sof)\b/i, not: ASKING, due: ['proof_of_funds_request', 'proof_of_funds_followup'], decisions: ['proof_of_funds'], waits: ['proof_of_funds'], whole: (s) => s.proofOfFunds.status === 'reviewed' || !!s.manualSteps?.proof_of_funds },
  { key: 'property_forms_requested', label: 'Property Forms Sent To Client', phase: 'Instruction', events: ['property_forms_requested', 'client_update_sent:property_forms_request'], words: /\b(send|sent|request(ed)?|ask(ed)?)\b.*\b(ta ?6|ta ?7|ta ?10|property information|fittings and contents|protocol forms)|\b(ta ?6|ta ?7|ta ?10|property information|fittings and contents|protocol forms)\b.*\b(send|sent|request(ed)?|ask(ed)?)\b/i, not: /\b(receiv\w*|return\w*|back|buyer\S*)\b/i, requests: ['property_forms_request'] },
  { key: 'property_forms', requests: ['property_forms_request'], label: 'Property Forms Received', phase: 'Instruction', events: ['property_forms_received'], manual: ['property_forms'], words: /\b(ta ?6|ta ?7|ta ?10|property information|fittings and contents|protocol forms)\b/i, not: ASKING, waits: ['property_forms'] },
  // ── Searches and title ──
  { key: 'official_copies', label: 'Official Copies Obtained', phase: 'Searches And Title', events: ['title_extracted'], words: /\b(official cop(y|ies)|oce|title register|title plan)\b.*\b(order|obtain|download|request|receiv)|\b(order|obtain|download|request)\w*\b.*\b(official cop(y|ies)|oce|title register|title plan)\b|^official copies$/i, due: ['official_copies'] },
  { key: 'searches_ordered', label: 'Searches Ordered', phase: 'Searches And Title', events: ['search_ordered'], words: /\bsearch(es)?\b.*\b(order|appl|submit|request)|\b(order|appl)\w*\b.*\bsearch/i, not: SPECIAL, due: ['searches'], whole: everySearch(() => true) },
  { key: 'searches_back', label: 'Search Results Checked', phase: 'Searches And Title', events: ['search_cleared', 'search_reviewed'], manual: ['search'], words: /\bsearch(es)?\b.*\b(result|received|back|review)|\b(review|receiv)\w*\b.*\bsearch/i, not: SPECIAL, decisions: ['search'], waits: ['search'], whole: everySearch((st) => isResolved(st)) },
  { key: 'title', label: 'Title Checked', phase: 'Searches And Title', events: ['title_cleared', 'title_reviewed'], manual: ['title'], words: /\b(title|official cop(y|ies)|register)\b.*\b(check|review|investigat)|\b(review|investigat|check)\w*\b.*\btitle\b/i, decisions: ['title'] },
  { key: 'management_pack_requested', label: 'Management Pack Requested', phase: 'Searches And Title', events: ['management_pack_requested'], words: /\b(request|order|ask)\w*\b.*\b(management (pack|information)|lpe ?1|leasehold (pack|information))\b/i, due: ['management_pack_sale'], requests: ['request_management_pack'] },
  { key: 'management_pack', requests: ['request_management_pack'], label: 'Management Pack Received', phase: 'Searches And Title', events: ['management_pack_received', 'management_pack_reviewed'], manual: ['management_pack'], words: /\b(management (pack|information)|lpe ?1|leasehold (pack|information|enquir\w*))\b/i, not: /^(?!.*\b(receiv\w*|back|in)\b).*\b(send|sent|request|order|ask)\w*\b/i, decisions: ['management_pack'], waits: ['management_pack'] },
  { key: 'survey', label: 'Survey Received', phase: 'Searches And Title', events: ['survey_received'], words: /\b(survey|home ?buyers? report)\b/i, waits: ['survey'] },
  // ── Contract ──
  { key: 'contract_requested', label: 'Contract Pack Requested', phase: 'Contract', events: ['contract_pack_requested'], words: /\b(request|ask|chase)\w*\b.*\b(contract (pack|papers|documents?)|draft contract)\b/i, requests: ['request_contract_pack'] },
  { key: 'contract_received', requests: ['request_contract_pack'], label: 'Contract Pack Received', phase: 'Contract', events: ['contract_filed'], words: /\b(contract (pack|papers|documents?)|draft contract)\b.*\breceiv|\breceiv\w*\b.*\b(contract (pack|papers|documents?)|draft contract)\b/i, waits: ['contract_pack'] },
  { key: 'contract_pack', label: 'Contract Pack Sent', phase: 'Contract', events: ['contract_pack_sent'], manual: ['contract_pack'], words: /\bcontract (pack|papers)\b|\bdraft contract\b.*\b(sent|issue)|\b(send|issue)\w*\b.*\bdraft contract\b/i, not: /\breceiv|\brequest/i, due: ['contract_pack'] },
  { key: 'draft_contract', label: 'Draft Contract Prepared', phase: 'Contract', events: ['paper_prepared:sale_contract'], words: /\b(draft|prepare)\w*\b.*\bcontract\b/i, not: /\breceiv|\bsen[dt]|\bissue|\bpack\b|\bapprov|\breport/i, due: ['draft_contract'] },
  { key: 'enquiries_raised', label: 'Enquiries Raised', phase: 'Contract', events: ['enquiry_raised'], words: /\benquir(y|ies)\b.*\b(raise|sent|issue)|\b(raise|sent)\w*\b.*\benquir/i, not: /\brepl|\banswer/i },
  { key: 'enquiries_answered', label: 'Enquiries Answered', phase: 'Contract', events: ['enquiry_reply_cleared', 'enquiry_reply_reviewed', 'enquiry_withdrawn'], manual: ['enquiries', 'enquiry'], words: /\benquir(y|ies)\b.*\b(repl|answer|satisf|resolv)|\b(repl|answer)\w*\b.*\benquir/i, not: /\bbuyer/i, decisions: ['enquiry'], waits: ['enquiry'],
    whole: (s) => Object.values(s.enquiries).length > 0 && Object.values(s.enquiries).every((q) => isResolved(q.status)) },
  { key: 'enquiry_replies_sent', label: "Replies Sent To Buyer's Enquiries", phase: 'Contract', events: ['enquiry_replies_sent'], words: /\b(repl|answer|respond)\w*\b.*\bbuyer\S*\b.*\benquir|\bbuyer\S*\b.*\benquir\w*\b.*\b(repl|answer|respond)/i, due: ['buyer_enquiries'], whole: (s) => Object.values(s.inboundEnquiries ?? {}).every((q) => !!q.repliedAt) },
  { key: 'mortgage_offer', label: 'Mortgage Offer Received', phase: 'Contract', events: ['mortgage_offer_cleared', 'mortgage_condition_reviewed'], manual: ['mortgage'], words: /\bmortgage offer\b|\boffer of (loan|advance)\b/i, decisions: ['mortgage'], waits: ['mortgage_offer'] },
  { key: 'contract_approved', label: 'Contract Approved', phase: 'Contract', events: ['contract_approved'], manual: ['contract_approved'], words: /\b(approve|agree)\w*\b.*\bcontract\b|\bcontract\b.*\b(approve|agree)/i, due: ['contract_approve', 'contract_approved_sale'], decisions: ['contract'] },
  { key: 'report_on_title', label: 'Report On Title Sent', phase: 'Contract', events: ['report_on_title_sent'], manual: ['report_on_title'], words: /\breport on title\b|\btitle report\b|\breport\b.*\bclient\b/i, due: ['report_on_title_send', 'report_on_title_redraft'], decisions: ['report_on_title'] },
  { key: 'contract_signed', label: 'Contract Signed And Held', phase: 'Contract', events: ['signed_contract_held'], words: /\bcontract\b.*\bsign|\bsign(ed)?\b.*\bcontract\b/i, not: /\bsend|\bsent\b/i, due: ['signed_deed:contract'], waits: ['signed_documents'] },
  { key: 'mortgage_deed', label: 'Mortgage Deed Signed', phase: 'Contract', events: ['mortgage_deed_executed'], words: /\b(mortgage|charge) deed\b/i, due: ['signed_deed:mortgage_deed', 'lender_instructions'], waits: ['signed_documents'] },
  { key: 'transfer_signed', label: 'Transfer (TR1) Signed', phase: 'Contract', events: ['transfer_deed_executed'], words: /\b(tr1|tp1|transfer( deed)?)\b.*\bsign|\bsign\w*\b.*\b(tr1|tp1|transfer)\b/i, due: ['signed_deed:transfer'], waits: ['signed_documents'] },
  { key: 'trust_deed', label: 'Declaration Of Trust Signed', phase: 'Contract', events: ['deed_of_trust_executed'], words: /\b(declaration|deed) of trust\b|\btrust deed\b/i, due: ['trust_deed', 'signed_deed:deed_of_trust'] },
  // ── Exchange ──
  { key: 'deposit', label: 'Deposit Received', phase: 'Exchange', events: ['deposit_received'], manual: ['deposit'], words: /\bdeposit\b/i, not: /\b(pay|paid|send|sent)\b/i, due: ['deposit_in', 'deposit_again'], waits: ['deposit'] },
  { key: 'exchange_authority', label: 'Authority To Exchange Given', phase: 'Exchange', events: ['client_decision_recorded'], words: /\b(authority|instructions?|permission)\b.*\bexchange/i, waits: ['client_decision:exchange_authority'], whole: (s) => s.clientDecisions?.exchange_authority?.decision === 'authorised' },
  { key: 'exchanged', label: 'Contracts Exchanged', phase: 'Exchange', events: ['contracts_exchanged'], words: /\bexchang(e|ed)\b/i, not: /\b(ready|authority|instructions?|permission|prior|before|post|after|pre)\b/i, due: ['exchange', 'auction_result'] },
  { key: 'signed_contract_sent', label: 'Signed Contract Sent', phase: 'Exchange', events: ['signed_contract_sent'], words: /\b(send|sent|post)\w*\b.*\b(signed|our|part) contract\b|\b(signed|our|part) contract\b.*\b(send|sent|post)/i, due: ['signed_contract_out'] },
  // ── Before completion ──
  { key: 'draft_transfer', label: 'Draft Transfer (TR1) Sent', phase: 'Before Completion', events: ['draft_transfer_sent'], words: /\bdraft (tr1|tp1|transfer)\b|\b(tr1|tp1|transfer)\b.*\b(draft|sent)\b/i, not: /\bapprov|\bdated\b/i, due: ['draft_transfer'] },
  { key: 'transfer_approved', label: 'Draft Transfer (TR1) Approved', phase: 'Before Completion', events: ['draft_transfer_approved'], words: /\b(approve)\w*\b.*\b(tr1|tp1|transfer)\b|\b(tr1|tp1|transfer)\b.*\bapprov/i, due: ['transfer_approve'] },
  { key: 'completion_information', label: 'Completion Information (TA13) Received', phase: 'Before Completion', events: ['completion_information_received'], words: /\b(ta ?13|completion information|requisitions on title|oce?rt)\b/i, not: /\b(repl|sent|send)\w*\b/i, waits: ['completion_information'] },
  { key: 'completion_information_sent', label: 'Completion Information (TA13) Sent', phase: 'Before Completion', events: ['completion_information_replied'], words: /\b(ta ?13|completion information|requisitions on title)\b.*\b(repl|sent|send)|\b(repl|send)\w*\b.*\b(ta ?13|completion information|requisitions on title)\b/i, due: ['completion_information_reply'] },
  { key: 'undertaking', label: 'Undertaking To Redeem Given', phase: 'Before Completion', events: ['undertaking_given'], words: /\bundertaking\b/i, not: /\bdischarg/i, due: ['undertaking'] },
  { key: 'redemption_requested', label: 'Redemption Figure Requested', phase: 'Before Completion', events: ['redemption_statement_requested'], words: /\b(request|ask|order|obtain)\w*\b.*\bredemption\b/i, not: /\b(receiv\w*|back)\b/i, requests: ['request_redemption_statement'] },
  { key: 'redemption_figure', requests: ['request_redemption_statement'], label: 'Redemption Figure Received', phase: 'Before Completion', events: ['redemption_statement_received', 'charge_statement_received'], manual: ['redemption'], words: /\bredemption (figure|statement)s?\b/i, not: ASKING, due: ['charge_statement'], waits: ['redemption'] },
  { key: 'insurance', label: 'Buildings Insurance Confirmed', phase: 'Before Completion', events: ['buildings_insurance_confirmed'], words: /\b(buildings?|home|property) insurance\b/i, due: ['block_insurance'], waits: ['insurance'] },
  { key: 'bankruptcy_search', label: 'Bankruptcy Search (K16) Ordered', phase: 'Before Completion', events: ['completion_search_ordered:k16', 'registry_order_placed:k16'], words: /\b(k16|bankruptcy)\b/i, not: /\b(result|back|receiv\w*|clear)\b/i, due: ['bankruptcy_search'] },
  { key: 'bankruptcy_result', label: 'Bankruptcy Search (K16) Result', phase: 'Before Completion', events: ['bankruptcy_search_clear', 'bankruptcy_search_entry_found'], words: /\b(k16|bankruptcy)\b.*\b(result|back|receiv|clear)/i, due: ['bankruptcy_search_result'] },
  { key: 'priority_search', label: 'Priority Search (OS1) Ordered', phase: 'Before Completion', events: ['completion_search_ordered:os1', 'registry_order_placed:os1'], words: /\b(os1|os2|k15|priority search|pre[- ]?completion search(es)?|land charges? search)\b/i, not: /\b(result|back|receiv\w*)\b/i, due: ['priority_search'] },
  { key: 'priority_result', label: 'Priority Search (OS1) Result', phase: 'Before Completion', events: ['priority_search_made'], words: /\b(os1|os2|k15|priority search|pre[- ]?completion search(es)?)\b.*\b(result|back|receiv)/i, due: ['priority_search_result'] },
  { key: 'certificate_of_title', label: 'Certificate Of Title Submitted', phase: 'Before Completion', events: ['certificate_of_title_sent'], words: /\b(certificate of title|cot\b|request (the )?(mortgage )?(advance|funds from lender)|(draw ?down|mortgage advance)\b.*\brequest)/i, due: ['certificate_of_title'] },
  { key: 'completion_statement', label: 'Completion Statement Sent', phase: 'Before Completion', events: ['completion_statement_generated'], words: /\bcompletion statement\b|\bstatement of account\b/i, due: ['completion_statement'] },
  { key: 'client_funds_requested', label: 'Balance Requested From Client', phase: 'Before Completion', events: ['funds_requested'], words: /\b(request|ask)\w*\b.*\b(balance|completion (funds|mon(ey|ies)))\b/i, due: ['funds_request', 'shortfall_request'] },
  // ── Completion ──
  { key: 'funds_in', label: 'Completion Money Received', phase: 'Completion', events: ['funds_received'], words: /\b(completion (funds|mon(ey|ies))|balance|mortgage (advance|funds))\b.*\b(receiv|in\b)|\breceiv\w*\b.*\b(completion (funds|mon(ey|ies))|balance|mortgage (advance|funds))\b/i, due: ['completion_monies', 'consideration'], waits: ['funds'], whole: (s) => !!s.completion.fundsReceivedAt },
  { key: 'completion_payment', label: 'Completion Money Sent', phase: 'Completion', events: ['completion_payment_sent'], words: /\b(send|sent|pay|paid|chaps|transfer)\w*\b.*\bcompletion (funds|mon(ey|ies))\b|\bcompletion (funds|mon(ey|ies))\b.*\b(sent|paid|chaps)\b/i, not: /\breceiv|\brequest/i, due: ['completion_payment', 'completion_payment_sent'] },
  { key: 'completed', label: 'Completed', phase: 'Completion', events: ['completion_confirmed'], words: /\bcomplet(ed|ion)\b|^\s*complete\s*$/i, not: /\b(information|statement|date|ta ?13|funds|mon(ey|ies)|post|pre|after|before|prior|search(es)?|registration|registry)\b/i, due: ['completion'] },
  { key: 'redeemed', label: 'Mortgage Redeemed', phase: 'Completion', events: ['mortgage_redeemed', 'charge_redeemed'], words: /\b(redeem(ed)?|pay off|paid off)\b.*\bmortgage\b|\bmortgage\b.*\b(redeem(ed)?|paid off)\b/i, due: ['redemption_payment', 'mortgage_redeemed', 'charge_redeemed'] },
  { key: 'transfer_sent', label: 'Dated Transfer (TR1) Sent', phase: 'Completion', events: ['transfer_sent'], words: /\b(send|sent|post)\w*\b.*\b(dated|completed|signed) (tr1|tp1|transfer)\b|\bdated (tr1|tp1|transfer)\b/i, due: ['transfer_out'] },
  { key: 'agent_paid', label: "Estate Agent's Commission Paid", phase: 'Completion', events: ['payment_authorised:estate_agent'], words: /\bagents?\S*\b.*\b(fee|commission|account|invoice)|\bcommission\b/i, due: ['agent_commission'] },
  { key: 'balance_sent', label: 'Sale Proceeds Sent To Client', phase: 'Completion', events: ['payment_authorised:client'], words: /\b(proceeds|balance)\b.*\bclient\b|\bproceeds of sale\b/i, not: /\brequest/i, due: ['balance_to_client'] },
  { key: 'final_bill', label: 'Final Bill Sent', phase: 'Completion', events: ['final_bill_delivered'], words: /\b(final )?(bill|invoice)\b/i, not: /\bagent/i, due: ['final_bill', 'abortive_bill'] },
  // ── After completion ──
  { key: 'sdlt', label: 'SDLT Return Filed', phase: 'After Completion', events: ['sdlt_submitted', 'sdlt_not_required'], words: /\b(sdlt ?5?|stamp duty|ltt|land transaction (tax|return))\b/i, not: /\b(pay|paid|payment)\b/i, due: ['sdlt'] },
  { key: 'sdlt_paid', label: 'Stamp Duty Paid', phase: 'After Completion', events: ['payment_authorised:hmrc'], words: /\b(pay|paid|payment)\b.*\b(sdlt|stamp duty|ltt)\b|\b(sdlt|stamp duty|ltt)\b.*\b(pay|paid|payment)\b/i, due: ['sdlt_payment'] },
  { key: 'discharge', label: 'Discharge (DS1) Received', phase: 'After Completion', events: ['discharge_confirmed', 'charge_discharged', 'seller_discharge_received'], words: /\b(e-?ds1|ds1|ds3|discharge)\b/i, due: ['undertaking_discharge'], waits: ['discharge', 'seller_discharge'] },
  { key: 'transfer_received', label: 'Dated Transfer (TR1) Received', phase: 'After Completion', events: ['completed_transfer_received'], words: /\b(dated|completed) (tr1|tp1|transfer)\b.*\breceiv|\breceiv\w*\b.*\b(tr1|tp1|transfer)\b/i, waits: ['transfer_deed'] },
  { key: 'lender_consent', label: "Lender's Consent Received", phase: 'Before Completion', events: ['lender_consent_received'], words: /\b(lender|mortgagee)\S*\b.*\bconsent\b|\bconsent\b.*\b(lender|mortgagee)\b/i, not: ASKING, waits: ['lender_consent'] },
  { key: 'notice_of_transfer', label: 'Notice Of Transfer Served', phase: 'After Completion', events: ['notice_of_assignment_served'], words: /\bnotices? of (transfer|assignment|charge)\b|\bserve\w* notices?\b/i, due: ['notice_of_assignment'] },
  { key: 'registration_submitted', label: 'Land Registry Application Submitted', phase: 'After Completion', events: ['ap1_submitted'], words: /\b(ap1|fr1|land registry|registration)\b/i, not: /\b(complete|completed|confirm\w*|official cop(y|ies)|requisition)\b/i, due: ['ap1'] },
  { key: 'registration_done', label: 'Registration Completed', phase: 'After Completion', events: ['ap1_confirmed'], words: /\b(registration|land registry)\b.*\b(complete|confirm)|\btitle updated\b|\bregistered title\b/i, due: ['register_check'], waits: ['registration'] },
  { key: 'file_closed', label: 'File Closed', phase: 'After Completion', events: ['matter_closed'], words: /\b(clos(e|ed|ing)|archiv\w*)\b.*\b(file|matter|case)\b|\b(file|matter|case)\b.*\b(clos(e|ed|ing)|archiv\w*)\b/i, due: ['close_file'] },
];

/** Tasks rows that are CONVEYi's own, with nothing for a firm's case system to tick: each with why. */
export const NOT_IN_CASE_SYSTEMS: Record<string, string> = {
  confirm_placement: 'where a case taken on part-way is', resend: 'a message held back here', death_close: 'an event', lender_submission: 'an answer to the lender', advance_return: 'a delayed completion',
  lender_panel: 'kept in the Lender Directory', lender_chase: 'a reminder to the lender', refund: 'money owed back', funds_cleared: 'the bank clearing a receipt', held_money: 'money still held', destroy_records: 'years later', tax_questions: 'questions for the return', sdlt_facts: 'answers for the return', cgt_facts: 'answers for the client',
  longstop_date: 'new builds only', completion_notice: 'new builds only', requisition_extend: 'only when Land Registry asks', deposit_payment: 'authorised with the exchange', arrived: 'a tick there, asking for its paper here',
};

const named = (type: string, p: Record<string, unknown>): string[] => [type, `${type}:${String(p.search ?? p.kind ?? p.payeeKind ?? '')}`, `${type}:${String(p.template ?? '')}`];

/** The step an event (or a step marked complete by hand) finishes, if any. */
export function stepOf(type: string, payload: Record<string, unknown> = {}): CaseSystemStep | null {
  if (type === 'step_completed_manually') {
    const step = String(payload.step ?? '').split(':')[0];
    return CASE_SYSTEM_STEPS.find((t) => t.manual?.includes(step)) ?? null;
  }
  const names = named(type, payload);
  return CASE_SYSTEM_STEPS.find((t) => t.events.some((e) => names.includes(e))) ?? null;
}

/** Every event type that can finish a step. */
export const TASK_EVENT_TYPES = [...new Set([...CASE_SYSTEM_STEPS.flatMap((t) => t.events.map((e) => e.split(':')[0])), 'step_completed_manually'])];

// ───────────── a task ticked there, shown here ─────────────

/** The source of a tick that is a paper landing on the case (papers.ts), not a task ticked elsewhere. */
export const FILED = 'file';
export interface CaseTick { taskId: string; task: string; step: string | null; source: string; at: string }

const rowMatches = (due: string, key: string) => key === due || key.startsWith(`${due}:`);
/** The tick for a Tasks row, if the firm has ticked that step in its case system. */
export function tickForRow(s: MatterState, row: { due?: string; decision?: string; request?: string }): CaseTick | null {
  for (const t of Object.values(s.caseTicks ?? {})) {
    const step = t.step ? CASE_SYSTEM_STEPS.find((x) => x.key === t.step) : null;
    if (!step) continue;
    if (row.due && step.due?.some((d) => rowMatches(d, row.due!))) return t;
    if (row.decision && step.decisions?.includes(row.decision)) return t;
    if (row.request && step.requests?.includes(row.request)) return t;
  }
  return null;
}

/** What a drafted request asks for, by its template or kind. */
export const requestOf = (s: MatterState, decisionEventId: string): string | undefined => { const d = (s.proposals[decisionEventId] ?? Object.values(s.proposals).find((p) => p.eventId === decisionEventId))?.detail as { template?: string; kind?: string } | undefined; return d?.template ?? d?.kind; };

/** What the case still waits for that the firm has ticked as in: its paper is filed or the step recorded here, and nobody is chased for it. */
export function tickedWaits(s: MatterState): Array<{ key: string; subject: string; tick: CaseTick }> {
  const ticks = Object.values(s.caseTicks ?? {});
  if (!ticks.length) return [];
  const out: Array<{ key: string; subject: string; tick: CaseTick }> = [];
  for (const w of openWaits(s)) {
    const tick = ticks.find((t) => {
      const step = t.step ? CASE_SYSTEM_STEPS.find((x) => x.key === t.step) : null;
      // Asked for again since the tick (a fresh offer, a second round of enquiries): the tick was for the last one.
      if (!step?.waits?.some((k) => k === w.key || k === `${w.key}:${w.subject}`)) return false;
      return t.at >= w.openedAt || !s.waits.some((x) => x.key === w.key && x.subject === w.subject && !!x.closedAt);
    });
    // Several signed papers, one wait: only the paper that is ticked, which has its own row (signed_deed).
    if (tick && w.key !== 'signed_documents') out.push({ key: w.key, subject: w.subject, tick });
  }
  return out;
}
