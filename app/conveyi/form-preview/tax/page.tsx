'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CGT_QUESTIONS, SDLT_IDENTITY, SDLT_QUESTIONS } from '@/lib/tax-questions';

/**
 * The tax questions as the client sees them in their portal, framed in a send's preview on the Tasks list.
 * `?k=sdlt|cgt`. The buttons answer locally; nothing is sent from here.
 */
function Preview() {
  const kind = useSearchParams().get('k') === 'cgt' ? 'cgt' : 'sdlt';
  const qs = kind === 'cgt' ? CGT_QUESTIONS : SDLT_QUESTIONS;
  const [a, setA] = useState<Record<string, boolean>>({});
  return (
    <main className="txp">
      <style>{CSS}</style>
      <div className="card">
        <div className="h">Tax Questions</div>
        <p className="d">{kind === 'cgt' ? 'Two questions about the property, so we can tell you if you need to report the sale to HMRC.' : 'A few questions that decide how much Stamp Duty you pay. Answer for everyone buying.'}</p>
        {qs.map((q) => (
          <div key={q.key} className="q">
            <p>{q.q}</p>
            <div className="yn">
              <button type="button" className={a[q.key] === true ? 'on' : ''} onClick={() => setA({ ...a, [q.key]: true })}>Yes</button>
              <button type="button" className={a[q.key] === false ? 'on' : ''} onClick={() => setA({ ...a, [q.key]: false })}>No</button>
            </div>
          </div>
        ))}
        {kind === 'sdlt' && <div className="q"><p>HMRC also asks for one buyer's details. You can leave these blank and give them to us later.</p>{SDLT_IDENTITY.map((q) => <label key={q.key} className="in">{q.q}<input type={q.type} autoComplete="off" /></label>)}</div>}
        <button type="button" className="send" disabled={qs.some((q) => a[q.key] === undefined)}>Send Answers</button>
      </div>
    </main>
  );
}

export default function TaxQuestionsPreviewPage() {
  return <Suspense fallback={null}><Preview /></Suspense>;
}

const CSS = `
.txp{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;background:#f6f7fb;min-height:100vh;padding:24px 16px;box-sizing:border-box}
.txp .card{max-width:560px;margin:0 auto;background:#fff;border:1px solid #e6e8ee;border-radius:14px;padding:20px}
.txp .h{font-size:19px;font-weight:700;margin:0 0 6px}
.txp .d{font-size:15px;color:#475569;line-height:1.5;margin:0 0 18px}
.txp .q{margin:0 0 16px}
.txp .q p{font-size:15px;line-height:1.45;margin:0 0 8px}
.txp .yn{display:flex;gap:8px}
.txp .yn button{min-width:84px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:10px 16px;font-size:15px;font-weight:600;cursor:pointer;font-family:inherit}
.txp .yn button.on{background:#5A27E0;border-color:#5A27E0;color:#fff}
.txp .in{display:block;font-size:15px;margin:0 0 10px}
.txp .in input{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:11px 12px;font:inherit;border:1px solid #cbd5e1;border-radius:10px}
.txp .send{width:100%;margin-top:6px;border:0;background:#5A27E0;color:#fff;border-radius:10px;padding:12px;font-size:16px;font-weight:600;cursor:pointer;font-family:inherit}
.txp .send:disabled{opacity:.5;cursor:default}
`;
