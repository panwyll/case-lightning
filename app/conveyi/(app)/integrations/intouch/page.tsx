'use client';
import { Spin } from '@/app/shared/engine/BusyButton';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { fmtWhen } from '@/app/shared/engine/types';
import { ArrowLeft, Check } from '@/app/shared/icons';
import { TaskMapping } from './TaskMapping';
import { CreateCases } from './CreateCases';
import { paths } from '@/lib/paths';

/**
 * InTouch: how to connect it, connection status, what it has brought in, and the one switch that matters:
 * whether the engine pushes milestones to the client's portal. Reading from InTouch is
 * harmless; writing to something a client sees is not, so it is off until an admin
 * turns it on deliberately.
 */
interface Status {
  configured: boolean;
  canManage: boolean;
  credentials: { source: 'firm' | 'deployment'; apiBaseUrl: string; hasApiToken: boolean } | null;
  connection: {
    status: string;
    statusDetail: string | null;
    accountName: string | null;
    accountId: string | null;
    webhookUrl: string | null;
    lastSyncAt: string | null;
    lastSyncDetail: { cases: number; created: number; parties: number; documents: number; milestones: number; documentsOut?: number; notesOut?: number; skipped: number; errors: string[] } | null;
    connectedAt: string | null;
    milestonesEnabled: boolean;
    documentsWriteback?: boolean;
    emailsWriteback?: boolean;
    createMarkers?: Record<string, unknown>;
    tasksWriteback?: boolean;
    notesWriteback?: boolean;
  } | null;
  counts: { cases: number; documents: number; milestones: number };
}

const CSS = `
.it-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;margin-top:14px;max-width:760px}
.it-form label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700;color:#475569}
.it-form input{padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13.5px;font-family:inherit;color:#0f172a;background:#fff}
.it-form input:focus{outline:2px solid #c4b5fd;border-color:#8b5cf6}
.it-form .wide{grid-column:1 / -1}
.it-acts{grid-column:1 / -1;display:flex;gap:8px}
.it-hook{display:flex;gap:8px;align-items:center;margin-top:6px;max-width:760px}
.it-hook input{flex:1;min-width:0;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#0f172a;background:#f8fafc}
@media (max-width:700px){.it-form{grid-template-columns:1fr}}
.it-how{margin-top:12px;max-width:760px;font-size:13.5px;line-height:1.55;color:#0f172a}
.it-how ol{margin:10px 0 12px;padding-left:22px;display:grid;gap:6px;list-style:decimal}
.it-how li{display:list-item;list-style:decimal}
.it-how li::marker{font-weight:700;color:#475569}
.it-plan{margin:0;padding:10px 12px;border:1px solid #fde68a;background:#fffbeb;border-radius:8px}
`;

interface Form { apiBaseUrl: string; apiToken: string }

/** The firm's InTouch API address and the API key it generated in InTouch. A saved key stays unless retyped. */
function ConnectForm({ s, busy, onConnect }: { s: Status; busy: boolean; onConnect: (f: Form) => void }) {
  const cr = s.credentials;
  const [f, setF] = useState<Form>({ apiBaseUrl: cr?.apiBaseUrl ?? 'https://go.intouchapp.co.uk', apiToken: '' });
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ready = !!f.apiBaseUrl.trim() && (!!f.apiToken.trim() || !!cr?.hasApiToken);
  return (
    <form className="it-form" onSubmit={(e) => { e.preventDefault(); if (ready) onConnect(f); }}>
      <label>API Address<input id="it-api" type="url" required placeholder="https://" value={f.apiBaseUrl} onChange={set('apiBaseUrl')} autoComplete="off" /></label>
      <label>API Key<input id="it-api-token" type="password" placeholder={cr?.hasApiToken ? 'Saved' : ''} value={f.apiToken} onChange={set('apiToken')} autoComplete="new-password" /></label>
      <div className="it-acts"><button className="eg-btn primary" type="submit" disabled={busy || !ready}>{busy ? <Spin>Connecting…</Spin> : 'Connect'}</button></div>
    </form>
  );
}

