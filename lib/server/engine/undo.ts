/** Undo (docs/spec/undo.md): what may be taken back, and taking it back. */
import type { EngineEvent } from './types';

/** Done outside the case the moment it was recorded, or a check a person vouched for: corrected on the case, never undone. */
const NEVER: Partial<Record<EngineEvent['type'], string>> = {
  bank_details_verified: 'A bank details check cannot be undone.',
  bank_details_verification_failed: 'A bank details check cannot be undone.',
  payment_authorised: 'A payment authorisation cannot be undone.',
  search_ordered: 'The search is already with the provider.',
  registry_order_placed: 'The order is already with HM Land Registry.',
  lender_submission_due: 'The lender has still to be told. Record it as submitted.',
  id_check_requested: 'The ID check is already with the provider.',
  signing_envelope_sent: 'The documents are already with the signing provider.',
  matter_created: 'Opening a case cannot be undone.',
};
/** The stand-ins (no provider account) order nothing outside the case: only the message goes, and it is held. */
const STAND_IN = /\b(stub|placeholder)\b/i;
const never = (type: string, provider?: unknown): string | null => (typeof provider === 'string' && STAND_IN.test(provider) ? null : NEVER[type as EngineEvent['type']] ?? null);
export const UNDO_WINDOW_MS = 60 * 60_000;

/** What the case's own log says against it: null when its events can be left out. */
export function undoRefusal(log: EngineEvent[], eventIds: string[]): string | null {
  const mine = new Set(eventIds);
  const events = log.filter((e) => mine.has(e.id));
  if (events.length !== mine.size) return 'Those events are not on this case.';
  if (log.some((e) => e.type === 'action_undone' && (e.payload as { eventIds: string[] }).eventIds.some((id) => mine.has(id)))) return 'Already undone.';
  for (const e of events) { const why = never(e.type, (e.payload as { provider?: unknown }).provider); if (why) return why; }
  if (log.some((e) => !mine.has(e.id) && e.causedByEventId && mine.has(e.causedByEventId))) return 'The case has moved on since.';
  return null;
}

export interface ActionRow { createdAt: Date; doneAt: Date | null; undoneAt: Date | null; blocked: string | null; latest: boolean; holds: string[]; /** Each event's type, with its provider after a bar where it has one. */ types: string[] }
/** Why an action cannot be undone now; null when it can. */
export function actionRefusal(a: ActionRow, now: Date): string | null {
  if (a.undoneAt) return 'Already undone.';
  const age = now.getTime() - a.createdAt.getTime();
  if (!a.doneAt && age < 75_000) return 'Still being processed.';
  if (a.blocked) return a.blocked;
  for (const t of a.types) { const [type, provider] = t.split('|'); const why = never(type, provider); if (why) return why; }
  if (a.holds.some((s) => s !== 'held' && s !== 'cancelled')) return 'Its message has gone.';
  if (!a.holds.length && age > UNDO_WINDOW_MS) return 'More than an hour ago.';
  if (!a.latest) return 'Undo what was done after it first.';
  return null;
}
