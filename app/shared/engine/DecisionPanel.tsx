'use client';
import { lowerTo } from './ProposalMessage';
import { CaseAttach } from './CaseAttach';
import { Spin } from './BusyButton';
import { paths } from '@/lib/paths';
import { CheckedDraft } from './CheckedDraft';
import { PdfView, PDF_CSS } from './PdfView';
import { EmailThread, emailShownId } from './EmailThread';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { copyGaps } from '@/lib/server/engine/client-copy';
import { ENGINE_CSS } from './ui';
import { useAttention } from '@/app/shared/epa/useAttention';
import { fromTask } from '@/lib/server/epa/taxonomy';
import { KIND_LABEL, OPTION_HELP, OPTION_LABEL, OPTION_LABEL_BY_KIND, STAGE_LABEL, VERIFICATION_METHOD_LABEL, fmtWhen, pretty, type Citation, type DecisionDetail, type Engagement, type SourceDoc } from './types';
import { X, Check, ChevronRight, Paperclip, Lock } from '@/app/shared/icons';

/**
 * Addendum 3 §3 — the decision panel. A fixed three-part vertical layout:
 *
 *   1. the AI summary, with inline citation markers that jump to the cited place in
 *      the source (page for a PDF, highlighted passage for text);
 *   2. the source, rendered INLINE and visible without a click — auto-scrolled to the
 *      cited locator and highlighted;
 *   3. the action row: the decision's options. Anything other than approve/verify asks
 *      for a reason, stored on the resolving event.
 *
 * No action is enabled until the handler has engaged with the source section: scrolled
 * it, or dwelt on it while it is in view. The engagement is sent with the resolution
 * and checked again server-side (412). Opening the panel on a pending decision logs
 * decision_source_opened (the source IS shown); a resolved decision is read-only.
 */

/** A line's kind, as a tag on it (an email often makes several points). */
/** How long a chosen option counts down on its button before it is recorded (clicking again cancels). */
const COUNTDOWN_MS = 1000;
/** The fewest characters a warning's answer needs (lib/server/engine/warnings.ts MIN_ANSWER). */
const MIN_ANSWER = 5;
/** Reviews whose "ask for more" is an email to the client, written in place. */
const asksClient = (kind: string | null | undefined): boolean => kind === 'id_check';
/** The option, as it is happening. */
const DOING: Record<string, string> = { approve: 'Approving', reject: 'Declining', escalate: 'Escalating', verify: 'Recording', refer_to_client: 'Referring', request_further: 'Requesting', indemnity: 'Recording' };
/** Who a message goes to, as a heading. */
const PARTY_TITLE: Record<string, string> = { client: 'The Client', seller_solicitor: "The Other Side's Solicitor", estate_agent: 'The Estate Agent', lender: 'The Lender Or Broker' };
/** Files that go with a message, each opening the file. */
const attachments = (files?: Array<{ id: string; fileName: string }> | null) => files?.length ? <div className="dp-att">{files.map((f) => <a key={f.id} href={`/api/v1/documents/${f.id}/raw`} target="_blank" rel="noreferrer"><Paperclip size={16} />{f.fileName}</a>)}</div> : null;
const LINE_TAG: Record<string, string> = { question: 'Question', progress: 'Done Or On Its Way', resend: 'Send Again', issue: 'Problem', client_decision: 'Decision', confirm_with_client: 'Check With Client', expectation: 'Expected', information: 'Noted' };
/** "A; B; C +4" → "7": the issues are on the Tasks list, the count is what a review needs. */
const openCount = (v: string): string => String(v.split('; ').length + Number(/ \+(\d+)$/.exec(v)?.[1] ?? 0));

