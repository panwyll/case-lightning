/**
 * The declaration of trust for clients who hold as tenants in common: what each put in, the agreement between them, the
 * shares that gives (the calculator in co-ownership.ts), the checks on the figures, and the deed itself. Pure: the form
 * shows the same result as it is filled in, and the service files the same words.
 */
import { entitlements, type Contribution, type MortgageTreatment, type Owner, type TrustModel, type TrustTerms } from './co-ownership';
import type { ContributionInput } from './co-owners';
import type { MatterState } from './types';

export type TrustCase = Pick<MatterState, 'purchasePricePennies' | 'hasLender' | 'transactionType' | 'deedJob'> & { mortgage: { facts: { amountPennies?: number | null; lender?: string | null } | null } };
export interface TrustDeedTerms { model: TrustModel; contributions: ContributionInput[]; ratioPercent: Record<string, number> | null; mortgageTreatment: MortgageTreatment; otherTerms?: string | null }
export interface TrustDeedFacts { property: string | null; titleNumber: string | null; firmName: string }
export interface TrustCheck { label: string; value: string; against?: string | null; state: 'ok' | 'flag' }

export const TRUST_MODEL: Record<TrustModel, string> = {
  FIXED: 'Fixed Shares',
  RING_FENCE: 'Contributions Back First, Then Fixed Shares',
  CONTRIBUTION: 'Shares In Proportion To Contributions',
  FLOATING: 'Floating Shares',
};
/** The agreement's own percentages: the shares, or how the mortgage is split. */
export const ratioMeans = (t: Pick<TrustDeedTerms, 'model' | 'mortgageTreatment'>): 'shares' | 'mortgage' | null => (t.model === 'FIXED' || t.model === 'RING_FENCE' ? 'shares' : t.mortgageTreatment === 'RATIO' ? 'mortgage' : null);

const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function setup(s: TrustCase, t: TrustDeedTerms) {
  const owners: Owner[] = t.contributions.map((c, i) => ({ id: `o${i + 1}`, name: c.party }));
  const cash = t.contributions.reduce((a, c) => a + c.pennies, 0);
  const price = s.purchasePricePennies ?? null;
  const loan = s.hasLender ? s.mortgage.facts?.amountPennies ?? (price != null ? Math.max(0, price - cash) : 0) : 0;
  const contributions: Contribution[] = t.contributions.map((c, i) => ({ ownerId: owners[i].id, type: 'DEPOSIT', pennies: c.pennies, date: '' }));
  const bp = t.ratioPercent ? Object.fromEntries(owners.map((o) => [o.id, Math.round((t.ratioPercent![o.name] ?? 0) * 100)])) : undefined;
  const means = ratioMeans(t);
  const terms: TrustTerms = { model: t.model, mortgageTreatment: t.mortgageTreatment, ...(means === 'shares' ? { ratio: bp } : {}), ...(means === 'mortgage' ? { mortgageRatio: bp } : {}) };
  return { owners, cash, price, loan, contributions, terms };
}

/** What each would receive if the property sold at this price, with this much still owed. */
export function onSale(s: TrustCase, t: TrustDeedTerms, valuePennies: number, costsPennies = 0): Array<{ party: string; pennies: number; shareBp: number }> {
  const x = setup(s, t);
  return entitlements(x.owners, x.contributions, x.terms, { pricePennies: x.price ?? x.cash + x.loan, mortgagePennies: x.loan }, { valuePennies, costsPennies, redemptionPennies: x.loan }).result.map((r) => ({ party: r.name, pennies: r.pennies, shareBp: r.shareBp }));
}

export function trustShares(s: TrustCase, t: TrustDeedTerms): Array<{ party: string; shareBp: number }> {
  const x = setup(s, t);
  return onSale(s, t, x.price ?? x.cash + x.loan).map(({ party, shareBp }) => ({ party, shareBp }));
}

/** The figures against each other. A flag is for the conveyancer to settle; the percentages not adding up stops the deed (trustDeedProblem). */
export function trustChecks(s: TrustCase, t: TrustDeedTerms): TrustCheck[] {
  const x = setup(s, t);
  const out: TrustCheck[] = [];
  const buying = !!s.transactionType?.endsWith('_purchase');
  if (ratioMeans(t)) { const sum = Object.values(t.ratioPercent ?? {}).reduce((a, b) => a + b, 0); out.push({ label: 'Percentages', value: `${Math.round(sum * 100) / 100}%`, against: '100%', state: Math.abs(sum - 100) < 0.01 ? 'ok' : 'flag' }); }
  if (buying && x.price != null) {
    const over = x.cash + x.loan - x.price;
    out.push({ label: x.loan ? 'Contributions And Mortgage' : 'Contributions', value: gbp(x.cash + x.loan), against: over < 0 ? `${gbp(-over)} less than the price of ${gbp(x.price)}` : over > 0 ? `Price ${gbp(x.price)}, and ${gbp(over)} towards costs` : `Price ${gbp(x.price)}`, state: over < 0 ? 'flag' : 'ok' });
  }
  const shares = trustShares(s, t), total = shares.reduce((a, r) => a + r.shareBp, 0);
  out.push({ label: 'Shares Total', value: pct(total), against: null, state: total === 10_000 ? 'ok' : 'flag' });
  return out;
}

