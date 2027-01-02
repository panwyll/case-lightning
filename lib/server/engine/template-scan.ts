/**
 * A firm's template, checked against the outbound rules before it is saved (docs/document-rules/outbound.md §0.3).
 *
 * The words as they stand in the editor are filled in for a sample case (a synthetic MatterState that holds every value
 * the message needs: names, the property, the price, the dates, the links the client owes) and run through the rules
 * for the template's kind (ruleKindForTemplate) plus the message guard. Each problem comes back with the rule, why it
 * exists, and the line of the filled-in text that broke it.
 *
 * Saving is then gated (gateTemplateSave): every failing rule must be fixed, or switched off for this template with a
 * reason. LOCKED_RULES (the guard, the death stop, tipping off, the details check, the draft markers, the fields the
 * engine fills) can never be switched off. A rule switched off that passes again is switched back on at the next save.
 *
 * Pure: no database. The routes load what is stored (the rules switched off) and save what this decides.
 */
import { ACKS, CHASES, CLIENT_UPDATES, PARTY_NOTICES, render, type Template } from '../comms/templates';
import { ProductionChaser, ProductionClientComms, type MatterContactInfo } from '../comms/client-comms';
import { chaseContent } from './chase-content';
import { DEFAULT_SLA } from './sla';
import { computeSdlt } from './sdlt';
import { initialState, type MatterState, type TransactionType } from './types';
import { OUTBOUND_KIND_LABEL, OUTBOUND_RULES, outboundRuleInfo, ruleCanBeTurnedOff, ruleKindForTemplate, runOutboundRules, type CaseRecordLite, type OutboundCtx, type OutboundKind } from './outbound-rules';
import type { KnownDetails } from '../comms/details-check';

export interface ScanProblem { ruleId: string; title: string; why: string; problem: string; line: string | null; locked: boolean }
export interface ScanResult {
  kind: OutboundKind | null;
  kindLabel: string | null;
  problems: ScanProblem[];
  passed: Array<{ ruleId: string; title: string }>;
  /** The words filled in for the sample case, as the rules read them. */
  rendered: { subject: string; body: string };
}
export interface RuleOff { ruleId: string; reason: string }

type Tx = 'purchase' | 'sale' | 'remortgage' | 'transfer';
const TT: Record<Tx, TransactionType> = { purchase: 'freehold_purchase', sale: 'freehold_sale', remortgage: 'remortgage', transfer: 'transfer_of_equity' };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const words = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The sample case every template is filled in for. */
export const SAMPLE = {
  matterRef: 'SMI-OAK',
  propertyAddress: '14 Oak Street, Leeds LS1 2AB',
  clients: ['Anna Smith', 'Ben Smith'],
  sellers: ['Carol Jones'],
  pricePennies: 30_000_000,
  depositPennies: 3_000_000,
  titleNumber: 'WYK812045',
  firmName: 'Your Firm LLP',
  feeEarner: 'Alex Carter',
  otherSide: 'Croft & Hargreaves',
  agent: 'Hunters',
  lender: 'Santander',
  formUrl: 'https://forms.conveyi.app/f/sample-proof-of-funds',
  idLink: 'https://id.conveyi.app/c/sample-identity-check',
} as const;

/** Which kind of case a template is written for: its own variant (`__sale`), else what its built-in subject says. */
function txOf(key: string): Tx {
  const v = key.split('__')[1];
  if (v === 'sale' || v === 'remortgage' || v === 'transfer') return v;
  if (key === 'send_contract_pack') return 'sale';
  const all: Record<string, Template> = { ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS };
  const subj = all[key]?.subject ?? '';
  return /^Your sale of/.test(subj) ? 'sale' : /^Your remortgage/.test(subj) ? 'remortgage' : /^Your transfer of equity/.test(subj) ? 'transfer' : 'purchase';
}

