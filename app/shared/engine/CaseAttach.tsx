'use client';
/**
 * Add to a case from wherever the person is (the Tasks list's case header, the case, a task): a file, read on arrival
 * and filed where it belongs (triage, as an email's attachment would be), or a call, read for what it says like any note.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Paperclip } from '@/app/shared/icons';
import { BusyButton, UploadButton } from './BusyButton';
import { uploadFor } from './stepUploads';
import type { Api } from './types';

const CSS = `
.ca{position:relative;display:inline-flex}
.ca-b{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;color:#475569;cursor:pointer;padding:0}
.ca-b.on,.ca-b:hover{border-color:#5a27e0;color:#5a27e0}
.ca-pop{position:absolute;top:38px;right:0;z-index:50;width:340px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.14);padding:12px;display:grid;gap:8px;text-align:left;font-size:13px}
.ca-pop b{font-size:13.5px}
.ca-row{display:flex;gap:8px;flex-wrap:wrap}
.ca-pop textarea{width:100%;box-sizing:border-box;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;font:inherit;font-size:13px;resize:vertical}
.ca-pop input[type=number]{width:90px;border:1px solid #e2e8f0;border-radius:8px;padding:6px 8px;font:inherit;font-size:13px}
.ca-msg{font-size:12.5px;line-height:1.45;color:#166534;display:flex;gap:6px;align-items:flex-start}
.ca-err{font-size:12.5px;color:#b91c1c}
`;

export function CaseAttach({ api, matterId, onChanged }: { api: Api; matterId: string; onChanged?: () => void }) {
  const [open, setOpen] = useState<null | 'menu' | 'call'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [mins, setMins] = useState('');
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(null); };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [open]);
  const done = (m: string) => { setMsg(m); setErr(null); onChanged?.(); window.dispatchEvent(new Event('conveyi:counts')); };
  return (
    <span className="ca" ref={box}>
      <style>{CSS}</style>
      <button type="button" className={`ca-b${open ? ' on' : ''}`} aria-label="Add A File Or A Call" title="Add A File Or A Call" onClick={() => { setMsg(null); setErr(null); setOpen(open ? null : 'menu'); }}><Paperclip size={16} /></button>
      {open && (
        <span className="ca-pop" role="dialog" aria-label="Add To The Case">
          <b>Add To The Case</b>
          <span className="ca-row">
            <UploadButton label="Upload A File" className="ep-btn" onFiles={async (files, progress) => {
              setErr(null);
              try { const r = await uploadFor(api, matterId, undefined, files, progress); done(r.text || 'Filed on the case.'); return true; }
              catch (e: unknown) { setErr(e instanceof Error ? e.message : 'The upload failed.'); return false; }
            }} />
            <button type="button" className={`ep-btn${open === 'call' ? ' primary' : ''}`} onClick={() => { setMsg(null); setOpen(open === 'call' ? 'menu' : 'call'); }}>Record A Call</button>
          </span>
          {open === 'call' && (
            <>
              <textarea rows={4} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Who called, and what was said" aria-label="The call" />
              <span className="ca-row" style={{ alignItems: 'center' }}>
                <input type="number" min={0} inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} placeholder="Minutes" aria-label="How long, in minutes" />
                <BusyButton className="ep-btn primary" busyLabel="Saving…" doneLabel="Saved" disabled={!text.trim()} onClick={async () => {
                  setErr(null);
                  try {
                    await api(`/matters/${matterId}/engine`, { method: 'POST', body: JSON.stringify({ type: 'record_note', kind: 'call', text: text.trim(), durationSeconds: mins.trim() ? Math.round(Number(mins) * 60) : null }) });
                    setText(''); setMins('');
                    done('Call recorded on the case, and read for anything it asks of us.');
                    return true;
                  } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'The call was not saved.'); return false; }
                }}>Save Call</BusyButton>
              </span>
            </>
          )}
          {msg && <span className="ca-msg"><Check size={16} /><span>{msg}</span></span>}
          {err && <span className="ca-err">{err}</span>}
        </span>
      )}
    </span>
  );
}
