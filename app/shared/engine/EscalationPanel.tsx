'use client';
import { settledElsewhere } from './settled';
import { useState } from 'react';
import { BusyButton } from './BusyButton';
import { IssueReview, StepReview, WaitReview } from './StepReview';
import { useEngine } from './useEngine';
import type { Api, DecisionDetail, EscalationWork } from './types';

/**
 * A timer's escalation, opened (docs/spec/decisions.md): the work that answers it, in place. A late wait is chased or its
 * answer recorded; an issue opens on its own steps and outcome; a date opens the step, the letter or the new dates it calls for.
 * Each settles the task by itself. "Mark As Reviewed" is for when nothing on the case has to change.
 */
const CSS = `
.esc{padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.esc-lead{margin:0;font-size:13.5px;line-height:1.5;color:#334155}
.esc-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.esc-btn{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:7px 14px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.esc-btn.go{background:#5A27E0;color:#fff}
.esc-btn:disabled{opacity:.6;cursor:default}
.esc-f{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:700;color:#334155}
.esc-f input,.esc-f textarea{border:1px solid #d0d5dd;border-radius:8px;padding:8px 10px;font:inherit;font-size:13px;font-weight:400;color:#0f172a;width:100%;box-sizing:border-box}
.esc-two{display:grid;grid-template-columns:repeat(2,minmax(0,220px));gap:12px}
.esc-list{margin:0;padding-left:18px;font-size:13px;line-height:1.6;color:#0f172a}
.esc-h{font-size:12.5px;font-weight:700;color:#334155;margin-bottom:4px}
.esc-err{font-size:12.5px;font-weight:600;color:#b91c1c}
`;

export function EscalationPanel({ api, detail, target, onDone }: { api: Api; detail: DecisionDetail; target: EscalationWork; onDone: (word?: string) => void }) {
  const d = detail.decision;
  const [err, setErr] = useState<string | null>(null);
  const attempt = async (work: () => Promise<unknown>, word = 'Done'): Promise<boolean> => {
    setErr(null);
    try { await work(); } catch (e: unknown) {
      // Dealt with already, in another tab or by the work itself: it just goes.
      if (!settledElsewhere(e)) { setErr(e instanceof Error ? e.message : 'It was unsuccessful.'); return false; }
    }
    window.dispatchEvent(new Event('conveyi:counts'));
    onDone(word);
    return true;
  };
  const command = (body: Record<string, unknown>, word?: string) => attempt(() => api(`/matters/${d.matterId}/engine`, { method: 'POST', body: JSON.stringify(body) }), word);
  const reviewed = <BusyButton className="esc-btn" busyLabel="Recording…" doneLabel="Reviewed" onClick={() => attempt(() => api(`/decisions/${d.eventId}/resolve`, { method: 'POST', body: JSON.stringify({ option: 'approve' }) }))}>Mark As Reviewed</BusyButton>;
  return (
    <div className="esc">
      <style>{CSS}</style>
      {target.type !== 'issue' && target.type !== 'wait' && detail.context?.headline && <p className="esc-lead">{detail.context.headline}</p>}
      {target.type === 'issue' && <IssueReview api={api} matterId={d.matterId} issueId={target.id} onDone={() => onDone('Done')} />}
      {target.type === 'step' && <StepReview api={api} matterId={d.matterId} stepKey={target.id} onDone={() => onDone('Done')} />}
      {target.type === 'wait' && <WaitReview api={api} matterId={d.matterId} wait={target.id} onDone={() => onDone('Done')} />}
      {target.type === 'letter' && <Letter target={target} onSend={(subject, body) => attempt(() => api(`/decisions/${d.eventId}/letter`, { method: 'POST', body: JSON.stringify({ subject, body }) }), 'Sent')} />}
      {(target.type === 'dates' || target.type === 'review') && <Outstanding api={api} matterId={d.matterId} items={target.outstanding ?? []} dates={target.type === 'dates'} onDates={(exchange, completion) => command({ type: 'set_target_dates', targetExchangeDate: exchange, targetCompletionDate: completion })} />}
      {err && <div className="esc-err">{err}</div>}
      <div className="esc-acts">
        {target.type === 'wait' && (() => {
          const at = target.id.indexOf(':');
          return <BusyButton className="esc-btn go" busyLabel="Sending…" doneLabel="Sent" onClick={() => command({ type: 'chase_now', waitKey: at < 0 ? target.id : target.id.slice(0, at), subject: at < 0 ? null : target.id.slice(at + 1) || null }, 'Sent')}>Chase Now</BusyButton>;
        })()}
        {target.type !== 'issue' && reviewed}
      </div>
    </div>
  );
}

function Letter({ target, onSend }: { target: Extract<EscalationWork, { type: 'letter' }>; onSend: (subject: string, body: string) => Promise<boolean> }) {
  const [subject, setSubject] = useState(target.subject ?? '');
  const [body, setBody] = useState(target.body ?? '');
  return (
    <>
      <div className="esc-h" style={{ margin: 0 }}>Email to the {(target.to ?? 'client').replace(/_/g, ' ')}</div>
      <label className="esc-f">Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="esc-f">Message<textarea rows={Math.min(16, Math.max(8, body.split('\n').length + 2))} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <div className="esc-acts"><BusyButton className="esc-btn go" busyLabel="Sending…" doneLabel="Sent" disabled={!subject.trim() || !body.trim()} onClick={() => onSend(subject.trim(), body.trim())}>Send</BusyButton></div>
    </>
  );
}

/** What is still holding the case, and (for the date we aimed at) the new dates. */
function Outstanding({ api, matterId, items, dates, onDates }: { api: Api; matterId: string; items: string[]; dates: boolean; onDates: (exchange: string | null, completion: string | null) => Promise<boolean> }) {
  const eng = useEngine(matterId, api, undefined, { events: false });
  const s = eng.view?.state;
  const [ex, setEx] = useState<string | null>(null), [co, setCo] = useState<string | null>(null);
  if (!eng.view || !s) return <div style={{ fontSize: 13, color: eng.err ? '#b91c1c' : '#94a3b8' }}>{eng.err ?? 'Loading…'}</div>;
  const exchange = ex ?? s.targetExchangeDate?.slice(0, 10) ?? '', completion = co ?? s.targetCompletionDate?.slice(0, 10) ?? '';
  const moved = exchange !== (s.targetExchangeDate?.slice(0, 10) ?? '') || completion !== (s.targetCompletionDate?.slice(0, 10) ?? '');
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      {items.length > 0 && <div><div className="esc-h">Outstanding</div><ul className="esc-list">{items.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {dates && <>
        <div className="esc-two">
          <label className="esc-f">Target Exchange<input type="date" value={exchange} min={today} onChange={(e) => setEx(e.target.value)} /></label>
          <label className="esc-f">Target Completion<input type="date" value={completion} min={exchange || today} onChange={(e) => setCo(e.target.value)} /></label>
        </div>
        <div className="esc-acts"><BusyButton className="esc-btn go" busyLabel="Saving…" doneLabel="Saved" disabled={!moved || !exchange || exchange < today || (!!completion && completion < exchange)} onClick={() => onDates(exchange || null, completion || null)}>Save New Dates</BusyButton></div>
      </>}
    </>
  );
}
