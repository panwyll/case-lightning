'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PasswordInput } from '@/app/shared/engine/PasswordInput';
import { api } from '@/app/shared/engine/api';
import { House } from '@/app/shared/engine/CaseloadMap';
import { CaseQuickActions } from '@/app/shared/engine/CaseQuickActions';
import { loadIssueCatalogue } from '@/app/shared/engine/IssuesPanel';
import { settledElsewhere } from '@/app/shared/engine/settled';
import { DecisionPanel } from '@/app/shared/engine/DecisionPanel';
import { CaseTodoReview, IssueReview, StepReview } from '@/app/shared/engine/StepReview';
import { BusyButton, UploadButton } from '@/app/shared/engine/BusyButton';
import { AddressAndSend } from '@/app/shared/engine/AddressAndSend';
import { SendPreview } from '@/app/shared/engine/SendPreview';
import { stepActionLabel, STEP_UPLOADS, directStep, uploadForStep, type UploadOutcome, stepDoneWord } from '@/app/shared/engine/stepUploads';
import { PILL_CSS, pillGroup } from '@/lib/pills';
import { DoneMark, NewTasks, STEADY_CSS, useSteadyList } from '@/app/shared/engine/useSteadyList';
import { type WorkItem , KIND_LABEL , pretty , chipLabel , quickApprovable , sendsMessage } from '@/app/shared/engine/types';
import { paths } from '@/lib/paths';
import { useAttention } from '@/app/shared/epa/useAttention';
import { fromTask } from '@/lib/server/epa/taxonomy';
import { SEVERITY_LABEL } from '@/app/shared/engine/severity';
import { ChevronRight, CheckCircle, Loader, Search, X } from '@/app/shared/icons';
import { Waiting, WORK_CSS } from './EngineWork';

/**
 * Tasks: one list. Everything a person has to do, grouped by the case it belongs to, most
 * pressing first. A decision opens in place as the same brief the decision page shows;
 * anything else is a step on the case. Waiting sits underneath and chases itself.
 */
const CSS = `
.tl-msg{font-size:12.5px;font-weight:600;margin-top:4px;color:#92400e}
.tl-msg.ok{color:#15803d}
.tl-step{padding:12px 14px 14px 40px}
.tl-in{border:1px solid #d0d5dd;border-radius:8px;padding:6px 10px;font-size:12.5px;font-family:inherit}
.tl-x{border:1px solid #fecaca;background:#fff;color:#b91c1c;border-radius:8px;padding:6px 10px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;flex:none}
.tl-x:hover{background:#fef2f2;border-color:#fca5a5}
.tl-dis{margin-top:14px;border:1px solid #e6e8ee;border-radius:12px;background:#fff}
.tl-dis > button{display:flex;align-items:center;gap:8px;width:100%;border:0;background:none;padding:10px 14px;font:inherit;font-size:13px;font-weight:800;color:#0f172a;cursor:pointer;text-align:left}
.tl-dis .n{color:#94a3b8;font-weight:600}
.tl-dis-tools{display:flex;gap:10px;flex-wrap:wrap;padding:4px 14px 10px}
.tl-dis-tools label{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#64748b}
.tl-dis-tools select{border:1px solid #d0d5dd;border-radius:8px;padding:5px 10px;font-size:12.5px;font-weight:700;color:#0f172a;background:#fff;cursor:pointer;font-family:inherit}
.tl-dis-row{display:flex;align-items:center;gap:10px;padding:8px 14px;border-top:1px solid #f1f5f9;font-size:13px;color:#334155}
.tl-dis-row .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl-dis-row .m{color:#94a3b8;font-size:12px;white-space:nowrap}
.tl-lab{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#64748b}
.tl-lab select{border:1px solid #d0d5dd;border-radius:8px;padding:5px 10px;font-size:12.5px;font-weight:700;color:#0f172a;background:#fff;cursor:pointer;font-family:inherit}
.tl-q{position:relative;flex:1;min-width:200px;max-width:340px}
.tl-q svg{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:#94a3b8}
.tl-q input{width:100%;box-sizing:border-box;border:1px solid #d0d5dd;border-radius:8px;padding:6px 10px 6px 32px;font-size:12.5px;font-family:inherit}
.tl-q input:focus{outline:2px solid #c4b5fd;border-color:#8b5cf6}
.tl-pend{display:flex;align-items:center;gap:10px;padding:8px 14px 8px 40px;font-size:13px;color:#475569;border-top:1px solid #eceef3}
.tl-pend .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.tl-pend .m{font-size:12px;font-weight:700;color:#5A27E0;white-space:nowrap}
.tl-pend.done,.tl-pend.done .m{color:#15803d}
.tl-pend svg.tl-spin{animation:tl-spin 1s linear infinite;color:#5A27E0}
@keyframes tl-spin{to{transform:rotate(360deg)}}
.tl-pending{background:#fff;border:1px solid #e2dcf5;border-radius:12px;margin:12px 0}
.tl-pending h3{margin:0;padding:8px 14px;font-size:13px;font-weight:800;color:#0f172a;background:#f3f0fb;border-radius:12px 12px 0 0}
.tl-pending .tl-pend{padding-left:14px}
.tl-pending .tl-pend:first-of-type{border-top:0}
.tl-groups{background:#fff;border:1px solid #e2dcf5;border-radius:12px;margin-bottom:12px}
.tl-group:first-child .tl-case{border-radius:12px 12px 0 0}
.tl-case .qa{flex:none;position:relative;margin-left:8px}
.tl-case .cnt + .qa{margin-left:auto}
.tl-group + .tl-group{border-top:1px solid #e2dcf5}
.tl-case{display:flex;align-items:center;gap:10px;padding:7px 14px;background:#f3f0fb;color:inherit;cursor:pointer;user-select:none}
.tl-case:hover{background:#ece7fa}
.tl-case .chev{display:inline-flex;color:#5A27E0;transition:transform .12s}
.tl-case .chev.open{transform:rotate(90deg)}
.tl-case a{text-decoration:none;color:inherit;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tl-case a:hover b{color:#5A27E0}
.tl-case .cnt{font-size:11.5px;font-weight:800;color:#5A27E0;background:#fff;border:1px solid #d9d0f7;border-radius:99px;padding:1px 8px}
.tl-case b{font-size:13.5px;font-weight:800;color:#0f172a}
.tl-case .ref{font-size:12px;color:#5A27E0;font-weight:700}
.tl-case .who{font-size:12px;color:#64748b;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:40%}
.tl-task{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px 14px;align-items:center;padding:9px 14px 9px 40px}
.tl-item + .tl-item .tl-task{border-top:1px solid #eceef3}
.tl-task .what{font-size:13.5px;font-weight:500;line-height:1.35;color:#0f172a}
.tl-item.new .tl-task{position:relative}
.tl-item.new .tl-task::before{content:'';position:absolute;left:20px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;background:#5A27E0}
.tl-item.new .tl-task .what > span:last-child{font-weight:800}
.tl-hang{display:flex;align-items:flex-start}
.tl-hang .pill{margin-top:1px}
.pill i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;vertical-align:1px}
.pill i.sev-critical{background:#dc2626}.pill i.sev-warning{background:#f59e0b}.pill i.sev-info{background:#22c55e}
${PILL_CSS}
.tl-task .sub{font-size:12px;color:#64748b;margin-top:2px}
.tl-acts{display:flex;align-items:center;gap:6px;justify-content:flex-end}
.tl-task .age{font-size:12px;color:#94a3b8;white-space:nowrap;font-variant-numeric:tabular-nums}
.tl-task .age.over{color:#b91c1c;font-weight:700}
.tl-task .age.soon{color:#b45309;font-weight:700}
.tl-btn{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;text-decoration:none}
.tl-btn:hover{background:#f5f3ff}
.tl-btn.go{background:#5A27E0;color:#fff}
.tl-btn.go:hover{background:#4c1fc4}
.tl-btn.on{background:#fff;color:#64748b;border-color:#cbd5e1}
.tl-pv{min-width:76px;justify-content:center}
.tl-hid{visibility:hidden}
.tl-item.open{background:#f8f7ff;box-shadow:inset 3px 0 0 #5A27E0;border-top:1px solid #e6e8ee;border-bottom:1px solid #e6e8ee}
.tl-item.open .tl-task{border-top:0}
.tl-item.open + .tl-item .tl-task{border-top:0}
.tl-item.open .tl-task{padding-top:11px}
.tl-open{padding:0 14px 14px 40px}
.tl-open .dp.inline{border:1px solid #e6e8ee;border-radius:12px;background:#fff}
.tl-for{font-size:11.5px;font-weight:700;color:#64748b;background:#f1f5f9;border-radius:999px;padding:4px 10px;white-space:nowrap}
.tl-pw{display:inline-flex;gap:6px;align-items:center}
.tl-pw input{border:1px solid #cbd5e1;border-radius:8px;padding:6px 9px;font:inherit;font-size:12.5px;width:150px}
.tl-out{padding:10px 14px;border-radius:10px;margin-bottom:10px;font-size:13px;font-weight:600;background:#dcfce7;color:#166534;border:1px solid #bbf7d0}
.tl-out.warn{background:#fef3c7;color:#92400e;border-color:#fde68a}
.tl-clear{display:flex;align-items:center;gap:8px;padding:14px;font-size:13px;color:#166534;background:#fff;border:1px solid #e6e8ee;border-radius:12px;margin-bottom:10px}
.tl-clear .t{color:#94a3b8;font-size:12px;margin-left:auto;font-variant-numeric:tabular-nums}
`;

