'use client';
import { BackLink } from '@/app/shared/BackLink';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { paths } from '@/lib/paths';

/**
 * Every check on every file, in and out: docs/document-rules/inbound.md and outbound.md, one section per file type, as
 * GET /api/v1/engine/document-rules serves them. Read-only; the markdown in the repo is the source, so the page says
 * what the code does (each rule cites the file and line it lives on).
 */
type Section = { id: string; direction: 'inbound' | 'outbound'; title: string; body: string };
type Book = { intro: string; sections: Section[] };
type Payload = { inbound: Book; outbound: Book; outboundRules: Section[] };

const CSS = `
.dr{display:grid;grid-template-columns:280px minmax(0,1fr);gap:20px;align-items:start}
.dr-nav{position:sticky;top:12px;background:#fff;border:1px solid #e6e8ee;border-radius:12px;padding:10px;max-height:calc(100vh - 120px);overflow:auto}
.dr-nav input{width:100%;box-sizing:border-box;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;margin-bottom:8px}
.dr-grp{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8;font-weight:800;margin:12px 6px 4px}
.dr-nav button{display:block;width:100%;text-align:left;border:0;background:none;font:inherit;font-size:13px;color:#334155;padding:6px 8px;border-radius:7px;cursor:pointer}
.dr-nav button:hover{background:#f5f3ff}
.dr-nav button.on{background:#ede9fe;color:#5A27E0;font-weight:700}
.dr-nav button .n{float:right;color:#94a3b8;font-size:11.5px;font-weight:600}
.dr-main{background:#fff;border:1px solid #e6e8ee;border-radius:12px;padding:20px 24px;min-width:0}
.dr-main h2{font-size:19px;margin:0 0 4px;color:#0f172a}
.dr-dir{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;border-radius:999px;padding:3px 9px;margin-bottom:12px}
.dr-dir.inbound{background:#e0f2fe;color:#075985}.dr-dir.outbound{background:#fef3c7;color:#92400e}
.dr-main h3{font-size:14.5px;margin:20px 0 6px;color:#0f172a}
.dr-main p{font-size:13.5px;line-height:1.6;color:#334155;margin:8px 0}
.dr-main ul{margin:6px 0;padding-left:20px}
.dr-main li{font-size:13.5px;line-height:1.55;color:#334155;margin:2px 0}
.dr-main code{font-size:12px;background:#f1f5f9;border-radius:4px;padding:1px 5px;color:#0f172a;word-break:break-word}
.dr-main table{border-collapse:collapse;width:100%;font-size:12.5px;margin:8px 0 12px;border:1px solid #e6e8ee;border-radius:10px;overflow:hidden;display:block;overflow-x:auto}
.dr-main th,.dr-main td{text-align:left;padding:7px 10px;border-top:1px solid #f1f5f9;vertical-align:top}
.dr-main th{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#64748b;border-top:0;background:#fafafa;white-space:nowrap}
.dr-main mark{background:#fef08a;border-radius:2px}
.dr-main td:last-child{min-width:150px;max-width:240px}
.dr-main td:last-child code{word-break:normal;overflow-wrap:anywhere}
.dr-main td:first-child{min-width:150px}
`;

function inline(s: string, q: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean).map((t, i) => {
    if (t.startsWith('`') && t.endsWith('`') && t.length > 1) return <code key={i}>{hit(t.slice(1, -1), q)}</code>;
    if (t.startsWith('**') && t.endsWith('**')) return <b key={i}>{hit(t.slice(2, -2), q)}</b>;
    return <Fragment key={i}>{hit(t, q)}</Fragment>;
  });
}
function hit(s: string, q: string): ReactNode {
  if (!q || q.length < 2) return s;
  const i = s.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return s;
  return <>{s.slice(0, i)}<mark>{s.slice(i, i + q.length)}</mark>{hit(s.slice(i + q.length), q)}</>;
}

