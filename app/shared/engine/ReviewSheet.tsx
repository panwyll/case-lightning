'use client';
import { useState } from 'react';
import type { MoveId, ReviewSheet, SheetLink, SheetRow } from '@/lib/server/engine/review-sheet';

/**
 * A document review (docs/spec/ui.md "The review sheet"), in the order it is read: what was asked and answered, the
 * points to resolve, then what the document says against what the case holds. Each point takes as many actions as it
 * needs, all visible at once; Accept stands alone. View opens the page a value was read from.
 */
export type Moves = Record<string, { on: MoveId[]; texts: Partial<Record<MoveId, string>> }>;
type Sheet = ReviewSheet & { settles: boolean };
const MIN = 5;

export const startingMoves = (s: Sheet): Moves => Object.fromEntries(s.points.map((p) => [p.key, { on: p.ours ? [] : [p.moves[0].id], texts: Object.fromEntries(p.moves.map((m) => [m.id, m.text])) }]));
const blank = (m: Moves[string], id: MoveId) => (m.texts[id] ?? '').trim().length < MIN;
const short = (m: Moves[string] | undefined) => !m || !m.on.length || m.on.some((id) => blank(m, id));
export const sheetMissing = (s: Sheet | null, m: Moves | null): boolean => !!s && (!m || s.points.some((p) => short(m[p.key])));
/** What is posted: one entry for each action on each point. */
export const sheetAnswers = (m: Moves): Array<{ key: string; move: MoveId; text: string }> => Object.entries(m).flatMap(([key, v]) => v.on.map((move) => ({ key, move, text: v.texts[move] ?? '' })));
/** Accept replaces the other actions; any other action replaces Accept. */
const toggle = (m: Moves[string], id: MoveId): MoveId[] => (m.on.includes(id) ? m.on.filter((x) => x !== id) : id === 'accept' ? ['accept'] : [...m.on.filter((x) => x !== 'accept'), id]);

