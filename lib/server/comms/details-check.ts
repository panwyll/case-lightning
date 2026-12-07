/**
 * Details match the file (docs/document-rules/outbound.md §0.1): every HM Land Registry title number, postcode, party
 * name and headline figure (price, deposit, advance, balance) an outbound message or document names must be one the
 * case holds. A message naming WYK812054 when the file has WYK812045, or LS6 2QF for a property at LS6 2QE, is held
 * with the reason instead of sent.
 *
 * Pure: the caller loads what the case holds (`KnownDetails`) once per send. The claim patterns and canonical forms are
 * draft-check.ts's, so the report on title's check and this one read a title number or a postcode the same way.
 *
 * Strict on title numbers and postcodes (any not on the file is a problem). Names only where a writer clearly means a
 * party (after Mr/Mrs/Ms/Dr…, or in a "Dear …" line), checked against everyone the file names (parties, the firm and its
 * people, the other side, the lender, contacts): ordinary words, staff and providers are never judged. Money only where
 * the amount is labelled as the price, deposit, advance or balance and the file holds that figure.
 */
import { CLAIM_RE, canon, canonsOf } from '../engine/draft-check';
import { normName } from '../engine/crosscheck';

export interface KnownDetails {
  propertyAddress?: string | null;
  /** HM Land Registry title numbers on the file. Undefined: not loaded, so title numbers are not judged; [] = the file holds none. */
  titleNumbers?: string[];
  /** Other addresses or postcodes the file holds (the firm's own, a party's, a linked sale). */
  addresses?: string[];
  /** Clients, sellers, donors, co-owners, attorneys: the people the case is about. */
  parties?: string[];
  /** Names that may appear and are never judged: the firm, its people, the other side's firm and contact, the lender, agents, providers. */
  others?: string[];
  pricePennies?: number | null;
  depositPennies?: number | null;
  advancePennies?: number | null;
  balancePennies?: number | null;
  /** References that look like title numbers but are not (our matter reference, theirs). */
  refs?: string[];
  /** The fact register: anything it states counts as on the file. */
  facts?: Array<{ key: string; value: string }>;
}

const STREET = /^(street|st|road|rd|lane|ln|avenue|ave|close|way|drive|dr|court|ct|place|pl|gardens|gdns|crescent|grove|terrace|square|hill|park|mews|row|walk|green|parade|rise|view|house|hall|college|chambers)$/i;
const GENERIC_SALUTATION = /^(sir|sirs|madam|sir or madam|colleagues?|all|everyone|there|team|friends?|client|customer|partners?|the partners|occupier|homeowner|applicant|borrower|borrowers|vendor|purchaser|landlord|tenant)$/i;
const TITLE_WORD = /^(mr|mrs|ms|miss|mx|dr|prof|professor|sir|dame|lord|lady|rev)\.?$/i;
const NAME_AFTER_TITLE = /\b(Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Dame|Lord|Lady|Rev)\.?[ \t]+((?:[A-Z][a-zA-Z'’-]+|[A-Z]\.?)(?:[ \t]+(?:[A-Z][a-zA-Z'’-]+|[A-Z]\.?)){0,3})/g;
const DEAR = /(^|\n)[ \t]*Dear[ \t]+([^\n,:]+)/g;

const pretty = (pc: string) => pc.replace(/\s+/g, '').toUpperCase().replace(/^(.+)(\d[A-Z]{2})$/, '$1 $2');
const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const closest = (x: string, pool: string[]): string | null => pool.slice().sort((a, b) => distance(x, a) - distance(x, b))[0] ?? null;

