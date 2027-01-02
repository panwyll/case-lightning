/**
 * Completion events (docs/eventualities/completion.md §3, §4, §7): what goes wrong on and around the day, recorded by a
 * person from Raise Issue. Pure: each event's consequence as an issue; the machine raises it, marked with the
 * event so it gets the event's own steps (issues.ts STEPS_BY_EVENT): the recall, Action Fraud, the COLP, the keys.
 */
import type { IssueGate, IssueKind, IssueSeverity } from './issues';
import type { MatterState } from './types';

export const COMPLETION_EVENTS = ['payment_misdirected', 'completion_missed', 'keys_not_released', 'seller_unconfirmed', 'redemption_returned', 'undertaking_chased', 'contract_retention'] as const;
export type CompletionEvent = (typeof COMPLETION_EVENTS)[number];
export interface CompletionConsequence { kind: IssueKind; title: string; detail: string; gate: IssueGate; severity: IssueSeverity; resolveBy?: string | null }

/** Whether the event can be recorded at this point of the case. */
export function completionEventProblem(s: MatterState, e: CompletionEvent): string | null {
  const done = !!s.completion.confirmedAt;
  if (!s.exchange.exchangedAt && e !== 'payment_misdirected') return "Contracts have not been exchanged.";
  if (!done && (e === 'keys_not_released' || e === 'redemption_returned' || e === 'undertaking_chased')) return "This can be recorded only after completion.";
  if (done && (e === 'completion_missed' || e === 'seller_unconfirmed')) return "Completion is already confirmed.";
  return null;
}

export function completionEventConsequences(s: MatterState, e: { event: CompletionEvent; detail: string; amountPennies?: number | null; until?: string | null }, side: 'buyer' | 'seller' | 'owner'): CompletionConsequence[] {
  const d = e.detail.trim();
  const money = e.amountPennies ? ` (£${(e.amountPennies / 100).toLocaleString('en-GB')})` : '';
  switch (e.event) {
    case 'payment_misdirected':
      return [{ kind: 'completion_failure', title: `Payment sent to wrong account${money}`, detail: `${d}. Do not confirm completion. Request a recall immediately. If the money cannot be recovered the firm replaces it from its own funds at once (SRA Accounts Rules 6.1). The COLP decides on the report to the SRA.`, gate: 'completion', severity: 'critical' }];
    case 'completion_missed':
      return [
        { kind: 'completion_failure', title: `Completion missed: ${d.slice(0, 70)}`, detail: `${d}. Compensation for late completion runs from today (SCS 7.2). A party ready to complete can serve a notice to complete once the contractual completion time has passed (SCS 6.8). Return the advance if the lender's rules require it.`, gate: 'completion', severity: 'critical' },
        ...(s.relatedMatter ? [{ kind: 'chain_dependency' as IssueKind, title: "Linked case: completion also delayed", detail: "The sale and purchase complete on the same day: move the linked file's date with this one.", gate: 'completion' as IssueGate, severity: 'critical' as IssueSeverity }] : []),
      ];
    case 'keys_not_released':
      return [{ kind: 'completion_failure', title: 'Keys not released after completion', detail: `${d}. The keys are due on completion under the contract, which stands. A seller who does not leave is in breach (vacant possession). Tell the lender if anyone is in occupation.`, gate: 'none', severity: 'critical' }];
    case 'seller_unconfirmed':
      return [{ kind: 'completion_failure', title: "Completion not confirmed by seller's solicitor", detail: `${d}. The agent keeps the keys until they confirm. Escalate to a partner today if they cannot be reached.`, gate: 'completion', severity: 'critical' }];
    case 'redemption_returned':
      return [{ kind: 'title_defect', title: `Redemption money returned by lender${money}`, detail: `${d}. Our undertaking to redeem is still live and daily interest is running. Verify the details with the lender on an independently sourced number (the bank details hard stop applies again), then resend it today.`, gate: 'none', severity: 'critical' }];
    case 'undertaking_chased':
      return [{ kind: 'title_defect', title: "Undertaking to redeem chased by buyer's solicitor", detail: `${d}. We undertook to redeem and to send the discharge. If HM Land Registry completed their registration leaving the charge on, send the discharge for them to lodge.`, gate: 'none', severity: 'warning' }];
    case 'contract_retention':
      return [{ kind: 'retention_held', title: `Retention held${side === 'seller' ? ' from our client' : ' from the seller'}${money}${e.until ? ` until ${e.until}` : ''}`, detail: `${d}. Held under the contract (snagging on a new build, a pending indemnity, an apportionment to settle, a service charge year-end). Keep it on the ledger and release it when the condition is met${e.until ? ` or by ${e.until}` : ''}, with the other side's written agreement.`, gate: 'none', severity: 'warning', resolveBy: e.until ?? null }];
  }
}
