'use client';
import { useEffect, useMemo, useState } from 'react';
import { TRUST_MODEL, onSale, ratioMeans, trustChecks, trustDeedProblem, trustDeedText, trustShares, type TrustCase, type TrustDeedFacts, type TrustDeedTerms } from '@/lib/server/engine/trust-deed';
import type { MortgageTreatment, TrustModel } from '@/lib/server/engine/co-ownership';
import { BusyButton, Spin } from './BusyButton';
import { CS_CSS, FactRows } from './CompletionSheet';
import type { Api, EngineState } from './types';

/**
 * The declaration of trust, drawn up in place: who puts in what, the agreement between them, the shares that gives, the
 * figures checked against the price and the mortgage, and the deed as it will read beside it. Approving files it and it
 * goes to the clients to sign.
 */
const MORTGAGE: Array<[MortgageTreatment, string]> = [['EQUAL', 'Equally'], ['RATIO', 'In Agreed Percentages'], ['BY_PAYMENTS', 'By Payments Made']];
const pennies = (v: string): number => Math.round(Number(v.replace(/[£,\s]/g, '')) * 100);
const gbp = (p: number): string => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const pct = (bp: number): string => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;
type Start = { facts: TrustDeedFacts; contributions: Array<{ party: string; pennies: number | null }>; from: 'recorded' | 'proof_of_funds' | null };

