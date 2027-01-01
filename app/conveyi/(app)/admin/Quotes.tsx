'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BusyButton, BUSY_CSS } from '@/app/shared/engine/BusyButton';
import { AlertTriangle, Plus, X } from '@/app/shared/icons';
import { paths } from '@/lib/paths';
import { money, QUOTE_KINDS, quoteProblem, quoteTax, quoteTotals, type Quote, type QuoteFacts, type QuoteInput, type QuoteKind, type QuoteLine } from '@/lib/quotes';
import NewMatter from './NewMatter';

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, { credentials: 'include', method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'It did not work. Try again.');
  if (body) window.dispatchEvent(new Event('conveyi:counts'));
  return json as T;
}
const today = () => new Date().toISOString().slice(0, 10);
const dayText = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const REASONS = ['Went Elsewhere', 'Too Expensive', 'The Sale Or Purchase Fell Through', 'No Answer', 'We Cannot Act'];
const WHY: Record<string, string> = { other_side: 'is on the other side of', same_property: 'This property is already on', client: 'is already our client on' };
interface Clash { matterId: string; matterRef: string | null; propertyAddress: string | null; why: 'other_side' | 'same_property' | 'client' }

const CSS = `${BUSY_CSS}
.qt{background:#fff;border:1px solid #e6e8ee;border-radius:12px;margin:0 0 12px}
.qt h3{margin:0;padding:9px 14px;font-size:13px;font-weight:800;color:#0f172a;background:#f8fafc;border-radius:12px 12px 0 0;border-bottom:1px solid #eef1f5}
.qt-r{padding:10px 14px;border-top:1px solid #f1f5f9;font-size:13px;color:#334155}
.qt h3 + .qt-r{border-top:0}
.qt-l{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.qt-l .w{flex:1;min-width:220px}.qt-l .w b{color:#0f172a}
.qt-l .p{font-weight:800;color:#0f172a;white-space:nowrap}
.qt-c{font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 9px;background:#eef2ff;color:#4338ca;white-space:nowrap}
.qt-c.due{background:#fef3c7;color:#92400e}.qt-c.accepted{background:#dcfce7;color:#166534}.qt-c.declined,.qt-c.draft{background:#f1f5f9;color:#475569}
.qt-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid #d0d5dd;background:#fff;color:#334155;border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
.qt-b.go{background:#5A27E0;border-color:#5A27E0;color:#fff}.qt-b.on{background:#f3f0fb;border-color:#c4b5fd}.qt-b:disabled{opacity:.5;cursor:default}
.qt-e{color:#b91c1c;font-size:12.5px;font-weight:600;margin-top:6px}
.qt-m{margin-top:10px;border:1px solid #e6e8ee;border-radius:10px;padding:12px 16px;background:#fff;font-size:13.5px;line-height:1.5;color:#0f172a;overflow-x:auto}
.qt-m .s{font-weight:800;border-bottom:1px solid #eef1f5;padding-bottom:8px;margin-bottom:4px}
.qt-ov{position:fixed;inset:0;background:rgba(15,15,30,.45);display:flex;align-items:center;justify-content:center;z-index:60;padding:12px}
.qt-card{background:#fff;border-radius:14px;padding:18px;width:100%;max-width:720px;max-height:92vh;overflow-y:auto;box-sizing:border-box}
.qt-f{display:flex;gap:10px;flex-wrap:wrap}.qt-f > label{flex:1 1 150px;min-width:0;font-size:12px;font-weight:700;color:#64748b;display:block;margin-top:10px}
.qt-f input:not([type=checkbox]),.qt-f select,.qt-li input:not([type=checkbox]),.qt-li select{width:100%;box-sizing:border-box;font-size:13px;padding:7px 9px;border-radius:8px;border:1px solid #d0d5dd;background:#fff;color:#0f172a;margin-top:3px;font-family:inherit}
.qt-k{display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;font-size:13px;color:#0f172a}.qt-k label{display:flex;gap:6px;align-items:center}
.qt-li{display:grid;grid-template-columns:1fr 110px 120px 60px 28px;gap:8px;align-items:center;margin-top:6px;font-size:12.5px}
.qt-li input,.qt-li select{margin-top:0 !important}
.qt-t{display:flex;justify-content:flex-end;gap:18px;flex-wrap:wrap;margin-top:12px;font-size:13px;color:#475569}.qt-t b{color:#0f172a}
.qt-cl{display:flex;gap:8px;align-items:flex-start;background:#fffbeb;border:1px solid #fde68a;color:#78350f;border-radius:8px;padding:8px 12px;font-size:13px;margin-top:12px}.qt-cl a{color:inherit;font-weight:700}
.qt-cl.bad{background:#fef2f2;border-color:#fecaca;color:#991b1b}`;

