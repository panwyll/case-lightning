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
import { DevPhone, AS_LABELS, type As } from '@/app/dev/whatsapp/DevPhone';

type Msg = { id: string; at: string; who: 'firm' | 'other'; fromName: string; fromAddress: string | null; role: string | null; to: string[]; fromKey?: string | null; toKeys?: string[]; subject: string | null; body: string; attachments: string[]; files?: Record<string, string>; how: 'sent' | 'filed' };
/** A message's text with every link clickable (a file link, a form, the portal): opens in a new tab. */
export function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : p))}</>;
}
type Participant = { address: string; name: string; role: string | null };
type Channel = 'email' | 'whatsapp';
type Thread = { matterId: string | null; ref: string | null; address: string | null; count: number; lastAt: string; lastFrom: string; lastSubject: string | null };

const TOP = 56;
const NONE = 'none';
const CSS = `
@media (min-width:821px){.sh-main{padding-right:54px!important}}
.dm-tab{position:fixed;right:0;z-index:40;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 7px;border:0;border-radius:10px 0 0 10px;background:#5A27E0;color:#fff;font:800 12.5px/1 var(--font-manrope),system-ui,sans-serif;cursor:pointer;box-shadow:-2px 2px 12px rgba(28,21,48,.25)}
.dm-tab.email{top:${TOP + 96}px}
.dm-tab.wa{top:${TOP + 96 + 112}px;background:#075e54}
.dm-tab span.v{writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.02em}
.dm-tab .n{min-width:18px;height:18px;border-radius:9px;background:#fff;color:#1c1530;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
.dm-tab:focus-visible,.dm-fold:focus-visible,.dm-more:focus-visible,.dm-pick:focus-visible{outline:2px solid #1c1530;outline-offset:2px}
.dm-panel{position:fixed;width:400px;height:min(760px,calc(100vh - ${TOP + 84}px));min-width:300px;min-height:280px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:visible;z-index:45;background:#e9e5dd;border:1px solid #8f86a3;border-radius:12px;box-shadow:0 12px 36px rgba(28,21,48,.28);display:flex;flex-direction:column;font-family:var(--font-manrope),system-ui,sans-serif;color:#14101f}
.dm-panel.wa{background:#efeae2}
.dm-panel>.dm-head{border-radius:11px 11px 0 0}
.dm-panel>.dm-list{border-radius:0 0 11px 11px;min-height:0}
.dm-panel>.dp-emb{border-radius:0 0 11px 11px;overflow:hidden;min-height:0}
.dm-edge{position:absolute;z-index:2}
.dm-edge.n,.dm-edge.s{left:10px;right:10px;height:8px;cursor:ns-resize}.dm-edge.n{top:-4px}.dm-edge.s{bottom:-4px}
.dm-edge.e,.dm-edge.w{top:10px;bottom:10px;width:8px;cursor:ew-resize}.dm-edge.e{right:-4px}.dm-edge.w{left:-4px}
.dm-edge.ne,.dm-edge.nw,.dm-edge.se,.dm-edge.sw{width:14px;height:14px}
.dm-edge.ne{top:-5px;right:-5px;cursor:nesw-resize}.dm-edge.sw{bottom:-5px;left:-5px;cursor:nesw-resize}
.dm-edge.nw{top:-5px;left:-5px;cursor:nwse-resize}.dm-edge.se{bottom:-5px;right:-5px;cursor:nwse-resize}
.dm-head{background:#fff;border-bottom:1px solid #cfc8ba;padding:12px 14px 10px;display:flex;flex-direction:column;gap:8px;cursor:move;user-select:none;touch-action:none}
.dm-head button,.dm-head select{cursor:pointer}
.dm-panel.wa .dm-head{background:#075e54;border-bottom:0;color:#fff;padding:8px 10px}
.dm-seg{display:flex;flex:1;min-width:0;background:rgba(255,255,255,.14);border-radius:8px;padding:2px;gap:2px}
.dm-seg button{flex:1;min-width:0;border:0;background:none;color:#fff;border-radius:6px;padding:5px 4px;font:700 12px var(--font-manrope),system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.dm-seg button.on{background:#fff;color:#075e54}
.dm-row{display:flex;align-items:center;gap:10px}
.dm-title{font-weight:800;font-size:15px;flex:1;min-width:0;display:flex;align-items:center;gap:8px}
.dm-fold{border:1px solid #b9b2a4;background:#fff;border-radius:8px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#14101f;flex:none}
.dm-cp{position:relative}
.dm-cp-btn{text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dm-cp-menu{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:5;background:#fff;border:1px solid #8f86a3;border-radius:10px;box-shadow:0 10px 28px rgba(28,21,48,.25);padding:6px;display:flex;flex-direction:column;gap:6px}
.dm-cp-q{border:1px solid #cfc8ba;border-radius:7px;padding:7px 9px;font:600 13px var(--font-manrope),system-ui,sans-serif;color:#14101f}
.dm-cp-list{max-height:280px;overflow-y:auto;display:flex;flex-direction:column}
.dm-cp-list button{border:0;background:none;text-align:left;padding:7px 9px;border-radius:6px;font:600 13px var(--font-manrope),system-ui,sans-serif;color:#14101f;cursor:pointer}
.dm-cp-list button:hover{background:#f1edfb}.dm-cp-list button.on{background:#e4dcfb;color:#3b149e}
.dm-cp-none{padding:8px;font-size:12.5px;color:#3f3a4a}
.dm-as{display:flex;flex-wrap:wrap;gap:5px}
.dm-as button{flex:none;border:1px solid #b9b2a4;background:#fff;border-radius:14px;padding:4px 10px;font:700 12px var(--font-manrope),system-ui,sans-serif;color:#14101f;cursor:pointer}
.dm-as button.on{background:#5A27E0;border-color:#5A27E0;color:#fff}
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
.dm-body a{color:#3b149e;text-decoration:underline;overflow-wrap:anywhere}
.dm-att a{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:#fff;border:1px solid #8f86a3;border-radius:6px;padding:2px 6px;color:#3b149e;text-decoration:none;font-weight:700}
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

type Box = { x: number; y: number; w: number; h: number };
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const MIN_W = 320, MIN_H = 300;
/** The window after dragging an edge (or the header, 'move') by dx, dy: never smaller than its least, never off the screen. */
function reshape(b: Box, edge: Edge | 'move', dx: number, dy: number): Box {
  const W = window.innerWidth, H = window.innerHeight;
  let { x, y, w, h } = b;
  if (edge === 'move') { x += dx; y += dy; }
  else {
    if (edge.includes('e')) w = Math.max(MIN_W, Math.min(W - x, w + dx));
    if (edge.includes('s')) h = Math.max(MIN_H, Math.min(H - y, h + dy));
    if (edge.includes('w')) { const nx = Math.max(0, Math.min(x + w - MIN_W, x + dx)); w += x - nx; x = nx; }
    if (edge.includes('n')) { const ny = Math.max(0, Math.min(y + h - MIN_H, y + dy)); h += y - ny; y = ny; }
  }
  w = Math.min(w, W); h = Math.min(h, H);
  return { x: Math.min(Math.max(0, x), W - w), y: Math.min(Math.max(0, y), H - h), w, h };
}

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

/** The case list: searchable, scrolling, in reference order. */
function CasePicker({ value, options, onPick }: { value: string; options: Array<{ value: string; label: string }>; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [open]);
  const shown = q.trim() ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const current = options.find((o) => o.value === value)?.label ?? 'Choose a case';
  return (
    <div className="dm-cp" ref={box}>
      <button type="button" className="dm-pick dm-cp-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(!open); setQ(''); }}>{current}</button>
      {open && (
        <div className="dm-cp-menu">
          <input autoFocus className="dm-cp-q" placeholder="Find a case" aria-label="Find a case" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && shown[0]) { onPick(shown[0].value); setOpen(false); } }} />
          <div className="dm-cp-list" role="listbox">
            {shown.map((o) => <button key={o.value} type="button" role="option" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => { onPick(o.value); setOpen(false); }}>{o.label}</button>)}
            {!shown.length && <div className="dm-cp-none">No case matches.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function Bubble({ m, mine }: { m: Msg; mine?: boolean }) {
  const [open, setOpen] = useState(false);
  const long = m.body.split('\n').length > 9 || m.body.length > 600;
  return (
    <div className={`dm-b ${mine === undefined ? m.who : mine ? 'firm' : 'other'}`}>
      <div className="dm-from" style={{ color: m.who === 'firm' ? '#3b149e' : inkOf(m.fromAddress ?? m.fromName) }}>
        {m.fromName}{m.role && <span className="dm-role">{m.role}</span>}
      </div>
      {m.to.length > 0 && <div className="dm-to">to {m.to.join(', ')}</div>}
      {m.subject && <div className="dm-subj">{m.subject}</div>}
      {m.body && <div className={`dm-body${long && !open ? ' clip' : ''}`}><Linked text={m.body} /></div>}
      {long && <button type="button" className="dm-more" onClick={() => setOpen(!open)}>{open ? 'Show Less' : 'Show More'}</button>}
      {m.attachments.length > 0 && <div className="dm-att">{m.attachments.map((a) => (m.files?.[a] ? <a key={a} href={`/api/v1/documents/${m.files[a]}/raw`} target="_blank" rel="noreferrer"><Paperclip size={12} />{a}</a> : <span key={a}><Paperclip size={12} />{a}</span>))}</div>}
      <div className="dm-meta">{m.how === 'filed' && <span>filed to the case</span>}<span>{timeOf(m.at)}</span></div>
    </div>
  );
}

export function DevEmailSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState<Channel | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [picked, setPicked] = useState<string>(NONE);
  // Who holds the WhatsApp phone (the phone keeps it under its own key).
  const [holder, setHolder] = useState<As>('client');
  const [messages, setMessages] = useState<Msg[] | null>(null);
  // Whose eyes the case's emails are read through: everyone (the firm's view), or one person outside the firm.
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [viewAs, setViewAs] = useState<string>('');
  useEffect(() => { setViewAs(''); }, [picked]);
  // A case remembered from before a reseed (or closed since): the first case instead.
  useEffect(() => {
    if (!threads.length || picked === NONE || threads.some((t) => t.matterId === picked)) return;
    const first = [...threads].filter((t) => t.matterId).sort((a, b) => (a.ref ?? '').localeCompare(b.ref ?? '', 'en', { numeric: true }))[0];
    if (first?.matterId) { setPicked(first.matterId); store.set('picked', first.matterId); }
  }, [threads, picked]);
  const [seen, setSeen] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // The window: dragged by its header and sized from any edge or corner, remembered; null = its place on the right.
  const [box, setBox] = useState<Box | null>(null);
  const panel = useRef<HTMLElement>(null);
  const grab = (e: ReactPointerEvent<HTMLElement>, edge: Edge | 'move') => {
    if (!panel.current) return;
    if (edge === 'move' && (e.target as HTMLElement).closest('button,select,input,a')) return;
    const r = panel.current.getBoundingClientRect();
    const start = { x: r.left, y: r.top, w: r.width, h: r.height };
    const sx = e.clientX, sy = e.clientY;
    let last = start;
    const move = (ev: PointerEvent) => { last = reshape(start, edge, ev.clientX - sx, ev.clientY - sy); setBox(last); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); store.set('box', JSON.stringify(last)); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  useEffect(() => {
    const o = store.get('open');
    setOpen(o === 'whatsapp' ? 'whatsapp' : o === '1' || o === 'email' ? 'email' : null);
    setSeen(Number(store.get('seen') ?? 0));
    try { const a = localStorage.getItem('conveyi:dev-phone:as'); if (a === 'client' || a === 'fee_earner' || a === 'management') setHolder(a); } catch { /* storage off */ }
    const p = store.get('picked');
    if (p) setPicked(p);
    try { const q = JSON.parse(store.get('box') ?? 'null'); if (q && [q.x, q.y, q.w, q.h].every((n) => typeof n === 'number')) setBox(reshape(q, 'move', 0, 0)); } catch { /* the default place */ }
  }, []);

  const loadThreads = useCallback(async () => {
    const e = await getJson<{ threads: Thread[] }>('/api/v1/dev/email-threads');
    if (e) setThreads(e.threads);
  }, []);
  const loadMessages = useCallback(async (key: string) => {
    const r = await getJson<{ messages: Msg[] }>(`/api/v1/dev/email-threads?matter=${encodeURIComponent(key)}`);
    if (r) { setMessages(r.messages); setParticipants((r as { participants?: Participant[] }).participants ?? []); }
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
    if (open !== 'email') return;
    setMessages(null);
    atBottom.current = true;
    void loadMessages(picked);
    const t = setInterval(() => void loadMessages(picked), 4000);
    return () => clearInterval(t);
  }, [open, picked, loadMessages]);

  const total = useMemo(() => threads.reduce((n, t) => n + t.count, 0), [threads]);
  useEffect(() => {
    if (open === 'email' && total) { setSeen(total); store.set('seen', String(total)); }
  }, [open, total]);
  useEffect(() => {
    const el = list.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const toggle = (v: Channel | null) => { setOpen(v); store.set('open', v ?? '0'); };
  const choose = (id: string) => { setPicked(id); store.set('picked', id); };
  const fresh = Math.max(0, total - seen);
  const wa = open === 'whatsapp';
  // In reference order (CL-2501 before CL-2510), the emails on no case last.
  const shown = useMemo(() => [...threads].sort((a, b) => (!a.matterId ? 1 : !b.matterId ? -1 : (a.ref ?? '').localeCompare(b.ref ?? '', 'en', { numeric: true }))), [threads]);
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
        <button type="button" className="dm-tab wa" onClick={() => toggle('whatsapp')} aria-label="Open the WhatsApp phone">
          <WhatsAppIcon size={16} />
          <span className="v">WhatsApp</span>
        </button>
      </>
    );
  }

  let lastDay = '';
  return (
    <>
      <style>{CSS}</style>
      <aside ref={panel} className={`dm-panel${wa ? ' wa' : ''}`} style={box ? { left: box.x, top: box.y, width: box.w, height: box.h } : { right: 12, top: TOP + 12 }} aria-label={wa ? 'WhatsApp phone' : 'Demo emails'}>
        {EDGES.map((d) => <div key={d} className={`dm-edge ${d}`} onPointerDown={(e) => grab(e, d)} aria-hidden="true" />)}
        <div className="dm-head" onPointerDown={(e) => grab(e, 'move')} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button,select')) { setBox(null); store.set('box', 'null'); } }}>
          <div className="dm-row">
            <div className="dm-title">{wa ? <><WhatsAppIcon size={18} /><span className="dm-seg" role="radiogroup" aria-label="View As">{AS_LABELS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={holder === k} className={holder === k ? 'on' : ''} onClick={() => { setHolder(k); try { localStorage.setItem('conveyi:dev-phone:as', k); } catch { /* storage off */ } }}>{label}</button>)}</span></> : <><Mail size={18} />{current?.ref ? `${current.ref}${current.address ? `, ${current.address}` : ''}` : picked === NONE ? 'Emails On No Case' : 'Emails'}</>}</div>
            <button type="button" className="dm-fold" onClick={() => toggle(wa ? 'email' : 'whatsapp')} aria-label={wa ? 'Show the emails' : 'Show the WhatsApp phone'}>{wa ? <Mail size={16} /> : <WhatsAppIcon size={16} />}</button>
            <button type="button" className="dm-fold" onClick={() => toggle(null)} aria-label="Fold the sidebar away"><ChevronRight size={16} /></button>
          </div>
          {!wa && (
            <CasePicker value={picked} onPick={(v) => { choose(v); setViewAs(''); }} options={[
              ...shown.filter((t) => t.matterId).map((t) => ({ value: t.matterId!, label: `${[t.ref ?? 'Case', t.address?.split(',')[0]].filter(Boolean).join(' · ')} (${t.count})` })),
              { value: NONE, label: `Not on a case (${threads.find((t) => !t.matterId)?.count ?? 0})` },
            ]} />
          )}
          {!wa && participants.length > 0 && (
            <div className="dm-as" role="radiogroup" aria-label="View As">
              <button type="button" role="radio" aria-checked={!viewAs} className={!viewAs ? 'on' : ''} onClick={() => setViewAs('')}>Everyone</button>
              {participants.map((p) => <button key={p.address} type="button" role="radio" aria-checked={viewAs === p.address} className={viewAs === p.address ? 'on' : ''} title={p.address} onClick={() => setViewAs(p.address)}>{p.role === 'Client' ? `${p.name.split(' ')[0]} · Client` : p.role ? `${p.name} · ${p.role}` : p.name}</button>)}
            </div>
          )}
        </div>
        {wa ? <DevPhone embedded caseId={picked} onCase={choose} holderAs={holder} /> : (
          <div className="dm-list" ref={list} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
            {messages === null && <div className="dm-empty">Loading…</div>}
            {messages?.length === 0 && <div className="dm-empty">No emails on this case yet.</div>}
            {viewAs && messages && !messages.some((m) => m.fromKey === viewAs || m.toKeys?.includes(viewAs)) && <div className="dm-empty">No emails to or from them on this case.</div>}
            {messages?.filter((m) => !viewAs || m.fromKey === viewAs || m.toKeys?.includes(viewAs)).map((m) => {
              const day = dayOf(m.at);
              const sep = day !== lastDay;
              lastDay = day;
              return (
                <div key={m.id} style={{ display: 'contents' }}>
                  {sep && <div className="dm-day">{day}</div>}
                  <Bubble m={m} mine={viewAs ? m.fromKey === viewAs : undefined} />
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </>
  );
}
