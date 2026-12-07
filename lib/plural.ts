/**
 * English plurals for on-screen counts, shared by the server and the browser: "1 entry", "3 entries",
 * "2 searches", "1 query", "4 people". Never `${n} ${word}s`, which writes "entrys" and "1 queries".
 */
const IRREGULAR: Record<string, string> = {
  person: 'people', child: 'children', man: 'men', woman: 'women', foot: 'feet', analysis: 'analyses', basis: 'bases',
  criterion: 'criteria', datum: 'data', life: 'lives', leaf: 'leaves', half: 'halves', shelf: 'shelves', proof: 'proofs', roof: 'roofs', chief: 'chiefs',
  // Same in both.
  series: 'series', sheep: 'sheep', funds: 'funds', premises: 'premises', means: 'means',
};

/** One word's plural, keeping its first letter's case: entry → entries, search → searches, Day → Days, person → people. */
function pluralWord(w: string): string {
  const low = w.toLowerCase();
  const keep = (p: string) => (w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase() ? p.charAt(0).toUpperCase() + p.slice(1) : p);
  if (IRREGULAR[low]) return keep(IRREGULAR[low]);
  // An acronym (PSC, ID, TR1): just an s.
  if (/^[A-Z0-9]{2,}$/.test(w)) return `${w}s`;
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  if (/[^aeiou]o$/i.test(w) && !/(photo|memo|logo|info|pro|euro|video|studio|radio)$/i.test(w)) return `${w}es`;
  if (/[^f]fe$/i.test(w)) return `${w.slice(0, -2)}ves`;
  return `${w}s`;
}

/**
 * A noun phrase's plural: the head noun changes ("working day" → "working days", "special condition" → "special
 * conditions", "proof of funds form" stays on "form", "point of law" → "points of law").
 */
export function plural(one: string): string {
  const of = /^(\S+)( of .+)$/.exec(one);
  if (of && !/ (form|request|statement|check)s?$/.test(one)) return `${pluralWord(of[1])}${of[2]}`;
  const m = /^(.*?)(\S+)$/.exec(one);
  return m ? `${m[1]}${pluralWord(m[2])}` : one;
}

/** "1 entry", "3 entries", "no entries"; `many` overrides the plural where the phrase needs it. */
export function count(n: number, one: string, many: string = plural(one)): string {
  return `${n} ${n === 1 ? one : many}`;
}
