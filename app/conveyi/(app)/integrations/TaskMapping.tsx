'use client';
/**
 * What each of the firm's own tasks in its case system means here (lib/server/integrations/task-map.ts). Its tasks down
 * the side, a step for each: suggested from the words, then by the AI, and used both ways once an admin approves it.
 */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { BusyButton } from '@/app/shared/engine/BusyButton';

type Task = { name: string; step: string | null; source: 'approved' | 'wording' | 'ai' | 'none' | 'new' };
type Res = { connected: boolean; tasks: Task[]; steps: Array<{ key: string; label: string; phase: string }>; approved: { at: string; by: string | null } | null };

const SOURCE: Record<Task['source'], string> = { approved: 'Approved', wording: 'Matched By Wording', ai: 'Suggested By AI', none: 'No Match', new: 'New Task' };

export function TaskMapping({ canManage, label, url }: { canManage: boolean; label: string; url: string }) {
  const [r, setR] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  useEffect(() => { api<Res>(url).then(setR).catch((e: unknown) => setErr(e instanceof Error ? e.message : `Could not read your ${label} tasks.`)); }, [url, label]);
  const rows = useMemo(() => (r?.tasks ?? []).map((t) => ({ ...t, value: edits[t.name] ?? t.step ?? 'none' })), [r, edits]);
  const phases = useMemo(() => [...new Set((r?.steps ?? []).map((s) => s.phase))], [r]);
  if (err && !r) return <div className="eg-err">{err}</div>;
  if (!r) return <div className="eg-sub">Reading your {label} tasks…</div>;
  if (!r.tasks.length) return <div className="eg-sub" style={{ marginTop: 8 }}>Your {label} tasks show here once your cases have come across. Click Sync Now if they have not.</div>;
  const changed = Object.keys(edits).length > 0 || rows.some((x) => x.source === 'new');
  const approve = async () => {
    try {
      const tasks = Object.fromEntries(rows.map((x) => [x.name, x.value]));
      const res = await api<{ approved: { at: string; by: string | null } }>(url, { method: 'POST', body: JSON.stringify({ tasks }) });
      setR({ ...r, tasks: rows.map((x) => ({ name: x.name, step: x.value === 'none' ? null : x.value, source: 'approved' as const })), approved: res.approved });
      setEdits({}); setErr(null);
      return true;
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not approve the mapping.'); return false; }
  };
  return (
    <div style={{ marginTop: 8 }}>
      <p className="eg-sub" style={{ margin: '0 0 10px' }}>
        {r.approved && !changed
          ? `Approved${r.approved.by ? ` by ${r.approved.by}` : ''} on ${new Date(r.approved.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`
          : r.approved ? 'Changed since it was approved. Approve it again to use the changes.' : `Not in use until approved: tasks ticked in ${label} do not show on cases, and none are ticked there.`}
      </p>
      <style>{`.tm-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) max-content;gap:6px 14px;align-items:center}.tm-src{font-size:12px;white-space:nowrap}@media (max-width:640px){.tm-grid{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)}.tm-src{grid-column:2;margin:-4px 0 6px}.tm-gap{display:none}}`}</style>
      <div className="tm-grid">
        <span className="eg-sub" style={{ fontWeight: 800 }}>Your {label} Task</span>
        <span className="eg-sub" style={{ fontWeight: 800 }}>Step In CONVEYi</span>
        <span className="tm-gap" />
        {rows.map((t) => (
          <div key={t.name} style={{ display: 'contents' }}>
            <span style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>{t.name}</span>
            <select className="eg-sel" style={{ width: '100%', minWidth: 0 }} disabled={!canManage} value={t.value} onChange={(e) => setEdits({ ...edits, [t.name]: e.target.value })} aria-label={`Step for ${t.name}`}>
              <option value="none">No Step</option>
              {phases.map((ph) => <optgroup key={ph} label={ph}>{r.steps.filter((s) => s.phase === ph).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</optgroup>)}
            </select>
            <span className="eg-sub tm-src">{edits[t.name] ? 'Changed' : SOURCE[t.source]}</span>
          </div>
        ))}
      </div>
      {canManage && (
        <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <BusyButton className="eg-btn primary" busyLabel="Approving…" doneLabel="Approved" disabled={!!r.approved && !changed} onClick={approve}>Approve Mapping</BusyButton>
          {Object.keys(edits).length > 0 && <button type="button" className="eg-btn" onClick={() => setEdits({})}>Undo Changes</button>}
        </div>
      )}
      {err && <div className="eg-err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
