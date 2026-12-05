'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

type Person = { phone: string; name: string; who: string; kind: 'client' | 'staff'; userId: string | null; note: string | null };
type Msg = { id: string; direction: 'IN' | 'OUT'; body: string; template: string | null; status: string; at: string };
type View = { connected: boolean; firmNumber: string | null; people: Person[]; thread: Msg[] };

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/v1/dev/whatsapp${path}`, { credentials: 'include', headers: { 'content-type': 'application/json' }, cache: 'no-store', ...init });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error || `HTTP ${r.status}`);
  return b as T;
}

/** Local only: the demo phone. Pick who you are, type, and see what CONVEYi does with it, as it would live. */
export function DevPhone() {
  const [v, setV] = useState<View | null>(null);
  const [me, setMe] = useState<Person | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'send' | 'summary' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async (phone: string | null) => {
    try {
      const r = await call<View>(phone ? `?phone=${encodeURIComponent(phone)}` : '');
      setV(r);
      setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); }
  }, []);

  useEffect(() => { void load(null); }, [load]);
  useEffect(() => { if (v && !me && v.people.length) setMe(v.people.find((p) => p.kind === 'client') ?? v.people[0]); }, [v, me]);
  // Live: what CONVEYi sends (an answer, an alert from something done elsewhere) shows up without a reload.
  useEffect(() => {
    if (!me) return;
    void load(me.phone);
    const t = setInterval(() => void load(me.phone), 3000);
    return () => clearInterval(t);
  }, [me, load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [v?.thread.length, me?.phone]);

  const send = async () => {
    if (!me || !text.trim()) return;
    setBusy('send');
    try {
      await call('', { method: 'POST', body: JSON.stringify({ phone: me.phone, text: text.trim(), name: me.name }) });
      setText('');
      await load(me.phone);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Not sent.'); }
    finally { setBusy(null); }
  };
  const summary = async () => {
    if (!me) return;
    setBusy('summary');
    try { await call('', { method: 'POST', body: JSON.stringify({ phone: me.phone, action: 'summary' }) }); await load(me.phone); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Not sent.'); }
    finally { setBusy(null); }
  };

  if (!v) return <main className="dp"><style>{CSS}</style><p className="dp-empty">{err ?? 'Loading…'}</p></main>;
  const staff = v.people.filter((p) => p.kind === 'staff');
  const clients = v.people.filter((p) => p.kind === 'client');
  let lastDay = '';

  return (
    <main className="dp">
      <style>{CSS}</style>
      <aside className="dp-list">
        <h1>WhatsApp</h1>
        {!v.connected && <p className="dp-err">Not connected. Run npm run dev:db.</p>}
        {[['Your People', staff], ['Clients', clients]].map(([label, list]) => (list as Person[]).length > 0 && (
          <section key={label as string}>
            <h2>{label as string}</h2>
            {(list as Person[]).map((p) => (
              <button key={p.phone} className={`dp-who${me?.phone === p.phone ? ' on' : ''}`} onClick={() => setMe(p)}>
                <b>{p.name}</b>
                <span>{p.who}</span>
                {p.note && <i>{p.note}</i>}
              </button>
            ))}
          </section>
        ))}
      </aside>

      {me && (
        <div className="dp-phone">
          <header>
            <div className="dp-av">C</div>
            <div><b>Anwyll &amp; Co</b><span>{v.firmNumber ?? 'WhatsApp'}</span></div>
            <small>{me.name}</small>
          </header>
          <div className="dp-chat">
            {v.thread.length === 0 && <p className="dp-empty">No messages yet.</p>}
            {v.thread.map((m) => {
              const d = day(m.at);
              const showDay = d !== lastDay;
              lastDay = d;
              // The person holding the phone wrote IN (to the firm): their bubbles are on the right.
              const mine = m.direction === 'IN';
              return (
                <div key={m.id}>
                  {showDay && <div className="dp-day">{d}</div>}
                  <div className={`dp-msg ${mine ? 'mine' : 'theirs'}`}>
                    {m.template && !mine && m.template.startsWith('conveyi_') && !m.status.includes('held until') && <em>Template</em>}
                    <p>{m.body}</p>
                    <span>{time(m.at)}{m.status.startsWith('FAILED') ? ' · Not Delivered' : ''}</span>
                  </div>
                </div>
              );
            })}
            <div ref={end} />
          </div>
          {me.kind === 'staff' && me.note?.includes('Summary') && (
            <div className="dp-tools"><button onClick={() => void summary()} disabled={!!busy}>{busy === 'summary' ? 'Sending…' : 'Send Summary Now'}</button></div>
          )}
          <form className="dp-in" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" disabled={!!busy} />
            <button type="submit" disabled={!!busy || !text.trim()}>{busy === 'send' ? 'Sending…' : 'Send'}</button>
          </form>
          {err && <p className="dp-err">{err}</p>}
        </div>
      )}
    </main>
  );
}

const CSS = `
.dp{display:flex;gap:32px;padding:32px;min-height:100vh;background:#f4f5f8;font-family:Inter,system-ui,sans-serif;color:#0f172a;justify-content:center}
.dp-list{width:300px;flex:none}
.dp-list h1{font-size:20px;margin:0 0 16px}
.dp-list h2{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;margin:18px 0 8px}
.dp-who{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;padding:10px 12px;border:1px solid #e6e8ee;border-radius:10px;background:#fff;margin-bottom:6px;cursor:pointer;font:inherit}
.dp-who b{font-size:14px}.dp-who span{font-size:12px;color:#64748b}.dp-who i{font-style:normal;font-size:11px;color:#15803d;font-weight:600}
.dp-who.on{border-color:#5a27e0;box-shadow:0 0 0 2px #5a27e01f}
.dp-phone{width:390px;height:760px;flex:none;border-radius:36px;border:10px solid #111827;background:#efeae2;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px #0f172a33}
.dp-phone header{display:flex;align-items:center;gap:10px;padding:14px 14px 12px;background:#075e54;color:#fff}
.dp-phone header b{display:block;font-size:15px}.dp-phone header span{display:block;font-size:12px;opacity:.8}
.dp-phone header small{margin-left:auto;font-size:11px;opacity:.85;text-align:right;max-width:110px}
.dp-av{width:34px;height:34px;border-radius:50%;background:#5a27e0;display:grid;place-items:center;font-weight:700}
.dp-chat{flex:1;overflow-y:auto;padding:12px 10px}
.dp-day{text-align:center;font-size:11px;color:#54656f;background:#fff;border-radius:8px;padding:3px 10px;margin:10px auto;width:max-content}
.dp-msg{max-width:82%;margin:4px 0;padding:7px 9px 5px;border-radius:9px;font-size:14px;line-height:1.38;box-shadow:0 1px 1px #0000001a}
.dp-msg p{margin:0;white-space:pre-wrap;word-wrap:break-word}
.dp-msg span{display:block;text-align:right;font-size:11px;color:#667781;margin-top:3px}
.dp-msg em{display:block;font-style:normal;font-size:10px;font-weight:700;text-transform:uppercase;color:#5a27e0;margin-bottom:2px}
.dp-msg.mine{margin-left:auto;background:#d9fdd3}.dp-msg.theirs{background:#fff}
.dp-tools{padding:6px 10px;background:#efeae2}
.dp-tools button{width:100%;padding:8px;border:1px solid #5a27e0;color:#5a27e0;background:#fff;border-radius:18px;font:inherit;font-weight:600;cursor:pointer}
.dp-in{display:flex;gap:8px;padding:8px 10px 14px;background:#efeae2}
.dp-in input{flex:1;border:0;border-radius:20px;padding:10px 14px;font:inherit;font-size:14px;outline:none}
.dp-in button{border:0;border-radius:20px;padding:0 16px;background:#00a884;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.dp-in button:disabled,.dp-tools button:disabled{opacity:.5;cursor:default}
.dp-empty{color:#64748b;font-size:13px;text-align:center}
.dp-err{color:#b91c1c;font-size:12px;padding:0 12px}
`;
