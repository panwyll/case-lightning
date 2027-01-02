'use client';
import { TaskMapping } from './TaskMapping';
import { useCallback, useEffect, useState } from 'react';
import { Spin } from '@/app/shared/engine/BusyButton';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { fmtWhen } from '@/app/shared/engine/types';
import { ArrowLeft } from '@/app/shared/icons';
import { paths } from '@/lib/paths';

/**
 * Clio or Actionstep: connect it (the firm signs in there and allows CONVEYi in), choose which practice areas are
 * conveyancing, and choose what goes back. Reading is harmless; every write is off until an admin turns it on.
 */
type System = 'clio' | 'actionstep';
interface Summary { matters: number; created: number; linked: number; skipped: number; ended: number; documents: number; documentsOut: number; notesOut: number; emailsOut: number; tasksOut: number; errors: string[] }
interface Status {
  label: string;
  areaWord: { one: string; many: string };
  configured: boolean;
  standIn: boolean;
  canManage: boolean;
  connection: {
    status: string;
    statusDetail: string | null;
    accountName: string | null;
    connectedAt: string | null;
    lastSyncAt: string | null;
    lastSyncDetail: Summary | null;
    practiceAreas: string[];
    writeback: { documents: boolean; notes: boolean; emails: boolean; tasks: boolean };
    createCases: boolean;
  } | null;
  areas: Array<{ id: string; name: string }> | null;
  counts: { cases: number; documents: number };
}

const CSS = `
.pm-how{margin-top:12px;max-width:760px;font-size:13.5px;line-height:1.55;color:#0f172a}
.pm-how ol{margin:10px 0 12px;padding-left:22px;display:grid;gap:6px;list-style:decimal}
.pm-how li{display:list-item;list-style:decimal}
.pm-how li::marker{font-weight:700;color:#475569}
.pm-sw{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pm-sw .lbl{font-size:13.5px;font-weight:600;color:#0f172a;min-width:150px}
.pm-areas{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:6px 16px;margin:10px 0 12px;max-width:820px}
.pm-areas label{display:flex;gap:8px;align-items:center;font-size:13.5px;color:#0f172a;cursor:pointer;min-width:0}
.pm-areas label span{overflow-wrap:anywhere}
.pm-areas input{width:16px;height:16px;accent-color:#5A27E0;flex:none}
.pm-demo{margin:10px 0 0;padding:10px 12px;border:1px solid #ddd6fe;background:#f5f3ff;border-radius:8px;font-size:13px;max-width:760px}
`;

function Switch({ label, on, busy, onFlip, note }: { label: string; on: boolean; busy: boolean; onFlip: () => void; note?: string }) {
  return (
    <div className="pm-sw">
      <span className="lbl">{label}</span>
      <span className={`eg-chip ${on ? 'ok' : 'muted'}`}>{on ? 'On' : 'Off'}</span>
      <button className="eg-btn" disabled={busy} onClick={onFlip}>{on ? 'Turn Off' : 'Turn On'}</button>
      {note && <span className="eg-sub">{note}</span>}
    </div>
  );
}

function Areas({ s, busy, onSave }: { s: Status; busy: boolean; onSave: (ids: string[]) => void }) {
  const saved = s.connection?.practiceAreas ?? [];
  const [picked, setPicked] = useState<string[]>(saved);
  useEffect(() => setPicked(saved), [saved.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const areas = s.areas ?? [];
  const changed = picked.slice().sort().join(',') !== saved.slice().sort().join(',');
  if (!areas.length) return <div className="eg-sub" style={{ marginTop: 8 }}>{s.areas === null ? `Could not read your ${s.areaWord.many} from ${s.label}.` : `${s.label} has no ${s.areaWord.many} set up, so matters are read by their description.`}</div>;
  return (
    <>
      <div className="eg-sub" style={{ marginTop: 6 }}>Only matters in the {s.areaWord.many} you tick come across. {picked.length ? '' : `With none ticked, CONVEYi goes by each ${s.areaWord.one}'s name.`}</div>
      <div className="pm-areas" role="group" aria-label={`Conveyancing ${s.areaWord.many}`}>
        {areas.map((a) => (
          <label key={a.id}>
            <input id={`pm-area-${a.id}`} type="checkbox" checked={picked.includes(a.id)} disabled={!s.canManage || busy} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, a.id] : x.filter((y) => y !== a.id)))} />
            <span>{a.name || `(${s.areaWord.one} ${a.id})`}</span>
          </label>
        ))}
      </div>
      {s.canManage && <button className="eg-btn primary" disabled={busy || !changed} onClick={() => onSave(picked)}>{busy ? <Spin>Saving…</Spin> : 'Save'}</button>}
    </>
  );
}

