/**
 * The WhatsApp version of an email to a client (docs/whatsapp.md "Sending"): short enough to read in a notification.
 * The subject in bold, the opening point, every link (a form, the portal), any warning about bank details, and a line
 * saying the full message is in their email. No greeting, no sign-off, no signature. The email always goes too when the
 * client has an email address (client-comms.ts deliver); with none, WhatsApp carries the whole message instead.
 */

const URL = /https?:\/\/\S+/;
/** A warning a client must not miss, whatever else is cut: bank details, money by email. */
const WARNING = /\b(bank details|never send money|never act on bank details|check them with us by phone)\b/i;
const GREETING = /^(hello|hi|dear|good (morning|afternoon|evening))\b[^\n]*,?\s*$/i;
const SIGN_OFF = /^(kind regards|best regards|regards|yours sincerely|yours faithfully|many thanks|thanks|best wishes),?\s*$/i;
const MAX_OPENING = 280;

/** The opening point: the first paragraph, cut to its first two sentences when long. */
function opening(paragraph: string): string {
  const flat = paragraph.replace(/\s*\n\s*/g, ' ').trim();
  if (flat.length <= MAX_OPENING) return flat;
  const sentences = flat.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [flat];
  let out = '';
  for (const s of sentences) {
    if ((out + s).length > MAX_OPENING && out) break;
    out += s;
  }
  return (out || flat.slice(0, MAX_OPENING)).trim();
}

export function chatVersion(input: { subject: string | null; body: string; signer?: string | null; firm?: string | null }): string {
  const lines = input.body.replace(/\r/g, '').split('\n');
  // Up to the sign-off, or to the signature block (the signer's or the firm's name on a line of its own).
  const names = [input.signer, input.firm].filter((n): n is string => !!n && !!n.trim()).map((n) => n.trim().toLowerCase());
  let end = lines.findIndex((l) => SIGN_OFF.test(l.trim()) || names.includes(l.trim().toLowerCase()));
  if (end < 0) end = lines.length;
  // The signer's name sits on the line above the firm's: a short line of its own, straight after the words.
  else if (end > 0 && lines[end - 1].trim() && lines[end - 1].trim().length < 40 && !/[.:!?]$/.test(lines[end - 1].trim()) && !SIGN_OFF.test(lines[end].trim())) end -= 1;
  const paras = lines.slice(0, end).join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !GREETING.test(p));
  if (!paras.length) return input.body.trim();
  const kept: string[] = [opening(paras[0])];
  for (const p of paras.slice(1)) {
    // A link goes with the words that introduce it ("Please complete our form: <link>").
    if (URL.test(p)) kept.push(p.split('\n').filter((l) => URL.test(l) || l.trim().endsWith(':')).join('\n').trim());
    else if (WARNING.test(p)) kept.push(opening(p));
  }
  if (URL.test(paras[0]) && kept[0] !== paras[0]) kept.push(...(paras[0].match(new RegExp(URL, 'g')) ?? []));
  const head = input.subject?.trim() ? `*${input.subject.trim()}*` : null;
  return [head, ...kept, 'The full details are in your email.'].filter(Boolean).join('\n\n');
}
