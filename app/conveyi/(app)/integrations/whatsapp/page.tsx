'use client';
/**
 * WhatsApp (lib/server/comms/whatsapp-firm.ts): the firm connects its own WhatsApp Business number, gives Meta the
 * webhook, has the update template approved, and files messages from numbers that are on no case.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { BusyButton } from '@/app/shared/engine/BusyButton';
import { ArrowLeft, Check } from '@/app/shared/icons';
import { paths } from '@/lib/paths';

interface Status {
  canManage: boolean;
  signup: { appId: string; configId: string; standIn: boolean } | null;
  connection: { status: string; statusDetail: string | null; phoneNumberId: string; wabaId: string; displayPhone: string | null; verifiedName: string | null; templateStatus: string | null; connectedAt: string; embedded?: boolean; webhookUrl: string | null; verifyToken: string | null } | null;
  template: { name: string; body: string };
  templates: Array<{ name: string; label: string; body: string; status: string | null }>;
}
interface Waiting { id: string; phone: string; profileName: string | null; body: string | null; hasFile: boolean; receivedAt: string }
interface Hit { id: string; matterRef: string; propertyAddress: string }

const CSS = `
.wa-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;margin-top:14px;max-width:760px}
.wa-form label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:700;color:#475569}
.wa-form input,.wa-in{padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13.5px;font-family:inherit;color:#0f172a;background:#fff;min-width:0}
.wa-form .acts{grid-column:1 / -1;display:flex;gap:8px}
.wa-how{margin-top:12px;max-width:760px;font-size:13.5px;line-height:1.55;color:#0f172a}
.wa-how ol{margin:10px 0 12px;padding-left:22px;display:grid;gap:6px}
.wa-how li{display:list-item;list-style:decimal}
.wa-how li::marker{font-weight:700;color:#475569}
.wa-how ul,.wa-list{margin:8px 0 4px;padding-left:20px;display:grid;gap:5px;font-size:13.5px;line-height:1.55;max-width:760px}
.wa-how ul li,.wa-list li{list-style:disc}
.wa-note{margin:0;padding:10px 12px;border:1px solid #bbf7d0;background:#f0fdf4;border-radius:8px}
.wa-copy{display:flex;gap:8px;align-items:center;margin-top:6px;max-width:760px}
.wa-copy input{flex:1;min-width:0;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#f8fafc;color:#0f172a}
.wa-msg{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 14px;padding:10px 0;border-top:1px solid #eef2f7;align-items:start}
.wa-msg:first-of-type{border-top:0}
.wa-msg .acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
@media (max-width:700px){.wa-form{grid-template-columns:1fr}.wa-msg{grid-template-columns:1fr}}
`;

const TEMPLATE_WORDS: Record<string, string> = { APPROVED: 'Approved', PENDING: 'Waiting For Meta', REJECTED: 'Rejected By Meta', PAUSED: 'Paused By Meta', DISABLED: 'Disabled By Meta' };

function Copy({ id, label, value }: { id: string; label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div style={{ marginTop: 10 }}>
      <label htmlFor={id} style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>{label}</label>
      <div className="wa-copy">
        <input id={id} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        <button className="eg-btn" type="button" onClick={() => { void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {}); }}>{done ? <><Check /> Copied</> : 'Copy'}</button>
      </div>
    </div>
  );
}

/** What a firm needs before Meta's window: the number, the business account, the name, the logo, a card. */
function BeforeYouStart() {
  return (
    <div className="wa-how">
      <b>Before You Start</b>
      <ul>
        <li>A number your firm owns that can take a text or call for the code. It can&apos;t be on the ordinary WhatsApp app: delete that WhatsApp account on the phone first.</li>
        <li>Your firm&apos;s Meta business account (or create one in Meta&apos;s window).</li>
        <li>The display name clients will see: your firm&apos;s trading name, as on your website. Meta reviews it.</li>
        <li>Your logo, square, and a card for Meta&apos;s charges.</li>
      </ul>
    </div>
  );
}

