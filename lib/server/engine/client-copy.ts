/**
 * The client's copy of a checked draft (the report on title, the completion statement).
 *
 * The engine files a draft for the reviewer (draft-check.ts renderChecked): a DRAFT heading, [n] source numbers after each
 * sentence, [NOT ON FILE: …] round every claim no document states, and the SOURCES / NOT FROM THE FILE / "Sources:" /
 * POINTS FOR THE CONVEYANCER TO CONFIRM lists. Those are for the person approving it, never for the client.
 *
 * `clientCopy` takes them out. It does NOT fill or remove a gap: a [CONVEYANCER TO CONFIRM] or [TO CONFIRM] stays where
 * it is, for a person to fill in on the decision (the outbound rule `no_markers` holds a send that still has one).
 *
 * Pure and dependency-free, so the review panel can use `copyGaps` too.
 */

const DRAFT_PAREN = /\s*\(DRAFT\b[^)\n]*\)/;
/** The reviewer's lists: each runs from its heading to the next blank line. */
const REVIEW_BLOCK = /^\s*(SOURCES|NOT FROM THE FILE|POINTS FOR THE CONVEYANCER TO CONFIRM)\s*$/;
/** A section's own source line (ai.ts assembleReport). */
const SOURCES_LINE = /^\s*Sources:\s/;
/** The completion statement's note to the reviewer about the source list below it. */
const REVIEWER_NOTE = /^\s*Every figure above is taken from a document on the file\b/;
const CITATION = /[ \t]?\[\d+(?:,\s?\d+)*\](?=[\s.,;:)]|$)/g;
const NOT_ON_FILE = /\[NOT ON FILE: ([^\]]*)\]/g;
/** A gap only a person can fill. */
export const GAP_RE = /\[(?:CONVEYANCER )?TO CONFIRM\]/g;

/** The draft as the client reads it: no DRAFT heading, no source numbers or lists, the struck claims unwrapped; gaps stay. */
export function clientCopy(checkedText: string): string {
  const out: string[] = [];
  let skipping = false;
  for (const raw of checkedText.replace(/\r\n/g, '\n').split('\n')) {
    if (skipping) {
      if (!raw.trim()) skipping = false;
      continue;
    }
    if (REVIEW_BLOCK.test(raw)) { skipping = true; continue; }
    if (SOURCES_LINE.test(raw) || REVIEWER_NOTE.test(raw)) continue;
    let line = raw;
    if (DRAFT_PAREN.test(line)) {
      line = line.replace(DRAFT_PAREN, '');
      // The report's own heading: the Word document carries the firm's heading, so the line goes altogether.
      if (/^\s*REPORT ON TITLE\s*$/i.test(line) || !line.trim()) continue;
    }
    line = line.replace(NOT_ON_FILE, '$1').replace(CITATION, '');
    out.push(line.replace(/[ \t]+$/, ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Every gap a person must fill before the copy can go: the marker and the line it is on (trimmed, shortened). */
export function copyGaps(text: string): Array<{ marker: string; line: string }> {
  const out: Array<{ marker: string; line: string }> = [];
  for (const raw of text.split('\n')) {
    for (const m of raw.matchAll(GAP_RE)) {
      const line = raw.replace(/\s{2,}/g, ' ').trim();
      out.push({ marker: m[0], line: line.length > 120 ? `${line.slice(0, 117)}…` : line });
    }
  }
  return out;
}

/** One plain sentence naming the gaps (for a held send's task): "the report still has 2 gaps to fill: “…”; “…”". */
export function gapsReason(what: string, text: string): string | null {
  const gaps = copyGaps(text);
  if (!gaps.length) return null;
  // No ")." inside: the held-send wording is read back up to the first one (comms/errors.ts).
  const lines = [...new Set(gaps.map((g) => g.line.replace(/\)\./g, ')')))];
  const shown = lines.slice(0, 6).map((l) => `“${l}”`).join('; ');
  return `the ${what} still has ${gaps.length} gap${gaps.length === 1 ? '' : 's'} a person must fill in before it goes to the client: ${shown}${lines.length > 6 ? ` and ${lines.length - 6} more` : ''}`;
}

/**
 * Every claim the draft check could not find on the file ([NOT ON FILE: x]), once each, with the sentence it is in and a
 * checklist line for the reviewer: the client copy states it plainly, so each needs a person's answer before Approve.
 */
export function notOnFileClaims(checkedText: string): Array<{ claim: string; sentence: string; line: string }> {
  const out: Array<{ claim: string; sentence: string; line: string }> = [];
  const seen = new Set<string>();
  for (const raw of checkedText.split('\n')) {
    for (const m of raw.matchAll(NOT_ON_FILE)) {
      const claim = m[1].trim();
      if (!claim || seen.has(claim)) continue;
      seen.add(claim);
      const sentence = raw.replace(NOT_ON_FILE, '$1').replace(CITATION, '').replace(/\s{2,}/g, ' ').trim();
      const short = sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
      out.push({ claim, sentence, line: `Not on the file: “${claim}” (in “${short}”). Say where it comes from, or correct it in the Client Copy` });
    }
  }
  return out;
}
