'use client';
/**
 * A template checked against the outbound rules (docs/document-rules/outbound.md §0.3), shared by Email Templates and
 * Doc Packs: the failing rules first (each with why and the line that broke it, and, unless it is locked, a choice to
 * turn it off for this template with a reason), the passes folded away, and the rules already turned off with who,
 * when and Turn Back On.
 */
import { AlertTriangle, CheckCircle, Lock } from '@/app/shared/icons';
import { BusyButton } from '@/app/shared/engine/BusyButton';

export interface ScanProblem { ruleId: string; title: string; why: string; problem: string; line: string | null; locked: boolean }
export interface Scan { kind: string | null; kindLabel: string | null; problems: ScanProblem[]; passed: Array<{ ruleId: string; title: string }> }
export interface StoredOff { ruleId: string; title: string; reason: string; by: string | null; at: string }
export type Choices = Record<string, { off: boolean; reason: string }>;

/** The rules the person is turning off now: ticked, with a reason, not already off. */
export const rulesOffFrom = (scan: Scan | null, choices: Choices, stored: StoredOff[]) =>
  (scan?.problems ?? []).filter((p) => !p.locked && !stored.some((s) => s.ruleId === p.ruleId) && choices[p.ruleId]?.off).map((p) => ({ ruleId: p.ruleId, reason: choices[p.ruleId].reason.trim() }));

/** Every failing rule is fixed, already off, or ticked off with a reason of 10 characters or more; none is locked. */
export const scanAllowsSave = (scan: Scan | null, choices: Choices, stored: StoredOff[]) =>
  !scan || scan.problems.every((p) => !p.locked && (stored.some((s) => s.ruleId === p.ruleId) || (choices[p.ruleId]?.off && choices[p.ruleId].reason.trim().length >= 10)));

