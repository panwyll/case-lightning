'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

type As = 'client' | 'fee_earner' | 'management';
type Case = { id: string; ref: string; address: string | null; client: string | null; handler: string | null };
type Msg = { id: string; direction: 'IN' | 'OUT'; body: string; template: string | null; status: string; at: string; subject?: string | null; buttons?: Array<{ id: string; title: string }> };
type Holder = { as: As; phone: string; name: string; userId: string | null; setUp: string[] };
type View = { connected: boolean; firm: string; firmNumber: string | null; cases: Case[]; holder?: Holder; thread?: Msg[] };

const AS: Array<[As, string, string]> = [
  ['client', 'Client', 'A client on the case. They ask where things are, what is waiting on them, how long things take, and CONVEYi answers at once from their portal. Anything else goes to the fee earner as a task.'],
  ['fee_earner', 'Fee Earner', 'The case\'s fee earner. They hear on their mobile the moment one of their cases turns urgent: a payment hold, an issue near exchange, a possible fraud.'],
  ['management', 'Management', 'The firm\'s management. A heads-up each working morning on where the firm stands, and urgent alerts too.'],
];
const SUGGEST: Record<As, string[]> = {
  client: ['Where are we up to?', 'Is there anything you need from me?', 'How long does exchange usually take?', 'Should I be worried about the survey?'],
  fee_earner: ['Thanks, on it'],
  management: ['Thanks'],
};

/** A long message folds to its first lines, with Show More. */
function Body({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.split('\n').length > 9 || text.length > 600;
  // WhatsApp shows *words* in bold.
  const parts = text.split(/\*([^*\n]+)\*/g).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t));
  return <>{<p className={long && !open ? 'clip' : ''}>{parts}</p>}{long && <button type="button" className="dp-more" onClick={() => setOpen(!open)}>{open ? 'Show Less' : 'Show More'}</button>}</>;
}

