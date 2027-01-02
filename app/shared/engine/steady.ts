/**
 * A list of tasks that never moves under the person's hand (docs/spec/ui.md, "Nothing moves").
 * A task dealt with stays in its place, on one line, saying what was done ("Sent"). A task that has gone for another
 * reason says so in its place too. New ones wait to be let in, and come in without taking a finished one away. Finished
 * ones go when the person changes the sort, the search or the page, or presses Refresh.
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
export function hold<T>(prev: SteadyRow<T>[], fresh: T[], keyOf: (t: T) => string, likeOf: (t: T) => string | null, marks: ReadonlyMap<string, Mark>, now = 0, said: (key: string) => string = () => 'Cleared'): SteadyList<T> {
  const byKey = new Map(fresh.map((t) => [keyOf(t), t]));
  const shown = new Set(prev.map((r) => r.key));
  const arrived = fresh.filter((t) => !shown.has(keyOf(t)) && !marks.has(keyOf(t)));
  const rows = prev.map((r): SteadyRow<T> => {
    const held = marks.get(r.key), live = byKey.get(r.key);
    // Still asked for long after it was marked done: it is not done (or it is wanted again), so it is a task again.
    const m = held && live && !held.busy && now - held.at > TRUST ? undefined : held;
    if (m) return { key: r.key, item: live ?? r.item, gone: { word: m.word, busy: m.busy } };
    if (live) return { key: r.key, item: live, gone: null };
    const like = r.gone ? null : likeOf(r.item);
    const at = like == null ? -1 : arrived.findIndex((t) => likeOf(t) === like);
    if (at >= 0) { const [t] = arrived.splice(at, 1); return { key: keyOf(t), item: t, gone: null }; }
    return { key: r.key, item: r.item, gone: r.gone && !r.gone.busy ? r.gone : { word: said(r.key), busy: false } };
  });
  return { rows, held: arrived.length };
}

/** The held ones let in, each after the task it follows in the order asked for. Nothing already shown is taken away or moved. */
export function admit<T>(prev: SteadyRow<T>[], fresh: T[], keyOf: (t: T) => string, marks: ReadonlyMap<string, Mark>): SteadyList<T> {
  const rows = [...prev];
  fresh.forEach((t, i) => {
    const key = keyOf(t);
    if (marks.has(key) || rows.some((r) => r.key === key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0 && !at; j--) at = rows.findIndex((r) => r.key === keyOf(fresh[j])) + 1;
    rows.splice(at, 0, { key, item: t, gone: null });
  });
  return { rows, held: 0 };
}
