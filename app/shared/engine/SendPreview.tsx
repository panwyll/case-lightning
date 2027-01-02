'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SendPreviewItem, SendPreviewView } from '@/lib/server/engine/send-preview';
import { BusyButton, UploadButton } from './BusyButton';
import { uploadCaseFile } from './uploadCaseFile';
import { PdfView } from './PdfView';
import { focusQuietly } from '@/app/shared/scroll-within';
import { PROPOSAL_MESSAGE_CSS, ProposalMessage } from './ProposalMessage';
import type { Api, ProposalPreview } from './types';
import { AlertTriangle, ChevronRight, FileText } from '@/app/shared/icons';

/**
 * A send from the Tasks list, shown before it goes: the covering message (to, channel, subject, body) beside the form
 * or document itself (the real form page read-only, the file in the document viewer, the words of a document the
 * engine wrote). Send does the task's own action; a proposal can be edited or declined here too. Opened in place on the row.
 */
const CSS = `
.sp{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:14px;border:1px solid #e6e8ee;border-radius:12px;background:#fff;padding:12px 14px}
@media (max-width:1100px){.sp{grid-template-columns:minmax(0,1fr)}}
.sp-col{min-width:0;display:flex;flex-direction:column}
.sp.wait{min-height:640px}
.sp-col .pm{margin:0;max-height:560px;overflow:auto;overflow-wrap:anywhere}
.sp-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.sp-tab{display:inline-flex;align-items:center;gap:6px;border:1px solid #d0d5dd;background:#fff;color:#334155;border-radius:999px;padding:4px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.sp-tab.on{border-color:#5A27E0;background:#f5f3ff;color:#5A27E0}
.sp-view{border:1px solid #e6e8ee;border-radius:10px;background:#f8fafc;height:560px;overflow:auto;position:relative}
.sp-view.short{height:auto}
.sp-view iframe{width:100%;height:100%;border:0;background:#fff;display:block}
.sp-view img{max-width:100%;display:block;margin:0 auto}
.sp-doc{margin:12px auto;max-width:720px;background:#fff;border:1px solid #e6e8ee;border-radius:6px;padding:20px 24px;font:inherit;font-size:13px;line-height:1.6;color:#0f172a;white-space:pre-wrap}
.sp-none{display:flex;align-items:center;gap:8px;padding:16px;font-size:13px;color:#475569}
.sp-open{display:inline-flex;align-items:center;gap:2px;font-size:12.5px;font-weight:700;color:#5A27E0;text-decoration:none;margin-left:auto}
.sp-acts{grid-column:1/-1;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sp-warn{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#92400e;flex-basis:100%}
.sp-email{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:700;color:#334155;margin-bottom:10px}
.sp-email input{border:1px solid #d0d5dd;border-radius:8px;padding:8px 10px;font:inherit;font-size:13px;font-weight:400;color:#0f172a}
.sp-note{font-size:12.5px;color:#475569}
.sp-err{font-size:12.5px;font-weight:600;color:#b91c1c;flex-basis:100%}
`;

