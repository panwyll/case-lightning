/**
 * Rules on everything that leaves the firm (docs/document-rules/outbound.md): each kind of outbound document or message
 * has its own rule set, the way each inbound document has its own reading rules.
 *
 *   hold    an automatic send stops: the send throws and becomes a send_failed task with the reason (MessageHeldError).
 *   warn    on a document a person approves (the report on title, the completion statement, a proposal): a FLAG line on
 *           the decision's checklist, so Approve needs a reason per warning (warnings.ts).
 *   manual  the engine does not hold the data to check it yet: listed so the reviewer knows to look, never pretended.
 *
 * Pure. The caller loads the case once (state, case record, fact register) and passes the rendered text.
 */
import { CHASES, CLIENT_UPDATES, PARTY_NOTICES, messageProblem, SEARCH_NAMES } from '../comms/templates';
import { detailsMismatches, type KnownDetails } from '../comms/details-check';
import { CLAIM_RE, canon, pointsNotInReport, type RegisterFact } from './draft-check';
import { normName } from './crosscheck';
import { clientMessagesStopped } from './people';
import { notLand, profileOf } from './transactions';
import { computeSdlt } from './sdlt';
import { chargeableConsideration } from './sdlt-facts';
import { certificateOfTitleUnmet } from './machine';
import { awayNow, isLeasehold, isResolved, type DecisionState, type MatterState, type SignedDocument } from './types';

export type OutboundKind =
  | 'report_on_title'
  | 'completion_statement'
  | 'enquiries'
  | 'client_message'
  | 'counterparty_message'
  | 'signing_pack'
  | 'certificate_of_title'
  | 'sdlt_return'
  | 'ap1'
  | 'notice_to_complete'
  | 'memorandum_of_exchange';

export const OUTBOUND_KIND_LABEL: Record<OutboundKind, string> = {
  report_on_title: 'Report on title',
  completion_statement: 'Completion statement',
  enquiries: "Enquiries to the other side's solicitor",
  client_message: 'Client letters, updates, chasers, requests and acknowledgements',
  counterparty_message: 'Updates and notices to the agent, the lender and the other side',
  signing_pack: 'Signing pack',
  certificate_of_title: 'Certificate of title',
  sdlt_return: 'SDLT return',
  ap1: 'AP1 (registration)',
  notice_to_complete: 'Notice to complete',
  memorandum_of_exchange: 'Memorandum of exchange',
};

export type Ev = { text: string; documentId?: string | null; page?: number | null; quote?: string | null };
export type RuleResult = { ok: true; evidence: Ev[] } | { ok: false; problem: string; evidence: Ev[] } | null;
export type Enforce = 'hold' | 'warn' | 'manual';

export interface CaseRecordLite { matterRef?: string | null; propertyAddress: string | null; purchasePricePennies: number | null; buyerNames: string[]; sellerNames: string[]; lender?: string | null }

export interface OutboundCtx {
  /** The message's subject, when it is a message. */
  subject?: string;
  /** The body of the message, or the document's content. */
  text: string;
  /** For a document that goes with a covering message (the report, the completion statement): the message. */
  message?: { subject: string; body: string } | null;
  state: MatterState | null;
  record: CaseRecordLite | null;
  register: RegisterFact[];
  /** Who it goes to: the role and the addresses on it. */
  recipients?: Array<{ role: string; addresses: string[] }>;
  /** Extra names and addresses the file holds that are not in the state (the firm, its people, contacts). */
  known?: Partial<KnownDetails>;
  /** The template it was written from (client and counterparty messages). */
  template?: string | null;
  /** A person or the AI wrote or edited the words (not the template's own). */
  edited?: boolean;
  /** Written to the lender to report something to it (a gifted deposit, extra money): the lender is our client too, and the Handbook requires it to be told where the money comes from. */
  lenderReport?: boolean;
  /** Enquiries: the enquiry being sent. */
  enquiryId?: string | null;
  /** Signing pack: what goes in ink, what electronically, and any deed whose file is not on the case. */
  deeds?: { wet: SignedDocument[]; electronic: SignedDocument[]; missingFiles: SignedDocument[] };
  /** Who signs (the report: the fee earner). */
  signer?: string | null;
  now?: Date;
}

export interface OutboundRule {
  id: string;
  title: string;
  why: string;
  enforce: Enforce;
  /** Where it is enforced today (for the rules page). */
  where?: string;
  check?: (ctx: OutboundCtx) => RuleResult;
}

// ───────────────────────────── helpers ─────────────────────────────

const ok = (...evidence: Ev[]): RuleResult => ({ ok: true, evidence });
const fail = (problem: string, ...evidence: Ev[]): RuleResult => ({ ok: false, problem, evidence });
const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const all = (c: OutboundCtx) => `${c.subject ?? ''}\n${c.text}`;
const sideOf = (s: MatterState | null) => (s ? profileOf(s.transactionType).side : null);
const amountsIn = (text: string): number[] => [...text.matchAll(new RegExp(CLAIM_RE.money.source, 'gi'))].map((m) => Number(canon.money(m[0]))).filter(Number.isFinite);
const datesIn = (text: string): string[] => [...text.matchAll(new RegExp(CLAIM_RE.date.source, 'gi'))].map((m) => canon.date(m[0])).filter((d): d is string => !!d);
const has = (text: string, re: RegExp) => re.test(text);
const factOf = (reg: RegisterFact[], re: RegExp) => reg.find((f) => re.test(f.key) && /^\d+$/.test(f.value.trim())) ?? null;
const factEv = (f: RegisterFact): Ev => ({ text: `${f.documentLabel}${f.page ? ` p.${f.page}` : ''}: ${f.key} ${f.value}`, documentId: f.documentId, page: f.page, quote: f.quote });
const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What the case holds, for the details check: the state, the record, the register and anything the caller adds. */
export function knownDetails(c: Pick<OutboundCtx, 'state' | 'record' | 'register' | 'known'>): KnownDetails {
  const s = c.state;
  const r = c.record;
  const k = c.known ?? {};
  const titles = s ? [s.title.facts?.titleNumber, ...(s.additionalTitles ?? []).map((t) => t.titleNumber), ...(s.title.plans ?? []).map((p) => p.facts.titleNumber)].filter((t): t is string => !!t && /\d/.test(t)) : null;
  const parties = [
    ...(r?.buyerNames ?? []), ...(r?.sellerNames ?? []), ...(s?.partyNames ?? []),
    ...Object.values(s?.partyChecks ?? {}).map((p) => p.label.replace(/\s*\(.*\)\s*$/, '')),
    ...(s?.nameAliases ?? []).flatMap((a) => [a.from, a.to]),
    ...(s?.mortgage.facts?.borrowerNames ?? []), ...(s?.title.facts?.proprietors ?? []), ...(s?.occupiers ?? []),
    ...(k.parties ?? []),
  ].filter(Boolean);
  const others = [r?.lender ?? '', s?.mortgage.facts?.lender ?? '', s?.redemption.lender ?? '', s?.lenderConsent.lender ?? '', s?.title.lease?.landlord ?? '', s?.managementPack.facts?.landlord ?? '', s?.managementPack.facts?.managingAgent ?? '', ...(s?.otherCharges ?? []).map((o) => o.chargee), ...(k.others ?? [])].filter(Boolean);
  return {
    propertyAddress: r?.propertyAddress ?? k.propertyAddress ?? null,
    titleNumbers: titles && (titles.length || s?.title.facts) ? [...titles, ...(k.titleNumbers ?? [])] : k.titleNumbers,
    addresses: [...(s?.title.facts?.proprietorAddresses ?? []), ...(k.addresses ?? [])],
    parties: [...new Set(parties)],
    others: [...new Set(others)],
    pricePennies: r?.purchasePricePennies ?? s?.purchasePricePennies ?? k.pricePennies ?? null,
    depositPennies: s?.deposit.contractPennies ?? k.depositPennies ?? null,
    advancePennies: s?.mortgage.facts?.amountPennies ?? k.advancePennies ?? null,
    balancePennies: k.balancePennies ?? null,
    refs: [r?.matterRef ?? '', ...(k.refs ?? [])].filter(Boolean),
    facts: [...c.register.map((f) => ({ key: f.key, value: f.value })), ...(k.facts ?? [])],
  };
}

