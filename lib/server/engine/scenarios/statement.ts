/**
 * The completion statement as the fee earner finishes it: the draft's own client copy with every line the firm fills
 * in filled, and the balance worked out again. The engine holds a statement that still has a line to confirm
 * (outbound-rules.ts cs_no_to_confirm), so a scenario does here what a person does on the task.
 */
import { clientCopy } from '../client-copy';
import { parseStatement } from '../outbound-rules';

const FIRM_LINES: Array<[RegExp, number]> = [
  [/our fees$/i, 174_000],
  [/^land registry fee for official copies$/i, 1_400],
  [/land registry (registration )?fee$/i, 16_500],
  [/^searches and disbursements$/i, 31_250],
  [/^disbursements$/i, 4_800],
  [/^bank transfer fee$/i, 3_600],
  [/lender's fees deducted/i, 2_500],
];
const pounds = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** A figure the statement turns on is not on the file: nobody can finish it yet, so it stays a draft. */
const UNKNOWN_FIGURE = /^- (Purchase price|Sale price|Deposit paid on exchange|Mortgage advance|New mortgage advance|Redemption figure)\b.*not (on the file|yet received)/m;
const TBC = '[TO CONFIRM]';

export function finishedStatement(draft: string, side: 'buyer' | 'seller' | 'owner'): { text: string | null; balancePennies: number | null } {
  if (!draft.trim() || UNKNOWN_FIGURE.test(draft)) return { text: null, balancePennies: null };
  const lines = clientCopy(draft).split('\n').flatMap((l) => {
    if (!l.includes(TBC) || /^BALANCE\b/.test(l)) return [l];
    const label = l.slice(0, l.indexOf(TBC)).trim();
    const fee = FIRM_LINES.find(([re]) => re.test(label))?.[1];
    // A charge with nothing to apportion is not on the client's statement.
    if (fee == null) return [];
    return [`${label.padEnd(52)}${(side === 'buyer' ? pounds(fee) : `(${pounds(fee)})`).padStart(16)}`];
  });
  const p = parseStatement(lines.join('\n'));
  const sum = p.rows.filter((r) => r.pennies != null && r.sign !== 0).reduce((a, r) => a + r.sign * (r.pennies as number), 0);
  const balance = p.rows.length ? sum : null;
  const text = lines.map((l) => {
    const m = /^(BALANCE [A-Z ]+?)\s*\(before the items to confirm\)/.exec(l);
    return m && balance != null ? `${m[1].padEnd(52)}${pounds(Math.abs(balance)).padStart(16)}` : l;
  }).join('\n');
  return { text, balancePennies: balance };
}