/** The URL the admin pastes into InTouch, which has no API to register it. */
function WebhookUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the field is selectable; copying by hand still works */
    }
  };
  return (
    <div style={{ marginTop: 12 }}>
      <label htmlFor="it-webhook" style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>Webhook URL</label>
      <div className="it-hook">
        <input id="it-webhook" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        <button className="eg-btn" type="button" onClick={copy}>{copied ? <><Check /> Copied</> : 'Copy'}</button>
      </div>
      <div className="eg-sub" style={{ marginTop: 6 }}>In InTouch, open API Management and add this URL as a webhook for Form Completion, Matter State Change and Task State Change. Without it, changes still come across every 15 minutes.</div>
    </div>
  );
}

/** How a firm connects InTouch, shown until it is connected. */
function HowToConnect({ canManage }: { canManage: boolean }) {
  return (
    <div className="it-how">
      <p className="it-plan"><b>You need InTouch Premium or Enterprise.</b> InTouch only gives API access on those plans. If you are on another plan, ask your InTouch account manager about upgrading before you start.</p>
      <ol>
        <li>In InTouch, open <b>API Management &gt; Keys</b> and create a key. If you cannot see API Management, ask whoever looks after InTouch at your firm.</li>
        <li>Paste the key below and click <b>Connect</b>. We read one of your matters to check the key works.</li>
        <li>Copy the webhook URL that appears here into InTouch under <b>API Management</b>, for Form Completion, Matter State Change and Task State Change.</li>
        <li>Check the <b>Task Mapping</b> against your InTouch workflow and click <b>Approve Mapping</b>. Until then we leave your InTouch tasks alone.</li>
      </ol>
      <p className="eg-sub" style={{ margin: 0 }}>Your matters start coming across as soon as you connect. Cases already under way wait for someone to confirm where they are before anything is sent.{canManage ? '' : ' Only an admin can connect InTouch.'}</p>
    </div>
  );
}