/** Why the deed cannot be drawn up yet, or null. */
export function trustDeedProblem(s: TrustCase, t: TrustDeedTerms, f: TrustDeedFacts): string | null {
  if (t.contributions.length < 2) return 'A declaration of trust needs two or more owners.';
  if (t.contributions.some((c) => !c.party.trim())) return "Enter each owner's name.";
  if (ratioMeans(t) && Math.abs(Object.values(t.ratioPercent ?? {}).reduce((a, b) => a + b, 0) - 100) >= 0.01) return 'The percentages must add up to 100%.';
  if (t.model !== 'FIXED' && !t.contributions.some((c) => c.pennies > 0)) return 'Enter what each owner is contributing.';
  if (!f.property?.trim()) return 'The case has no property address.';
  return null;
}

const mortgageWords = (t: TrustDeedTerms): string => t.mortgageTreatment === 'BY_PAYMENTS' ? 'by reference to the mortgage payments each has made, and equally until any has been made'
  : t.mortgageTreatment === 'RATIO' ? `as to ${and(t.contributions.map((c) => `${t.ratioPercent?.[c.party] ?? 0}% to ${c.party}`))}` : 'equally';

function shareClauses(t: TrustDeedTerms, shares: Array<{ party: string; shareBp: number }>): string[] {
  const fixed = and(shares.map((x) => `${x.party} as to ${pct(x.shareBp)}`));
  const ratio = and(t.contributions.map((c) => `${c.party} as to ${t.ratioPercent?.[c.party] ?? 0}%`));
  if (t.model === 'FIXED') return [`4.1 The Net Proceeds belong to ${fixed}.`, '4.2 Those shares are fixed. They do not change if the Owners pay different amounts towards the Mortgage, the Property or its running costs.'];
  if (t.model === 'RING_FENCE') return ['4.1 The Net Proceeds are to be paid, first, to each Owner in the amount of their Contribution.', `4.2 What is left belongs to ${ratio}.`, '4.3 If the Net Proceeds are less than the total of the Contributions, they are to be shared in proportion to the Contributions.'];
  if (t.model === 'CONTRIBUTION') return [`4.1 Each Owner's share is in proportion to the total of their Contribution and their part of the Mortgage. For this purpose the Mortgage is treated as contributed ${mortgageWords(t)}.`, `4.2 At the date of this deed the shares are ${fixed}.`];
  return [
    "4.1 The Owners' shares are not fixed. They are worked out on a sale, or when one Owner buys out another, as follows.",
    '(a) The Sale Price is divided between the Contributions and the Mortgage in the proportions in which they met the total cost of the Property.',
    '(b) The part attributable to the Contributions belongs to the Owners in proportion to their Contributions.',
    `(c) The part attributable to the Mortgage, less the amount needed to repay it, belongs to the Owners ${mortgageWords(t)}.`,
    '(d) The costs of sale are deducted from each Owner in proportion to the amounts found under (b) and (c).',
    `4.2 On a sale at the price paid, the shares would be ${fixed}.`,
  ];
}

/** The deed, line by line. */
export function trustDeedText(s: TrustCase, t: TrustDeedTerms, f: TrustDeedFacts): string[] {
  const names = t.contributions.map((c) => c.party);
  const shares = trustShares(s, t);
  const buying = !!s.transactionType?.endsWith('_purchase');
  const x = setup(s, t);
  const lender = s.hasLender ? s.mortgage.facts?.lender : null;
  const other = (t.otherTerms ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  let n = 5;
  return [
    'DECLARATION OF TRUST', `Prepared by ${f.firmName}`, '',
    'Date:', '',
    `Parties: ${names.map((p, i) => `(${i + 1}) ${p}`).join(' and ')} (the Owners)`, '',
    '1. Background',
    `1.1 The Owners ${buying ? 'are buying' : 'own'} ${f.property}${f.titleNumber && f.titleNumber !== 'UNKNOWN' ? `, title number ${f.titleNumber}` : ''} (the Property)${buying && x.price != null ? ` for ${gbp(x.price)}` : ''}.`,
    ...(x.loan ? [`1.2 ${buying ? 'Part of the price is met by' : 'The Property is subject to'} a mortgage of ${gbp(x.loan)}${lender ? ` from ${lender}` : ''} (the Mortgage), for which the Owners are jointly liable.`] : []), '',
    '2. Trust',
    '2.1 The Owners hold the Property and the Net Proceeds on trust for themselves as tenants in common, on the terms of this deed.',
    `2.2 The Net Proceeds are the price received on a sale of the Property (the Sale Price) less ${x.loan ? 'the amount needed to repay the Mortgage and ' : ''}the costs of the sale.`, '',
    '3. Contributions',
    ...(t.contributions.some((c) => c.pennies > 0)
      ? ['3.1 The Owners have contributed the following sums of their own (the Contributions):', ...t.contributions.map((c) => `${c.party}: ${gbp(c.pennies)}`)]
      : ['3.1 No separate contributions are recorded.']),
    '3.2 A later payment by an Owner, including one for improvements, does not change the shares unless all the Owners agree it in writing.', '',
    '4. Shares', ...shareClauses(t, shares), '',
    '5. Shortfall', '5.1 If the Net Proceeds are less than nothing, the Owners bear the shortfall between themselves in the same shares. This does not affect what any of them owes the lender.', '',
    `${++n}. Restriction`, `${n}.1 The Owners will apply for a restriction in Form A to be entered on the register of title.`, '',
    ...(other.length ? [`${++n}. Other terms`, ...other.map((l, i) => `${n}.${i + 1} ${l}`), ''] : []),
    `${++n}. Changes`, `${n}.1 This deed can be changed only by a deed signed by all the Owners. It binds each Owner's personal representatives.`, '',
    'Signed as a deed on the date above.', '',
    ...names.flatMap((p) => [`Signed as a deed by ${p}`, 'in the presence of:', 'Signature of witness:', 'Name (in BLOCK CAPITALS):', 'Address:', '']),
  ];
}
