'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';

/**
 * The client's identity check, as the demo's stand-in provider gives it (a firm with InfoTrack gets InfoTrack's own page).
 * Choose a document, photograph it, take a selfie, done: the same shape as a real provider's flow. The photographs are not
 * sent or stored; finishing records a clear result on the case (lib/server/demo-id-check.ts).
 */
const DOCS = [
  { id: 'passport', label: 'Passport', hint: 'The photo page' },
  { id: 'licence', label: 'Driving Licence', hint: 'The photocard, front' },
  { id: 'id_card', label: 'National ID Card', hint: 'Front and back' },
];
const STEPS = ['Document', 'Photo', 'Selfie', 'Done'];

export default function IdCheckPage() {
  const [step, setStep] = useState(0);
  const [doc, setDoc] = useState<string | null>(null);
  const [docFile, setDocFile] = useState<string | null>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const pick = (e: React.ChangeEvent<HTMLInputElement>, set: (n: string) => void) => { const f = e.target.files?.[0]; if (f) set(f.name); };
  const [failed, setFailed] = useState(false);
  const { ref } = useParams<{ ref: string }>();
  const finish = async () => {
    setWorking(true); setFailed(false);
    // The preview (a fee earner looking at what the client gets) has no case behind it.
    const sent = ref === 'preview' ? true : await fetch(`/api/v1/id-check/${encodeURIComponent(ref)}`, { method: 'POST' }).then((r) => r.ok, () => false);
    setWorking(false);
    if (sent) setStep(3); else setFailed(true);
  };

  return (
    <main className="idc">
      <style>{CSS}</style>
      <div className="card">
        <div className="brand"><span className="mark">✓</span> Secure Identity Check</div>
        <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'on' : ''}><span>{i < step ? '✓' : i + 1}</span>{s}</li>)}</ol>

        {step === 0 && (
          <section>
            <h1>Confirm Your Identity</h1>
            <p>Your solicitor needs to verify who you are before they can act for you. It takes about three minutes.</p>
            <div className="docs">
              {DOCS.map((d) => (
                <button key={d.id} type="button" className={`doc${doc === d.id ? ' on' : ''}`} onClick={() => setDoc(d.id)}>
                  <b>{d.label}</b><span>{d.hint}</span>
                </button>
              ))}
            </div>
            <button type="button" className="go" disabled={!doc} onClick={() => setStep(1)}>Continue</button>
          </section>
        )}

        {step === 1 && (
          <section>
            <h1>Photograph Your {DOCS.find((d) => d.id === doc)?.label}</h1>
            <p>Place it on a flat, dark surface in good light, with all four corners showing and no glare.</p>
            <label className="drop">
              <input type="file" accept="image/*" capture="environment" onChange={(e) => pick(e, setDocFile)} />
              {docFile ? <><b>✓ {docFile}</b><span>Tap to retake</span></> : <><b>Take A Photo Or Upload</b><span>JPG or PNG</span></>}
            </label>
            <div className="row"><button type="button" className="back" onClick={() => setStep(0)}>Back</button><button type="button" className="go" disabled={!docFile} onClick={() => setStep(2)}>Continue</button></div>
          </section>
        )}

        {step === 2 && (
          <section>
            <h1>Take A Selfie</h1>
            <p>We compare it with the photo on your document. Face the camera, remove glasses and hats, and keep a plain background behind you.</p>
            <label className="drop face">
              <input type="file" accept="image/*" capture="user" onChange={(e) => pick(e, setSelfie)} />
              {selfie ? <><b>✓ Selfie taken</b><span>Tap to retake</span></> : <><b>Take A Selfie</b><span>Uses your front camera</span></>}
            </label>
            <div className="row"><button type="button" className="back" onClick={() => setStep(1)}>Back</button><button type="button" className="go" disabled={!selfie || working} onClick={finish}>{working ? 'Checking…' : 'Submit'}</button></div>
            {failed && <p role="alert" style={{ color: '#b91c1c', margin: '14px 0 0' }}>That did not go through. Please try again.</p>}
          </section>
        )}

        {step === 3 && (
          <section className="ok">
            <div className="tick">✓</div>
            <h1>Thank You</h1>
            <p>Your identity check has been submitted. Your solicitor will be told the result, usually within a few minutes. You can close this page.</p>
          </section>
        )}
        <p className="foot">Your details are encrypted and used only to verify your identity for your solicitor, as the Money Laundering Regulations 2017 require.</p>
      </div>
    </main>
  );
}

const CSS = `
.idc{min-height:100vh;background:#f4f6fb;display:flex;justify-content:center;padding:32px 16px;font-family:Inter,system-ui,-apple-system,sans-serif;color:#0f172a}
.idc .card{width:100%;max-width:520px;background:#fff;border:1px solid #e6e8ee;border-radius:16px;padding:28px;box-shadow:0 8px 30px rgba(15,23,42,.06);align-self:flex-start}
.idc .brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;color:#1e3a8a}
.idc .mark{display:inline-flex;width:22px;height:22px;border-radius:6px;background:#1e3a8a;color:#fff;align-items:center;justify-content:center;font-size:13px}
.idc .steps{display:flex;gap:6px;list-style:none;padding:0;margin:20px 0 22px}
.idc .steps li{flex:1;display:flex;align-items:center;gap:6px;font-size:12px;color:#94a3b8;font-weight:600}
.idc .steps li span{display:inline-flex;width:20px;height:20px;border-radius:50%;border:1.5px solid #cbd5e1;align-items:center;justify-content:center;font-size:11px}
.idc .steps li.on{color:#1e3a8a}.idc .steps li.on span{border-color:#1e3a8a;background:#1e3a8a;color:#fff}
.idc .steps li.done{color:#16a34a}.idc .steps li.done span{border-color:#16a34a;background:#16a34a;color:#fff}
.idc h1{font-size:21px;margin:0 0 8px}
.idc p{font-size:14.5px;line-height:1.55;color:#475569;margin:0 0 18px}
.idc .docs{display:grid;gap:10px;margin-bottom:20px}
.idc .doc{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:14px 16px;border:1.5px solid #e2e8f0;border-radius:12px;background:#fff;cursor:pointer;text-align:left;font:inherit}
.idc .doc b{font-size:15px}.idc .doc span{font-size:13px;color:#64748b}
.idc .doc.on{border-color:#1e3a8a;background:#eff4ff}
.idc .drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;height:170px;border:2px dashed #cbd5e1;border-radius:14px;cursor:pointer;margin-bottom:20px;background:#f8fafc}
.idc .drop.face{border-radius:50%;width:190px;height:190px;margin:0 auto 20px}
.idc .drop input{display:none}.idc .drop b{font-size:15px;color:#1e3a8a}.idc .drop span{font-size:12.5px;color:#64748b}
.idc .row{display:flex;gap:10px}
.idc .go{flex:1;width:100%;padding:13px;border:0;border-radius:10px;background:#1e3a8a;color:#fff;font:inherit;font-weight:700;font-size:15px;cursor:pointer}
.idc .go:disabled{opacity:.45;cursor:default}
.idc .back{padding:13px 18px;border:1.5px solid #e2e8f0;border-radius:10px;background:#fff;font:inherit;font-weight:600;cursor:pointer}
.idc .ok{text-align:center}.idc .tick{width:56px;height:56px;border-radius:50%;background:#dcfce7;color:#16a34a;font-size:28px;display:flex;align-items:center;justify-content:center;margin:6px auto 14px}
.idc .foot{margin:22px 0 0;font-size:12px;color:#94a3b8}
`;
