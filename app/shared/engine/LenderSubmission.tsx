'use client';
import { useState } from 'react';
import { BusyButton } from './BusyButton';
import { CS_CSS } from './CompletionSheet';

/** Something the lender takes through its portal (lib/server/engine/lender-route.ts): the words to enter there, where, and the reference it gives back. */
export interface Submission { id: string; title: string; via: string | null; lender: string | null; portalUrl: string | null; panelNumber: string | null; phone: string | null; subject: string; body: string; doneAt?: string | null; reference?: string | null }
const VIA: Array<[string, string]> = [['lender_portal', "Lender's Own Portal"], ['lms', 'LMS'], ['lender_exchange', 'Lender Exchange'], ['email', 'Email Or Post']];

export function LenderSubmission({ x, chase, busy, onSubmit }: { x: Submission; /** Submitted already and not answered: the words that ask for the reply. */ chase?: boolean; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean | void> }) {
  const [via, setVia] = useState(x.via ?? '');
  const [reference, setReference] = useState('');
  const body = chase ? `We reported the following to you${x.doneAt ? ` on ${new Date(x.doneAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}${x.reference ? ` (your reference ${x.reference})` : ''} and have not had your reply. Please confirm whether the mortgage offer stands, and any conditions.\n\n${x.body}` : x.body;
  const [copied, setCopied] = useState(false);
  const row = (k: string, v: React.ReactNode) => <div className="cs-row"><span className="cs-k">{k}</span><span className="cs-v">{v}</span></div>;
  return (
    <div className="cs">
      <style>{CS_CSS}</style>
      <div className="cs-form">
        {x.lender && row('Lender', x.lender)}
        {x.panelNumber && row('Panel Number', x.panelNumber)}
        {x.phone && row('Telephone', x.phone)}
        {x.portalUrl && /^https:\/\//.test(x.portalUrl) && row('Portal', <a className="cs-link" href={x.portalUrl} target="_blank" rel="noopener noreferrer">Open Portal</a>)}
        {row('Subject', x.subject)}
        <div className="cs-row top"><span className="cs-k">Text</span><span className="cs-v"><textarea className="ep-input wide" readOnly rows={10} value={body} aria-label="Text for the lender" />
          <button type="button" className="cs-link" onClick={() => void navigator.clipboard.writeText(body).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy Text'}</button></span></div>
        <label className={`cs-row${via ? '' : ' missing'}`}><span className="cs-k">Submitted By</span><span className="cs-v"><select className="ep-input" value={via} onChange={(e) => setVia(e.target.value)}><option value="">Select</option>{VIA.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></span></label>
        <label className="cs-row"><span className="cs-k">Lender&apos;s Reference</span><span className="cs-v"><input className="ep-input" placeholder="Optional" value={reference} onChange={(e) => setReference(e.target.value)} /></span></label>
        <div className="cs-a"><BusyButton className="ep-btn primary" disabled={busy || !via} busyLabel="Recording…" doneLabel="Recorded" onClick={async () => onSubmit(chase ? { type: 'lender_submission_chased', id: x.id, reference: reference.trim() || null } : { type: 'lender_submission_made', id: x.id, via, reference: reference.trim() || null })}>{chase ? 'Record Chased' : 'Record Submitted'}</BusyButton></div>
      </div>
    </div>
  );
}
