'use client';
import { Spin } from '@/app/shared/engine/BusyButton';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { fmtWhen } from '@/app/shared/engine/types';
import { ArrowLeft, Check, CheckCircle, Circle, Loader } from '@/app/shared/icons';
import { TaskMapping } from '../TaskMapping';
import { CreateCases } from './CreateCases';
import { paths } from '@/lib/paths';

/**
 * InTouch: how to connect it, then a set-up list that ticks itself off (cases across, read right, webhook arriving, task
 * mapping approved), how the firm's own InTouch words were read, and the switches for what goes back. Reading from InTouch
 * is harmless; writing to something a client sees is not, so every write is off until an admin turns it on.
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
    lastSyncDetail: { cases: number; created: number; parties: number; documents: number; milestones: number; documentsOut?: number; notesOut?: number; emailsOut?: number; tasksOut?: number; tasksIn?: number; skipped: number; errors: string[]; review?: Review } | null;
    lastWebhookAt?: string | null;
    taskMap?: Record<string, string>;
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
.it-link{font:inherit;font-size:12.5px;font-weight:700;color:#5A27E0;background:none;border:0;padding:0;cursor:pointer;justify-self:start}
.it-steps{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:12px}
.it-steps>li{display:grid;grid-template-columns:22px minmax(0,1fr);gap:10px;align-items:start}
.it-steps .t{font-size:13.5px;font-weight:700;color:#0f172a;line-height:22px}
.it-ic{display:inline-flex;align-items:center;justify-content:center;height:22px}
.it-ic.done{color:#16a34a}.it-ic.todo{color:#cbd5e1}.it-ic.busy{color:#5A27E0}
.it-spin{animation:itspin 1s linear infinite}@keyframes itspin{to{transform:rotate(360deg)}}
.it-tbl{width:100%;max-width:760px;border-collapse:collapse;font-size:13px;margin-top:6px}
.it-tbl th{text-align:left;font-size:11.5px;font-weight:800;color:#64748b;padding:6px 8px;border-bottom:1px solid #e2e8f0}
.it-tbl td{padding:7px 8px;border-bottom:1px solid #f1f5f9;vertical-align:middle}
.it-tbl td.n{text-align:right;font-variant-numeric:tabular-nums;color:#475569;width:70px}
.it-tbl th.n{text-align:right}
.it-sw{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.it-sw .lbl{font-size:13.5px;font-weight:600;color:#0f172a;min-width:150px}
`;

interface Review {
  states: Array<{ text: string; readAs: string; count: number }>;
  templates: Array<{ text: string; readAs: string; count: number }>;
  unassigned: Array<{ name: string; count: number }>;
}

interface Form { apiBaseUrl: string; apiToken: string }

const DEFAULT_ADDRESS = 'https://go.intouchapp.co.uk';

/** The API key the firm generated in InTouch; the address only when InTouch has given the firm a different one. A saved key stays unless retyped. */
function ConnectForm({ s, busy, error, onConnect }: { s: Status; busy: boolean; error: string | null; onConnect: (f: Form) => void }) {
  const cr = s.credentials;
  const [f, setF] = useState<Form>({ apiBaseUrl: cr?.apiBaseUrl ?? DEFAULT_ADDRESS, apiToken: '' });
  const [other, setOther] = useState(!!cr?.apiBaseUrl && cr.apiBaseUrl !== DEFAULT_ADDRESS);
  const [show, setShow] = useState(false);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: k === 'apiToken' ? e.target.value.trim() : e.target.value }));
  const ready = !!f.apiBaseUrl.trim() && (!!f.apiToken || !!cr?.hasApiToken);
  return (
    <form className="it-form" onSubmit={(e) => { e.preventDefault(); if (ready) onConnect({ ...f, apiBaseUrl: other ? f.apiBaseUrl.trim() : DEFAULT_ADDRESS }); }}>
      <label className="wide">API Key
        <span style={{ display: 'flex', gap: 8 }}>
          <input id="it-api-token" aria-label="API Key" style={{ flex: 1, minWidth: 0 }} type={show ? 'text' : 'password'} placeholder={cr?.hasApiToken ? 'Saved: paste a new key to replace it' : 'Paste the key from InTouch'} value={f.apiToken} onChange={set('apiToken')} autoComplete="off" spellCheck={false} autoFocus />
          <button type="button" className="eg-btn" onClick={() => setShow((x) => !x)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
        </span>
      </label>
      {other
        ? <label className="wide">API Address<input id="it-api" type="url" required placeholder="https://" value={f.apiBaseUrl} onChange={set('apiBaseUrl')} autoComplete="off" /></label>
        : <button type="button" className="it-link wide" onClick={() => setOther(true)}>Use A Different InTouch Address</button>}
      <div className="it-acts"><button className="eg-btn primary" type="submit" disabled={busy || !ready}>{busy ? <Spin>Checking The Key…</Spin> : 'Connect'}</button></div>
      {error && !busy && <div className="eg-err wide" role="alert" style={{ margin: 0 }}>{error}</div>}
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
    <div style={{ marginTop: 6 }}>
      <label htmlFor="it-webhook" className="eg-sub" style={{ fontWeight: 700 }}>Webhook URL</label>
      <div className="it-hook">
        <input id="it-webhook" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        <button className="eg-btn" type="button" onClick={copy}>{copied ? <><Check /> Copied</> : 'Copy'}</button>
      </div>
    </div>
  );
}

