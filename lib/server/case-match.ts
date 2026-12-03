/**
 * Whether two records are the same conveyance: a case from the firm's case system (InTouch, LEAP) and one found in its
 * mailbox, whichever arrived first. Read when both sources come in at onboarding, so a case is never made twice.
 *
 *   same       the firm's own reference on both; or the same property (the postcode and the house, or the street and a
 *              client's name); or the postcode and a client's name
 *   maybe      the same postcode, or the same street, and nothing else to go on: a person decides
 *   different  anything else, and always when the postcode, the house or the flat differs
 *
 * Never "same" on a name alone or on a postcode alone. Pure: the callers load the cases.
 */
import { normaliseAddressText, streetKeyOf } from './mail/address-match';

export interface CaseFacts {
  id?: string;
  address?: string | null;
  postcode?: string | null;
  /** Clients, buyers and sellers, as written ("Mr J Smith & Mrs A Smith", "Acme Ltd"). */
  names?: string[];
  /** The firm's own references for the case. */
  refs?: string[];
}

export type Sameness = 'same' | 'maybe' | 'different';

const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/gi;
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'lady', 'lord', 'rev']);
const COMPANY = /\b(ltd|limited|llp|plc|company|co|group|holdings|properties|estates|trust)\b/;

function postcodesOf(f: CaseFacts): Set<string> {
  const out = new Set<string>();
  for (const text of [f.postcode ?? '', f.address ?? '']) for (const m of text.matchAll(POSTCODE)) out.add(`${m[1]}${m[2]}`.toUpperCase());
  return out;
}

/** "Flat 2", "Apartment 14b", "Unit 3": the flat within a building, where the address names one. */
function flatOf(address: string | null | undefined): string | null {
  const m = normaliseAddressText(address ?? '').match(/\b(?:flat|apartment|apt|unit|maisonette)\s+([0-9]{1,4}[a-z]?|[a-z])\b/);
  return m ? m[1] : null;
}

/** Surnames, and whole company names: what two records of one client have in common however each wrote it. */
export function nameKeys(names: string[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const raw of names ?? []) {
    const whole = normaliseAddressText(raw);
    if (!whole) continue;
    if (COMPANY.test(whole)) { out.add(whole.replace(new RegExp(COMPANY.source, 'g'), '').replace(/\s+/g, ' ').trim()); continue; }
    // "Mr J Bloggs & Mrs A Smith-Jones": each person, then their surname (a double-barrelled one whole).
    for (const person of raw.split(/\s*&\s*|\s+and\s+/i)) {
      const words = person.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((w) => w && !TITLES.has(w));
      const last = words.at(-1);
      if (last && last.length >= 2 && /[a-z]/.test(last)) out.add(last);
    }
  }
  out.delete('');
  return out;
}

function refKeys(f: CaseFacts): Set<string> {
  const out = new Set<string>();
  for (const r of f.refs ?? []) {
    const k = (r ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (k.length >= 4 && /\d/.test(k)) out.add(k);
  }
  return out;
}

const shares = <T>(a: Set<T>, b: Set<T>) => [...a].some((x) => b.has(x));

export function sameCase(a: CaseFacts, b: CaseFacts): Sameness {
  const pa = postcodesOf(a), pb = postcodesOf(b);
  const postcodeSame = shares(pa, pb);
  const postcodeDiffers = pa.size > 0 && pb.size > 0 && !postcodeSame;
  const sa = streetKeyOf(a.address)?.key ?? null, sb = streetKeyOf(b.address)?.key ?? null;
  const houseSame = !!sa && sa === sb;
  const houseDiffers = !!sa && !!sb && sa !== sb;
  const fa = flatOf(a.address), fb = flatOf(b.address);
  const flatDiffers = !!fa && !!fb && fa !== fb;
  const nameSame = shares(nameKeys(a.names), nameKeys(b.names));

  if (shares(refKeys(a), refKeys(b))) return postcodeDiffers || houseDiffers || flatDiffers ? 'maybe' : 'same';
  if (postcodeDiffers || houseDiffers || flatDiffers) return 'different';
  if (postcodeSame && houseSame) return 'same';
  if (houseSame && nameSame) return 'same';
  if (postcodeSame && nameSame) return 'same';
  if (postcodeSame || houseSame) return 'maybe';
  return 'different';
}

/** The one case among `cases` that is the same as `facts`, and those that might be. Two "same" is no answer: both are maybes. */
export function findSameCase<T extends CaseFacts>(facts: CaseFacts, cases: T[]): { same: T | null; maybe: T[] } {
  const same: T[] = [], maybe: T[] = [];
  for (const c of cases) {
    const r = sameCase(facts, c);
    if (r === 'same') same.push(c);
    else if (r === 'maybe') maybe.push(c);
  }
  if (same.length === 1) return { same: same[0], maybe };
  return { same: null, maybe: [...same, ...maybe] };
}