/** Clients see the firm, never CONVEYi: the profile is set in Meta's WhatsApp Manager. */
function YourBrand() {
  return (
    <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
      <b>Your Firm On WhatsApp</b>
      <ul className="wa-list">
        <li>In <a href="https://business.facebook.com/wa/manage/phone-numbers/" target="_blank" rel="noreferrer">WhatsApp Manager</a> &gt; Phone Numbers &gt; your number &gt; <b>Profile</b>: your logo as the profile picture, and the About, Description, Address, Email and Website clients see.</li>
        <li>The display name shows there as approved, pending or rejected. Until it is approved, clients may see the number instead.</li>
        <li>WhatsApp Manager &gt; Settings &gt; <b>Payment Methods</b>: a card. Meta bills your firm directly.</li>
      </ul>
    </div>
  );
}

function HowToConnect() {
  return (
    <div className="wa-how">
      <p className="wa-note">Clients hear from your own WhatsApp Business number, and your firm owns the conversations. Setting it up with Meta is free. Meta charges a small fee for each update template it delivers; replying to a client within 24 hours of their message is free.</p>
      <ol>
        <li>In <b>Meta for Developers</b>, create an app of type <b>Business</b>, linked to your firm&apos;s Meta business account, and add <b>WhatsApp</b> to it.</li>
        <li>Under <b>WhatsApp &gt; API Setup</b>, add the number clients will message and verify it by text or call. A number can&apos;t be on the ordinary WhatsApp app at the same time.</li>
        <li>In <b>Business Settings &gt; System Users</b>, add a system user, give it your app and your WhatsApp account, and generate a token with <b>whatsapp_business_messaging</b> and <b>whatsapp_business_management</b>, set never to expire.</li>
        <li>Paste the <b>Phone Number ID</b> and <b>WhatsApp Business Account ID</b> (from API Setup), the token, and the <b>App Secret</b> (App Settings &gt; Basic) below, and click <b>Connect</b>.</li>
        <li>In your app, under <b>WhatsApp &gt; Configuration</b>, paste the webhook URL and verify token this page then shows, and subscribe to <b>messages</b>.</li>
        <li>Submit the update template here. Meta usually approves it within a day.</li>
      </ol>
    </div>
  );
}

function ConnectForm({ saved, onDone }: { saved: Status['connection']; onDone: () => void }) {
  const [f, setF] = useState({ phoneNumberId: saved?.phoneNumberId ?? '', wabaId: saved?.wabaId ?? '', accessToken: '', appSecret: '' });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ready = !!f.phoneNumberId.trim() && !!f.wabaId.trim() && (!!saved || (!!f.accessToken.trim() && !!f.appSecret.trim()));
  return (
    <form className="wa-form" onSubmit={(e) => e.preventDefault()}>
      <label>Phone Number ID<input id="wa-phone-id" inputMode="numeric" autoComplete="off" value={f.phoneNumberId} onChange={set('phoneNumberId')} /></label>
      <label>WhatsApp Business Account ID<input id="wa-waba-id" inputMode="numeric" autoComplete="off" value={f.wabaId} onChange={set('wabaId')} /></label>
      <label>Access Token<input id="wa-token" type="password" autoComplete="new-password" placeholder={saved ? 'Saved' : ''} value={f.accessToken} onChange={set('accessToken')} /></label>
      <label>App Secret<input id="wa-secret" type="password" autoComplete="new-password" placeholder={saved ? 'Saved' : ''} value={f.appSecret} onChange={set('appSecret')} /></label>
      <div className="acts">
        <BusyButton className="eg-btn primary" busyLabel="Checking With Meta…" doneLabel="Connected" disabled={!ready} onClick={async () => {
          try { setErr(null); await api('/integrations/whatsapp', { method: 'POST', body: JSON.stringify(f) }); onDone(); return true; } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not connect.'); return false; }
        }}>Connect</BusyButton>
      </div>
      {err && <div className="eg-err" style={{ gridColumn: '1 / -1' }}>{err}</div>}
    </form>
  );
}

