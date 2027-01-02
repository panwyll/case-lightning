/**
 * A list of tasks that never moves under the person's hand (docs/spec/ui.md, "Nothing moves").
 * A task dealt with stays in its place, on one line, saying what was done ("Sent"). A task that has gone for another
 * reason says so in its place too. New ones wait to be let in. All of it is tidied when the person scrolls, changes the
 * sort, filter or page, or comes back to the tab: never between one click and the next.
 */
export interface Mark { word: string; busy: boolean; at: number }
export interface SteadyRow<T> { key: string; item: T; /** Dealt with: what its line says. */ gone: { word: string; busy: boolean } | null }
export interface SteadyList<T> { rows: SteadyRow<T>[]; /** New ones not shown yet. */ held: number }

/** How long a task dealt with here is kept off the list while the server still names it (a slow reload cannot bring it back). */
const TRUST = 120_000;

/** The tidy list: what the server has, in the order asked for, without what was dealt with here. */
export function tidy<T>(fresh: T[], keyOf: (t: T) => string, marks: ReadonlyMap<string, Mark>, now: number): SteadyList<T> {
  return { rows: fresh.filter((t) => { const m = marks.get(keyOf(t)); return !m || (!m.busy && now - m.at > TRUST); }).map((item) => ({ key: keyOf(item), item, gone: null })), held: 0 };
}

/**
 * The same rows in the same places, with what each now says. A new task takes the place of one of its own kind on the same
 * case that has just gone (an update to the client written again with more in it); any other new one is held.
 */
export function hold<T>(prev: SteadyRow<T>[], fresh: T[], keyOf: (t: T) => string, likeOf: (t: T) => string, marks: ReadonlyMap<string, Mark>): SteadyList<T> {
  const byKey = new Map(fresh.map((t) => [keyOf(t), t]));
  const shown = new Set(prev.map((r) => r.key));
  const arrived = fresh.filter((t) => !shown.has(keyOf(t)) && !marks.has(keyOf(t)));
  const rows = prev.map((r): SteadyRow<T> => {
    const m = marks.get(r.key), now = byKey.get(r.key);
    if (m) return { key: r.key, item: now ?? r.item, gone: { word: m.word, busy: m.busy } };
    if (now) return { key: r.key, item: now, gone: null };
    const at = arrived.findIndex((t) => likeOf(t) === likeOf(r.item));
    if (at >= 0) { const [t] = arrived.splice(at, 1); return { key: keyOf(t), item: t, gone: null }; }
    return { key: r.key, item: r.item, gone: r.gone && !r.gone.busy ? r.gone : { word: 'Cleared', busy: false } };
  });
  return { rows, held: arrived.length };
}