/** The button says everything pressing it does. */
export function sheetAction(s: Sheet, m: Moves | null): string {
  const on = new Set(s.points.flatMap((p) => m?.[p.key]?.on ?? []));
  const label = (id: MoveId) => s.points.flatMap((p) => p.moves).find((x) => x.id === id)?.label ?? '';
  const does = [
    on.has('enquiry') || on.has('indemnity') ? 'Send Enquiry' : null,
    on.has('question') ? label('question') : null,
    on.has('lender') ? label('lender') : null,
    on.has('advise') ? label('advise') : null,
  ].filter((x): x is string => !!x);
  const holds = on.has('enquiry') || on.has('indemnity') || (on.has('question') && (s.kind === 'id_check' || s.kind === 'proof_of_funds'));
  const all = holds ? does : ['Approve', ...does];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} And ${all[all.length - 1]}` : all[0];
}

/** What is being signed off, and never the system's own reference for it. */
const HEADING: Record<string, string> = { id_check: 'ID/AML Result', search: 'Search Result', enquiry: 'Reply To Enquiry', mortgage: 'Mortgage Offer', title: 'Official Copies', contract: 'Draft Contract', management_pack: 'Management Pack', proof_of_funds: 'Source Of Funds' };
export const sheetHeading = (s: { kind: string; of?: string | null }): string => `${HEADING[s.kind] ?? 'Document'}${s.of ? `: ${s.of}` : ''}`;
/** The table, by what it sets out. */
const TABLE: Record<string, string> = { id_check: 'Check Results', search: 'Search Entries', mortgage: 'Offer Terms', title: 'Register Entries', contract: 'Contract Terms', management_pack: 'Pack Details', proof_of_funds: 'Funds Summary' };

export const SHEET_CSS = `
.dp.sheeted{grid-template-columns:minmax(0,1.08fr) minmax(0,1fr)}
.rs{display:grid;gap:26px}
.dp-head + .rs{margin-top:16px}
.rs-sec{min-width:0}
.rs-h{margin:0 0 10px;padding-bottom:6px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:700;color:#475569}
.rs-prose{margin:0;font-size:14px;line-height:1.55;color:#0f172a;white-space:pre-wrap;overflow-wrap:anywhere}
.rs-prose.clip{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.rs-bar{display:flex;gap:16px;margin-top:6px}
.rs-view{border:0;background:none;padding:0;font:inherit;font-size:12.5px;font-weight:600;color:#5A27E0;cursor:pointer;white-space:nowrap}
.rs-view:hover,.rs-view.on{text-decoration:underline;text-underline-offset:3px}
.rs-mail{margin-top:10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;padding:10px 12px;font-size:13px;line-height:1.5;color:#334155;white-space:pre-wrap;max-height:260px;overflow:auto}
.rs-mail b{display:block;color:#0f172a;margin-bottom:6px}
.rs-pts{list-style:none;margin:0;padding:0;display:grid;gap:14px}
.rs-pt{border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;background:#fff}
.rs-pt.missing{border-color:#dc2626}
.rs-pt h3{margin:0;font-size:15px;font-weight:700;line-height:1.35;color:#0f172a}
.rs-facts{display:grid;grid-template-columns:104px minmax(0,1fr) auto;gap:5px 12px;margin:10px 0 0;font-size:13.5px;line-height:1.5}
.rs-facts dt{color:#64748b}
.rs-facts dd{margin:0;color:#0f172a;overflow-wrap:anywhere}
.rs-facts dd.wide{grid-column:1 / 3}
.rs-facts .v{text-align:right}
.rs-moves{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.rs-moves label{display:inline-flex;align-items:center;gap:7px;border:1px solid #cbd5e1;border-radius:8px;padding:6px 11px;font-size:13px;font-weight:600;color:#334155;cursor:pointer;background:#fff}
.rs-moves label:hover{border-color:#a78bfa}
.rs-moves label.on{border-color:#5A27E0;background:#f5f3ff;color:#4c1d95}
.rs-moves input{margin:0;width:15px;height:15px;accent-color:#5A27E0}
.rs-words{margin-top:12px}
.rs-words span{display:block;font-size:12.5px;font-weight:600;color:#64748b;margin-bottom:4px}
.rs-text{display:block;width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:9px 11px;font:inherit;font-size:13.5px;line-height:1.5;color:#0f172a;background:#fff;resize:vertical;field-sizing:content;min-height:40px}
.rs-text:focus{outline:2px solid #c4b5fd;border-color:#a78bfa}
.rs-pt.missing .rs-text.blank{border-color:#dc2626;background:#fef2f2}
.rs-table{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.45}
.rs-table th{width:24%;text-align:left;vertical-align:top;font-weight:500;color:#64748b;padding:8px 12px 8px 0}
.rs-table td{vertical-align:top;padding:8px 12px 8px 0;color:#0f172a;overflow-wrap:anywhere}
.rs-table td.n{width:30%;color:#64748b}
.rs-table td.v{width:40px;padding-right:0;text-align:right}
.rs-table tr + tr{border-top:1px solid #f1f5f9}
@media (max-width:1000px){.dp.sheeted{grid-template-columns:minmax(0,1fr)}}
`;

const sentOn = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

/** What was asked or answered: the words, then the way to the email or the page they came from. */
function Said({ row, room, view }: { row: SheetRow; /** nothing below it to push down: shown whole */ room: boolean; view: (l: SheetLink | null | undefined, label?: string) => React.ReactNode }) {
  const [mail, setMail] = useState(false);
  const [all, setAll] = useState(false);
  const long = !room && row.value.length > 420;
  return (
    <section className="rs-sec">
      <h4 className="rs-h">{row.label}</h4>
      <p className={`rs-prose${long && !all ? ' clip' : ''}`}>{row.value}</p>
      <div className="rs-bar">
        {long && <button type="button" className="rs-view" onClick={() => setAll(!all)}>{all ? 'Show Less' : 'Show All'}</button>}
        {row.email && <button type="button" className={`rs-view${mail ? ' on' : ''}`} aria-expanded={mail} onClick={() => setMail(!mail)}>{mail ? 'Hide Sent Email' : 'View Sent Email'}</button>}
        {view(row.link, 'View Document')}
      </div>
      {mail && row.email && <div className="rs-mail"><b>{[row.email.subject, [row.email.to, sentOn(row.email.at)].filter(Boolean).join(', ')].filter(Boolean).join('\n')}</b>{row.email.body}</div>}
    </section>
  );
}

export function ReviewSheetView({ sheet, moves, tried, disabled, shown, onChange, onShow }: { sheet: Sheet; moves: Moves | null; tried: boolean; disabled: boolean; shown: { id: string | null; quote: string | null }; onChange: (m: Moves) => void; onShow: (l: SheetLink) => void }) {
  const view = (link?: SheetLink | null, label = 'View') => link ? <button type="button" className={`rs-view${link.quote && shown.id === link.documentId && shown.quote === link.quote ? ' on' : ''}`} onClick={() => onShow(link)}>{label}</button> : null;
  return (
    <div className="rs">
      {sheet.lead.map((r) => <Said key={r.label} row={r} room={sheet.points.length === 0} view={view} />)}
      {sheet.points.length > 0 && (
        <section className="rs-sec">
          <h4 className="rs-h">Points To Resolve ({sheet.points.length})</h4>
          <ol className="rs-pts">
            {sheet.points.map((p) => {
              const m = moves?.[p.key];
              const words = p.shows.filter((x) => x.text);
              const only = words.length ? null : p.shows.find((x) => x.link)?.link;
              return (
                <li key={p.key} className={`rs-pt${tried && short(m) ? ' missing' : ''}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><h3>{p.title}</h3>{view(only)}</div>
                  {words.length > 0 && (
                    <dl className="rs-facts">
                      {words.map((x, i) => [x.label ? <dt key={`l${i}`}>{x.label}</dt> : null, <dd key={`t${i}`} className={x.label ? '' : 'wide'}>{x.text}</dd>, <dd key={`v${i}`} className="v">{view(x.link)}</dd>])}
                    </dl>
                  )}
                  {m && (
                    <>
                      <div className="rs-moves" role="group" aria-label={`Actions: ${p.title}`}>
                        {p.moves.map((x) => <label key={x.id} className={m.on.includes(x.id) ? 'on' : ''}><input type="checkbox" checked={m.on.includes(x.id)} disabled={disabled} onChange={() => onChange({ ...moves, [p.key]: { ...m, on: toggle(m, x.id) } })} />{x.label}</label>)}
                      </div>
                      {p.moves.filter((x) => m.on.includes(x.id)).map((x) => (
                        <label key={x.id} className="rs-words" style={{ display: 'block' }}>
                          <span>{x.id !== 'accept' ? x.label : x.label === 'Accept' ? 'Reason' : 'Details'}</span>
                          <textarea className={`rs-text${blank(m, x.id) ? ' blank' : ''}`} rows={x.id === 'accept' ? 1 : 2} disabled={disabled} value={m.texts[x.id] ?? ''} aria-label={`${x.label}: ${p.title}`} onChange={(e) => onChange({ ...moves, [p.key]: { ...m, texts: { ...m.texts, [x.id]: e.target.value } } })} />
                        </label>
                      ))}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {sheet.rows.length > 0 && (
        <section className="rs-sec">
          <h4 className="rs-h">{TABLE[sheet.kind] ?? 'Details'}</h4>
          <table className="rs-table"><tbody>
            {sheet.rows.map((r, i) => <tr key={i}><th scope="row">{r.label}</th><td>{r.value}</td><td className="n">{r.against}</td><td className="v">{view(r.link)}</td></tr>)}
          </tbody></table>
        </section>
      )}
    </div>
  );
}
