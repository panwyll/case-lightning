/** What a buyer owes the seller's solicitor on completion, from what the case knows. The seller's own completion statement settles it. */
type Money = {
  purchasePricePennies?: number | null; reservationFeePennies?: number | null;
  deposit?: { received?: boolean; amountPennies?: number | null; contractPennies?: number | null } | null;
  payments?: Array<{ purpose?: string | null; amountPennies?: number | null }> | null;
  issues?: Record<string, { status: string; resolution?: string | null; costPennies?: number | null }> | null;
};
const gbp = (p: number): string => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const parts = (s: Money) => {
  const price = s.purchasePricePennies ?? null;
  const sent = (s.payments ?? []).find((p) => p.purpose === 'deposit')?.amountPennies;
  const deposit = sent ?? s.deposit?.contractPennies ?? s.deposit?.amountPennies ?? null;
  const held = Object.values(s.issues ?? {}).filter((i) => i.status === 'resolved' && i.resolution === 'retention_agreed').reduce((a, i) => a + (i.costPennies ?? 0), 0);
  return { price, deposit, fee: s.reservationFeePennies ?? 0, held };
};
/** Null when the price or the deposit is not known: a person types the figure rather than trusting half a sum. */
export function completionBalance(s: Money): number | null {
  const { price, deposit, fee, held } = parts(s);
  return price == null || deposit == null ? null : price - deposit - fee - held;
}
/** The sum in words: "£385,000 price less £19,250 deposit". */
export function completionWorking(s: Money): string {
  const { price, deposit, fee, held } = parts(s);
  if (price == null || deposit == null) return '';
  return `${gbp(price)} price less ${[`${gbp(deposit)} deposit`, fee ? `${gbp(fee)} reservation fee` : null, held ? `${gbp(held)} retention` : null].filter(Boolean).join(' and ')}`;
}
