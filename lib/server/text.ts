const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', pound: '£', euro: '€' };
const decodeEntities = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** An email's HTML as a person would read it: paragraphs and line breaks kept, entities decoded. */
export function htmlToText(html?: string): string {
  if (!html) return '';
  if (!/<[a-z][\s\S]*>/i.test(html)) return decodeEntities(html).replace(/\r\n/g, '\n').trim();
  return decodeEntities(
    html
      .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, '\n')
      .replace(/<hr[^>]*>/gi, '\n________________\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The words this email adds, as text: Exchange's uniqueBody when it gave one, otherwise the
 * HTML cut at the reply markers Outlook, Gmail and Apple Mail put in, then the text markers.
 */
export function newWordsOf(message: { uniqueBody?: { content?: string } | null; body?: { content?: string } | null; bodyPreview?: string | null }): string {
  const unique = htmlToText(message.uniqueBody?.content ?? '');
  if (unique.trim()) return unique.trim();
  let html = message.body?.content ?? '';
  const cut = html.search(/<div[^>]+id=["']?(divRplyFwdMsg|appendonsend)|<div[^>]+class=["'][^"']*gmail_quote|<blockquote[^>]+type=["']?cite|<hr[^>]+id=["']?stopSpelling/i);
  if (cut > 0) html = html.slice(0, cut);
  const text = stripQuotedReply(htmlToText(html));
  return text.trim() || (message.bodyPreview ?? '').trim();
}

/** Strip HTML to plain text for AI consumption and email-body persistence. */
export function stripHtml(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Flatten a list of Graph messages into a readable transcript. */
export function threadToText(messages: any[]): string {
  return messages
    .map((m) => {
      const at = m.receivedDateTime ?? m.sentDateTime ?? '';
      const from = m.from?.emailAddress?.address ?? 'unknown';
      const body = stripHtml(m.body?.content);
      return `[${at}] ${from}: ${body}`;
    })
    .join('\n\n');
}

/**
 * Return `desired` if it's free, else the first free `base_N` (macOS-style: name_1, name_2…).
 * `taken` is compared case-insensitively. If `desired` already ends in `_N`, we keep its base
 * and count up from there.
 */
export function uniqueName(taken: Iterable<string>, desired: string): string {
  const set = new Set([...taken].map((s) => s.toLowerCase()));
  const d = (desired || '').trim() || 'Untitled';
  if (!set.has(d.toLowerCase())) return d;
  const m = d.match(/^(.*?)_(\d+)$/);
  const base = m ? m[1] : d;
  let n = m ? parseInt(m[2], 10) : 0;
  let cand: string;
  do { n += 1; cand = `${base}_${n}`; } while (set.has(cand.toLowerCase()));
  return cand;
}

export function rowToSafeTemplate(row: any) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    subjectTemplate: row.subject_template,
    bodyTemplate: row.body_template,
    styleTag: row.style_tag,
    policyTags: row.policy_tags,
    attachDocTemplateIds: row.attach_doc_template_ids ?? [],
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}


/**
 * The new words in a reply: everything before the quoted history ("From: … Sent: …",
 * "-----Original Message-----", "On … wrote:", "> " lines). What was said before is already on
 * the case; reading it again would propose it again.
 */
export function stripQuotedReply(text: string): string {
  const t = text.replace(/\r\n/g, '\n');
  const markers = [
    /\n\s*-{2,}\s*Original Message\s*-{2,}/i,
    /\n\s*From:\s.+\n(?:\s*.+\n){0,4}?\s*(?:Sent|Date):\s/i,
    /\n\s*From:\s[^\n]*<[^>]+>\s*\n/i,
    /\n\s*On\s.{6,120}?\bwrote:\s*\n/i,
    /\n\s*Le\s.{6,120}?\ba écrit\s*:/i,
    /\n\s*>\s?[^\n]*\n(?:\s*>[^\n]*\n?){2,}/,
    /\n_{5,}\s*\n/,
  ];
  let cut = t.length;
  for (const m of markers) {
    const i = t.search(m);
    if (i >= 0 && i < cut) cut = i;
  }
  const head = t.slice(0, cut).trim();
  return head.length ? head : t.trim();
}

/**
 * No em dash in anything a person reads from us: an email, a WhatsApp, a document, an AI draft. Our own words are written
 * without one (tests/unit/app/no-em-dash.test.ts); this catches what we did not write (a firm's template, a model's draft).
 * A spaced en dash doing the same job goes too; a range (10–12) stays.
 */
export function noEmDash(text: string, as: ', ' | ': ' = ', '): string {
  if (!/[—–]|&[mn]dash;|&#821[12];|&#x201[34];/i.test(text)) return text;
  return text
    .replace(/&mdash;|&#8212;|&#x2014;/gi, '—').replace(/&ndash;|&#8211;|&#x2013;/gi, '–')
    .replace(/(\d)[ \t]*—[ \t]*(?=\d)/g, '$1-')
    .replace(/(^|\n|>)([ \t]*)—[ \t]+/g, '$1$2- ')
    .replace(/([,;:.!?])(?:[ \t]*—| –)[ \t]*(?=\S)/g, '$1 ')
    .replace(/[ \t]*—[ \t]*(?=\n|$|<)/g, ',')
    .replace(/[ \t]*—[ \t]*|[ \t]+–[ \t]+(?!\d)/g, as)
    .replace(/—/g, as);
}
/** The same for a model's structured answer: the fields it wrote, never one that quotes a document word for word. */
const WRITTEN = /^(body|explanation|explanations|summary|headline|title|message|reply|subject|draft|paragraph|paragraphs|advice|letter|guide|text_to_send|answer|question|reason|rationale|note|description|lines|sentences|points|next_steps|actions|intro|closing)$/i;
export function plainWords<T>(value: T, key = ''): T {
  if (typeof value === 'string') return (WRITTEN.test(key) ? noEmDash(value) : value) as T;
  if (Array.isArray(value)) return value.map((v) => plainWords(v, key)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plainWords(v, k)])) as T;
  return value;
}

/** How every AI draft is written (docs/spec/wording.md). */
export const REGISTER = 'REGISTER: write as a UK conveyancing solicitor writes: plain, professional, brief. State the fact, then what is needed, then by when, in complete sentences. No pleasantries or reassurance ("good news", "just", "quick", "happy to help", "talk it through", "let us know if you have any questions"), no explanation of why you are asking beyond the rule that requires it, no restating what the reader knows, no three-part lists of clipped phrases, no rhetorical contrasts ("not X, but Y"). Advice from elsewhere is "independent legal advice", never "your own advice".';