/** A case that holds everything a message needs, for the kind of case given. Dates are ahead of `now`, so they read as promises the case holds. */
export function sampleState(tx: Tx = 'purchase', now = new Date()): MatterState {
  const s = initialState('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001');
  const day = (n: number) => iso(new Date(now.getTime() + n * 86_400_000));
  s.enrolled = true;
  s.transactionType = TT[tx];
  s.stage = 'pre_exchange';
  s.partyNames = [...SAMPLE.clients];
  s.parties = SAMPLE.clients.length;
  s.purchasePricePennies = SAMPLE.pricePennies;
  s.targetExchangeDate = day(21);
  s.targetCompletionDate = day(35);
  s.deposit = { received: false, at: null, contractPennies: tx === 'purchase' ? SAMPLE.depositPennies : null };
  // What the client still owes: the chases must hand them the link again.
  s.proofOfFunds = { ...s.proofOfFunds, status: 'requested', requestedAt: `${day(-6)}T09:00:00.000Z`, formUrl: SAMPLE.formUrl };
  s.idCheck = { ...s.idCheck, status: 'requested', requestedAt: `${day(-6)}T09:00:00.000Z`, link: SAMPLE.idLink } as MatterState['idCheck'];
  s.propertyForms = { ...s.propertyForms, status: tx === 'sale' ? 'requested' : 'not_required', forms: tx === 'sale' ? ['TA6', 'TA10'] : [] } as MatterState['propertyForms'];
  s.signing = { packSentAt: `${day(-3)}T09:00:00.000Z`, documents: ['transfer'], methods: {}, envelopes: {} } as MatterState['signing'];
  return s;
}

const sampleInfo = (tx: Tx, completionDate: string, firmName: string): MatterContactInfo => ({
  matterRef: SAMPLE.matterRef,
  propertyAddress: SAMPLE.propertyAddress,
  firmName,
  feeEarnerName: SAMPLE.feeEarner,
  feeEarnerUserId: null,
  clientFirstName: 'Anna',
  clientEmail: 'anna.smith@example.com',
  clientEmails: ['anna.smith@example.com', 'ben.smith@example.com'],
  transaction: tx,
  clientPhone: null,
  clientWhatsAppOptIn: false,
  contacts: { seller_solicitor: { email: 'conveyancing@croft-hargreaves.example', name: SAMPLE.otherSide }, estate_agent: { email: 'sales@hunters.example', name: SAMPLE.agent }, lender: { email: 'completions@santander.example', name: SAMPLE.lender } },
  completionDate,
});

/** The day the letter is written is a date the case holds (a letter dated {{today}} promises nothing). */
const todayFact = (now: Date) => [{ id: 'sample-today', documentId: '', documentLabel: 'Sample case', key: 'letter.date', value: words(iso(now)), page: null, quote: null }];
const record = (): CaseRecordLite => ({ matterRef: SAMPLE.matterRef, propertyAddress: SAMPLE.propertyAddress, purchasePricePennies: SAMPLE.pricePennies, buyerNames: [...SAMPLE.clients], sellerNames: [...SAMPLE.sellers], lender: SAMPLE.lender });
const known = (firmName: string): Partial<KnownDetails> => ({ titleNumbers: [SAMPLE.titleNumber], others: [firmName, SAMPLE.feeEarner, 'Anna', 'Ben', SAMPLE.otherSide, SAMPLE.agent, SAMPLE.lender] });

