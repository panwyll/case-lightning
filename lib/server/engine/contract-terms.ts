/**
 * The contract on file against the case: the terms that must match before anyone signs it (title number, price, seller,
 * buyer). The review raises each one as a point; this is what is still wrong when the contract comes to be approved.
 */
import { titleNumberSlips, titlesHeld } from './title-numbers';
import { nameMatches } from './id-document';
import type { MatterState } from './types';

export interface TermMismatch { term: 'Title Number' | 'Price' | 'Seller' | 'Buyer'; contract: string; held: string }

const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
const everyone = (on: string[], held: string[]) => held.every((h) => on.some((x) => nameMatches(x, h)));

export function contractMismatches(s: MatterState): TermMismatch[] {
  const k = s.contractTerms;
  if (!k || k.documentId !== s.readiness.contractDocumentId) return [];
  const out: TermMismatch[] = [];
  const held = titlesHeld(s), slips = titleNumberSlips(k.titleNumber, held);
  const owners = s.title.facts?.proprietors ?? [];
  const buyer = s.transactionType?.endsWith('_purchase');
  if (k.titleNumber && (slips.unknown.length || slips.missing.length)) out.push({ term: 'Title Number', contract: k.titleNumber, held: held.join(', ') });
  if (k.pricePennies && s.purchasePricePennies && k.pricePennies !== s.purchasePricePennies) out.push({ term: 'Price', contract: gbp(k.pricePennies), held: gbp(s.purchasePricePennies) });
  if (k.sellers.length && owners.length && !everyone(k.sellers, owners)) out.push({ term: 'Seller', contract: k.sellers.join(', '), held: owners.join(', ') });
  const clients = s.partyNames ?? [];
  if (buyer && k.buyers.length && clients.length && !everyone(k.buyers, clients)) out.push({ term: 'Buyer', contract: k.buyers.join(', '), held: clients.join(', ') });
  return out;
}

/** "title number, price": as a task's title says it. */
export const mismatchWords = (ms: TermMismatch[]): string => ms.map((m) => m.term.toLowerCase()).join(', ');
