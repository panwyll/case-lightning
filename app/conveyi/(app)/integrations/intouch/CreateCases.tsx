'use client';
/**
 * Create Cases In InTouch: which of the firm's InTouch data markers takes each field of a case opened in CONVEYi
 * (lib/server/integrations/intouch/case-system.ts). Off until the required ones are filled in.
 */
import { useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { BusyButton } from '@/app/shared/engine/BusyButton';
import { CREATE_FIELDS, markersReady, type CreateMarkers } from '@/lib/server/integrations/intouch/create-fields';

/** Under a marker once checked: the value it holds on the case checked, or that InTouch has no such marker. */
function Found({ r }: { r?: { found: boolean; value: string | null } }) {
  if (!r) return null;
  return r.found
    ? <span style={{ fontSize: 12, color: '#15803d' }}>{r.value ? `Found: ${r.value}` : 'Found, empty on this case'}</span>
    : <span style={{ fontSize: 12, color: '#b91c1c' }}>Not found in InTouch</span>;
}

export function CreateCases({ markers, canManage }: { markers: CreateMarkers; canManage: boolean }) {
  const [m, setM] = useState<CreateMarkers>(markers ?? {});
  const [err, setErr] = useState<string | null>(null);
  // What each marker holds on a real InTouch case (create-markers/check): proof a marker is right before a case is made with it.
  const [check, setCheck] = useState<{ matter: string | null; results: Record<string, { found: boolean; value: string | null }> } | null>(null);
  const typed = [...CREATE_FIELDS.map((f) => (m[f.key] as string | undefined)?.trim()), m.template?.marker?.trim()].filter((x): x is string => !!x);
  const on = markersReady(m);
  const set = (k: string, v: string) => setM((x) => ({ ...x, [k]: v }));
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', gap: '6px 14px', alignItems: 'center', maxWidth: 640 }}>
        <span className="eg-sub" style={{ fontWeight: 800 }}>Field</span>
        <span className="eg-sub" style={{ fontWeight: 800 }}>Your InTouch Data Marker</span>
        {CREATE_FIELDS.map((f) => (
          <div key={f.key} style={{ display: 'contents' }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{f.label}{f.required ? ' *' : ''}</span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <input className="eg-in" disabled={!canManage} value={(m[f.key] as string | undefined) ?? ''} onChange={(e) => { set(f.key, e.target.value); setCheck(null); }} placeholder={f.key === 'reference' ? 'e.g. matter.reference' : ''} aria-label={`InTouch data marker for ${f.label}`} spellCheck={false} />
              <Found r={check?.results[((m[f.key] as string | undefined) ?? '').trim()]} />
            </span>
          </div>
        ))}
        <span style={{ fontSize: 13, fontWeight: 600 }}>Workflow Template</span>
        <span style={{ display: 'flex', gap: 6 }}>
          <input className="eg-in" style={{ flex: 1, minWidth: 0 }} disabled={!canManage} value={m.template?.marker ?? ''} onChange={(e) => setM((x) => ({ ...x, template: { marker: e.target.value, value: x.template?.value ?? '' } }))} placeholder="Marker" aria-label="Template data marker" />
          <input className="eg-in" style={{ flex: 1, minWidth: 0 }} disabled={!canManage} value={m.template?.value ?? ''} onChange={(e) => setM((x) => ({ ...x, template: { marker: x.template?.marker ?? '', value: e.target.value } }))} placeholder="Value" aria-label="Template value" />
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
        {canManage && <BusyButton className="eg-btn primary" busyLabel="Saving…" doneLabel="Saved" onClick={async () => {
          try { await api('/integrations/intouch/create-markers', { method: 'POST', body: JSON.stringify({ ...m, template: m.template?.marker?.trim() && m.template?.value?.trim() ? m.template : null }) }); setErr(null); return true; }
          catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not save.'); return false; }
        }}>Save</BusyButton>}
        {canManage && typed.length > 0 && <BusyButton className="eg-btn" busyLabel="Checking…" doneLabel="Checked" onClick={async () => {
          try {
            const r = await api<{ matter: string | null; results: Array<{ marker: string; found: boolean; value: string | null }> }>('/integrations/intouch/create-markers/check', { method: 'POST', body: JSON.stringify({ markers: typed }) });
            setCheck({ matter: r.matter, results: Object.fromEntries(r.results.map((x) => [x.marker, x])) }); setErr(null); return true;
          } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not check.'); return false; }
        }}>Check Against A Case</BusyButton>}
        <span className="eg-sub">{check?.matter ? `Checked on ${check.matter}. ` : ''}{on ? 'On: new cases are created in InTouch' : 'Off until the starred fields are filled in'}</span>
      </div>
      {err && <div className="eg-err" style={{ marginTop: 6 }}>{err}</div>}
    </div>
  );
}
