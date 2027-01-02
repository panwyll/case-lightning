'use client';
import { useEffect, useState } from 'react';
import { BusyButton, Spin } from './BusyButton';
import { CS_CSS } from './CompletionSheet';
import { FilePick } from './FilePick';
import { notForOthers } from '@/lib/server/engine/own-papers';
import { uploadCaseFile } from './uploadCaseFile';
import type { Api, CaseDocument } from './types';

/** A letter a step sends (lib/server/engine/letters.ts): drafted from the case, finished and sent here, with what goes with it. */
interface Need { label: string; role: string; files: Array<{ id: string; fileName: string }>; required: boolean }
interface Draft { step: string; toLabel: string; subject: string; body: string; send: string; needs: Need[]; questions?: Array<{ id: string; text: string }>; cannot: string | null }

export function LetterForm({ api, matterId, step, docs, busy, onSend, other }: { api: Api; matterId: string; step: string; docs: CaseDocument[] | null; busy: boolean; onSend: (body: Record<string, unknown>) => Promise<boolean | void>; /** Sent some other way. */ other?: React.ReactNode }) {
  const [d, setD] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    api<Draft>(`/matters/${matterId}/engine/draft?kind=letter&step=${step}`).then((r) => { if (!live) return; setD(r); setFiles(r.needs.map((n) => n.files[0]?.id ?? '')); }).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : 'Could not draft the letter.'));
    return () => { live = false; };
  }, [api, matterId, step]);
  if (err && !d) return <><div className="ep-err">{err}</div>{other}</>;
  if (!d) return <Spin>Loading…</Spin>;
  const short = d.needs.filter((n, i) => n.required && !files[i]).map((n) => n.label);
  const replied = !d.questions || d.questions.some((q) => answers[q.id]?.trim());
  return (
    <div className="cs">
      <style>{CS_CSS}</style>
      <div className="cs-form">
        <div className="cs-row"><span className="cs-k">To</span><span className="cs-v">{d.toLabel}</span></div>
        <label className="cs-row"><span className="cs-k">Subject</span><span className="cs-v"><input className="ep-input wide" value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} /></span></label>
        {d.questions?.map((q, i) => (
          <label key={q.id} className="cs-row top"><span className="cs-k">Enquiry {i + 1}</span><span className="cs-v"><span style={{ display: 'block', fontSize: 13.5, margin: '5px 0 6px' }}>{q.text}</span><textarea className="ep-input wide" rows={2} aria-label={`Reply to enquiry ${i + 1}`} placeholder="Reply" value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} /></span></label>
        ))}
        <label className="cs-row top"><span className="cs-k">Letter</span><span className="cs-v"><textarea className="ep-input wide" rows={d.questions ? 6 : 14} value={d.questions ? d.body.replace('{answers}', '[Replies]') : d.body} onChange={(e) => setD({ ...d, body: d.questions ? e.target.value.replace('[Replies]', '{answers}') : e.target.value })} /></span></label>
        {d.needs.map((n, i) => (
          <div key={n.role} className={`cs-row top${n.required && !files[i] ? ' missing' : ''}`}><span className="cs-k">{n.label}</span><span className="cs-v">
            <FilePick docs={docs ? docs.filter((x) => !notForOthers(x.docType)) : docs} value={files[i] ?? ''} onChange={(id) => setFiles(files.map((f, j) => (j === i ? id : f)))} fits={(x) => (x.docType ?? '').toLowerCase() === n.role.toLowerCase() || n.files.some((f) => f.id === x.id)}
              upload={async (file) => { const r = await uploadCaseFile<{ documentId: string }>(api, matterId, file, { role: 'evidence', docType: n.role }); return { id: r.documentId, fileName: file.name, docType: n.role, webUrl: null, createdAt: new Date().toISOString() }; }} />
          </span></div>
        ))}
        {(d.cannot || err) && <div className="cs-err" role="status">{d.cannot ?? err}</div>}
        <div className="cs-a">
          <BusyButton className="ep-btn primary" disabled={busy || !!d.cannot || short.length > 0 || !replied || !d.subject.trim() || !d.body.trim()} busyLabel="Sending…" doneLabel="Sent" onClick={async () => onSend({ type: 'send_letter', step: d.step, subject: d.subject, body: d.body, attach: files.filter(Boolean), answers })}>{d.send}</BusyButton>
          {other}
          {short.length > 0 && <span className="cs-err" role="status">Attach {short.join(', ')}</span>}
          {!replied && <span className="cs-err" role="status">Enter a reply</span>}
        </div>
      </div>
    </div>
  );
}
