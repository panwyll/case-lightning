'use client';
/**
 * The helper: a question button in the corner of every page that opens a chat about CONVEYi, answered from its guides
 * (lib/server/help). It knows how CONVEYi works; it cannot see the firm's cases. The conversation lasts the browser tab.
 */
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from '@/app/shared/icons';

type Turn = { role: 'user' | 'assistant'; content: string };

const SUGGEST = ['How do I connect InTouch?', 'What happens when I approve a task?', 'How does email filing work?', 'What does my client see on their portal?'];
const KEY = 'conveyi:help';

const CSS = `
.hc-open{position:fixed;right:16px;bottom:16px;z-index:50;width:46px;height:46px;border:0;border-radius:50%;background:#5A27E0;color:#fff;display:grid;place-items:center;font:800 20px var(--font-manrope),system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(90,39,224,.35)}
.hc-open:hover{background:#4a1fbe}
/* Room under every page, so the last row scrolls clear of the button. */
.sh-main{padding-bottom:76px!important}
.hc-open:focus-visible,.hc button:focus-visible,.hc textarea:focus-visible{outline:2px solid #5A27E0;outline-offset:2px}
.hc{position:fixed;right:20px;bottom:20px;z-index:55;width:400px;max-width:calc(100vw - 32px);height:min(640px,calc(100vh - 96px));background:#fff;border:1px solid #e3e0ef;border-radius:16px;box-shadow:0 18px 48px rgba(28,21,48,.22);display:flex;flex-direction:column;overflow:hidden;font-family:var(--font-manrope),system-ui,sans-serif;color:#0f172a}
.hc-h{display:flex;align-items:center;gap:10px;padding:13px 14px;border-bottom:1px solid #eeecf5}
.hc-h b{flex:1;font-size:15px}
.hc-h button{border:0;background:none;color:#475569;cursor:pointer;display:flex;padding:4px;border-radius:6px}
.hc-h .hc-new{font:600 12.5px var(--font-manrope),system-ui,sans-serif;color:#5A27E0}
.hc-list{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:12px}
.hc-u{align-self:flex-end;max-width:85%;background:#5A27E0;color:#fff;border-radius:14px 14px 4px 14px;padding:8px 12px;font-size:14px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
.hc-a{align-self:flex-start;max-width:95%;font-size:14px;line-height:1.55;color:#1e293b;overflow-wrap:anywhere}
.hc-a p{margin:0 0 8px}.hc-a p:last-child{margin-bottom:0}
.hc-a ul,.hc-a ol{margin:0 0 8px;padding-left:20px}.hc-a li{margin:2px 0}
.hc-a code{background:#f3f1fa;border-radius:4px;padding:0 4px;font-size:13px}
.hc-hello{color:#475569;font-size:14px;line-height:1.5}
.hc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.hc-chips button{border:1px solid #ddd5f7;background:#faf8ff;color:#4a1fbe;border-radius:999px;padding:6px 11px;font:600 12.5px var(--font-manrope),system-ui,sans-serif;cursor:pointer;text-align:left}
.hc-dots{display:inline-flex;gap:4px;padding:6px 0}.hc-dots i{width:6px;height:6px;border-radius:50%;background:#a99be0;animation:hc-b 1s infinite ease-in-out}.hc-dots i:nth-child(2){animation-delay:.15s}.hc-dots i:nth-child(3){animation-delay:.3s}
@keyframes hc-b{0%,80%,100%{opacity:.3}40%{opacity:1}}
@media (prefers-reduced-motion:reduce){.hc-dots i{animation:none}}
.hc-in{border-top:1px solid #eeecf5;padding:10px;display:flex;gap:8px;align-items:flex-end}
.hc-in textarea{flex:1;min-width:0;resize:none;border:1px solid #d9d4ea;border-radius:10px;padding:9px 11px;font:14px/1.4 var(--font-manrope),system-ui,sans-serif;max-height:120px}
.hc-in button{border:0;border-radius:10px;background:#5A27E0;color:#fff;padding:10px 14px;font:700 13.5px var(--font-manrope),system-ui,sans-serif;cursor:pointer}
.hc-in button:disabled{opacity:.5;cursor:default}
.hc-foot{padding:0 12px 10px;font-size:11.5px;color:#64748b}
@media (max-width:520px){.hc{right:8px;left:8px;width:auto;max-width:none;bottom:8px;height:calc(100vh - 72px)}.hc-open{right:12px;bottom:12px;width:42px;height:42px}}
`;

