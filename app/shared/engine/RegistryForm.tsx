'use client';
import { useEffect, useState } from 'react';
import { BusyButton, Spin } from './BusyButton';
import { CS_CSS } from './CompletionSheet';
import { fmtDay, type Api } from './types';

/** A search or official copies, filled in from the case and ordered in place: through InfoTrack, or from HM Land Registry where the firm has no InfoTrack. */
type Kind = 'os1' | 'k16' | 'official_copies';
interface Order { kind: Kind; titleNumber: string; property: string; searchFrom: string; proprietor: string; applicant: string; priority: string; plan: boolean; names: Array<{ forenames: string; surname: string }> }
interface Draft { kind: Kind; provider: 'infotrack' | 'hmlr' | null; order: Order; feePennies: number; contact: { name: string; phone: string }; refused: string | null; completion: string | null; cannot: string | null }
const TITLE: Record<Kind, string> = { os1: 'Priority Search (OS1)', k16: 'Bankruptcy Search (K16)', official_copies: 'Official Copies' };

export function RegistryForm({ api, matterId, kind, busy, onDone, other }: { api: Api; matterId: string; kind: Kind; busy: boolean; onDone: () => void; /** Ordered, or back, some other way. */ other?: React.ReactNode }) {
  const [d, setD] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Draft>(`/matters/${matterId}/engine/registry?kind=${kind}`).then((r) => live && setD(r)).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : 'Could not load the order.'));
    return () => { live = false; };
  }, [api, matterId, kind]);
  if (!d && !err) return <Spin>Loading…</Spin>;
  // Nothing connected, or a form this search cannot go on: recorded as ordered elsewhere.
  if (!d || !d.provider || d.cannot) return <>{d?.refused && <div className="ep-err" role="status">{d.refused}</div>}{d?.cannot && <div className="ep-note">{d.cannot}</div>}{other}</>;
  const o = d.order, set = (p: Partial<Order>) => setD({ ...d, order: { ...o, ...p } });
  const fee = kind === 'k16' ? d.feePennies / Math.max(1, d.order.names.length) * o.names.length : d.feePennies;
  const row = (label: string, value: string, on: (v: string) => void, type = 'text') => (
    <label className={`cs-row${value.trim() ? '' : ' missing'}`}><span className="cs-k">{label}</span><span className="cs-v"><input className={`ep-input${type === 'date' ? '' : ' wide'}`} type={type} value={value} onChange={(e) => on(e.target.value)} /></span></label>
  );
  const blank = (kind === 'k16' ? o.names.some((n) => !n.surname.trim() || !n.forenames.trim()) : !o.titleNumber.trim() || !o.property.trim() || (kind === 'os1' && (!o.searchFrom || !o.proprietor.trim() || !o.applicant.trim()))) || !d.contact.name.trim() || !d.contact.phone.trim();
  return (
    <div className="cs">
      <style>{CS_CSS}</style>
      <div className="cs-form">
        <div className="cs-h">{TITLE[kind]}</div>
        {d.refused && <div className="cs-err" role="status">{d.refused}</div>}
        {kind === 'k16' ? o.names.map((n, i) => (
          <div key={i} className={`cs-row${n.surname.trim() && n.forenames.trim() ? '' : ' missing'}`}>
            <span className="cs-k">{o.names.length > 1 ? `Name ${i + 1}` : 'Name'}</span>
            <span className="cs-v cs-party">
              <input className="ep-input" aria-label="Forenames" placeholder="Forenames" value={n.forenames} onChange={(e) => set({ names: o.names.map((x, j) => (j === i ? { ...x, forenames: e.target.value } : x)) })} />
              <input className="ep-input" aria-label="Surname" placeholder="Surname" value={n.surname} onChange={(e) => set({ names: o.names.map((x, j) => (j === i ? { ...x, surname: e.target.value } : x)) })} />
              {o.names.length > 1 && <button type="button" className="cs-link" onClick={() => set({ names: o.names.filter((_, j) => j !== i) })}>Remove</button>}
            </span>
          </div>
        )) : <>
          {row('Title Number', o.titleNumber, (v) => set({ titleNumber: v }))}
          {row('Property', o.property, (v) => set({ property: v }))}
          {kind === 'os1' && <>
            {row('Registered Owner', o.proprietor, (v) => set({ proprietor: v }))}
            {row('Applicant', o.applicant, (v) => set({ applicant: v }))}
            <label className="cs-row"><span className="cs-k">Search Protects</span><span className="cs-v"><select className="ep-input" value={o.priority} onChange={(e) => set({ priority: e.target.value })}><option value="Charge">Charge</option><option value="Purchase">Purchase</option><option value="Lease">Lease</option></select></span></label>
            {row('Search From', o.searchFrom, (v) => set({ searchFrom: v }), 'date')}
          </>}
          {kind === 'official_copies' && <label className="cs-row"><span className="cs-k">Title Plan</span><span className="cs-v"><span className="cs-tick"><input type="checkbox" checked={o.plan} onChange={(e) => set({ plan: e.target.checked })} />Included</span></span></label>}
        </>}
        {kind === 'k16' && <div><button type="button" className="cs-link" onClick={() => set({ names: [...o.names, { forenames: '', surname: '' }] })}>Add Name</button></div>}
        {row('Contact', d.contact.name, (v) => setD({ ...d, contact: { ...d.contact, name: v } }))}
        {row('Telephone', d.contact.phone, (v) => setD({ ...d, contact: { ...d.contact, phone: v } }))}
        {d.completion && kind !== 'official_copies' && <div className="cs-row"><span className="cs-k">Completion</span><span className="cs-v">{fmtDay(d.completion)}</span></div>}
        <div className="cs-row"><span className="cs-k">Land Registry Fee</span><span className="cs-v">£{(fee / 100).toFixed(2)}</span></div>
        {err && <div className="cs-err" role="status">{err}</div>}
        {said && <div role="status">{said}</div>}
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || blank || !!said} busyLabel="Ordering…" doneLabel="Ordered" onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ outcome: string }>(`/matters/${matterId}/engine/registry`, { method: 'POST', body: JSON.stringify({ order: o, contact: d.contact }) });
              setSaid(r.outcome === 'returned' ? 'Result returned and filed on the case.' : r.outcome === 'unsure' ? 'Sent. Confirmation is awaited.' : 'Ordered. The result is awaited.');
              onDone();
            } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Not ordered.'); throw e; }
          }}>{d.provider === 'infotrack' ? 'Order Through InfoTrack' : 'Order From Land Registry'}</BusyButton>
          {other}
        </div>
      </div>
    </div>
  );
}
