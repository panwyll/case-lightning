'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader } from '@/app/shared/icons';
import { BUSY_CSS } from './BusyButton';
import { admit, hold, tidy, type Mark, type SteadyList, type SteadyRow } from './steady';

export type { SteadyRow };

export const STEADY_CSS = `${BUSY_CSS}
.st-done{display:inline-flex;align-items:center;justify-content:flex-end;gap:6px;min-height:31px;padding:0 4px;font-size:12.5px;font-weight:700;color:#15803d;white-space:nowrap}
.st-done.busy{color:#5A27E0}
.st-done.quiet{color:#64748b}
.st-gone .what{color:#64748b!important;font-weight:500!important}
.st-gone .pill{opacity:.55}
.st-new{position:fixed;left:50%;transform:translateX(-50%);bottom:24px;z-index:35;border:0;border-radius:999px;background:#5A27E0;color:#fff;font-family:inherit;font-size:13px;font-weight:700;line-height:1;padding:11px 16px;cursor:pointer;box-shadow:0 6px 20px rgba(28,21,48,.22)}
.st-new:hover{background:#4c1fc4}
`;

/** What a row that has been dealt with says, where its buttons were. */
export function DoneMark({ gone }: { gone: { word: string; busy: boolean } }) {
  return <span className={`st-done${gone.busy ? ' busy' : gone.word === 'Cleared' || gone.word === 'Deleted' ? ' quiet' : ''}`} role="status">{gone.busy ? <Loader size={16} className="bb-spin" /> : <Check size={16} />}{gone.word}</span>;
}
export function NewTasks({ n, onShow }: { n: number; onShow: () => void }) {
  return n > 0 ? <button type="button" className="st-new" onClick={onShow}>Show New Tasks</button> : null;
}

/**
 * The list kept still (steady.ts). `view` names the list being looked at (its sort, search and person): a change of it is a
 * new list. `said` is what a task nobody marked says when it goes (one worked in its open panel is done).
 */
export function useSteadyList<T>({ fresh, view, keyOf, likeOf = () => null, said }: { fresh: T[] | null; view: string; keyOf: (t: T) => string; likeOf?: (t: T) => string | null; said?: (key: string) => string }): {
  rows: SteadyRow<T>[]; held: number; mark: (key: string, word: string, busy?: boolean) => void; unmark: (key: string) => void; show: () => void; clear: () => void;
} {
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(() => new Map());
  const [round, setRound] = useState({ let: 0, clear: 0 });
  const last = useRef<{ view: string; round: { let: number; clear: number }; list: SteadyList<T> } | null>(null);
  const list = useMemo<SteadyList<T>>(() => {
    const was = last.current;
    if (!fresh) return was && was.view === view ? was.list : { rows: [], held: 0 };
    const now = Date.now();
    let next: SteadyList<T>;
    if (!was || was.view !== view || was.round.clear !== round.clear || !was.list.rows.length) next = tidy(fresh, keyOf, marks, now);
    else {
      next = hold(was.list.rows, fresh, keyOf, likeOf, marks, now, said);
      if (was.round.let !== round.let) next = admit(next.rows, fresh, keyOf, marks);
    }
    last.current = { view, round, list: next };
    return next;
  }, [fresh, view, round, marks]); // eslint-disable-line react-hooks/exhaustive-deps
  // A page can hold more than one list (a case's steps and its decisions): new ones are let in, and done ones cleared, together.
  const show = useCallback(() => { window.dispatchEvent(new Event('conveyi:tasks-let-in')); }, []);
  const clear = useCallback(() => { window.dispatchEvent(new Event('conveyi:tasks-clear')); }, []);
  useEffect(() => {
    const letIn = () => setRound((n) => ({ ...n, let: n.let + 1 })), tidied = () => setRound((n) => ({ ...n, clear: n.clear + 1 }));
    // Taken back from Activity: it is a task again, not one dealt with.
    const undone = () => setMarks(new Map());
    window.addEventListener('conveyi:tasks-let-in', letIn); window.addEventListener('conveyi:tasks-clear', tidied); window.addEventListener('conveyi:undone', undone);
    return () => { window.removeEventListener('conveyi:tasks-let-in', letIn); window.removeEventListener('conveyi:tasks-clear', tidied); window.removeEventListener('conveyi:undone', undone); };
  }, []);
  const mark = useCallback((key: string, word: string, busy = false) => setMarks((cur) => new Map(cur).set(key, { word, busy, at: Date.now() })), []);
  const unmark = useCallback((key: string) => setMarks((cur) => { if (!cur.has(key)) return cur; const n = new Map(cur); n.delete(key); return n; }), []);
  return { rows: list.rows, held: list.held, mark, unmark, show, clear };
}