/** Enough markdown for the rulebook: headings, paragraphs, nested lists, tables, code and bold. */
function Markdown({ text, q }: { text: string; q: string }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim() || /^---\s*$/.test(l)) { i++; continue; }
    if (/^#{3,4}\s/.test(l)) { out.push(<h3 key={i}>{inline(l.replace(/^#+\s*/, ''), q)}</h3>); i++; continue; }
    if (l.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push(<table key={i}><thead><tr>{head.map((c, k) => <th key={k}>{inline(c, q)}</th>)}</tr></thead><tbody>{body.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c, q)}</td>)}</tr>)}</tbody></table>);
      continue;
    }
    if (/^\s*(-|\d+\.)\s/.test(l)) {
      const items: Array<{ depth: number; text: string }> = [];
      while (i < lines.length && /^\s*(-|\d+\.)\s/.test(lines[i])) {
        const m = /^(\s*)(?:-|\d+\.)\s+(.*)$/.exec(lines[i])!;
        items.push({ depth: Math.floor(m[1].length / 2), text: m[2] });
        i++;
      }
      const build = (from: number, depth: number): [ReactNode, number] => {
        const lis: ReactNode[] = [];
        let k = from;
        while (k < items.length && items[k].depth >= depth) {
          if (items[k].depth > depth) { const [sub, next] = build(k, items[k].depth); lis.push(<li key={`s${k}`} style={{ listStyle: 'none' }}>{sub}</li>); k = next; continue; }
          lis.push(<li key={k}>{inline(items[k].text, q)}</li>);
          k++;
        }
        return [<ul key={`u${from}`}>{lis}</ul>, k];
      };
      out.push(build(0, 0)[0]);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{3,4}\s|\s*\||\s*(-|\d+\.)\s)/.test(lines[i])) { para.push(lines[i]); i++; }
    out.push(<p key={i}>{inline(para.join(' '), q)}</p>);
  }
  return <>{out}</>;
}

const rulesIn = (body: string) => (body.match(/^\|\s*(`[A-Z_:<>]|\*\*)/gm) ?? []).length;

export default function DocumentRulesPage() {
  const [book, setBook] = useState<Payload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { api<Payload>('/engine/document-rules').then(setBook).catch((e: Error) => setErr(e.message)); }, []);
  const all = useMemo(() => (book ? [
    { id: 'inbound-how', direction: 'inbound' as const, title: 'How Inbound Rules Work', body: book.inbound.intro },
    ...book.inbound.sections,
    ...book.outboundRules,
    { id: 'outbound-how', direction: 'outbound' as const, title: 'How Sending Works', body: book.outbound.intro },
    ...book.outbound.sections.map((x) => ({ ...x, id: `ref-${x.id}` })),
  ] : []), [book]);
  const shown = all.filter((s) => !q || s.title.toLowerCase().includes(q.toLowerCase()) || s.body.toLowerCase().includes(q.toLowerCase()));
  const current = all.find((s) => s.id === open) ?? shown.find((s) => !/^(inbound|outbound)-how$/.test(s.id)) ?? shown[0] ?? null;
  return (
    <div style={{ padding: '20px 24px', maxWidth: 1400, margin: '0 auto' }}>
      <style>{ENGINE_CSS + CSS}</style>
      <h1 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 16px', display: 'flex', alignItems: 'center' }}><BackLink href={paths.integrations} label="Back to Tools" />Document Rules</h1>
      {err && <div className="dp-gate">{err}</div>}
      {!book && !err && <div style={{ color: '#64748b', fontSize: 13 }}>Loading…</div>}
      {book && (
        <div className="dr">
          <nav className="dr-nav" aria-label="Files">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rules, codes, files…" aria-label="Search the rules" />
            {([['Files In', (s: Section) => s.direction === 'inbound'], ['Files Out', (s: Section) => s.id.startsWith('outbound-rules-')], ['Sending: Reference', (s: Section) => s.id === 'outbound-how' || s.id.startsWith('ref-')]] as const).map(([label, pick]) => (
              <Fragment key={label}>
                <div className="dr-grp">{label}</div>
                {shown.filter(pick).map((s) => (
                  <button key={s.id} className={current?.id === s.id ? 'on' : ''} onClick={() => setOpen(s.id)}>
                    {s.title}{rulesIn(s.body) > 0 && <span className="n">{rulesIn(s.body)}</span>}
                  </button>
                ))}
              </Fragment>
            ))}
          </nav>
          {current && (
            <article className="dr-main">
              <h2>{current.title}</h2>
              <span className={`dr-dir ${current.direction}`}>{current.direction === 'inbound' ? 'File In' : 'File Out'}</span>
              <Markdown text={current.body} q={q} />
            </article>
          )}
        </div>
      )}
    </div>
  );
}
