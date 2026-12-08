'use client';
/**
 * Demo servers only: the case's emails as one conversation, in a sidebar that folds away to a tab on the right edge.
 * What CONVEYi sent (into the stand-in mailbox, never delivered) and every email filed to the case, oldest at the top,
 * the firm on the right and everyone else on the left, like a group chat. It follows the page: open a case or one of its
 * tasks and its conversation shows. Read from /api/v1/dev/email-threads (lib/server/dev-email-threads.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Mail, Paperclip, ChevronRight } from '@/app/shared/icons';

type Msg = { id: string; at: string; who: 'firm' | 'other'; fromName: string; fromAddress: string | null; role: string | null; to: string[]; subject: string | null; body: string; attachments: string[]; how: 'sent' | 'filed' };
type Thread = { matterId: string | null; ref: string | null; address: string | null; count: number; lastAt: string; lastFrom: string; lastSubject: string | null };

const TOP = 56;
const NONE = 'none';
const CSS = `
.dm-tab{position:fixed;right:0;top:${TOP + 96}px;z-index:40;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 7px;border:1px solid #d9d2ec;border-right:0;border-radius:10px 0 0 10px;background:#fff;color:#5A27E0;font:700 12px/1 var(--font-manrope),system-ui,sans-serif;cursor:pointer;box-shadow:-2px 2px 10px rgba(28,21,48,.08)}
.dm-tab span.v{writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.02em}
.dm-tab .n{min-width:18px;height:18px;border-radius:9px;background:#5A27E0;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px;box-sizing:border-box}
.dm-tab:focus-visible,.dm-x:focus-visible,.dm-more:focus-visible,.dm-pick:focus-visible{outline:2px solid #5A27E0;outline-offset:2px}
.dm-panel{position:fixed;right:0;top:${TOP}px;bottom:0;width:400px;max-width:100vw;z-index:45;background:#f4f2ee;border-left:1px solid #e2ddd3;box-shadow:-8px 0 24px rgba(28,21,48,.10);display:flex;flex-direction:column;font-family:var(--font-manrope),system-ui,sans-serif;color:#1c1530}
.dm-head{background:#fff;border-bottom:1px solid #e8e4dc;padding:12px 14px 10px;display:flex;flex-direction:column;gap:8px}
.dm-row{display:flex;align-items:center;gap:10px}
.dm-title{font-weight:800;font-size:15px;flex:1;min-width:0}
.dm-note{font-size:12px;color:#6b6478}
.dm-x{border:1px solid #e2ddd3;background:#fff;border-radius:8px;width:30px;height:30px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#4b4459;flex:none}
.dm-pick{width:100%;min-width:0;border:1px solid #d9d2ec;border-radius:8px;padding:7px 9px;font:600 13px var(--font-manrope),system-ui,sans-serif;color:#1c1530;background:#fff}
.dm-list{flex:1;overflow-y:auto;padding:12px 12px 18px;display:flex;flex-direction:column;gap:8px}
.dm-day{align-self:center;font-size:11px;font-weight:700;color:#6b6478;background:#e9e5dd;border-radius:7px;padding:3px 9px;margin:6px 0 2px}
.dm-b{max-width:86%;border-radius:12px;padding:8px 11px 6px;box-shadow:0 1px 1px rgba(28,21,48,.06);font-size:13px;line-height:1.45;overflow-wrap:anywhere}
.dm-b.other{align-self:flex-start;background:#fff;border-top-left-radius:4px}
.dm-b.firm{align-self:flex-end;background:#ebe4ff;border-top-right-radius:4px}
.dm-from{font-weight:800;font-size:12.5px;display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
.dm-role{font-weight:600;font-size:11px;color:#6b6478}
.dm-to{font-size:11px;color:#6b6478;margin-top:1px}
.dm-subj{font-weight:700;margin-top:4px}
.dm-body{white-space:pre-wrap;margin-top:2px}
.dm-body.clip{display:-webkit-box;-webkit-line-clamp:9;-webkit-box-orient:vertical;overflow:hidden}
.dm-more{border:0;background:none;color:#5A27E0;font:700 12px var(--font-manrope),system-ui,sans-serif;padding:2px 0;cursor:pointer}
.dm-att{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.dm-att span{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;background:rgba(255,255,255,.7);border:1px solid #e2ddd3;border-radius:6px;padding:2px 6px}
.dm-meta{display:flex;justify-content:flex-end;gap:6px;font-size:10.5px;color:#7b7488;margin-top:3px}
.dm-empty{margin:auto;text-align:center;color:#6b6478;font-size:13px;max-width:260px;line-height:1.5}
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
  get: (k: string) => { try { return localStorage.getItem(`conveyi:dev-mail:${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`conveyi:dev-mail:${k}`, v); } catch { /* storage off */ } },
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function Bubble({ m }: { m: Msg }) {
  const [open, setOpen] = useState(false);
  const long = m.body.split('\n').length > 9 || m.body.length > 600;
  return (
    <div className={`dm-b ${m.who}`}>
      <div className="dm-from" style={{ color: m.who === 'firm' ? '#4a1fbe' : inkOf(m.fromAddress ?? m.fromName) }}>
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
  const [open, setOpen] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [picked, setPicked] = useState<string>(NONE);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [seen, setSeen] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  useEffect(() => {
    setOpen(store.get('open') === '1');
    setSeen(Number(store.get('seen') ?? 0));
    const p = store.get('picked');
    if (p) setPicked(p);
  }, []);

  const loadThreads = useCallback(async () => {
    const r = await getJson<{ threads: Thread[] }>('/api/v1/dev/email-threads');
    if (r) setThreads(r.threads);
  }, []);
  const loadMessages = useCallback(async (key: string) => {
    const r = await getJson<{ messages: Msg[] }>(`/api/v1/dev/email-threads?matter=${encodeURIComponent(key)}`);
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
    void loadMessages(picked);
    const t = setInterval(() => void loadMessages(picked), 4000);
    return () => clearInterval(t);
  }, [open, picked, loadMessages]);

  const total = useMemo(() => threads.reduce((n, t) => n + t.count, 0), [threads]);
  useEffect(() => {
    if (open && total) { setSeen(total); store.set('seen', String(total)); }
  }, [open, total]);
  useEffect(() => {
    const el = list.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const toggle = (v: boolean) => { setOpen(v); store.set('open', v ? '1' : '0'); };
  const fresh = Math.max(0, total - seen);
  const known = threads.some((t) => (t.matterId ?? NONE) === picked);
  const current = threads.find((t) => (t.matterId ?? NONE) === picked);

  if (!open) {
    return (
      <>
        <style>{CSS}</style>
        <button type="button" className="dm-tab" onClick={() => toggle(true)} aria-label={`Open the demo emails${fresh ? `, ${fresh} new` : ''}`}>
          <Mail size={16} />
          <span className="v">Emails</span>
          {fresh > 0 && <span className="n">{fresh > 99 ? '99+' : fresh}</span>}
        </button>
      </>
    );
  }

  let lastDay = '';
  return (
    <>
      <style>{CSS}</style>
      <aside className="dm-panel" aria-label="Demo emails">
        <div className="dm-head">
          <div className="dm-row">
            <div className="dm-title">{current?.ref ? `${current.ref}${current.address ? `, ${current.address}` : ''}` : picked === NONE ? 'Emails On No Case' : 'Emails'}</div>
            <button type="button" className="dm-x" onClick={() => toggle(false)} aria-label="Fold the demo emails away"><ChevronRight size={16} /></button>
          </div>
          <select id="dm-pick" className="dm-pick" value={picked} aria-label="Conversation" onChange={(e) => { setPicked(e.target.value); store.set('picked', e.target.value); }}>
            {!known && picked !== NONE && <option value={picked}>This case (no emails yet)</option>}
            {threads.map((t) => (
              <option key={t.matterId ?? NONE} value={t.matterId ?? NONE}>
                {t.matterId ? `${t.ref ?? 'Case'}${t.address ? `, ${t.address}` : ''}` : 'Not on a case'} ({t.count})
              </option>
            ))}
            {!threads.some((t) => !t.matterId) && <option value={NONE}>Not on a case (0)</option>}
          </select>
          <div className="dm-note">Demo only. Every email sent and filed on the case, in one conversation. Nothing here was delivered.</div>
        </div>
        <div className="dm-list" ref={list} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
          {messages === null && <div className="dm-empty">Loading…</div>}
          {messages?.length === 0 && <div className="dm-empty">No emails on this case yet. When CONVEYi sends one, or one is filed here, it shows up straight away.</div>}
          {messages?.map((m) => {
            const day = dayOf(m.at);
            const sep = day !== lastDay;
            lastDay = day;
            return (
              <div key={m.id} style={{ display: 'contents' }}>
                {sep && <div className="dm-day">{day}</div>}
                <Bubble m={m} />
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}
