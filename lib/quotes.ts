/** A quote's sums and words, shared by the form, the email and the list (docs/spec/quotes.md). Pure. */
import { computeLtt, computeSdlt } from './server/engine/sdlt';

export const QUOTE_KINDS = { purchase: 'Purchase', sale: 'Sale', remortgage: 'Remortgage', transfer: 'Transfer Of Equity' } as const;
export type QuoteKind = keyof typeof QUOTE_KINDS;
/** `fee` lines are ours and carry VAT; `cost` lines are what we pay out, with VAT only where it is charged on them. */
export interface QuoteLine { label: string; pennies: number; type: 'fee' | 'cost'; vat: boolean }
export interface QuoteFacts { leasehold?: boolean; mortgage?: boolean; people?: number; wales?: boolean; firstTime?: boolean; additional?: boolean; nonResident?: boolean; company?: boolean; newBuild?: boolean }
export interface QuoteInput { clientName: string; clientEmail: string; clientPhone: string | null; propertyAddress: string | null; kind: QuoteKind; pricePennies: number | null; facts: QuoteFacts; lines: QuoteLine[] }
export interface Quote extends QuoteInput { id: string; taxPennies: number | null; status: 'draft' | 'sent' | 'accepted' | 'declined'; sentAt: string | null; followUps: number; followUpOn: string | null; validUntil: string | null; closedReason: string | null; matterId: string | null; createdAt: string; createdBy: string | null }

export const VAT_RATE = 0.2;
export const money = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function quoteTotals(lines: QuoteLine[]): { fees: number; costs: number; vat: number; total: number } {
  const sum = (f: (l: QuoteLine) => boolean) => lines.filter(f).reduce((a, l) => a + l.pennies, 0);
  const fees = sum((l) => l.type === 'fee'), costs = sum((l) => l.type === 'cost');
  const vat = Math.round(sum((l) => l.vat) * VAT_RATE);
  return { fees, costs, vat, total: fees + costs + vat };
}

/** Stamp Duty (or LTT) on a purchase, on what the client has told us so far: an estimate. */
export function quoteTax(kind: QuoteKind, pricePennies: number | null, f: QuoteFacts): number | null {
  if (kind !== 'purchase' || !pricePennies) return null;
  const basis = { firstTimeBuyer: !!f.firstTime, additionalProperty: !!f.additional, nonUkResident: !!f.nonResident, company: !!f.company, wales: !!f.wales };
  return (f.wales ? computeLtt(pricePennies, basis) : computeSdlt(pricePennies, basis)).totalPennies;
}

/** What stops a quote going out, in words; null when it can. */
export function quoteProblem(q: QuoteInput): string | null {
  if (!q.clientName.trim()) return "The client's name is needed.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(q.clientEmail.trim())) return 'A valid email is needed.';
  if (q.kind === 'purchase' && !q.pricePennies) return 'The price is needed: Stamp Duty depends on it.';
  if (!q.lines.some((l) => l.type === 'fee' && l.pennies > 0)) return 'Our fee is needed.';
  if (q.lines.some((l) => !l.label.trim() || l.pennies <= 0)) return 'Each line needs a name and a sum. Remove any you do not need.';
  return null;
}

const WORK: Record<QuoteKind, string> = { purchase: 'your purchase', sale: 'your sale', remortgage: 'your remortgage', transfer: 'your transfer of equity' };
export const quoteAbout = (q: Pick<QuoteInput, 'kind' | 'propertyAddress'>) => `${WORK[q.kind]}${q.propertyAddress ? ` of ${q.propertyAddress}` : ''}`;
const dateWords = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export function quoteEmail(q: QuoteInput, from: { name: string; firm: string }, validUntil: string): { subject: string; html: string } {
  const t = quoteTotals(q.lines), tax = quoteTax(q.kind, q.pricePennies, q.facts);
  const row = (l: string, p: number, bold = false) => `<tr><td style="padding:6px 24px 6px 0;border-bottom:1px solid #e5e7eb">${bold ? `<strong>${esc(l)}</strong>` : esc(l)}</td><td style="padding:6px 0;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap">${bold ? `<strong>${money(p)}</strong>` : money(p)}</td></tr>`;
  const group = (type: 'fee' | 'cost') => q.lines.filter((l) => l.type === type).map((l) => row(l.label, l.pennies)).join('');
  const head = (s: string) => `<tr><td colspan="2" style="padding:12px 0 4px"><strong>${s}</strong></td></tr>`;
  const knows = [q.facts.leasehold ? 'the property is leasehold' : q.kind === 'purchase' || q.kind === 'sale' ? 'the property is freehold' : '', q.kind === 'purchase' ? (q.facts.mortgage ? 'you are buying with a mortgage' : 'you are buying without a mortgage') : '', q.pricePennies ? `the ${q.kind === 'purchase' || q.kind === 'sale' ? 'price' : 'value'} is ${money(q.pricePennies).replace(/\.00$/, '')}` : ''].filter(Boolean);
  return {
    subject: `Your conveyancing quote${q.propertyAddress ? `: ${q.propertyAddress}` : ''}`,
    html: [
      `<p>Hello ${esc(q.clientName.trim().split(/\s+/)[0])},</p>`,
      `<p>Thank you for asking us about ${esc(quoteAbout(q))}. This is what it will cost.</p>`,
      `<table style="border-collapse:collapse;font-size:14px">${head('Our fees')}${group('fee')}${q.lines.some((l) => l.type === 'cost') ? head('Costs we pay for you') + group('cost') : ''}${row('VAT', t.vat)}${row('Total', t.total, true)}</table>`,
      tax != null ? `<p>${q.facts.wales ? 'Land Transaction Tax' : 'Stamp Duty Land Tax'} is on top: ${money(tax)}, an estimate on what you have told us${q.facts.firstTime ? ', as a first-time buyer' : ''}${q.facts.additional ? ', with the higher rates for an additional property' : ''}.</p>` : '',
      knows.length ? `<p>The quote is on the basis that ${esc(knows.length > 1 ? `${knows.slice(0, -1).join(', ')} and ${knows[knows.length - 1]}` : knows[0])}. If that is not right, tell us and we will quote again. If something unexpected needs more work, we will agree the cost with you first.</p>` : '',
      `<p>The quote is open until ${dateWords(validUntil)}. To go ahead, reply to this email and we will get started.</p>`,
      `<p>${esc(from.name)}<br>${esc(from.firm)}</p>`,
    ].filter(Boolean).join('\n'),
  };
}

export function followUpEmail(q: Quote, from: { name: string; firm: string }): { subject: string; html: string } {
  return {
    subject: `Your conveyancing quote${q.propertyAddress ? `: ${q.propertyAddress}` : ''}`,
    html: `<p>Hello ${esc(q.clientName.trim().split(/\s+/)[0])},</p>\n<p>We sent you a quote for ${esc(quoteAbout(q))}${q.sentAt ? ` on ${dateWords(q.sentAt)}` : ''}: ${money(quoteTotals(q.lines).total)} with VAT${q.taxPennies ? ', before tax on the purchase' : ''}. Would you like to go ahead?</p>\n<p>${q.validUntil ? `It is open until ${dateWords(q.validUntil)}. ` : ''}Reply to this email with a yes and we will get started, or with any questions. If you have gone elsewhere, let us know and we will not write again.</p>\n<p>${esc(from.name)}<br>${esc(from.firm)}</p>`,
  };
}