const STATE: Record<string, string> = { instructed: 'Live Case', active: 'Live Case', quote: 'Quote: Not Brought Across', cancelled: 'Cancelled: Not Brought Across', completed: 'Finished: Not Brought Across', unknown: 'Not Known: Not Brought Across' };
const RUNS: Record<string, string> = {
  freehold_purchase: 'Freehold Purchase', leasehold_purchase: 'Leasehold Purchase', freehold_sale: 'Freehold Sale', leasehold_sale: 'Leasehold Sale',
  remortgage: 'Remortgage', transfer_of_equity: 'Transfer Of Equity', sale_and_purchase: 'Purchase, With The Sale To Link', unknown: 'Asked When The Case Is Confirmed',
};

function Tick({ state }: { state: 'done' | 'todo' | 'busy' }) {
  return <span className={`it-ic ${state}`} aria-hidden="true">{state === 'done' ? <CheckCircle size={20} /> : state === 'busy' ? <Loader size={20} className="it-spin" /> : <Circle size={20} />}</span>;
}

/** The set-up list, each step ticked from what has actually happened. */
function SetUpList({ c, s, reading }: { c: NonNullable<Status['connection']>; s: Status; reading: boolean }) {
  const synced = !!c.lastSyncAt;
  const approved = !!c.taskMap?.__approvedAt;
  const hooked = !!c.lastWebhookAt;
  const n = s.counts.cases || c.lastSyncDetail?.cases || 0;
  const steps: Array<{ state: 'done' | 'todo' | 'busy'; title: string; body?: React.ReactNode }> = [
    { state: 'done', title: 'Connect InTouch' },
    {
      state: synced ? 'done' : reading ? 'busy' : 'todo',
      title: synced ? `${n} Case${n === 1 ? '' : 's'} Brought Across` : 'Bringing Your Cases Across',
      body: synced ? <a className="it-link" href="#it-read">Check How They Were Read</a> : <span className="eg-sub">{reading ? 'Reading your matters from InTouch. This usually takes a minute or two.' : 'Click Sync Now to read your matters.'}</span>,
    },
    {
      state: hooked ? 'done' : 'todo',
      title: 'Add The Webhook In InTouch',
      body: hooked
        ? <span className="eg-sub">InTouch last called {fmtWhen(c.lastWebhookAt!)}.</span>
        : <>{c.webhookUrl && <WebhookUrl url={c.webhookUrl} />}<div className="eg-sub" style={{ marginTop: 6 }}>In InTouch, open <b>API Management</b> and add it for <b>Form Completion</b>, <b>Matter State Change</b> and <b>Task State Change</b>. This ticks itself once InTouch first calls it. Until then, changes come across every 15 minutes.</div></>,
    },
    { state: approved ? 'done' : 'todo', title: 'Approve The Task Mapping', body: approved ? undefined : <a className="it-link" href="#it-tasks">Open Task Mapping</a> },
  ];
  return (
    <ol className="it-steps">
      {steps.map((x) => (
        <li key={x.title}><Tick state={x.state} /><div><div className="t">{x.title}</div>{x.body}</div></li>
      ))}
    </ol>
  );
}

