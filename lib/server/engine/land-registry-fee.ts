/**
 * HM Land Registry's fee for the application after completion (Land Registration Fee Order 2024, in force from
 * 9 December 2024; gov.uk "HM Land Registry: Registration Services fees", read 2 January 2027). A suggestion on the
 * completion statement: the conveyancer confirms it. A mortgage lodged with the purchase adds nothing.
 */
import type { MatterState } from './types';

/** Up to (pounds) : whole of a title through the portal : part of a title, a lease, or a first registration. */
const SCALE_1: Array<[number, number, number]> = [[80_000, 20, 45], [100_000, 40, 95], [200_000, 100, 230], [500_000, 150, 330], [1_000_000, 295, 655], [Infinity, 500, 1105]];
/** A charge on its own, and a transfer for no money. */
const SCALE_2: Array<[number, number, number]> = [[100_000, 20, 45], [200_000, 30, 70], [500_000, 45, 100], [1_000_000, 65, 145], [Infinity, 140, 305]];

const on = (scale: typeof SCALE_1, pennies: number, part: boolean): number => { const r = scale.find(([to]) => pennies <= to * 100)!; return (part ? r[2] : r[1]) * 100; };

/** In pennies, with what it is worked out on; null where the case does not settle it (a transfer of equity for money, a deed on its own). */
export function registryFee(s: Pick<MatterState, 'transactionType' | 'shapes' | 'purchasePricePennies' | 'mortgage' | 'deedJob'> & { title: Pick<MatterState['title'], 'facts'> }, pricePennies: number | null): { pennies: number; basis: string } | null {
  const shapes = s.shapes ?? [];
  if (s.deedJob || shapes.includes('park_home')) return null;
  const first = !!(s.title.facts as { unregistered?: boolean | null } | null)?.unregistered;
  const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB')}`;
  if (s.transactionType === 'freehold_purchase' || s.transactionType === 'leasehold_purchase') {
    if (!pricePennies) return null;
    const part = shapes.includes('new_build') || first;
    return { pennies: on(SCALE_1, pricePennies, part), basis: `Scale 1 on ${gbp(pricePennies)}, ${first ? 'first registration' : part ? 'part of a title or a new lease' : 'whole of the title'}` };
  }
  const loan = s.mortgage.facts?.amountPennies;
  if (s.transactionType === 'remortgage' && loan) return { pennies: on(SCALE_2, loan, false), basis: `Scale 2 on ${gbp(loan)}` };
  return null;
}