export function PmsSettings({ system }: { system: System }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const base = `/integrations/pms/${system}`;

  const load = useCallback(async () => {
    try {
      setS(await api<Status>(`${base}/status`));
      setErr(null);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not read the connection.');
    }
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErr(null);
    try { await fn(); await load(); } catch (e: unknown) { setErr(e instanceof Error ? e.message : `${label} failed.`); } finally { setBusy(null); }
  };
  const save = (label: string, body: unknown) => act(label, () => api(`${base}/settings`, { method: 'POST', body: JSON.stringify(body) }));

  const c = s?.connection ?? null;
  const connected = c?.status === 'CONNECTED';
  const d = c?.lastSyncDetail ?? null;
  // Straight after Connect the first read runs on the server: watch for it to land.
  // It takes seconds; past two minutes it was cut off, and Sync Now starts it again.
  const unread = connected && !c?.lastSyncAt;
  const stalled = unread && (!!c?.statusDetail || (!!c?.connectedAt && Date.now() - Date.parse(c.connectedAt) > 120_000));
  const reading = unread && !stalled;
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void load(), 4000);
    const stop = setTimeout(() => clearInterval(t), 5 * 60_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [reading, load]);
  const label = s?.label ?? (system === 'clio' ? 'Clio' : 'Actionstep');
  const firstArea = s?.areas?.find((a) => a.id === c?.practiceAreas[0])?.name ?? null;
  const wb = c?.writeback;

  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top">
        <h1 className="eg-h1">{label}</h1>
        <a className="eg-btn" href={paths.integrations} style={{ gap: 6 }}><ArrowLeft /> Tools</a>
      </div>

      {err && <div className="eg-err" role="alert">{err}</div>}
      {!s && !err && <div className="eg-sub">Loading…</div>}

      {s && (
        <>
          <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`eg-chip ${connected ? 'ok' : c?.status === 'ERROR' ? 'bad' : 'muted'}`}>{connected ? 'Connected' : c?.status === 'ERROR' ? 'Needs Attention' : 'Not Connected'}</span>
              {connected && c?.accountName && <b>{c.accountName}</b>}
              {connected && <span className="eg-sub">{c?.lastSyncAt ? `Last synced ${fmtWhen(c.lastSyncAt)}` : stalled ? 'The first read did not finish. Click Sync Now.' : 'Bringing your cases across…'}</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {connected && s.canManage && (confirmOff ? (
                  <>
                    <span className="eg-sub" style={{ alignSelf: 'center' }}>Stop reading from and writing to {label}?</span>
                    <button className="eg-btn" disabled={!!busy} onClick={() => { setConfirmOff(false); void act('Disconnect', () => api(`${base}/disconnect`, { method: 'POST', body: '{}' })); }}>Disconnect</button>
                    <button className="eg-btn" onClick={() => setConfirmOff(false)}>Keep Connected</button>
                  </>
                ) : (
                  <>
                    <button className="eg-btn" disabled={!!busy || reading} onClick={() => act('Sync', () => api(`${base}/sync`, { method: 'POST', body: '{}' }))}>{busy === 'Sync' ? <Spin>Syncing…</Spin> : 'Sync Now'}</button>
                    <button className="eg-btn" disabled={!!busy} onClick={() => setConfirmOff(true)}>Disconnect</button>
                  </>
                ))}
              </span>
            </div>
            {c?.status === 'ERROR' && c.statusDetail && <div className="eg-sub" style={{ marginTop: 8 }}>{c.statusDetail}</div>}
            {!connected && (
              <div className="pm-how">
                {s.configured ? (
                  <>
                    <ol>
                      <li>Click <b>Connect {label}</b>. You sign in to {label} and allow CONVEYi in.</li>
                      <li>Tick the {s.areaWord.many} that are your conveyancing. Your matters in them come across with their contacts and documents.</li>
                    </ol>
                    <p className="eg-sub" style={{ margin: 0 }}>Nothing is sent to anyone while you set up. Cases already under way wait for someone to confirm where they are.{s.canManage ? '' : ` Only an admin can connect ${label}.`}</p>
                    {s.standIn && <p className="pm-demo">This is the demo. Connect uses a stand-in {label} with a few sample matters, so you can see what comes across.</p>}
                    {s.canManage && <a id="pm-connect" className="eg-btn primary" style={{ marginTop: 12, display: 'inline-flex' }} href={`/api/v1${base}/connect`}>Connect {label}</a>}
                  </>
                ) : (
                  <p style={{ margin: 0 }}>Connecting {label} is not switched on for CONVEYi yet. Email <a href="mailto:admin@caselightning.co.uk" style={{ color: '#5A27E0', fontWeight: 700 }}>admin@caselightning.co.uk</a> and we will tell you when it is.</p>
                )}
              </div>
            )}
          </div>

          {connected && (
            <>
              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Which Matters Come Across</b>
                <Areas s={s} busy={busy === 'Areas'} onSave={(ids) => void save('Areas', { practiceAreas: ids })} />
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Write Back To {label}</b>
                <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
                  <Switch label="Case Notes" on={!!wb?.notes} busy={!!busy || !s.canManage} onFlip={() => void save('Notes', { writeback: { notes: !wb?.notes } })} note="A line on the matter for each step CONVEYi records." />
                  <Switch label="Emails" on={!!wb?.emails} busy={!!busy || !s.canManage} onFlip={() => void save('Emails', { writeback: { emails: !wb?.emails } })} note={`Leave off if ${label} already files your sent email, or each one is there twice.`} />
                  <Switch label="Decision Tasks" on={!!wb?.tasks} busy={!!busy || !s.canManage} onFlip={() => void save('Tasks', { writeback: { tasks: !wb?.tasks } })} note="A task for the fee earner when a decision is waiting, completed once it is made in CONVEYi. Your own tasks are ticked too, once Task Mapping is approved." />
                  <Switch label="Documents" on={!!wb?.documents} busy={!!busy || !s.canManage} onFlip={() => void save('Documents', { writeback: { documents: !wb?.documents } })} note="Letters and files CONVEYi produces or receives go onto the matter." />
                </div>
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Task Mapping</b>
                {reading ? <div className="eg-sub" style={{ marginTop: 8 }}>Your {label} tasks show here once your cases have come across.</div> : <TaskMapping key={s.counts.cases} canManage={!!s.canManage} label={label} url={`/integrations/pms/${system}/tasks`} />}
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Create Cases In {label}</b>
                <div style={{ marginTop: 10 }}>
                  <Switch label="New Cases" on={!!c?.createCases} busy={!!busy || !s.canManage || (!c?.createCases && !c?.practiceAreas.length)} onFlip={() => void save('Create', { createCases: !c?.createCases })}
                    note={c?.practiceAreas.length ? `A case opened in CONVEYi is opened in ${label} too, as ${firstArea ?? `the first ${s.areaWord.one} ticked above`}.` : `Tick your conveyancing ${s.areaWord.many} first.`} />
                </div>
              </div>

              <div className="eg-card" style={{ padding: 14 }}>
                <b>What Has Come Across</b>
                <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginTop: 10 }}>
                  {([['Cases', s.counts.cases], ['Files', s.counts.documents]] as const).map(([l, n]) => (
                    <div key={l}><div style={{ fontSize: 22, fontWeight: 800 }}>{n}</div><div className="eg-sub">{l}</div></div>
                  ))}
                </div>
                {d && (
                  <div className="eg-sub" style={{ marginTop: 12 }}>
                    Last sync: {d.matters} case{d.matters === 1 ? '' : 's'} ({d.created} new{d.linked ? `, ${d.linked} linked to cases already here` : ''}), {d.documents} file{d.documents === 1 ? '' : 's'}
                    {d.notesOut ? `, ${d.notesOut} note${d.notesOut === 1 ? '' : 's'} added` : ''}{d.tasksOut ? `, ${d.tasksOut} task${d.tasksOut === 1 ? '' : 's'} updated` : ''}{d.documentsOut ? `, ${d.documentsOut} document${d.documentsOut === 1 ? '' : 's'} sent` : ''}{d.emailsOut ? `, ${d.emailsOut} email${d.emailsOut === 1 ? '' : 's'} filed` : ''}
                    {d.skipped ? `. ${d.skipped} other matter${d.skipped === 1 ? '' : 's'} left in ${label}` : ''}.
                  </div>
                )}
                {d && !s.counts.documents && s.counts.cases > 0 && <div className="eg-sub" style={{ marginTop: 6 }}>Files on these cases come across on the next sync, within 15 minutes, or now with Sync Now.</div>}
                {d?.errors?.length ? <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: '#b91c1c', fontSize: 12.5 }}>{d.errors.slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