export function TrustDeedForm({ api, matterId, state, busy, onSubmit }: { api: Api; matterId: string; state: EngineState; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean | void> }) {
  const s = state as unknown as TrustCase & { coOwnership?: { model: TrustModel; ratioPercent: Record<string, number> | null; mortgageTreatment?: MortgageTreatment } | null };
  const [start, setStart] = useState<Start | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<Array<{ party: string; amount: string; ratio: string }>>([]);
  const [model, setModel] = useState<TrustModel>(s.coOwnership?.model ?? 'RING_FENCE');
  const [treatment, setTreatment] = useState<MortgageTreatment>(s.coOwnership?.mortgageTreatment ?? 'EQUAL');
  const [other, setOther] = useState('');
  const [report, setReport] = useState(true);
  const [sale, setSale] = useState('');
  useEffect(() => {
    let live = true;
    api<Start>(`/matters/${matterId}/engine/draft?kind=trust_deed`).then((d) => {
      if (!live) return;
      setStart(d);
      const people = d.contributions.length >= 2 ? d.contributions : [...d.contributions, { party: '', pennies: null }, { party: '', pennies: null }].slice(0, 2);
      setRows(people.map((c) => ({ party: c.party, amount: c.pennies == null ? '' : (c.pennies / 100).toFixed(2), ratio: String(s.coOwnership?.ratioPercent?.[c.party] ?? Math.round(10_000 / people.length) / 100) })));
    }).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : 'Could not load the case.'));
    return () => { live = false; };
  }, [api, matterId]); // eslint-disable-line react-hooks/exhaustive-deps
  const loan = !!s.hasLender;
  const shared = loan && (model === 'CONTRIBUTION' || model === 'FLOATING');
  const terms = useMemo<TrustDeedTerms>(() => {
    const t = { model, contributions: rows.map((r) => ({ party: r.party.trim(), pennies: r.amount.trim() && Number.isFinite(pennies(r.amount)) ? pennies(r.amount) : 0 })), ratioPercent: null, mortgageTreatment: shared ? treatment : 'EQUAL' as const, otherTerms: other.trim() || null };
    return { ...t, ratioPercent: ratioMeans(t) ? Object.fromEntries(rows.map((r) => [r.party.trim(), Number(r.ratio) || 0])) : null };
  }, [rows, model, treatment, shared, other]);
  if (err) return <div className="ep-err">{err}</div>;
  if (!start) return <Spin>Loading…</Spin>;
  const means = ratioMeans(terms);
  const blank = model !== 'FIXED' && rows.some((r) => !r.amount.trim() || !Number.isFinite(pennies(r.amount)));
  const problem = blank ? `Enter the contribution from ${rows.filter((r) => !r.amount.trim() || !Number.isFinite(pennies(r.amount))).map((r) => r.party || 'each owner').join(' and ')}.` : trustDeedProblem(s, terms, start.facts);
  const safe = !problem;
  const shares = safe ? trustShares(s, terms) : [];
  const price = s.purchasePricePennies ?? 0;
  const at = sale.trim() && Number.isFinite(pennies(sale)) ? pennies(sale) : price;
  const sold = safe && at > 0 ? onSale(s, terms, at) : [];
  const set = (i: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r)));
  return (
    <div className="cs with td">
      <style>{CS_CSS + CSS}</style>
      <div className="cs-form">
        <div className="cs-h">Declaration Of Trust</div>
        <div className="cs-row"><div className="cs-k">Agreement</div><div className="cs-v"><select className="ep-input wide" aria-label="Agreement" value={model} onChange={(e) => setModel(e.target.value as TrustModel)}>{(Object.keys(TRUST_MODEL) as TrustModel[]).map((m) => <option key={m} value={m}>{TRUST_MODEL[m]}</option>)}</select></div></div>
        {shared && <div className="cs-row"><div className="cs-k">Mortgage Shared</div><div className="cs-v"><select className="ep-input wide" aria-label="Mortgage shared" value={treatment} onChange={(e) => setTreatment(e.target.value as MortgageTreatment)}>{MORTGAGE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div></div>}
        <table className="td-t"><thead><tr><th>Owner</th><th>Contribution</th>{means && <th>{means === 'shares' ? 'Agreed Share' : 'Of The Mortgage'}</th>}<th>{model === 'FLOATING' ? 'Share At Price Paid' : 'Share'}</th></tr></thead><tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{start.contributions[i]?.party ? r.party : <input className="ep-input" aria-label={`Owner ${i + 1}`} value={r.party} onChange={(e) => set(i, { party: e.target.value })} />}</td>
              <td><span className="cs-money"><input className="ep-input" inputMode="decimal" aria-label={`Contribution from ${r.party || `owner ${i + 1}`}`} value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} /></span></td>
              {means && <td><span className="td-pc"><input className="ep-input" inputMode="decimal" aria-label={`Percentage for ${r.party || `owner ${i + 1}`}`} value={r.ratio} onChange={(e) => set(i, { ratio: e.target.value })} />%</span></td>}
              <td className="td-s">{shares[i] ? pct(shares[i].shareBp) : ''}</td>
            </tr>
          ))}
        </tbody></table>
        {safe && <FactRows rows={trustChecks(s, terms)} />}
        {sold.length > 0 && (
          <div className="cs-row top"><div className="cs-k">If Sold For</div><div className="cs-v td-sale"><span className="cs-money"><input className="ep-input" inputMode="decimal" aria-label="Sale price" placeholder={(price / 100).toFixed(0)} value={sale} onChange={(e) => setSale(e.target.value)} /></span>{sold.map((x) => <div key={x.party}><span>{x.party}</span><b>{gbp(x.pennies)}</b></div>)}</div></div>
        )}
        <div className="cs-row top"><div className="cs-k">Other Terms</div><div className="cs-v"><textarea className="ep-input wide" rows={3} aria-label="Other terms" value={other} onChange={(e) => setOther(e.target.value)} /></div></div>
        {loan && <div className="cs-row"><div className="cs-k" /><div className="cs-v"><label className="cs-tick"><input type="checkbox" checked={report} onChange={(e) => setReport(e.target.checked)} />Report To Lender</label></div></div>}
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || !safe} busyLabel="Filing…" doneLabel="Filed" onClick={() => onSubmit({ type: 'draft_trust_deed', model: terms.model, contributions: terms.contributions, ratioPercent: terms.ratioPercent, mortgageTreatment: terms.mortgageTreatment, otherTerms: terms.otherTerms, reportToLender: loan && report })}>Approve And File Deed</BusyButton>
          {problem && <span className="cs-err" role="status">{problem}</span>}
        </div>
      </div>
      <div className="cs-doc td-doc" aria-label="Deed">{safe ? trustDeedText(s, terms, start.facts).map((l, i) => (l ? <p key={i} className={i === 0 ? 'h' : /^\d+\. /.test(l) ? 'c' : undefined}>{l}</p> : <br key={i} />)) : null}</div>
    </div>
  );
}

const CSS = `
.td-t{width:100%;border-collapse:collapse;font-size:13.5px}
.td-t th{text-align:left;font-size:12.5px;color:#64748b;font-weight:600;padding:4px 10px 6px 0}
.td-t td{padding:4px 10px 4px 0;font-weight:600;vertical-align:middle}
.td-t .ep-input{margin:0;width:130px;max-width:100%;box-sizing:border-box;font-size:13.5px}
.td-pc{display:inline-flex;align-items:center;gap:5px;font-weight:500}.td-pc .ep-input{width:74px}
.td-s{font-variant-numeric:tabular-nums}
.td-sale{display:grid;gap:5px;font-size:13.5px}.td-sale > div{display:flex;justify-content:space-between;max-width:300px}
.td-doc{overflow:auto;padding:26px 30px;font-family:Georgia,'Times New Roman',serif;font-size:13.5px;line-height:1.55;color:#0f172a;box-sizing:border-box;background:#fff}
.td-doc p{margin:0 0 6px}.td-doc .h{font-weight:700;font-size:16px}.td-doc .c{font-weight:700}
`;
