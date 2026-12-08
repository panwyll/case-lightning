/**
 * A warning's title says what is wrong in a few words ("Address mismatch"); the particulars go under it, one line each
 * ("Proof of address: Flat 2, 41 Cardigan Road", "Given at instruction: 9 Elmete Grove"). Register and condition codes
 * (B3, C1.1, SC2) are the reader's working, not the client's words, and are dropped. Every warning on a review passes
 * through here (decision-context.ts), whichever check wrote it.
 */
import type { ChecklistItem } from './context';

type Ev = ChecklistItem['evidence'][number];

const cap = (t: string) => t.trim().replace(/^./, (c) => c.toUpperCase());
/** "B3: …", "C1.1: …", "SC2: …", "E2: …": a register entry's or a condition's code at the front of a line. */
export const dropCode = (t: string) => t.replace(/^\s*(?:[A-Z]{1,3}\d+(?:\.\d+)*|ISS-\d+(?:-E\d+)?)\s*[:\-–]\s*/, '');
/** "Restriction: RESTRICTION: No disposition…" → "Restriction: No disposition…". */
const dedupeLabel = (t: string) => t.replace(/^(\w[\w ]{0,30}):\s*\1:\s*/i, '$1: ');
const splitList = (t: string) => t.split(/;\s+/).map((x) => cap(x.replace(/\.$/, ''))).filter(Boolean);

interface Split { title: string; details: string[] }

const RULES: Array<[RegExp, (m: RegExpMatchArray) => Split]> = [
  [/^possible pep match:?\s*(.*)$/i, (m) => ({ title: 'Possible PEP match', details: m[1] ? [cap(m[1])] : [] })],
  [/proof of address \((.+?)\) is not the address given(?: at instruction)?(?:\s*\((.+?)\))?\.?$/i, (m) => ({ title: 'Address mismatch', details: [`Proof of address: ${m[1]}`, ...(m[2] ? [`Given at instruction: ${m[2]}`] : [])] })],
  [/^restriction:\s*(.*)$/i, (m) => ({ title: 'Restriction on the title', details: [cap(m[1])] })],
  [/^it does not cover (\d+) (enquir(?:y|ies)):\s*(.*)$/i, (m) => ({ title: `Report leaves out ${m[1]} ${m[2]}`, details: splitList(m[3]) })],
  [/^it does not cover (.+)$/i, (m) => ({ title: 'Report leaves things out', details: splitList(m[1]) })],
  [/^it does not (?:state|give) the (.+?)(?: \((.+)\))?$/i, (m) => ({ title: `${cap(m[1])} missing from the report`, details: m[2] ? [`On file: ${m[2]}`] : [] })],
  [/^it does not report the (.+)$/i, (m) => ({ title: 'Searches missing from the report', details: splitList(m[1].replace(/ and /g, '; ')) })],
  [/^the report must tell the client these are still outstanding:\s*(.*)$/i, (m) => ({ title: 'Report must list what is outstanding', details: splitList(m[1]) })],
  [/^the title number on the contract \((\S+)\) is not the one on the official copies \((\S+)\)/i, (m) => ({ title: 'Title number mismatch', details: [`Contract: ${m[1]}`, `Official copies: ${m[2]}`] })],
  [/^completion date (.+?) is after the mortgage offer runs out(?: on)? (.+)$/i, (m) => ({ title: 'Completion after the offer expires', details: [`Completion: ${m[1]}`, `Offer expires: ${m[2]}`] })],
  [/^notice to complete cut to (.+)$/i, (m) => ({ title: 'Shorter notice to complete', details: [cap(m[1])] })],
  [/^deposit of (.+)$/i, (m) => ({ title: 'Deposit below 10%', details: [cap(m[1])] })],
];

/** A long finding as a short title and its particulars; null when it is short enough already. */
export function splitFinding(text: string): Split | null {
  const t = dropCode(text).trim();
  for (const [re, f] of RULES) { const m = t.match(re); if (m) return f(m); }
  if (t !== text.trim() && t.length <= 70) return { title: cap(t), details: [] };
  // "Label: the rest" with a short label: the label is the title.
  const lab = /^([^:]{3,45}):\s+(.{20,})$/.exec(t);
  if (t.length > 70 && lab && !/\d{1,2}:\d{2}/.test(lab[1])) return { title: cap(lab[1]), details: [cap(lab[2])] };
  return null;
}

const cleanEv = (e: Ev): Ev => ({ ...e, text: dedupeLabel(dropCode(e.text)) });

export function concise(items: ChecklistItem[]): ChecklistItem[] {
  return items.map((it) => {
    const evidence = it.evidence.map(cleanEv);
    if (it.status !== 'flag') return { ...it, evidence };
    const sp = splitFinding(it.text);
    if (!sp) return { ...it, text: dropCode(it.text), evidence };
    const have = new Set(evidence.map((e) => e.text.trim().toLowerCase()));
    const extra = sp.details.filter((d) => !have.has(d.trim().toLowerCase())).map((d): Ev => ({ text: d, warn: true, ...(it.link ? { documentId: it.link.documentId, page: it.link.page ?? null, quote: it.link.quote ?? null } : {}) }));
    return { ...it, text: sp.title, evidence: [...extra, ...evidence] };
  });
}
