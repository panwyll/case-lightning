/** What a person did, as the Activity list names it. */
import { COMPLETION_CONTRACTS } from './completion';
import { matterWork } from './work';
import type { DecisionOption, MatterState } from './types';

/** The task as the Tasks list shows it. */
export const taskTitle = (s: MatterState, eventId: string): string => matterWork(s).items.find((i) => i.ref.type === 'decision' && i.ref.id === eventId)?.what ?? 'Review';

export const OPTION_DONE: Partial<Record<DecisionOption, string>> = { approve: 'Approved', reject: 'Rejected', refer_to_client: 'Referred To Client', request_further: 'More Requested', escalate: 'Escalated', verify: 'Verified', indemnity: 'Indemnity' };

const SMALL: Record<string, string> = { id: 'ID', sdlt: 'SDLT', cgt: 'CGT', ap1: 'AP1', tr1: 'TR1', daml: 'DAML', hmlr: 'HMLR' };
const TITLES: Record<string, string> = {
  request_id_check: 'Request ID Check', chase_now: 'Chase', resend_proof_of_funds: 'Resend Proof Of Funds Form', request_proof_of_funds: 'Send Proof Of Funds Form', request_tax_answers: 'Send Tax Questions',
  request_terms: 'Send Terms', retry_action: 'Try Send Again', retry_issue: 'Try Send Again', record_note: 'Add Note', raise_issue: 'Raise Issue', resolve_issue: 'Resolve Issue', complete_step_manually: 'Mark Step Complete',
  undo_manual_step: 'Undo Completed Step', record_bank_details: 'Record Bank Details',
};
export function commandTitle(c: { type: string } & Record<string, unknown>): string {
  const contract = COMPLETION_CONTRACTS[c.type as keyof typeof COMPLETION_CONTRACTS];
  const made = contract?.label;
  const base = TITLES[c.type] ?? (made ? (contract?.submit && contract.submit !== 'Register Correct' ? contract.submit : `Record ${made}`) : null)
    ?? c.type.split('_').map((w) => SMALL[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const about = c.type === 'raise_issue' ? c.title : c.type === 'complete_step_manually' || c.type === 'undo_manual_step' || c.type === 'reopen_step' ? String(c.step).replace(/[_:]/g, ' ') : c.type === 'chase_now' ? String(c.waitKey ?? '').replace(/_/g, ' ') : null;
  return about ? `${base}: ${String(about).slice(0, 120)}` : base;
}