/** The values the engine puts in a message's context, as they read for the sample case. */
function sampleContext(key: string, tx: Tx, s: MatterState): Record<string, unknown> {
  const other = tx === 'sale' ? "the buyer's solicitor" : "the seller's solicitor";
  const base = key.split('__')[0];
  // A chase hands back what was asked for (chase-content.ts), from the sample case.
  const waitKey = Object.values(DEFAULT_SLA).find((r) => r.template === base)?.waitKey ?? (base === 'chase_client_funds' ? 'funds' : base === 'chase_exchange_authority' ? 'client_decision' : null);
  const chased = waitKey ? chaseContent(s, waitKey, waitKey === 'search' ? 'LLC1' : null) : {};
  return {
    adviceBody: 'Your surveyor recommends a damp and timber report before you commit. We suggest you arrange it now; we will hold off exchanging until you have read it.',
    agentName: SAMPLE.agent,
    claim: 'you would like to move the completion date back by a week',
    completionLine: s.targetCompletionDate ? `, with completion on ${words(s.targetCompletionDate)} or the date we agree with you` : '',
    conditions: 'the specialist must give 48 hours notice and the seller will be at the property.',
    depositAmount: ` of £${(SAMPLE.depositPennies / 100).toLocaleString('en-GB')}`,
    done: 'title approved',
    doneLine: 'We have reviewed the title to the property and approved it.',
    nextStep: 'Next, we wait for the searches to come back.',
    electronicBlock: '',
    wetBlock: `To sign in ink (the transfer (TR1), attached):\n• Print it single-sided and sign where marked.\n• Sign each deed in the presence of an independent adult witness, who must then sign and add their name and address. A relative, partner or anyone with an interest in the property cannot act as witness.\n• Post the signed originals to:\n${SAMPLE.firmName}\n1 Park Row\nLeeds\n\n`,
    signingIntro: 'Please sign the transfer (TR1) as set out below.',
    enquiries: "1. Please confirm who owns and maintains the boundary fence on the left-hand side.\n2. Please confirm whether any work has been done to the property needing building regulations approval.",
    enquiryLine: tx === 'remortgage' || tx === 'transfer' ? 'We have raised an enquiry about ownership of the left-hand boundary fence and will update you on the reply.' : `We have asked ${other} to confirm ownership of the left-hand boundary fence and will update you on the reply.`,
    fileList: 'the contract',
    fileName: 'Contract.pdf',
    inside: 'the contract for your review',
    clientNames: SAMPLE.clients.join(' and '),
    packList: '• Draft contract\n• Official copies\n• Property information form (TA6)\n• Fittings and contents form (TA10)',
    toFollow: '\n\nTo follow: title plan.',
    password: 'Oak-4821-Leeds',
    formUrl: SAMPLE.formUrl,
    idLinkLine: `Here is your link to the check:\n${SAMPLE.idLink}`,
    leaseholdForms: '',
    lenderLine: '',
    noteToClient: 'Please include the last three months of statements for your savings account.',
    openedAt: `${iso(new Date(Date.now() - 20 * 86_400_000))}T09:00:00.000Z`,
    ageWorkingDays: '14',
    priorChases: 1,
    ourSide: tx === 'sale' ? 'seller' : 'buyer',
    quote: 'the valuation has been delayed',
    saidBy: 'The estate agent',
    specialist: 'damp specialist',
    subject: 'LLC1',
    waitingOn: other,
    waitingFor: 'replies to our enquiries',
    nextChase: words(s.targetExchangeDate ?? iso(new Date())),
    what: 'the signed contract',
    payload: { searchType: 'LLC1', requiredSearches: ['LLC1', 'CON29', 'DRAINAGE_WATER'] },
    searches: ['LLC1', 'CON29', 'DRAINAGE_WATER'],
    ...chased,
  };
}

