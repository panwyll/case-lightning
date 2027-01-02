'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PreparedForm, PrepRow } from '@/lib/server/engine/form-prep';
import { ownPaper } from '@/lib/server/engine/own-papers';
import { FilePick } from './FilePick';
import { PDF_CSS, PdfView } from './PdfView';
import { Spin } from './BusyButton';
import type { Api, CaseDocument, CompletionContract, CompletionField } from './types';

/**
 * A record form (docs/spec/ui.md "Record forms"), drawn from its contract (lib/server/engine/completion.ts): filled in from
 * the case and from the document (form-prep.ts), the facts it is checked against with any mismatch first, and the document
 * beside it. The person corrects what is wrong and records. Field keys are the command's own; `completion` carries the rest.
 */
const local = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const shown = (f: CompletionField, v: unknown): string => {
  if (v === undefined || v === null) return '';
  if (f.kind === 'flag') return v === true ? 'yes' : '';
  if (f.kind === 'money') return typeof v === 'number' ? (v / 100).toFixed(2) : String(v);
  if (f.kind === 'datetime') return local(String(v));
  if (f.kind === 'date') return String(v).slice(0, 10);
  return String(v);
};

export const FactRows = ({ rows }: { rows: PrepRow[] }) => rows.length ? (
  <table className="cs-facts"><tbody>
    {rows.map((r) => <tr key={r.label} className={r.state === 'flag' ? 'flag' : undefined}><th scope="row">{r.label}</th><td>{r.value}</td><td>{r.against}</td></tr>)}
  </tbody></table>
) : null;

