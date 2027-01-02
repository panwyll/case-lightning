/**
 * Title numbers, several to a purchase. One house can be sold under two registers (the house, and a strip of garden bought
 * later), and the contract and the transfer list both in one line. A document is right when every number it gives is on a
 * register held, and the contract gives every register held.
 */
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The title numbers in a line: "ON123456 & ON 123457", "ON 123 456". Words that are not a number ("not stated") give none. */
export const titleNumbersIn = (v: string | null | undefined): string[] =>
  [...new Set(((v ?? '').toUpperCase().match(/\b[A-Z]{1,4}\s?\d{1,8}(?:\s\d{1,4})*\b|\b\d{4,8}\b/g) ?? []).map(plain))];

/** The registers held on a case: the title and any second title beside it. */
export const titlesHeld = (s: { title: { facts?: { titleNumber?: string | null } | null }; additionalTitles?: Array<{ titleNumber?: string | null }> | null }): string[] =>
  [...new Set([s.title.facts?.titleNumber, ...(s.additionalTitles ?? []).map((t) => t.titleNumber)].filter((t): t is string => !!t && /\d/.test(t)).map(plain))];

/** What is wrong with the numbers a document gives: on no register held, or a register it leaves out. Nothing held: nothing to say. */
export function titleNumberSlips(given: string | null | undefined, held: string[]): { unknown: string[]; missing: string[] } {
  const has = titleNumbersIn(given);
  if (!held.length || !has.length) return { unknown: [], missing: [] };
  return { unknown: has.filter((n) => !held.includes(n)), missing: held.filter((n) => !has.includes(n)) };
}