/** Cases in reference order (CL-2501 before CL-2510), each as reference, client, street. */
const sorted = (cs: Case[]) => [...cs].sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
const caseLabel = (x: Case) => [x.ref, x.client, x.address?.split(',')[0]].filter(Boolean).join(' · ');
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const pretty = (digits: string) => (digits.startsWith('44') ? `0${digits.slice(2, 6)} ${digits.slice(6)}` : `+${digits}`);
const store = {
  get: (k: string) => { try { return localStorage.getItem(`conveyi:dev-phone:${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`conveyi:dev-phone:${k}`, v); } catch { /* storage off */ } },
};

async function call<T>(query: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/v1/dev/whatsapp${query}`, { credentials: 'include', headers: { 'content-type': 'application/json' }, cache: 'no-store', ...init });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `HTTP ${r.status}`);
  return b as T;
}

/**
 * Demo servers only: a phone on WhatsApp with the firm's number. Choose who is holding it (a client, a fee earner, the
 * firm's management) and the case, and show what CONVEYi does: a client's question answered from their portal or
 * passed to the fee earner, an urgent alert, the morning heads-up. Messages arrive as Meta would deliver them.
 */
export function DevPhone({ embedded = false, caseId, onCase }: { embedded?: boolean; caseId?: string; onCase?: (id: string) => void } = {}) {
  const [v, setV] = useState<View | null>(null);
  const [as, setAs] = useState<As>('client');
  const [matter, setMatter] = useState<string>('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const chat = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const a = store.get('as'); if (a === 'client' || a === 'fee_earner' || a === 'management') setAs(a);
    const m = new URLSearchParams(window.location.search).get('matter') ?? store.get('matter'); if (m) setMatter(m);
    setReady(true);
  }, []);
  // In the sidebar the case follows the page.
  useEffect(() => { if (embedded && caseId && caseId !== 'none') setMatter(caseId); }, [embedded, caseId]);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const q = matter || as === 'management' ? `?as=${as}${matter ? `&matter=${matter}` : ''}` : '';
      const r = await call<View>(q);
      setV(r);
      // A case asked for that is not open here (closed, or from before a reseed): the first one instead.
      if (r.cases.length && !r.cases.some((x) => x.id === matter)) setMatter(sorted(r.cases)[0].id);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); }
  }, [as, matter, ready]);

  useEffect(() => { setNote(null); setErr(null); void load(); }, [load]);
  // Live: what CONVEYi sends shows up without a reload.
  useEffect(() => { const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const el = chat.current; if (el) el.scrollTop = el.scrollHeight; }, [v?.thread?.length, v?.holder?.phone]);

  const pick = (a: As) => { setAs(a); store.set('as', a); };
  const pickCase = (id: string) => { setMatter(id); store.set('matter', id); onCase?.(id); };

  const post = async (label: string, payload: Record<string, unknown>) => {
    if (!v?.holder) return;
    setBusy(label); setErr(null);
    try {
      const r = await call<{ note?: string }>('', { method: 'POST', body: JSON.stringify({ phone: v.holder.phone, ...payload }) });
      setNote(r.note ?? null);
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Not sent.'); }
    finally { setBusy(null); }
  };
  const send = async (words: string) => {
    if (!words.trim() || !v?.holder) return;
    setText('');
    await post('send', { text: words.trim(), name: v.holder.name });
  };

  const c = v?.cases.find((x) => x.id === matter);
  // Only once the phone is in the hands just chosen: a click before then would act as the last person.
  const h = v?.holder?.as === as ? v.holder : undefined;
  let lastDay = '';
  const cases = sorted(v?.cases ?? []);
  const conversation = (
    <>
        <div className="dp-chat" ref={chat}>
          <div className="dp-sys">Messages to this business are kept by the firm on your case.</div>
          {!h && <p className="dp-empty">{err ?? 'Loading…'}</p>}
          {h && v?.thread?.length === 0 && <p className="dp-empty">No messages yet. Type one below, or pick a suggestion.</p>}
          {v?.thread?.map((m) => {
            const d = day(m.at);
            const showDay = d !== lastDay;
            lastDay = d;
            // The person holding the phone wrote IN (to the firm): their bubbles are on the right.
            const mine = m.direction === 'IN';
            return (
              <div key={m.id}>
                {showDay && <div className="dp-day">{d}</div>}
                <div className={`dp-msg ${mine ? 'mine' : 'theirs'}`}>
                  {!mine && m.template?.startsWith('conveyi_') && <em>Business template</em>}
                  {m.subject && <b className="dp-subj">{m.subject}</b>}
                  <Body text={m.body} />
                  {m.buttons && <div className="dp-btns">{m.buttons.map((x) => <button key={x.id} type="button" disabled={!!busy} onClick={() => void post('tap', { button: x })}>{x.title}</button>)}</div>}
                  <span>{time(m.at)}{mine ? ' ✓✓' : ''}{m.status.startsWith('FAILED') ? ' · Not delivered' : ''}</span>
                </div>
              </div>
            );
          })}
        </div>
        {h && SUGGEST[as].length > 0 && (
          <div className="dp-chips">{SUGGEST[as].map((s) => <button key={s} type="button" disabled={!!busy} onClick={() => void send(s)}>{s}</button>)}</div>
        )}
        <form className="dp-in" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <input id="dp-text" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" disabled={!h || !!busy} />
          <button type="submit" aria-label="Send" disabled={!h || !!busy || !text.trim()}>{busy === 'send' ? '…' : '➤'}</button>
        </form>
    </>
  );

  if (embedded) {
    return (
      <div className="dp dp-emb">
        <style>{CSS}</style>
        <div className="dp-bar">
          <div className="dp-seg" role="radiogroup" aria-label="View As">
            {AS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={as === k} className={as === k ? 'on' : ''} onClick={() => pick(k)}>{label}</button>)}
          </div>
          <select aria-label="Case" value={matter} onChange={(e) => pickCase(e.target.value)}>
            {cases.map((x) => <option key={x.id} value={x.id}>{caseLabel(x)}</option>)}
          </select>
          {h && <div className="dp-holder"><b>{h.name}</b><span>{pretty(h.phone)}</span></div>}
          {h && as !== 'client' && (
            <div className="dp-actions row">
              <button type="button" onClick={() => void post('alert', { action: 'alert', matter })} disabled={!!busy || !matter}>{busy === 'alert' ? 'Sending…' : 'Urgent Alert'}</button>
              <button type="button" onClick={() => void post('drafts', { action: 'drafts', matter })} disabled={!!busy || !matter}>{busy === 'drafts' ? 'Sending…' : 'Drafts To Approve'}</button>
              {as === 'management' && <button type="button" onClick={() => void post('summary', { action: 'summary' })} disabled={!!busy}>{busy === 'summary' ? 'Sending…' : 'Morning Heads-Up'}</button>}
            </div>
          )}
          {note && <p className="dp-note" role="status">{note}</p>}
          {err && <p className="dp-err" role="alert">{err}</p>}
          {v && !v.connected && <p className="dp-err">WhatsApp is not connected for this firm. Reseed the demo.</p>}
        </div>
        {conversation}
      </div>
    );
  }

  return (
    <main className="dp">
      <style>{CSS}</style>
      <section className="dp-side">
        <h1>WhatsApp Demo</h1>
        <p className="dp-lead">Hold the phone as anyone on a case and message the firm. What you see is what CONVEYi does live. Nothing leaves this server.</p>

        <div className="dp-field">
          <span className="dp-label" id="dp-as-label">View As</span>
          <div className="dp-seg" role="radiogroup" aria-labelledby="dp-as-label">
            {AS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={as === k} className={as === k ? 'on' : ''} onClick={() => pick(k)}>{label}</button>)}
          </div>
          <p className="dp-help">{AS.find(([k]) => k === as)?.[2]}</p>
        </div>

        <div className="dp-field">
          <label className="dp-label" htmlFor="dp-case">Case</label>
          <select id="dp-case" value={matter} onChange={(e) => pickCase(e.target.value)}>
            {cases.map((x) => <option key={x.id} value={x.id}>{caseLabel(x)}</option>)}
          </select>
          {c && <p className="dp-help">Client {c.client ?? 'not named'}. Fee earner {c.handler ?? 'not assigned'}.</p>}
        </div>

        {h && (
          <div className="dp-card">
            <b>{h.name}</b>
            <span>{pretty(h.phone)}</span>
            <div className="dp-tags">{h.setUp.map((s) => <i key={s}>{s}</i>)}</div>
          </div>
        )}

        {h && as !== 'client' && (
          <div className="dp-actions">
            <button type="button" onClick={() => void post('alert', { action: 'alert', matter })} disabled={!!busy || !matter}>{busy === 'alert' ? 'Sending…' : 'Send An Urgent Alert On This Case'}</button>
            <button type="button" onClick={() => void post('drafts', { action: 'drafts', matter })} disabled={!!busy || !matter}>{busy === 'drafts' ? 'Sending…' : 'Send The Drafts Waiting On This Case'}</button>
            {as === 'management' && <button type="button" onClick={() => void post('summary', { action: 'summary' })} disabled={!!busy}>{busy === 'summary' ? 'Sending…' : 'Send The Morning Heads-Up'}</button>}
          </div>
        )}
        {note && <p className="dp-note" role="status">{note}</p>}
        {err && <p className="dp-err" role="alert">{err}</p>}
        {v && !v.connected && <p className="dp-err">WhatsApp is not connected for this firm. Reseed the demo.</p>}
      </section>

      <div className="dp-phone" aria-label="Phone">
        <div className="dp-status"><span>{new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span><span className="dp-notch" /><span>5G ▮▮▮</span></div>
        <header>
          <span className="dp-back" aria-hidden="true">‹</span>
          <div className="dp-av">{(v?.firm ?? 'F').slice(0, 1)}</div>
          <div className="dp-who">
            <b>{v?.firm ?? 'The firm'} <span className="dp-tick" title="Business account" aria-label="Business account">✓</span></b>
            <span>{v?.firmNumber ?? 'Business account'}</span>
          </div>
        </header>
        {conversation}
        <div className="dp-home" aria-hidden="true" />
      </div>
    </main>
  );
}

