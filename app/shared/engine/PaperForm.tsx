'use client';
import { useEffect, useState } from 'react';
import { BusyButton, Spin } from './BusyButton';
import { CS_CSS } from './CompletionSheet';
import { billTotals, paperGaps, type PaperDraft } from '@/lib/server/engine/case-papers';
import type { Api } from './types';

/** A paper drawn up from the case (lib/server/engine/case-papers.ts): filled in as far as the case goes, finished here. */
type Draft = PaperDraft & { madeAs: string | null; cannot: string | null };
const money = (p: number) => `£${(Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function PaperForm({ api, matterId, paper, busy, onSubmit, other }: { api: Api; matterId: string; paper: string; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean | void>; /** Done some other way. */ other?: React.ReactNode }) {
  const [d, setD] = useState<Draft | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    api<Draft>(`/matters/${matterId}/engine/draft?kind=paper&paper=${paper}`).then((r) => { if (!live) return; setD(r); setV(Object.fromEntries(r.groups.flatMap((g) => g.fields).map((q) => [q.key, q.value]))); }).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : 'Could not prepare the document.'));
    return () => { live = false; };
  }, [api, matterId, paper, round]);
  if (err && !d) return <><div className="ep-err">{err}</div>{other}</>;
  if (!d) return <Spin>Loading…</Spin>;
  const gaps = paperGaps(d, v), bill = paper === 'final_bill' ? billTotals(v) : null;
  return (
    <div className="cs">
      <style>{CS_CSS}</style>
      <div className="cs-form">
        {d.checks.length > 0 && <div className="cs-row top"><span className="cs-k">To Check</span><span className="cs-v"><ul style={{ margin: '5px 0 0', paddingLeft: 18, fontSize: 13.5, lineHeight: 1.5 }}>{d.checks.map((c) => <li key={c}>{c}</li>)}</ul></span></div>}
        {d.groups.map((g) => (
          <div key={g.label} style={{ display: 'grid', gap: 8 }}>
            <div className="cs-h" style={{ marginTop: 8 }}>{g.label}</div>
            {g.fields.map((q) => {
              const set = (x: string) => setV({ ...v, [q.key]: x }), x = v[q.key] ?? '';
              return (
                <label key={q.key} className={`cs-row${q.kind === 'long' ? ' top' : ''}${gaps.includes(q.label) ? ' missing' : ''}`}>
                  <span className="cs-k">{q.label}{q.ref ? <span style={{ fontWeight: 400 }}> ({q.ref})</span> : null}</span>
                  <span className="cs-v">
                    {q.kind === 'choice' ? <select className="ep-input wide" value={x} onChange={(e) => set(e.target.value)}>{q.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                      : q.kind === 'long' ? <textarea className="ep-input wide" rows={2} value={x} onChange={(e) => set(e.target.value)} />
                      : q.kind === 'money' ? <span className="cs-money"><input className="ep-input" inputMode="decimal" value={x} onChange={(e) => set(e.target.value)} /></span>
                      : q.kind === 'date' ? <input className="ep-input" type="date" value={x} onChange={(e) => set(e.target.value)} />
                      : <input className="ep-input wide" placeholder={q.required ? undefined : 'Optional'} value={x} onChange={(e) => set(e.target.value)} />}
                  </span>
                </label>
              );
            })}
          </div>
        ))}
        {bill && <>
          <div className="cs-row"><span className="cs-k">Bill Total</span><span className="cs-v"><strong>{money(bill.totalPennies)}</strong></span></div>
          <div className="cs-row"><span className="cs-k">{bill.balancePennies < 0 ? 'Due To Client' : 'Due From Client'}</span><span className="cs-v"><strong>{money(bill.balancePennies)}</strong></span></div>
        </>}
        {(d.cannot || err) && <div className="cs-err" role="status">{d.cannot ?? err}</div>}
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || !!d.cannot || gaps.length > 0} busyLabel={bill ? 'Sending…' : 'Preparing…'} doneLabel={bill ? 'Sent' : 'Prepared'} onClick={async () => { const r = await onSubmit({ type: 'prepare_paper', paper, values: v }); if (r !== false && !bill) setRound(round + 1); return r; }}>{d.madeAs && !bill ? `${d.submit} Again` : d.submit}</BusyButton>
          {d.madeAs && <a className="ep-btn" style={{ textDecoration: 'none' }} href={`/api/v1/documents/${d.madeAs}/raw`} target="_blank" rel="noopener noreferrer">Open {d.title}</a>}
          {other}
          {gaps.length > 0 && <span className="cs-err" role="status">{gaps.length > 4 ? `${gaps.length} answers still needed` : `Enter ${gaps.join(', ')}`}</span>}
        </div>
      </div>
    </div>
  );
}