const CSS = `
.dp-facts { display: flex; flex-wrap: wrap; gap: 2px 14px; margin: 0 0 10px; font-size: 12.5px; color:#64748b; line-height: 1.5; }
.dp-facts b { font-weight: 600; color:#334155; }
.dp{display:grid;grid-template-columns:minmax(0,1.9fr) minmax(320px,1fr);height:calc(100vh - 56px);margin:-18px -24px -14px;background:#fff;min-height:0}
.dp.solo{grid-template-columns:minmax(0,1fr)}
.dp.inline{height:min(72vh,760px);margin:0;border-top:1px solid #e6e8ee;border-radius:0 0 12px 12px;overflow:hidden}
.dp.inline .dp-scroll{padding:14px 18px 18px}
.dp.inline .dp-actions{padding-left:18px;padding-right:18px}
.dp-brief{display:grid;grid-template-rows:minmax(0,1fr) auto;border-right:1px solid #e6e8ee;min-height:0;min-width:0}
.dp-scroll{overflow:auto;min-height:0;min-width:0;padding:18px 24px 24px}
.dp-actions{border-top:1px solid #e6e8ee;padding:10px 24px calc(10px + env(safe-area-inset-bottom,0px));background:#fff;display:flex;flex-direction:column;gap:8px}
.dp-src{min-height:0;min-width:0;display:grid;grid-template-rows:auto minmax(0,1fr);background:#fafafa}
.dp-srcbar{background:#fff;padding:8px 14px;font-size:12px;color:#64748b;display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-bottom:1px solid #e6e8ee;min-height:44px;box-sizing:border-box}
.dp-pick{font:inherit;font-size:12.5px;font-weight:700;color:#0f172a;border:1px solid #e2e8f0;border-radius:8px;padding:5px 8px;background:#fff;min-width:0;width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dp-srcbody{overflow:auto;min-height:0;padding:14px 16px;position:relative}
.dp-srcbody.pdf{padding:0}
.dp-frame{width:100%;height:100%;border:0;background:#fff;display:block}
.dp-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.dp-kind{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#5A27E0}
.dp-lead{font-size:16px;font-weight:800;line-height:1.35;margin:4px 0 0;color:#0f172a;max-width:60ch}
.dp-case{font-size:12px;color:#64748b;white-space:nowrap}
.dp-case a{color:#5A27E0;text-decoration:none;font-weight:700}
.dp-checks{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:8px}
.dp-check{border:1px solid #e6e8ee;border-radius:12px;padding:10px 14px 10px 12px;background:#fff;display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:4px 10px;align-items:start}
.dp-check.flag{border-color:#fde68a;background:#fffdf5}
.dp-check.ok{background:#fff}
.dp-check .g{width:20px;height:20px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:900;margin-top:1px}
.dp-check.ok .g{background:#dcfce7;color:#15803d}
.dp-check.flag .g{background:#fef3c7;color:#b45309}
.dp-check.open .g{background:#f1f5f9;color:#94a3b8}
.dp-check .t{font-size:14px;font-weight:700;line-height:1.4;color:#0f172a}
.dp-check.answered{border-color:#bbf7d0;background:#f7fef9}
.dp-check.answered .g{background:#dcfce7;color:#15803d}
.dp-check.missing{outline:2px solid #dc2626;outline-offset:2px;border-radius:8px}
.dp-check.missing .g{background:#dc2626;color:#fff}
.dp-check.missing .ans{border-color:#dc2626;background:#fef2f2}
.dp-ask{display:flex;flex-direction:column;gap:6px;border:1px solid #e2e8f0;border-radius:10px;padding:10px}
.dp-ask .h{font-size:12.5px;font-weight:700}
.dp-check .ans-w{grid-column:2 / span 2;position:relative;display:block}
.dp-check .ans-w .ans{grid-column:auto;padding-right:44px}
.dp-check .ans-n{position:absolute;right:9px;top:50%;margin-top:3px;transform:translateY(-50%);font-size:11.5px;font-weight:700;color:#b91c1c}
.dp-check .ans{grid-column:2 / span 2;margin-top:6px;width:100%;box-sizing:border-box;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;background:#fff}
.dp-check .ans:focus{outline:2px solid #c4b5fd;border-color:#a78bfa}
.dp-check .said{grid-column:2 / span 2;font-size:12.5px;color:#15803d;margin-top:4px}
.dp-ev{grid-column:2 / span 2;list-style:none;margin:2px 0 0;padding:0;display:grid;gap:3px}
.dp-ev li{font-size:12.5px;line-height:1.45;color:#475569;display:flex;gap:6px;align-items:baseline}
.dp-ev li.warn{color:#92400e}
.dp-ev li::before{content:'·';color:#cbd5e1;flex-shrink:0}
.dp-ev button{border:0;background:none;padding:0;font:inherit;color:#5A27E0;cursor:pointer;text-decoration:underline dotted;white-space:nowrap}
.dp-ev .links{display:inline-flex;gap:4px;flex-wrap:wrap}
.dp-ev .links button{border:1px solid #ddd6fe;background:#f5f3ff;border-radius:6px;padding:0 6px;font-size:11.5px;text-decoration:none}
.dp-ev .links button.on{background:#5A27E0;color:#fff;border-color:#5A27E0}
.dp-quiet{margin-top:16px;border-top:1px solid #eef2f7;padding-top:10px;list-style:none;padding-left:0;display:grid;gap:6px}
.dp-quiet li{font-size:13px;color:#334155}
.dp-quiet li b{font-weight:700;color:#15803d;margin-right:4px}
.dp-quiet .dp-ev{margin-left:22px}
.dp-sub{font-size:13px;font-weight:700;color:#334155;margin:10px 0 0}
.dp-files{display:grid;gap:8px;margin-top:14px}
.dp-file{border:1px solid #e6e8ee;border-radius:12px;background:#fff}
.dp-file.warn{border-color:#fde68a;background:#fffdf5}
.dp-file > summary{cursor:pointer;list-style:none;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 10px;padding:10px 14px;align-items:baseline}
.dp-file > summary::-webkit-details-marker{display:none}
.dp-file > summary .name{font-size:13.5px;font-weight:800;color:#0f172a}
.dp-file > summary .what{font-size:12.5px;color:#475569;grid-column:2}
.dp-file > summary .tw{font-size:11px;color:#94a3b8;white-space:nowrap}
.dp-file > summary::before{content:'';width:6px;height:6px;border-right:2px solid #64748b;border-bottom:2px solid #64748b;transform:rotate(-45deg);transition:transform .15s;margin-right:4px;align-self:center}
.dp-file[open] > summary::before{transform:rotate(45deg)}
.dp-file .dp-narr{margin:0;padding:0 14px 12px 34px}
.dp-passed{margin-top:18px;border-top:1px solid #eef2f7;padding-top:10px}
.dp-passed > summary{cursor:pointer;list-style:none;font-size:12.5px;font-weight:700;color:#15803d;display:flex;align-items:center;gap:8px}
.dp-passed > summary::-webkit-details-marker{display:none}
.dp-passed > summary::before{content:'';width:6px;height:6px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg);transition:transform .15s;margin-left:2px}
.dp-passed[open] > summary::before{transform:rotate(45deg)}
.dp-pass-list{margin:8px 0 0;display:grid;gap:2px}
.dp-pass > summary{cursor:pointer;list-style:none;font-size:12.5px;color:#334155;padding:3px 0;display:flex;gap:6px;align-items:baseline}
.dp-pass > summary::-webkit-details-marker{display:none}
.dp-pass > summary::before{content:'✓';color:#15803d;font-weight:800;flex-shrink:0}
.dp-pass > summary:hover{color:#0f172a}
.dp-pass[open] > summary{font-weight:700;color:#0f172a}
.dp-pass .dp-ev{margin:0 0 6px 16px}
.dp-fix{grid-column:2 / span 2;margin-top:8px;display:flex;gap:10px;align-items:center}
.dp-fix .dp-btn{display:inline-flex;align-items:center;gap:6px}
.dp-fix-why{font-size:12.5px;color:#b91c1c}
.dp-pass-none{font-size:12px;color:#94a3b8;margin:0 0 6px 16px}
.dp-msg{margin-top:12px;border:1px solid #e6e8ee;border-radius:12px;background:#fff;padding:12px 14px}
.dp-msg.warn{border-color:#fbbf24;background:#fffbeb}
.dp-msg .h{font-size:13px;font-weight:700;color:#0f172a}
.dp-msg .s{margin-top:8px;font-size:13.5px;font-weight:700;color:#0f172a}
.dp-msg .b{margin:6px 0 0;font:inherit;font-size:13.5px;line-height:1.55;color:#0f172a;white-space:pre-wrap}
.dp-msg p{margin:6px 0 0;font-size:13px;color:#475569}
.dp-msg p.warn{color:#92400e}
.dp-msg{position:relative}
.dp-att{display:flex;flex-wrap:wrap;gap:6px}
.dp-files{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.dp-how{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.dp-how > button{display:inline-flex;align-items:center;gap:6px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:5px 9px;font:inherit;font-size:12.5px;font-weight:600;color:#475569;cursor:pointer}
.dp-how > button.on{border-color:#5A27E0;color:#5A27E0;background:#f5f3ff}
.dp-always{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:#334155}
.dp-att a{display:inline-flex;align-items:center;gap:6px;border:1px solid #e2e8f0;border-radius:8px;padding:5px 9px;font-size:12.5px;font-weight:600;color:#0f172a;text-decoration:none;background:#fff}
.dp-att a:hover{border-color:#5A27E0;color:#5A27E0}
.dp-edit{position:absolute;top:10px;right:12px;border:1px solid #c4b5fd;background:#fff;color:#5A27E0;border-radius:8px;padding:3px 10px;font-size:12px;font-weight:700;cursor:pointer}
.dp-ed{display:block;width:100%;margin-top:8px;border:1px solid #c4b5fd;border-radius:8px;padding:8px 10px;font:inherit;font-size:13.5px;line-height:1.55;color:#0f172a;background:#fcfbff;resize:vertical;box-sizing:border-box}
.dp-ed.s{font-weight:700}
.dp-copy .dp-ed{min-height:220px}
.dp-copy .gaps{margin:8px 0 0;padding-left:18px;font-size:12.5px;color:#92400e}
.dp-copy .gaps li{margin-top:2px}
.dp-narr{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:4px}
.dp-narr li{font-size:13.5px;line-height:1.5;color:#0f172a;display:flex;gap:8px;align-items:baseline;white-space:pre-wrap}
.dp-narr li.warn{color:#92400e}
.dp-narr li.sub{color:#475569;font-size:13px}
.dp-narr li button{border:0;background:none;padding:0;font:inherit;color:#5A27E0;cursor:pointer;text-decoration:underline dotted;white-space:nowrap}
.dp-narr li button.on{color:#fff;background:#5A27E0;border-radius:6px;padding:0 6px;text-decoration:none}
.dp-btn{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
.dp-btn:hover{background:#f5f3ff}
.dp-btn.primary{background:#5A27E0;color:#fff}
.dp-btn.primary:hover{background:#4c1fc4}
.dp-btn.on{background:#ede9fe}
.dp-btn.primary.on{background:#4c1fc4}
.dp-btn:disabled{opacity:.4;cursor:not-allowed;background:#fff;color:#5A27E0}
.dp-btn.primary:disabled{background:#5A27E0;color:#fff}
.dp-opts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.dp-gate{font-size:12px;color:#64748b;display:flex;gap:8px;align-items:center}
.dp-gate .bar{height:4px;width:90px;background:#e2e8f0;border-radius:4px;overflow:hidden}
.dp-gate .bar i{display:block;height:100%;background:#5A27E0;transition:width .3s}
.dp-pre{white-space:pre-wrap;font-size:12.5px;line-height:1.55;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin:0}
.dp-pre mark{background:#ffff00;color:inherit;border-radius:2px;padding:1px 2px;box-shadow:0 0 0 2px #ffff00}
.dp-pre mark.on{background:#ffff00;box-shadow:0 0 0 2px #ffff00,0 0 0 4px #ca8a04}
.dp-prose{white-space:pre-wrap;font-size:13.5px;line-height:1.55;color:#0f172a;margin:14px 0 0}
.dp-out{background:#f8fafc;border:1px solid #e6e8ee;border-radius:10px;padding:10px 12px;font-size:13px}
.dp-out b{font-weight:800}
.dp-lock{background:#fffbeb;border:1px solid #fde68a;color:#78350f;border-radius:8px;padding:8px 10px;font-size:12.5px}
.dp-shadow{background:#312e81;color:#fff;border-radius:8px;padding:8px 10px;font-size:12.5px}
.dp-btn.counting{position:relative;overflow:hidden}
.dp-cd{position:absolute;left:0;bottom:0;height:3px;width:100%;background:currentColor;opacity:.85;animation-name:dp-cd;animation-timing-function:linear;animation-fill-mode:forwards}
.dp-btn.primary .dp-cd{background:#fff}
@keyframes dp-cd{from{width:100%}to{width:0}}
.dp-lines{display:flex;flex-direction:column;gap:6px}
.dp-prose + .dp-lines{margin-top:14px}
.dp-line{display:flex;gap:10px;align-items:flex-start;border:1px solid #e6e8ee;border-radius:10px;padding:8px 10px;background:#fff}
.dp-tag{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#475569;background:#f1f5f9;border-radius:999px;padding:1px 7px;margin-right:6px;vertical-align:1px}
.dp-changes{margin:4px 0 0;padding-left:16px;font-size:12px;color:#475569;line-height:1.45}
.dp-changes li{margin:1px 0}
.dp-said{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;font-size:12px;color:#64748b;padding:2px 2px 0}
.dp-said-h{font-weight:800;color:#475569;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
.dp-said q{font-style:italic}
.dp-reply:not(.on) textarea,.dp-reply:not(.on) input.eg-in{opacity:.55}
.dp-reply{display:grid;gap:6px;border:1px solid #e6e8ee;border-radius:10px;padding:10px;background:#fff;margin-top:4px}
.dp-mt{display:grid;gap:8px;margin-top:8px}
.dp-mt-row{display:flex;flex-wrap:wrap;gap:8px}
.dp-mt-b{display:inline-flex;align-items:center;gap:6px;border:1px solid #d9d2ec;background:#fff;color:#5A27E0;border-radius:8px;padding:6px 11px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.dp-mt-b:hover:not(:disabled){border-color:#5A27E0}
.dp-mt-b:disabled{opacity:.5;cursor:default}
.dp-mt-b:focus-visible,.dp-mt-chips button:focus-visible{outline:2px solid #5A27E0;outline-offset:2px}
.dp-mt-chips{display:flex;flex-wrap:wrap;gap:6px}
.dp-mt-chips span{display:inline-flex;align-items:center;gap:5px;max-width:100%;font-size:12.5px;background:#f3efff;border:1px solid #e4dcfb;border-radius:7px;padding:3px 4px 3px 8px;overflow-wrap:anywhere}
.dp-mt-chips button{border:0;background:none;color:#5A27E0;cursor:pointer;display:inline-flex;padding:2px}
.dp-mt-pick{border:1px solid #e6e8ee;border-radius:10px;padding:8px;background:#fafbfd;display:grid;gap:6px}
.dp-mt-q{border:1px solid #d9dde6;border-radius:8px;padding:6px 9px;font:inherit;font-size:13px;min-width:0}
.dp-mt-pick ul{list-style:none;margin:0;padding:0;max-height:220px;overflow-y:auto;display:grid;gap:2px}
.dp-mt-pick label{display:flex;align-items:center;gap:8px;font-size:13px;padding:4px 6px;border-radius:6px;cursor:pointer;overflow-wrap:anywhere}
.dp-mt-pick label:hover{background:#f1f3f8}
.dp-mt-pick p{margin:0;font-size:12.5px;color:#64748b}
.dp-mt-note{font-size:12px!important}
.dp-reply.on{border-color:#c4b5fd;background:#faf8ff}
.dp-reply-h{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;color:#0f172a}
.dp-reply textarea{font-family:inherit;font-size:13px;line-height:1.5;resize:vertical;width:100%;box-sizing:border-box}
.dp-reply input.eg-in{width:100%;box-sizing:border-box;font-weight:600}
.dp-reply-b{white-space:pre-wrap;font-family:inherit;font-size:13px;line-height:1.5;margin:0;color:#334155}
.dp-line.on{border-color:#c4b5fd;background:#faf8ff}
.dp-line.info{background:#f8fafc;color:#64748b}
.dp-line.refused{border-color:#fecaca;background:#fef2f2}
.dp-line input{margin-top:3px}
.dp-line q{display:block;font-style:italic;color:#475569;margin-top:3px;font-size:12.5px}
.dp-line .eff{display:block;font-size:12px;color:#334155;margin-top:3px}
@media (max-width:1000px){
  .dp{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto;height:auto;margin:-18px -16px -14px}
  .dp-brief{grid-template-rows:auto auto;border-right:0;border-bottom:1px solid #e6e8ee}
  .dp-scroll{overflow:visible;padding:14px 16px}
  .dp-actions{position:sticky;bottom:0;z-index:3;box-shadow:0 -2px 10px rgba(16,24,40,.06);padding:8px 12px calc(8px + env(safe-area-inset-bottom,0px))}
  .dp-actions{min-width:0;max-width:100%}
  .dp-opts{flex-wrap:nowrap;overflow-x:auto;padding-bottom:2px;min-width:0;max-width:100%}
  .dp-src{height:72vh}
}

.dp.solo,.dp.inline.solo{height:auto}
.dp.solo .dp-brief{grid-template-rows:auto auto;border-right:0}
.dp.solo .dp-scroll,.dp.inline.solo .dp-scroll{overflow:visible;padding-bottom:6px}
`;

