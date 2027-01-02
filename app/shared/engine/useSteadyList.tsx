'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader } from '@/app/shared/icons';
import { BUSY_CSS } from './BusyButton';
import { hold, tidy, type Mark, type SteadyList, type SteadyRow } from './steady';

export type { SteadyRow };

/** Scrolled this far since the last thing happened: the person has moved on, and the list can be tidied. */
const MOVED = 48;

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
  return <span className={`st-done${gone.busy ? ' busy' : gone.word === 'Cleared' ? ' quiet' : ''}`} role="status">{gone.busy ? <Loader size={16} className="bb-spin" /> : <Check size={16} />}{gone.word}</span>;
}
export function NewTasks({ n, onShow }: { n: number; onShow: () => void }) {
  return n > 0 ? <button type="button" className="st-new" onClick={onShow}>Show New Tasks</button> : null;
}

/**
 * The list kept still (steady.ts). `view` names the list being looked at (its sort, search and person): a change of it is a
 * new list. `frozen` keeps it still whatever happens (a task is open, or a form half filled).
 */
export function useSteadyList<T>({ fresh, view, keyOf, likeOf, frozen = false }: { fresh: T[] | null; view: string; keyOf: (t: T) => string; likeOf: (t: T) => string; frozen?: boolean }): {
  rows: SteadyRow<T>[]; held: number; mark: (key: string, word: string, busy?: boolean) => void; unmark: (key: string) => void; show: () => void;
} {
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(() => new Map());
  const [round, setRound] = useState(0);
  const last = useRef<{ view: string; round: number; list: SteadyList<T> } | null>(null);
  const list = useMemo<SteadyList<T>>(() => {
    if (!fresh) return { rows: [], held: 0 };
    const was = last.current;
    const next = was && was.view === view && was.round === round && was.list.rows.length ? hold(was.list.rows, fresh, keyOf, likeOf, marks) : tidy(fresh, keyOf, marks, Date.now());
    last.current = { view, round, list: next };
    return next;
  }, [fresh, view, round, marks]); // eslint-disable-line react-hooks/exhaustive-deps
  // A page can hold more than one list (a case's steps and its decisions): they are tidied together.
  const show = useCallback(() => { window.dispatchEvent(new Event('conveyi:tidy')); }, []);
  useEffect(() => { const on = () => setRound((n) => n + 1); window.addEventListener('conveyi:tidy', on); return () => window.removeEventListener('conveyi:tidy', on); }, []);
  const mark = useCallback((key: string, word: string, busy = false) => setMarks((cur) => new Map(cur).set(key, { word, busy, at: Date.now() })), []);
  const unmark = useCallback((key: string) => setMarks((cur) => { if (!cur.has(key)) return cur; const n = new Map(cur); n.delete(key); return n; }), []);

  const untidy = list.held > 0 || list.rows.some((r) => r.gone && !r.gone.busy);
  const busy = list.rows.some((r) => r.gone?.busy);
  const ready = untidy && !busy && !frozen;
  // By a scroll of the person's own: the wheel, a finger, a key or the scrollbar. Our own correction of the page's place is not one.
  useEffect(() => {
    if (!ready) return;
    let from = window.scrollY, byHand = false;
    const hand = () => { byHand = true; };
    const scrolled = () => { if (!byHand) { from = window.scrollY; return; } if (Math.abs(window.scrollY - from) > MOVED) show(); };
    const keys = (e: KeyboardEvent) => { if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key)) hand(); };
    const bar = (e: MouseEvent) => { if (e.clientX >= document.documentElement.clientWidth) hand(); };
    window.addEventListener('wheel', hand, { passive: true }); window.addEventListener('touchmove', hand, { passive: true });
    window.addEventListener('keydown', keys); window.addEventListener('mousedown', bar); window.addEventListener('scroll', scrolled, { passive: true });
    return () => { window.removeEventListener('wheel', hand); window.removeEventListener('touchmove', hand); window.removeEventListener('keydown', keys); window.removeEventListener('mousedown', bar); window.removeEventListener('scroll', scrolled); };
  }, [ready, show]);
  // Out of sight: tidied before they look again.
  useEffect(() => {
    if (!ready) return;
    const away = () => { if (document.visibilityState === 'hidden') show(); };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, [ready, show]);
  return { rows: list.rows, held: list.held, mark, unmark, show };
}