/** One tick per person, and a way to add one who is not on the case. */
function People({ offered, value, onChange }: { offered: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [adding, setAdding] = useState<string | null>(null);
  const all = [...offered, ...value.filter((n) => !offered.includes(n))];
  const add = () => { const n = (adding ?? '').trim(); if (n && !value.includes(n)) onChange([...value, n]); setAdding(null); };
  return (
    <div className="cs-people">
      {all.map((n) => <label key={n} className="cs-tick"><input type="checkbox" checked={value.includes(n)} onChange={(e) => onChange(e.target.checked ? [...value, n] : value.filter((x) => x !== n))} />{n}</label>)}
      {adding === null
        ? <button type="button" className="cs-link" onClick={() => setAdding('')}>Add Name</button>
        : <input className="ep-input" autoFocus aria-label="Name" value={adding} onChange={(e) => setAdding(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />}
    </div>
  );
}

export function CompletionSheet({ api, matterId, command, contract, docs, busy, onSubmit, onCancel, upload, initial }: {
  api: Api;
  matterId: string;
  /** The command it records: what it is filled in from and checked against. */
  command: string;
  contract: CompletionContract;
  /** What the step already knows (a money field in pennies): it wins over what the case suggests. */
  initial?: Record<string, unknown>;
  /** Files a scan here (a signed deed back by post); the new file is chosen. */
  upload?: (file: File) => Promise<CaseDocument>;
  docs: CaseDocument[] | null;
  busy: boolean;
  onSubmit: (body: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<PreparedForm | null>(null);
  const [state, setState] = useState<'loading' | 'reading' | 'ready'>('loading');
  const [documentId, setDocumentId] = useState('');
  const [asked, setAsked] = useState<string | undefined>(undefined);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [peopleEdits, setPeopleEdits] = useState<Record<string, string[]>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [witnessEdit, setWitness] = useState<string | null>(null);
  const [party, setParty] = useState({ who: '', channel: 'email', at: new Date().toISOString().slice(0, 10) });
  const [note, setNote] = useState<string | null>(null);
  const [wrongEdit, setWrong] = useState<boolean | null>(null);
  const [tried, setTried] = useState(false);
  const [added, setAdded] = useState<CaseDocument[]>([]);

  const hasDoc = !!(contract.documentRequired || contract.documentLabel);
  const roles = (contract.documentRoles ?? []).map((r) => r.toLowerCase());
  const fits = (d: CaseDocument) => !roles.length || roles.includes((d.docType ?? '').toLowerCase());
  const files = useMemo(() => [...added, ...(docs ?? []).filter((d) => !added.some((a) => a.id === d.id))], [docs, added]);
  const chosen = files.find((d) => d.id === documentId) ?? null;

  // Filled in at once from the case; a document nobody has read yet is read behind it, and its values land when they come.
  const subject = ['subject', 'fromRole', 'searchType', 'search', 'chargeId', 'refundId', 'requisitionEventId', 'what'].map((k) => initial?.[k]).find((x): x is string => typeof x === 'string');
  const run = useRef(0);
  useEffect(() => {
    const mine = ++run.current;
    const live = () => run.current === mine;
    const get = (read: boolean) => api<{ form: PreparedForm; canRead: boolean }>(`/matters/${matterId}/engine/form?command=${encodeURIComponent(command)}${subject ? `&subject=${encodeURIComponent(subject)}` : ''}${asked ? `&documentId=${asked}` : ''}${read ? '&read=1' : ''}`);
    void (async () => {
      try {
        const first = await get(false);
        if (!live()) return;
        setForm(first.form);
        if (asked === undefined && first.form.documentId) setDocumentId(first.form.documentId);
        if (first.form.reading === 'unread' && first.canRead && (contract.signatories || READ.has(command))) {
          setState('reading');
          const second = await get(true);
          if (live()) setForm(second.form);
        }
      } catch { /* The form still works: every field is the person's to fill in. */ }
      if (live()) setState('ready');
    })();
    return () => { run.current++; };
  }, [api, matterId, command, subject, asked]); // eslint-disable-line react-hooks/exhaustive-deps

  const fields = (contract.fields ?? []).filter((f) => !(contract.signatories && f.key === 'parties') && f.key !== contract.wrong?.key && f.key !== contract.wrong?.note);
  const val = (f: CompletionField): string => edits[f.key] ?? shown(f, initial?.[f.key] ?? form?.values[f.key]);
  const list = (key: string): string[] => peopleEdits[key] ?? (initial?.[key] as string[] | undefined) ?? (form?.values[key] as string[] | undefined) ?? [];
  const set = (key: string, v: string) => setEdits((e) => ({ ...e, [key]: v }));
  const signatories = form?.signatories ?? [];
  const signed = peopleEdits.$signed ?? form?.signed ?? [];
  const witness = witnessEdit ?? form?.witness ?? '';
  const flagged = (form?.rows ?? []).some((r) => r.state === 'flag');
  const wrong = !!contract.wrong && (wrongEdit ?? flagged);
  const wrongNote = contract.wrong ? edits[contract.wrong.note] ?? String(form?.values[contract.wrong.note] ?? '') : '';
  const byKey = (k: string) => (contract.fields ?? []).find((f) => f.key === k);
  const done = (c: { key: string; from?: string }): boolean => {
    if (form?.settled.includes(c.key)) return true;
    if (!c.from) return !!ticks[c.key];
    if (c.from === 'witness') return !!witness.trim();
    if (c.from === 'signatories') return signed.length > 0 && signatories.every((n) => signed.includes(n)) && (!contract.witness || !!witness.trim());
    const f = byKey(c.from);
    return !!f && !!val(f).trim();
  };
  const ticked = (contract.checklist ?? []).filter((c) => !c.from && !form?.settled.includes(c.key));
  const misshapen = (f: CompletionField) => { const v = val(f).replace(/\s/g, ''); return (!!f.pattern && !!v && !new RegExp(f.pattern).test(v)) || (f.kind === 'money' && !!v && Number.isNaN(Number(v.replace(/[£,]/g, '')))); };

  const missing = new Set<string>();
  if (contract.documentRequired && !documentId) missing.add('$doc');
  for (const f of fields) if ((f.required && !(f.kind === 'names' ? list(f.key).length : val(f).trim())) || misshapen(f)) missing.add(f.key);
  if (contract.signatories && !(signed.length && signatories.every((n) => signed.includes(n)))) missing.add('$signed');
  if (contract.witness && !witness.trim()) missing.add('$witness');
  if (!wrong) for (const c of contract.checklist ?? []) if (!done(c)) missing.add(c.from ? (c.from === 'signatories' ? '$signed' : c.from === 'witness' ? '$witness' : c.from) : c.key);
  if (contract.signatories && signatories.every((n) => signed.includes(n)) && signed.length) missing.delete('$signed');
  if (command === 'contracts_exchanged' && !(edits.completionDate ?? form?.values.completionDate) && edits.onNotice !== 'yes') missing.add('completionDate');
  if (wrong && !wrongNote.trim()) missing.add('$wrong');
  if (contract.party && !party.who.trim()) missing.add('$party');

  /** What each missing part is called on the form. */
  const said = (k: string): string => k === '$doc' ? contract.documentLabel ?? 'Document' : k === '$signed' ? `Signature Of ${signatories.filter((n) => !signed.includes(n)).join(', ') || 'Each Signatory'}` : k === '$witness' ? 'Witness' : k === '$wrong' ? 'Discrepancy' : k === '$party' ? contract.party!.label : byKey(k)?.label ?? contract.checklist?.find((c) => c.key === k)?.label ?? 'Completion Date';

  const submit = async () => {
    if (missing.size) { setTried(true); return; }
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.kind === 'names') { const v = list(f.key); if (v.length) body[f.key] = v; continue; }
      const v = val(f).trim();
      // A prefilled answer a person unticks is a no, not nothing.
      if (!v) { if (f.kind === 'flag' && edits[f.key] === '') body[f.key] = false; continue; }
      if (command === 'contracts_exchanged' && f.key === 'completionDate' && edits.onNotice === 'yes') continue;
      if (f.kind === 'flag') body[f.key] = v === 'yes';
      else if (f.kind === 'money') body[f.key] = Math.round(Number(v.replace(/[£,\s]/g, '')) * 100);
      else if (f.kind === 'datetime') body[f.key] = new Date(v).toISOString();
      else if (f.kind === 'number') body[f.key] = Number(v);
      else body[f.key] = v;
    }
    if (contract.signatories && byKey('parties')) body.parties = signed;
    if (wrong && contract.wrong) { body[contract.wrong.key] = true; body[contract.wrong.note] = wrongNote.trim(); }
    const extra = (note ?? '').trim();
    if (contract.party) body.note = [`${party.who} confirmed by ${party.channel} on ${party.at}`, extra].filter(Boolean).join('. ');
    body.completion = {
      documentId: documentId || null,
      checklist: contract.checklist ? Object.fromEntries(contract.checklist.map((c) => [c.key, wrong || done(c)])) : null,
      party: contract.party ? party : null,
      note: extra || null,
      readDocument: documentId ? true : null,
      ...(contract.signatories ? { signatories: signed } : {}),
      ...(contract.witness ? { witness: witness.trim() } : {}),
    };
    if (documentId && contract.party) body.evidenceDocumentId = documentId;
    await onSubmit(body);
  };

  const row = (label: string, control: ReactNode, key: string, top = false) => (
    <div key={key} className={`cs-row${top ? ' top' : ''}${tried && missing.has(key) ? ' missing' : ''}`}><div className="cs-k">{label}</div><div className="cs-v">{control}</div></div>
  );
  const field = (f: CompletionField): ReactNode => {
    if (f.kind === 'flag') return row('', <label className="cs-tick"><input type="checkbox" checked={val(f) === 'yes'} onChange={(e) => set(f.key, e.target.checked ? 'yes' : '')} />{f.label}</label>, f.key);
    if (f.kind === 'names') return row(f.label, <People offered={form?.people[f.key] ?? []} value={list(f.key)} onChange={(v) => setPeopleEdits((p) => ({ ...p, [f.key]: v }))} />, f.key, true);
    if (f.kind === 'choice') return row(f.label, (
      <select className="ep-input wide" aria-label={f.label} value={val(f)} onChange={(e) => set(f.key, e.target.value)}>
        <option value="">{f.required ? 'Choose' : 'Not Stated'}</option>
        {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    ), f.key);
    const long = f.kind === 'text' && LONG.has(f.key);
    return row(f.label, (
      <>
        {long
          ? <textarea className="ep-input wide" rows={2} aria-label={f.label} value={val(f)} onChange={(e) => set(f.key, e.target.value)} />
          : <span className={f.kind === 'money' ? 'cs-money' : undefined}><input className={`ep-input${f.kind === 'text' ? ' wide' : ''}`} aria-label={f.label} type={f.kind === 'date' ? 'date' : f.kind === 'datetime' ? 'datetime-local' : f.kind === 'number' ? 'number' : 'text'} inputMode={f.kind === 'money' ? 'decimal' : f.kind === 'number' ? 'numeric' : undefined} value={val(f)} onChange={(e) => set(f.key, e.target.value)} /></span>}
        {misshapen(f) && <div className="cs-err">{f.patternSays ?? 'Enter an amount.'}</div>}
      </>
    ), f.key, long);
  };
  const usual = fields.filter((f) => !f.more), rare = fields.filter((f) => f.more);
  const rareUsed = rare.some((f) => val(f));

  const url = documentId ? `/api/v1/documents/${documentId}/raw` : '';
  const name = chosen?.fileName ?? '';
  const view = !documentId || !chosen ? null : /\.pdf$/i.test(name) ? <div className="dp-srcbody pdf"><PdfView key={documentId} url={url} page={null} quote={null} /></div>
    : /\.(png|jpe?g|gif|webp)$/i.test(name) ? <div className="dp-srcbody"><img src={url} alt={name} style={{ maxWidth: '100%' }} /></div> : null;
  const title = form?.title ?? contract.label;
  const button = wrong && contract.wrong ? contract.wrong.submit : contract.submit ?? (/^Record\b/.test(title) ? 'Record' : `Record ${title}`);

  // The paper being checked leads; a receipt for work the form sets out (the return, the application) comes after it.
  const docFirst = !!contract.signatories || ['register_checked', 'ap1_confirmed'].includes(command);
  const docRow = hasDoc && row(contract.documentLabel ?? 'Document', (
          <>
            <FilePick docs={docs ? docs.filter((d) => (roles.length ? fits(d) : !ownPaper(d.docType))) : docs} value={documentId} onChange={(id) => { setDocumentId(id); setAsked(id); setState(id ? 'loading' : 'ready'); setPeopleEdits((p) => { const { $signed: _s, ...rest } = p; return rest; }); setWitness(null); }} fits={roles.length ? fits : undefined} upload={upload ? async (f) => { const d = await upload(f); setAdded((a) => [d, ...a.filter((x) => x.id !== d.id)]); return d; } : undefined} />
            {documentId && (contract.signatories || READ.has(command)) && state === 'reading' && <div className="cs-read"><Spin>Reading…</Spin></div>}
            {documentId && (contract.signatories || READ.has(command)) && state === 'ready' && form?.reading === 'unread' && <div className="cs-read">Not Read</div>}
          </>
        ), '$doc', true);

  return (
    <div className={`cs${view ? ' with' : ''}`} role="dialog" aria-label={title}>
      <style>{PDF_CSS + CSS}</style>
      <div className="cs-form">
        <div className="cs-h">{title}</div>
        {docFirst && docRow}
        {state === 'loading' && !form ? <div className="cs-read"><Spin>Loading…</Spin></div> : (
          <>
            <FactRows rows={form?.rows ?? []} />
            {!docFirst && docRow}
            {contract.signatories && row('Signed By', <People offered={signatories} value={signed} onChange={(v) => setPeopleEdits((p) => ({ ...p, $signed: v }))} />, '$signed', true)}
            {contract.witness && row('Witness', <textarea className="ep-input wide" rows={2} aria-label="Witness" placeholder="Name And Address" value={witness} onChange={(e) => setWitness(e.target.value)} />, '$witness', true)}
            {usual.map(field)}
            {rare.length > 0 && <details className="cs-more" open={rareUsed || undefined}><summary>Less Common</summary>{rare.map(field)}</details>}
            {!wrong && ticked.map((c) => row('', <label className="cs-tick"><input type="checkbox" checked={!!ticks[c.key]} onChange={(e) => setTicks((t) => ({ ...t, [c.key]: e.target.checked }))} />{c.label}</label>, c.key))}
            {wrong && row('Discrepancy', <textarea className="ep-input wide" rows={3} aria-label="Discrepancy" value={wrongNote} onChange={(e) => set(contract.wrong!.note, e.target.value)} />, '$wrong', true)}
            {contract.party && row(contract.party.label, (
              <div className="cs-party">
                <input className="ep-input" aria-label="Who" placeholder="Name" value={party.who} onChange={(e) => setParty({ ...party, who: e.target.value })} />
                <select className="ep-input" aria-label="How" value={party.channel} onChange={(e) => setParty({ ...party, channel: e.target.value })}>
                  {['email', 'phone', 'in person', 'letter', 'portal'].map((c) => <option key={c} value={c}>{c.replace(/(^|\s)[a-z]/g, (x) => x.toUpperCase())}</option>)}
                </select>
                <input className="ep-input" type="date" aria-label="When" value={party.at} onChange={(e) => setParty({ ...party, at: e.target.value })} />
              </div>
            ), '$party')}
            {note !== null && row('Note', <textarea className="ep-input wide" rows={2} autoFocus aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />, '$note', true)}
          </>
        )}
        <div className="cs-a">
          <button className="ep-btn primary" disabled={busy || state !== 'ready'} title={contract.effect} onClick={() => void submit()}>{busy ? <Spin>Recording…</Spin> : button}</button>
          {contract.wrong && <button className="ep-btn" disabled={busy} onClick={() => setWrong(!wrong)}>{wrong ? contract.submit : contract.wrong.label}</button>}
          <button className="ep-btn" disabled={busy} onClick={onCancel}>Cancel</button>
          {note === null && <button type="button" className="cs-link" onClick={() => setNote('')}>Add Note</button>}
          {tried && missing.size > 0 && <span className="cs-err" role="alert">Still Needed: {[...missing].map(said).join(', ')}</span>}
        </div>
      </div>
      {view && <div className="cs-doc" aria-label="Document">{view}</div>}
    </div>
  );
}

/** Forms whose document is read to fill them in, beyond the signed ones. */
const READ = new Set(['lender_instructions_received', 'bankruptcy_search_clear', 'bankruptcy_search_entry', 'priority_search_made', 'sdlt_submitted', 'register_checked', 'ap1_confirmed', 'buildings_insurance_confirmed', 'discharge_confirmed', 'charge_discharged', 'seller_discharge_received']);
const LONG = new Set(['terms', 'amendments', 'conditions', 'reason', 'entry', 'note', 'newEntries']);

export const CS_CSS = `
.cs{display:grid;gap:0;background:#fff;border:1px solid #e6e8ee;border-radius:12px;overflow:hidden}
.cs-form{padding:16px 18px;display:grid;gap:10px;align-content:start;min-width:0}
.cs-h{font-size:15.5px;font-weight:700;color:#0f172a;line-height:1.35}
.cs-row{display:grid;grid-template-columns:150px minmax(0,1fr);gap:4px 14px;align-items:center}
.cs-row.top{align-items:start}
.cs-row.top > .cs-k{padding-top:7px}
.cs-k{font-size:13px;color:#64748b;font-weight:600;line-height:1.35}
.cs-v{min-width:0}
.cs .fp,.cs .fp-chosen,.cs .fp-list{min-width:0;grid-template-columns:minmax(0,1fr)}
.cs .ep-btn.primary{font-weight:700}
.cs .ep-btn,.cs .ep-input,.cs .fp-item{font-family:inherit}
.cs-v .ep-input{margin:0;width:200px;max-width:100%;box-sizing:border-box;font-size:13.5px}
.cs-v .ep-input.wide{width:100%}
.cs-v textarea.ep-input{font-family:inherit;line-height:1.45;resize:vertical;field-sizing:content}
.cs-money{position:relative;display:inline-block}
.cs-money::before{content:'£';position:absolute;left:10px;top:50%;transform:translateY(-50%);color:#64748b;font-size:13.5px}
.cs-money .ep-input{padding-left:22px}
.cs-row.missing .ep-input,.cs-row.missing .fp-drop{border-color:#dc2626;background:#fef2f2}
.cs-row.missing .cs-tick,.cs-row.missing .cs-k{color:#b91c1c}
.cs-tick{display:inline-flex;align-items:flex-start;gap:8px;font-size:13.5px;line-height:1.4;color:#0f172a}
.cs-tick input{margin:3px 0 0;flex:none}
.cs-people{display:grid;gap:5px;justify-items:start;padding-top:5px}
.cs-party{display:flex;gap:6px;flex-wrap:wrap}
.cs-link{border:0;background:none;padding:0;font:inherit;font-size:13px;font-weight:600;color:#5A27E0;cursor:pointer}
.cs-read{font-size:12.5px;color:#64748b;margin-top:6px}
.cs-err{font-size:12.5px;color:#b91c1c;font-weight:600}
.cs-more{display:grid;gap:10px}
.cs-more summary{font-size:13px;font-weight:600;color:#64748b;cursor:pointer}
.cs-more[open] summary{margin-bottom:8px}
.cs-more .cs-row{margin-bottom:8px}
.cs-facts{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.45}
.cs-facts th{width:30%;text-align:left;vertical-align:top;font-weight:600;color:#64748b;padding:7px 12px 7px 0}
.cs-facts td{vertical-align:top;padding:7px 12px 7px 0;color:#0f172a;overflow-wrap:anywhere}
.cs-facts tr + tr{border-top:1px solid #f1f5f9}
.cs-facts td + td{width:30%;color:#64748b;padding-right:0}
.cs-facts tr.flag td + td{color:#0f172a}
.cs-facts tr.flag td:nth-child(2){color:#b91c1c;font-weight:600}
.cs-a{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px}
.cs-a .ep-btn{margin:0}
.cs-a .cs-link{margin-left:4px}
.cs-doc{min-width:0;background:#fafafa;border-top:1px solid #e6e8ee;height:640px}
.cs-doc .dp-srcbody{height:100%;overflow:auto}
@media (min-width:1000px){.cs.with{grid-template-columns:minmax(0,1.08fr) minmax(0,1fr)}.cs-doc{border-top:0;border-left:1px solid #e6e8ee}}
@media (max-width:700px){.cs-row{grid-template-columns:1fr}}
`;
const CSS = CS_CSS;
