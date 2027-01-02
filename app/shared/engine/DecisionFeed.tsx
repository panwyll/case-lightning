'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DecisionCard, DECISION_CSS } from './DecisionCard';
import { settledElsewhere } from './settled';
import { DecisionPanel } from './DecisionPanel';
import { PreviewSend } from './SendPreview';
import { ChevronRight } from '@/app/shared/icons';
import { DoneMark, NewTasks, STEADY_CSS, useSteadyList } from './useSteadyList';
import { DismissButton, dismissTask } from './Dismissed';
import { PILL_CSS, pillGroup } from '@/lib/pills';
import { sendsMessage, KIND_LABEL, pretty, type Api, type DecisionRow , chipLabel , quickApprovable } from './types';

const ROW_CSS = `
.df-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;align-items:center;padding:10px 14px;border:1px solid #e6e8ee;border-radius:12px;background:#fff;margin-bottom:8px}
.df-acts{display:flex;align-items:center;gap:6px}
${PILL_CSS}
.df-row .what{font-size:13.5px;font-weight:600;line-height:1.35;color:#0f172a}
.df-btn{border:1px solid #5A27E0;background:#fff;color:#5A27E0;border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.df-btn:hover{background:#f5f3ff}
.df-btn.go{background:#5A27E0;color:#fff}
.df-btn.on{color:#64748b;border-color:#e2e8f0;padding:6px 8px}
.df-item.open{background:#f8f7ff;box-shadow:inset 3px 0 0 #5A27E0;border-radius:12px;padding:0 0 10px;margin-bottom:10px}
.df-item.open .df-row{margin-bottom:0;border-color:transparent;background:transparent}
.df-open{margin:0 10px 0 13px;border:1px solid #e6e8ee;border-radius:12px;overflow:hidden;background:#fff}
`;

/** "search:CON29" → "CON29"; a bare id → nothing. */
const subjectLabel = (s: string | null | undefined): string => {
  if (!s) return '';
  const tail = s.includes(':') ? s.slice(s.indexOf(':') + 1) : s;
  if (/^(rot|bd|pof|draft)?-?[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(tail)) return '';
  return tail.replace(/\s*\(mock[^)]*\)/i, '').replace(/_/g, ' ');
};

/**
 * The "Spark Notes" feed (component #6): only decision events, oldest first, grouped
 * by matter, filterable by kind. Used by /decisions, the admin matter drawer (scoped
 * to one matter) and the Outlook taskpane (compact).
 */