/** How the last sync read the firm's own InTouch words, and InTouch fee earners matched to nobody here. */
function ReadReview({ review, canManage, onMatched }: { review: Review; canManage: boolean; onMatched: () => void }) {
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!canManage || !review.unassigned.length) return;
    api<{ users: Array<{ id: string; email: string; display_name: string | null; is_developer?: boolean }> }>('/admin/users')
      .then((r) => setPeople(r.users.filter((u) => !u.is_developer).map((u) => ({ id: u.id, name: u.display_name || u.email }))))
      .catch(() => setPeople([]));
  }, [canManage, review.unassigned.length]);
  const match = async (name: string, userId: string) => {
    try {
      await api('/integrations/intouch/fee-earners', { method: 'POST', body: JSON.stringify({ name, userId: userId || null }) });
      setDone((d) => ({ ...d, [name]: userId })); setErr(null); onMatched();
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not save that.'); }
  };
  const ended = review.states.filter((x) => x.readAs !== 'instructed' && x.readAs !== 'active');
  return (
    <>
      <div className="eg-sub" style={{ marginTop: 10, fontWeight: 800 }}>Matter States</div>
      <table className="it-tbl">
        <thead><tr><th>In InTouch</th><th>Read As</th><th className="n">Matters</th></tr></thead>
        <tbody>{review.states.map((x) => <tr key={x.text}><td>{x.text}</td><td>{STATE[x.readAs] ?? x.readAs}</td><td className="n">{x.count}</td></tr>)}</tbody>
      </table>
      {ended.length > 0 && <div className="eg-sub" style={{ marginTop: 6 }}>If any of these states is a live case, tell us before going further: its matters are not brought across.</div>}
      <div className="eg-sub" style={{ marginTop: 14, fontWeight: 800 }}>Templates</div>
      <table className="it-tbl">
        <thead><tr><th>In InTouch</th><th>Runs As</th><th className="n">Matters</th></tr></thead>
        <tbody>{review.templates.map((x) => <tr key={x.text}><td>{x.text}</td><td>{RUNS[x.readAs] ?? x.readAs}</td><td className="n">{x.count}</td></tr>)}</tbody>
      </table>
      {review.unassigned.length > 0 && (
        <>
          <div className="eg-sub" style={{ marginTop: 14, fontWeight: 800 }}>Fee Earners Not Matched</div>
          <table className="it-tbl">
            <thead><tr><th>In InTouch</th><th>Who This Is</th><th className="n">Cases</th></tr></thead>
            <tbody>{review.unassigned.map((x) => (
              <tr key={x.name}>
                <td>{x.name}</td>
                <td>{canManage
                  ? <select className="eg-sel" value={done[x.name] ?? ''} onChange={(e) => void match(x.name, e.target.value)} aria-label={`Who ${x.name} is`} style={{ minWidth: 200 }}>
                      <option value="">Choose A Person</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  : 'Not matched'}
                  {done[x.name] && <span className="eg-sub" style={{ marginLeft: 8 }}><Check size={16} /> Saved: their cases are assigned in a minute or two</span>}
                </td>
                <td className="n">{x.count}</td>
              </tr>
            ))}</tbody>
          </table>
          {err && <div className="eg-err" style={{ marginTop: 6 }}>{err}</div>}
        </>
      )}
    </>
  );
}