// ───────────────────────────── shared rules ─────────────────────────────

const details = (enforce: 'hold' | 'warn', withMessage = false): OutboundRule => ({
  id: 'details_match',
  title: 'Every detail matches the file',
  why: 'A title number, postcode, party name or headline figure that is not the one on the file is the error a client or the other side acts on: HM Land Registry rejects it, money goes to the wrong figure, a letter reaches the wrong person.',
  enforce,
  where: enforce === 'hold' ? 'comms/client-comms.ts (every send), signing.ts' : 'the decision checklist (outboundChecklistFor)',
  check: (c) => {
    const known = knownDetails(c);
    const text = `${all(c)}${withMessage && c.message ? `\n${c.message.subject}\n${c.message.body}` : ''}`;
    const m = detailsMismatches(text, known);
    if (m.length) return fail(`The details do not match the file: ${m.map((x) => x.problem).join('; ')}`, ...m.map((x) => ({ text: x.problem })));
    const said = [known.propertyAddress ? `Property: ${known.propertyAddress}` : null, known.titleNumbers?.length ? `Title: ${known.titleNumbers.join(', ')}` : null, known.parties?.length ? `Parties: ${known.parties.slice(0, 4).join(', ')}` : null].filter((x): x is string => !!x);
    return ok(...said.map((text) => ({ text })));
  },
});

const guard: OutboundRule = {
  id: 'message_guard',
  title: 'The message guard (nothing missing, no leftovers, no £0, no unread document quoted)',
  why: 'The last line of defence between a bad reading or a missing value and someone\'s inbox (templates.ts messageProblem).',
  enforce: 'hold',
  where: 'comms/templates.ts messageProblem, run before every send',
  check: (c) => { const why = messageProblem({ subject: c.subject ?? '', body: c.text }); return why ? fail(`The message looks wrong: ${why}`) : ok({ text: 'Nothing missing or left over' }); },
};