/** Every value a template's words may name, filled for the sample case, by the same builders the sends use. */
function sampleVars(key: string, tx: Tx, s: MatterState, firmName: string): Record<string, string> {
  const info = sampleInfo(tx, s.targetCompletionDate ?? '', firmName);
  const ctx = sampleContext(key, tx, s);
  const strings = Object.fromEntries(Object.entries(ctx).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  const client = new ProductionClientComms({} as never).vars(info, ctx);
  const chase = (new ProductionChaser({} as never) as unknown as { chaseVars(i: MatterContactInfo, c: Record<string, unknown>): Record<string, string> }).chaseVars(info, ctx);
  const word = tx === 'transfer' ? 'transfer of equity' : tx;
  const party = { matterRef: info.matterRef, address: info.propertyAddress, firmName, feeEarner: SAMPLE.feeEarner, recipientName: SAMPLE.otherSide, solicitorName: SAMPLE.otherSide, completionDate: s.targetCompletionDate ?? '', transaction: word };
  const isClient = ruleKindForTemplate('Engine', key) === 'client_message' || key.split('__')[0] === 'signing_pack' || key.split('__')[0] === 'completion_statement';
  return isClient ? { ...strings, ...chase, ...party, ...client } : { ...strings, ...client, ...party, ...chase, recipientName: SAMPLE.otherSide };
}

/** The completion statement the covering message goes with, reconciled for the sample case. */
function sampleStatement(s: MatterState): string {
  const pad = (l: string, v: string) => `${l.padEnd(52)}${v.padStart(16)}`;
  const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const price = SAMPLE.pricePennies;
  const dep = SAMPLE.depositPennies;
  const balance = price - dep;
  return [`COMPLETION STATEMENT`, `Property: ${SAMPLE.propertyAddress}`, `Completion date: ${words(s.targetCompletionDate ?? iso(new Date()))}`, '', pad('Purchase price', gbp(price)), pad('Less deposit paid on exchange', `(${gbp(dep)})`), '', pad('BALANCE DUE FROM YOU', gbp(balance))].join('\n');
}

/** A report body that covers everything the sample case holds, so a report template is judged on its own words. */
export function sampleReportBody(s: MatterState): string {
  const sdlt = computeSdlt(SAMPLE.pricePennies, { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }).totalPennies;
  const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB')}`;
  return [
    `Dear ${SAMPLE.clients.join(' and ')},`,
    '',
    `This is our report on the title to ${SAMPLE.propertyAddress}, which you are buying for ${gbp(SAMPLE.pricePennies)}. The deposit payable on exchange is ${gbp(SAMPLE.depositPennies)}.`,
    `We are aiming to exchange contracts on ${words(s.targetExchangeDate ?? '')} and to complete on ${words(s.targetCompletionDate ?? '')}.`,
    `Stamp Duty Land Tax on your purchase will be ${gbp(sdlt)}.`,
  ].join('\n');
}

const lines = (subject: string, body: string) => [subject, ...body.split('\n')].map((l) => l.trim()).filter(Boolean);

/** The line that broke a rule: the first line the rule fails on, with the same problem, on its own. Null when the rule is about something missing from the whole. */
function offendingLine(kind: OutboundKind, ruleId: string, problem: string, ctx: OutboundCtx): string | null {
  const rule = OUTBOUND_RULES[kind].find((r) => r.id === ruleId);
  const all = lines(ctx.subject ?? '', ctx.text);
  // A quoted or bracketed piece of the problem ("your purchase", (2026-11-30)) found in a line.
  const bits = [...problem.matchAll(/"([^"]{3,})"|\(([^()]{4,})\)/g)].map((m) => (m[1] ?? m[2]).trim());
  for (const b of bits) { const hit = all.find((l) => l.toLowerCase().includes(b.toLowerCase())); if (hit) return hit; }
  if (!rule?.check) return null;
  const failing = all.filter((l) => { try { const r = rule.check!({ ...ctx, subject: '', text: l, message: ctx.message ? { subject: '', body: l } : ctx.message }); return !!r && !r.ok && r.problem === problem; } catch { return false; } });
  return failing.length && failing.length < all.length ? failing[0] : null;
}

function finish(kind: OutboundKind, ctx: OutboundCtx, pre: ScanProblem[], extraKinds: Array<{ kind: OutboundKind; ctx: OutboundCtx }> = []): Omit<ScanResult, 'rendered'> {
  const problems = [...pre];
  const passed: ScanResult['passed'] = [];
  for (const run of [{ kind, ctx }, ...extraKinds]) {
    const r = runOutboundRules(run.kind, run.ctx);
    for (const p of r.problems) {
      if (problems.some((x) => x.ruleId === p.id)) continue;
      const info = outboundRuleInfo(p.id);
      problems.push({ ruleId: p.id, title: info?.title ?? p.id, why: info?.why ?? '', problem: p.text, line: offendingLine(run.kind, p.id, p.text, run.ctx), locked: !ruleCanBeTurnedOff(p.id) });
    }
    for (const x of r.passed) if (!passed.some((y) => y.ruleId === x.id)) passed.push({ ruleId: x.id, title: x.text });
  }
  // A rule that failed in one run is not also listed as passed.
  return { kind, kindLabel: OUTBOUND_KIND_LABEL[kind], problems: problems.sort((a, b) => Number(b.locked) - Number(a.locked)), passed: passed.filter((x) => !problems.some((p) => p.ruleId === x.ruleId)) };
}

const fieldsOf = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);

