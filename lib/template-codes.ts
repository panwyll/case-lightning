/**
 * A short, fixed ID code for every built-in email and document template, so a template can be named exactly: in the
 * flowchart's tooltips, in Email Templates and Doc Packs, and when a firm asks for a change ("change UPD-07-SAL").
 *
 *   UPD  an update to the client          CHS  a chaser
 *   ACK  an acknowledgement               NTC  a notice or request to another party
 *   DOC  a Word document
 *
 * The number belongs to the template; a version for another kind of case adds -SAL (sale), -REM (remortgage), -DED (a deed or registration on its own) or -TOE
 * (transfer of equity). Codes never change once given, and never move to another template: a new template takes the
 * next free number in its group. tests/unit/template-codes.test.ts fails when a template has no code or a code repeats.
 */
export const EMAIL_TEMPLATE_CODES: Record<string, string> = {
  access_conditions: 'UPD-01',
  balance_request: 'UPD-02',
  balance_request__remortgage: 'UPD-02-REM',
  buildings_insurance_request: 'UPD-03',
  buildings_insurance_request__remortgage: 'UPD-03-REM',
  buildings_insurance_request__transfer: 'UPD-03-TOE',
  chase_update: 'UPD-04',
  completed: 'UPD-05',
  completed__sale: 'UPD-05-SAL',
  completed__remortgage: 'UPD-05-REM',
  completed__transfer: 'UPD-05-TOE',
  completed__deed: 'UPD-05-DED',
  completion_statement: 'UPD-06',
  completion_statement__sale: 'UPD-06-SAL',
  completion_statement__remortgage: 'UPD-06-REM',
  completion_statement__transfer: 'UPD-06-TOE',
  completion_statement__deed: 'UPD-06-DED',
  confirm_with_client: 'UPD-07',
  client_asked: 'UPD-39',
  deposit_request: 'UPD-08',
  email_reply: 'UPD-09',
  enquiries_raised: 'UPD-10',
  enquiries_raised__sale: 'UPD-10-SAL',
  enquiries_raised__remortgage: 'UPD-10-REM',
  enquiries_raised__transfer: 'UPD-10-TOE',
  exchange_authority_request: 'UPD-11',
  exchange_authority_request__sale: 'UPD-11-SAL',
  exchanged: 'UPD-12',
  exchanged__sale: 'UPD-12-SAL',
  file_copy: 'UPD-13',
  file_password: 'UPD-14',
  id_check_request: 'UPD-15',
  id_check_request_party: 'UPD-34',
  mortgage_change_query: 'UPD-16',
  mortgage_offer_checked: 'UPD-17',
  mortgage_offer_checked__remortgage: 'UPD-17-REM',
  mortgage_status_client: 'UPD-18',
  ownership_basis_request: 'UPD-19',
  ownership_basis_request__transfer: 'UPD-19-TOE',
  progress_update: 'UPD-20',
  proof_of_funds_request: 'UPD-21',
  proof_of_funds_request_again: 'UPD-22',
  tax_questions_request: 'UPD-35',
  tax_questions_request_cgt: 'UPD-36',
  terms_request: 'UPD-37',
  final_bill: 'UPD-38',
  property_forms_request: 'UPD-23',
  qa_routed_to_human: 'UPD-24',
  registration_complete: 'UPD-25',
  registration_complete__remortgage: 'UPD-25-REM',
  registration_complete__transfer: 'UPD-25-TOE',
  registration_complete__deed: 'UPD-25-DED',
  report_on_title_sent: 'UPD-26',
  request_survey_report: 'UPD-27',
  search_back_all_clear: 'UPD-28',
  search_back_under_review: 'UPD-29',
  searches_all_back: 'UPD-30',
  searches_all_back__remortgage: 'UPD-30-REM',
  searches_ordered: 'UPD-31',
  signing_pack: 'UPD-32',
  survey_advice: 'UPD-33',
  chase_buildings_insurance: 'CHS-01',
  chase_client_funds: 'CHS-02',
  chase_client_funds__remortgage: 'CHS-02-REM',
  chase_completion_funds: 'CHS-03',
  chase_contract_pack: 'CHS-04',
  chase_deposit: 'CHS-05',
  chase_discharge: 'CHS-06',
  chase_enquiry_reply: 'CHS-07',
  chase_enquiry_client: 'CHS-07-CLI',
  chase_enquiry_lender: 'CHS-07-LEN',
  chase_exchange_authority: 'CHS-08',
  chase_exchange_authority__sale: 'CHS-08-SAL',
  chase_hmlr_registration: 'CHS-09',
  chase_id_documents: 'CHS-10',
  chase_id_documents_party: 'CHS-10-PTY',
  chase_lender_consent: 'CHS-11',
  chase_management_pack: 'CHS-12',
  chase_management_pack__sale: 'CHS-12-SAL',
  chase_mortgage_offer: 'CHS-13',
  chase_mortgage_offer_broker: 'CHS-13-PTY',
  chase_mortgage_offer__transfer: 'CHS-13-TOE',
  chase_mortgage_offer__remortgage: 'CHS-13-REM',
  chase_ownership_basis: 'CHS-14',
  chase_ownership_basis__transfer: 'CHS-14-TOE',
  chase_proof_of_funds: 'CHS-15',
  chase_tax_answers: 'CHS-24',
  chase_terms: 'CHS-25',
  chase_property_forms: 'CHS-16',
  chase_redemption_statement: 'CHS-17',
  chase_retention_release: 'CHS-18',
  chase_search_provider: 'CHS-19',
  chase_seller_discharge: 'CHS-20',
  chase_signed_documents: 'CHS-21',
  chase_signed_transfer: 'CHS-22',
  chase_completion_information: 'CHS-26',
  chase_survey: 'CHS-23',
  chase_isa_funds: 'CHS-27',
  ack_client: 'ACK-01',
  ack_counterparty: 'ACK-02',
  chase_update_agent: 'NTC-01',
  completed_agent: 'NTC-02',
  confirm_offer_status: 'NTC-03',
  enquiries_to_seller_solicitor: 'NTC-04',
  exchanged_agent: 'NTC-05',
  request_contract_pack: 'NTC-06',
  request_discharge: 'NTC-07',
  request_lender_consent: 'NTC-08',
  request_lender_consent__transfer: 'NTC-08-TOE',
  request_lender_consent__deed: 'NTC-08-DED',
  request_management_pack: 'NTC-09',
  request_management_pack__sale: 'NTC-09-SAL',
  undertaking_discharged: 'NTC-12',
  request_redemption_statement: 'NTC-10',
  request_redemption_statement__remortgage: 'NTC-10-REM',
  request_signed_transfer: 'NTC-11',
  request_completion_information: 'NTC-13',
  draft_transfer: 'NTC-14',
  send_contract_pack: 'NTC-15',
};

