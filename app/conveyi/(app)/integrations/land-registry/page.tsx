'use client';
import { useCallback, useEffect, useState } from 'react';
import { Spin } from '@/app/shared/engine/BusyButton';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { fmtWhen } from '@/app/shared/engine/types';
import { ArrowLeft } from '@/app/shared/icons';
import { paths } from '@/lib/paths';

/** The firm's own HM Land Registry sign-in, used for searches and official copies where it has no InfoTrack (docs/land-registry.md). */
interface Status { connection: { status: string; statusDetail: string | null; username: string | null; connectedAt: string | null } | null; ready: boolean; canManage: boolean }
const CSS = `
.lr-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;margin-top:14px;max-width:760px}
.lr-form label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700;color:#475569}
.lr-form input{padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13.5px;font-family:inherit;color:#0f172a;background:#fff}
.lr-acts{grid-column:1 / -1;display:flex;gap:8px}
@media (max-width:700px){.lr-form{grid-template-columns:1fr}}
`;
export default function LandRegistryPage() {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ username: '', password: '' });
  const load = useCallback(async () => {
    try { const r = await api<Status>('/integrations/land-registry/status'); setS(r); setF({ username: r.connection?.username ?? '', password: '' }); } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not read the status.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (path: string, body: unknown) => {
    setBusy(true); setErr(null);
    try { await api(`/integrations/land-registry/${path}`, { method: 'POST', body: JSON.stringify(body) }); } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'That did not work.'); }
    await load(); setBusy(false);
  };
  const c = s?.connection ?? null, connected = c?.status === 'CONNECTED';
  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top"><h1 className="eg-h1">HM Land Registry</h1><a className="eg-btn" href={paths.integrations} style={{ gap: 6 }}><ArrowLeft /> Tools</a></div>
      {err && <div className="eg-err">{err}</div>}
      {!s && !err && <div className="eg-sub">Loading…</div>}
      {s && (
        <div className="eg-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span className={`eg-chip ${connected ? 'ok' : c?.status === 'ERROR' ? 'bad' : 'muted'}`}>{connected ? 'Connected' : c?.status === 'ERROR' ? 'Needs Attention' : s.ready ? 'Not Connected' : 'Not Available Yet'}</span>
            {connected && c?.connectedAt && <span className="eg-sub">Since {fmtWhen(c.connectedAt)}</span>}
            {connected && s.canManage && <button className="eg-btn danger" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => void act('disconnect', {})}>Disconnect</button>}
          </div>
          {!s.ready && <div className="eg-sub" style={{ marginTop: 8 }}>Direct ordering is not available yet. Order through InfoTrack.</div>}
          {c?.status === 'ERROR' && c.statusDetail && !err && <div className="eg-err" style={{ marginTop: 8 }}>{c.statusDetail}</div>}
          {s.ready && s.canManage && !connected && (
            <form className="lr-form" onSubmit={(e) => { e.preventDefault(); void act('connect', f); }}>
              <label>Business Gateway User ID<input required value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" /></label>
              <label>Password<input type="password" placeholder={c?.username ? 'Saved' : ''} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></label>
              <div className="lr-acts"><button className="eg-btn primary" type="submit" disabled={busy || !f.username.trim() || (!f.password && !c?.username)}>{busy ? <Spin>Connecting…</Spin> : 'Connect'}</button></div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
