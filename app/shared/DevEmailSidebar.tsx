'use client';
/**
 * Demo servers only: the case's emails as one conversation, and the client's WhatsApp (every message to or from them,
 * emails included, as their phone would have it), in a sidebar that folds away to two tabs on the right edge.
 * What CONVEYi sent (into the stand-in mailbox, never delivered) and every email filed to the case, oldest at the top,
 * the firm on the right and everyone else on the left, like a group chat. It follows the page: open a case or one of its
 * tasks and its conversation shows. Read from /api/v1/dev/email-threads (lib/server/dev-email-threads.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { usePathname } from 'next/navigation';
import { Mail, Paperclip, ChevronRight, WhatsAppIcon } from '@/app/shared/icons';

type Msg = { id: string; at: string; who: 'firm' | 'other'; fromName: string; fromAddress: string | null; role: string | null; to: string[]; subject: string | null; body: string; attachments: string[]; how: 'sent' | 'filed' };
type Channel = 'email' | 'whatsapp';
type Thread = { matterId: string | null; ref: string | null; address: string | null; count: number; lastAt: string; lastFrom: string; lastSubject: string | null };

const TOP = 56;
const NONE = 'none';
const CSS = `
.dm-tab{position:fixed;right:0;z-index:40;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 7px;border:0;border-radius:10px 0 0 10px;background:#5A27E0;color:#fff;font:800 12.5px/1 var(--font-manrope),system-ui,sans-serif;cursor:pointer;box-shadow:-2px 2px 12px rgba(28,21,48,.25)}
.dm-tab.email{top:${TOP + 96}px}
.dm-tab.wa{top:${TOP + 96 + 112}px;background:#075e54}
.dm-tab span.v{writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.02em}
.dm-tab .n{min-width:18px;height:18px;border-radius:9px;background:#fff;color:#1c1530;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
.dm-tab:focus-visible,.dm-x:focus-visible,.dm-more:focus-visible,.dm-pick:focus-visible{outline:2px solid #1c1530;outline-offset:2px}
.dm-panel{position:fixed;width:400px;height:min(760px,calc(100vh - ${TOP + 28}px));min-width:300px;min-height:280px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);resize:both;overflow:hidden;z-index:45;background:#e9e5dd;border:1px solid #8f86a3;border-radius:12px;box-shadow:0 12px 36px rgba(28,21,48,.28);display:flex;flex-direction:column;font-family:var(--font-manrope),system-ui,sans-serif;color:#14101f}
.dm-panel.wa{background:#e5ddd5}
.dm-head{background:#fff;border-bottom:1px solid #cfc8ba;padding:12px 14px 10px;display:flex;flex-direction:column;gap:8px;cursor:move;user-select:none;touch-action:none}
.dm-head button,.dm-head select{cursor:pointer}
.dm-panel.wa .dm-head{background:#075e54;border-bottom:0;color:#fff}
.dm-row{display:flex;align-items:center;gap:10px}
.dm-title{font-weight:800;font-size:15px;flex:1;min-width:0;display:flex;align-items:center;gap:8px}
.dm-x{border:1px solid #b9b2a4;background:#fff;border-radius:8px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#14101f;flex:none}
.dm-pick{width:100%;min-width:0;border:1px solid #8f86a3;border-radius:8px;padding:7px 9px;font:700 13px var(--font-manrope),system-ui,sans-serif;color:#14101f;background:#fff}
.dm-list{flex:1;overflow-y:auto;padding:12px 12px 18px;display:flex;flex-direction:column;gap:8px}
.dm-day{align-self:center;font-size:11px;font-weight:800;color:#14101f;background:#d6d0c3;border-radius:7px;padding:3px 9px;margin:6px 0 2px}
.dm-b{max-width:86%;border-radius:12px;padding:8px 11px 6px;box-shadow:0 1px 2px rgba(28,21,48,.15);font-size:13.5px;line-height:1.45;overflow-wrap:anywhere;color:#14101f}
.dm-b.other{align-self:flex-start;background:#fff;border:1px solid #cfc8ba;border-top-left-radius:4px}
.dm-b.firm{align-self:flex-end;background:#ddd2ff;border:1px solid #a994f2;border-top-right-radius:4px}
.dm-panel.wa .dm-b.firm{background:#d9fdd3;border-color:#9fd796}
.dm-from{font-weight:800;font-size:12.5px;display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
.dm-role{font-weight:700;font-size:11px;color:#3f3a4a}
.dm-to{font-size:11.5px;color:#3f3a4a;margin-top:1px}
.dm-subj{font-weight:800;margin-top:4px}
.dm-body{white-space:pre-wrap;margin-top:2px}
.dm-body.clip{display:-webkit-box;-webkit-line-clamp:9;-webkit-box-orient:vertical;overflow:hidden}
.dm-more{border:0;background:none;color:#4a1fbe;font:800 12px var(--font-manrope),system-ui,sans-serif;padding:2px 0;cursor:pointer}
.dm-panel.wa .dm-more{color:#075e54}
.dm-att{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.dm-att span{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:#fff;border:1px solid #b9b2a4;border-radius:6px;padding:2px 6px}
.dm-meta{display:flex;justify-content:flex-end;gap:6px;font-size:11px;color:#3f3a4a;margin-top:3px}
.dm-empty{margin:auto;text-align:center;color:#3f3a4a;font-size:13px;max-width:260px;line-height:1.5}
@media (max-width:520px){.dm-panel{width:100vw}.dm-b{max-width:92%}}
`;

/** One colour per sender, so a long conversation can be followed at a glance. */
const INK = ['#0f766e', '#b45309', '#1d4ed8', '#be185d', '#4d7c0f', '#7c3aed', '#0e7490', '#c2410c'];
const inkOf = (s: string) => INK[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % INK.length];
const dayOf = (iso: string) => {
  const d = new Date(iso), today = new Date();
  const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
};
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(`conveyi:dev-mail:${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`conveyi:dev-mail:${k}`, v); } catch { /* storage off */ } },
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function Bubble({ m, wa }: { m: Msg; wa: boolean }) {
  const [open, setOpen] = useState(false);
  const long = m.body.split('\n').length > 9 || m.body.length > 600;
  return (
    <div className={`dm-b ${m.who}`}>
      <div className="dm-from" style={{ color: m.who === 'firm' ? (wa ? '#075e54' : '#3b149e') : inkOf(m.fromAddress ?? m.fromName) }}>
        {m.fromName}{m.role && <span className="dm-role">{m.role}</span>}
      </div>
      {m.to.length > 0 && <div className="dm-to">to {m.to.join(', ')}</div>}
      {m.subject && <div className="dm-subj">{m.subject}</div>}
      {m.body && <div className={`dm-body${long && !open ? ' clip' : ''}`}>{m.body}</div>}
      {long && <button type="button" className="dm-more" onClick={() => setOpen(!open)}>{open ? 'Show Less' : 'Show More'}</button>}
      {m.attachments.length > 0 && <div className="dm-att">{m.attachments.map((a) => <span key={a}><Paperclip size={12} />{a}</span>)}</div>}
      <div className="dm-meta">{m.how === 'filed' && <span>filed to the case</span>}<span>{timeOf(m.at)}</span></div>
    </div>
  );
}

export function DevEmailSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState<Channel | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [waThreads, setWaThreads] = useState<Thread[]>([]);
  const [waSeen, setWaSeen] = useState(0);
  const [picked, setPicked] = useState<string>(NONE);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [seen, setSeen] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // Where the window sits: dragged by its header anywhere on the screen, remembered; null = its place on the right.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,select') || !panel.current) return;
    const r = panel.current.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const clamp = (x: number, y: number) => ({ x: Math.min(Math.max(0, x), window.innerWidth - 80), y: Math.min(Math.max(0, y), window.innerHeight - 48) });
    let last = { x: r.left, y: r.top };
    const move = (ev: PointerEvent) => { last = clamp(ev.clientX - dx, ev.clientY - dy); setPos(last); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); store.set('pos', JSON.stringify(last)); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  useEffect(() => {
    const o = store.get('open');
    setOpen(o === 'whatsapp' ? 'whatsapp' : o === '1' || o === 'email' ? 'email' : null);
    setSeen(Number(store.get('seen') ?? 0));
    setWaSeen(Number(store.get('wa-seen') ?? 0));
    const p = store.get('picked');
    if (p) setPicked(p);
    try { const q = JSON.parse(store.get('pos') ?? 'null'); if (q && typeof q.x === 'number' && typeof q.y === 'number') setPos({ x: Math.min(q.x, window.innerWidth - 80), y: Math.min(q.y, window.innerHeight - 48) }); } catch { /* the default place */ }
  }, []);

  const loadThreads = useCallback(async () => {
    const [e, w] = await Promise.all([getJson<{ threads: Thread[] }>('/api/v1/dev/email-threads'), getJson<{ threads: Thread[] }>('/api/v1/dev/email-threads?channel=whatsapp')]);
    if (e) setThreads(e.threads);
    if (w) setWaThreads(w.threads);
  }, []);
  const loadMessages = useCallback(async (key: string, ch: Channel) => {
    const r = await getJson<{ messages: Msg[] }>(`/api/v1/dev/email-threads?${ch === 'whatsapp' ? 'channel=whatsapp&' : ''}matter=${encodeURIComponent(key)}`);
    if (r) setMessages(r.messages);
  }, []);

  // Follow the page: a case, or a task on a case.
  useEffect(() => {
    const id = pathname?.match(UUID)?.[0];
    if (!id) return;
    if (/\/matters\//.test(pathname ?? '')) { setPicked(id); store.set('picked', id); return; }
    const decision = pathname?.match(/\/decisions\/([^/?#]+)/)?.[1];
    if (decision) void getJson<{ matterId: string | null }>(`/api/v1/dev/email-threads?decision=${encodeURIComponent(decision)}`).then((r) => { if (r?.matterId) { setPicked(r.matterId); store.set('picked', r.matterId); } });
  }, [pathname]);

  // A task opened in place on the Tasks list (DecisionPanel announces its case).
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (typeof id === 'string' && id) { setPicked(id); store.set('picked', id); } };
    window.addEventListener('conveyi:case-focus', on);
    return () => window.removeEventListener('conveyi:case-focus', on);
  }, []);

  // The list every so often (for the count on the tab); the open conversation more often.
  useEffect(() => {
    void loadThreads();
    const t = setInterval(() => void loadThreads(), open ? 6000 : 15000);
    return () => clearInterval(t);
  }, [open, loadThreads]);
  useEffect(() => {
    if (!open) return;
    setMessages(null);
    atBottom.current = true;
    void loadMessages(picked, open);
    const t = setInterval(() => void loadMessages(picked, open), 4000);
    return () => clearInterval(t);
  }, [open, picked, loadMessages]);

  const total = useMemo(() => threads.reduce((n, t) => n + t.count, 0), [threads]);
  const waTotal = useMemo(() => waThreads.reduce((n, t) => n + t.count, 0), [waThreads]);
  useEffect(() => {
    if (open === 'email' && total) { setSeen(total); store.set('seen', String(total)); }
    if (open === 'whatsapp' && waTotal) { setWaSeen(waTotal); store.set('wa-seen', String(waTotal)); }
  }, [open, total, waTotal]);
  useEffect(() => {
    const el = list.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const toggle = (v: Channel | null) => { setOpen(v); store.set('open', v ?? '0'); };
  const fresh = Math.max(0, total - seen);
  const waFresh = Math.max(0, waTotal - waSeen);
  const wa = open === 'whatsapp';
  const shown = wa ? waThreads : threads;
  const known = shown.some((t) => (t.matterId ?? NONE) === picked);
  const current = shown.find((t) => (t.matterId ?? NONE) === picked);

  if (!open) {
    return (
      <>
        <style>{CSS}</style>
        <button type="button" className="dm-tab email" onClick={() => toggle('email')} aria-label={`Open the demo emails${fresh ? `, ${fresh} new` : ''}`}>
          <Mail size={16} />
          <span className="v">Emails</span>
          {fresh > 0 && <span className="n">{fresh > 99 ? '99+' : fresh}</span>}
        </button>
        <button type="button" className="dm-tab wa" onClick={() => toggle('whatsapp')} aria-label={`Open the client's WhatsApp${waFresh ? `, ${waFresh} new` : ''}`}>
          <WhatsAppIcon size={16} />
          <span className="v">WhatsApp</span>
          {waFresh > 0 && <span className="n">{waFresh > 99 ? '99+' : waFresh}</span>}
        </button>
      </>
    );
  }

  let lastDay = '';
  return (
    <>
      <style>{CSS}</style>
      <aside ref={panel} className={`dm-panel${wa ? ' wa' : ''}`} style={pos ? { left: pos.x, top: pos.y, maxHeight: `calc(100vh - ${pos.y + 8}px)` } : { right: 12, top: TOP + 12 }} aria-label={wa ? "The client's WhatsApp" : 'Demo emails'}>
        <div className="dm-head" onPointerDown={drag} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button,select')) { setPos(null); store.set('pos', 'null'); } }}>
          <div className="dm-row">
            <div className="dm-title">{wa ? <WhatsAppIcon size={18} /> : <Mail size={18} />}{current?.ref ? `${current.ref}${current.address ? `, ${current.address}` : ''}` : wa ? 'WhatsApp' : picked === NONE ? 'Emails On No Case' : 'Emails'}</div>
            <button type="button" className="dm-x" onClick={() => toggle(wa ? 'email' : 'whatsapp')} aria-label={wa ? 'Show the emails' : "Show the client's WhatsApp"}>{wa ? <Mail size={16} /> : <WhatsAppIcon size={16} />}</button>
            <button type="button" className="dm-x" onClick={() => toggle(null)} aria-label="Fold the sidebar away"><ChevronRight size={16} /></button>
          </div>
          <select id="dm-pick" className="dm-pick" value={picked} aria-label="Conversation" onChange={(e) => { setPicked(e.target.value); store.set('picked', e.target.value); }}>
            {!known && picked !== NONE && <option value={picked}>{wa ? 'This case (no messages yet)' : 'This case (no emails yet)'}</option>}
            {shown.map((t) => (
              <option key={t.matterId ?? NONE} value={t.matterId ?? NONE}>
                {t.matterId ? `${t.ref ?? 'Case'}${t.address ? `, ${t.address}` : ''}` : 'Not on a case'} ({t.count})
              </option>
            ))}
            {!wa && !threads.some((t) => !t.matterId) && <option value={NONE}>Not on a case (0)</option>}
          </select>
        </div>
        <div className="dm-list" ref={list} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
          {messages === null && <div className="dm-empty">Loading…</div>}
          {messages?.length === 0 && <div className="dm-empty">{wa ? 'No messages with the client yet.' : 'No emails on this case yet.'}</div>}
          {messages?.map((m) => {
            const day = dayOf(m.at);
            const sep = day !== lastDay;
            lastDay = day;
            return (
              <div key={m.id} style={{ display: 'contents' }}>
                {sep && <div className="dm-day">{day}</div>}
                <Bubble m={m} wa={wa} />
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}