export function DecisionFeed({ api, matterId, compact = false, limit = 200, onCount, hideWhenEmpty = false, onResolved, onDismissed, reloadKey = 0 }: { api: Api; matterId?: string; compact?: boolean; limit?: number; onCount?: (n: number) => void; hideWhenEmpty?: boolean; onResolved?: () => void; /** Set: each row can be dismissed (restorable from Dismissed). */ onDismissed?: () => void; reloadKey?: number }) {
  const [rows, setRows] = useState<DecisionRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [kind, setKind] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [quickErr, setQuickErr] = useState<{ id: string; text: string } | null>(null);
  // Only the newest load applies: an older, slower one landing after it cannot put things back.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const d = await api<{ decisions: DecisionRow[] }>(`/decisions?limit=${limit}${matterId ? `&matterId=${matterId}` : ''}`);
      if (seq !== loadSeq.current) return;
      setRows(d.decisions);
      setErr(null);
    } catch (e: unknown) {
      if (seq === loadSeq.current) setErr(e instanceof Error ? e.message : 'Could not load decisions.');
    }
  }, [api, matterId, limit]);

  // Nothing moves (docs/spec/ui.md): a task dealt with says so in its place until the person changes the filter or leaves.
  const wanted = useMemo(() => (rows === null ? null : rows.filter((r) => kind === 'all' || r.kind === kind)), [rows, kind]);
  const steady = useSteadyList<DecisionRow>({ fresh: wanted, view: `${matterId ?? ''}|${kind}`, keyOf: (r) => r.eventId, likeOf: (r) => (sendsMessage(r.taskKind ?? r.kind) ? `${r.matterId}:${r.chip ?? chipLabel(r.kind)}` : null), said: (k) => (k === open ? 'Done' : 'Cleared') });
  const settled = () => { onResolved?.(); void load(); };
  const resolved = (eventId: string, word = 'Done') => {
    steady.mark(eventId, word);
    setOpen((o) => (o === eventId ? null : o));
    settled();
  };
  /** Do it: the line says so at once and stays put; a refusal gives the buttons back, with why. */
  const act = async (eventId: string, words: [string, string], run: () => Promise<unknown>): Promise<boolean> => {
    setQuickErr(null);
    steady.mark(eventId, words[0], true);
    try { await run(); }
    catch (e: unknown) {
      if (!settledElsewhere(e)) { steady.unmark(eventId); setQuickErr({ id: eventId, text: e instanceof Error ? e.message : 'It was unsuccessful.' }); return false; }
    }
    steady.mark(eventId, words[1]);
    return true;
  };
  const answer = async (eventId: string, words: [string, string], option: 'approve' | 'reject', to?: string) => {
    const ok = await act(eventId, words, () => api(`/decisions/${eventId}/resolve`, { method: 'POST', body: JSON.stringify({ option, ...(to ? { edited: { to } } : {}) }) }));
    if (ok) settled();
    return ok;
  };

  useEffect(() => {
    void load();
  }, [load, reloadKey]);
  const dismiss = async (d: DecisionRow) => {
    if (await act(d.eventId, ['Deleting…', 'Deleted'], () => dismissTask(api, d.matterId, `decision:${d.eventId}`, d.what ?? KIND_LABEL[d.kind] ?? pretty(d.kind)))) onDismissed?.();
  };

  const live = rows;
  useEffect(() => { if (live) onCount?.(live.length); }, [live, onCount]);
  const kinds = useMemo(() => Array.from(new Set((live ?? []).map((r) => r.kind))), [live]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof steady.rows>();
    for (const r of steady.rows) {
      const k = r.item.matterId;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return [...m.entries()];
  }, [steady.rows]);

  if (hideWhenEmpty && (live === null || live.length === 0) && !steady.rows.length) return null;
  return (
    <div>
      <style>{DECISION_CSS + ROW_CSS + STEADY_CSS}</style>
      <NewTasks n={steady.held} onShow={steady.show} />
      {err && <div className="dc-err">{err}</div>}
      {live === null && !err && <div style={{ color: '#94a3b8', fontSize: 13, padding: 12 }}>Loading…</div>}
      {live && live.length === 0 && !steady.rows.length && <div style={{ color: '#64748b', fontSize: 14, padding: compact ? 12 : 30, textAlign: 'center', border: '1px dashed #e2e8f0', borderRadius: 12 }}>Nothing waiting on you{matterId ? ' for this case' : ''}.</div>}
      {live && live.length > 0 && kinds.length > 1 && !compact && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {['all', ...kinds].map((k) => (
            <button key={k} className="dc-btn" style={{ margin: 0, background: kind === k ? '#0f172a' : '#fff', color: kind === k ? '#fff' : '#0f172a' }} onClick={() => setKind(k)}>
              {k === 'all' ? `All (${live.length})` : `${KIND_LABEL[k] ?? pretty(k)} (${live.filter((r) => r.kind === k).length})`}
            </button>
          ))}
        </div>
      )}
      {groups.map(([mid, list]) => (
        <div key={mid} style={{ marginBottom: compact ? 8 : 18 }}>
          {!matterId && !compact && (
            <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.04em', color: '#64748b', margin: '0 0 6px' }}>
              {list[0].item.matterRef ?? mid}{list[0].item.propertyAddress ? `: ${list[0].item.propertyAddress}` : ''}
            </div>
          )}
          {list.map(({ item: d, gone }) => gone ? (
            <div key={d.eventId} className="df-item st-gone"><div className="df-row">
              <div className="what"><span className={`pill ${pillGroup(d.chip ?? chipLabel(d.kind))}`}>{d.chip ?? chipLabel(d.kind)}</span>{d.what ?? KIND_LABEL[d.kind] ?? pretty(d.kind)}</div>
              <DoneMark gone={gone} />
            </div></div>
          ) : compact ? (
            <DecisionCard key={d.eventId} decision={d} api={api} compact showMatter={!matterId} onResolved={() => resolved(d.eventId)} />
          ) : (
            <div key={d.eventId} className={`df-item${open === d.eventId ? ' open' : ''}`}>
              <div className="df-row">
                <div className="what">{quickErr?.id === d.eventId && <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 500 }}>{quickErr.text}</div>}<span className={`pill ${pillGroup(d.chip ?? chipLabel(d.kind))}`}>{d.chip ?? chipLabel(d.kind)}</span>{d.what ?? `${KIND_LABEL[d.kind] ?? pretty(d.kind)}${subjectLabel(d.subject) ? ` · ${subjectLabel(d.subject)}` : ''}`}</div>
                <span className="df-acts">
                {d.preview && open !== d.eventId ? <PreviewSend api={api} matterId={d.matterId} target={{ decision: d.eventId }} sendLabel="Send" onSend={(to) => answer(d.eventId, ['Sending…', 'Sent'], 'approve', to)} onEdit={() => setOpen(d.eventId)} onDecline={() => answer(d.eventId, ['Declining…', 'Declined'], 'reject')} /> : <>
                {quickApprovable(d.taskKind) && open !== d.eventId && <button type="button" className="df-btn go" onClick={() => void answer(d.eventId, ['Saving…', 'Approved'], 'approve')}>Approve</button>}
                <button type="button" className={`df-btn${open === d.eventId ? ' on' : ''}`} aria-label={open === d.eventId ? 'Collapse' : 'Review'} onClick={() => setOpen(open === d.eventId ? null : d.eventId)}>{open === d.eventId ? null : 'Review '}<ChevronRight size={14} style={{ transform: open === d.eventId ? 'rotate(90deg)' : undefined }} /></button>
                </>}
                {onDismissed && <DismissButton onClick={() => void dismiss(d)} />}
                </span>
              </div>
              {open === d.eventId && (
                <div className="df-open">
                  <DecisionPanel eventId={d.eventId} inline onResolved={() => resolved(d.eventId)} />
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