/** Meta's Facebook JS SDK, loaded once, for its Connect WhatsApp popup (Embedded Signup). */
type FbLogin = (cb: (r: { authResponse?: { code?: string } | null }) => void, opts: Record<string, unknown>) => void;
declare global { interface Window { FB?: { init(o: Record<string, unknown>): void; login: FbLogin }; fbAsyncInit?: () => void } }
let sdk: Promise<NonNullable<Window['FB']>> | null = null;
function facebookSdk(appId: string): Promise<NonNullable<Window['FB']>> {
  if (!sdk) {
    sdk = new Promise((resolve, reject) => {
      window.fbAsyncInit = () => { window.FB!.init({ appId, autoLogAppEvents: true, xfbml: true, version: 'v27.0' }); resolve(window.FB!); };
      const el = document.createElement('script');
      el.src = 'https://connect.facebook.net/en_US/sdk.js';
      el.async = true; el.defer = true; el.crossOrigin = 'anonymous';
      el.onerror = () => { sdk = null; reject(new Error('Meta\'s sign-in could not load. Check nothing is blocking facebook.com and try again.')); };
      document.body.appendChild(el);
    });
  }
  return sdk;
}

/**
 * Meta's popup: the firm signs in to Facebook, picks or registers its number, and Meta hands back a one-off code (the
 * login callback) and the number's IDs (a message from the popup). Both are needed; they arrive in either order.
 */
async function signUpWithMeta(signup: NonNullable<Status['signup']>): Promise<{ code: string; phoneNumberId: string; wabaId: string }> {
  if (signup.standIn) return { code: 'stand-in', phoneNumberId: '100000000000001', wabaId: '100000000000002' };
  const FB = await facebookSdk(signup.appId);
  return new Promise((resolve, reject) => {
    let code: string | null = null;
    let ids: { phoneNumberId: string; wabaId: string } | null = null;
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      if (err) { done = true; window.removeEventListener('message', onMessage); reject(err); return; }
      if (code && ids) { done = true; window.removeEventListener('message', onMessage); resolve({ code, ...ids }); }
    };
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith('facebook.com')) return;
      let data: { type?: string; event?: string; data?: { phone_number_id?: string; waba_id?: string; current_step?: string; error_message?: string } };
      try { data = JSON.parse(event.data as string); } catch { return; }
      if (data.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'FINISH' && data.data?.phone_number_id && data.data.waba_id) { ids = { phoneNumberId: data.data.phone_number_id, wabaId: data.data.waba_id }; finish(); }
      else if (data.event === 'CANCEL') finish(new Error('Meta\'s window was closed before the number was chosen. Connect WhatsApp again when ready.'));
      else if (data.event === 'ERROR') finish(new Error(`Meta: ${data.data?.error_message ?? 'the sign-up did not finish.'}`));
    };
    window.addEventListener('message', onMessage);
    FB.login((r) => {
      code = r.authResponse?.code ?? null;
      if (!code) { finish(new Error('Meta\'s window was closed before the sign-up finished. Connect WhatsApp again when ready.')); return; }
      finish();
      // The number's IDs come by message; give it a moment after the code before calling it lost.
      setTimeout(() => finish(new Error('Meta did not say which number was chosen. Connect WhatsApp again.')), 15_000);
    }, { config_id: signup.configId, response_type: 'code', override_default_response_type: true, extras: { setup: {} } });
  });
}

