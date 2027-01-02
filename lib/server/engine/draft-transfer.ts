import { indemnifies, type MatterState } from './types';

/**
 * The buyer's draft of the transfer (TR1), filled in from the title and the case, for the seller's solicitor to approve.
 * It follows the panels of HM Land Registry's form in order; anything the file does not settle is left as a bracketed
 * question for the conveyancer, and the letter does not go until they have filled it in (draftTransferGaps).
 */
export function draftTransferText(s: MatterState, c: { propertyAddress: string | null; firmName: string; buyerNames?: string[]; sellerNames?: string[]; purchasePricePennies?: number | null }): string[] {
  const t = s.title.facts as { titleNumber?: string | null; proprietors?: string[] } | null;
  // The register's owners and the names on the engine's own record first; else the case's, as it was opened.
  const named = (...lists: Array<string[] | null | undefined>) => lists.map((l) => (l ?? []).map((x) => x.trim()).filter(Boolean)).find((l) => l.length) ?? [];
  const sellers = named(t?.proprietors, c.sellerNames);
  const buyers = named(s.partyNames, c.buyerNames);
  const pennies = s.purchasePricePennies ?? c.purchasePricePennies ?? null;
  const price = pennies ? `£${(pennies / 100).toLocaleString('en-GB')}` : '[price]';
  const address = c.propertyAddress?.trim() || '[property]';
  const basis = s.clientDecisions.ownership_basis?.decision ?? null;
  const shares = s.coOwnership?.shares?.map((x) => `${x.party} ${(x.shareBp / 100).toFixed(x.shareBp % 100 ? 2 : 0)}%`).join(', ');
  const trust = buyers.length < 2 ? null
    : basis === 'joint_tenants' ? 'They are to hold the property on trust for themselves as joint tenants.'
    : basis === 'tenants_in_common_equal' ? 'They are to hold the property on trust for themselves as tenants in common in equal shares.'
    : basis && s.coOwnership && s.coOwnership.model !== 'FIXED' ? 'They are to hold the property on trust for themselves as tenants in common, in the shares set out in their declaration of trust.'
    : basis ? `They are to hold the property on trust: as tenants in common${shares ? ` in these shares: ${shares}` : ', under their declaration of trust'}.`
    : 'To be confirmed before completion.';
  const sign = (names: string[], what: string) => (names.length ? names : [what]).flatMap((n) => [`Signed as a deed by ${n}`, 'in the presence of:', 'Signature of witness:', 'Name (in BLOCK CAPITALS):', 'Address:', '']);
  return [
    'TRANSFER OF WHOLE OF REGISTERED TITLE (TR1)', `Draft for approval, prepared by ${c.firmName}`, '',
    `1. Title number of the property: ${t?.titleNumber ?? '[title number]'}`,
    `2. Property: ${address}`,
    '3. Date: to be completed on completion',
    `4. Transferor: ${sellers.join(' and ') || '[registered owners]'}`,
    `5. Transferee for entry in the register: ${buyers.join(' and ') || '[buyers]'}`,
    `6. Transferee's intended address for service for entry in the register: ${address}`,
    '7. The transferor transfers the property to the transferee.',
    `8. Consideration: the transferor has received from the transferee for the property the sum of ${price}.`,
    '9. The transferor transfers with full title guarantee.',
    ...(trust ? [`10. Declaration of trust. The transferee is more than one person. ${trust}`] : ['10. Declaration of trust: not applicable, one transferee.']),
    indemnifies(s)
      ? '11. Additional provisions: the transferee covenants with the transferor, by way of indemnity only, to observe and perform the covenants in the charges register of the title so far as they affect the property and are still to be observed or performed, and to indemnify the transferor against any liability for their future breach or non-observance.'
      : '11. Additional provisions: none.',
    '12. Execution', '',
    ...sign(sellers, 'the transferor'),
    ...(buyers.length > 1 || indemnifies(s) ? sign(buyers, 'the transferee') : []),
  ];
}

/** Why the draft cannot go yet, and the way on: nobody is left at a button that only refuses. */
export const draftTransferProblem = (gaps: string[]): string => `The case does not have the ${gaps.length > 1 ? `${gaps.slice(0, -1).join(', ')} or ${gaps[gaps.length - 1]}` : gaps[0]} for the draft. Add ${gaps.length > 1 ? 'them' : 'it'} to the case, or send your own draft and choose Already Sent.`;

/** What the draft could not be filled in with: it is not sent with a blank. */
export const draftTransferGaps = (lines: string[]): string[] => [...new Set(lines.join('\n').match(/\[[a-z ]+\]/g) ?? [])].map((x) => x.slice(1, -1));

/** The deposit as the contract has it, or the usual tenth where it says nothing (an auction's and a new build's are never guessed). */
export function depositAsked(s: MatterState): string {
  const fixed = s.deposit.contractPennies ?? null;
  const pounds = (n: number) => `£${(n / 100).toLocaleString('en-GB')}`;
  if (fixed) return ` of ${pounds(fixed)}`;
  if (!s.purchasePricePennies || s.shapes?.some((x) => x === 'auction' || x === 'new_build')) return '';
  return ` (normally 10% of the price: ${pounds(Math.round(s.purchasePricePennies / 1000) * 100)})`;
}
