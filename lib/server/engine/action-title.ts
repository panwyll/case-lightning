/** What a person did, as the Activity list names it. */
import { COMPLETION_CONTRACTS } from './completion';
import { chaseTitle } from './proposal-words';
import { DEFAULT_SLA, ruleForWait } from './sla';
import { matterWork } from './work';
import type { DecisionOption, MatterState } from './types';

/** The task as the Tasks list shows it. */
export const taskTitle = (s: MatterState, eventId: string): string => matterWork(s).items.find((i) => i.ref.type === 'decision' && i.ref.id === eventId)?.what ?? 'Review';

export const OPTION_DONE: Partial<Record<DecisionOption, string>> = { approve: 'Approved', reject: 'Rejected', refer_to_client: 'Referred To Client', request_further: 'More Requested', escalate: 'Escalated', verify: 'Verified', indemnity: 'Indemnity' };

const SMALL: Record<string, string> = { id: 'ID', sdlt: 'SDLT', cgt: 'CGT', ap1: 'AP1', tr1: 'TR1', daml: 'DAML', hmlr: 'HMLR' };
const TITLES: Record<string, string> = {
  request_id_check: 'Request ID Check', chase_now: 'Chase', resend_proof_of_funds: 'Resend Proof Of Funds Form', request_proof_of_funds: 'Send Proof Of Funds Form', request_tax_answers: 'Send Tax Questions',
  request_terms: 'Send Terms', lender_submission_made: 'Record Lender Submission', retry_action: 'Try Send Again', retry_issue: 'Try Send Again', record_note: 'Add Note', raise_issue: 'Raise Issue', resolve_issue: 'Resolve Issue', complete_step_manually: 'Mark Step Complete',
  undo_manual_step: 'Undo Completed Step', record_bank_details: 'Record Bank Details',
};
/** Buttons that say what is recorded only beside their own form: the list names the form too. */
const BARE = new Set(['Record Answers', 'Record Replies', 'Record Replies Sent', 'Record Figure', 'Record Reason', 'Record Clear', 'Record Entry', 'Record Lapse', 'Record Extension', 'Record Release', 'Record Consent', 'Record Decision', 'Keep Longer']);
/** With the case's state, it names the thing as the Tasks list does: the wait chased, the step completed, the issue resolved. */
export function commandTitle(c: { type: string } & Record<string, unknown>, s?: MatterState | null): string {
  if (s && c.type === 'chase_now') {
    const key = String(c.waitKey ?? '') as keyof typeof DEFAULT_SLA, subject = typeof c.subject === 'string' ? c.subject : null;
    const w = s.waits.find((x) => !x.closedAt && x.key === key && (x.subject || null) === (subject || null));
    if (w && DEFAULT_SLA[key]) return chaseTitle(key, ruleForWait(s, w, DEFAULT_SLA[key]).recipientRole, w.subject, s);
  }
  const named = !s ? null : typeof c.issueId === 'string' ? s.issues[c.issueId]?.title ?? null : typeof c.step === 'string' ? matterWork(s).items.find((i) => i.ref.id === c.step)?.what ?? null : null;

  const contract = COMPLETION_CONTRACTS[c.type as keyof typeof COMPLETION_CONTRACTS];
  const made = contract?.label;
  const base = TITLES[c.type] ?? (made ? (contract?.submit && contract.submit !== 'Register Correct' ? contract.submit : `Record ${made}`) : null)
    ?? c.type.split('_').map((w) => SMALL[w] ?? w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const about = named ?? (c.type === 'raise_issue' ? c.title : c.type === 'complete_step_manually' || c.type === 'undo_manual_step' || c.type === 'reopen_step' ? String(c.step).replace(/[_:]/g, ' ') : c.type === 'chase_now' ? String(c.waitKey ?? '').replace(/_/g, ' ') : null);
  if (c.type === 'send_letter') return ({ signed_contract_out: 'Send Signed Contract', transfer_approve: 'Approve Draft Transfer (TR1)', undertaking: 'Send Undertaking', completion_information_reply: 'Send Completion Information', transfer_out: 'Confirm Completion And Send TR1', buyer_enquiries: 'Send Replies To Enquiries', certificate_of_title: 'Send Certificate Of Title', notice_of_assignment: 'Serve Notice Of Transfer' } as Record<string, string>)[String(c.step)] ?? 'Send Letter';
  if (c.type === 'prepare_paper') return ({ sdlt_return: 'Prepare SDLT Return', ap1: 'Prepare Registration Application', final_bill: 'Send Final Bill', sale_contract: 'Prepare Draft Contract' } as Record<string, string>)[String(c.paper)] ?? 'Prepare Document';
  if (c.type === 'order_completion_search') return c.search === 'k16' ? 'Order Bankruptcy Search (K16)' : 'Order Priority Search (OS1)';
  if (!about && made && BARE.has(base)) return `${base}: ${made}`;
  return about ? `${base}: ${String(about).slice(0, 120)}` : base;
}