type Point = { n: number; severity: string | null; text: string; help: string[] };
/**
 * The engine's summary has a shape: a count line, numbered points "[SEV] text (see p.1, 3.7)"
 * each followed by indented "What this usually means" lines, then an "Options:" line. Read it
 * into points so the panel can show each one once, with its help behind a fold, and leave
 * anything else (a template briefing, an escalation) as prose.
 */
function parseSummary(summary: string): { intro: string[]; points: Point[]; rest: string[] } {
  const intro: string[] = []; const points: Point[] = []; const rest: string[] = [];
  for (const raw of summary.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const m = line.match(/^(\d+)\.\s+(?:\[(LOW|MEDIUM|HIGH|CRITICAL|INFO)\]\s*)?(.*)$/i);
    if (m) { points.push({ n: Number(m[1]), severity: m[2]?.toLowerCase() ?? null, text: m[3].trim(), help: [] }); continue; }
    if (/^options:/i.test(line.trim())) continue;
    if (points.length && (/^\s/.test(raw) || /^what this usually means/i.test(line.trim()))) { points[points.length - 1].help.push(line.trim().replace(/^what this usually means:\s*/i, '')); continue; }
    if (points.length) rest.push(line.trim()); else intro.push(line.trim());
  }
  return { intro, points, rest };
}
const isCountLine = (s: string) => /\b(item|point|thing)s?\b.*\b(need|needs|for)\b|needs? a decision/i.test(s) && s.length < 90;

const UI_DWELL_MS = 3300;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** A warning's own fix, done from the warning: the task on the case that answers it (send the donor their ID check). */
function WarningAction({ action, onDone }: { action: { label: string; decisionEventId: string }; onDone: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="dp-fix">
      <button type="button" className="dp-btn primary" disabled={state === 'busy' || state === 'done'} onClick={async () => {
        setState('busy'); setWhy(null);
        try { await api(`/decisions/${action.decisionEventId}/resolve`, { method: 'POST', body: JSON.stringify({ option: 'approve' }) }); setState('done'); setTimeout(onDone, 1200); }
        catch (e) { setState('failed'); setWhy(e instanceof Error ? e.message : 'It could not be done.'); }
      }}>
        {state === 'busy' ? <Spin>Sending…</Spin> : state === 'done' ? <><Check size={16} />Sent</> : action.label}
      </button>
      {why && <span className="dp-fix-why">{why}</span>}
    </div>
  );
}

type CaseDoc = { id: string; file_name: string | null; created_at: string; doc_type?: string | null; superseded_at?: string | null };
/** Our own working records (drafts, proposals, the sandbox's email copies): never something to attach (engine/file-finder.ts INTERNAL). */
const NOT_ATTACHABLE = new Set(['FILE_NOTE', 'EMAIL', 'ESCALATION_DOSSIER', 'DEADLINE_DOSSIER', 'PROPOSAL', 'BANK_DETAILS_NOTE', 'SANDBOX_EMAIL', 'REPORT_ON_TITLE_DRAFT']);
/**
 * Under an email on a task: files from the case to go with it, and Open In Outlook (the task is approved and the email
 * is put in the fee earner's Outlook Drafts, files and all, to finish and send there). A file only on someone's computer
 * is added in Outlook.
 */
function MailTools({ chosen, docs, onLoad, onChange, onOutlook, disabled }: { chosen: string[]; docs: CaseDoc[] | null; onLoad: () => void; onChange: (ids: string[]) => void; onOutlook?: () => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const name = (id: string) => docs?.find((d) => d.id === id)?.file_name ?? 'File';
  const shown = (docs ?? []).filter((d) => !q.trim() || (d.file_name ?? '').toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  return (
    <div className="dp-mt">
      {chosen.length > 0 && (
        <div className="dp-mt-chips">{chosen.map((id) => (
          <span key={id}><Paperclip size={14} />{name(id)}<button type="button" aria-label={`Remove ${name(id)}`} disabled={disabled} onClick={() => onChange(chosen.filter((x) => x !== id))}><X size={12} /></button></span>
        ))}</div>
      )}
      <div className="dp-mt-row">
        <button type="button" className="dp-mt-b" disabled={disabled} aria-expanded={open} onClick={() => { if (!open) onLoad(); setOpen(!open); }}><Paperclip size={15} />Attach</button>
        {onOutlook && <button type="button" className="dp-mt-b" disabled={disabled} onClick={onOutlook} title="Approves this task and puts the email in your Outlook Drafts, attachments and all, for you to check and send from there.">Open In Outlook</button>}
      </div>
      {open && (
        <div className="dp-mt-pick" role="group" aria-label="Files on the case">
          <input className="dp-mt-q" type="search" placeholder="Find a file on the case" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a file on the case" />
          {docs === null ? <p>Loading the case's files…</p> : shown.length === 0 ? <p>{docs.length ? 'No file by that name.' : 'No files on this case yet.'}</p> : (
            <ul>{shown.map((d) => (
              <li key={d.id}><label><input type="checkbox" checked={chosen.includes(d.id)} disabled={disabled} onChange={(e) => onChange(e.target.checked ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))} />{d.file_name ?? 'Untitled'}</label></li>
            ))}</ul>
          )}
          <p className="dp-mt-note">A file only on your computer: use Open In Outlook and add it there.</p>
        </div>
      )}
    </div>
  );
}

