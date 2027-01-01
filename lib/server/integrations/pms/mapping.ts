/**
 * Reading a case system's matter the same way whichever system it came from: is it conveyancing, which side, which
 * tenure, where is the property, who is each party. Clio and Actionstep are used across every area of law, so a
 * firm's probate and litigation matters must never come across.
 */
import { deedJobIn, type DeedJobId } from '../../engine/deed-jobs';
import type { TransactionType } from '../../engine/types';
import type { PmsMatter, PmsPartyRole, PmsPracticeArea } from './types';

const CONVEYANCING = /convey|property|real\s*estate|residential|purchase|sale|remortgage|re-mortgage|transfer\s+of\s+equity|leasehold|freehold|plot|lease\s+(?:extension|variation)|stair\s?cas|first\s+registration|enfranchis|declaration\s+of\s+trust/i;
const NOT_CONVEYANCING = /probate|estate\s+admin|wills?\b|litigation|family|divorce|employment|immigration|criminal|personal\s+injury|lpa|power\s+of\s+attorney|commercial\s+lease\s+dispute/i;

/**
 * Whether a matter is one CONVEYi takes. With practice areas chosen by the firm: those exactly. Without: by the area's
 * name, and where the matter has no area, by its description.
 */
export function isConveyancing(m: Pick<PmsMatter, 'practiceArea' | 'description'>, chosen: readonly string[]): boolean {
  if (chosen.length) return !!m.practiceArea && chosen.includes(m.practiceArea.id);
  const name = m.practiceArea?.name ?? '';
  if (name) return CONVEYANCING.test(name) && !NOT_CONVEYANCING.test(name);
  return CONVEYANCING.test(m.description) && !NOT_CONVEYANCING.test(m.description);
}

/** The practice areas a firm would pick for conveyancing, read by name, for the settings page's first suggestion. */
export function likelyConveyancingAreas(areas: PmsPracticeArea[]): string[] {
  return areas.filter((a) => CONVEYANCING.test(a.name) && !NOT_CONVEYANCING.test(a.name)).map((a) => a.id);
}

export type Side = 'purchase' | 'sale' | 'remortgage' | 'transfer' | 'deed';

/** A deed or registration with no sale (a lease extension, staircasing), from the description first: the area rarely says. */
export const deedJobOf = (m: Pick<PmsMatter, 'practiceArea' | 'description'>): DeedJobId | null => deedJobIn(m.description) ?? (/\bpurchase\b|\bsale\b|re-?mortgage|transfer/i.test(m.description) ? null : deedJobIn(m.practiceArea?.name ?? ''));

/** Which side of the deal, from the practice area and the description. A sale and purchase is read as the purchase. */
export function sideOf(m: Pick<PmsMatter, 'practiceArea' | 'description'>): Side | null {
  const t = `${m.practiceArea?.name ?? ''} ${m.description}`.toLowerCase();
  if (deedJobOf(m)) return 'deed';
  if (/transfer\s+of\s+equity|\btoe\b/.test(t)) return 'transfer';
  if (/re-?mortgage/.test(t)) return 'remortgage';
  if (/purchase|\bbuy|acquisition/.test(t)) return 'purchase';
  if (/\bsale\b|\bsell|disposal/.test(t)) return 'sale';
  return null;
}

export function tenureOf(m: Pick<PmsMatter, 'practiceArea' | 'description'>): 'leasehold' | 'freehold' | null {
  const t = `${m.practiceArea?.name ?? ''} ${m.description}`.toLowerCase();
  if (/leasehold|\bflat\b|\bapartment\b|\blease\b/.test(t)) return 'leasehold';
  if (/freehold/.test(t)) return 'freehold';
  return null;
}

/** The transaction the engine runs; null where the matter does not say (the engine's default, a freehold purchase). */
export function transactionTypeOf(m: Pick<PmsMatter, 'practiceArea' | 'description'>): TransactionType | null {
  const side = sideOf(m);
  const lease = tenureOf(m) === 'leasehold';
  switch (side) {
    case 'purchase': return lease ? 'leasehold_purchase' : 'freehold_purchase';
    case 'sale': return lease ? 'leasehold_sale' : 'freehold_sale';
    case 'remortgage': return 'remortgage';
    case 'transfer': return 'transfer_of_equity';
    case 'deed': return 'deed_registration';
    default: return null;
  }
}

export const TRACK: Record<Side, 'PURCHASE' | 'SALE' | 'REMORTGAGE'> = { purchase: 'PURCHASE', sale: 'SALE', remortgage: 'REMORTGAGE', transfer: 'PURCHASE', deed: 'PURCHASE' };

const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

export function postcodeIn(text: string | null | undefined): string | null {
  const m = POSTCODE.exec(text ?? '');
  return m ? `${m[1]} ${m[2]}`.toUpperCase() : null;
}

/**
 * The property address in a matter's description, where the firm wrote one ("Purchase of 14 Oak Street, Leeds LS6
 * 2AB"). Only when a postcode is there to anchor it: a description without one is not read as an address.
 */
export function addressFrom(description: string): string | null {
  const pc = POSTCODE.exec(description);
  if (!pc) return null;
  const upto = description.slice(0, pc.index + pc[0].length);
  const lead = /^(?:.*?\b(?:purchase|sale|remortgage|re-mortgage|transfer\s+of\s+equity|extension|variation|staircasing|registration|trust)(?:\s+(?:of|at|re)\b)?\s*[:,-]?\s*)/i.exec(upto);
  const start = lead ? lead[0].length : 0;
  const addr = upto.slice(start).replace(/^[\s:,-]+/, '').replace(/\s+/g, ' ').trim();
  return addr.length >= 6 ? addr.replace(POSTCODE, (_, a: string, b: string) => `${a} ${b}`.toUpperCase()) : null;
}

/** A relationship as the firm wrote it ("Seller's Solicitor", "Lender") read as a party role. */
export function partyRoleOf(raw: string | null | undefined): PmsPartyRole {
  const r = (raw ?? '').toLowerCase();
  if (!r) return 'other';
  if (/solicitor|conveyancer|lawyer|legal/.test(r)) return /lender|bank|mortgage/.test(r) ? 'other' : 'other_side_solicitor';
  if (/agent|estate/.test(r)) return 'agent';
  if (/broker|adviser|advisor|ifa/.test(r)) return 'broker';
  if (/lender|bank|building society|mortgagee/.test(r)) return 'lender';
  if (/seller|vendor|buyer|purchaser|other side|opposing/.test(r)) return 'other_side';
  if (/client|primary/.test(r)) return 'client';
  return 'other';
}

/** One line per name: "Mr John Smith & Mrs Jane Smith" stays as written; an empty one is dropped. */
export function names(...xs: Array<string | null | undefined>): string[] {
  return xs.map((x) => (x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Case notes written into the firm's file: no long dashes, as everywhere CONVEYi writes. */
export function plainLine(s: string): string {
  return s.replace(/\s*[—–]\s*/g, ': ').replace(/→/g, 'to');
}
