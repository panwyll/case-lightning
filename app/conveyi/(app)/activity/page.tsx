'use client';
/**
 * Activity: what people have done, newest first, across every case or one (docs/spec/undo.md). Each line says what was
 * done, to whom, on which case, by whom and when; opens to the messages as they went; and has Undo while it can still
 * be taken back. Messages wait two minutes before they go: the line counts down.
 */
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { Activity, ActivityMessage } from '@/lib/server/activity';
import { api } from '@/app/shared/engine/api';
import { ChevronRight, Search, X } from '@/app/shared/icons';
import { paths } from '@/lib/paths';

const CSS = `
.av-top{display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap;margin-bottom:12px}
.av-top h1{font-size:20px;font-weight:800;margin:0 6px 0 0}
.av-q{position:relative;flex:1;min-width:220px;max-width:360px}
.av-q svg{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:#94a3b8}
.av-q input{width:100%;box-sizing:border-box;border:1px solid #d0d5dd;border-radius:8px;padding:7px 10px 7px 32px;font:inherit;font-size:13px;background:#fff}
.av-q input:focus{outline:2px solid #c4b5fd;border-color:#8b5cf6}
.av-l{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#64748b}
.av-l select{border:1px solid #d0d5dd;border-radius:8px;padding:6px 10px;font:inherit;font-size:12.5px;font-weight:700;color:#0f172a;background:#fff;cursor:pointer}
.av-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid #d9d0f7;background:#f3f0fb;color:#5A27E0;border-radius:999px;padding:5px 6px 5px 12px;font-size:12.5px;font-weight:700}
.av-chip button{border:0;background:none;color:#5A27E0;cursor:pointer;display:flex;padding:3px;border-radius:50%}
.av-chip button:hover{background:#e4dcfb}
.av-list{background:#fff;border:1px solid #e2dcf5;border-radius:12px;overflow:hidden}
.av-day{padding:7px 14px;background:#f3f0fb;font-size:12.5px;font-weight:800;color:#0f172a}
.av-row + .av-day{border-top:1px solid #e2dcf5}
.av-row{border-top:1px solid #eceef3}
.av-day + .av-row{border-top:0}
.av-line{display:grid;grid-template-columns:20px 46px minmax(0,1.5fr) minmax(0,1fr) 130px 104px 74px;gap:4px 12px;align-items:center;padding:9px 14px}
.av-tog{border:0;background:none;padding:2px;margin:0;color:#5A27E0;cursor:pointer;display:flex;border-radius:6px}
.av-tog svg{transition:transform .12s}.av-tog[aria-expanded=true] svg{transform:rotate(90deg)}
.av-time{font-size:12.5px;color:#64748b;font-variant-numeric:tabular-nums}
.av-what{min-width:0}
.av-what b{display:block;font-size:13.5px;font-weight:600;line-height:1.35;color:#0f172a;overflow-wrap:anywhere}
.av-what span{display:block;font-size:12px;color:#64748b;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.av-case{min-width:0;text-decoration:none;color:inherit;display:block}
.av-case b{display:block;font-size:13px;font-weight:700;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.av-case:hover b{color:#5A27E0;text-decoration:underline}
.av-case span{display:block;font-size:12px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.av-case i{font-style:normal;font-weight:700;color:#5A27E0}
.av-who{font-size:12.5px;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.av-st{font-size:12.5px;font-weight:700;color:#64748b;white-space:nowrap;font-variant-numeric:tabular-nums}
.av-st.waiting{color:#b45309}.av-st.failed{color:#b91c1c}.av-st.sent{color:#15803d}
.av-row.undone .av-what b{text-decoration:line-through;color:#64748b}
.av-undo{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:5px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;width:100%}
.av-undo:hover{background:#f5f3ff}.av-undo:disabled{opacity:.55;cursor:default}
.av-err{grid-column:3/-1;font-size:12.5px;font-weight:600;color:#b91c1c}
.av-msgs{padding:0 14px 12px 104px;display:grid;gap:8px}
.av-msg{border:1px solid #e6e8ee;border-radius:10px;padding:10px 14px;background:#fbfbfd;font-size:13px;color:#0f172a}
.av-msg dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 12px;margin:0}
.av-msg dt{color:#64748b;font-size:12.5px}.av-msg dd{margin:0;overflow-wrap:anywhere}
.av-msg p{margin:8px 0 0;padding-top:8px;border-top:1px solid #e6e8ee;white-space:pre-wrap;line-height:1.55;max-height:320px;overflow:auto;overflow-wrap:anywhere}
.av-none{padding:30px;text-align:center;font-size:13.5px;color:#64748b}
.av-more{display:block;margin:12px auto 0;border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:7px 16px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
@media (max-width:1000px){.av-line{grid-template-columns:20px 46px minmax(0,1fr) 104px 74px}.av-case,.av-who{grid-column:3}.av-st{grid-column:4;grid-row:1}.av-line .u{grid-column:5;grid-row:1}.av-msgs{padding-left:14px}}
@media (max-width:620px){.av-line{grid-template-columns:20px minmax(0,1fr) auto}.av-time{display:none}.av-what,.av-case,.av-who{grid-column:2}.av-st{grid-column:3}.av-line .u{grid-column:3;grid-row:2}}
`;
type State = Activity['state'];
const WORD: Record<State, string> = { waiting: 'Sending', sent: 'Sent', failed: 'Not Sent', done: 'Recorded', undone: 'Undone' };
const left = (iso: string, now: number): string => { const s = Math.ceil((new Date(iso).getTime() - now) / 1000); return s > 0 ? `Sends In ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Sending'; };
const day = (iso: string): string => {
  const d = new Date(iso), n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}) });
};
const clock = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
type Page = { items: Activity[]; more: string | null; people: Array<{ id: string; name: string }> };

export default function ActivityPage() {
  return <Suspense fallback={null}><ActivityView /></Suspense>;
}

function ActivityView() {
  const router = useRouter(), path = usePathname() ?? paths.activity, params = useSearchParams();
  const matter = params?.get('matter') ?? '', who = params?.get('who') ?? '', state = params?.get('state') ?? '';
  const [typed, setTyped] = useState(params?.get('q') ?? '');
  const q = params?.get('q') ?? '';
  // The filters live in the address, so a view can be kept or sent, and Back undoes one.
  const set = useCallback((k: string, v: string) => { const n = new URLSearchParams(window.location.search); if (v) n.set(k, v); else n.delete(k); router.replace(`${path}${n.size ? `?${n}` : ''}`, { scroll: false }); }, [path, router]);
  useEffect(() => { if (typed.trim() === q) return; const t = setTimeout(() => set('q', typed.trim()), 250); return () => clearTimeout(t); }, [typed, q, set]);

  const [page, setPage] = useState<Page | null>(null);
  const [older, setOlder] = useState<Activity[]>([]);
  const [more, setMore] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ id: string; text: string } | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const seq = useRef(0);
  const query = new URLSearchParams(Object.entries({ matter, who, state, q }).filter(([, v]) => v)).toString();
  const get = useCallback(async (before?: string): Promise<Page> => {
    // Never from the read cache: what is waiting changes by the second.
    const res = await fetch(`/api/v1/activity?${query}${before ? `&before=${encodeURIComponent(before)}` : ''}`, { credentials: 'include', cache: 'no-store' });
    if (!res.ok) throw new Error('Activity could not be loaded.');
    return (await res.json()) as Page;
  }, [query]);
  const load = useCallback(async (fresh = false) => {
    const mine = ++seq.current;
    try { const p = await get(); if (mine !== seq.current) return; setPage(p); setNow(Date.now()); setFailed(false); if (fresh) { setOlder([]); setMore(p.more); } }
    catch { if (mine === seq.current) setFailed(true); }
  }, [get]);
  useEffect(() => { void load(true); const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000); return () => clearInterval(t); }, [load]);
  const seen = new Set((page?.items ?? []).map((i) => i.id));
  const items = [...(page?.items ?? []), ...older.filter((i) => !seen.has(i.id))];
  const next = items.filter((i) => i.state === 'waiting' && i.sendsAt).map((i) => i.sendsAt!).sort()[0] ?? null;
  // Counts down, and is read again as each message falls due.
  useEffect(() => {
    if (!next) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const due = setTimeout(() => void load(), Math.max(2_000, new Date(next).getTime() - Date.now() + 1_500));
    return () => { clearInterval(tick); clearTimeout(due); };
  }, [next, load, page]);
  const undo = async (i: Activity) => {
    setBusy(i.id); setErr(null);
    try { await api(`/activity/${i.id}/undo`, { method: 'POST' }); window.dispatchEvent(new Event('conveyi:counts')); }
    catch (e: unknown) { setErr({ id: i.id, text: e instanceof Error ? e.message : 'It was unsuccessful.' }); }
    finally { await load(); setBusy(null); }
  };
  const forCase = matter ? items.find((i) => i.matterId === matter) : null;
  const filtered = !!(matter || who || state || q);
  let last = '';
  return (
    <div>
      <style>{CSS}</style>
      <div className="av-top">
        <h1>Activity</h1>
        <div className="av-q"><Search size={16} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search cases, clients, people or emails" aria-label="Search Activity" /></div>
        <label className="av-l">Person<select value={who} onChange={(e) => set('who', e.target.value)}><option value="">Everyone</option>{(page?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="av-l">Status<select value={state} onChange={(e) => set('state', e.target.value)}><option value="">All</option>{(['waiting', 'sent', 'failed', 'done', 'undone'] as const).map((s) => <option key={s} value={s}>{WORD[s]}</option>)}</select></label>
        {matter && <span className="av-chip">{forCase?.address ?? 'One Case'}<button type="button" aria-label="Show Every Case" onClick={() => set('matter', '')}><X size={16} /></button></span>}
      </div>
      {failed && !page && <div className="av-list"><div className="av-none">Activity could not be loaded.</div></div>}
      {page && items.length === 0 && <div className="av-list"><div className="av-none">{filtered ? 'Nothing Matches' : 'No Activity'}</div></div>}
      {items.length > 0 && (
        <div className="av-list">
          {items.map((i) => {
            const d = day(i.at), head = d !== last; last = d;
            const isOpen = open.has(i.id);
            const to = i.to.join(', ');
            return (
              <Fragment key={i.id}>
                {head && <div className="av-day">{d}</div>}
                <div className={`av-row ${i.state}`}>
                  <div className="av-line">
                    {i.messages > 0 ? <button type="button" className="av-tog" aria-expanded={isOpen} aria-label={isOpen ? 'Hide Message' : 'Show Message'} onClick={() => setOpen((cur) => { const n = new Set(cur); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })}><ChevronRight size={16} /></button> : <span />}
                    <span className="av-time">{clock(i.at)}</span>
                    <div className="av-what"><b>{i.title}</b>{to && <span title={to}>To {to}</span>}</div>
                    <a className="av-case" href={paths.matter(i.matterId)}><b>{i.address ?? 'Case'}</b><span>{i.matterRef && <i>{i.matterRef}</i>}{i.matterRef && i.clients.length ? ' · ' : ''}{i.clients.join(' & ')}</span></a>
                    <span className="av-who">{i.who}</span>
                    <span className={`av-st ${i.state}`}>{i.state === 'waiting' && i.sendsAt ? left(i.sendsAt, now) : WORD[i.state]}</span>
                    <span className="u">{i.canUndo && <button type="button" className="av-undo" disabled={busy !== null} onClick={() => void undo(i)}>{busy === i.id ? 'Undoing…' : 'Undo'}</button>}</span>
                    {err?.id === i.id && <span className="av-err">{err.text}</span>}
                  </div>
                  {isOpen && <Messages id={i.id} />}
                </div>
              </Fragment>
            );
          })}
        </div>
      )}
      {more && <button type="button" className="av-more" onClick={() => void get(more).then((p) => { setOlder((cur) => [...cur, ...p.items]); setMore(p.more); }).catch(() => {})}>Show Older</button>}
    </div>
  );
}

/** What went, as it went. */
function Messages({ id }: { id: string }) {
  const [list, setList] = useState<ActivityMessage[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let on = true; api<{ messages: ActivityMessage[] }>(`/activity/${id}`).then((r) => { if (on) setList(r.messages); }).catch((e: unknown) => { if (on) setErr(e instanceof Error ? e.message : 'It could not be loaded.'); }); return () => { on = false; }; }, [id]);
  return (
    <div className="av-msgs">
      {err && <div className="av-err">{err}</div>}
      {!list && !err && <div className="av-msg" style={{ color: '#94a3b8' }}>Loading…</div>}
      {list?.map((m) => (
        <div key={m.id} className="av-msg">
          <dl>
            <dt>{m.channel} To</dt><dd>{m.to.join(', ')}</dd>
            {m.subject && <><dt>Subject</dt><dd><b>{m.subject}</b></dd></>}
            {m.attachments.length > 0 && <><dt>Attached</dt><dd>{m.attachments.join(', ')}</dd></>}
            {m.error && <><dt>Not Sent</dt><dd style={{ color: '#b91c1c', fontWeight: 600 }}>{m.error}</dd></>}
          </dl>
          {m.body && <p>{m.body}</p>}
        </div>
      ))}
    </div>
  );
}