/** A little Markdown, drawn as elements (never as HTML): paragraphs, lists, bold and code. */
function inline(text: string, key: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) =>
    part.startsWith('**') ? <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong> : part.startsWith('`') ? <code key={`${key}-${i}`}>{part.slice(1, -1)}</code> : <span key={`${key}-${i}`}>{part}</span>
  );
}
function Answer({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, `li${blocks.length}-${i}`)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  let para: string[] = [];
  const flushPara = () => { if (para.length) { blocks.push(<p key={blocks.length}>{inline(para.join(' ').replace(/^#+\s*/, ''), `p${blocks.length}`)}</p>); para = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const num = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || num) {
      flushPara();
      const ordered = !!num;
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] }; }
      list.items.push((bullet ?? num)![1]);
    } else if (!line) { flushPara(); flush(); }
    else { flush(); para.push(line); }
  }
  flushPara(); flush();
  return <div className="hc-a">{blocks}</div>;
}

export function HelpChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try { const saved = sessionStorage.getItem(KEY); if (saved) setTurns(JSON.parse(saved) as Turn[]); } catch { /* storage off */ }
  }, []);
  useEffect(() => {
    if (busy) return;
    try { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-40))); } catch { /* storage off */ }
  }, [turns, busy]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [turns, open]);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const next: Turn[] = [...turns, { role: 'user', content: question }];
    setTurns([...next, { role: 'assistant', content: '' }]);
    setText('');
    setBusy(true);
    try {
      const r = await fetch('/api/v1/help/chat', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns: next, page: pathname ?? null }) });
      if (!r.ok || !r.body) {
        const why = ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The helper could not answer just now.';
        setTurns([...next, { role: 'assistant', content: why }]);
        return;
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let answer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += dec.decode(value, { stream: true });
        setTurns([...next, { role: 'assistant', content: answer }]);
      }
      if (!answer.trim()) setTurns([...next, { role: 'assistant', content: 'No answer came back. Try asking again.' }]);
    } catch {
      setTurns([...next, { role: 'assistant', content: 'The helper could not be reached. Check your connection and try again.' }]);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <>
        <style>{CSS}</style>
        <button type="button" className="hc-open" onClick={() => setOpen(true)} aria-label="Help: ask about CONVEYi" title="Help: ask about CONVEYi"><span aria-hidden="true">?</span></button>
      </>
    );
  }
  return (
    <>
      <style>{CSS}</style>
      <section className="hc" role="dialog" aria-label="Ask about CONVEYi">
        <div className="hc-h">
          <b>Ask About CONVEYi</b>
          {turns.length > 0 && <button type="button" className="hc-new" disabled={busy} onClick={() => setTurns([])}>New Chat</button>}
          <button type="button" aria-label="Close the helper" onClick={() => setOpen(false)}><X size={18} /></button>
        </div>
        <div className="hc-list" ref={list} aria-live="polite">
          {turns.length === 0 && (
            <>
              <div className="hc-hello">Ask how anything in CONVEYi works, or how to do something. Answers come from CONVEYi&apos;s own guides.</div>
              <div className="hc-chips">{SUGGEST.map((s) => <button key={s} type="button" onClick={() => void ask(s)}>{s}</button>)}</div>
            </>
          )}
          {turns.map((t, i) => t.role === 'user'
            ? <div key={i} className="hc-u">{t.content}</div>
            : t.content ? <Answer key={i} text={t.content} /> : <div key={i} className="hc-dots" aria-label="Writing an answer"><i /><i /><i /></div>)}
        </div>
        <form className="hc-in" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
          <textarea id="hc-text" ref={box} rows={1} value={text} placeholder="Ask a question" aria-label="Your question" disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text); } }} />
          <button type="submit" disabled={busy || !text.trim()}>Ask</button>
        </form>
        <div className="hc-foot">It knows how CONVEYi works. It cannot see your cases or change anything.</div>
      </section>
    </>
  );
}