/** One on/off setting: what it is, whether it is on, and a neutral button to change it. Nothing here is nudged on. */
function Switch({ label, on, busy, onFlip, note }: { label: string; on: boolean; busy: boolean; onFlip: () => void; note?: string }) {
  return (
    <div className="it-sw">
      <span className="lbl">{label}</span>
      <span className={`eg-chip ${on ? 'ok' : 'muted'}`}>{on ? 'On' : 'Off'}</span>
      <button className="eg-btn" disabled={busy} onClick={onFlip}>{on ? 'Turn Off' : 'Turn On'}</button>
      {note && <span className="eg-sub">{note}</span>}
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
        <li>Paste the key below and click <b>Connect</b>. Your cases start coming across straight away.</li>
        <li>Follow the set-up list that appears here: check how your cases were read, add the webhook in InTouch and approve the task mapping.</li>
      </ol>
      <p className="eg-sub" style={{ margin: 0 }}>Nothing is sent to anyone while you set up: cases already under way wait for someone to confirm where they are.{canManage ? '' : ' Only an admin can connect InTouch.'}</p>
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
  // Straight after Connect, the first read of the matters runs on the server: watch for it to land.
  const reading = connected && !c?.lastSyncAt && !c?.statusDetail;
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void load(), 4000);
    const stop = setTimeout(() => clearInterval(t), 6 * 60_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [reading, load]);
  const [confirmOff, setConfirmOff] = useState(false);
  const setUpDone = connected && !!c?.lastSyncAt && !!c?.lastWebhookAt && !!c?.taskMap?.__approvedAt;

  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top">
        <div>
          <h1 className="eg-h1">InTouch</h1>
        </div>
        <a className="eg-btn" href="/conveyi/cases" style={{ gap: 6 }}><ArrowLeft /> Caseload</a>
      </div>

      {err && (connected || !s?.canManage) && <div className="eg-err">{err}</div>}
      {!s && !err && <div className="eg-sub">Loading…</div>}

      {s && (
        <>
          <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`eg-chip ${connected ? 'ok' : c?.status === 'ERROR' ? 'bad' : 'muted'}`}>{connected ? 'Connected' : 'Not Connected'}</span>
              {c?.accountName && <b>{c.accountName}</b>}
              {connected && <span className="eg-sub">{c?.lastSyncAt ? `Last synced ${fmtWhen(c.lastSyncAt)}` : 'Not synced yet'}</span>}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {connected && s.canManage && (
                  confirmOff ? (
                    <>
                      <span className="eg-sub" style={{ alignSelf: 'center' }}>Stop reading from and writing to InTouch?</span>
                      <button className="eg-btn" disabled={!!busy} onClick={() => { setConfirmOff(false); void act('Disconnect', () => api('/integrations/intouch/disconnect', { method: 'POST', body: '{}' })); }}>Disconnect</button>
                      <button className="eg-btn" onClick={() => setConfirmOff(false)}>Keep Connected</button>
                    </>
                  ) : (
                    <>
                      <button className="eg-btn" disabled={!!busy || reading} onClick={() => act('Sync', () => api('/integrations/intouch/sync', { method: 'POST', body: '{}' }))}>
                        {busy === 'Sync' ? <Spin>Syncing…</Spin> : 'Sync Now'}
                      </button>
                      <button className="eg-btn" disabled={!!busy || reading} onClick={() => act('Full sync', () => api('/integrations/intouch/sync?full=1', { method: 'POST', body: '{}' }))}>
                        {busy === 'Full sync' ? <Spin>Reading…</Spin> : 'Re-Read Everything'}
                      </button>
                      <button className="eg-btn" disabled={!!busy} onClick={() => setConfirmOff(true)}>Disconnect</button>
                    </>
                  )
                )}
              </span>
            </div>
            {c?.statusDetail && connected && <div className="eg-sub" style={{ marginTop: 8 }}>{c.statusDetail}</div>}
            {!connected && <HowToConnect canManage={!!s.canManage} />}
            {!connected && s.canManage && (
              <ConnectForm s={s} busy={busy === 'Connect'} error={err ?? (c?.status === 'ERROR' ? c.statusDetail : null)} onConnect={(f) => act('Connect', () => api('/integrations/intouch/connect', { method: 'POST', body: JSON.stringify(f) }))} />
            )}
            {connected && s.canManage && !setUpDone && <SetUpList c={c!} s={s} reading={reading} />}
            {connected && setUpDone && c?.webhookUrl && <details style={{ marginTop: 8 }}><summary className="eg-sub" style={{ cursor: 'pointer' }}>Webhook URL</summary><WebhookUrl url={c.webhookUrl} /></details>}
          </div>

          {connected && (
            <>
              {twice > 0 && (
                <div className="eg-card" style={{ padding: 14, marginBottom: 12, borderColor: '#fde68a', background: '#fffbeb' }}>
                  <b>Same Case?</b>
                  <div className="eg-sub" style={{ marginTop: 4 }}>{twice} case{twice === 1 ? '' : 's'} in InTouch may also be here from your email. <a href={paths.setup} style={{ color: '#5A27E0', fontWeight: 700 }}>Check Them</a></div>
                </div>
              )}

              {d?.review && (d.review.states.length > 0 || d.review.unassigned.length > 0) && (
                <div className="eg-card" id="it-read" style={{ padding: 14, marginBottom: 12, scrollMarginTop: 80 }}>
                  <b>How Your InTouch Was Read</b>
                  <ReadReview review={d.review} canManage={!!s.canManage} onMatched={() => setTimeout(() => void load(), 30_000)} />
                </div>
              )}

              <div className="eg-card" id="it-tasks" style={{ padding: 14, marginBottom: 12, scrollMarginTop: 80 }}>
                <b>Task Mapping</b>
                {/* Read once the cases are all across: a list read part-way would be approved with tasks missing. */}
                {reading ? <div className="eg-sub" style={{ marginTop: 8 }}>Your InTouch tasks show here once your cases have come across.</div> : <TaskMapping key={s.counts.cases} canManage={!!s.canManage} label="InTouch" url="/integrations/intouch/tasks" />}
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Write Back To InTouch</b>
                <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
                  <Switch label="Case Notes" on={!!c!.notesWriteback} busy={!!busy || !s.canManage} onFlip={() => act('Case Notes', () => api('/integrations/intouch/writeback', { method: 'POST', body: JSON.stringify({ notes: !c!.notesWriteback }) }))} />
                  <Switch label="Emails" on={!!c!.emailsWriteback} busy={!!busy || !s.canManage} onFlip={() => act('Emails', () => api('/integrations/intouch/writeback', { method: 'POST', body: JSON.stringify({ emails: !c!.emailsWriteback }) }))} note="Leave off if InTouch already files your sent email, or each one is there twice." />
                  <Switch label="Task Completions" on={!!c!.tasksWriteback} busy={!!busy || !s.canManage} onFlip={() => act('Task Completions', () => api('/integrations/intouch/writeback', { method: 'POST', body: JSON.stringify({ tasks: !c!.tasksWriteback }) }))} note={c!.taskMap?.__approvedAt ? undefined : 'Nothing is ticked until the task mapping is approved.'} />
                  <Switch label="Documents" on={!!c!.documentsWriteback} busy={!!busy || !s.canManage} onFlip={() => act('Documents', () => api('/integrations/intouch/writeback', { method: 'POST', body: JSON.stringify({ documents: !c!.documentsWriteback }) }))} note="Your clients may see these in their InTouch portal." />
                  <Switch label="Client Milestones" on={!!c!.milestonesEnabled} busy={!!busy || !s.canManage} onFlip={() => act('Milestones', () => api('/integrations/intouch/milestones', { method: 'POST', body: JSON.stringify({ enabled: !c!.milestonesEnabled }) }))} note="Moves the client's InTouch portal forward as the case does." />
                </div>
              </div>

              <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
                <b>Create Cases In InTouch</b>
                <CreateCases markers={(c!.createMarkers ?? {}) as never} canManage={!!s.canManage} />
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
                    {d.emailsOut ? `, ${d.emailsOut} email${d.emailsOut === 1 ? '' : 's'} filed` : ''}{d.tasksOut ? `, ${d.tasksOut} task${d.tasksOut === 1 ? '' : 's'} ticked in InTouch` : ''}{d.tasksIn ? `, ${d.tasksIn} ticked task${d.tasksIn === 1 ? '' : 's'} read` : ''}
                    {d.skipped ? `, ${d.skipped} not brought across` : ''}.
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
