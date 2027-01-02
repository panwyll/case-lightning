/**
 * The WhatsApp version of an email to a client (docs/whatsapp.md "Sending"): what it is about and what to do, nothing
 * else. The topic in bold ("Searches ordered", not the subject's "Your purchase of 22 Ashgrove Road — "), the opening
 * point, every link (a form: with the words that introduce it; the portal: "Portal: <link>"), and any warning about
 * bank details. No greeting, sign-off or signature, no property address (they know what they are buying), and no
 * line saying the email has more: the email always goes too when the client has an email address
 * (client-comms.ts deliver); with none, WhatsApp carries the whole message instead.
 */

const URL = /https?:\/\/\S+/;
/** A warning a client must not miss, whatever else is cut: bank details, money by email. */
const WARNING = /\b(bank details|never send money|never act on bank details|check them with us by phone)\b/i;
const GREETING = /^(hello|hi|dear|good (morning|afternoon|evening))\b[^\n]*,?\s*$/i;
const SIGN_OFF = /^(kind regards|best regards|regards|yours sincerely|yours faithfully|many thanks|thanks|best wishes),?\s*$/i;
/** The line that introduces the portal link, as emails have written it (client-comms.ts PORTAL_LINE, and before it). */
const PORTAL_LEAD = /^(your portal:|see where things stand[^\n]*:)\s*$/i;
const MAX_OPENING = 280;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

/** The subject's topic: "Your purchase of 22 Ashgrove Road, Leeds LS6 2QE — searches ordered" reads "Searches ordered". */
export function chatTopic(subject: string | null | undefined, property?: string | null): string | null {
  let t = (subject ?? '').trim();
  if (!t) return null;
  t = t.replace(/^your (purchase|sale|remortgage|transfer of equity)( of| in)?\s+/i, '');
  if (property?.trim()) t = t.replace(new RegExp(`^${escape(property.trim())}\\s*`, 'i'), '');
  t = t.replace(/^[^—:]*\d[^—:]*(?:\s—|:)\s+/, '').replace(/^[—:\s]+/, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : null;
}

/** The property out of a sentence: "we have ordered the searches for 22 Ashgrove Road, Leeds LS6 2QE." reads "we have ordered the searches." */
function withoutProperty(text: string, property?: string | null): string {
  const full = property?.trim();
  if (!full) return text;
  const short = full.split(',')[0].trim();
  let out = text;
  for (const p of [full, short]) {
    out = out.replace(new RegExp(`\\s+(on|for|of|at|in respect of)\\s+${escape(p)}(?=[\\s.,;:!?)]|$)`, 'gi'), '');
    out = out.replace(new RegExp(`${escape(p)}`, 'gi'), 'the property');
  }
  return out.replace(/\s+([.,;:!?])/g, '$1');
}

export function chatVersion(input: { subject: string | null; body: string; signer?: string | null; firm?: string | null; property?: string | null }): string {
  const lines = input.body.replace(/\r/g, '').split('\n');
  // Up to the sign-off, or to the signature block (the signer's or the firm's name on a line of its own).
  const names = [input.signer, input.firm].filter((n): n is string => !!n && !!n.trim()).map((n) => n.trim().toLowerCase());
  let end = lines.findIndex((l) => SIGN_OFF.test(l.trim()) || names.includes(l.trim().toLowerCase()));
  if (end < 0) end = lines.length;
  // The signer's name sits on the line above the firm's: a short line of its own, straight after the words.
  else if (end > 0 && lines[end - 1].trim() && lines[end - 1].trim().length < 40 && !/[.:!?]$/.test(lines[end - 1].trim()) && !SIGN_OFF.test(lines[end].trim())) end -= 1;
  const paras = lines.slice(0, end).join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !GREETING.test(p));
  if (!paras.length) return input.body.trim();
  const kept: string[] = [withoutProperty(opening(paras[0]), input.property)];
  for (const p of paras.slice(1)) {
    if (URL.test(p)) {
      const ls = p.split('\n').map((l) => l.trim());
      const url = ls.find((l) => URL.test(l))!.match(URL)![0];
      // The portal: one word and the link. Any other link with the words that introduce it ("Please complete our form: <link>").
      if (ls.some((l) => PORTAL_LEAD.test(l))) kept.push(`Portal: ${url}`);
      else kept.push(withoutProperty(ls.filter((l) => URL.test(l) || l.endsWith(':')).join('\n'), input.property));
    } else if (WARNING.test(p)) kept.push(opening(p));
  }
  if (URL.test(paras[0]) && kept[0] !== paras[0]) kept.push(...(paras[0].match(new RegExp(URL, 'g')) ?? []));
  const topic = chatTopic(input.subject, input.property);
  return [topic ? `*${topic}*` : null, ...kept].filter(Boolean).join('\n\n');
}