const when = (at: string) => { const d = new Date(at.replace(' ', 'T')); return Number.isNaN(d.getTime()) ? at : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

export function RuleCheck({ scan, stale, choices, setChoices, stored, turnedBackOn, onTurnBackOn }: {
  scan: Scan | null;
  /** The words changed since the check: the results are for the earlier words. */
  stale: boolean;
  choices: Choices;
  setChoices: (c: Choices) => void;
  stored: StoredOff[];
  turnedBackOn: string[];
  onTurnBackOn: (ruleId: string) => Promise<boolean>;
}) {
  if (!scan && !stored.length && !turnedBackOn.length) return null;
  const failing = scan?.problems ?? [];
  const passed = scan?.passed ?? [];
  const set = (id: string, patch: Partial<{ off: boolean; reason: string }>) => setChoices({ ...choices, [id]: { ...(choices[id] ?? { off: false, reason: '' }), ...patch } });
  return (
    <div style={{ ...card, opacity: stale ? 0.6 : 1 }} aria-label="Rules">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: failing.length || passed.length || stored.length ? 8 : 0 }}>
        <strong style={{ fontSize: 13.5 }}>Rules{scan?.kindLabel ? ` · ${scan.kindLabel}` : ''}</strong>
        {scan && !failing.length && <span style={{ ...chip, background: '#dcfce7', color: '#166534' }}><CheckCircle size={16} />All Rules Pass</span>}
        {scan && failing.length > 0 && <span style={{ ...chip, background: '#fee2e2', color: '#b91c1c' }}><AlertTriangle size={16} />{failing.length} Failing</span>}
        {stale && <span style={{ ...chip, background: '#f1f5f9', color: '#475569' }}>Changed Since The Check</span>}
      </div>

      {turnedBackOn.length > 0 && (
        <div style={{ fontSize: 12.5, color: '#166534', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '6px 10px', marginBottom: 8 }}>
          Turned back on, it passes now: {turnedBackOn.map((id) => stored.find((s) => s.ruleId === id)?.title ?? passed.find((p) => p.ruleId === id)?.title ?? id).join('; ')}
        </div>
      )}

      {failing.map((p) => {
        const isOff = stored.some((s) => s.ruleId === p.ruleId);
        const c = choices[p.ruleId] ?? { off: false, reason: '' };
        return (
          <div key={p.ruleId} style={{ border: `1px solid ${isOff ? '#e2e8f0' : '#fecaca'}`, background: isOff ? '#f8fafc' : '#fef2f2', borderRadius: 10, padding: '8px 10px', marginBottom: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ color: isOff ? '#64748b' : '#b91c1c', display: 'flex' }}>{p.locked ? <Lock size={16} /> : <AlertTriangle size={16} />}</span>
              <strong style={{ fontSize: 13, color: isOff ? '#334155' : '#991b1b', flex: 1, minWidth: 200 }}>{p.title}</strong>
              {p.locked && <span style={{ ...chip, background: '#fff', color: '#991b1b', border: '1px solid #fecaca' }}>Cannot Be Turned Off</span>}
              {isOff && <span style={{ ...chip, background: '#fff', color: '#475569', border: '1px solid #e2e8f0' }}>Turned Off</span>}
            </div>
            <div style={{ fontSize: 12.5, color: '#7f1d1d', marginTop: 4 }}>{p.problem}</div>
            {p.line && <div style={{ fontSize: 12, fontFamily: 'ui-monospace, monospace', color: '#334155', background: '#fff', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 8px', marginTop: 5, whiteSpace: 'pre-wrap' }}>{p.line}</div>}
            {p.why && <div style={{ fontSize: 12, color: '#64748b', marginTop: 5 }}><b style={k}>Why</b>{p.why}</div>}
            {!p.locked && !isOff && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                  <input type="checkbox" checked={c.off} onChange={(e) => set(p.ruleId, { off: e.target.checked })} style={{ width: 16, height: 16 }} />
                  Turn Off For This Template
                </label>
                {c.off && <input value={c.reason} onChange={(e) => set(p.ruleId, { reason: e.target.value })} placeholder="Reason (at least 10 characters)" aria-label={`Reason for turning off ${p.title}`} maxLength={1000} style={{ ...input, flex: 1, minWidth: 220, borderColor: c.reason.trim().length >= 10 ? '#d0d5dd' : '#fca5a5' }} />}
              </div>
            )}
          </div>
        );
      })}

      {passed.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary style={{ fontSize: 12.5, fontWeight: 700, color: '#166534', cursor: 'pointer' }}>{passed.length} {passed.length === 1 ? 'Rule' : 'Rules'} Passed</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: '#475569' }}>{passed.map((p) => <li key={p.ruleId}>{p.title}</li>)}</ul>
        </details>
      )}

      {stored.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ ...k, display: 'block', marginBottom: 4 }}>Turned Off For This Template</div>
          {stored.map((s) => (
            <div key={s.ruleId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid #f1f5f9', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>{s.title}</div>
                <div style={{ fontSize: 12, color: '#475569' }}>{s.reason}</div>
                <div style={{ fontSize: 11.5, color: '#94a3b8' }}>{s.by ?? 'Someone'} · {when(s.at)}</div>
              </div>
              <BusyButton className="" style={btn} busyLabel="Turning On…" doneLabel="Turned On" onClick={() => onTurnBackOn(s.ruleId)}>Turn Back On</BusyButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e8eaf0', borderRadius: 12, padding: 12 };
const chip: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, borderRadius: 999, padding: '2px 8px' };
const k: React.CSSProperties = { color: '#94a3b8', fontSize: 11, letterSpacing: '.05em', textTransform: 'uppercase', marginRight: 6, fontWeight: 700 };
const btn: React.CSSProperties = { fontSize: 12.5, fontWeight: 600, padding: '6px 12px', borderRadius: 8, border: '1px solid #d0d5dd', background: '#fff', color: '#334155', cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
const input: React.CSSProperties = { boxSizing: 'border-box', fontSize: 12.5, padding: '6px 9px', borderRadius: 8, border: '1px solid #d0d5dd', background: '#fff', color: '#0f172a' };
