'use client';
import { useState } from 'react';
import { Paperclip, X } from '@/app/shared/icons';
import { UploadButton } from './BusyButton';
import { uploadCaseFile } from './uploadCaseFile';
import type { Api } from './types';

export const MAIL_TOOLS_CSS = `.dp-mt{display:grid;gap:8px;margin-top:8px}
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
.dp-mt-note{font-size:12px!important}`;

export type CaseDoc = { id: string; file_name: string | null; created_at: string; doc_type?: string | null; superseded_at?: string | null };
/** Our own working records (drafts, proposals, the sandbox's email copies): never something to attach (engine/file-finder.ts INTERNAL). */
export const NOT_ATTACHABLE = new Set(['FILE_NOTE', 'EMAIL', 'ESCALATION_DOSSIER', 'DEADLINE_DOSSIER', 'PROPOSAL', 'BANK_DETAILS_NOTE', 'SANDBOX_EMAIL', 'REPORT_ON_TITLE_DRAFT']);
/**
 * Under an email on a task: files from the case to go with it, and Open In Outlook (the task is approved and the email
 * is put in the fee earner's Outlook Drafts, files and all, to finish and send there). A file only on someone's computer
 * is uploaded here: it is filed on the case and goes with the email.
 */
export function MailTools({ api, matterId, chosen, docs, onLoad, onChange, onOutlook, disabled }: { api: Api; matterId: string; chosen: string[]; docs: CaseDoc[] | null; onLoad: () => void; onChange: (ids: string[]) => void; onOutlook?: () => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  const upload = async (files: File[], progress: (n: number) => void) => {
    setFailed(null);
    const ids: string[] = [];
    try {
      for (const [n, f] of files.entries()) { ids.push((await uploadCaseFile(api, matterId, f)).documentId); progress(n + 1); }
    } catch (e: unknown) { setFailed(e instanceof Error ? e.message : 'The file did not upload.'); }
    if (ids.length) { onChange([...new Set([...chosen, ...ids])]); onLoad(); }
    return ids.length === files.length;
  };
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
          <div className="dp-mt-row"><UploadButton label="Upload From Computer" className="ep-btn" onFiles={upload} /></div>
          {failed && <p role="alert" style={{ color: '#b91c1c' }}>{failed}</p>}
        </div>
      )}
    </div>
  );
}
