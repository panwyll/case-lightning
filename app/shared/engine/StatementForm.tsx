'use client';
import { useEffect, useState } from 'react';
import { BusyButton, Spin } from './BusyButton';
import { CS_CSS } from './CompletionSheet';
import type { Api } from './types';

/**
 * The completion statement, finished in place: every line the case can fill in filled in, the ones only the firm knows left
 * to enter, and the balance worked out as they go in. Sending files it, records the balance and sends it to the client.
 */
interface Line { key: string; label: string; pennies: number | null; sign: 1 | -1 | 0; note?: string; suggested?: number | null; suggestedBasis?: string | null }
type Extra = { label: string; amount: string; sign: 1 | -1 };
const gbp = (p: number): string => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: string): number | null => { const x = v.replace(/[£,\s]/g, ''); return x === '' || Number.isNaN(Number(x)) || Number(x) < 0 ? null : Math.round(Number(x) * 100); };
const heading = (l: string): string => l.replace(/\((estimate, )/, '(').replace(/^Less (.)/, (_, c: string) => `Less ${c}`);

export function StatementForm({ api, matterId, busy, onSubmit, other }: { api: Api; matterId: string; busy: boolean; onSubmit: (body: Record<string, unknown>) => Promise<boolean | void>; /** Recording one already sent another way. */ other?: React.ReactNode }) {
  const [d, setD] = useState<{ side: 'buyer' | 'seller' | 'owner'; lines: Line[]; toConfirm: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Extra[]>([]);
  useEffect(() => {
    let live = true;
    api<{ side: 'buyer' | 'seller' | 'owner'; lines: Line[]; toConfirm: string[] }>(`/matters/${matterId}/engine/draft?kind=statement`).then((r) => {
      if (!live) return;
      setD(r);
      setVals(Object.fromEntries(r.lines.map((l) => [l.key, l.pennies != null ? (l.pennies / 100).toFixed(2) : l.suggested != null ? (l.suggested / 100).toFixed(2) : ''])));
    }).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : 'Could not load the statement.'));
    return () => { live = false; };
  }, [api, matterId]);
  if (err) return <div className="ep-err">{err}</div>;
  if (!d) return <Spin>Loading…</Spin>;
  const short = (l: string) => l.replace(/^Less /, '').replace(/\s*\(.*$/, '').replace(/^./, (x) => x.toUpperCase());
  const blank = [...d.lines.filter((l) => num(vals[l.key] ?? '') == null).map((l) => short(l.label)), ...extra.filter((x) => !x.label.trim() || num(x.amount) == null).map((x) => x.label.trim() || 'Added line')];
  const total = d.lines.reduce((a, l) => a + l.sign * (num(vals[l.key] ?? '') ?? 0), 0) + extra.reduce((a, x) => a + x.sign * (num(x.amount) ?? 0), 0);
  const due = d.side === 'buyer' ? total >= 0 : total < 0;
  const confirm = d.toConfirm.filter((t) => !d.lines.some((l) => t.toLowerCase().startsWith(short(l.label).toLowerCase())) && !/^(our fees|disbursements|land registry|searches|bank|legal)/i.test(t));
  return (
    <div className="cs st">
      <style>{CS_CSS + CSS}</style>
      <div className="cs-form">
        <div className="cs-h">{d.side === 'owner' ? 'Statement Of Account' : 'Completion Statement'}</div>
        <table className="st-t"><tbody>
          {d.lines.map((l) => (
            <tr key={l.key} className={num(vals[l.key] ?? '') == null ? 'need' : undefined}>
              <th scope="row">{heading(l.label)}</th>
              <td className="st-n">{l.pennies == null && l.suggested != null ? l.suggestedBasis : l.note ? l.note.replace(/^./, (x) => x.toUpperCase()) : ''}</td>
              <td><span className="cs-money"><input className="ep-input" inputMode="decimal" aria-label={short(l.label)} value={vals[l.key] ?? ''} onChange={(e) => setVals({ ...vals, [l.key]: e.target.value })} /></span></td>
            </tr>
          ))}
          {extra.map((x, i) => (
            <tr key={`x${i}`}>
              <th scope="row"><input className="ep-input" aria-label="Line" placeholder="Description" value={x.label} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} /></th>
              <td><select className="ep-input" aria-label="Added or taken off" value={x.sign} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, sign: Number(e.target.value) as 1 | -1 } : y)))}><option value={1}>Add</option><option value={-1}>Take Off</option></select> <button type="button" className="cs-link" onClick={() => setExtra(extra.filter((_, j) => j !== i))}>Remove</button></td>
              <td><span className="cs-money"><input className="ep-input" inputMode="decimal" aria-label="Amount" value={x.amount} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} /></span></td>
            </tr>
          ))}
          <tr className="st-b"><th scope="row">{due && d.side === 'buyer' || !due && d.side !== 'buyer' ? (d.side === 'buyer' ? 'Balance Required From Client' : 'Balance Due To Client') : (d.side === 'buyer' ? 'Balance Due To Client' : 'Balance Required From Client')}</th><td /><td>{gbp(Math.abs(total))}</td></tr>
        </tbody></table>
        <div><button type="button" className="cs-link" onClick={() => setExtra([...extra, { label: '', amount: '', sign: d.side === 'buyer' ? 1 : -1 }])}>Add Line</button></div>
        {confirm.length > 0 && <div className="cs-row top"><div className="cs-k">Check</div><ul className="cs-v st-c">{confirm.map((t) => <li key={t}>{t}</li>)}</ul></div>}
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || blank.length > 0} busyLabel="Sending…" doneLabel="Sent" onClick={() => onSubmit({ type: 'send_completion_statement', figures: Object.fromEntries(d.lines.map((l) => [l.key, num(vals[l.key]) ?? 0])), extra: extra.map((x) => ({ label: x.label.trim(), pennies: num(x.amount) ?? 0, sign: x.sign })) })}>Approve And Send To Client</BusyButton>
          {other}
          {blank.length > 0 && <span className="cs-err" role="status">Enter {blank.join(', ')}</span>}
        </div>
      </div>
    </div>
  );
}

const CSS = `
.st-t{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.4}
.st-t th{text-align:left;font-weight:600;color:#0f172a;padding:6px 14px 6px 0;vertical-align:middle}
.st-t td{padding:6px 14px 6px 0;vertical-align:middle}.st-t td:last-child{padding-right:0;text-align:right;width:150px}
.st-t tr + tr{border-top:1px solid #f1f5f9}
.st-t .ep-input{margin:0;box-sizing:border-box;font-size:13.5px}.st-t td:last-child .ep-input{width:150px;text-align:right}
.st-n{color:#64748b;font-size:12.5px}
.st-t tr.need .ep-input{border-color:#dc2626;background:#fef2f2}
.st-b th,.st-b td{font-size:15px;font-weight:700;padding-top:12px;border-top:2px solid #0f172a}
.st-c{margin:0;padding-left:18px;font-size:13px;line-height:1.5;color:#334155}
`;