const FACTS: Array<[keyof QuoteFacts, string, QuoteKind[]]> = [
  ['leasehold', 'Leasehold', ['purchase', 'sale', 'remortgage', 'transfer']], ['mortgage', 'Mortgage', ['purchase', 'sale', 'transfer']], ['firstTime', 'First-Time Buyer', ['purchase']],
  ['additional', 'Additional Property', ['purchase']], ['nonResident', 'Not UK Resident', ['purchase']], ['company', 'Company', ['purchase', 'sale']], ['newBuild', 'New Build', ['purchase']], ['wales', 'In Wales', ['purchase']],
];
const pounds = (p: number | null) => (p == null || !p ? '' : (p / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 }));
const toPennies = (v: string): number | null => { const n = Number(v.replace(/[£,\s]/g, '')); return v.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
function MoneyInput({ value, onChange, label }: { value: number | null; onChange: (p: number | null) => void; label: string }) {
  const [text, setText] = useState(pounds(value));
  useEffect(() => { if (toPennies(text) !== (value || null)) setText(pounds(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <input inputMode="decimal" aria-label={label} placeholder="£" value={text} onChange={(e) => { setText(e.target.value); onChange(toPennies(e.target.value)); }} />;
}

function Message({ m }: { m: { subject: string; html: string } }) {
  // Our own template; every value in it is escaped where it is built (lib/quotes.ts).
  return <div className="qt-m"><div className="s">{m.subject}</div><div dangerouslySetInnerHTML={{ __html: m.html }} /></div>;
}

function QuoteForm({ quote, onClose, onSaved }: { quote: Quote | null; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState<QuoteInput>(quote ?? { clientName: '', clientEmail: '', clientPhone: null, propertyAddress: null, kind: 'purchase', pricePennies: null, facts: { people: 1 }, lines: [] });
  // Our own lines stay the person's once they change one.
  const [touched, setTouched] = useState(!!quote);
  const [found, setFound] = useState<Clash[]>([]);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<QuoteInput>) => { setQ((x) => ({ ...x, ...p })); setPreview(null); };
  const line = (i: number, p: Partial<QuoteLine>) => { setTouched(true); set({ lines: q.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }); };
  const factKey = JSON.stringify([q.kind, q.pricePennies, q.facts]);
  useEffect(() => {
    if (touched) return;
    let live = true;
    const t = setTimeout(() => { api<{ lines: QuoteLine[] }>('/quotes', { do: 'lines', quote: q }).then((r) => { if (live) setQ((x) => ({ ...x, lines: r.lines })); }).catch(() => undefined); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [factKey, touched]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (q.clientName.trim().length < 3 && !q.propertyAddress) { setFound([]); return; }
    let live = true;
    const t = setTimeout(() => { api<{ clashes: Clash[] }>('/quotes', { do: 'check', quote: q }).then((r) => { if (live) setFound(r.clashes); }).catch(() => undefined); }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [q.clientName, q.propertyAddress]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = quoteTotals(q.lines), tax = quoteTax(q.kind, q.pricePennies, q.facts);
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); return true; } catch (e) { setErr((e as Error).message); return false; } };
  const ready = () => { const p = quoteProblem(q); if (p) throw new Error(p); };
  return (
    <div className="qt-ov" onClick={onClose}>
      <div className="qt-card" role="dialog" aria-label="Quote" onClick={(e) => e.stopPropagation()}>
        <div className="qt-l"><strong style={{ flex: 1, fontSize: 16 }}>{quote ? 'Edit Quote' : 'New Quote'}</strong><button className="qt-b" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
        <div className="qt-f">
          <label>Client Name<input autoFocus value={q.clientName} onChange={(e) => set({ clientName: e.target.value })} /></label>
          <label>Email<input type="email" value={q.clientEmail} onChange={(e) => set({ clientEmail: e.target.value })} /></label>
          <label>Phone<input type="tel" value={q.clientPhone ?? ''} onChange={(e) => set({ clientPhone: e.target.value || null })} /></label>
        </div>
        <div className="qt-f">
          <label>Type<select value={q.kind} onChange={(e) => set({ kind: e.target.value as QuoteKind })}>{Object.entries(QUOTE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>{q.kind === 'purchase' || q.kind === 'sale' ? 'Price' : 'Property Value'}<MoneyInput label="Price" value={q.pricePennies} onChange={(p) => set({ pricePennies: p })} /></label>
          <label>People<input type="number" min={1} max={10} value={q.facts.people ?? 1} onChange={(e) => set({ facts: { ...q.facts, people: Math.min(10, Math.max(1, Number(e.target.value) || 1)) } })} /></label>
        </div>
        <div className="qt-f"><label>Property Address<input value={q.propertyAddress ?? ''} onChange={(e) => set({ propertyAddress: e.target.value || null })} /></label></div>
        <div className="qt-k">{FACTS.filter(([, , on]) => on.includes(q.kind)).map(([k, l]) => <label key={k}><input type="checkbox" checked={!!q.facts[k]} onChange={(e) => set({ facts: { ...q.facts, [k]: e.target.checked } })} />{l}</label>)}</div>
        {found.map((c) => (
          <div key={`${c.why}${c.matterId}`} className={`qt-cl${c.why === 'client' ? '' : ' bad'}`}><AlertTriangle size={16} /><span>{c.why === 'same_property' ? WHY.same_property : `${q.clientName.trim()} ${WHY[c.why]}`} <a href={paths.matter(c.matterId)} target="_blank" rel="noreferrer">{c.matterRef ?? c.propertyAddress ?? 'another case'}</a>{c.propertyAddress && c.matterRef ? `, ${c.propertyAddress}` : ''}.{c.why !== 'client' && ' Check for a conflict before you quote.'}</span></div>
        ))}
        <div style={{ marginTop: 16 }}>
          {q.lines.map((l, i) => (
            <div key={i} className="qt-li">
              <input aria-label="Line" value={l.label} onChange={(e) => line(i, { label: e.target.value })} />
              <MoneyInput label={`${l.label || 'Line'} amount`} value={l.pennies} onChange={(p) => line(i, { pennies: p ?? 0 })} />
              <select aria-label="Kind" value={l.type} onChange={(e) => line(i, { type: e.target.value as 'fee' | 'cost', vat: e.target.value === 'fee' })}><option value="fee">Our Fee</option><option value="cost">Cost</option></select>
              <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={l.vat} onChange={(e) => line(i, { vat: e.target.checked })} />VAT</label>
              <button className="qt-b" style={{ padding: 4 }} aria-label={`Remove ${l.label || 'line'}`} onClick={() => { setTouched(true); set({ lines: q.lines.filter((_, j) => j !== i) }); }}><X size={16} /></button>
            </div>
          ))}
          <button className="qt-b" style={{ marginTop: 8 }} onClick={() => { setTouched(true); set({ lines: [...q.lines, { label: '', pennies: 0, type: 'cost', vat: false }] }); }}><Plus size={16} /> Add Line</button>
        </div>
        <div className="qt-t"><span>VAT <b>{money(t.vat)}</b></span><span>Total <b>{money(t.total)}</b></span>{tax != null && <span>{q.facts.wales ? 'LTT' : 'Stamp Duty'} <b>{money(tax)}</b></span>}</div>
        {preview && <Message m={preview} />}
        {err && <div className="qt-e" role="alert">{err}</div>}
        <div className="qt-l" style={{ marginTop: 14 }}>
          <BusyButton className="qt-b" busyLabel="Loading…" onClick={() => act(async () => { ready(); setPreview(await api('/quotes', { do: 'preview', quote: q })); })}>Preview</BusyButton>
          <BusyButton className="qt-b" doneLabel="Saved" onClick={() => act(async () => { if (!q.clientName.trim()) throw new Error("The client's name is needed."); await api('/quotes', { do: 'save', quote: q, id: quote?.id }); onSaved(); })}>Save</BusyButton>
          <BusyButton className="qt-b go" busyLabel="Sending…" doneLabel="Sent" onClick={() => act(async () => { ready(); await api('/quotes', { do: 'send', quote: q, id: quote?.id }); onSaved(); })}>Send Quote</BusyButton>
        </div>
      </div>
    </div>
  );
}

function QuoteRow({ q, onChanged, onEdit }: { q: Quote; onChanged: () => void; onEdit: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<{ subject: string; html: string } | null>(null);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);
  const [making, setMaking] = useState(false);
  const due = q.status === 'sent' && !!q.followUpOn && q.followUpOn <= today();
  const expired = q.status === 'sent' && !!q.validUntil && q.validUntil < today();
  const open = q.status === 'draft' || q.status === 'sent';
  const act = async (body: unknown) => { setErr(null); try { await api(`/quotes/${q.id}`, body); setTimeout(onChanged, 900); return true; } catch (e) { setErr((e as Error).message); return false; } };
  return (
    <div className="qt-r">
      <div className="qt-l">
        <div className="w"><b>{q.clientName}</b> · {QUOTE_KINDS[q.kind]}{q.propertyAddress ? ` · ${q.propertyAddress}` : ''}</div>
        <span className={`qt-c ${due ? 'due' : q.status}`}>{expired ? `Ran Out ${dayText(q.validUntil!)}` : due ? (q.followUps ? 'Follow Up Again' : 'Follow Up') : q.status === 'sent' ? `Sent ${dayText(q.sentAt!)}` : q.status === 'draft' ? 'Draft' : q.status === 'accepted' ? 'Accepted' : q.closedReason ?? 'Not Going Ahead'}</span>
        <span className="p">{money(quoteTotals(q.lines).total)}</span>
        {open && <>
          {q.status === 'sent' && !expired && <button className={`qt-b${view ? ' on' : ''}`} onClick={async () => { if (view) { setView(null); return; } setErr(null); try { setView(await api(`/quotes/${q.id}`, { do: 'preview_follow_up' })); } catch (e) { setErr((e as Error).message); } }}>{view ? 'Close Preview' : 'Preview'}</button>}
          {q.status === 'sent' && !expired && <BusyButton className={`qt-b${due ? ' go' : ''}`} busyLabel="Sending…" doneLabel="Sent" onClick={() => act({ do: 'follow_up' })}>Send Follow-Up</BusyButton>}
          <button className={`qt-b${q.status === 'draft' || expired ? ' go' : ''}`} onClick={onEdit}>{q.status === 'draft' ? 'Finish Quote' : expired ? 'Quote Again' : 'Edit'}</button>
          {q.status === 'sent' && <button className="qt-b" onClick={() => setMaking(true)}>Accepted: New Case</button>}
          <button className={`qt-b${closing ? ' on' : ''}`} onClick={() => setClosing((v) => !v)}>Not Going Ahead</button>
        </>}
        {q.matterId && <a className="qt-b" style={{ textDecoration: 'none' }} href={paths.matter(q.matterId)}>Open Case</a>}
      </div>
      {closing && <div className="qt-l" style={{ marginTop: 8 }}><select className="qt-b" aria-label="Why" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select><BusyButton className="qt-b go" busyLabel="Closing…" doneLabel="Closed" onClick={() => act({ do: 'decline', reason })}>Close Quote</BusyButton></div>}
      {view && <Message m={view} />}
      {err && <div className="qt-e" role="alert">{err}</div>}
      {making && <NewMatter initial={{ kind: q.kind, name: q.clientName, email: q.clientEmail, phone: q.clientPhone, address: q.propertyAddress, pricePennies: q.pricePennies, mortgage: !!q.facts.mortgage, wales: !!q.facts.wales }} onClose={() => setMaking(false)} onCreated={async (id) => { try { await api(`/quotes/${q.id}`, { do: 'accept', matterId: id }); window.location.href = paths.matter(id); } catch (e) { setMaking(false); setErr(`The case is made, but the quote is still open: ${(e as Error).message}`); } }} />}
    </div>
  );
}

/** The quotes whose day to follow up has come, above the cases on the Tasks page. */
export function QuotesDue() {
  const [list, setList] = useState<Quote[]>([]);
  const [edit, setEdit] = useState<Quote | null>(null);
  const load = useCallback(() => { api<{ quotes: Quote[] }>('/quotes?due=1').then((r) => setList(r.quotes)).catch(() => setList([])); }, []);
  useEffect(() => { load(); window.addEventListener('conveyi:refresh-tasks', load); return () => window.removeEventListener('conveyi:refresh-tasks', load); }, [load]);
  if (!list.length) return null;
  return <><style>{CSS}</style><div className="qt"><h3>Quotes To Follow Up</h3>{list.map((q) => <QuoteRow key={q.id} q={q} onChanged={load} onEdit={() => setEdit(q)} />)}</div>{edit && <QuoteForm quote={edit} onClose={() => setEdit(null)} onSaved={() => { load(); setTimeout(() => setEdit(null), 700); }} />}</>;
}

export default function Quotes() {
  const [list, setList] = useState<Quote[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<Quote | 'new' | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(() => { api<{ quotes: Quote[] }>('/quotes').then((r) => { setList(r.quotes); setErr(null); }).catch((e) => setErr((e as Error).message)); }, []);
  useEffect(() => { load(); }, [load]);
  const groups = useMemo(() => {
    const hit = (list ?? []).filter((x) => !q.trim() || `${x.clientName} ${x.clientEmail} ${x.propertyAddress ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
    return ([['Follow Up', hit.filter((x) => x.status === 'sent' && !!x.followUpOn && x.followUpOn <= today())], ['Drafts', hit.filter((x) => x.status === 'draft')], ['Sent', hit.filter((x) => x.status === 'sent' && !(x.followUpOn && x.followUpOn <= today()))], ['Accepted', hit.filter((x) => x.status === 'accepted')], ['Not Going Ahead', hit.filter((x) => x.status === 'declined')]] as Array<[string, Quote[]]>).filter(([, l]) => l.length);
  }, [list, q]);
  return (
    <div>
      <style>{CSS}</style>
      <div className="qt-l" style={{ marginBottom: 12 }}>
        <input aria-label="Search quotes" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ border: '1px solid #d0d5dd', borderRadius: 8, padding: '7px 10px', fontSize: 13, flex: '0 1 280px', fontFamily: 'inherit' }} />
        <span style={{ flex: 1 }} />
        <button className="qt-b go" onClick={() => setForm('new')}><Plus size={16} /> New Quote</button>
      </div>
      {err && <div className="qt-e" role="alert">{err}</div>}
      {list && !groups.length && !err && <div className="qt"><div className="qt-r">{q.trim() ? 'Nothing Matches' : 'No Quotes Yet'}</div></div>}
      {groups.map(([label, rows]) => <div key={label} className="qt"><h3>{label} ({rows.length})</h3>{rows.map((x) => <QuoteRow key={x.id} q={x} onChanged={load} onEdit={() => setForm(x)} />)}</div>)}
      {form && <QuoteForm quote={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { load(); setTimeout(() => setForm(null), 700); }} />}
    </div>
  );
}
