'use client';
/**
 * Setting up a new firm, in the order its records deserve. First, where it keeps its cases. A firm on a case system we
 * connect to (InTouch, LEAP) connects it before anything else: those cases are the record. Its mailbox is then matched to
 * them, each thread filed to its case, and anything in the email that isn't in the case system is shown apart for a
 * person to decide. A firm with no case system has its cases found in its email (onboarding.ts). Cases that might be one
 * case found twice are put to the admin as Same Case? (case-match.ts), never merged on a guess.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/app/shared/engine/api';
import { ENGINE_CSS } from '@/app/shared/engine/ui';
import { BusyButton } from '@/app/shared/engine/BusyButton';
import MailboxScan from '../admin/MailboxScan';
import { paths } from '@/lib/paths';

type System = 'intouch' | 'leap' | 'clio' | 'actionstep' | 'other' | 'none';
interface Status { caseSystem: System | null; systemConnected: boolean; systemCases: number; email: 'forward' | 'history' | 'scan' | null }
interface Side { id: string; ref: string; address: string | null; names: string[] }
interface Pair { keep: Side; other: Side }

const CHOICES: Array<[System, string]> = [['intouch', 'InTouch'], ['leap', 'LEAP'], ['clio', 'Clio'], ['actionstep', 'Actionstep'], ['other', 'Another System'], ['none', 'Just Email']];
const NAME: Record<string, string> = { intouch: 'InTouch', leap: 'LEAP', clio: 'Clio', actionstep: 'Actionstep' };
const HREF: Record<string, string> = { intouch: `${paths.integrations}/intouch`, leap: paths.leap, clio: `${paths.integrations}/clio`, actionstep: `${paths.integrations}/actionstep` };

const CSS = `
.su{max-width:860px}
.su-card{background:#fff;border:1px solid #e8eaf0;border-radius:12px;padding:16px;margin-bottom:12px}
.su-h{font-size:15px;font-weight:800;color:#0f172a;margin:0}
.su-p{font-size:13.5px;color:#475569;line-height:1.55;margin:4px 0 0;max-width:64ch}
.su-choices{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.su-choice{font:inherit;font-size:13px;font-weight:700;padding:9px 14px;border-radius:9px;border:1px solid #d0d5dd;background:#fff;color:#0f172a;cursor:pointer}
.su-choice[aria-pressed="true"]{border-color:#5A27E0;background:#f5f0ff;color:#3b1a9a}
.su-choice:focus-visible{outline:2px solid #5A27E0;outline-offset:2px}
.su-step{display:flex;gap:10px;align-items:baseline}
.su-n{flex:none;width:22px;height:22px;border-radius:50%;background:#0f172a;color:#fff;font-size:12px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
.su-n.done{background:#16a34a}
.su-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:10px 14px;align-items:center;padding:10px 0;border-top:1px solid #eef2f7}
.su-pair:first-of-type{border-top:0}
.su-side b{display:block;font-size:13px;color:#0f172a}
.su-side span{display:block;font-size:12.5px;color:#64748b}
.su-acts{display:flex;gap:8px;flex-wrap:wrap}
.su-link{font:inherit;font-weight:700;color:#5A27E0;background:none;border:0;padding:0;cursor:pointer;text-decoration:none}
.su-opts{margin:6px 0 0;padding-left:18px;font-size:13.5px;color:#475569;line-height:1.55;max-width:64ch;display:grid;gap:4px}
.su-opts li{display:list-item;list-style:disc}
.su-opts b{color:#0f172a}
@media (max-width:700px){.su-pair{grid-template-columns:1fr}}
`;

export default function SetupPage() {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [saving, setSaving] = useState<System | null>(null);

  const load = useCallback(async () => {
    try {
      setS(await api<Status>('/admin/onboarding'));
      api<{ pairs: Pair[] }>('/matters/same-case').then((r) => setPairs(r.pairs)).catch(() => setPairs([]));
    } catch (e: unknown) {
      if ((e as { status?: number }).status === 403) setForbidden(true);
      else setErr(e instanceof Error ? e.message : 'Could not load your set-up.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const choose = async (system: System) => {
    setSaving(system);
    setErr(null);
    try {
      const r = await api<{ status: Status }>('/admin/onboarding', { method: 'POST', body: JSON.stringify({ action: 'casesystem', caseSystem: system }) });
      setS(r.status);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not save that.');
    } finally {
      setSaving(null);
    }
  };

  const setEmail = async (how: 'forward' | 'history' | 'scan') => {
    try {
      const patch = how === 'scan' ? { emailScan: true } : how === 'history' ? { emailHistory: true, emailForward: false } : { emailForward: true, emailHistory: false };
      const r = await api<{ status: Status }>('/admin/onboarding', { method: 'POST', body: JSON.stringify({ action: 'state', patch }) });
      setS(r.status);
      return true;
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not save that.');
      return false;
    }
  };

  const decide = async (p: Pair, action: 'merge' | 'apart') => {
    try {
      await api('/matters/same-case', { method: 'POST', body: JSON.stringify({ keepId: p.keep.id, otherId: p.other.id, action }) });
      setPairs((all) => all.filter((x) => !(x.keep.id === p.keep.id && x.other.id === p.other.id)));
      return true;
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Could not do that.');
      return false;
    }
  };

  const name = s?.caseSystem ? NAME[s.caseSystem] : undefined;

  return (
    <div className="eg su">
      <style>{ENGINE_CSS + CSS}</style>
      <div className="eg-top"><h1 className="eg-h1">Set Up CONVEYi</h1></div>
      {err && <div className="eg-err" style={{ marginBottom: 12 }}>{err}</div>}
      {forbidden && <div className="su-card"><p className="su-p" style={{ margin: 0 }}>An admin at your firm sets up CONVEYi. Once they have, your cases are on the Caseload.</p></div>}
      {!s && !err && !forbidden && <div className="eg-sub">Loading…</div>}

      {s && (
        <>
          <section className="su-card" aria-labelledby="su-where">
            <h2 className="su-h" id="su-where">Where do you keep your cases?</h2>
            <p className="su-p">If your firm runs its cases in InTouch or LEAP, CONVEYi takes them from there and files your email to them, so no case is made twice.</p>
            <div className="su-choices" role="group" aria-label="Where you keep your cases">
              {CHOICES.map(([key, label]) => (
                <button key={key} id={`su-${key}`} type="button" className="su-choice" aria-pressed={s.caseSystem === key} disabled={!!saving} onClick={() => void choose(key)}>
                  {saving === key ? 'Saving…' : label}
                </button>
              ))}
            </div>
            {s.caseSystem === 'other' && <p className="su-p" style={{ marginTop: 10 }}>CONVEYi can&apos;t connect to it yet, so it finds your cases in your email instead.</p>}
          </section>

          {name && (
            <>
              <section className="su-card">
                <div className="su-step">
                  <span className={`su-n${s.systemConnected ? ' done' : ''}`} aria-hidden="true">1</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 className="su-h">Connect {name}</h2>
                    <p className="su-p">
                      {s.systemConnected
                        ? `${name} is connected. ${s.systemCases} case${s.systemCases === 1 ? ' has' : 's have'} come across with their files.`
                        : `Your cases come across from ${name} with their files. The steps are on the ${name} page.`}
                    </p>
                    <a className={`eg-btn${s.systemConnected ? '' : ' primary'}`} style={{ marginTop: 10, display: 'inline-flex' }} href={HREF[s.caseSystem!]}>
                      {s.systemConnected ? `Open ${name} Settings` : `Connect ${name}`}
                    </a>
                  </div>
                </div>
              </section>
              <section className="su-card">
                <div className="su-step">
                  <span className={`su-n${s.email ? ' done' : ''}`} aria-hidden="true">2</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 className="su-h">Your Email</h2>
                    {!s.systemConnected ? (
                      <p className="su-p">Connect {name} first.</p>
                    ) : (
                      <>
                        <p className="su-p">Outlook is connected through your Microsoft sign-in. From now on, new email is filed to its case in {name} as it arrives, and any it isn&apos;t sure of waits in Email To File for someone to assign. {name} stays the record of where each case is.</p>
                        {!s.email && (
                          <>
                            <p className="su-p" style={{ marginTop: 8 }}>What about the email you already have?</p>
                            <ul className="su-opts">
                              <li><b>Leave it.</b> Only email from now on comes into CONVEYi.</li>
                              <li><b>File the last two weeks by hand.</b> Your inbox from the last 14 days goes into Email To File, each with the case it most likely belongs to, for you to confirm or set aside.</li>
                              <li><b>Scan it.</b> CONVEYi links the threads already under way to their {name} cases, so replies on them are filed too. You check the matches.</li>
                            </ul>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                              <BusyButton className="eg-btn primary" busyLabel="Saving…" doneLabel="Saved" onClick={() => setEmail('forward')}>Use Email From Now On</BusyButton>
                              <BusyButton className="eg-btn" busyLabel="Saving…" doneLabel="Saved" onClick={() => setEmail('history')}>File The Last Two Weeks By Hand</BusyButton>
                              <BusyButton className="eg-btn" busyLabel="Saving…" doneLabel="Saved" onClick={() => setEmail('scan')}>Scan Recent Mail</BusyButton>
                            </div>
                          </>
                        )}
                        {s.email === 'forward' && (
                          <p className="su-p" style={{ marginTop: 8 }}>
                            Done. Your past email is left as it is.
                          </p>
                        )}
                        {s.email === 'history' && (
                          <p className="su-p" style={{ marginTop: 8 }}>
                            The last two weeks of each person&apos;s inbox comes into Email To File when they open it, newest first. Each email shows the case it most likely belongs to. <a className="su-link" href={paths.email}>Open Email To File</a>
                          </p>
                        )}
                        {s.email === 'scan' && <div style={{ marginTop: 10 }}><MailboxScan /></div>}
                      </>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {(s.caseSystem === 'other' || s.caseSystem === 'none') && (
            <section className="su-card">
              <h2 className="su-h">Find Your Live Cases</h2>
              <div style={{ marginTop: 10 }}><MailboxScan onImported={() => void load()} /></div>
            </section>
          )}

          {pairs.length > 0 && (
            <section className="su-card" aria-labelledby="su-same">
              <h2 className="su-h" id="su-same">Same Case?</h2>
              <p className="su-p">Each of these may be one case found twice, once in {name ?? 'your case system'} and once in your email. Merge them and the email case&apos;s emails and files move to the {name ?? 'case system'} one. Keep them apart if they are different cases.</p>
              <div style={{ marginTop: 8 }}>
                {pairs.map((p) => (
                  <div className="su-pair" key={`${p.keep.id}:${p.other.id}`}>
                    <div className="su-side"><b>{p.keep.ref} in {name ?? 'your case system'}</b><span>{p.keep.address ?? 'No address'}</span>{p.keep.names.length > 0 && <span>{p.keep.names.join(', ')}</span>}</div>
                    <div className="su-side"><b>{p.other.ref} from your email</b><span>{p.other.address ?? 'No address'}</span>{p.other.names.length > 0 && <span>{p.other.names.join(', ')}</span>}</div>
                    <div className="su-acts">
                      <BusyButton className="eg-btn primary" busyLabel="Merging…" doneLabel="Merged" onClick={() => decide(p, 'merge')}>Merge</BusyButton>
                      <BusyButton className="eg-btn" busyLabel="Saving…" doneLabel="Kept Apart" onClick={() => decide(p, 'apart')}>Keep Apart</BusyButton>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {s.caseSystem && <a className="eg-btn" href={paths.cases}>Go To Your Cases</a>}
        </>
      )}
    </div>
  );
}