export type TaskSort = 'urgency' | 'due' | 'case';
type Sort = TaskSort;
const RANK: Record<string, number> = { critical: 0, blocked: 1, delayed: 2, attention: 3, normal: 4 };
const dayMs = 86_400_000;
/** When a task arose, as a time: today and yesterday by clock time, older by date. */
const stamp = (iso: string): string => {
  const d = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return days <= 0 ? `Today ${time}` : days === 1 ? `Yesterday ${time}` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}) });
};
const dueIn = (i: WorkItem, now: number): number | null => (i.dueBy ? Math.floor((new Date(`${i.dueBy}T23:59:59`).getTime() - now) / dayMs) : null);
const ageDays = (i: WorkItem, now: number): number | null => (i.since ? Math.floor((now - new Date(i.since).getTime()) / dayMs) : null);
/** The task in a sentence, without the engine's prefixes. */
const sentence = (w: string): string => w.replace(/^Decide:\s*/i, '').trim().replace(/^\w/, (c) => c.toUpperCase());

/** Sort and search live in the page header (TaskTools), beside Assigned To. */
export function TaskTools({ sort, setSort, q, setQ }: { sort: TaskSort; setSort: (s: TaskSort) => void; q: string; setQ: (q: string) => void }) {
  return (
    <>
      <style>{CSS}</style>
      <label className="tl-lab">Sort<select value={sort} onChange={(e) => setSort(e.target.value as TaskSort)}><option value="urgency">Urgency</option><option value="due">Due Date</option><option value="case">Case</option></select></label>
      <div className="tl-q"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search cases, clients or tasks" aria-label="Search tasks" /></div>
    </>
  );
}