export function DecisionPanel({ eventId, inline = false, onResolved }: { eventId: string; inline?: boolean; onResolved?: () => void }) {
  const [detail, setDetail] = useState<DecisionDetail | null>(null);
  const [source, setSource] = useState<SourceDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  // Choosing an option counts down on the button itself, then records it; clicking it again cancels.
  const [countdown, setCountdown] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // "Ask The Client For More Information": the email to the client, drafted for the person to finish (ask-client route).
  const [ask, setAsk] = useState<{ to: string; subject: string; body: string } | null>(null);
  // An Approve tried with warnings unanswered: those warnings are outlined in red.
  const [triedApprove, setTriedApprove] = useState(false);
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  const [cop, setCop] = useState('');
  const [activeCite, setActiveCite] = useState<number | null>(null);
  /** note_actions: which lines the person is applying. null until the decision loads. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  /** note_actions: each drafted message, as the person edits it. */
  const [drafts, setDrafts] = useState<Record<string, { subject: string; body: string }>>({});
  /** Per message with files: attach them instead of the secure link, and whether for this client from now on. */
  const [fileHow, setFileHow] = useState<Record<string, { asAttachments: boolean; alwaysAttach: boolean }>>({});
  // Attach and Open In Outlook (MailTools): case files chosen for each email ('msg' for a proposal's), and the case's files.
  const [attachFor, setAttachFor] = useState<Record<string, string[]>>({});
  const [caseDocs, setCaseDocs] = useState<CaseDoc[] | null>(null);
  const [page, setPage] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // engagement
  const [scrolled, setScrolled] = useState(false);
  const [dwell, setDwell] = useState(0);
  const srcRef = useRef<HTMLDivElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const visibleRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api<DecisionDetail>(`/decisions/${eventId}`);
      setDetail(d);
      setErr(null);
      if (d.decision.status === 'pending' && !d.shadowed) {
        // The source is shown, so the opening is logged (this is the spec's "open the source" precondition).
        const r = await api<{ document: SourceDoc }>(`/decisions/${eventId}/open-source`, { method: 'POST', body: '{}' });
        setSource(r.document);
      } else {
        setSource(d.source);
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not load the decision.');
    }
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Every line that would record something starts ticked; the person unticks what the
  // note does not actually say. Information-only lines are not selectable at all.
  useEffect(() => {
    if (picked || !detail?.noteActions) return;
    const msgs = detail.noteActions.messages ?? [];
    setPicked(new Set([...detail.noteActions.actions.filter((a) => a.effect).map((a) => a.id), ...msgs.filter((m) => m.on).map((m) => m.id)]));
    setDrafts(Object.fromEntries(msgs.map((m) => [m.id, { subject: m.subject, body: m.body }])));
  }, [detail, picked]);

  // Dwell: count time while the source section is at least half in view and the tab is visible.
  useEffect(() => {
    const el = srcRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => (visibleRef.current = entries.some((x) => x.intersectionRatio >= 0.5)), { threshold: [0, 0.5, 1] });
    io.observe(el);
    const t = setInterval(() => {
      if (visibleRef.current && document.visibilityState === 'visible') setDwell((d) => d + 250);
    }, 250);
    return () => {
      io.disconnect();
      clearInterval(t);
    };
  }, [detail]);

  const d = detail?.decision ?? null;
  const pending = d?.status === 'pending' && !detail?.shadowed && !done;
  // A proposal or a held clear is the engine's own text: nothing to read first. A document-backed decision waits for a scroll or a few seconds on the source.
  const engaged = d?.kind === 'proposal' || d?.kind === 'auto_clear' || scrolled || dwell >= UI_DWELL_MS;
  const isBank = d?.kind === 'bank_details';
  // EPA (docs/epa.md §2): a decision opened on its own page is time on it; one open in place is counted by the list that opened it.
  // A review opened in place (on Tasks) is on a case the address bar does not name: say which, for the demo's Emails sidebar.
  const focusCase = d?.matterId ?? null;
  useEffect(() => { if (focusCase) window.dispatchEvent(new CustomEvent('conveyi:case-focus', { detail: focusCase })); }, [focusCase]);
  useAttention(!inline && d && pending ? { item: `task:${d.matterId}:${eventId}`, matterId: d.matterId, ...fromTask({ kind: d.taskKind ?? (d.kind === 'proposal' ? `proposal:${d.subject ?? ''}` : d.kind), chip: d.chip }) } : null);
  const noteLines = detail?.noteActions ?? null;
  const openQueries = detail?.openQueries ?? 0;
  const needsReason = (o: string) => (o !== 'approve' && o !== 'verify' && !(o === 'request_further' && asksClient(d?.kind))) || (o === 'approve' && openQueries > 0);
  const msg = detail?.message ?? null;
  // A proposed message can be reworded before it goes: a wrong phrase or a missing line is a quick fix, not an engineering one.
  const editableMsg = !!msg && (msg.kind === 'message' || (msg.kind === 'action' && /enquiry/i.test(msg.title)));
  const [editing, setEditing] = useState(false);
  const [eSubject, setESubject] = useState('');
  const [eBody, setEBody] = useState('');
  const startEdit = () => {
    if (!msg) return;
    if (msg.kind === 'action') { setESubject(''); setEBody(msg.lines[0] ?? ''); }
    else { setESubject(msg.subject); setEBody(msg.body); }
    setEditing(true);
  };
  const editedBody = (): { subject: string | null; body: string | null } | null => {
    if (!editing || !msg) return null;
    const origBody = msg.kind === 'action' ? msg.lines[0] ?? '' : msg.body;
    const origSubject = msg.kind === 'action' ? '' : msg.subject;
    if (eBody.trim() === origBody.trim() && eSubject.trim() === origSubject.trim()) return null;
    return { subject: msg.kind === 'action' ? null : eSubject.trim() || null, body: eBody.trim() || null };
  };
  // The report on title / a completion statement with its message: the client's copy, edited here before Approve.
  const copy = detail?.clientCopy ?? null;
  const [copyText, setCopyText] = useState<string | null>(null);
  useEffect(() => { if (copy && copyText === null) setCopyText(copy.text); }, [copy, copyText]);
  const copyNow = copyText ?? copy?.text ?? '';
  const gaps = useMemo(() => (copy ? copyGaps(copyNow) : []), [copy, copyNow]);
  /** What Approve sends for the copy: the edited words (unchanged → nothing, and the draft's own clean copy goes). */
  const editedCopy = (): { subject?: string | null; body?: string | null; document?: string | null } | null => {
    const changed = !!copy && copyText !== null && copyText.trim() !== copy.text.trim() && !!copyText.trim();
    const m = editedBody();
    if (copy?.kind === 'report_on_title') return changed ? { body: copyText!.trim() } : null;
    if (copy?.kind === 'completion_statement') return changed ? { ...(m ?? {}), document: copyText!.trim() } : m;
    return m;
  };
  const optionLabel = (o: string) => {
    return (OPTION_LABEL_BY_KIND[d?.kind ?? '']?.[o] ?? OPTION_LABEL[o] ?? pretty(o)).replace(/\s+[—(].*$/, '');
  };
  const parsed = useMemo(() => (d ? parseSummary(d.summary) : { intro: [], points: [], rest: [] }), [d]);
  // Approving with warnings: why each flagged line is fine, keyed by the line's text (lib/server/engine/warnings.ts).
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // The file picker: the decision's source first, then every other document the brief cites; another document is fetched raw.
  const [pickedDoc, setPickedDoc] = useState<string | null>(null);
  const [other, setOther] = useState<{ id: string; content: string | null; rawUrl: string | null; pdf?: boolean } | null>(null);
  const [pdfFound, setPdfFound] = useState<boolean | null>(null);
  const [focusQuote, setFocusQuote] = useState<string | null>(null);
  const [focusAlts, setFocusAlts] = useState<string[]>([]);
  const [focusIndex, setFocusIndex] = useState(0);
  const showDoc = useCallback(async (id: string, pageNo: number | null, quote: string | null = null, index = 0, alts: string[] = []) => {
    setPickedDoc(id);
    setPage(pageNo ?? 1);
    setFocusQuote(quote);
    setFocusAlts(alts);
    setFocusIndex(index);
    if (!source || id === source.id) { setOther(null); return; }
    try {
      const r = await fetch(`/api/v1/documents/${id}/raw`);
      const type = r.headers.get('content-type') ?? '';
      if (r.ok && /^text\//.test(type)) setOther({ id, content: await r.text(), rawUrl: null });
      else setOther({ id, content: null, rawUrl: `/api/v1/documents/${id}/raw`, pdf: /pdf/i.test(type) });
    } catch { setOther({ id, content: null, rawUrl: `/api/v1/documents/${id}/raw`, pdf: true }); }
  }, [source]);

  /** Jump the source to a citation: PDF → page; text → highlighted passage. */
  const jump = useCallback(
    (i: number) => {
      if (!d) return;
      const c = d.citations[i];
      setActiveCite(i);
      if (source && c.documentId !== source.id) { void showDoc(c.documentId, c.locator?.page ?? null); return; }
      setPickedDoc(source?.id ?? null);
      setOther(null);
      if (source?.rawUrl) {
        setPage(c.locator?.page ?? 1);
        return;
      }
      const pre = preRef.current;
      if (!pre) return;
      const marks = Array.from(pre.querySelectorAll('mark')) as HTMLElement[];
      marks.forEach((m) => m.classList.remove('on'));
      const target = marks.find((m) => m.dataset.cite === String(i)) ?? marks[0];
      if (target) {
        target.classList.add('on');
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    },
    [d, source, showDoc]
  );

  // Highlighted text source: wrap each citation's quote/section in <mark data-cite>.
  const highlighted = useMemo(() => {
    if (!d || !source?.content) return null;
    const content = source.content;
    const spans: Array<{ start: number; end: number; cite: number }> = [];
    const locs: Array<{ cite: number; text: string }> = [];
    const primary = d.sourceLocator;
    if (primary?.quote) locs.push({ cite: -1, text: primary.quote });
    else if (primary?.section) locs.push({ cite: -1, text: primary.section });
    d.citations.forEach((c, i) => {
      if (c.documentId !== source.id) return;
      if (c.locator?.quote) locs.push({ cite: i, text: c.locator.quote });
      else if (c.locator?.section) locs.push({ cite: i, text: c.locator.section });
    });
    const lower = content.toLowerCase();
    for (const l of locs) {
      const needle = l.text.toLowerCase().slice(0, 120);
      const at = lower.indexOf(needle);
      if (at >= 0 && !spans.some((s) => at < s.end && at + needle.length > s.start)) spans.push({ start: at, end: at + needle.length, cite: l.cite });
    }
    spans.sort((a, b) => a.start - b.start);
    const parts: Array<string | { text: string; cite: number }> = [];
    let cur = 0;
    for (const s of spans) {
      parts.push(content.slice(cur, s.start));
      parts.push({ text: content.slice(s.start, s.end), cite: s.cite });
      cur = s.end;
    }
    parts.push(content.slice(cur));
    return parts;
  }, [d, source]);

  // A quoted line: wrap it in a mark and bring it into view, whichever text document is showing.
  const withQuote = useCallback((content: string): Array<string | { text: string; cite: number }> => {
    if (!focusQuote) return [content];
    const needle = focusQuote.toLowerCase().slice(0, 100);
    const lower = content.toLowerCase();
    let at = -1;
    for (let k = 0; k <= focusIndex; k++) { at = lower.indexOf(needle, at + 1); if (at < 0) break; }
    if (at < 0) at = lower.indexOf(needle);
    if (at < 0) return [content];
    const len = Math.min(focusQuote.length, 100);
    return [content.slice(0, at), { text: content.slice(at, at + len), cite: -2 }, content.slice(at + len)];
  }, [focusQuote, focusIndex]);
  useEffect(() => {
    if (!focusQuote) return;
    const t = setTimeout(() => { const el = document.querySelector('.dp-srcbody mark.on') as HTMLElement | null; el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60);
    return () => clearTimeout(t);
  }, [focusQuote, focusIndex, other, source]);

  // On load: auto-scroll to the primary locator (page for PDFs, first mark for text).
  useEffect(() => {
    if (!d || !source) return;
    if (source.rawUrl) setPage(d.sourceLocator?.page ?? 1);
    else {
      const t = setTimeout(() => {
        const first = preRef.current?.querySelector('mark') as HTMLElement | null;
        first?.classList.add('on');
        first?.scrollIntoView({ block: 'center' });
      }, 50);
      return () => clearTimeout(t);
    }
  }, [d, source]);

  // Escalating names the colleague it goes to (someone who can open the case): it lands on their Tasks list.
  const [escalateTo, setEscalateTo] = useState('');
  const [people, setPeople] = useState<Array<{ id: string; name: string; title: string | null }> | null>(null);
  useEffect(() => {
    if (choice !== 'escalate' || people || !d) return;
    api<{ people: Array<{ id: string; name: string; title: string | null }> }>(`/matters/${d.matterId}/escalate-to`).then((r) => setPeople(r.people)).catch(() => setPeople([]));
  }, [choice, people, d]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadDocs = () => { if (!caseDocs && d) void api<{ documents: CaseDoc[] }>(`/matters/${d.matterId}/documents`).then((r) => setCaseDocs(r.documents.filter((x) => !x.superseded_at && !NOT_ATTACHABLE.has(x.doc_type ?? '')))).catch(() => setCaseDocs([])); };
  /** What Approve sends besides the words: the files chosen, and (Open In Outlook) a draft there instead of a send. */
  const howFor = (k: string, outlook: string | null) => ({ ...(attachFor[k]?.length ? { attach: attachFor[k] } : {}), ...(outlook === k ? { outlook: true } : {}) });
  const openInOutlook = (k: string) => {
    // The tab opens at the click (a browser only allows that), then goes to the draft once the task is approved.
    const tab = window.open('about:blank', '_blank');
    const since = new Date(Date.now() - 2000).toISOString();
    void resolve('approve', k).then((okay) => {
      if (!tab) return;
      if (okay) tab.location.href = `/api/v1/decisions/${eventId}/outlook?since=${encodeURIComponent(since)}`;
      else tab.close();
    });
  };
  const resolve = async (option: string, outlook: string | null = null): Promise<boolean> => {
    if (!d) return false;
    setBusy(true);
    setErr(null);
    try {
      const engagement: Engagement = { scrolledSource: scrolled, dwellMs: dwell };
      // Asking the client for more: the email they get, as written here, and the review resolved as asking.
      if (option === 'request_further' && asksClient(d.kind)) {
        await api(`/decisions/${eventId}/ask-client`, { method: 'POST', body: JSON.stringify({ subject: ask?.subject ?? '', body: ask?.body ?? '', engagement }) });
        window.dispatchEvent(new Event('conveyi:counts'));
        onResolved?.();
        void load().catch(() => {});
        return true;
      }
      const selection = detail?.noteActions && option === 'approve' ? [...(picked ?? [])] : null;
      await api(`/decisions/${eventId}/resolve`, { method: 'POST', body: JSON.stringify({ option, note: note.trim() || null, verification: isBank && option === 'verify' ? { method, reference: reference || null, cop: cop || null } : null, engagement, selection, warnings: option === 'approve' && warnings.length ? warnings.map((c) => ({ text: c.text, answer: (answers[c.text] ?? '').trim() })) : null, edited: option === 'approve' ? (detail?.noteActions?.messages?.length ? { messages: detail.noteActions.messages.filter((m) => (drafts[m.id] && (drafts[m.id].subject.trim() !== m.subject || drafts[m.id].body.trim() !== m.body.trim())) || (fileHow[m.id] && (fileHow[m.id].asAttachments !== !!m.asAttachments || fileHow[m.id].alwaysAttach)) || Object.keys(howFor(m.id, outlook)).length > 0).map((m) => ({ id: m.id, subject: drafts[m.id]?.subject.trim() || null, body: drafts[m.id]?.body.trim() || null, ...(fileHow[m.id] ? { asAttachments: fileHow[m.id].asAttachments, alwaysAttach: fileHow[m.id].asAttachments && fileHow[m.id].alwaysAttach } : {}), ...howFor(m.id, outlook) })) } : (() => { const c = editedCopy(); const h = howFor('msg', outlook); return c || Object.keys(h).length ? { ...(c ?? {}), ...h } : null; })()) : null, escalateTo: option === 'escalate' ? escalateTo || null : null }) });
      setEditing(false);
      setDone(option);
      // The list moves on at once; the panel's own refresh happens behind it.
      onResolved?.();
      window.dispatchEvent(new Event('conveyi:counts'));
      void load().catch(() => {});
      return true;
    } catch (e: unknown) {
      // Already dealt with (another tab, a double click): nothing is wrong, the item just goes.
      if ((e as { status?: number }).status === 409) { onResolved?.(); window.dispatchEvent(new Event('conveyi:counts')); return false; }
      setErr(e instanceof Error ? e.message : 'Could not record the decision.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!countdown) return;
    const t = setTimeout(() => { const o = countdown; setCountdown(null); void resolve(o); }, COUNTDOWN_MS);
    return () => clearTimeout(t);
  }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!detail || !d) {
    return (
      <div className="eg" style={{ padding: 24 }}>
        <style>{ENGINE_CSS + CSS}</style>
        {err ? <div className="eg-err">{err}</div> : <div className="eg-sub">Loading…</div>}
      </div>
    );
  }
  const who = (id: string | null | undefined) => (id ? detail.people[id] ?? (id === 'system' ? 'engine' : id === 'ai' ? 'AI' : id.slice(0, 8)) : '—');
  const res = detail.resolution;
  const pdfSrc = source?.rawUrl ? `${source.rawUrl}#page=${page ?? 1}&view=FitH` : null;

  const ctx = detail.context;
  const checklist: NonNullable<NonNullable<typeof ctx>['checklist']> = ctx?.checklist ?? (ctx?.checks ?? []).map((text) => ({ text, status: 'open' as const, evidence: [] }));
  const lead = ctx?.headline ?? parsed.intro[0] ?? '';
  const docLabel = (id: string): string => (source && id === source.id ? source.fileName ?? 'Source' : d.citations.find((c) => c.documentId === id)?.label.replace(/^[A-Z0-9_]+ — /, '') ?? checklist.flatMap((c) => c.evidence).find((e) => e.documentId === id)?.text.split(' · ')[0] ?? 'Document');
  const docIds = Array.from(new Set([...(source ? [source.id] : []), ...d.citations.map((c) => c.documentId), ...checklist.flatMap((c) => c.evidence.map((e) => e.documentId)).filter((x): x is string => !!x)]));
  const showing = pickedDoc ?? source?.id ?? null;
  const shownOther = other && other.id === showing ? other : null;
  const shownPdf = shownOther ? shownOther.rawUrl : pdfSrc;
  const shownPdfSrc = shownOther?.rawUrl ? `${shownOther.rawUrl}#page=${page ?? 1}&view=FitH` : pdfSrc;
  const warnings = d.kind === 'note_actions' ? [] : checklist.filter((c) => c.status === 'flag');
  const unansweredCount = warnings.filter((c) => (answers[c.text] ?? '').trim().length < MIN_ANSWER).length;
  // A proposal is its message: no file cards, no narrative, no summary text under it.
  const isProposal = d?.kind === 'proposal';
  const narrative = isProposal ? [] : ctx?.narrative ?? [];
  const files = isProposal ? [] : ctx?.files ?? [];
  // A proposal's passes are its file's outbound rules (the message itself is what it is decided on).
  const passed = ctx?.passed ?? [];
  const renderLines = (lines: typeof narrative) => (
    <ul className="dp-narr">
      {lines.map((e, j) => (
        <li key={j} className={`${e.warn ? 'warn' : ''}${/^\s/.test(e.text) ? ' sub' : ''}`}>
          <span>{e.text}</span>
          {e.documentId && (e.quote || e.page || showing !== e.documentId) && evLink(e, e.quote ? 'show' : e.page ? `p.${e.page}` : 'open')}
        </li>
      ))}
    </ul>
  );
  const live = checklist.map((c, i) => ({ c, i })).filter(({ c }) => c.status === 'flag');
  const quiet = checklist.map((c, i) => ({ c, i })).filter(({ c }) => c.status === 'ok');
  const evLink = (e: { text?: string; documentId?: string | null; page?: number | null; quote?: string | null; quoteIndex?: number }, label: string) => e.documentId ? <button type="button" className={showing === e.documentId && !!e.quote && focusQuote === e.quote && focusIndex === (e.quoteIndex ?? 0) ? 'on' : ''} onClick={() => void showDoc(e.documentId!, e.page ?? null, e.quote ?? null, e.quoteIndex ?? 0, e.text ? [e.text.replace(/^[\d.]+\s*/, '').split(/[;:—(]/)[0].trim().split(/\s+/).slice(0, 6).join(' ')] : [])} title={docLabel(e.documentId)}>{label}</button> : null;
  const renderEv = (c: { evidence: Array<{ text: string; documentId?: string | null; page?: number | null; quote?: string | null; warn?: boolean; links?: Array<{ label: string; documentId: string; page?: number | null; quote?: string | null }> }> }) => c.evidence.length > 0 && (
    <ul className="dp-ev">
      {c.evidence.map((e, j) => (
        <li key={j} className={e.warn ? 'warn' : ''}>
          <span>{e.text.trim()}</span>
          {e.links?.length ? <span className="links">{e.links.map((l, k) => <button key={k} type="button" className={showing === l.documentId && focusQuote === (l.quote ?? null) && l.quote ? 'on' : ''} onClick={() => void showDoc(l.documentId, l.page ?? null, l.quote ?? null)} title={docLabel(l.documentId)}>{l.label}</button>)}</span> : null}
          {!e.links?.length && e.documentId && (showing !== e.documentId || e.page || e.quote) && evLink(e, e.quote ? 'show' : e.page ? `p.${e.page}` : 'open')}
        </li>
      ))}
    </ul>
  );

  return (
    <div className={`eg dp${inline ? ' inline' : ''}${d.kind === 'proposal' ? ' solo' : ''}`}>
      <style>{ENGINE_CSS + CSS + PDF_CSS}</style>

      {/* ── The brief: the checks, each with what the file says; the decision pinned underneath ── */}
      <div className="dp-brief">
        <div className="dp-scroll">
          <div className="dp-head" style={inline ? { display: 'none' } : undefined}>
            <div style={{ minWidth: 0 }}>
              <div className="dp-kind">{d.kind === 'note_actions' && noteLines?.title ? noteLines.title : `${KIND_LABEL[d.kind] ?? pretty(d.kind)}${d.subject && !/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(d.subject) ? ` · ${d.subject.replace(/^[a-z_]+:/, '')}` : ''}`}</div>
              <p className="dp-lead">{detail.matter?.propertyAddress ?? d.propertyAddress ?? d.matterRef}</p>
              {ctx?.submitted ? <p className="dp-sub">{ctx.submitted.by}{ctx.submitted.at ? ` · ${fmtWhen(ctx.submitted.at)}` : ''}</p> : lead ? <p className="dp-sub">{lead}</p> : null}
            </div>
            <div className="dp-case" style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
              <CaseAttach api={api} matterId={d.matterId} onChanged={() => void load().catch(() => {})} />
              {detail.shadowed && <span className="eg-chip shadow">shadow</span>}
              <span className={`eg-chip ${d.status === 'pending' ? 'pending' : d.status === 'actioned' ? 'ok' : 'info'}`}>{d.status}</span>
              <a href={`/conveyi/engine/${d.matterId}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>{detail.matter?.matterRef ?? d.matterRef}<ChevronRight size={16} /></a>
            </div>
          </div>

          {inline && ctx?.submitted && <p className="dp-sub" style={{ marginTop: 0 }}>{ctx.submitted.by}{ctx.submitted.at ? ` · ${fmtWhen(ctx.submitted.at)}` : ''}</p>}
          {msg && (
            <div className={`dp-msg${msg.kind !== 'action' && msg.channel === 'none' ? ' warn' : ''}`} aria-label="What would be sent">
              {editableMsg && pending && (
                <button type="button" className="dp-edit" onClick={() => (editing ? setEditing(false) : startEdit())}>{editing ? 'Undo Edits' : 'Edit'}</button>
              )}
              {msg.kind === 'action' ? (
                <>
                  <div className="h">{msg.title}</div>
                  {editing ? <textarea className="dp-ed" rows={Math.min(18, Math.max(6, eBody.split('\n').length + 2))} value={eBody} onChange={(e) => setEBody(e.target.value)} aria-label="Enquiry text" />
                    : msg.lines.map((l, i) => <pre key={i} className="b">{l}</pre>)}
                  {msg.lines.slice(1).length > 0 && editing && msg.lines.slice(1).map((l, i) => <p key={i}>{l}</p>)}
                </>
              ) : (
                <>
                  <div className="h">{msg.kind === 'form' ? 'The proof-of-funds form goes to' : msg.channel === 'whatsapp' ? 'WhatsApp to' : msg.channel === 'draft' ? 'Email drafted in Outlook to' : 'Email to'} {lowerTo(msg.to)}</div>
                  {msg.channel === 'none' && <p className="warn">No email address for {lowerTo(msg.to)} yet. Add it to the case's contacts, then approve.</p>}
                  {editing ? <>
                    <input className="dp-ed s" value={eSubject} onChange={(e) => setESubject(e.target.value)} aria-label="Subject" />
                    <textarea className="dp-ed" rows={Math.min(24, Math.max(8, eBody.split('\n').length + 2))} value={eBody} onChange={(e) => setEBody(e.target.value)} aria-label="Message" />
                  </> : <>
                    <div className="s">{msg.subject}</div>
                    <pre className="b">{msg.body}</pre>
                  </>}
                  {pending && msg.kind === 'message' && msg.channel !== 'none' && (
                    <MailTools chosen={attachFor.msg ?? []} docs={caseDocs} onLoad={loadDocs} disabled={busy}
                      onChange={(ids) => setAttachFor((cur) => ({ ...cur, msg: ids }))}
                      onOutlook={d.options.includes('approve') ? () => openInOutlook('msg') : undefined} />
                  )}
                </>
              )}
            </div>
          )}
          {copy && (
            <div className="dp-msg dp-copy" aria-label="Client Copy">
              <div className="h">Client Copy</div>
              {pending ? <textarea className="dp-ed" rows={Math.min(28, Math.max(10, copyNow.split('\n').length + 2))} value={copyNow} onChange={(e) => { setCountdown(null); setCopyText(e.target.value); }} aria-label="Client Copy" disabled={busy} />
                : <pre className="b">{copy.text}</pre>}
              {gaps.length > 0 && <>
                <p className="warn">{gaps.length} {gaps.length === 1 ? 'Gap' : 'Gaps'} To Fill</p>
                <ul className="gaps">{[...new Set(gaps.map((g) => g.line))].slice(0, 8).map((l, i) => <li key={i}>{l}</li>)}</ul>
              </>}
            </div>
          )}
          {!isProposal && (ctx?.facts?.length ?? 0) > 0 && (
            <p className="dp-facts" aria-label="The case">{ctx!.facts.filter((f) => f.k !== 'Transaction').map((f, i) => <span key={i}><b>{f.k.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}</b> {f.k === 'Open issues' ? openCount(f.v) : f.v}</span>)}</p>
          )}
          {narrative.length > 0 && renderLines(narrative)}
          {files.length > 0 && (
            <div className="dp-files" aria-label="Documents read">
              {files.map((f) => (
                <details key={f.documentId} className={`dp-file${f.warn ? ' warn' : ''}`} open={!!f.warn}>
                  <summary>
                    <span className="name">{source && f.documentId === source.id && source.fileName && f.title !== 'Form responses' ? source.fileName : f.title}</span>
                    <span className="tw">{showing === f.documentId ? 'shown' : <button type="button" style={{ border: 0, background: 'none', padding: 0, font: 'inherit', color: '#5A27E0', cursor: 'pointer' }} onClick={(e) => { e.preventDefault(); void showDoc(f.documentId, null); }}>open</button>}</span>
                    <span className="what">{f.summary}</span>
                  </summary>
                  {(() => { const said = new Set(live.flatMap(({ c }) => c.evidence.map((e) => e.text))); const lines = f.lines.filter((l) => !said.has(l.text)); return lines.length > 0 ? renderLines(lines) : null; })()}
                </details>
              ))}
            </div>
          )}
          {checklist.length > 0 || narrative.length > 0 ? (
            <>
              {live.length > 0 && (
                <ul className="dp-checks" aria-label="Checks">
                  {live.map(({ c, i }) => (
                    <li key={i} className={`dp-check ${c.status}${pending && (answers[c.text] ?? '').trim().length >= MIN_ANSWER ? ' answered' : ''}${pending && triedApprove && (answers[c.text] ?? '').trim().length < MIN_ANSWER && c.status !== 'ok' ? ' missing' : ''}`}>
                      <span className="g" aria-label={c.status}>{pending && (answers[c.text] ?? '').trim().length >= MIN_ANSWER ? '✓' : '!'}</span>
                      <span className="t">{c.text}</span>
                      {c.link ? evLink(c.link, 'show') ?? <span /> : <span />}
                      {renderEv(c)}
                      {pending && c.action && <WarningAction action={c.action} onDone={() => { void load().catch(() => {}); window.dispatchEvent(new Event('conveyi:counts')); }} />}
                      {pending && warnings.includes(c) && d.options.includes('approve') && (
                        <span className="ans-w">
                          <input className="ans" value={answers[c.text] ?? ''} minLength={MIN_ANSWER} onChange={(e) => { setCountdown(null); setAnswers((a) => ({ ...a, [c.text]: e.target.value })); }} placeholder="Why it's fine" aria-label={`Why this is fine: ${c.text}`} />
                          {(answers[c.text] ?? '').trim().length < MIN_ANSWER && <span className="ans-n" aria-live="polite">{(answers[c.text] ?? '').trim().length}/{MIN_ANSWER}</span>}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {quiet.length + passed.length > 0 && (
                // Every rule that ran and found nothing, folded away: each opens to what it rests on (the value read, where).
                <details className="dp-passed">
                  <summary>{quiet.length + passed.length} {quiet.length + passed.length === 1 ? 'check' : 'checks'} passed</summary>
                  <div className="dp-pass-list">
                    {[...quiet.map(({ c }) => ({ text: c.text, evidence: c.evidence })), ...passed].map((p, k) => (
                      <details key={k} className="dp-pass">
                        <summary>{p.text}</summary>
                        {p.evidence?.length ? renderEv({ evidence: p.evidence }) : <div className="dp-pass-none">Checked; nothing on the file against it</div>}
                      </details>
                    ))}
                  </div>
                </details>
              )}
            </>
          ) : isProposal || (noteLines && (noteLines.actions.length > 0 || !!noteLines.messages?.length)) ? null : (
            <p className="dp-prose">{[...parsed.intro.slice(1), ...parsed.points.map((p) => `${p.n}. ${p.text}`), ...parsed.rest].join('\n')}</p>
          )}

          {pending && isBank && (
            <div className="dp-lock" style={{ marginTop: 14, background: '#fef2f2', borderColor: '#fecaca', color: '#7f1d1d' }}>
              <strong>Hard stop.</strong> Verify on a channel the sender does not control. A reply on the same channel is not offered.
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                <select className="eg-sel" value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="">How did you verify?</option>
                  {Object.entries(VERIFICATION_METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input className="eg-in" style={{ width: 240 }} placeholder="Check reference (SRA number, Lawyer Checker id, who you spoke to)…" value={reference} onChange={(e) => setReference(e.target.value)} />
                <select className="eg-sel" value={cop} onChange={(e) => setCop(e.target.value)} aria-label="Confirmation of Payee">
                  <option value="">Confirmation Of Payee</option>
                  <option value="match">Match</option>
                  <option value="close_match">Close Match</option>
                  <option value="no_match">No Match</option>
                  <option value="unavailable">Not Available</option>
                </select>
              </div>
            </div>
          )}
          {pending && noteLines && (
            <div className="dp-lines">
              {noteLines.actions.filter((a) => a.effect).map((a) => {
                const on = !!picked?.has(a.id);
                const tag = a.command === 'send_file_copy' ? 'Document Request' : LINE_TAG[a.kind] ?? null;
                return (
                  <label key={a.id} className={`dp-line${on ? ' on' : ''}`}>
                    <input type="checkbox" checked={on} disabled={busy} onChange={(e) => setPicked((prev) => { const next = new Set(prev ?? []); if (e.target.checked) next.add(a.id); else next.delete(a.id); return next; })} />
                    <span style={{ minWidth: 0 }}>{tag && <span className="dp-tag">{tag}</span>}<b>{a.summary}</b><q>{a.quote}</q>
                      {a.changes?.length ? <ul className="dp-changes">{a.changes.map((c, k) => <li key={k}>{c}</li>)}</ul> : <span className="eff">{a.effect}</span>}
                    </span>
                  </label>
                );
              })}

              {(noteLines.messages ?? []).map((m) => {
                const on = !!picked?.has(m.id);
                const dr = drafts[m.id] ?? { subject: m.subject, body: m.body };
                const set = (patch: Partial<{ subject: string; body: string }>) => setDrafts((cur) => ({ ...cur, [m.id]: { ...dr, ...patch } }));
                return (
                  <div key={m.id} className={`dp-reply${on ? ' on' : ''}`}>
                    <label className="dp-reply-h"><input type="checkbox" checked={on} disabled={busy} onChange={(e) => setPicked((prev) => { const next = new Set(prev ?? []); if (e.target.checked) next.add(m.id); else next.delete(m.id); return next; })} />{m.id === 'reply' ? 'Reply' : 'Email'} To {PARTY_TITLE[m.to] ?? m.to}</label>
                    <input className="eg-in" value={dr.subject} onChange={(e) => set({ subject: e.target.value })} disabled={busy || !on} aria-label="Subject" />
                    <textarea className="eg-in" rows={Math.min(16, Math.max(on ? 5 : 3, dr.body.split('\n').length + 1))} value={dr.body} onChange={(e) => set({ body: e.target.value })} disabled={busy || !on} aria-label="Message" />
                    {on && (
                      <MailTools chosen={attachFor[m.id] ?? []} docs={caseDocs} onLoad={loadDocs} disabled={busy}
                        onChange={(ids) => setAttachFor((cur) => ({ ...cur, [m.id]: ids }))}
                        onOutlook={() => openInOutlook(m.id)} />
                    )}
                    {(() => {
                      const files = m.attach?.filter((x) => noteLines.actions.some((a) => picked?.has(a.id) && ((a.command === 'send_file_copy') || (x.what === '' && a.command === 'set_file_delivery'))));
                      if (!files?.length) return null;
                      const how = fileHow[m.id] ?? { asAttachments: !!m.asAttachments, alwaysAttach: false };
                      const set = (patch: Partial<typeof how>) => setFileHow((cur) => ({ ...cur, [m.id]: { ...how, ...patch } }));
                      return (
                        <div className="dp-files">
                          {attachments(files)}
                          <div className="dp-how" role="radiogroup" aria-label="How the files go">
                            <button type="button" role="radio" aria-checked={!how.asAttachments} className={!how.asAttachments ? 'on' : ''} disabled={busy || !on} onClick={() => set({ asAttachments: false, alwaysAttach: false })}><Lock size={16} />Secure Link</button>
                            <button type="button" role="radio" aria-checked={how.asAttachments} className={how.asAttachments ? 'on' : ''} disabled={busy || !on} onClick={() => set({ asAttachments: true })}><Paperclip size={16} />Attachments</button>
                            {how.asAttachments && <label className="dp-always"><input type="checkbox" checked={how.alwaysAttach} disabled={busy || !on} onChange={(e) => set({ alwaysAttach: e.target.checked })} />Always For This Client</label>}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
          {!pending && !detail.shadowed && noteLines && (
            <div className="dp-lines">
              {noteLines.actions.map((a) => {
                const refused = noteLines.refused.find((r) => r.id === a.id);
                const landed = !refused && (noteLines.applied ?? []).includes(a.id);
                return (
                  <div key={a.id} className={`dp-line${refused ? ' refused' : landed ? ' on' : ' info'}`}>
                    <span style={{ minWidth: 0 }}><b>{landed ? 'Recorded' : refused ? 'Refused' : noteLines.messagesSent?.length && !a.effect ? (a.kind === 'question' ? 'Answered In The Reply' : 'Covered In The Reply') : 'Not Recorded'} — {a.summary}</b><q>{a.quote}</q>{refused && <span className="eff">The machine would not take it: {refused.reason}</span>}</span>
                  </div>
                );
              })}
              {(noteLines.messagesSent ?? []).map((m) => (
                <div key={m.id} className="dp-reply on"><span className="dp-reply-h">Sent To {PARTY_TITLE[m.to] ?? m.to}</span><b style={{ fontSize: 13 }}>{m.subject}</b><pre className="dp-reply-b">{m.body}</pre>{attachments(m.attach)}</div>
              ))}
            </div>
          )}
        </div>

        {/* ── The decision, always in reach ── */}
        <div className="dp-actions" aria-label="Actions">
          {err && <div className="eg-err" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'flex-start' }}><span style={{ flex: 1 }}>{err}</span><button type="button" aria-label="Dismiss" onClick={() => setErr(null)} style={{ border: 0, background: 'none', cursor: 'pointer', color: 'inherit', padding: 0, display: 'inline-flex' }}><X size={16} /></button></div>}
          {detail.shadowed && <div className="dp-shadow">Shadow mode ({detail.shadowed === 'matter' ? 'this case' : 'this sub-flow'}): logged for comparison only. <a href={`/conveyi/engine/${d.matterId}/shadow`} style={{ color: '#c7d2fe' }}>Shadow queue →</a></div>}
          {!detail.shadowed && !pending && (
            <div className="dp-out">
              {res ? (
                <>
                  <b>{OPTION_LABEL[res.option ?? ''] ?? pretty(res.option ?? d.resolution ?? d.status)}</b> · {who(res.by)} · {fmtWhen(res.at)}
                  {res.note && <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>Reason: {res.note}</div>}
                  {res.verification && <div style={{ marginTop: 4 }}>Verified via {VERIFICATION_METHOD_LABEL[res.verification.method] ?? res.verification.method}{res.verification.reference ? ` (${res.verification.reference})` : ''}</div>}
                  {detail.escalation && <div style={{ marginTop: 4 }}><a href={`/conveyi/decisions/${detail.escalation.eventId}`}>Escalation raised {fmtWhen(detail.escalation.at)} →</a></div>}
                </>
              ) : (
                <><b>{pretty(d.status)}</b>{d.resolvedBy ? ` by ${who(d.resolvedBy)} · ${fmtWhen(d.resolvedAt)}` : ''}</>
              )}
              {done && <div style={{ marginTop: 6, display: 'flex', gap: 14 }}><a href={`${paths.matter(d.matterId)}?tab=timeline`} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>Back To The Case<ChevronRight size={16} /></a><a href={paths.tasks} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>Tasks<ChevronRight size={16} /></a></div>}
            </div>
          )}
          {pending && (
            <>
              {choice && needsReason(choice) && (
                <div>
                  <label style={{ fontSize: 12.5, fontWeight: 700 }}>Reason for “{optionLabel(choice)}”</label>
                  <textarea className="eg-ta" rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked, and why this is the right call…" />
                </div>
              )}
              {choice === 'request_further' && asksClient(d.kind) && (
                <div className="dp-ask">
                  <div className="h">Email to {ask?.to ?? 'the client'}</div>
                  {!ask ? <div className="dp-gate">Writing the email…</div> : <>
                    <input className="dp-ed s" value={ask.subject} onChange={(e) => { setCountdown(null); setAsk({ ...ask, subject: e.target.value }); }} aria-label="Subject" />
                    <textarea className="dp-ed" rows={8} autoFocus value={ask.body} onChange={(e) => { setCountdown(null); setAsk({ ...ask, body: e.target.value }); }} aria-label="Email to the client" />
                  </>}
                </div>
              )}
              {choice === 'escalate' && (
                <div>
                  <label style={{ fontSize: 12.5, fontWeight: 700 }}>Escalate To</label>
                  <select className="eg-sel" style={{ display: 'block', minWidth: 260, marginTop: 4 }} value={escalateTo} onChange={(e) => setEscalateTo(e.target.value)}>
                    <option value="">{people === null ? 'Loading…' : people.length ? 'Choose who…' : 'Nobody else can open this case'}</option>
                    {(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.title ? ` · ${p.title}` : ''}</option>)}
                  </select>
                </div>
              )}
              {choice && !needsReason(choice) && <textarea className="eg-ta" rows={1} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the record…" />}
              <div className="dp-opts">
                {d.options.map((o) => {
                  const blocked = busy || !engaged || (isBank && o === 'verify' && !method) || (!!noteLines && o === 'approve' && !picked?.size && noteLines.actions.some((a) => a.effect)) || (!!noteLines?.messages?.length && o === 'approve' && noteLines.messages.some((m) => picked?.has(m.id) && !(drafts[m.id]?.body ?? m.body).trim()));
                  const ready = !(needsReason(o) && !note.trim()) && !(o === 'escalate' && !escalateTo) && !(o === 'approve' && unansweredCount > 0) && !(o === 'request_further' && asksClient(d.kind) && !(ask?.body.trim() && !/•\s*$/m.test(ask.body)));
                  const counting = countdown === o;
                  return (
                    <button
                      key={o}
                      className={`dp-btn${o === 'approve' || o === 'verify' ? ' primary' : ''}${choice === o ? ' on' : ''}${counting ? ' counting' : ''}`}
                      disabled={blocked || (!!countdown && !counting)}
                      title={!engaged ? 'Read the source first' : isBank && o === 'verify' && !method ? 'Choose the verification method first' : noteLines && o === 'approve' && !picked?.size && noteLines.actions.some((a) => a.effect) ? 'Tick at least one line, or reject the reading with a reason' : counting ? 'Click to cancel' : OPTION_HELP[o] ?? ''}
                      onClick={() => {
                        if (counting) { setCountdown(null); return; }
                        setChoice(o);
                        if (o === 'approve' && unansweredCount > 0) setTriedApprove(true);
                        if (o === 'request_further' && asksClient(d.kind) && !ask) void api<{ to: string; subject: string; body: string }>(`/decisions/${eventId}/ask-client`).then(setAsk).catch(() => setAsk({ to: 'the client', subject: '', body: '' }));
                        // A reason or a person is needed first: the first click opens that, the next one counts down.
                        if (ready) setCountdown(o);
                      }}
                    >
                      {busy && choice === o ? <Spin>Recording…</Spin> : counting ? `${DOING[o] ?? optionLabel(o)}… Click To Cancel` : `${optionLabel(o)}${o === 'approve' && openQueries > 0 ? ` (Withdraws ${openQueries} Open ${openQueries === 1 ? 'Query' : 'Queries'})` : ''}`}
                      {counting && <span className="dp-cd" style={{ animationDuration: `${COUNTDOWN_MS}ms` }} aria-hidden />}
                    </button>
                  );
                })}
                {unansweredCount > 0 && <span className="dp-gate" style={{ marginLeft: 'auto' }}>{unansweredCount} to answer before Approve</span>}
              </div>
              {!engaged && <div className="dp-gate">Unlocks once the source has been read.</div>}
            </>
          )}
        </div>
      </div>

      {/* ── The source: one document at a time, picked from what the checks cite ── */}
      {d.kind !== 'proposal' && (
      <section className="dp-src" ref={srcRef} aria-label="Source document">
        {/* An email (with nothing else to pick): its subject line carries the open link and the read gate, so no file name bar. */}
        {!emailShownId(source, showing, shownOther, focusQuote) && (
          <div className="dp-srcbar">
          {docIds.length > 1 ? (
            <select className="dp-pick" value={showing ?? ''} onChange={(e) => void showDoc(e.target.value, null)} aria-label="Document">
              {docIds.map((id) => <option key={id} value={id}>{docLabel(id)}</option>)}
            </select>
          ) : <strong style={{ color: '#0f172a', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{source?.fileName ?? 'Source'}</strong>}
          {showing && <a href={`/api/v1/documents/${showing}/raw`} target="_blank" rel="noopener noreferrer">open ↗</a>}
          {focusQuote && pdfFound === false && <span style={{ color: '#b45309', fontWeight: 700 }}>line not found on this copy (a scan has no text to search)</span>}
          {pending && (
            <span className="dp-gate">
              {engaged ? <span style={{ color: '#15803d', fontWeight: 700 }}><Check size={12} /></span> : <span className="bar"><i style={{ width: `${Math.min(100, (dwell / UI_DWELL_MS) * 100)}%` }} /></span>}
            </span>
          )}
        </div>
        )}
        <div className={`dp-srcbody${shownPdf || emailShownId(source, showing, shownOther, focusQuote) ? ' pdf' : ''}`} onScroll={(e) => { if ((e.currentTarget as HTMLElement).scrollTop > 40) setScrolled(true); }}>
          {emailShownId(source, showing, shownOther, focusQuote) ? <EmailThread key={showing} matterId={d.matterId} documentId={emailShownId(source, showing, shownOther, focusQuote)!} onRead={() => setScrolled(true)} extra={<>{docIds.length > 1 && <select className="dp-pick" style={{ width: 150, flex: 'none' }} value={showing ?? ''} onChange={(e) => void showDoc(e.target.value, null)} aria-label="Document">{docIds.map((id) => <option key={id} value={id}>{docLabel(id)}</option>)}</select>}{showing && <a href={`/api/v1/documents/${showing}/raw`} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>Open<ChevronRight size={16} /></a>}{pending && (engaged ? <span style={{ color: '#15803d', display: 'inline-flex' }}><Check size={16} /></span> : <span className="dp-gate"><span className="bar"><i style={{ width: `${Math.min(100, (dwell / UI_DWELL_MS) * 100)}%` }} /></span></span>)}</>} /> : <>
          {!source && <div className="eg-sub">{detail.shadowed ? 'The source is available from the timeline once this case or sub-flow leaves shadow mode.' : 'Loading the source…'}</div>}
          {shownOther && shownOther.content != null && <pre className="dp-pre">{withQuote(shownOther.content).map((p, i) => (typeof p === 'string' ? <span key={i}>{p}</span> : <mark key={i} className="on">{p.text}</mark>))}</pre>}
          {shownOther && shownOther.content == null && shownOther.rawUrl && (shownOther.pdf ? <PdfView key={shownOther.id} url={shownOther.rawUrl} page={page} quote={focusQuote} quotes={focusAlts} quoteIndex={focusIndex} onFound={setPdfFound} /> : <iframe key={shownPdfSrc ?? ''} className="dp-frame" title="Document" src={shownPdfSrc ?? shownOther.rawUrl} />)}
          {!shownOther && pdfSrc && source?.rawUrl && <PdfView key={source.id} url={source.rawUrl} page={page} quote={focusQuote} quotes={focusAlts} quoteIndex={focusIndex} onFound={setPdfFound} />}
          {!shownOther && source && !pdfSrc && source.draftCheck && <CheckedDraft check={source.draftCheck} />}
          {!shownOther && source && !pdfSrc && !source.draftCheck && highlighted && (
            <pre className="dp-pre" ref={preRef}>
              {(focusQuote && source.content ? withQuote(source.content) : highlighted).map((p, i) => (typeof p === 'string' ? <span key={i}>{p}</span> : <mark key={i} className={p.cite === -2 ? 'on' : undefined} data-cite={p.cite}>{p.text}</mark>))}
            </pre>
          )}
          {!shownOther && source && !pdfSrc && !source.draftCheck && !highlighted && (source.webUrl ? <iframe className="dp-frame" title="Source document" src={source.webUrl} /> : <div className="dp-lock">No inline preview is available for this document. Open the file itself.</div>)}
          </>}
        </div>
      </section>
      )}
    </div>
  );
}