export function SendPreview({ api, matterId, target, sendLabel = 'Send', onSend, onEdit, onDecline, onCancel, buttons = { send: 'tl-btn go', cancel: 'tl-btn' } }: {
  api: Api;
  /** The page's own button classes (the Tasks list's, or the case view's). */
  buttons?: { send: string; cancel: string };
  matterId: string;
  target: { decision: string } | { step: string };
  sendLabel?: string;
  /** Does the send; resolves false (or throws with the reason) when it did not go. */
  onSend: (email?: string) => Promise<boolean>;
  /** A proposal whose words can be changed before it goes: opens it for editing. */
  onEdit?: () => void;
  /** A proposal: not to be sent at all. */
  onDecline?: () => Promise<boolean>;
  /** Only where nothing else closes it (the case view's, over the page); on the Tasks list the row's Close Preview does. */
  onCancel?: () => void;
}) {
  const [view, setView] = useState<SendPreviewView | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const [round, setRound] = useState(0);
  const [email, setEmail] = useState('');
  const q = 'decision' in target ? `decision=${encodeURIComponent(target.decision)}` : `step=${encodeURIComponent(target.step)}`;
  useEffect(() => {
    let live = true;
    api<{ preview: SendPreviewView }>(`/matters/${matterId}/send-preview?${q}`)
      .then((r) => { if (live) setView(r.preview); })
      .catch((e: unknown) => { if (live) setLoadErr(e instanceof Error ? e.message : 'The preview could not be built.'); });
    return () => { live = false; };
  }, [api, matterId, q, round]);

  const act = (fn: () => Promise<boolean>) => async (): Promise<boolean> => {
    setSendErr(null);
    try { return await fn(); }
    catch (e: unknown) { setSendErr(e instanceof Error ? e.message : 'It was unsuccessful.'); return false; }
  };
  const item = view?.items[shown] ?? null;
  return (
    <div className={`sp${!view && !loadErr ? ' wait' : ''}`} aria-label="What will be sent">
      <style>{CSS + PROPOSAL_MESSAGE_CSS}</style>
      <div className="sp-col">
        {!view && !loadErr && <div className="sp-none">Loading…</div>}
        {loadErr && <div className="sp-err">{loadErr}</div>}
        {view?.needsEmail && <label className="sp-email">{view.needsEmail}&apos;s Email<input type="email" ref={focusQuietly} value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
        {view?.message && <ProposalMessage msg={view.message as ProposalPreview} />}
      </div>
      <div className="sp-col">
        {view && view.items.length > 0 && (
          <div className="sp-tabs" role="tablist">
            {view.items.map((it, i) => <button key={i} type="button" role="tab" aria-selected={i === shown} className={`sp-tab${i === shown ? ' on' : ''}`} onClick={() => setShown(i)}><FileText size={16} />{it.label}</button>)}
            {item && (item.kind === 'document' || item.kind === 'form') && <a className="sp-open" href={item.url} target="_blank" rel="noopener noreferrer">Open<ChevronRight size={16} /></a>}
          </div>
        )}
        {item && <ItemView key={`${shown}:${item.label}`} item={item} />}
        {item?.kind === 'unavailable' && item.upload && <div style={{ marginTop: 8 }}><UploadButton label={`Upload ${item.label}`} className={buttons.send} onFiles={async (files) => act(async () => { for (const f of files) await uploadCaseFile(api, matterId, f); setShown(0); setRound((n) => n + 1); return true; })()} /></div>}
        {item?.kind === 'unavailable' && item.addTemplate && <div><BusyButton className={buttons.send} busyLabel="Adding…" doneLabel="Added" onClick={act(async () => { await api('/admin/doc-templates/examples', { method: 'POST', body: JSON.stringify({ only: item.addTemplate }) }); setRound((n) => n + 1); return true; })}>Use Standard Letter</BusyButton></div>}
      </div>
      <div className="sp-acts">
        {view?.problem && <span className="sp-warn"><AlertTriangle size={16} />{view.problem}</span>}
        {sendErr && <span className="sp-err">{sendErr}</span>}
        <BusyButton className={buttons.send} busyLabel="Sending…" doneLabel="Sent" disabled={!view || (!!view.needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) || view.items.some((x) => x.kind === 'unavailable' && (!!x.addTemplate || !!x.upload?.required))} onClick={act(() => onSend(view?.needsEmail ? email.trim() : undefined))}>{sendLabel}</BusyButton>
        {onEdit && view?.editable && <button type="button" className={buttons.cancel} style={{ margin: 0 }} onClick={onEdit}>Edit</button>}
        {onDecline && <BusyButton className={buttons.cancel} busyLabel="Declining…" doneLabel="Declined" onClick={act(onDecline)}>Decline</BusyButton>}
        {onCancel && <button type="button" className={buttons.cancel} style={{ margin: 0 }} onClick={onCancel}>Cancel</button>}
        {view?.note && <span className="sp-note">{view.note}</span>}
      </div>
    </div>
  );
}

/** One form or document: the form page framed, a PDF in the viewer, a text file or the engine's words as a page, an image as itself. */
function ItemView({ item }: { item: SendPreviewItem }) {
  const [doc, setDoc] = useState<{ type: 'pdf' | 'text' | 'image' | 'other'; text?: string } | null>(null);
  useEffect(() => {
    if (item.kind !== 'document') return;
    let live = true;
    fetch(item.url, { credentials: 'include' }).then(async (r) => {
      const type = r.headers.get('content-type') ?? '';
      if (!live) return;
      if (!r.ok) setDoc({ type: 'other' });
      else if (/pdf/i.test(type) || /\.pdf$/i.test(item.fileName ?? '')) setDoc({ type: 'pdf' });
      else if (/^text\//.test(type)) setDoc({ type: 'text', text: await r.text() });
      else if (/^image\//.test(type)) setDoc({ type: 'image' });
      else setDoc({ type: 'other' });
    }).catch(() => { if (live) setDoc({ type: 'other' }); });
    return () => { live = false; };
  }, [item]);
  if (item.kind === 'form') return <div className="sp-view"><iframe title={item.label} src={item.url} /></div>;
  if (item.kind === 'text') return <div className="sp-view"><div className="sp-doc">{item.text}</div></div>;
  if (item.kind === 'unavailable') return <div className="sp-view short"><div className="sp-none"><AlertTriangle size={16} />{item.reason}</div></div>;
  if (!doc) return <div className="sp-view"><div className="sp-none">Loading…</div></div>;
  if (doc.type === 'pdf') return <div className="sp-view dp-srcbody"><PdfView url={item.url} page={1} quote={null} /></div>;
  if (doc.type === 'text') return <div className="sp-view"><div className="sp-doc">{doc.text}</div></div>;
  if (doc.type === 'image') return <div className="sp-view"><img src={item.url} alt={item.label} /></div>;
  return <div className="sp-view"><div className="sp-none"><FileText size={16} />{item.fileName ?? item.label}: no inline preview for this kind of file. Open it to read it.</div></div>;
}

/**
 * The case view's version (its Tasks tab): a Preview button that opens the same preview over the page; Send runs the step's
 * own command. The Tasks list opens it in place on the row instead.
 */
export function PreviewSend({ api, matterId, target, sendLabel, onSend, onEdit, onDecline, disabled }: { api: Api; matterId: string; target: { decision: string } | { step: string }; sendLabel: string; onSend: (email?: string) => Promise<boolean>; onEdit?: () => void; onDecline?: () => Promise<boolean>; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" className="ep-btn" style={{ margin: 0 }} disabled={disabled} onClick={() => setOpen(true)}>Preview</button>
      <BusyButton className="ep-btn primary" busyLabel="Sending…" doneLabel="Sent" disabled={disabled} onClick={() => onSend()}>{sendLabel}</BusyButton>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="ep-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-label="Preview" style={{ width: '100%', maxWidth: 1240 }}>
            <SendPreview api={api} matterId={matterId} target={target} sendLabel={sendLabel} buttons={{ send: 'ep-btn primary', cancel: 'ep-btn' }} onCancel={() => setOpen(false)} onEdit={onEdit && (() => { setOpen(false); onEdit(); })} onDecline={onDecline && (async () => { const ok = await onDecline(); if (ok) setTimeout(() => setOpen(false), 1500); return ok; })} onSend={async (to) => { const ok = await onSend(to); if (ok) setTimeout(() => setOpen(false), 1500); return ok; }} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
