'use client';
/**
 * Which InTouch task stands for each step (lib/server/integrations/intouch/task-steps.ts). Suggested from the firm's own
 * task names (its choice, else the task whose name reads as the step, else the AI's reading of the names), and used both
 * ways once an admin approves it: a step done in CONVEYi ticks the task off (when task write-back is on), and a task
 * ticked in InTouch tells CONVEYi. Until then, neither.
 */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { BusyButton } from '@/app/shared/engine/BusyButton';

type Step = { key: string; label: string; byName: string | null; ai: string | null };
type Res = { connected: boolean; names: string[]; map: Record<string, string>; approved: { at: string; by: string | null } | null; steps: Step[] };

const SOURCE: Record<string, string> = { chosen: 'Approved', wording: 'Matched By Wording', ai: 'Suggested By AI', none: 'No Match' };

export function TaskMapping({ canManage }: { canManage: boolean }) {
  const [r, setR] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  useEffect(() => { api<Res>('/integrations/intouch/tasks').then(setR).catch((e: unknown) => setErr(e instanceof Error ? e.message : 'Could not read your InTouch tasks.')); }, []);
  // What each row shows: an edit, else the saved choice, else the suggestion.
  const rows = useMemo(() => (r?.steps ?? []).map((s) => {
    const saved = r?.map[s.key];
    const source = saved ? 'chosen' : s.byName ? 'wording' : s.ai ? 'ai' : 'none';
    const value = edits[s.key] ?? saved ?? s.byName ?? s.ai ?? 'none';
    return { ...s, value, source: edits[s.key] ? 'chosen' : source };
  }), [r, edits]);
  if (err && !r) return <div className="eg-err">{err}</div>;
  if (!r) return <div className="eg-sub">Reading your InTouch tasks and suggesting a match for each step…</div>;
  if (!r.names.length) return <div className="eg-sub" style={{ marginTop: 8 }}>Your InTouch task names show here once your cases have come across. Click Sync Now if they have not.</div>;
  const changed = Object.keys(edits).length > 0;
  const approve = async () => {
    try {
      const res = await api<{ approved: { at: string; by: string | null } }>('/integrations/intouch/tasks', { method: 'POST', body: JSON.stringify({ map: Object.fromEntries(rows.map((x) => [x.key, x.value])) }) });
      setR({ ...r, map: Object.fromEntries(rows.map((x) => [x.key, x.value])), approved: res.approved });
      setEdits({}); setErr(null);
      return true;
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not approve the mapping.'); return false; }
  };
  return (
    <div style={{ marginTop: 8 }}>
      <p className="eg-sub" style={{ margin: '0 0 10px' }}>
        {r.approved && !changed
          ? `Approved${r.approved.by ? ` by ${r.approved.by}` : ''} on ${new Date(r.approved.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Used both ways: a step done in CONVEYi ticks its InTouch task off (when Send Task Completions is on), and a task ticked in InTouch tells CONVEYi.`
          : changed && r.approved
            ? 'You have changed the mapping. Approve it again to use the changes.'
            : 'Check each match, then approve. Until you do, CONVEYi neither reads the tasks you tick in InTouch nor ticks any off.'}
      </p>
      <style>{`.tm-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) max-content;gap:6px 14px;align-items:center}.tm-src{font-size:12px;white-space:nowrap}@media (max-width:640px){.tm-grid{grid-template-columns:minmax(0,1fr) minmax(0,1.4fr)}.tm-src{grid-column:2;margin:-4px 0 6px}.tm-gap{display:none}}`}</style>
      <div className="tm-grid">
        <span className="eg-sub" style={{ fontWeight: 800 }}>Step In CONVEYi</span>
        <span className="eg-sub" style={{ fontWeight: 800 }}>Your InTouch Task</span>
        <span className="tm-gap" />
        {rows.map((s) => (
          <div key={s.key} style={{ display: 'contents' }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{s.label}</span>
            <select className="eg-sel" style={{ width: '100%', minWidth: 0 }} disabled={!canManage} value={s.value} onChange={(e) => setEdits({ ...edits, [s.key]: e.target.value })} aria-label={`InTouch task for ${s.label}`}>
              {r.names.map((n) => <option key={n} value={n}>{n}</option>)}
              {s.value !== 'none' && !r.names.includes(s.value) && <option value={s.value}>{s.value}</option>}
              <option value="none">No InTouch Task</option>
            </select>
            <span className="eg-sub tm-src">{SOURCE[s.value === 'none' && s.source !== 'chosen' ? 'none' : s.source]}</span>
          </div>
        ))}
      </div>
      {canManage && (
        <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <BusyButton className="eg-btn primary" busyLabel="Approving…" doneLabel="Approved" disabled={!!r.approved && !changed} onClick={approve}>Approve Mapping</BusyButton>
          {changed && <button type="button" className="eg-btn" onClick={() => setEdits({})}>Undo Changes</button>}
        </div>
      )}
      {err && <div className="eg-err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