function ConnectWithMeta({ signup, onDone }: { signup: NonNullable<Status['signup']>; onDone: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div style={{ marginTop: 12 }}>
      <BusyButton className="eg-btn primary" busyLabel="Connecting…" doneLabel="Connected" onClick={async () => {
        try {
          setErr(null);
          const r = await signUpWithMeta(signup);
          await api('/integrations/whatsapp/signup', { method: 'POST', body: JSON.stringify(r) });
          onDone(); return true;
        } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'WhatsApp did not connect.'); onDone(); return false; }
      }}>Connect WhatsApp</BusyButton>
      {err && <div className="eg-err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

function RegisterNumber({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <input className="wa-in" id="wa-pin" aria-label="Two-step PIN" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="Two-step PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} style={{ width: 140 }} />
      <BusyButton className="eg-btn primary" busyLabel="Registering…" doneLabel="Registered" disabled={pin.length > 0 && pin.length !== 6} onClick={async () => {
        try { setErr(null); await api('/integrations/whatsapp/register', { method: 'POST', body: JSON.stringify({ pin: pin || null }) }); onDone(); return true; } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Meta did not register the number.'); return false; }
      }}>Register Number</BusyButton>
      {err && <div className="eg-err" style={{ width: '100%' }}>{err}</div>}
    </div>
  );
}

function FileTo({ m, onDone }: { m: Waiting; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => { api<{ matters: Hit[] }>(`/matters?q=${encodeURIComponent(q.trim())}`).then((r) => setHits((r.matters ?? []).slice(0, 5))).catch(() => setHits([])); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const post = async (body: Record<string, unknown>) => {
    try { setErr(null); await api('/integrations/whatsapp/inbound', { method: 'POST', body: JSON.stringify({ id: m.id, ...body }) }); onDone(); return true; } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not do that.'); return false; }
  };
  return (
    <div className="wa-msg">
      <div style={{ minWidth: 0 }}>
        <b style={{ fontSize: 13 }}>{m.profileName ?? 'Unknown'} · +{m.phone}</b>
        <div className="eg-sub">{new Date(m.receivedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{m.hasFile ? ' · sent a file' : ''}</div>
        {m.body && <div style={{ fontSize: 13, marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</div>}
        {err && <div className="eg-err" style={{ marginTop: 6 }}>{err}</div>}
      </div>
      <div className="acts">
        <input className="wa-in" id={`wa-case-${m.id}`} aria-label="Find the case" placeholder="Case ref or address" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
        <BusyButton className="eg-btn" busyLabel="Setting Aside…" doneLabel="Set Aside" onClick={() => post({ setAside: true })}>Set Aside</BusyButton>
        {hits.length > 0 && (
          <div style={{ display: 'grid', gap: 4, width: '100%' }}>
            {hits.map((h) => (
              <BusyButton key={h.id} className="eg-btn" busyLabel="Filing…" doneLabel="Filed" onClick={() => post({ matterId: h.id })}>File To {h.matterRef}</BusyButton>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function WhatsAppPage() {
  const [s, setS] = useState<Status | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setS(await api<Status>('/integrations/whatsapp'));
      api<{ messages: Waiting[] }>('/integrations/whatsapp/inbound').then((r) => setWaiting(r.messages)).catch(() => setWaiting([]));
      setErr(null);
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Could not read WhatsApp.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const c = s?.connection ?? null;
  const connected = c?.status === 'CONNECTED';
  const registering = c?.status === 'REGISTERING';
  const [ownApp, setOwnApp] = useState(false);

  return (
    <div className="eg" style={{ maxWidth: 1100 }}>
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top">
        <div><h1 className="eg-h1">WhatsApp</h1></div>
        <a className="eg-btn" href={paths.integrations} style={{ gap: 6 }}><ArrowLeft /> Tools</a>
      </div>
      {err && <div className="eg-err">{err}</div>}
      {!s && !err && <div className="eg-sub">Loading…</div>}
      {s && (
        <>
          <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`eg-chip ${connected ? 'ok' : registering ? 'pending' : 'muted'}`}>{connected ? 'Connected' : registering ? 'Registering The Number' : 'Not Connected'}</span>
              {c?.displayPhone && <b>{c.displayPhone}</b>}
              {c?.verifiedName && <span className="eg-sub">{c.verifiedName}</span>}
              {connected && s.canManage && (
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  {!c?.embedded && <button className="eg-btn" type="button" onClick={() => setEditing(!editing)}>{editing ? 'Cancel' : 'Change Details'}</button>}
                  <BusyButton className="eg-btn" busyLabel="Disconnecting…" doneLabel="Disconnected" onClick={async () => { await api('/integrations/whatsapp', { method: 'DELETE' }); await load(); return true; }}>Disconnect</BusyButton>
                </span>
              )}
            </div>
            {registering && c?.statusDetail && <div className="eg-err" style={{ marginTop: 10 }}>{c.statusDetail}</div>}
            {registering && s.canManage && <RegisterNumber onDone={() => void load()} />}
            {!connected && !registering && s.canManage && <BeforeYouStart />}
            {!connected && !registering && s.canManage && s.signup && <ConnectWithMeta signup={s.signup} onDone={() => void load()} />}
            {!connected && !registering && s.canManage && s.signup && (
              <button className="eg-btn" type="button" style={{ marginTop: 10 }} onClick={() => setOwnApp(!ownApp)}>{ownApp ? 'Hide' : 'Use Your Own Meta App'}</button>
            )}
            {!connected && !registering && (!s.signup || ownApp) && <HowToConnect />}
            {!connected && !s.canManage && <p className="eg-sub" style={{ marginTop: 8 }}>An admin at your firm connects WhatsApp.</p>}
            {s.canManage && ((!connected && !registering && (!s.signup || ownApp)) || (editing && !c?.embedded)) && <ConnectForm saved={c} onDone={() => { setEditing(false); void load(); }} />}
            {connected && !c?.embedded && c?.webhookUrl && (
              <>
                <Copy id="wa-webhook" label="Webhook URL (Meta: WhatsApp > Configuration > Callback URL)" value={c.webhookUrl} />
                {c.verifyToken && <Copy id="wa-verify" label="Verify Token" value={c.verifyToken} />}
                <div className="eg-sub" style={{ marginTop: 6 }}>Subscribe the webhook to <b>messages</b>. Each message is checked against your app secret before it is read.</div>
              </>
            )}
          </div>

          {connected && s.canManage && <YourBrand />}

          {connected && (
            <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
              <b>Templates</b>
              {s.templates.map((t) => (
                <div key={t.name} style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <b style={{ fontSize: 13 }}>{t.label}</b>
                    <span className={`eg-chip ${t.status === 'APPROVED' ? 'ok' : t.status?.startsWith('REJECTED') ? 'bad' : 'pending'}`}>{t.status ? TEMPLATE_WORDS[t.status] ?? (t.status.startsWith('REJECTED') ? 'Rejected By Meta' : t.status) : 'Not Submitted'}</span>
                  </div>
                  <blockquote style={{ margin: '6px 0 0', padding: '8px 12px', borderLeft: '3px solid #cbd5e1', fontSize: 13, color: '#0f172a', background: '#f8fafc', maxWidth: 640 }}>{t.body}</blockquote>
                </div>
              ))}
              {s.canManage && s.templates.some((t) => t.status !== 'APPROVED') && (
                <div style={{ marginTop: 12 }}>
                  <BusyButton className="eg-btn" busyLabel="Asking Meta…" doneLabel="Done" onClick={async () => { try { await api('/integrations/whatsapp/template', { method: 'POST' }); await load(); return true; } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Meta did not take the templates.'); return false; } }}>
                    {s.templates.some((t) => t.status) ? 'Check Again' : 'Submit To Meta'}
                  </BusyButton>
                </div>
              )}
            </div>
          )}

          {connected && s.canManage && (
            <div className="eg-card" style={{ padding: 14, marginBottom: 12 }}>
              <b>Send A Test</b>
              <div className="eg-sub" style={{ marginTop: 4, maxWidth: '64ch' }}>Message your firm&apos;s number from your own phone first, then send a test to that phone.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <input className="wa-in" id="wa-test-to" inputMode="tel" placeholder="07700 900123" value={testTo} onChange={(e) => setTestTo(e.target.value)} style={{ width: 200 }} />
                <BusyButton className="eg-btn primary" busyLabel="Sending…" doneLabel="Sent" disabled={testTo.trim().length < 8} onClick={async () => {
                  try { const r = await api<{ sent: string }>('/integrations/whatsapp/test', { method: 'POST', body: JSON.stringify({ to: testTo }) }); setInfo(r.sent === 'template' ? 'Sent the update template.' : 'Sent. Check your phone.'); setErr(null); return true; } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'The test did not send.'); return false; }
                }}>Send Test</BusyButton>
              </div>
              {info && <div className="eg-sub" style={{ marginTop: 6, color: '#166534' }}>{info}</div>}
            </div>
          )}

          {(connected || waiting.length > 0) && (
            <div className="eg-card" style={{ padding: 14 }}>
              <b>From Numbers On No Case</b>
              <div className="eg-sub" style={{ marginTop: 4 }}>A message from a number on one case is filed there and read like an email. These came from numbers on no case, or on more than one.</div>
              {waiting.length === 0 ? <div className="eg-sub" style={{ marginTop: 10 }}>Nothing waiting.</div> : <div style={{ marginTop: 8 }}>{waiting.map((m) => <FileTo key={m.id} m={m} onDone={() => setWaiting((w) => w.filter((x) => x.id !== m.id))} />)}</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