export const DOC_TEMPLATE_CODES: Record<string, string> = {
  'Client care letter': 'DOC-01',
  'Completion letter': 'DOC-02',
  'Completion letter (sale)': 'DOC-02-SAL',
  'Completion letter (remortgage)': 'DOC-02-REM',
  'Completion letter (transfer of equity)': 'DOC-02-TOE',
  'Completion statement': 'DOC-03',
  'Completion statement (sale)': 'DOC-03-SAL',
  'Completion statement (remortgage)': 'DOC-03-REM',
  'Contract pack covering letter': 'DOC-04',
  'Deposit request letter': 'DOC-05',
  'Exchange confirmation letter': 'DOC-06',
  'Exchange confirmation letter (sale)': 'DOC-06-SAL',
  'Lender consent request': 'DOC-07',
  'Property forms letter': 'DOC-08',
  'Redemption statement request': 'DOC-09',
  'Replies to enquiries covering letter': 'DOC-10',
  'Report on title': 'DOC-11',
  'Signing pack covering letter': 'DOC-12',
};

/** The code of an email template (its key, e.g. "completed__sale") or a document template (its name), or null for a firm's own. */
export function templateCode(keyOrName: string): string | null {
  return EMAIL_TEMPLATE_CODES[keyOrName] ?? DOC_TEMPLATE_CODES[keyOrName] ?? null;
}

const VARIANT: Record<string, string> = { freehold_sale: 'sale', leasehold_sale: 'sale', remortgage: 'remortgage', transfer_of_equity: 'transfer', deed_registration: 'deed' };

/** The email template a case of this type actually sends for a base key: its own version where there is one ("completed" on a sale is "completed__sale"). */
export function emailTemplateFor(key: string, transactionType: string | null | undefined): string {
  const v = transactionType ? VARIANT[transactionType] : undefined;
  return v && EMAIL_TEMPLATE_CODES[`${key}__${v}`] ? `${key}__${v}` : key;
}

const DOC_VARIANT: Record<string, string> = { freehold_sale: 'sale', leasehold_sale: 'sale', remortgage: 'remortgage', transfer_of_equity: 'transfer of equity' };

/** The document template a case of this type uses: "Completion letter" on a sale is "Completion letter (sale)". */
export function docTemplateFor(name: string, transactionType: string | null | undefined): string {
  const v = transactionType ? DOC_VARIANT[transactionType] : undefined;
  return v && DOC_TEMPLATE_CODES[`${name} (${v})`] ? `${name} (${v})` : name;
}
