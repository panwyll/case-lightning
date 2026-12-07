/**
 * Warnings on a review (docs/spec/decisions.md): every flagged line on a decision's checklist needs the person's
 * answer before they can approve it, saying why it is fine. The answers go on the record with the decision. Asking
 * for more, escalating or rejecting needs no per-warning answer: those options do not let the step through.
 */
import type { DecisionKind } from './types';

export type WarningAnswer = { text: string; answer: string };

/** A note is decided line by line. A proposal's warnings are its file's outbound rules (outbound-rules.ts): answered like any other. */
const NO_WARNINGS: ReadonlySet<DecisionKind> = new Set<DecisionKind>(['note_actions']);

export const warningsApply = (kind: DecisionKind): boolean => !NO_WARNINGS.has(kind);

/** At least a few words: "ok" is not a reason. */
export const MIN_ANSWER = 5;

/** The flagged lines with no usable answer. */
export function unanswered(checklist: ReadonlyArray<{ text: string; status: string }>, answers: ReadonlyArray<WarningAnswer> | null | undefined): string[] {
  const given = new Map((answers ?? []).map((a) => [a.text, a.answer.trim()]));
  return checklist.filter((c) => c.status === 'flag').map((c) => c.text).filter((t) => (given.get(t) ?? '').length < MIN_ANSWER);
}

/** The note stored with an approval: the person's own note, then each warning and why it is fine. */
export function noteWithAnswers(note: string | null | undefined, checklist: ReadonlyArray<{ text: string; status: string }>, answers: ReadonlyArray<WarningAnswer> | null | undefined): string | null {
  const given = new Map((answers ?? []).map((a) => [a.text, a.answer.trim()]));
  const lines = checklist.filter((c) => c.status === 'flag' && given.get(c.text)).map((c) => `${c.text}: ${given.get(c.text)}`);
  const own = note?.trim() || '';
  if (!lines.length) return own || null;
  return [own, lines.length ? `Warnings dealt with:\n${lines.map((l) => `- ${l}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
}
