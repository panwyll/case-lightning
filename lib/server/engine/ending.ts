/**
 * What an ended case still owes (docs/spec/tasks.md, "After the case ends"). A case leaves the Tasks list when nothing is
 * left to do on it, not when HM Land Registry confirms or a person abandons it: the register is still to check, the bill to
 * send, money to return. A closed file comes back once, years later, when its records are due for destruction.
 */
import { moneyOf, refundedAlready } from './money';
import type { MatterState } from './types';

/** Money to return, or the bill for the work done, on a case that was abandoned. */
export const abandonedOwes = (s: MatterState): boolean =>
  !!s.abandoned && (moneyOf(s).refunds.some((r) => !r.paidAt) || (!!s.abandoned.askBill && !s.finalBill) || Object.values(s.proposals).some((p) => p.status === 'pending'));

/** When the case was finished with (the `finished_at` column): null while anything is still to do on it. */
export function finishedAt(s: MatterState): string | null {
  if (s.closedAt) return s.closedAt;
  if (s.abandoned) return abandonedOwes(s) ? null : s.abandoned.at;
  return null;
}

/** Records still kept on a file that has ended, with the day each may go (earliest first). */
export function recordsKept(s: MatterState): Array<{ what: 'cdd' | 'file'; on: string }> {
  const r = s.retention;
  if (!r || !(s.closedAt || s.abandoned)) return [];
  return ([...(r.cddDestroyedAt ? [] : [{ what: 'cdd' as const, on: r.cddUntil }]), ...(r.fileDestroyedAt ? [] : [{ what: 'file' as const, on: r.destroyAfter }])]).sort((a, b) => a.on.localeCompare(b.on));
}

/** Client money on a case that has not moved for six months: why it is still held is asked (SRA Accounts Rules 2.5). */
export const HELD_TOO_LONG_DAYS = 182;
export function heldTooLong(s: MatterState, now: Date): { pennies: number; since: string } | null {
  if (!s.enrolled || s.abandoned || s.closedAt || s.completion.confirmedAt || s.exchange.exchangedAt) return null;
  const m = moneyOf(s);
  const inHand = Object.values(m.received).reduce((a, b) => a + (b ?? 0), 0) + (s.deposit.received ? s.deposit.amountPennies ?? 0 : 0);
  const gone = s.payments.reduce((a, p) => a + (p.amountPennies ?? 0), 0) + refundedAlready(s);
  const since = [s.deposit.at, ...(s.receipts ?? []).filter((r) => r.purpose !== 'fees' && !(s.moneyWentBack && r.at <= s.moneyWentBack.at)).map((r) => r.at)].filter((x): x is string => !!x).sort()[0];
  const pennies = inHand - gone;
  if (pennies <= 0 || !since) return null;
  if (now.getTime() - Date.parse(since) < HELD_TOO_LONG_DAYS * 86_400_000) return null;
  if (s.moneyReview && s.moneyReview.reviewOn > now.toISOString().slice(0, 10)) return null;
  return { pennies, since };
}