export default function TaskList({ who, sort, q }: { who: string; sort: TaskSort; q: string }) {
  // Issues open in place: have their catalogue ready before the first one is opened.
  useEffect(() => { const t = setTimeout(() => void loadIssueCatalogue(api), 800); return () => clearTimeout(t); }, []);
  const [data, setData] = useState<{ do: WorkItem[]; waiting: WorkItem[]; escalate: WorkItem[]; viewerRole?: string; who: string } | null>(null);
  // An assistant sees every task on their cases; the ones that are a conveyancer's call say so instead of offering Approve.
  const forConveyancer = (i: WorkItem): boolean => data?.viewerRole === 'ASSISTANT' && !i.assistantCan;
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  // Tasks dismissed from the tray: listed under Dismissed, restorable.
  const [dismissed, setDismissed] = useState<Array<{ id: string; matterId: string; ref: string; title: string | null; dismissedAt: string; dismissedBy: string | null; matterRef: string | null; propertyAddress: string | null }>>([]);
  const [showDismissed, setShowDismissed] = useState(false);
  // What an upload from the list did, per task: read as what the step needs, or filed but read as something else.
  const [stepMsg, setStepMsg] = useState<Record<string, UploadOutcome>>({});
  const [disSort, setDisSort] = useState<'newest' | 'oldest' | 'case'>('newest');
  const [disBy, setDisBy] = useState('');
  const loadDismissed = useCallback(() => { api<{ dismissed: typeof dismissed }>('/tasks/dismissed').then((r) => setDismissed(r.dismissed)).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadDismissed(); }, [loadDismissed]);
  const dismiss = async (i: WorkItem) => {
    if (!i.ref?.id) return;
    if (await act(i, ['Deleting…', 'Deleted'], () => api('/tasks/dismissed', { method: 'POST', body: JSON.stringify({ matterId: i.matterId, ref: `${i.ref.type}:${i.ref.id}`, title: sentence(i.what) }) }))) loadDismissed();
  };
  const restore = async (id: string) => {
    setDismissed((cur) => cur.filter((d) => d.id !== id));
    await api('/tasks/dismissed', { method: 'POST', body: JSON.stringify({ restore: id }) }).catch(() => {});
    await load(); steady.show(); loadDismissed(); window.dispatchEvent(new Event('conveyi:counts'));
  };
  // Dismissed: the search above narrows it too; newest first unless sorted otherwise.
  const dismissedShown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return dismissed
      .filter((d) => (!disBy || d.dismissedBy === disBy) && words.every((w) => `${d.title ?? ''} ${d.propertyAddress ?? ''} ${d.matterRef ?? ''}`.toLowerCase().includes(w)))
      .sort((a, b) => disSort === 'case' ? (a.propertyAddress ?? a.matterRef ?? '').localeCompare(b.propertyAddress ?? b.matterRef ?? '') : disSort === 'oldest' ? a.dismissedAt.localeCompare(b.dismissedAt) : b.dismissedAt.localeCompare(a.dismissedAt));
  }, [dismissed, q, disSort, disBy]);
  /** Every word typed matches the case (address, reference, clients) or the task itself. */
  const matches = useCallback((i: WorkItem) => { const hay = `${i.propertyAddress ?? ''} ${i.matterRef ?? ''} ${(i.clients ?? []).join(' ')} ${i.what} ${i.chip ?? ''}`.toLowerCase(); return q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w)); }, [q]);
  // Opening one leaves the others as they are, so nothing above the click moves. `open` is the last one opened.
  const [opens, setOpens] = useState<Array<{ row: string; view: string }>>([]);
  const open = opens[opens.length - 1]?.view ?? null;
  // The row being opened, closed or worked in stays exactly where it is on screen: what is under it moves, never it.
  const list = useRef<HTMLDivElement | null>(null);
  const pin = useRef<{ el: HTMLElement; top: number } | null>(null);
  const openRow = useRef<string | null>(null);
  openRow.current = open;
  const [slack, setSlack] = useState(0);
  const rowEl = (k: string | null) => (k ? [...(list.current?.querySelectorAll<HTMLElement>('.tl-item[data-key]') ?? [])].find((e) => k === e.dataset.key || k.startsWith(`${e.dataset.key}:`)) ?? null : null);
  const keep = (k: string | null) => { const el = rowEl(k); if (el) pin.current = { el, top: el.getBoundingClientRect().top }; };
  const openFor = (row: string, next: string | null | ((cur: string | null) => string | null)) => {
    keep(row);
    setOpens((cur) => {
      const was = cur.find((o) => o.row === row)?.view ?? null, to = typeof next === 'function' ? next(was) : next;
      return to === was ? cur : to ? [...cur.filter((o) => o.row !== row), { row, view: to }] : cur.filter((o) => o.row !== row);
    });
  };
  const settle = () => {
    const h = pin.current;
    if (!h) return;
    if (!h.el.isConnected) { pin.current = null; return; }
    // Scrolled out of sight: nothing to hold still.
    if (h.top < 0 || h.top > window.innerHeight) return;
    const by = h.el.getBoundingClientRect().top - h.top;
    if (Math.abs(by) < 0.5) return;
    window.scrollBy({ top: by, behavior: 'instant' });
    // Too little page left under it to hold it there: leave room at the foot until the person scrolls.
    const short = h.el.getBoundingClientRect().top - h.top;
    if (short > 0.5) setSlack((n) => n + Math.ceil(short));
  };
  useLayoutEffect(settle);
  // A panel above it finishing its load changes height later: the same hold, before it is painted. A scroll by the person moves the hold with it.
  const ready = !!data;
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(settle);
    ro.observe(el);
    const moved = () => { const h = pin.current; if (h?.el.isConnected) h.top = h.el.getBoundingClientRect().top; };
    window.addEventListener('scroll', moved, { passive: true });
    return () => { ro.disconnect(); window.removeEventListener('scroll', moved); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!slack) return;
    const at = window.scrollY;
    const off = () => { if (window.scrollY < at - slack) setSlack(0); };
    window.addEventListener('scroll', off, { passive: true });
    return () => window.removeEventListener('scroll', off);
  }, [slack]);
  // EPA (docs/epa.md §2): the task open in place is what this person's time is on while they work on it.
  const openItem = useMemo(() => {
    if (!open || !data) return null;
    const base = open.endsWith(':email') ? open.slice(0, -':email'.length) : open;
    const i = [...data.do, ...data.escalate, ...data.waiting].find((w) => `${w.matterId}:${w.id}` === base);
    if (!i) return null;
    const work = open.endsWith(':email') ? { kind: 'client_legal_questions' as const } : fromTask({ kind: i.kind ?? 'step', chip: i.chip ?? chipLabel(i.kind ?? '') });
    return { item: `task:${base}`, matterId: i.matterId, ...work };
  }, [open, data]);
  useAttention(openItem);
  // Cases folded away, remembered in this browser.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  useEffect(() => { try { setFolded(new Set(JSON.parse(localStorage.getItem('tl-folded') ?? '[]') as string[])); } catch { /* storage blocked */ } }, []);
  // New, like unread email: a task shows a dot and bold until this person clicks it (task_seen, read with the list).
  // A click clears it at once here and is saved in the background.
  const [clicked, setClicked] = useState<Set<string>>(() => new Set());
  const markSeen = (key: string, i: { matterId: string; ref: { type: string; id: string }; seen?: boolean }) => {
    if (i.seen !== false || clicked.has(key)) return;
    setClicked((cur) => new Set(cur).add(key));
    void api('/tasks/seen', { method: 'POST', body: JSON.stringify({ matterId: i.matterId, ref: `${i.ref.type}:${i.ref.id}` }) }).catch(() => {});
  };
  const toggleFold = (id: string) => setFolded((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); try { localStorage.setItem('tl-folded', JSON.stringify([...n])); } catch { /* storage blocked */ } return n; });
  /** A row is its case and its step or issue: the same step ("client_terms") is on many cases at once. */
  const rowOf = (i: { matterId: string; id: string; ref?: { id: string } | null }) => `${i.matterId}:${i.ref?.id ?? i.id}`;
  /** A message waiting to be sent, written again with more in it, takes the place of the one before. Anything else done stays as done. */
  const likeOf = (i: WorkItem) => (i.ref?.type === 'decision' && sendsMessage(i.kind) ? `${i.matterId}:${i.chip ?? i.kind ?? ''}` : null);
  /** Each row's height when it was dealt with: its line stays exactly that tall. */
  const heights = useRef<Map<string, number>>(new Map());
  const tall = (i: WorkItem) => { const h = (rowEl(`${i.matterId}:${i.id}`)?.querySelector('.tl-task') as HTMLElement | null)?.offsetHeight; if (h) heights.current.set(rowOf(i), h); };
  /** Dealt with: its panel closes and its line says so, where it is. */
  const markDone = (i: WorkItem, word: string, busy = false) => { tall(i); openFor(`${i.matterId}:${i.id}`, null); steady.mark(rowOf(i), word, busy); };
  const after = () => { void load(); window.dispatchEvent(new Event('conveyi:counts')); };
  /** Do it: the line says so at once and stays put; a refusal gives the buttons back, with why. */
  const act = async (i: WorkItem, words: [string, string], run: () => Promise<unknown>, back: string | null = null): Promise<boolean> => {
    setQuickErr(null);
    markDone(i, words[0], true);
    try { await run(); }
    catch (e: unknown) {
      // Already dealt with elsewhere: it goes the same way. Any other refusal ("Not sent. …") is one, and says so.
      if (i.ref.type !== 'decision' || !settledElsewhere(e)) {
        steady.unmark(rowOf(i));
        setQuickErr({ id: rowOf(i), text: e instanceof Error ? e.message : 'It was unsuccessful.' });
        if (back) openFor(`${i.matterId}:${i.id}`, back);
        return false;
      }
    }
    steady.mark(rowOf(i), words[1]);
    after();
    return true;
  };
  const loadSeq = useRef(0);
  /** Each open row's own key on the list. */
  const rowIds = useRef<Map<string, string>>(new Map());
  const [quickErr, setQuickErr] = useState<{ id: string; text: string } | null>(null);
  /** Send a failed message again. */
  const retry = (i: WorkItem) => act(i, ['Sending…', 'Sent'], () => api(`/matters/${i.matterId}/engine`, { method: 'POST', body: JSON.stringify({ type: 'retry_issue', issueId: i.ref.id }) }));
  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [pwd, setPwd] = useState('');
  /** What the last unlock did, said plainly for a few seconds. */
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (!outcome) return; const t = setTimeout(() => setOutcome(null), 8000); return () => clearTimeout(t); }, [outcome]);
  /** A locked file opened from its task: the right password unlocks it, closes the task and reads the file. */
  const unlock = async (i: WorkItem): Promise<boolean> => {
    setQuickErr(null);
    try {
      const r = await api<{ note: string | null; warning: string | null }>(`/documents/${i.documentId}/unlock`, { method: 'POST', body: JSON.stringify({ password: pwd, from: 'task' }) });
      setOutcome({ ok: !r.warning, text: r.warning ?? r.note ?? 'Unlocked.' });
      setUnlockingId(null); setPwd(''); markDone(i, 'Unlocked'); after();
      return true;
    }
    catch (e: unknown) { setQuickErr({ id: rowOf(i), text: e instanceof Error ? e.message : 'That password does not open the file.' }); return false; }
  };
  /** Approve from the row. */
  const quickApprove = (i: WorkItem, word: string) => act(i, [word === 'Sent' ? 'Sending…' : 'Saving…', word], () => api(`/decisions/${i.ref.id}/resolve`, { method: 'POST', body: JSON.stringify({ option: 'approve' }) }));
  /** Send, from the row or from its preview (which comes back, with why, if it is refused). */
  const send = (i: WorkItem, to?: string, fromPreview = false) => act(i, ['Sending…', 'Sent'], () => {
    if (i.ref.type === 'decision') return api(`/decisions/${i.ref.id}/resolve`, { method: 'POST', body: JSON.stringify({ option: 'approve', ...(to ? { edited: { to } } : {}) }) });
    const ds = directStep(i.ref.id);
    if (!ds) throw new Error('This step has no send.');
    return api(`/matters/${i.matterId}/engine`, { method: 'POST', body: JSON.stringify(ds.body) });
  }, fromPreview ? `${i.matterId}:${i.id}:send` : null);
  /** Not to be sent: the proposal is declined, as its decision view does. */
  const decline = (i: WorkItem) => act(i, ['Declining…', 'Declined'], () => api(`/decisions/${i.ref.id}/resolve`, { method: 'POST', body: JSON.stringify({ option: 'reject' }) }), `${i.matterId}:${i.id}:send`);
  const load = useCallback(async () => {
    // Only the newest reload is applied: an older, slower one landing after it cannot put things back.
    const mine = ++loadSeq.current;
    try {
      const fresh = await api<{ do: WorkItem[]; waiting: WorkItem[]; escalate: WorkItem[]; viewerRole?: string }>(who ? `/engine/my-work?user=${who}` : '/engine/my-work?all=1');
      if (mine !== loadSeq.current) return;
      keep(openRow.current);
      setData({ ...fresh, who }); setCheckedAt(new Date());
    } catch { /* a failed reload keeps the list as it was */ }
  }, [who]);
  useEffect(() => { void load(); }, [load]);
  // The list keeps itself current: every 30 seconds while it is on screen, and on coming back to the tab.
  // Not while a task is open or being dealt with in place, so nothing moves under someone's hand.
  const quiet = useRef(true);
  quiet.current = !open && !unlockingId;
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible' && quiet.current) { void load(); window.dispatchEvent(new Event('conveyi:counts')); } };
    const t = setInterval(tick, 30_000);
    const back = () => { if (document.visibilityState === 'visible') tick(); };
    // An action inside an opened task (StepReview) may add or clear other tasks: reload, once things settle.
    let soon: ReturnType<typeof setTimeout> | null = null;
    const changed = () => { if (soon) clearTimeout(soon); soon = setTimeout(() => { void load(); window.dispatchEvent(new Event('conveyi:counts')); }, 900); };
    window.addEventListener('conveyi:tasks-changed', changed);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { clearInterval(t); if (soon) clearTimeout(soon); window.removeEventListener('conveyi:tasks-changed', changed); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [load]);
  // The Refresh beside the heading asks the list to reload in place; it says when it is done.
  useEffect(() => {
    const on = (e: Event) => { void load().then(() => steady.clear()).finally(() => (e as CustomEvent<{ done?: () => void }>).detail?.done?.()); };
    window.addEventListener('conveyi:refresh-tasks', on);
    return () => window.removeEventListener('conveyi:refresh-tasks', on);
  }, [load]);

  const now = Date.now();
  const wanted = useMemo(() => {
    if (!data) return null;
    const filtered = [...data.do, ...data.escalate].filter(matches);
    const by: Record<Sort, (a: WorkItem, b: WorkItem) => number> = {
      urgency: (a, b) => (RANK[a.urgency] ?? 9) - (RANK[b.urgency] ?? 9) || (ageDays(b, now) ?? 0) - (ageDays(a, now) ?? 0),
      due: (a, b) => (dueIn(a, now) ?? ageDays(a, now) == null ? 9999 : -(ageDays(a, now) ?? 0)) - (dueIn(b, now) ?? ageDays(b, now) == null ? 9999 : -(ageDays(b, now) ?? 0)),
      case: (a, b) => (a.propertyAddress ?? a.matterRef ?? '').localeCompare(b.propertyAddress ?? b.matterRef ?? '') || (RANK[a.urgency] ?? 9) - (RANK[b.urgency] ?? 9),
    };
    return filtered.slice().sort(by[sort]);
  }, [data, matches, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nothing moves: what is done stays in its place, and what is new waits, until the person changes what they are looking at.
  const steady = useSteadyList<WorkItem>({ fresh: wanted, view: `${data?.who ?? ''}|${sort}|${q.trim()}`, keyOf: rowOf, likeOf, said: (k) => (opens.some((o) => o.row === k || rowIds.current.get(o.row) === k) ? 'Done' : 'Cleared') });
  const tasks = steady.rows;
  for (const r of tasks) rowIds.current.set(`${r.item.matterId}:${r.item.id}`, r.key);
  // Its panel closes with it: one left open would stop the list keeping itself current.
  useEffect(() => {
    const gone = new Set(tasks.filter((r) => r.gone).map((r) => `${r.item.matterId}:${r.item.id}`));
    setOpens((cur) => (cur.some((o) => gone.has(o.row)) ? cur.filter((o) => !gone.has(o.row)) : cur));
  }, [tasks]);

  // Grouped by case, in the order the sort puts their first task.
  // Emails filed and still being read: under their case if it is listed, else in Pending (below Waiting).
  const pending = usePending(() => void load());
  const groups = useMemo(() => {
    const m = new Map<string, { matterId: string; address: string; ref: string | null; clients: string[]; band: string; items: Array<{ i: WorkItem; gone: { word: string; busy: boolean } | null }>; live: number }>();
    for (const { item: i, gone } of tasks) {
      const g = m.get(i.matterId) ?? { matterId: i.matterId, address: i.propertyAddress ?? i.matterRef ?? 'Case', ref: i.matterRef, clients: i.clients ?? [], band: i.caseBand ?? i.urgency, items: [], live: 0 };
      g.items.push({ i, gone });
      if (!gone) g.live += 1;
      if (!i.caseBand && (RANK[i.urgency] ?? 9) < (RANK[g.band] ?? 9)) g.band = i.urgency;
      m.set(i.matterId, g);
    }
    return Array.from(m.values());
  }, [tasks]);

  if (!data) return null;
  return (
    <div ref={list} style={slack ? { paddingBottom: slack } : undefined}>
      <style>{WORK_CSS + CSS + STEADY_CSS}</style>
      <NewTasks n={steady.held} onShow={steady.show} />
      {outcome && <div className={`tl-out${outcome.ok ? '' : ' warn'}`} role="status">{outcome.text}</div>}
      {tasks.length === 0 && checkedAt && q.trim() && <div className="tl-clear" style={{ color: "#64748b" }}><Search size={16} /><span>Nothing Matches</span></div>}
      {tasks.length === 0 && checkedAt && !q.trim() && (
        <div className="tl-clear"><CheckCircle size={16} /><span>All Clear</span><span className="t">Checked {checkedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></div>
      )}
      {groups.length > 0 && <div className="tl-groups">
      {groups.map((g) => (
        <div key={g.matterId} className="tl-group">
          <div className="tl-case" role="button" tabIndex={0} aria-expanded={!folded.has(g.matterId)} onClick={() => toggleFold(g.matterId)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFold(g.matterId); } }}>
            <span className={`chev${folded.has(g.matterId) ? '' : ' open'}`}><ChevronRight size={16} /></span>
            <House band={g.band as never} size={18} />
            <a href={paths.matter(g.matterId)} data-tour="task-case" onClick={(e) => e.stopPropagation()}><b>{g.address}</b></a>
            {g.ref && <span className="ref">{g.ref}</span>}
            <span className="cnt" style={g.live ? undefined : { visibility: 'hidden' }}>{g.live}</span>
            {g.clients.length > 0 && <span className="who">{g.clients.join(' & ')}</span>}
            <span className="qa" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><CaseQuickActions api={api} matterId={g.matterId} lazy onChanged={() => void load()} /></span>
          </div>
          {!folded.has(g.matterId) && pending.filter((p) => p.matterId === g.matterId).map((p) => <PendingRow key={p.messageId} i={p} />)}
          {!folded.has(g.matterId) && g.items.map(({ i, gone }) => {
            const isDecision = i.ref?.type === 'decision';
            const isStep = i.ref?.type === 'step';
            const isIssue = i.ref?.type === 'issue';
            const isDeadline = i.ref?.type === 'case';
            const key = `${i.matterId}:${i.id}`;
            const open = opens.find((o) => o.row === key)?.view ?? null;
            const setOpen = (next: string | null | ((cur: string | null) => string | null)) => openFor(key, next);
            const isOpen = open === key;
            const isPreview = open === `${key}:send`;
            const due = dueIn(i, now);
            if (gone) return (
              <div key={key} className="tl-item st-gone" data-key={key}>
                <div className="tl-task" style={{ boxSizing: 'border-box', height: heights.current.get(rowOf(i)) }}>
                  <div className="what tl-hang">{i.kind && <span className={`pill ${pillGroup(i.chip ?? chipLabel(i.kind))}`}>{i.chip ?? chipLabel(i.kind)}</span>}<span>{sentence(i.what)}</span></div>
                  <span className="age" /><DoneMark gone={gone} />
                </div>
              </div>
            );
            return (
              <div key={key} className={`tl-item${isOpen ? ' open' : ''}${(i as { seen?: boolean }).seen === false && !clicked.has(key) ? ' new' : ''}`} data-key={key} data-tour="task-row" onClickCapture={() => markSeen(key, i)}>
                <div className="tl-task">
                  <div>
                    <div className="what tl-hang">{i.kind && <span className={`pill ${pillGroup(i.chip ?? chipLabel(i.kind))}`} title={i.severity ? `${SEVERITY_LABEL[i.severity]} severity` : undefined}>{i.severity && <i className={`sev-${i.severity}`} />}{i.chip ?? chipLabel(i.kind)}</span>}<span>{sentence(i.what)}</span></div>
                    {i.ticked && <div className="sub">{i.ticked.source === 'file' ? 'Filed' : `Ticked In ${i.ticked.source}`} {stamp(i.ticked.at)}: {i.ticked.task}</div>}
                    {quickErr?.id === rowOf(i) && <div className="sub" style={{ color: '#b91c1c' }}>{quickErr.text}</div>}
                    {stepMsg[key] && <div className={`tl-msg${stepMsg[key].ok ? ' ok' : ''}`}>{stepMsg[key].text}</div>}
                  </div>
                  <span className={`age${due != null && due < 0 ? ' over' : due != null && due <= 2 ? ' soon' : ''}`}>{due != null ? (due < 0 ? `${-due}d overdue` : due === 0 ? 'due today' : `due in ${due}d`) : i.since ? stamp(i.since) : ''}</span>
                  <span className="tl-acts">
                  {isDecision && forConveyancer(i) && <span className="tl-for">For A Conveyancer</span>}
                  {isDecision && !forConveyancer(i) && i.preview && !isOpen && <><button type="button" className={`tl-btn tl-pv${isPreview ? ' on' : ''}`} aria-expanded={isPreview} onClick={() => setOpen(isPreview ? null : `${key}:send`)}>{isPreview ? 'Close' : 'Preview'}</button>{<BusyButton className={`tl-btn go${isPreview ? ' tl-hid' : ''}`} busyLabel="Sending…" doneLabel="Sent" onClick={() => send(i)}>Send</BusyButton>}</>}
                  {isDecision && !forConveyancer(i) && !i.preview && quickApprovable(i.kind) && !isOpen && <BusyButton className="tl-btn go" busyLabel={sendsMessage(i.kind) ? 'Sending…' : 'Saving…'} doneLabel={sendsMessage(i.kind) ? 'Sent' : i.kind === 'note_actions:ack' ? 'Dismissed' : 'Approved'} onClick={() => quickApprove(i, sendsMessage(i.kind) ? 'Sent' : i.kind === 'note_actions:ack' ? 'Dismissed' : 'Approved')}>{sendsMessage(i.kind) ? 'Send' : i.kind === 'note_actions:ack' ? 'Dismiss' : 'Approve'}</BusyButton>}
                  {isStep && i.preview && directStep(i.ref.id)
                    ? <><button type="button" className={`tl-btn tl-pv${isPreview ? ' on' : ''}`} aria-expanded={isPreview} onClick={() => setOpen(isPreview ? null : `${key}:send`)}>{isPreview ? 'Close' : 'Preview'}</button>{<BusyButton className={`tl-btn go${isPreview ? ' tl-hid' : ''}`} busyLabel="Sending…" doneLabel="Sent" onClick={() => send(i)}>{directStep(i.ref.id)!.label}</BusyButton>}{['client_terms', 'contract_pack', 'draft_transfer'].includes(i.ref.id) && <button type="button" className={`tl-btn${isOpen ? ' on' : ''}${isPreview ? ' tl-hid' : ''}`} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>{i.ref.id === 'client_terms' ? 'Already Agreed' : 'Already Sent'}</button>}</>
                    : isStep && STEP_UPLOADS[i.ref.id]
                    ? <UploadButton label={STEP_UPLOADS[i.ref.id].label} className="tl-btn go" onFiles={async (files, progress) => {
                        setStepMsg((m) => { const n = { ...m }; delete n[key]; return n; });
                        try {
                          const out = await uploadForStep(api, i.matterId, i.ref.id, files, progress);
                          setStepMsg((m) => ({ ...m, [key]: out }));
                          window.dispatchEvent(new Event('conveyi:counts'));
                          // Done: the row says so; not done: it stays and says why.
                          if (out.ok) { setStepMsg((m) => { const n = { ...m }; delete n[key]; return n; }); markDone(i, 'Uploaded'); after(); }
                          // The tick only when the step is done; a file read as something else leaves the button as it was, with the reason under the task.
                          return out.ok;
                        } catch (e: unknown) { setStepMsg((m) => ({ ...m, [key]: { ok: false, text: e instanceof Error ? e.message : 'The upload failed.' } })); return false; }
                      }} />
                    : isStep && directStep(i.ref.id)
                    ? (() => { const ds = directStep(i.ref.id)!; return <BusyButton className="tl-btn go" busyLabel={ds.busy} doneLabel={ds.done} onClick={() => act(i, [ds.busy, ds.done], () => api(`/matters/${i.matterId}/engine`, { method: 'POST', body: JSON.stringify(ds.body) }))}>{ds.label}</BusyButton>; })()
                    : isDecision && i.preview && !forConveyancer(i) && !isOpen
                    ? null // Preview is the review: what goes, with Send, Edit and Decline under it.
                    : isDecision || isStep
                    ? <button type="button" data-tour="task-open" className={`tl-btn${isOpen ? ' on' : isStep ? ' go' : ''}`} aria-label={isOpen ? 'Collapse' : isStep ? (i.ref.id.startsWith('resend:') ? 'Send' : stepActionLabel(i.ref.id, !!i.ticked) ?? 'Open') : sendsMessage(i.kind) ? 'Preview' : 'Review'} style={isDecision && sendsMessage(i.kind) ? { order: -1 } : undefined} onClick={() => setOpen(isOpen ? null : key)}>{`${isStep ? (i.ref.id.startsWith('resend:') ? 'Send' : stepActionLabel(i.ref.id, !!i.ticked) ?? 'Open') : sendsMessage(i.kind) ? (isOpen ? 'Close' : 'Preview') : 'Review'} `}{!(isDecision && sendsMessage(i.kind)) && <ChevronRight size={14} style={{ transform: isOpen ? 'rotate(90deg)' : undefined }} />}</button>
                    : <>
                      {isIssue && !!i.emails?.length && <button type="button" className={`tl-btn${open === `${key}:email` ? ' on' : ''}`} onClick={() => setOpen((cur) => (cur === `${key}:email` ? null : `${key}:email`))}>{i.emails.length === 1 ? 'Email' : `Emails (${i.emails.length})`}</button>}
                      {i.kind === 'aml_hold' && <>
                        <BusyButton className="tl-btn go" busyLabel="Recording…" doneLabel="Recorded" onClick={() => act(i, ['Recording…', 'Recorded'], () => api(`/matters/${i.matterId}/engine`, { method: 'POST', body: JSON.stringify({ type: 'daml_response', decision: 'granted' }) }))}>Consent Received</BusyButton>
                        <BusyButton className="tl-btn" busyLabel="Recording…" doneLabel="Recorded" onClick={() => act(i, ['Recording…', 'Recorded'], () => api(`/matters/${i.matterId}/engine`, { method: 'POST', body: JSON.stringify({ type: 'daml_response', decision: 'refused' }) }))}>Consent Refused</BusyButton>
                      </>}
                      {i.kind === 'issue:file_locked' && i.documentId && (unlockingId === i.id
                        ? <span className="tl-pw"><PasswordInput autoFocus value={pwd} onChange={setPwd} onEnter={() => void unlock(i)} onEscape={() => setUnlockingId(null)} style={{ width: 190 }} /><BusyButton className="tl-btn go" disabled={!pwd} busyLabel="Unlocking…" doneLabel="Unlocked" onClick={() => unlock(i)}>Unlock</BusyButton></span>
                        : <button type="button" className="tl-btn go" onClick={() => { setUnlockingId(i.id); setPwd(''); }}>Enter Password</button>)}
                      {i.needsAddress
                        ? <AddressAndSend api={api} matterId={i.matterId} issueId={i.ref.id} need={i.needsAddress} buttonClass="tl-btn go" inputClass="tl-in" onError={(text) => setQuickErr({ id: rowOf(i), text })} onDone={() => { markDone(i, 'Sent'); after(); }} />
                        : i.kind === 'issue:send_failed:retry' && <BusyButton className="tl-btn go" busyLabel="Sending…" doneLabel="Sent" onClick={() => retry(i)}>Try Again</BusyButton>}
                      {(isIssue && (i.kind === 'issue' || i.kind?.startsWith('issue:send_failed'))) || isDeadline
                        ? <button type="button" className={`tl-btn${isOpen ? ' on' : isIssue && i.kind === 'issue' ? ' go' : ''}`} aria-label={isOpen ? 'Collapse' : i.kind?.startsWith('issue:send_failed') ? 'Sent Another Way' : isIssue ? 'Resolve' : sendsMessage(i.kind) ? 'Preview' : 'Review'} onClick={() => { setOpen(isOpen ? null : key); if (isOpen) void load(); }}>{i.kind?.startsWith('issue:send_failed') ? 'Sent Another Way ' : isIssue ? 'Resolve ' : sendsMessage(i.kind) ? 'Preview ' : 'Review '}<ChevronRight size={14} style={{ transform: isOpen ? 'rotate(90deg)' : undefined }} /></button>
                        : isIssue || i.kind?.startsWith('aml_hold') ? null
                        : <a className="tl-btn" href={paths.matter(i.matterId)}>Open Case <ChevronRight size={14} /></a>}
                    </>}
                  {(i as { stillNeeded?: boolean }).stillNeeded && <span className="tl-for">Deleted, Still Needed</span>}
                  {!i.kind?.startsWith('aml_hold') && !(i as { stillNeeded?: boolean }).stillNeeded && <button type="button" className="tl-x" title="Delete the task (restore it from Deleted)" onClick={() => void dismiss(i)}>Delete</button>}
                  </span>
                </div>
                {isPreview && (
                  <div data-tour="task-panel" className="tl-open">
                    <SendPreview api={api} matterId={i.matterId} target={isDecision ? { decision: i.ref.id } : { step: i.ref.id }} sendLabel={isDecision ? 'Send' : directStep(i.ref.id)?.label ?? 'Send'} onSend={(to) => send(i, to, true)} {...(isDecision ? { onEdit: () => setOpen(key), onDecline: () => decline(i) } : {})} />
                  </div>
                )}
                {isOpen && isDecision && (
                  <div data-tour="task-panel" className="tl-open">
                    <DecisionPanel eventId={i.ref.id} inline waitHeight={sendsMessage(i.kind) || i.kind === 'proposal:enquiry_draft' ? 330 : undefined} onResolved={(word) => { markDone(i, word ?? (sendsMessage(i.kind) ? 'Sent' : 'Done')); void load(); }} />
                  </div>
                )}
                {isOpen && isIssue && (
                  <div data-tour="task-panel" className="tl-open tl-step">
                    <IssueReview api={api} matterId={i.matterId} issueId={i.ref.id} onCancel={() => setOpen((cur) => (cur === key ? null : cur))} onDone={() => { markDone(i, 'Done'); void load(); }} />
                  </div>
                )}
                {open === `${key}:email` && i.emails?.[0] && (
                  <div className="tl-open">
                    <DecisionPanel eventId={i.emails[0]} inline onResolved={() => { setOpen((cur) => (cur === `${key}:email` ? null : cur)); void load(); window.dispatchEvent(new Event('conveyi:counts')); }} />
                  </div>
                )}
                {isOpen && isDeadline && (
                  <div data-tour="task-panel" className="tl-open tl-step">
                    <CaseTodoReview api={api} matterId={i.matterId} />
                  </div>
                )}
                {isOpen && isStep && (
                  <div data-tour="task-panel" className="tl-open tl-step">
                    <StepReview api={api} matterId={i.matterId} stepKey={i.ref.id} onDone={() => { markDone(i, stepDoneWord(i.ref.id)); void load(); }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      </div>}
      {data.waiting.length > 0 && <Waiting items={data.waiting.filter(matches)} total={data.waiting.length} search={q.trim()} onChanged={() => void load()} />}
      {(() => {
        const listed = new Set(groups.map((g) => g.matterId));
        const rest = pending.filter((p) => !p.matterId || !listed.has(p.matterId));
        return rest.length > 0 && <div className="tl-pending"><h3>Pending</h3>{rest.map((p) => <PendingRow key={p.messageId} i={p} withCase />)}</div>;
      })()}
      {dismissed.length > 0 && (
        <div className="tl-dis">
          <button type="button" onClick={() => setShowDismissed((v) => !v)} aria-expanded={showDismissed}><ChevronRight size={16} style={{ transform: showDismissed ? 'rotate(90deg)' : undefined }} />Deleted<span className="n">{dismissedShown.length !== dismissed.length ? `${dismissedShown.length} of ${dismissed.length}` : dismissed.length}</span></button>
          {showDismissed && (
            <div className="tl-dis-tools">
              <label>Sort<select value={disSort} onChange={(e) => setDisSort(e.target.value as typeof disSort)}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="case">Case</option></select></label>
              <label>Deleted By<select value={disBy} onChange={(e) => setDisBy(e.target.value)}><option value="">Anyone</option>{[...new Set(dismissed.map((d) => d.dismissedBy).filter((x): x is string => !!x))].sort().map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
            </div>
          )}
          {showDismissed && dismissedShown.map((d) => (
            <div key={d.id} className="tl-dis-row">
              <span className="t">{d.title ?? d.ref}</span>
              <span className="m">{d.propertyAddress ?? d.matterRef ?? ''}</span>
              <span className="m">{stamp(d.dismissedAt)}{d.dismissedBy ? ` · ${d.dismissedBy}` : ''}</span>
              <button type="button" className="tl-btn" onClick={() => void restore(d.id)}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type PendingItem = { messageId: string; matterId: string | null; subject: string | null; address: string | null; ref: string | null; claimedAt: string; state: 'processing' | 'task' | 'no_action' };

/**
 * Emails you filed whose reading is still running in the background: shown as processing so nothing looks lost, then the
 * task it made (the list reloads) or "No Action Required" for a moment. Asks only while something is processing.
 */
function usePending(onTask: () => void) {
  const [items, setItems] = useState<PendingItem[]>([]);
  const seen = useRef<Map<string, PendingItem['state']>>(new Map());
  const [shown, setShown] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      const got = await api<{ items?: PendingItem[] }>('/mail/pending').catch(() => null);
      // Anything but a list (the harness has no mailbox) is nothing pending, never a thrown error every few seconds.
      const r = { items: Array.isArray(got?.items) ? got.items : [] };
      if (!live) return;
      let reload = false;
      for (const i of r.items) {
        const was = seen.current.get(i.messageId);
        if (i.state === 'task' && was !== 'task') reload = true;
        // "No Action Required" stays a moment, then goes.
        if (i.state === 'no_action' && was !== 'no_action') {
          setShown((x) => new Set(x).add(i.messageId));
          setTimeout(() => { if (live) setShown((x) => { const n = new Set(x); n.delete(i.messageId); return n; }); }, 3000);
        }
        seen.current.set(i.messageId, i.state);
      }
      setItems(r.items);
      if (reload) onTask();
      if (r.items.some((i) => i.state === 'processing')) timer = setTimeout(() => void tick(), 4000);
    };
    void tick();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return items.filter((i) => i.state === 'processing' || (i.state === 'no_action' && shown.has(i.messageId)));
}

function PendingRow({ i, withCase }: { i: PendingItem; withCase?: boolean }) {
  const done = i.state === 'no_action';
  return (
    <div className={`tl-pend${done ? ' done' : ''}`}>
      {done ? <CheckCircle size={16} /> : <Loader size={16} className="tl-spin" />}
      <span className="t">{withCase && (i.address || i.ref) ? <b>{i.address || i.ref} · </b> : null}{i.subject?.trim() || 'Email'}</span>
      <span className="m">{done ? 'No Action Required' : 'Processing'}</span>
    </div>
  );
}