/**
 * An Engine email template (by its key) checked against its rules, with the subject and body as they stand in the editor.
 * Null kind: a firm's own template the engine never sends; nothing to check.
 */
export function scanEmailTemplate(input: { category: string; name: string; subject: string; body: string; firmName?: string | null; now?: Date }): ScanResult {
  const kind = ruleKindForTemplate(input.category, input.name);
  if (!kind || input.category !== 'Engine') return { kind: null, kindLabel: null, problems: [], passed: [], rendered: { subject: input.subject, body: input.body } };
  const now = input.now ?? new Date();
  const firmName = input.firmName?.trim() || SAMPLE.firmName;
  const tx = txOf(input.name);
  const s = sampleState(tx, now);
  const all: Record<string, Template> = { ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS };
  const builtIn = all[input.name] ?? all[input.name.split('__')[0]] ?? null;
  // The fields the engine fills must stay; a field the built-in does not use is filled by nothing (resolveTemplate holds such a send).
  const text = `${input.subject}\n${input.body}`;
  const own = [...new Set(fieldsOf(text))];
  const builtInFields = new Set(builtIn ? [...fieldsOf(builtIn.subject), ...fieldsOf(builtIn.body)] : []);
  const removed = (builtIn?.requires ?? []).filter((k) => !own.includes(k));
  const vars = sampleVars(input.name, tx, s, firmName);
  const unknown = own.filter((f) => !builtInFields.has(f) && !(f in vars));
  // A reply to the client's email is the person's or the AI's words under the template's greeting: judged with a sample reply in it.
  const body = input.name === 'email_reply' ? `${input.body.trimEnd()}\n\nThe searches are back and we are reviewing them now. We will write to you this week with what they show.\n\n${SAMPLE.feeEarner}` : input.body;
  const t: Template = { key: input.name, channel: builtIn?.channel ?? 'client', subject: input.subject || builtIn?.subject || '', body, requires: [...(builtIn?.requires ?? []), ...unknown] };
  const r = render(t, vars);
  const pre: ScanProblem[] = [];
  const kp = outboundRuleInfo('keeps_placeholders')!;
  if (removed.length) pre.push({ ruleId: 'keeps_placeholders', title: kp.title, why: kp.why, problem: `The engine fills ${removed.map((k) => `{{${k}}}`).join(', ')} when it sends this; it is no longer in the words`, line: null, locked: true });
  if (unknown.length) pre.push({ ruleId: 'keeps_placeholders', title: kp.title, why: kp.why, problem: `Nothing fills ${unknown.map((k) => `{{${k}}}`).join(', ')} on this message, so it would go out blank`, line: lines(input.subject, input.body).find((l) => unknown.some((u) => l.includes(`{{${u}}}`))) ?? null, locked: true });
  const merged = pre.length > 1 ? [{ ...pre[0], problem: `${pre[0].problem}; ${pre[1].problem.charAt(0).toLowerCase()}${pre[1].problem.slice(1)}`, line: pre[1].line }] : pre;
  const recipients = kind === 'client_message' || kind === 'signing_pack' || kind === 'completion_statement'
    ? [{ role: 'client', addresses: sampleInfo(tx, '', firmName).clientEmails ?? [] }]
    : [{ role: 'seller_solicitor', addresses: ['conveyancing@croft-hargreaves.example'] }];
  const ctx: OutboundCtx = { subject: r.subject, text: r.body, state: s, record: record(), register: todayFact(now), known: known(firmName), recipients, template: input.name, edited: true, now };
  if (kind === 'signing_pack') {
    const res = finish('signing_pack', { ...ctx, deeds: { wet: ['transfer'], electronic: [], missingFiles: [] } }, merged);
    return { ...res, rendered: { subject: r.subject, body: r.body } };
  }
  if (kind === 'completion_statement') {
    // The send reads the covering message as a client message, then the statement with it (client-comms.ts sendStatusUpdate).
    const res = finish('client_message', ctx, merged, [{ kind: 'completion_statement', ctx: { ...ctx, subject: '', text: sampleStatement(s), message: { subject: r.subject, body: r.body } } }]);
    return { ...res, kind: 'completion_statement', kindLabel: OUTBOUND_KIND_LABEL.completion_statement, rendered: { subject: r.subject, body: r.body } };
  }
  const res = finish(kind, ctx, merged);
  return { ...res, rendered: { subject: r.subject, body: r.body } };
}

