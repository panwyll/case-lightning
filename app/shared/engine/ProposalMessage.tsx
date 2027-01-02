'use client';
import type { ProposalPreview } from './types';

/** What a proposal would actually do, as the thing itself: the email or WhatsApp message and who it goes to, the form, or the order. */
export const PROPOSAL_MESSAGE_CSS = `
.pm{border:1px solid #e6e8ee;border-radius:12px;background:#fff;padding:12px 14px;margin:10px 0}
.pm.warn{border-color:#fbbf24;background:#fffbeb}
.pm .h{font-size:13px;font-weight:700;color:#0f172a}
.pm .s{margin-top:8px;font-size:13.5px;font-weight:700;color:#0f172a}
.pm .b{margin:6px 0 0;font:inherit;font-size:13.5px;line-height:1.55;color:#0f172a;white-space:pre-wrap}
.pm p{margin:6px 0 0;font-size:13px;color:#475569}
.pm .ln{color:#2563eb;text-decoration:underline;text-underline-offset:2px;cursor:default}
.pm a.ln{cursor:pointer}
.pm p.warn{color:#92400e}
`;

/** Who a message goes to, mid-sentence: "The other side's solicitor" reads "the other side's solicitor"; a name stays as it is. */
export const lowerTo = (to: string | null | undefined): string => (to ?? '').replace(/^The /, 'the ').replace(/ · no address on the case$/, '');

/**
 * A link made only when the message goes (the ID check, a secure file link, a form) shows as the link the client taps,
 * not as a bracketed note; real addresses show as links too.
 */
const PENDING_LINK = /\[(?:the )?([a-z ]*?)link, (?:made|created) when this is sent\]/gi;
const LINK_WORDS: Record<string, string> = { check: 'Start your ID check', secure: 'Open your documents', form: 'Open the form' };
function withLinks(body: string) {
  const parts: Array<string | { text: string; pending: boolean }> = [];
  const re = new RegExp(`${PENDING_LINK.source}|https?://\\S+`, 'gi');
  let at = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m.index > at) parts.push(body.slice(at, m.index));
    const pending = m[0].startsWith('[');
    const key = (m[1] ?? '').trim().split(' ').pop() ?? '';
    parts.push({ text: pending ? LINK_WORDS[key] ?? 'Open the secure link' : m[0], pending });
    at = m.index + m[0].length;
  }
  if (at < body.length) parts.push(body.slice(at));
  return parts.map((p, i) => (typeof p === 'string' ? p : p.pending ? <span key={i} className="ln" title="The link is made when this is sent">{p.text}</span> : <a key={i} className="ln" href={p.text} target="_blank" rel="noreferrer">{p.text}</a>));
}

export function ProposalMessage({ msg }: { msg: ProposalPreview }) {
  if (msg.kind === 'action') {
    return (
      <div className="pm" aria-label="What would be done">
        <div className="h">{msg.title}</div>
        {msg.lines.map((l, i) => <pre key={i} className="b">{l}</pre>)}
      </div>
    );
  }
  const none = msg.channel === 'none';
  return (
    <div className={`pm${none ? ' warn' : ''}`} aria-label="What would be sent">
      <div className="h">{msg.kind === 'form' ? 'Email to' : msg.channel === 'whatsapp' ? 'WhatsApp to' : msg.channel === 'draft' ? 'Email drafted in Outlook to' : 'Email to'} {lowerTo(msg.to)}</div>
      {none && <p className="warn">No email address for {lowerTo(msg.to)} yet. Add it to the case's contacts, then approve.</p>}
      <div className="s">{msg.subject}</div>
      <pre className="b">{withLinks(msg.body)}</pre>
    </div>
  );
}