/** Draft and internal markers: what a reviewer needs, never what a recipient reads. */
const MARKERS: Array<[RegExp, string]> = [
  [/\[NOT ON FILE:/, 'a [NOT ON FILE: …] marker'],
  [/\[CONVEYANCER TO CONFIRM\]/, 'a [CONVEYANCER TO CONFIRM] gap'],
  [/\[TO CONFIRM\]/, 'a [TO CONFIRM] line'],
  [/\(DRAFT\b[^)\n]*\)|^.*\bDRAFT\b.*requires conveyancer approval/im, 'the DRAFT heading'],
  [/^\s*(SOURCES|NOT FROM THE FILE|POINTS FOR THE CONVEYANCER TO CONFIRM)\s*$/m, 'the reviewer\'s source lists'],
  [/[^\s[]\s?\[\d+(?:,\s?\d+)*\](?=[\s.,;]|$)/m, '[n] citation markers'],
  [/\bISS-\d|\b[A-Z0-9]+-F\d\b/, 'an internal key (ISS- or -F)'],
];
const markers = (enforce: Enforce, only?: RegExp[]): OutboundRule => ({
  id: 'no_markers',
  title: 'No draft or internal markers',
  why: 'A [NOT ON FILE] marker, a citation number or an internal key tells the reader the document is a draft or exposes our system; it must never leave the firm.',
  enforce,
  where: 'the send path (hold)',
  check: (c) => {
    const t = all(c);
    const found = MARKERS.filter(([re]) => (!only || only.includes(re)) && re.test(t)).map(([, what]) => what);
    return found.length ? fail(`It still carries ${listOf(found)}`) : ok({ text: 'No draft markers, citation numbers or internal keys' });
  },
});

const rawDate: OutboundRule = {
  id: 'no_raw_dates',
  title: 'No raw ISO dates',
  why: 'A recipient reads "Monday 30 November 2026", never 2026-11-30 (outbound.md §17.3).',
  enforce: 'hold',
  where: 'comms send path',
  check: (c) => { const m = all(c).match(/\b\d{4}-\d{2}-\d{2}\b/); return m ? fail(`It shows a raw date (${m[0]})`) : ok({ text: 'Dates written out' }); },
};

const WRONG_SIDE = (side: string | null, client: boolean): Array<[RegExp, string]> => {
  const out: Array<[RegExp, string]> = [];
  if (client && side === 'seller') out.push([/\byour purchase\b|\bthe seller's solicitor\b/i, 'purchase words on a sale']);
  if (side === 'owner') out.push([/\bexchange\b|\bexchanged\b|\bexchanging\b|seller's solicitor|\byour purchase\b|\byour sale\b/i, 'sale or purchase words on a remortgage or transfer']);
  if (side === 'seller') out.push([/\bwe act for the buyer\b/i, '"we act for the buyer" on a sale']);
  if (side === 'buyer') out.push([/\bwe act for the seller\b/i, '"we act for the seller" on a purchase']);
  return out;
};
const rightSide = (client: boolean): OutboundRule => ({
  id: 'right_side_wording',
  title: 'Right-side wording',
  why: 'A seller told about "your purchase", or a remortgage told about exchange, reads as a letter meant for someone else (outbound.md §16; before this, only tests checked it).',
  enforce: 'hold',
  where: 'comms send path',
  check: (c) => {
    if (!c.state) return null;
    const side = sideOf(c.state);
    const t = all(c);
    for (const [re, what] of WRONG_SIDE(side, client)) { const m = t.match(re); if (m) return fail(`It has ${what} ("${m[0]}")`); }
    return ok({ text: `Written for a ${profileOf(c.state.transactionType).label.toLowerCase()}` });
  },
});

const isClientChase = (c: OutboundCtx) => /^chase_/.test(c.template ?? '') || /^(proof_of_funds_request|id_check_request|request_)/.test(c.template ?? '');
const deathStop: OutboundRule = {
  id: 'death_stop',
  title: 'Nothing to a client who has died',
  why: 'After a death, letters go to the personal representatives by a person, never automatically (outbound.md §0.7 found chases, acknowledgements and the signing pack escaped the stop).',
  enforce: 'hold',
  where: 'comms send path (every client send); the engine also stops status updates and the report',
  check: (c) => { if (!c.state) return null; const why = clientMessagesStopped(c.state); return why ? fail(why) : ok({ text: 'No client has died' }); },
};
const awayStop: OutboundRule = {
  id: 'away_stop',
  title: 'Nothing asked of a client who is away',
  why: 'A chase or a request to a client who told us they are away only annoys them; it waits until they are back.',
  enforce: 'hold',
  where: 'comms send path (client chases and requests)',
  check: (c) => {
    if (!c.state || !isClientChase(c)) return null;
    const w = awayNow(c.state, 'client', c.now ?? new Date());
    return w ? fail(`The client is away until ${w.until}; nothing is asked of them until then`) : ok({ text: 'The client is not away' });
  },
};
const clientAddressed: OutboundRule = {
  id: 'client_address',
  title: 'Sent to a client address on the file',
  why: 'A client message goes only to the client email addresses (or opted-in WhatsApp number) recorded on the case.',
  enforce: 'hold',
  where: 'client-comms.ts deliver (no channel: it throws)',
  check: (c) => {
    const to = (c.recipients ?? []).filter((r) => r.role === 'client');
    if (!c.recipients) return null;
    const addrs = to.flatMap((r) => r.addresses).filter(Boolean);
    // None at all: the delivery itself refuses with "No client channel", whose task says how to add one.
    if (!addrs.length) return null;
    const bad = addrs.filter((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) && !/^\+?[\d\s()-]{7,}$/.test(a));
    return bad.length ? fail(`The client address on the case does not look like an email or a phone number (${bad.join(', ')})`) : ok({ text: `To ${addrs.join(', ')}` });
  },
};
const linkOwed: OutboundRule = {
  id: 'link_owed',
  title: 'Any link or form the client still owes is in it',
  why: 'A chase that does not put the form back in front of them makes them search for an old email (chase-content.ts).',
  enforce: 'hold',
  where: 'comms send path (client chases)',
  check: (c) => {
    const s = c.state;
    if (!s || !/^chase_/.test(c.template ?? '')) return null;
    const t = all(c);
    if (/proof_of_funds/.test(c.template ?? '') && s.proofOfFunds.status === 'requested' && s.proofOfFunds.formUrl) return t.includes(s.proofOfFunds.formUrl) ? ok({ text: 'The proof-of-funds form link is in it' }) : fail('It chases the proof-of-funds form without the form\'s link');
    // A donor's or an attorney's reminder carries their own link, never the client's.
    if (c.template === 'chase_id_documents_party') return s.idCheck.link && t.includes(s.idCheck.link) ? fail('It sends the client\'s own ID check link to someone else') : null;
    if (/id_check|chase_id/.test(c.template ?? '') && s.idCheck.status === 'requested' && s.idCheck.link) return t.includes(s.idCheck.link) ? ok({ text: 'The ID check link is in it' }) : fail('It chases the ID check without the client\'s link');
    return null;
  },
};
const datePromise: OutboundRule = {
  id: 'date_promise',
  title: 'No date the file does not support',
  why: 'A date in words a person or the AI wrote must be one the case holds (a target, the completion date, a chase date, a date on a document): a promised date nobody agreed is the complaint later.',
  enforce: 'hold',
  where: 'comms send path (edited or AI-written messages; the templates\' own dates come from the case)',
  check: (c) => {
    if (!c.edited || !c.state) return null;
    const s = c.state;
    const known = new Set<string>([s.targetExchangeDate, s.targetCompletionDate, s.exchange.completionDate, s.exchange.exchangedAt?.slice(0, 10), s.longStopDate, s.noticeToComplete?.expiresAt.slice(0, 10), ...s.waits.flatMap((w) => [w.openedAt?.slice(0, 10), (w as { nextChaseAt?: string | null }).nextChaseAt?.slice(0, 10)]), ...(s.availability ?? []).flatMap((a) => [a.from, a.until]), ...c.register.flatMap((f) => datesIn(f.value))].filter((d): d is string => !!d));
    const today = (c.now ?? new Date()).toISOString().slice(0, 10);
    const future = datesIn(all(c)).filter((d) => d >= today && !known.has(d));
    return future.length ? fail(`It gives ${listOf([...new Set(future)].map((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })))}, which the case does not hold`) : ok({ text: 'Every date is one the case holds' });
  },
};

/** What a report to the lender has to be able to say: the gift, and where the money comes from (UK Finance Handbook). */
const LENDER_IS_TOLD = new Set(['a gift', 'our client\'s finances']);
/** What the other side, the agent or the lender must never read about our client. */
const CONFIDENTIAL: Array<[RegExp, string]> = [
  [/\bgift(?:ed)?\b|\bgifted deposit\b|\bdonor\b/i, 'a gift'],
  [/\bsource of (?:funds|wealth)\b|\bproof of funds\b|\bbank statements?\b|\bsalary\b|\bsavings\b|\binheritance\b|\bour client'?s finances\b/i, 'our client\'s finances'],
  [/\banti-money laundering\b|\bmoney laundering\b|\bAML\b|\bID check\b|\bidentity check\b|\bsanctions\b|\bPEP\b|\bsuspicious\b|\bfraud\b/i, 'ID/AML'],
  [/\bill(?:ness)?\b|\bdiagnos\w*|\bhospital\w*\b|\bdementia\b|\bcapacity\b|\bdivorc\w*|\bseparat(?:ed|ion)\b|\bbankrupt\w*|\bredundan\w*/i, 'our client\'s circumstances'],
];
const confidential: OutboundRule = {
  id: 'no_confidential',
  title: 'No confidential client information',
  why: 'Our client\'s finances, gifts, source of funds, ID and AML checks, health and reasons are theirs (SRA Code 6.3); the other side, the agent and the lender hear progress only (counterparty-status.ts). A report to the lender may say where the money comes from, gifts included: the Handbook requires it.',
  enforce: 'hold',
  where: 'comms send path (other side, agent, lender)',
  check: (c) => { const t = all(c); const hit = CONFIDENTIAL.filter(([re, w]) => re.test(t) && !(c.lenderReport && LENDER_IS_TOLD.has(w))); return hit.length ? fail(`It mentions ${listOf(hit.map(([, w]) => w))}`, ...hit.map(([re]) => ({ text: t.match(re)![0] }))) : ok({ text: 'Progress only' }); },
};
const tippingOff: OutboundRule = {
  id: 'no_tipping_off',
  title: 'No tipping off on an AML or fraud stop',
  why: 'Telling anyone a file stopped for money laundering or suspected fraud is an offence (POCA 2002 s.333A); after such a stop nothing says why.',
  enforce: 'hold',
  where: 'comms send path; withdrawal notices are never drafted for these reasons (counterparty-status.ts)',
  check: (c) => {
    const s = c.state;
    if (!s) return null;
    const stopped = (s.abandoned && (s.abandoned.reason === 'aml' || s.abandoned.reason === 'fraud_suspected')) || (s.amlHold && s.amlHold.status !== 'granted');
    if (!stopped) return ok({ text: 'No AML or fraud stop on the file' });
    return /launder|suspici|fraud|\bAML\b|\bNCA\b|\bSAR\b|consent|withdraw|not proceed|abort|reason/i.test(all(c)) ? fail('The file is stopped for AML or suspected fraud, and the message says something about why or about the stop') : ok({ text: 'Says nothing about the stop' });
  },
};
const chainRule: OutboundRule = {
  id: 'chain_only_with_consent',
  title: "The client's chain only with their consent",
  why: 'Our client\'s own sale or purchase is theirs to share (shareChain); without it the other side hears nothing about it.',
  enforce: 'hold',
  where: 'comms send path (other side, agent)',
  check: (c) => {
    const s = c.state;
    if (!s || !s.relatedMatter || s.shareChain) return null;
    const m = all(c).match(/\bour client'?s (?:own |related |onward )?(?:sale|purchase)\b|\b(?:related|onward|linked) (?:sale|purchase)\b/i);
    return m ? fail(`It mentions our client's own ${s.relatedMatter.relation} ("${m[0]}") without their consent to share it`) : ok({ text: 'Nothing about our client\'s chain' });
  },
};

// ───────────────────────────── report on title ─────────────────────────────

const strip = (t: string) => t.replace(/\[NOT ON FILE: ([^\]]*)\]/g, '$1').replace(/\s\[\d+(?:,\s?\d+)*\]/g, '');
const SEARCH_WORDS: Record<string, RegExp> = { LLC1: /local (?:land )?(?:charges?|authority)|LLC1/i, CON29: /local authority|CON29/i, DRAINAGE_WATER: /drainage/i, ENVIRONMENTAL: /environmental/i, CHANCEL: /chancel/i, MINING: /mining|coal/i, FLOOD: /flood/i, HIGHWAYS: /highway/i, PLANNING: /planning/i };
const reportCovers = (id: string, title: string, why: string, check: (s: MatterState, t: string, c: OutboundCtx) => RuleResult): OutboundRule => ({ id, title, why, enforce: 'warn', where: 'the report on title decision checklist', check: (c) => (c.state ? check(c.state, strip(c.text), c) : null) });

const REPORT: OutboundRule[] = [
  markers('hold'),
  details('warn'),
  reportCovers('rot_buyers', 'Names every buyer', 'The report is to every client and about each of them.', (s, t) => {
    const names = s.partyNames.length ? s.partyNames : [];
    if (!names.length) return null;
    const missing = names.filter((n) => !t.toLowerCase().includes(normName(n).surname));
    return missing.length ? fail(`It does not name ${listOf(missing)}`) : ok(...names.map((n) => ({ text: n })));
  }),
  reportCovers('rot_property', 'Names the property and its postcode', 'The client must see it is their property.', (_s, t, c) => {
    const a = c.record?.propertyAddress;
    if (!a) return null;
    const pc = a.toUpperCase().match(new RegExp(CLAIM_RE.postcode.source))?.[0];
    const first = a.split(',')[0].trim();
    const missing = [!t.toLowerCase().includes(first.toLowerCase()) ? first : null, pc && !t.toUpperCase().replace(/\s/g, '').includes(pc.replace(/\s/g, '')) ? pc : null].filter(Boolean);
    return missing.length ? fail(`It does not give ${listOf(missing as string[])}`) : ok({ text: a });
  }),
  reportCovers('rot_title_numbers', 'Gives every title number', 'Each title the client buys is reported on by number.', (s, t) => {
    const titles = [s.title.facts?.titleNumber, ...(s.additionalTitles ?? []).map((x) => x.titleNumber)].filter((x): x is string => !!x && /\d/.test(x));
    if (!titles.length) return null;
    const missing = titles.filter((x) => !t.toUpperCase().replace(/\s/g, '').includes(canon.title_number(x)));
    return missing.length ? fail(`It does not give title number ${listOf(missing)}`) : ok(...titles.map((x) => ({ text: x, documentId: s.title.documentId })));
  }),
  reportCovers('rot_price', 'States the price', 'The figure the client is committing to.', (s, t, c) => {
    const p = c.record?.purchasePricePennies ?? s.purchasePricePennies;
    if (!p) return null;
    return amountsIn(t).includes(p) ? ok({ text: gbp(p) }) : fail(`It does not state the price (${gbp(p)})`);
  }),
  reportCovers('rot_deposit', 'States the deposit', 'What the client pays on exchange.', (s, t, c) => {
    const f = factOf(c.register, /^contract\.deposit_pennies$/);
    const d = f ? Number(f.value) : s.deposit.contractPennies ?? null;
    if (!d) return null;
    return amountsIn(t).includes(d) ? ok({ text: gbp(d), ...(f ? factEv(f) : {}) }) : fail(`It does not state the deposit (${gbp(d)})`);
  }),
  reportCovers('rot_lender', 'Names the lender and the advance', 'A mortgaged purchase reports the offer the client relies on.', (s, t) => {
    if (!s.hasLender || !s.mortgage.facts) return null;
    const f = s.mortgage.facts;
    const missing = [f.lender && !t.toLowerCase().includes(f.lender.toLowerCase().split(/\s+/)[0]) ? `the lender (${f.lender})` : null, f.amountPennies && !amountsIn(t).includes(f.amountPennies) ? `the advance (${gbp(f.amountPennies)})` : null].filter((x): x is string => !!x);
    return missing.length ? fail(`It does not give ${listOf(missing)}`) : ok({ text: `${f.lender}${f.amountPennies ? `, ${gbp(f.amountPennies)}` : ''}`, documentId: s.mortgage.documentId });
  }),
  reportCovers('rot_dates', 'Gives the target dates', 'The client plans around exchange and completion.', (s, t) => {
    const want = [s.targetExchangeDate, s.targetCompletionDate].filter((d): d is string => !!d);
    if (!want.length) return null;
    const there = new Set(datesIn(t));
    const missing = want.filter((d) => !there.has(d));
    return missing.length ? fail(`It does not give the target date${missing.length > 1 ? 's' : ''} ${listOf(missing.map((d) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })))}`) : ok(...want.map((d) => ({ text: d })));
  }),
  reportCovers('rot_searches', 'Covers every search returned, by type', 'Each search result is the client\'s to know (property.md 9.4).', (s, t) => {
    const back = Object.values(s.searches).filter((x) => x.status !== 'ordered');
    if (!back.length) return null;
    const missing = back.filter((x) => !(SEARCH_WORDS[x.searchType] ?? new RegExp(x.searchType, 'i')).test(t));
    return missing.length ? fail(`It does not report the ${listOf(missing.map((x) => SEARCH_NAMES[x.searchType] ?? x.searchType))}`) : ok(...back.map((x) => ({ text: SEARCH_NAMES[x.searchType] ?? x.searchType, documentId: x.documentId })));
  }),
  reportCovers('rot_enquiries', 'Covers every enquiry and its reply', 'What was asked and what the seller said is part of the advice.', (s, t) => {
    const q = Object.values(s.enquiries).filter((x) => x.status !== 'withdrawn');
    if (!q.length) return null;
    const missing = pointsNotInReport(t, q.map((x) => x.subject));
    return missing.length ? fail(`It does not cover ${missing.length} enquir${missing.length === 1 ? 'y' : 'ies'}: ${missing.map((m) => m.slice(0, 80)).join('; ')}`) : ok({ text: `${q.length} enquir${q.length === 1 ? 'y' : 'ies'} covered` });
  }),
  reportCovers('rot_title_entries', 'Covers every title entry, the tenure and the class of title', 'Each restriction, charge, covenant and notice binds the client.', (s, t) => {
    const f = s.title.facts;
    if (!f) return null;
    const entries = [...f.restrictions, ...f.charges, ...f.covenants, ...(f.notices ?? [])];
    const missing = pointsNotInReport(t, entries.map((e) => e.text.split(/\s+/).slice(0, 14).join(' ')));
    const gaps = [...missing.map((m) => m.slice(0, 80))];
    if (f.tenure !== 'unknown' && !new RegExp(f.tenure, 'i').test(t)) gaps.push(`the tenure (${f.tenure})`);
    if (f.titleClass && f.titleClass !== 'unknown' && !new RegExp(f.titleClass.replace('_', ' '), 'i').test(t)) gaps.push(`the class of title (${f.titleClass.replace('_', ' ')})`);
    return gaps.length ? fail(`It does not cover ${gaps.join('; ')}`) : ok({ text: `${entries.length} title entr${entries.length === 1 ? 'y' : 'ies'}, ${f.tenure}`, documentId: s.title.documentId });
  }),
  reportCovers('rot_lease', 'Leasehold: the term left, ground rent and review, service charge', 'A short lease, an escalating ground rent or a heavy service charge changes what the client is buying.', (s, t) => {
    if (!isLeasehold(s)) return null;
    const l = s.title.lease ?? s.title.facts?.lease ?? null;
    const gaps: string[] = [];
    if (l?.unexpiredYears && !new RegExp(`\\b${Math.floor(l.unexpiredYears)}\\b`).test(t)) gaps.push(`the unexpired term (${Math.floor(l.unexpiredYears)} years)`);
    if (!l?.unexpiredYears && !/unexpired|years (?:left|remaining)/i.test(t)) gaps.push('the term left');
    if (l?.groundRentPenniesPa != null && !amountsIn(t).includes(l.groundRentPenniesPa) && !/peppercorn/i.test(t)) gaps.push(`the ground rent (${gbp(l.groundRentPenniesPa)} a year)`);
    if (l?.groundRentReview && !/review|increase|doubl/i.test(t)) gaps.push('the ground rent review');
    const sc = s.managementPack.facts?.serviceChargePenniesPa;
    if (sc != null && !amountsIn(t).includes(sc)) gaps.push(`the service charge (${gbp(sc)} a year)`);
    return gaps.length ? fail(`It does not give ${listOf(gaps)}`) : ok({ text: 'Term, ground rent and service charge reported' });
  }),
  reportCovers('rot_mortgage_conditions', 'Every non-standard mortgage condition', 'A special condition the client must meet before the money is released.', (s, t) => {
    const special = (s.mortgage.facts?.conditions ?? []).filter((x) => !x.standard);
    if (!special.length) return null;
    const missing = pointsNotInReport(t, special.map((x) => x.text));
    return missing.length ? fail(`It does not cover ${missing.length} special condition${missing.length === 1 ? '' : 's'}: ${missing.map((m) => m.slice(0, 80)).join('; ')}`) : ok({ text: `${special.length} special condition${special.length === 1 ? '' : 's'}`, documentId: s.mortgage.documentId });
  }),
  reportCovers('rot_survey', 'The survey points the client was told about', 'A legal point the surveyor raised is answered in the report.', (s, t) => {
    const r = s.survey.reports.filter((x) => (x.legalPoints ?? 0) > 0);
    if (!r.length) return null;
    return /survey/i.test(t) ? ok({ text: `${r.length} survey report${r.length === 1 ? '' : 's'} with legal points` }) : fail('The survey raised legal points and the report does not mention the survey');
  }),
  reportCovers('rot_sdlt', 'The SDLT estimate', 'The client must have the tax figure before committing.', (s, t) => {
    if (sideOf(s) !== 'buyer' || notLand(s)) return null;
    const c = chargeableConsideration(s) ?? s.purchasePricePennies;
    if (!c) return null;
    const est = computeSdlt(c, { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false }).totalPennies;
    if (!/stamp duty|SDLT|land transaction tax|LTT/i.test(t)) return fail(`It does not give the SDLT estimate (${gbp(est)})`);
    return amountsIn(t).includes(est) || est === 0 ? ok({ text: `SDLT ${gbp(est)}` }) : fail(`It mentions SDLT but not the engine's estimate (${gbp(est)})`);
  }),
  reportCovers('rot_outstanding', 'Nothing outstanding described as done', 'An interim report names what is still to come; a report never says an outstanding item is back.', (s, t) => {
    const out: string[] = [
      ...Object.values(s.searches).filter((x) => x.status === 'ordered').map((x) => SEARCH_NAMES[x.searchType] ?? x.searchType),
      ...Object.values(s.enquiries).filter((x) => x.status === 'raised').map((x) => `enquiry: ${x.subject.slice(0, 50)}`),
      ...(s.hasLender && !isResolved(s.mortgage.status) ? ['the mortgage offer'] : []),
    ];
    if (!out.length) return ok({ text: 'Nothing outstanding' });
    return /still to come|outstanding|awaiting|not yet|to follow|still waiting|interim/i.test(t) ? ok({ text: `Says what is still to come (${out.length})` }) : fail(`${listOf(out)} ${out.length === 1 ? 'is' : 'are'} still outstanding and the report does not say what is still to come`);
  }),
  reportCovers('rot_addressed', 'Addressed to every client', 'Joint buyers each receive the advice.', (s, t) => {
    if (!s.partyNames.length) return null;
    const head = t.slice(0, 600).toLowerCase();
    const missing = s.partyNames.filter((n) => !normName(n).tokens.some((w) => head.includes(w)));
    return missing.length ? fail(`The opening does not address ${listOf(missing)}`) : ok({ text: s.partyNames.join(' and ') });
  }),
  { id: 'rot_signed', title: 'Signed by a named person at the firm', why: 'Advice is given by a person the client can hold to it.', enforce: 'warn', where: 'the report on title decision checklist', check: (c) => (c.signer === undefined ? null : c.signer ? ok({ text: c.signer }) : fail('No named fee earner on the case to sign it')) },
];

// ───────────────────────────── completion statement ─────────────────────────────

export interface ParsedStatement { rows: Array<{ label: string; pennies: number | null; sign: 1 | -1 | 0 }>; balance: number | null; completionDate: string | null }
const ROW = /^(.*\S)\s{2,}(\(£[\d,]+(?:\.\d{2})?\)|£[\d,]+(?:\.\d{2})?|\[TO CONFIRM\])(?:\s.*)?$/;
export function parseStatement(text: string): ParsedStatement {
  const rows: ParsedStatement['rows'] = [];
  let balance: number | null = null;
  let completionDate: string | null = null;
  for (const raw of strip(text).split('\n')) {
    const line = raw.trimEnd();
    const cd = line.match(/^Completion date:\s*(.+)$/);
    if (cd) { completionDate = canon.date(cd[1].trim()); continue; }
    const m = line.match(ROW);
    if (!m) continue;
    const label = m[1].trim();
    const v = m[2] === '[TO CONFIRM]' ? null : Number(canon.money(m[2].replace(/[()]/g, '')));
    if (/^BALANCE\b/i.test(label)) { balance = v; continue; }
    rows.push({ label, pennies: v, sign: /^Of which\b/i.test(label) ? 0 : m[2].startsWith('(') ? -1 : 1 });
  }
  return { rows, balance, completionDate };
}
const stmt = (id: string, title: string, why: string, check: (p: ParsedStatement, c: OutboundCtx, s: MatterState) => RuleResult, enforce: Enforce = 'warn'): OutboundRule => ({ id, title, why, enforce, where: enforce === 'hold' ? 'the send path (the statement attached to the client message)' : 'the completion statement checklist', check: (c) => (c.state ? check(parseStatement(c.text), c, c.state) : null) });
const row = (p: ParsedStatement, re: RegExp) => p.rows.find((r) => re.test(r.label)) ?? null;

const COMPLETION: OutboundRule[] = [
  stmt('cs_reconciles', 'The figures reconcile', 'The lines must add up to the balance the client is asked for.', (p) => {
    if (p.balance == null) return null;
    const sum = p.rows.filter((r) => r.pennies != null && r.sign !== 0).reduce((a, r) => a + r.sign * (r.pennies as number), 0);
    return sum === p.balance ? ok({ text: `Lines sum to ${gbp(p.balance)}` }) : fail(`The lines add up to ${gbp(sum)} but the balance says ${gbp(p.balance)}`);
  }),
  stmt('cs_price', 'The price is the contract price', 'The figure the contract binds.', (p, c, s) => {
    const r = row(p, /^(Purchase|Sale) price$/);
    const f = factOf(c.register, /^contract\.price_pennies$/);
    const want = f ? Number(f.value) : c.record?.purchasePricePennies ?? s.purchasePricePennies;
    if (!r || r.pennies == null || !want) return null;
    return r.pennies === want ? ok({ text: gbp(want), ...(f ? factEv(f) : {}) }) : fail(`The price is ${gbp(r.pennies)}, the contract says ${gbp(want)}`);
  }),
  stmt('cs_deposit', 'The deposit is the contract deposit, and what was received', 'Credit for the deposit must be what was actually paid under the contract.', (p, c, s) => {
    const r = row(p, /^Less deposit/);
    if (!r || r.pennies == null) return null;
    const f = factOf(c.register, /^contract\.deposit_pennies$/);
    const gaps: string[] = [];
    if (f && Number(f.value) !== r.pennies) gaps.push(`the contract says ${gbp(Number(f.value))}`);
    if (s.deposit.amountPennies != null && s.deposit.amountPennies !== r.pennies) gaps.push(`${gbp(s.deposit.amountPennies)} was received`);
    return gaps.length ? fail(`The deposit is ${gbp(r.pennies)}; ${gaps.join(' and ')}`) : ok({ text: gbp(r.pennies), ...(f ? factEv(f) : {}) });
  }),
  stmt('cs_advance', 'The advance is the mortgage offer\'s', 'The lender sends what the offer says, nothing else.', (p, c, s) => {
    const r = row(p, /^Less mortgage advance/);
    const want = s.mortgage.facts?.amountPennies ?? (factOf(c.register, /^offer\.amount_pennies$/) ? Number(factOf(c.register, /^offer\.amount_pennies$/)!.value) : null);
    if (!r || r.pennies == null || !want) return null;
    return r.pennies === want ? ok({ text: gbp(want), documentId: s.mortgage.documentId }) : fail(`The advance is ${gbp(r.pennies)}, the offer says ${gbp(want)}`);
  }),
  stmt('cs_sdlt', "The SDLT line is the engine's figure for this case (and the return, once filed)", 'Tax on the wrong basis is the client\'s money short or over.', (p, _c, s) => {
    const r = row(p, /^(Stamp Duty Land Tax|Land Transaction Tax)\b/);
    if (!r || r.pennies == null) return null;
    const cons = chargeableConsideration(s) ?? s.purchasePricePennies;
    const est = cons ? computeSdlt(cons, { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false }).totalPennies : null;
    const want = s.sdltFiledPennies ?? est;
    if (want == null) return null;
    return r.pennies === want ? ok({ text: `${gbp(want)}${s.sdltFiledPennies != null ? ' as filed' : ' estimate'}` }) : fail(`The SDLT line is ${gbp(r.pennies)}, the ${s.sdltFiledPennies != null ? 'return filed' : 'estimate on the declared basis'} is ${gbp(want)}`);
  }),
  stmt('cs_completion_date', "The completion date is the contract's", 'Interest and apportionments run to this day.', (p, c, s) => {
    const want = s.exchange.completionDate ?? c.register.find((f) => /^contract\.completion_date$/.test(f.key))?.value ?? null;
    if (!want || !p.completionDate) return null;
    const w = canon.date(want);
    return w === p.completionDate ? ok({ text: w }) : fail(`The completion date is ${p.completionDate}, the contract says ${w}`);
  }),
  stmt('cs_no_to_confirm', 'No [TO CONFIRM] lines when it goes to the client', 'The client pays the balance we tell them; a blank line is money they do not know they owe (outbound.md §2: the draft markers reached the client).', (_p, c) => (/\[TO CONFIRM\]|\[CONVEYANCER TO CONFIRM\]|POINTS FOR THE CONVEYANCER TO CONFIRM|\(DRAFT\b/.test(c.text) ? fail('The statement still has lines to confirm (or its DRAFT heading): fill them in before it goes') : ok({ text: 'Every line filled in' })), 'hold'),
  details('warn'),
  { id: 'cs_fraud_warning', title: 'The bank-fraud warning is in the covering message', why: 'Payment-diversion fraud targets exactly this email (Law Society guidance).', enforce: 'hold', where: 'the send path', check: (c) => (c.message ? (/bank details|fraud|never change|will not change/i.test(c.message.body) ? ok({ text: 'Warning present' }) : fail('The covering message has no bank-fraud warning')) : null) },
  { id: 'cs_balance_requested', title: 'The balance asked for is the statement\'s balance', why: 'The covering message and the statement must ask for the same money.', enforce: 'hold', where: 'the send path', check: (c) => {
    if (!c.message) return null;
    const b = parseStatement(c.text).balance;
    if (b == null) return null;
    const m = detailsMismatches(c.message.body, { balancePennies: b });
    return m.length ? fail(m.map((x) => x.problem).join('; ')) : ok({ text: gbp(b) });
  } },
];

// ───────────────────────────── enquiries ─────────────────────────────

const ENQUIRIES: OutboundRule[] = [
  guard,
  { id: 'enq_numbered', title: 'Each enquiry numbered', why: 'Replies are matched to enquiries by number.', enforce: 'hold', where: 'client-comms.ts sendEnquiries (numbers an unnumbered enquiry)', check: (c) => (/(^|\n)\s*\d+[.)]\s/.test(c.text) ? ok({ text: 'Numbered' }) : fail('The enquiries are not numbered')) },
  { id: 'enq_not_answered', title: 'Not already answered, and not a duplicate of an open enquiry', why: 'Asking again what the seller has answered, or asking twice, wastes the other side\'s time and ours.', enforce: 'hold', where: 'comms send path', check: (c) => {
    const s = c.state;
    if (!s || !c.enquiryId) return null;
    const q = s.enquiries[c.enquiryId];
    if (q && q.status !== 'raised') return fail(`This enquiry is already ${q.status}`);
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const dup = Object.values(s.enquiries).find((o) => o.enquiryId !== c.enquiryId && o.status === 'raised' && q && norm(o.subject) === norm(q.subject));
    return dup ? fail('The same enquiry is already open with the other side') : ok({ text: 'Open and not asked before' });
  } },
  { id: 'enq_addressed', title: "Addressed to the other side's solicitor on the file", why: 'Enquiries go only to the solicitor acting on the other side, at the address on the case.', enforce: 'hold', where: 'client-comms.ts sendEnquiries (no email: it throws)', check: (c) => { if (!c.recipients) return null; const r = c.recipients.find((x) => x.role === 'seller_solicitor'); return r?.addresses.length ? ok({ text: r.addresses.join(', ') }) : fail("There is no email for the other side's solicitor on the case"); } },
  rightSide(false),
  { id: 'enq_references', title: 'Our reference (and theirs, when we have it)', why: 'Their reply must find our file.', enforce: 'hold', where: 'comms send path', check: (c) => { const ref = c.record?.matterRef; if (!ref) return null; return all(c).includes(ref) ? ok({ text: `Our ref ${ref}` }) : fail(`Our reference ${ref} is not on it`); } },
  { id: 'enq_their_reference', title: "The other side's reference", why: 'Their reply must find their file too.', enforce: 'manual', where: "not held: the case does not record the other side's reference yet" },
  details('hold'),
  confidential,
  markers('hold', [MARKERS[6][0]]),
];

// ───────────────────────────── client messages ─────────────────────────────

const CLIENT: OutboundRule[] = [guard, clientAddressed, rightSide(true), rawDate, datePromise, linkOwed, deathStop, awayStop, details('hold'), markers('hold', [MARKERS[6][0], MARKERS[0][0], MARKERS[1][0]])];

// ───────────────────────────── counterparty ─────────────────────────────

const COUNTERPARTY: OutboundRule[] = [guard, confidential, tippingOff, chainRule, rightSide(false), rawDate, details('hold'), markers('hold', [MARKERS[6][0], MARKERS[0][0], MARKERS[1][0]])];

// ───────────────────────────── signing pack ─────────────────────────────

const SIGNING: OutboundRule[] = [
  guard,
  { id: 'sp_files', title: "Each deed's file is on the case", why: 'A letter asking the client to sign a deed that is not attached cannot be acted on.', enforce: 'hold', where: 'signing.ts (a missing file throws)', check: (c) => (c.deeds ? (c.deeds.missingFiles.length ? fail(`Not on the case: ${listOf(c.deeds.missingFiles)}`) : ok({ text: `${[...c.deeds.wet, ...c.deeds.electronic].length} deed(s) on file` })) : null) },
  { id: 'sp_borrowers', title: 'The mortgage deed\'s borrowers are the clients', why: 'The offer and the deed must be in the names of everyone buying; a missing borrower is a deed the lender rejects.', enforce: 'hold', where: 'signing.ts', check: (c) => {
    const s = c.state;
    const deeds = c.deeds ? [...c.deeds.wet, ...c.deeds.electronic] : [];
    if (!s || !deeds.includes('mortgage_deed') || !s.mortgage.facts?.borrowerNames?.length || !s.partyNames.length) return null;
    const off = s.mortgage.facts.borrowerNames.map((n) => normName(n).surname);
    const missing = s.partyNames.filter((n) => !off.includes(normName(n).surname));
    return missing.length ? fail(`The mortgage offer does not name ${listOf(missing)} as a borrower`) : ok({ text: s.mortgage.facts.borrowerNames.join(', '), documentId: s.mortgage.documentId });
  } },
  { id: 'sp_contract_title_agree', title: 'The contract\'s title number and price agree with the official copies and the case', why: 'The TR1 is drawn from these: if they disagree the deed will be wrong.', enforce: 'hold', where: 'signing.ts', check: (c) => {
    const s = c.state;
    const deeds = c.deeds ? [...c.deeds.wet, ...c.deeds.electronic] : [];
    if (!s || !deeds.includes('transfer')) return null;
    const ct = c.register.find((f) => /^contract\.title_number$/.test(f.key));
    const cp = factOf(c.register, /^contract\.price_pennies$/);
    const gaps: string[] = [];
    if (ct && s.title.facts?.titleNumber && canon.title_number(ct.value) !== canon.title_number(s.title.facts.titleNumber)) gaps.push(`the contract's title number ${ct.value} is not the register's ${s.title.facts.titleNumber}`);
    const price = c.record?.purchasePricePennies ?? s.purchasePricePennies;
    if (cp && price && Number(cp.value) !== price) gaps.push(`the contract price ${gbp(Number(cp.value))} is not the case's ${gbp(price)}`);
    if (!ct && !cp) return null;
    return gaps.length ? fail(gaps.join('; ')) : ok(...[ct, cp].filter((f): f is RegisterFact => !!f).map(factEv));
  } },
  { id: 'sp_tr1_content', title: 'The TR1 names the clients, the title number and the price', why: 'The transfer itself must match the official copies and the contract.', enforce: 'manual', where: 'not read: the engine does not read the TR1 before it goes' },
  { id: 'sp_dot_shares', title: 'The declaration of trust shares are the basis the clients chose', why: 'The deed must record what each owner told us.', enforce: 'manual', where: 'not read: the engine does not read the declaration of trust (the basis chosen is on the case, co-owners.ts)' },
  { id: 'sp_witness', title: 'Witness and dating instructions present', why: 'A deed witnessed by a relative or dated by the client is invalid or has to be re-signed.', enforce: 'hold', where: 'signing.ts', check: (c) => {
    if (!c.deeds) return null;
    const inkDeeds = c.deeds.wet.filter((d) => d !== 'contract');
    const gaps: string[] = [];
    if (inkDeeds.length && !/independent adult witness|witness/i.test(c.text)) gaps.push('the witness instructions');
    if (c.deeds.wet.length && !/do not date|not date/i.test(c.text)) gaps.push('the instruction not to date anything');
    return gaps.length ? fail(`It is missing ${listOf(gaps)}`) : ok({ text: 'Witness and dating instructions in the letter' });
  } },
  deathStop,
  details('hold'),
];

// ───────────────────────────── recorded acts ─────────────────────────────

const machineRule = (id: string, title: string, why: string, where: string, check?: OutboundRule['check']): OutboundRule => ({ id, title, why, enforce: 'hold', where, check });
const CERTIFICATE: OutboundRule[] = [
  machineRule('cot_lender', 'Only on a case with a lender, sent by a person, after a resolved offer, once', "The certificate is a solicitor's certificate (Lenders' Handbook Part 1 s.10).", 'machine.ts certificate_of_title_sent'),
  machineRule('cot_unqualified', 'Unqualified: deed held, fresh K16, live OS1, insurance, the balance in, nothing open with the lender', 'The advance is released against it.', 'machine.ts certificateOfTitleUnmet', (c) => { if (!c.state || !c.state.hasLender) return null; const u = certificateOfTitleUnmet(c.state, c.now ?? new Date()); return u.length ? fail(`Still needed: ${u.join('; ')}`) : ok({ text: 'Every condition met' }); }),
  { id: 'cot_deadline', title: 'Sent five working days before completion', why: 'Lenders need it in time to release the advance.', enforce: 'warn', where: 'due.ts (raised 3 days ahead)' },
  { id: 'cot_completion_date', title: "The certificate's completion date is the contract's", why: 'The lender sends the money for that day.', enforce: 'hold', where: 'machine.ts (the recorded date defaults to the exchange completion date)', check: (c) => (c.state?.exchange.completionDate ? ok({ text: c.state.exchange.completionDate }) : null) },
];
const SDLT: OutboundRule[] = [
  machineRule('sdlt_after_completion', 'Only after completion, on a buyer or owner case, once, and not when recorded as not required', 'The return is the buyer\'s.', 'machine.ts sdlt_submitted'),
  { id: 'sdlt_amount', title: 'The amount filed is the computed estimate', why: 'A different figure is the client\'s money short or over (tax.md H3).', enforce: 'warn', where: 'machine.ts sdlt_submitted (a difference of £1 or more raises an issue)', check: (c) => {
    const s = c.state;
    if (!s || s.sdltFiledPennies == null) return null;
    const cons = chargeableConsideration(s);
    if (!cons) return null;
    const est = computeSdlt(cons, { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false }).totalPennies;
    return Math.abs(s.sdltFiledPennies - est) < 100 ? ok({ text: gbp(est) }) : fail(`Filed ${gbp(s.sdltFiledPennies)}, the estimate is ${gbp(est)}`);
  } },
  { id: 'sdlt_deadline', title: 'Filed within 14 days (30 in Wales)', why: 'Late filing is a penalty.', enforce: 'warn', where: 'due.ts / timers' },
];
const AP1: OutboundRule[] = [
  machineRule('ap1_sdlt_first', 'Only after the SDLT return is filed or recorded as not required', 'HM Land Registry needs the SDLT5 with a transfer.', 'machine.ts ap1_submitted'),
  { id: 'ap1_priority', title: 'Lodged within the priority period', why: 'Anything registered after the OS1 expired ranks ahead of the buyer.', enforce: 'warn', where: 'machine.ts ap1_submitted (raises a critical issue when late)' },
  machineRule('ap1_requisitions', 'Not confirmed while a requisition is unanswered', 'Registration is not complete until every requisition is answered.', 'machine.ts ap1_confirmed'),
  { id: 'ap1_applicants', title: 'The applicants are the buyers and the title number is the official copies\'', why: 'A wrong applicant or title number is a requisition or a rejection.', enforce: 'manual', where: 'not checked: the engine does not draft or read the AP1' },
];
const NTC: OutboundRule[] = [
  machineRule('ntc_after_missed', 'Only after exchange and a missed completion date', 'A notice to complete follows a failure to complete.', 'service.ts draftNoticeToComplete'),
  { id: 'ntc_details', title: 'Property, contract date and completion date as on the file', why: 'A notice with the wrong details may be invalid.', enforce: 'warn', where: 'drafted from the case', check: (c) => (c.state ? (detailsMismatches(c.text, knownDetails(c)).length ? fail(detailsMismatches(c.text, knownDetails(c)).map((x) => x.problem).join('; ')) : ok({ text: 'Details from the case' })) : null) },
  { id: 'ntc_service', title: 'Signed, dated and served as the contract allows', why: 'The notice runs from valid service.', enforce: 'manual', where: 'a person signs and serves it' },
];
const MEMO: OutboundRule[] = [
  machineRule('memo_on_exchange', 'Filed on exchange with the formula, the time and who exchanged', 'The memorandum is the record of the contract being made (exchange.md 5.1).', 'service.ts on contracts_exchanged'),
  { id: 'memo_details', title: 'Price, deposit and completion date as agreed', why: 'The memorandum must record the terms exchanged on.', enforce: 'warn', where: 'drafted from the case', check: (c) => (c.state && c.text ? (detailsMismatches(c.text, knownDetails(c)).length ? fail(detailsMismatches(c.text, knownDetails(c)).map((x) => x.problem).join('; ')) : ok({ text: 'Details from the case' })) : null) },
];

export const OUTBOUND_RULES: Record<OutboundKind, OutboundRule[]> = {
  report_on_title: REPORT,
  completion_statement: COMPLETION,
  enquiries: ENQUIRIES,
  client_message: CLIENT,
  counterparty_message: COUNTERPARTY,
  signing_pack: SIGNING,
  certificate_of_title: CERTIFICATE,
  sdlt_return: SDLT,
  ap1: AP1,
  notice_to_complete: NTC,
  memorandum_of_exchange: MEMO,
};

export type OutboundFinding = { id: string; text: string; evidence: Ev[]; enforce: Enforce };
export interface OutboundResult { passed: Array<{ id: string; text: string; evidence: Ev[] }>; problems: OutboundFinding[] }

/**
 * Run a kind's rules. A rule with nothing to run on is neither a pass nor a problem; a manual rule never runs.
 * `opts.skip`: rules a firm switched off for the template this message was written from (Email Templates / Doc Packs,
 * template_rule_off). A rule that can never be turned off (LOCKED_RULES) runs whatever the list says.
 */
export function runOutboundRules(kind: OutboundKind, ctx: OutboundCtx, opts: { skip?: readonly string[] | null } = {}): OutboundResult {
  const passed: OutboundResult['passed'] = [];
  const problems: OutboundFinding[] = [];
  const skip = new Set((opts.skip ?? []).filter((id) => ruleCanBeTurnedOff(id)));
  for (const r of OUTBOUND_RULES[kind]) {
    if (r.enforce === 'manual' || !r.check || skip.has(r.id)) continue;
    let res: RuleResult = null;
    try { res = r.check(ctx); } catch { res = null; }
    if (!res) continue;
    if (res.ok) passed.push({ id: r.id, text: r.title, evidence: res.evidence });
    else problems.push({ id: r.id, text: res.problem, evidence: res.evidence, enforce: r.enforce });
  }
  return { passed, problems };
}

/** The reason a send is held (every 'hold' problem, in one line), or null. Written to sit inside "Not sent: the message looks wrong (…)." */
export function outboundHoldReason(kind: OutboundKind, ctx: OutboundCtx, skip?: readonly string[] | null): string | null {
  const held = runOutboundRules(kind, ctx, { skip }).problems.filter((p) => p.enforce === 'hold');
  if (!held.length) return null;
  return held.map((p) => p.text.replace(/\.$/, '').replace(/\)\./g, ')')).join('; ').replace(/^./, (x) => x.toLowerCase());
}

/** A send the outbound rules would not let go: the same wording as the message guard, so explainSendError reads it. */
export class OutboundHeldError extends Error {
  constructor(public why: string) {
    super(`Not sent: the message looks wrong (${why}). Check it and send it by hand, or fix the case and try again.`);
    this.name = 'MessageHeldError';
  }
}

/** A message written to the lender to tell it something, not a progress update. */
export const isLenderReport = (detail: unknown): boolean => { const d = (detail ?? {}) as { kind?: string; recipientRole?: string }; return d.kind === 'party_message' && d.recipientRole === 'lender'; };

/** Which kind a decision's document or message is, when it is outbound. */
export function outboundKindOf(decision: DecisionState, state: MatterState): OutboundKind | null {
  if (decision.kind === 'report_on_title') return 'report_on_title';
  if (decision.kind !== 'proposal') return null;
  const p = state.proposals[decision.eventId];
  if (!p) return null;
  const d = p.detail as { kind?: string; template?: string; attachDocumentId?: string };
  if (p.action === 'client_update' && d.kind === 'signing_pack') return 'signing_pack';
  if (p.action === 'client_update' && (d.template === 'completion_statement' || /completion_statement/.test(d.template ?? ''))) return 'completion_statement';
  if (p.action === 'client_update' || p.action === 'acknowledgement' && /client/.test(p.subject ?? '')) return 'client_message';
  if (p.action === 'enquiry_draft') return 'enquiries';
  if (p.action === 'counterparty_update' || p.action === 'chase' && d.kind === 'party_message') return 'counterparty_message';
  if (p.action === 'chase') return /client/.test(p.subject ?? '') || /client/.test(String((p.detail as { recipientRole?: string }).recipientRole ?? '')) ? 'client_message' : 'counterparty_message';
  if (p.action === 'acknowledgement') return 'counterparty_message';
  return null;
}

/**
 * The outbound rules on a decision, for its checklist: problems as FLAG lines (the warnings gate then needs a reason
 * per flag before Approve) and passes for the collapsed "checks passed" list. Every problem is a flag here, hold or warn:
 * a person is looking at it before it goes, and a hold would stop the send anyway.
 *
 * `opts.content` is the document's text (the report draft, the completion statement); `opts.message` the message as it
 * would go (subject and body, from the preview). Without the text there is nothing to check and both lists are empty.
 */
export function outboundChecklistFor(
  decision: DecisionState,
  state: MatterState,
  opts: { content?: string | null; message?: { subject: string; body: string } | null; register?: RegisterFact[]; record?: CaseRecordLite | null; known?: Partial<KnownDetails>; signer?: string | null; now?: Date } = {},
): { flags: Array<{ text: string; evidence: Ev[] }>; passed: Array<{ text: string; evidence: Ev[] }> } {
  const kind = outboundKindOf(decision, state);
  if (!kind) return { flags: [], passed: [] };
  const doc = kind === 'report_on_title' || kind === 'completion_statement';
  const text = doc ? opts.content ?? '' : opts.message?.body ?? '';
  if (!text.trim()) return { flags: [], passed: [] };
  const p = state.proposals[decision.eventId];
  const ctx: OutboundCtx = {
    text,
    subject: doc ? undefined : opts.message?.subject,
    message: doc ? opts.message ?? null : null,
    state,
    record: opts.record ?? null,
    register: opts.register ?? [],
    known: opts.known,
    template: (p?.detail as { template?: string } | undefined)?.template ?? null,
    edited: !!(p?.detail as { edited?: unknown } | undefined)?.edited,
    lenderReport: isLenderReport(p?.detail),
    enquiryId: (p?.detail as { enquiryId?: string } | undefined)?.enquiryId ?? null,
    signer: kind === 'report_on_title' ? opts.signer ?? null : undefined,
    now: opts.now,
  };
  const r = runOutboundRules(kind, ctx);
  return { flags: r.problems.map((x) => ({ text: x.text, evidence: x.evidence })), passed: r.passed.map((x) => ({ text: x.text, evidence: x.evidence })) };
}

/** The rule catalogue as plain data, for Tools → Document Rules. */
export function outboundRuleCatalogue(): Array<{ kind: OutboundKind; kindLabel: string; id: string; title: string; why: string; enforce: Enforce; where: string | null }> {
  return (Object.keys(OUTBOUND_RULES) as OutboundKind[]).flatMap((kind) => OUTBOUND_RULES[kind].map((r) => ({ kind, kindLabel: OUTBOUND_KIND_LABEL[kind], id: r.id, title: r.title, why: r.why, enforce: r.enforce, where: r.where ?? null })));
}

// ───────────────────────────── firm templates ─────────────────────────────

/**
 * Rules a firm can never switch off for one of its templates: the message guard, the death stop, tipping off, the
 * details check and the draft markers (outbound.md §0.3). `keeps_placeholders` is the template check that every field
 * the engine fills is still in the words.
 */
export const LOCKED_RULES: readonly string[] = ['message_guard', 'death_stop', 'no_tipping_off', 'details_match', 'no_markers', 'keeps_placeholders'];
export const ruleCanBeTurnedOff = (id: string): boolean => !LOCKED_RULES.includes(id);

/** A rule's title and why, by id (the first kind that has it: the shared rules read the same everywhere). */
export function outboundRuleInfo(id: string): { id: string; title: string; why: string } | null {
  if (id === 'keeps_placeholders') return { id, title: 'Keeps every field the engine fills', why: 'A field the send needs that is no longer in the words, or one nothing fills, leaves a blank or a held message on every case.' };
  for (const list of Object.values(OUTBOUND_RULES)) { const r = list.find((x) => x.id === id); if (r) return { id: r.id, title: r.title, why: r.why }; }
  return null;
}

const ENGINE_KEYS = (): { client: Set<string>; party: Set<string> } => {
  const client = new Set<string>([...Object.keys(CLIENT_UPDATES), ...Object.entries(CHASES).filter(([, t]) => t.channel === 'client').map(([k]) => k), 'ack_client']);
  const party = new Set<string>([...Object.keys(PARTY_NOTICES), ...Object.entries(CHASES).filter(([, t]) => t.channel !== 'client').map(([k]) => k), 'ack_counterparty']);
  return { client, party };
};

/**
 * Which outbound rule set a firm's editable template is checked against.
 *
 *   Engine email templates (category 'Engine', name = the engine's message key): the completion statement's covering
 *   message → completion_statement, the signing pack → signing_pack, the enquiries → enquiries, every other client
 *   letter, update, chaser, request and acknowledgement → client_message, the agent, the lender and the other side →
 *   counterparty_message.
 *   Doc Packs documents (category 'Document', name = the document's name, `sentTo` = who the flow sends it to): the
 *   report on title template → report_on_title, the completion statements → completion_statement, the signing pack
 *   covering letter → signing_pack, letters to the client → client_message, to anyone else → counterparty_message.
 *   A firm's own email template or document the flow never sends: null (not checked).
 */
export function ruleKindForTemplate(category: string, name: string, sentTo?: string | null): OutboundKind | null {
  if (category === 'Engine') {
    const base = name.split('__')[0];
    if (base === 'completion_statement') return 'completion_statement';
    if (base === 'signing_pack') return 'signing_pack';
    if (base === 'enquiries_to_seller_solicitor') return 'enquiries';
    const { client, party } = ENGINE_KEYS();
    if (client.has(name) || client.has(base)) return 'client_message';
    if (party.has(name) || party.has(base)) return 'counterparty_message';
    return null;
  }
  if (category === 'Document') {
    if (name === 'Report on title') return 'report_on_title';
    if (/^Completion statement\b/.test(name)) return 'completion_statement';
    if (name === 'Signing pack covering letter') return 'signing_pack';
    if (!sentTo) return null;
    return /^client/i.test(sentTo) ? 'client_message' : 'counterparty_message';
  }
  return null;
}