/** Which kind of case a Doc Packs document is written for, by its name. */
export const docTx = (name: string): Tx => (/\(sale\)/i.test(name) || /^(Contract pack covering letter|Property forms letter|Replies to enquiries covering letter|Redemption statement request)$/.test(name) ? 'sale' : /\(remortgage\)/i.test(name) ? 'remortgage' : /\(transfer of equity\)/i.test(name) || name === 'Lender consent request' ? 'transfer' : 'purchase');

/** The values a Doc Packs document is filled with for the sample case (the keys buildMatterVars gives). */
export function sampleDocVars(tx: Tx = 'purchase', firmName: string = SAMPLE.firmName, now = new Date()): Record<string, string> {
  const s = sampleState(tx, now);
  const sale = tx === 'sale';
  return {
    matter_ref: SAMPLE.matterRef, property_address: SAMPLE.propertyAddress,
    buyer_names: sale ? 'David Brown' : SAMPLE.clients.join(', '), seller_names: sale ? SAMPLE.clients.join(', ') : SAMPLE.sellers.join(', '),
    client_names: SAMPLE.clients.join(' and '), other_names: sale ? 'David Brown' : SAMPLE.sellers.join(' and '),
    transaction: tx === 'transfer' ? 'transfer of equity' : tx, price: `£${(SAMPLE.pricePennies / 100).toLocaleString('en-GB')}`,
    exchange_date: words(s.targetExchangeDate ?? ''), completion_date: words(s.targetCompletionDate ?? ''),
    counterparty_solicitor: SAMPLE.otherSide, counterparty_agent: SAMPLE.agent, lender: SAMPLE.lender,
    track: tx === 'sale' ? 'Sale' : tx === 'remortgage' ? 'Remortgage' : 'Purchase', stage: 'Pre-exchange',
    today: words(iso(now)), firm_name: firmName, assigned_to: SAMPLE.feeEarner,
    report_body: sampleReportBody(s),
  };
}

/**
 * A Doc Packs document checked against its rules: `text` is the document's words filled with sampleDocVars (the caller
 * fills the .docx; [[AI sections]] left empty), `fields` the {{placeholders}} the file has.
 */