const CSS = `
.dp{display:flex;flex-wrap:wrap;gap:40px;padding:36px 24px;min-height:100vh;box-sizing:border-box;background:#eef0f4;font-family:var(--font-manrope),Inter,system-ui,sans-serif;color:#0f172a;justify-content:center;align-items:flex-start}
.dp-side{width:340px;max-width:100%;display:flex;flex-direction:column;gap:16px}
.dp-side h1{font-size:24px;margin:0}
.dp-lead{margin:0;font-size:14px;line-height:1.5;color:#475569}
.dp-field{display:flex;flex-direction:column;gap:7px}
.dp-label{font-size:13px;font-weight:700;color:#334155}
.dp-seg{display:flex;background:#e2e5ec;border-radius:10px;padding:3px;gap:3px}
.dp-seg button{flex:1;border:0;background:none;border-radius:8px;padding:8px 6px;font:700 13px var(--font-manrope),system-ui,sans-serif;color:#475569;cursor:pointer}
.dp-seg button.on{background:#fff;color:#5a27e0;box-shadow:0 1px 3px #0f172a1f}
.dp-help{margin:0;font-size:12.5px;line-height:1.5;color:#64748b}
.dp-side select{border:1px solid #d6dae3;border-radius:9px;padding:9px 10px;font:600 13.5px var(--font-manrope),system-ui,sans-serif;background:#fff;color:#0f172a;max-width:100%}
.dp-card{background:#fff;border:1px solid #e3e6ee;border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:3px}
.dp-card b{font-size:15px}.dp-card span{font-size:13px;color:#64748b}
.dp-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.dp-tags i{font-style:normal;font-size:11.5px;font-weight:700;color:#15803d;background:#ecfdf3;border-radius:6px;padding:2px 7px}
.dp-actions{display:flex;flex-direction:column;gap:8px}
.dp-actions button{border:1px solid #5a27e0;background:#fff;color:#5a27e0;border-radius:10px;padding:10px;font:700 13.5px var(--font-manrope),system-ui,sans-serif;cursor:pointer}
.dp-actions button:disabled{opacity:.5;cursor:default}
.dp-note{margin:0;font-size:13px;line-height:1.5;background:#f3efff;border:1px solid #ddd2fb;color:#3b1d9e;border-radius:10px;padding:10px 12px}
.dp-err{margin:0;color:#b91c1c;font-size:13px}
.dp button:focus-visible,.dp select:focus-visible,.dp input:focus-visible{outline:2px solid #5a27e0;outline-offset:2px}
.dp-phone{width:380px;max-width:100%;height:780px;max-height:calc(100vh - 40px);min-height:560px;flex:none;border-radius:48px;border:12px solid #0b0d12;background:#efeae2;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px #0f172a40,inset 0 0 0 1px #2a2d35;position:relative;box-sizing:border-box}
.dp-status{display:flex;justify-content:space-between;align-items:center;padding:10px 22px 4px;background:#075e54;color:#fff;font-size:12px;font-weight:700}
.dp-notch{width:96px;height:22px;border-radius:12px;background:#0b0d12}
.dp-phone header{display:flex;align-items:center;gap:10px;padding:6px 12px 10px;background:#075e54;color:#fff}
.dp-back{font-size:26px;line-height:1;opacity:.9}
.dp-who{min-width:0}
.dp-who b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dp-who>span{display:block;font-size:12px;opacity:.8}
.dp-tick{display:inline-grid;place-items:center;width:15px;height:15px;border-radius:50%;background:#25d366;color:#fff;font-size:10px;vertical-align:1px;margin-left:3px}
.dp-av{width:36px;height:36px;flex:none;border-radius:50%;background:#5a27e0;display:grid;place-items:center;font-weight:800}
.dp-chat{flex:1;overflow-y:auto;padding:10px 10px 6px;background-color:#efeae2;background-image:radial-gradient(#00000008 1px,transparent 1px);background-size:14px 14px}
.dp-sys{margin:4px auto 8px;max-width:86%;text-align:center;font-size:11.5px;line-height:1.4;color:#54656f;background:#fff7d1;border-radius:8px;padding:6px 10px}
.dp-day{text-align:center;font-size:11px;color:#54656f;background:#fff;border-radius:8px;padding:3px 10px;margin:10px auto;width:max-content}
.dp-msg{max-width:82%;margin:4px 0;padding:7px 9px 5px;border-radius:9px;font-size:14px;line-height:1.38;box-shadow:0 1px 1px #0000001a}
.dp-msg p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dp-msg span{display:block;text-align:right;font-size:11px;color:#667781;margin-top:3px}
.dp-btns{display:flex;flex-direction:column;gap:1px;margin:7px -9px -5px;border-top:1px solid #e3e0da}
.dp-btns button{border:0;background:#fff;color:#027eb5;font:700 13.5px var(--font-manrope),system-ui,sans-serif;padding:9px;cursor:pointer;border-bottom:1px solid #eee}
.dp-btns button:last-child{border-bottom:0;border-radius:0 0 9px 9px}
.dp-btns button:disabled{opacity:.5}
.dp-subj{display:block;font-size:13.5px;margin-bottom:2px}
.dp-msg p.clip{display:-webkit-box;-webkit-line-clamp:9;-webkit-box-orient:vertical;overflow:hidden}
.dp-more{border:0;background:none;color:#027eb5;font:700 12.5px var(--font-manrope),system-ui,sans-serif;padding:2px 0;cursor:pointer}
.dp-msg em{display:block;font-style:normal;font-size:10.5px;font-weight:700;color:#5a27e0;margin-bottom:2px}
.dp-msg.mine{margin-left:auto;background:#d9fdd3;border-top-right-radius:3px}.dp-msg.theirs{background:#fff;border-top-left-radius:3px}
.dp-chips{display:flex;gap:6px;overflow-x:auto;padding:6px 10px 0;background:#efeae2}
.dp-chips button{flex:none;border:1px solid #c9e9df;background:#fff;color:#075e54;border-radius:16px;padding:6px 11px;font:600 12.5px var(--font-manrope),system-ui,sans-serif;cursor:pointer}
.dp-chips button:disabled{opacity:.5}
.dp-in{display:flex;gap:8px;padding:8px 10px 10px;background:#efeae2}
.dp-in input{flex:1;min-width:0;border:0;border-radius:22px;padding:11px 15px;font:inherit;font-size:14px;outline:none;background:#fff}
.dp-in button{border:0;border-radius:50%;width:42px;height:42px;flex:none;background:#00a884;color:#fff;font-size:16px;cursor:pointer}
.dp-in button:disabled{opacity:.5;cursor:default}
.dp-home{height:5px;width:120px;border-radius:3px;background:#0b0d12;margin:2px auto 8px;opacity:.85}
.dp-empty{color:#54656f;font-size:13px;text-align:center;margin:24px 12px}
.dp-emb{display:flex;flex-direction:column;flex-wrap:nowrap;gap:0;padding:0;min-height:0;height:100%;flex:1;background:#efeae2;align-items:stretch;justify-content:flex-start}
.dp-bar{display:flex;flex-direction:column;gap:8px;padding:10px 12px;background:#fff;border-bottom:1px solid #cfc8ba}
.dp-bar select{border:1px solid #8f86a3;border-radius:8px;padding:7px 9px;font:700 13px var(--font-manrope),system-ui,sans-serif;background:#fff;color:#14101f;width:100%}
.dp-holder{display:flex;gap:8px;align-items:baseline;font-size:13px}.dp-holder span{color:#3f3a4a}
.dp-actions.row{flex-direction:row}.dp-actions.row button{flex:1;padding:7px}
.dp-emb .dp-seg button.on{color:#075e54}
.dp-emb .dp-note,.dp-emb .dp-err{font-size:12.5px;padding:7px 10px}
@media (max-width:520px){.dp{padding:20px 16px;gap:24px}.dp-phone{width:100%;border-width:8px;border-radius:36px}}
`;