/** Every word of a name, hyphenated parts too, lowercase. */
const words = (s: string): string[] => normName(s).tokens.flatMap((t) => [t, ...t.split(/[-’']/)]).filter((t) => t.length > 1);
/** The words that can stand as a surname: all but a multi-word name's first (its given name). */
const surnameWords = (s: string): string[] => { const t = normName(s).tokens; return (t.length > 1 ? t.slice(1) : t).flatMap((w) => [w, ...w.split(/[-’']/)]).filter((w) => w.length > 1); };

export interface DetailsMismatch { kind: 'title_number' | 'postcode' | 'name' | 'money'; text: string; problem: string }

/** The mismatches, each in plain words ("it names title number WYK812054, the file has WYK812045"). Empty: the details match. */
export function detailsMismatches(text: string, known: KnownDetails): DetailsMismatch[] {
  const out: DetailsMismatch[] = [];
  const add = (m: DetailsMismatch) => { if (!out.some((o) => o.problem === m.problem)) out.push(m); };
  const facts = known.facts ?? [];
  const factCanons = facts.flatMap((f) => canonsOf(f.key, f.value));

  // ── title numbers ──
  const titles = new Set<string>([...(known.titleNumbers ?? []).map(canon.title_number), ...factCanons.filter((c) => c.kind === 'title_number').map((c) => c.canon)]);
  const titlesFromFacts = new Set(facts.filter((f) => /title_number$|title\.number$/i.test(f.key)).map((f) => canon.title_number(f.value)));
  const refs = new Set((known.refs ?? []).map(canon.title_number));
  const judgeTitles = known.titleNumbers !== undefined || titlesFromFacts.size > 0;
  if (judgeTitles) {
    const onFile = [...new Set([...(known.titleNumbers ?? []).map(canon.title_number), ...titlesFromFacts])];
    for (const m of text.matchAll(new RegExp(CLAIM_RE.title_number.source, 'g'))) {
      const t = canon.title_number(m[0]);
      if (titles.has(t) || refs.has(t)) continue;
      const before = text.slice(Math.max(0, (m.index ?? 0) - 30), m.index ?? 0);
      const prefix = t.match(/^[A-Z]+/)?.[0] ?? '';
      const looksLikeTitle = /title/i.test(before) || onFile.some((k) => k.match(/^[A-Z]+/)?.[0] === prefix || distance(k, t) <= 2);
      const otherRef = !/title/i.test(before) && /\b(SRA|ref(erence)?)\b[^.\n]*$/i.test(before);
      if (!looksLikeTitle || otherRef) continue;
      const near = closest(t, onFile);
      add({ kind: 'title_number', text: m[0], problem: near ? `it names title number ${m[0]}, the file has ${near}` : `it names title number ${m[0]}, and the file holds no title number` });
    }
  }

  // ── postcodes ──
  const propertyPc = known.propertyAddress ? [...known.propertyAddress.toUpperCase().matchAll(new RegExp(CLAIM_RE.postcode.source, 'g'))].map((m) => canon.postcode(m[0])) : [];
  const otherPcs = [...(known.addresses ?? []).flatMap((a) => [...a.toUpperCase().matchAll(new RegExp(CLAIM_RE.postcode.source, 'g'))].map((m) => canon.postcode(m[0]))), ...factCanons.filter((c) => c.kind === 'postcode').map((c) => c.canon)];
  const pcs = new Set([...propertyPc, ...otherPcs]);
  if (pcs.size) {
    for (const m of text.matchAll(new RegExp(CLAIM_RE.postcode.source, 'g'))) {
      const p = canon.postcode(m[0]);
      if (pcs.has(p)) continue;
      const shown = pretty(p);
      const prop = propertyPc.length ? closest(p, propertyPc) : null;
      add({ kind: 'postcode', text: m[0], problem: prop ? `it names postcode ${shown}, the property is ${pretty(prop)}` : `it names postcode ${shown}, which is not on the file` });
    }
  }

  // ── names ──
  const parties = (known.parties ?? []).filter((n) => /[a-z]/i.test(n));
  if (parties.length) {
    const factNames = facts.filter((f) => /(buyer|seller|borrower|proprietor|name|client|applicant|lessee|lessor|landlord|tenant|party|purchaser|vendor|transferor|transferee|donor|attorney|director|executor)/i.test(f.key) && /[a-z]/i.test(f.value) && !/\d/.test(f.value)).map((f) => f.value);
    const allNames = [...parties, ...factNames, ...(known.others ?? []), known.propertyAddress ?? '', ...(known.addresses ?? [])].filter(Boolean);
    const anyWord = new Set(allNames.flatMap(words));
    const surnames = new Set([...[...parties, ...factNames].flatMap(surnameWords), ...[...(known.others ?? []), known.propertyAddress ?? '', ...(known.addresses ?? [])].flatMap(words)]);
    const partySurnames = [...new Set(parties.map((p) => normName(p).surname).filter(Boolean))];
    const nickname = (w: string) => [...anyWord].some((k) => k.length >= 3 && w.length >= 3 && (k.startsWith(w) || w.startsWith(k)));
    for (const m of text.matchAll(NAME_AFTER_TITLE)) {
      const toks = m[2].split(/[ \t]+/).filter(Boolean);
      if (toks.length > 1 && STREET.test(toks[1])) continue;
      if (STREET.test(toks[0])) continue;
      const ws = toks.map((t) => t.toLowerCase().replace(/[.’']/g, (c) => (c === '.' ? '' : "'"))).filter((t) => t.length > 1);
      if (!ws.length || ws.some((w) => surnames.has(w) || w.split('-').every((p) => surnames.has(p)))) continue;
      const shown = `${m[1]} ${toks.join(' ')}`;
      const near = closest(ws[ws.length - 1], partySurnames);
      const nearName = near ? parties.find((p) => normName(p).surname === near) : null;
      add({ kind: 'name', text: shown, problem: nearName ? `it names ${shown}, the file has ${nearName}` : `it names ${shown}, who is not on the file` });
    }
    for (const m of text.matchAll(DEAR)) {
      const line = m[2].trim().replace(/[.!;]+$/, '');
      for (const part of line.split(/\s*(?:&|\band\b|\/)\s*/i)) {
        const p = part.trim();
        if (!p || GENERIC_SALUTATION.test(p) || /^(sir|madam)\b/i.test(p)) continue;
        const toks = p.split(/\s+/);
        if (TITLE_WORD.test(toks[0])) continue; // a titled name is judged above
        if (!/^[A-Z]/.test(toks[0])) continue;
        const ws = toks.map((t) => t.toLowerCase().replace(/[^a-z'-]/g, '')).filter((t) => t.length > 1);
        if (!ws.length || ws.some((w) => anyWord.has(w) || nickname(w))) continue;
        add({ kind: 'name', text: p, problem: `it opens "Dear ${p}", and ${p} is not a name on the file (the file has ${parties.join(' and ')})` });
      }
    }
  }

  // ── money: only an amount labelled as the price, deposit, advance or balance, against that figure on the file ──
  const money = (re: RegExp, own: Array<number | null | undefined>) => new Set([...own.filter((x): x is number => x != null && x > 0), ...facts.filter((f) => re.test(f.key)).flatMap((f) => canonsOf(f.key, f.value)).filter((c) => c.kind === 'money').map((c) => Number(c.canon))]);
  const sets: Record<string, { label: string; set: Set<number> }> = {
    price: { label: 'price', set: money(/price|consideration/i, [known.pricePennies]) },
    deposit: { label: 'deposit', set: money(/deposit/i, [known.depositPennies]) },
    advance: { label: 'mortgage advance', set: money(/advance|offer\.amount|loan_amount|mortgage_amount/i, [known.advancePennies]) },
    balance: { label: 'balance', set: money(/balance/i, [known.balancePennies]) },
  };
  const LABEL = /\b(purchase price|sale price|agreed price|price|deposit|mortgage advance|advance|balance(?: due| required| to complete| payable)?)\b/gi;
  const FILLER = /^[\s:=(–—-]*(?:(?:is|of|was|will be|amounts? to|stands at|at|totals?|agreed at|now|due|required|from you|to you|payable)[\s:=(–—-]*)*$/i;
  for (const m of text.matchAll(LABEL)) {
    const start = (m.index ?? 0) + m[0].length;
    const rest = text.slice(start, start + 40);
    // The amount starts within 40 characters of its label; it is read whole from there (a padded statement line puts
    // "£300,000" across the 40th character, and a cut-off "£300,0" is not a different price).
    const at = rest.search(/£\s?\d/);
    const amt = at < 0 ? null : Object.assign(text.slice(start + at).match(/^£\s?\d[\d,]*(?:\.\d{1,2})?/) ?? [''], { index: at });
    if (!amt || !amt[0] || !FILLER.test(rest.slice(0, amt.index))) continue;
    const word = m[1].toLowerCase();
    if (word === 'advance' && /\bin\s+$/i.test(text.slice(Math.max(0, (m.index ?? 0) - 4), m.index ?? 0))) continue;
    // "10% of the price: £30,000" is a share of the figure, not the figure.
    if (/%\s*(?:of\s+)?(?:the\s+)?(?:purchase\s+)?$/i.test(text.slice(Math.max(0, (m.index ?? 0) - 20), m.index ?? 0))) continue;
    const key = /price/.test(word) ? 'price' : /deposit/.test(word) ? 'deposit' : /advance/.test(word) ? 'advance' : 'balance';
    const { label, set } = sets[key];
    if (!set.size) continue;
    const v = Number(canon.money(amt[0]) ?? NaN);
    if (!Number.isFinite(v) || set.has(v)) continue;
    add({ kind: 'money', text: amt[0], problem: `it gives the ${label} as ${amt[0].replace(/\s/g, '')}, the file has ${[...set].map(gbp).join(' or ')}` });
  }
  return out;
}

/** Why a message must not go because its details do not match the file, or null. One line, for the held-message task. */
export function detailsProblem(text: string, known: KnownDetails): string | null {
  const m = detailsMismatches(text, known);
  return m.length ? m.map((x) => x.problem).join('; ') : null;
}