export function scanDocText(input: { name: string; sentTo?: string | null; text: string; fields: string[]; firmName?: string | null; now?: Date }): ScanResult {
  const kind = ruleKindForTemplate('Document', input.name, input.sentTo);
  if (!kind) return { kind: null, kindLabel: null, problems: [], passed: [], rendered: { subject: '', body: input.text } };
  const now = input.now ?? new Date();
  const firmName = input.firmName?.trim() || SAMPLE.firmName;
  const tx = docTx(input.name);
  const s = sampleState(tx, now);
  const sale = tx === 'sale';
  const pre: ScanProblem[] = [];
  if (kind === 'report_on_title' && !input.fields.includes('report_body')) {
    const kp = outboundRuleInfo('keeps_placeholders')!;
    pre.push({ ruleId: 'keeps_placeholders', title: kp.title, why: kp.why, problem: 'The approved report goes where {{report_body}} is; the file no longer has it, so the report would go without your letterhead', line: null, locked: true });
  }
  const text = input.text.replace(/\r\n/g, '\n');
  const ctx: OutboundCtx = {
    subject: '', text, state: s,
    record: { ...record(), buyerNames: sale ? ['David Brown'] : [...SAMPLE.clients], sellerNames: sale ? [...SAMPLE.clients] : [...SAMPLE.sellers] },
    register: todayFact(now), known: { ...known(firmName), parties: sale ? ['David Brown'] : [] },
    recipients: kind === 'client_message' || kind === 'signing_pack' ? [{ role: 'client', addresses: ['anna.smith@example.com'] }] : undefined,
    template: input.name, edited: true, now,
    ...(kind === 'signing_pack' ? { deeds: { wet: ['transfer' as const], electronic: [], missingFiles: [] } } : {}),
  };
  const res = finish(kind, ctx, pre);
  return { ...res, rendered: { subject: '', body: text } };
}

export type Gate =
  | { ok: true; keepOff: RuleOff[]; turnedBackOn: string[] }
  | { ok: false; status: 400 | 409; error: string };

/**
 * Whether a template may be saved with these words. Every failing rule must be switched off for it, with a reason of at
 * least 10 characters, or be one already switched off. A locked rule always blocks. A rule listed that does not fail, or
 * that cannot be turned off, is refused (400): the list must be exactly the failing rules. On success: the rules to keep
 * switched off (already off and still failing, plus the new ones) and the ones switched back on because they pass now.
 */
export function gateTemplateSave(scan: ScanResult, rulesOff: RuleOff[] | null | undefined, alreadyOff: string[]): Gate {
  const asked = rulesOff ?? [];
  const failing = new Set(scan.problems.map((p) => p.ruleId));
  const lockedAsked = asked.filter((r) => !ruleCanBeTurnedOff(r.ruleId));
  if (lockedAsked.length) return { ok: false, status: 400, error: `${lockedAsked.map((r) => outboundRuleInfo(r.ruleId)?.title ?? r.ruleId).join('; ')}: cannot be turned off.` };
  const notFailing = asked.filter((r) => !failing.has(r.ruleId));
  if (notFailing.length) return { ok: false, status: 400, error: `${notFailing.map((r) => outboundRuleInfo(r.ruleId)?.title ?? r.ruleId).join('; ')}: passes, so there is nothing to turn off.` };
  const short = asked.filter((r) => r.reason.trim().length < 10);
  if (short.length) return { ok: false, status: 400, error: `Give a reason of at least 10 characters for turning off: ${short.map((r) => outboundRuleInfo(r.ruleId)?.title ?? r.ruleId).join('; ')}.` };
  const locked = scan.problems.filter((p) => p.locked);
  const open = scan.problems.filter((p) => !p.locked && !alreadyOff.includes(p.ruleId) && !asked.some((r) => r.ruleId === p.ruleId));
  if (locked.length || open.length) {
    const what = [...locked.map((p) => `${p.title} (cannot be turned off)`), ...open.map((p) => p.title)];
    return { ok: false, status: 409, error: `This template does not keep the rules: ${what.join('; ')}. Fix ${what.length === 1 ? 'it' : 'them'}${open.length ? ', or turn the rule off for this template with a reason' : ''}.` };
  }
  const keepOff: RuleOff[] = [...asked.map((r) => ({ ruleId: r.ruleId, reason: r.reason.trim() })), ...alreadyOff.filter((id) => failing.has(id) && !asked.some((r) => r.ruleId === id)).map((id) => ({ ruleId: id, reason: '' }))];
  return { ok: true, keepOff, turnedBackOn: alreadyOff.filter((id) => !failing.has(id)) };
}

