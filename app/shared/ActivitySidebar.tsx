'use client';
/**
 * Activity: what people have just done, newest first, each with Undo while it can still be taken back (docs/spec/undo.md).
 * A tab on the right edge of Tasks and of a case, in the style of the demo's Emails and WhatsApp tabs, which it sits under.
 * Messages wait two minutes before they go; the row counts down and Undo stops them.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import type { Activity } from '@/lib/server/activity';
import { ChevronRight, History } from '@/app/shared/icons';
import { paths } from '@/lib/paths';
import { api } from './engine/api';

const TOP = 56;
const CSS = `
@media (min-width:821px){.sh-main{padding-right:54px!important}}
@media (min-width:1240px){body:has(.ac-panel.push) .sh-main{padding-right:346px!important}}
.ac-tab{position:fixed;right:0;z-index:40;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 7px;border:0;border-radius:10px 0 0 10px;background:#1c1530;color:#fff;font:800 12.5px/1 var(--font-manrope),system-ui,sans-serif;cursor:pointer}
.ac-tab .v{writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.02em}
.ac-tab .n{min-width:18px;height:18px;border-radius:9px;background:#fff;color:#1c1530;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
.ac-tab:focus-visible,.ac-panel button:focus-visible{outline:2px solid #5A27E0;outline-offset:2px}
.ac-panel{position:fixed;right:0;top:${TOP}px;bottom:0;width:332px;max-width:100vw;z-index:44;background:#fff;border-left:1px solid #e2dcf5;box-shadow:-8px 0 24px rgba(28,21,48,.08);display:flex;flex-direction:column;box-sizing:border-box}
.ac-head{display:flex;align-items:center;padding:12px 14px;border-bottom:1px solid #e8eaf0;font-size:15px;font-weight:800;color:#0f172a}
.ac-fold{margin-left:auto;border:1px solid #d0d5dd;background:#fff;border-radius:8px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#0f172a}
.ac-list{flex:1;overflow-y:auto;min-height:0}
.ac-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;padding:10px 14px;border-bottom:1px solid #f1f5f9;align-items:start}
.ac-row b{font-size:13px;font-weight:700;line-height:1.35;color:#0f172a;overflow-wrap:anywhere}
.ac-row a{font-size:12px;color:#5A27E0;font-weight:600;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ac-row a:hover{text-decoration:underline}
.ac-row .m{font-size:12px;color:#64748b}
.ac-row .s{font-size:12px;font-weight:700;color:#64748b;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.ac-row .s.waiting{color:#b45309}.ac-row .s.failed{color:#b91c1c}.ac-row .s.sent{color:#15803d}
.ac-row.undone b{text-decoration:line-through;color:#64748b}
.ac-undo{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:5px 12px;font:700 12.5px var(--font-manrope),system-ui,sans-serif;cursor:pointer;justify-self:end;grid-row:span 2;align-self:center}
.ac-undo:hover{background:#f5f3ff}.ac-undo:disabled{opacity:.55;cursor:default}
.ac-row .g{grid-row:span 2}
.ac-err{grid-column:1/-1;font-size:12px;font-weight:600;color:#b91c1c}
.ac-none{padding:16px 14px;font-size:13px;color:#64748b}
`;
const when = (iso: string): string => {
  const d = new Date(iso), t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${t}`;
};
const left = (iso: string, now: number): string => {
  const s = Math.ceil((new Date(iso).getTime() - now) / 1000);
  return s > 0 ? `Sends In ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Sending';
};
const WORD: Record<Activity['state'], string> = { waiting: 'Sending', sent: 'Sent', failed: 'Not Sent', done: '', undone: 'Undone' };

export function ActivitySidebar({ demo }: { demo: boolean }) {
  const path = usePathname() ?? '', tab = useSearchParams()?.get('tab');
  const onCase = path.startsWith(paths.matter('')) ? path.slice(paths.matter('').length).match(/^[0-9a-f-]{36}/i)?.[0] ?? null : null;
  const here = !!onCase || (path === paths.admin && (!tab || tab === 'mywork'));
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Activity[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ id: string; text: string } | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      // Never from the read cache: what is waiting changes by the second.
      const res = await fetch(`/api/v1/activity${onCase ? `?matter=${onCase}` : ''}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) return;
      const r = (await res.json()) as { items: Activity[] };
      if (mine === seq.current) { setItems(r.items); setNow(Date.now()); }
    } catch { /* keeps what it had; the next look tries again */ }
  }, [onCase]);
  useEffect(() => {
    if (!here) return;
    void load();
    let soon: Array<ReturnType<typeof setTimeout>> = [];
    // Twice: once for what was done, once for the messages it goes on to write.
    const again = () => { soon.forEach(clearTimeout); soon = [setTimeout(() => void load(), 500), setTimeout(() => void load(), 4_000)]; };
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    window.addEventListener('conveyi:counts', again);
    window.addEventListener('conveyi:tasks-changed', again);
    return () => { clearInterval(t); soon.forEach(clearTimeout); window.removeEventListener('conveyi:counts', again); window.removeEventListener('conveyi:tasks-changed', again); };
  }, [here, load]);
  const waiting = items?.filter((i) => i.state === 'waiting') ?? [];
  const next = waiting.map((i) => i.sendsAt).filter((x): x is string => !!x).sort()[0] ?? null;
  // The list is read again as each message falls due, which is also what sends it where no minute job runs.
  useEffect(() => {
    if (!here || !next) return;
    const t = setTimeout(() => void load(), Math.max(2_000, new Date(next).getTime() - Date.now() + 1_500));
    return () => clearTimeout(t);
  }, [here, next, load, items]);
  useEffect(() => {
    if (!open || !next) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, next]);
  const undo = async (i: Activity) => {
    setBusy(i.id); setErr(null);
    try { await api(`/activity/${i.id}/undo`, { method: 'POST' }); window.dispatchEvent(new Event('conveyi:tasks-changed')); window.dispatchEvent(new Event('conveyi:undone')); }
    catch (e: unknown) { setErr({ id: i.id, text: e instanceof Error ? e.message : 'It was unsuccessful.' }); }
    finally { await load(); setBusy(null); }
  };
  if (!here) return null;
  return (
    <>
      <style>{CSS}</style>
      {!open && (
        <button type="button" className="ac-tab" style={{ top: TOP + 96 + (demo ? 236 : 0) }} onClick={() => { setOpen(true); void load(); }} aria-label={`Open Activity${waiting.length ? `, ${waiting.length} sending` : ''}`}>
          <History size={16} /><span className="v">Activity</span>{waiting.length > 0 && <span className="n">{waiting.length}</span>}
        </button>
      )}
      {open && (
        <aside className={`ac-panel${onCase ? '' : ' push'}`} aria-label="Activity">
          <div className="ac-head">Activity<button type="button" className="ac-fold" onClick={() => setOpen(false)} aria-label="Close Activity"><ChevronRight size={16} /></button></div>
          <div className="ac-list">
            {items?.length === 0 && <div className="ac-none">No Activity</div>}
            {items?.map((i) => (
              <div key={i.id} className={`ac-row ${i.state}`}>
                <b>{i.title}</b>
                <span className={`s ${i.state}`}>{i.state === 'waiting' && i.sendsAt ? left(i.sendsAt, now) : WORD[i.state]}</span>
                {onCase ? <span className="m">{i.who} · {when(i.at)}</span> : <a href={paths.matter(i.matterId)}>{i.address ?? i.matterRef ?? 'Case'}</a>}
                {i.canUndo ? <button type="button" className="ac-undo" disabled={busy !== null} onClick={() => void undo(i)}>{busy === i.id ? 'Undoing…' : 'Undo'}</button> : <span className="g" />}
                {!onCase && <span className="m">{i.who} · {when(i.at)}</span>}
                {err?.id === i.id && <span className="ac-err">{err.text}</span>}
              </div>
            ))}
          </div>
        </aside>
      )}
    </>
  );
}