export default function InTouchPage() {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setS(await api<Status>('/integrations/intouch/status'));
      setErr(null);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not read the InTouch status.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // Cases that might be one case found twice (in InTouch and in the email): put to the admin on Set Up.
  const [twice, setTwice] = useState(0);
  useEffect(() => { api<{ pairs: unknown[] }>('/matters/same-case').then((r) => setTwice(r.pairs.length)).catch(() => setTwice(0)); }, []);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : `${label} failed.`);
    } finally {
      setBusy(null);
    }
  };

  const c = s?.connection ?? null;
  const connected = c?.status === 'CONNECTED';
  const d = c?.lastSyncDetail ?? null;

  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top">
        <div>
          <h1 className="eg-h1">InTouch</h1>
        </div>
        <a className="eg-btn" href="/conveyi/cases" style={{ gap: 6 }}><ArrowLeft /> Caseload</a>
      </div>

      {err && <div className="eg-err">{err}</div>}
      {!s && !err && <div className="eg-sub">Loading…</div>}

      {s && (
        <>
          <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`eg-chip ${connected ? 'ok' : 'muted'}`}>{connected ? 'Connected' : c?.status === 'ERROR' ? 'Error' : 'Not connected'}</span>
              {c?.accountName && <b>{c.accountName}</b>}
              {connected && <span className="eg-sub">Polling Every 15 Minutes</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                {connected && s.canManage && (
                  <>
                    <button className="eg-btn" disabled={!!busy} onClick={() => act('Sync', () => api('/integrations/intouch/sync', { method: 'POST', body: '{}' }))}>
                      {busy === 'Sync' ? <Spin>Syncing…</Spin> : 'Sync Now'}
                    </button>
                    <button className="eg-btn" disabled={!!busy} onClick={() => act('Full sync', () => api('/integrations/intouch/sync?full=1', { method: 'POST', body: '{}' }))}>
                      Re-Read Everything
                    </button>
                    <button className="eg-btn" disabled={!!busy} onClick={() => act('Disconnect', () => api('/integrations/intouch/disconnect', { method: 'POST', body: '{}' }))}>
                      Disconnect
                    </button>
                  </>
                )}
              </span>
            </div>
            {c?.statusDetail && <div className={c.status === 'ERROR' ? 'eg-err' : 'eg-sub'} style={{ marginTop: 8 }}>{c.statusDetail}</div>}
            {!connected && <HowToConnect canManage={!!s.canManage} />}
            {!connected && s.canManage && (
              <ConnectForm s={s} busy={busy === 'Connect'} onConnect={(f) => act('Connect', () => api('/integrations/intouch/connect', { method: 'POST', body: JSON.stringify(f) }))} />
            )}
            {connected && <div className="eg-sub" style={{ marginTop: 8 }}>Connected {fmtWhen(c!.connectedAt ?? '')}{c?.lastSyncAt ? ` · last sync ${fmtWhen(c.lastSyncAt)}` : ' · not synced yet'}</div>}
            {connected && c?.webhookUrl && <WebhookUrl url={c.webhookUrl} />}
          </div>

          {connected && (
            <>
              {twice > 0 && (
                <div className="eg-card" style={{ padding: 14, marginBottom: 12, borderColor: '#fde68a', background: '#fffbeb' }}>
                  <b>Same Case?</b>
                  <div className="eg-sub" style={{ marginTop: 4 }}>{twice} case{twice === 1 ? '' : 's'} in InTouch may also be here from your email. <a href={paths.setup} style={{ color: '#5A27E0', fontWeight: 700 }}>Check Them</a></div>
                </div>
              )}
              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Client Milestones</b>
                <div style={{ height: 8 }} />
                <button
                  className={`eg-btn${c!.milestonesEnabled ? '' : ' primary'}`}
                  disabled={!!busy}
                  onClick={() => act('Milestones', () => api('/integrations/intouch/milestones', { method: 'POST', body: JSON.stringify({ enabled: !c!.milestonesEnabled }) }))}
                >
                  {c!.milestonesEnabled ? 'Turn Milestone Updates Off' : 'Turn Milestone Updates On'}
                </button>
                <span className="eg-sub" style={{ marginLeft: 10 }}>{c!.milestonesEnabled ? 'On' : 'Off'}</span>
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Write Back To InTouch</b>
                <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                  {([['documents', 'Documents', c!.documentsWriteback], ['notes', 'Case Notes', c!.notesWriteback], ['emails', 'Emails', c!.emailsWriteback], ['tasks', 'Task Completions', c!.tasksWriteback]] as const).map(([key, label, on]) => (
                    <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <button className={`eg-btn${on ? '' : ' primary'}`} disabled={!!busy} onClick={() => act(label, () => api('/integrations/intouch/writeback', { method: 'POST', body: JSON.stringify({ [key]: !on }) }))}>
                        {on ? `Stop Sending ${label}` : `Send ${label} To InTouch`}
                      </button>
                      <span className="eg-sub">{on ? 'On' : 'Off'}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Create Cases In InTouch</b>
                <CreateCases markers={(c!.createMarkers ?? {}) as never} canManage={!!s.canManage} />
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Task Mapping</b>
                <TaskMapping canManage={!!s.canManage} />
              </div>

              <div className="eg-card" style={{ padding: 14 }}>
                <b>What Has Come Across</b>
                <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginTop: 10 }}>
                  {([['Cases', s.counts.cases], ['Files', s.counts.documents], ['Cases With Progress Shown', s.counts.milestones]] as const).map(([label, n]) => (
                    <div key={label}>
                      <div style={{ fontSize: 22, fontWeight: 800 }}>{n}</div>
                      <div className="eg-sub">{label}</div>
                    </div>
                  ))}
                </div>
                {d && (
                  <div className="eg-sub" style={{ marginTop: 12 }}>
                    Last sync: {d.cases} case{d.cases === 1 ? '' : 's'} ({d.created} new),{' '}
                    {d.documents} file{d.documents === 1 ? '' : 's'}, {d.milestones} milestone{d.milestones === 1 ? '' : 's'} shown on the portal
                    {d.documentsOut ? `, ${d.documentsOut} document${d.documentsOut === 1 ? '' : 's'} sent to InTouch` : ''}{d.notesOut ? `, ${d.notesOut} case note${d.notesOut === 1 ? '' : 's'} added` : ''}
                    {d.skipped ? `, ${d.skipped} skipped` : ''}.
                  </div>
                )}
                {d?.errors?.length ? (
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: '#b91c1c', fontSize: 12.5 }}>
                    {d.errors.slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}
                  </ul>
                ) : null}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
