/**
 * HM Land Registry Business Gateway: the priority search (OS1), the bankruptcy search (K16) and official copies (OC1).
 *
 * Written from the published developer pack (landregistry.github.io/bgtechdoc). Every call is over mutual TLS with the
 * certificate HM Land Registry issues to CONVEYi, and signed in as the firm: its own Business Gateway user, so the fee
 * goes to the firm's own direct debit. The OS1 is the REST service (its result comes back as data as well as the
 * certificate); the K16 and official copies are SOAP, and so is collecting anything not answered at once.
 *
 * A message ID identifies one request for good: sent again after a lost reply it returns the first answer and is not
 * charged twice, so it is stored before anything is sent.
 *
 * The public pack gives the message schemas but not the SOAP operation names (the WSDL is served only to a certificate
 * holder), so they are read from the service's own WSDL on first use and never guessed.
 */
import https from 'node:https';

export type RegistryKind = 'os1' | 'k16' | 'official_copies';
export const HMLR_HOST = { live: 'https://businessgateway.landregistry.gov.uk', test: 'https://bgtest.landregistry.gov.uk' } as const;
export type HmlrEnvironment = keyof typeof HMLR_HOST;
const ENGINE = { live: 'BGSoapEngine', test: 'BGStubService' } as const;
const SERVICE: Record<RegistryKind, { submit: string; poll: string }> = {
  os1: { submit: 'OfficialSearchV2_1WebService', poll: 'OfficialSearchV2_1PollRequestWebService' },
  k16: { submit: 'BankruptcySearchV2_1WebService', poll: 'BankruptcySearchV2_1PollRequestWebService' },
  official_copies: { submit: 'OfficialCopyTitleKnownV2_1WebService', poll: 'OC1TitleKnownV2_1PollRequestWebService' },
};
/** Fees for orders made through Business Gateway, in pennies (Land Registration Fee Order 2024; Land Charges Fees Rules 2024). */
export const HMLR_FEE = { os1: 700, k16PerName: 600, copy: 700 } as const;

export interface HttpReply { status: number; body: Buffer }
export type HmlrTransport = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<HttpReply>;
export interface HmlrCertificate { cert: string; key: string; ca?: string | null; passphrase?: string | null }

export function mutualTls(c: HmlrCertificate): HmlrTransport {
  const agent = new https.Agent({ cert: c.cert, key: c.key, ca: c.ca || undefined, passphrase: c.passphrase || undefined, keepAlive: true });
  return (url, init) => new Promise((resolve, reject) => {
    const req = https.request(url, { method: init.method, headers: { ...init.headers, ...(init.body ? { 'content-length': String(Buffer.byteLength(init.body)) } : {}) }, agent, timeout: 45_000 }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end(init.body);
  });
}

/** `sent`: whether the request may have reached HM Land Registry, so it is asked for again under the same message ID. */
export class HmlrError extends Error {
  constructor(message: string, public code: string | null = null, public sent = false) { super(message); this.name = 'HmlrError'; }
}

export interface RegistryContact { name: string; phone: string }
export interface PersonName { forenames: string; surname: string }
export type RegistryOrder =
  | { kind: 'os1'; titleNumber: string; property: string; searchFrom: string; proprietor: string; applicant: string; priority: 'Purchase' | 'Lease' | 'Charge' }
  | { kind: 'k16'; names: PersonName[] }
  | { kind: 'official_copies'; titleNumber: string; property: string; plan: boolean };
export const orderFee = (o: RegistryOrder): number => (o.kind === 'os1' ? HMLR_FEE.os1 : o.kind === 'k16' ? HMLR_FEE.k16PerName * o.names.length : HMLR_FEE.copy * (o.plan ? 2 : 1));

export interface RegistryFile { name: string; bytes: Buffer }
export interface Os1Result { priorityEnds: string | null; titleNumber: string | null; applicants: string | null; registerChanged: boolean | null; entries: string[]; proprietors: string[] }
export type RegistryReply =
  | { status: 'returned'; files: RegistryFile[]; reference: string | null; os1?: Os1Result | null; /** What the paper says, where it is already known. */ facts?: unknown; note: string | null }
  | { status: 'pending'; reference: string | null; expectedAt: string | null; note: string | null }
  | { status: 'rejected'; code: string | null; reason: string };

// ── checks made before anything is sent (the schemas' own limits) ──
const TITLE = /^([A-Z]{0,3}[1-9]\d{0,5}|[A-Z]{1,3}[1-9]\d{0,3}Z)$/;
export const tidyTitle = (t: string | null | undefined): string => (t ?? '').toUpperCase().replace(/\s+/g, '');
/** A name as the K16 takes it: surname last, as written; a former name is entered as its own line. */
export function splitName(full: string): PersonName {
  const parts = full.replace(/^(mr|mrs|ms|miss|mx|dr|prof|sir|dame|lady|lord|rev)\.?\s+/i, '').trim().split(/\s+/);
  return { forenames: parts.slice(0, -1).join(' '), surname: parts.at(-1) ?? '' };
}
const PERSON = /^[A-Za-z]([A-Za-z\- ']*[A-Za-z])?$/;
const COMPANY = /\b(ltd|limited|plc|llp|lp|society|bank|company|council|trust(ees)?|association|properties|holdings|group|church|diocese)\b/i;
export function orderProblems(o: RegistryOrder, contact: RegistryContact, today: string): string[] {
  const out: string[] = [];
  if (contact.phone.replace(/\D/g, '').length < 9) out.push('a contact telephone number for the firm');
  if (o.kind === 'k16') {
    if (!o.names.length) out.push('a name to search');
    if (o.names.length > 6) out.push('no more than six names on one search');
    for (const n of o.names) {
      if (!n.forenames.trim() || !n.surname.trim()) out.push(`forenames and surname for ${`${n.forenames} ${n.surname}`.trim() || 'each person'}`);
      else if (!PERSON.test(n.forenames.trim()) || !PERSON.test(n.surname.trim())) out.push(`${n.forenames} ${n.surname} without accents, numbers or full stops`);
    }
    return out;
  }
  if (!TITLE.test(tidyTitle(o.titleNumber))) out.push('the title number');
  if (!o.property.trim()) out.push('the property');
  if (o.kind === 'os1') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.searchFrom)) out.push('the date of the official copy');
    else if (o.searchFrom > today) out.push('a date for the official copy that is not in the future');
    if (!o.proprietor.trim()) out.push("the registered owner's surname or company name");
    if (!o.applicant.trim()) out.push('the applicant');
    if (o.applicant.length > 100) out.push('an applicant of 100 characters or fewer');
  }
  return out;
}
/** The OS1 takes one owner's surname, or a company's full name with no full stop at the end. */
export const proprietorForSearch = (names: string[]): string => { const n = (names[0] ?? '').trim(); return COMPANY.test(n) ? n.replace(/\.+$/, '') : splitName(n).surname; };

// ── messages ──
const xml = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** 25 characters, and only those the schema allows. */
const ref = (v: string): string => v.replace(/[^A-Za-z0-9\s\-./:]/g, '').slice(0, 25) || 'CONVEYi';
const pounds = (p: number): string => (p / 100).toFixed(2);

export function os1Body(o: Extract<RegistryOrder, { kind: 'os1' }>, messageId: string, matterRef: string, contact: RegistryContact): Record<string, unknown> {
  return {
    message_id: messageId,
    title_number: tidyTitle(o.titleNumber),
    official_search_of_whole_with_priority: {
      priority_type: o.priority,
      property_description: o.property.slice(0, 130),
      search_from_date: o.searchFrom,
      // Nothing is waved through: a wrong owner, a developing title or a higher fee comes back to a person instead.
      continue_application_if: [],
      registered_proprietors_details_or_applicants_for_first_registration: o.proprietor.trim().replace(/\.+$/, '').slice(0, 100),
      applicant_party: o.applicant.trim().slice(0, 100),
    },
    external_reference: { reference: ref(matterRef) },
    customer_reference: { reference: ref(matterRef) },
    expected_price: { gross_price_amount: HMLR_FEE.os1 / 100, currency_id: 'GBP' },
    contact: [{ name: contact.name.slice(0, 100), telephone_number: contact.phone.slice(0, 50) }],
  };
}

const NS = { k16: 'http://www.oscre.org/ns/eReg-Final/2011/RequestLandChargesBankruptcySearchV2_1', official_copies: 'http://www.oscre.org/ns/eReg-Final/2011/RequestTitleKnownOfficialCopyV2_1', poll: 'http://www.oscre.org/ns/eReg/MR01-20090605/PollRequest' } as const;
/** The request as the schema orders it, each element in the `r` namespace. */
export function soapArgument(o: Exclude<RegistryOrder, { kind: 'os1' }>, messageId: string, matterRef: string, contact: RegistryContact): { ns: string; inner: string } {
  const t = (n: string, v: string) => `<r:${n}>${v}</r:${n}>`;
  const refs = t('ExternalReference', t('Reference', xml(ref(matterRef)))) + t('CustomerReference', t('Reference', xml(ref(matterRef))));
  const price = t('ExpectedPrice', t('GrossPriceAmount', pounds(orderFee(o))));
  const who = t('Contact', t('Name', xml(contact.name)) + t('Communication', t('Telephone', xml(contact.phone))));
  const id = t('ID', t('MessageID', messageId));
  if (o.kind === 'k16') {
    const people = o.names.map((n) => t('BankruptcySearchParty', t('SurnameName', xml(n.surname.trim())) + t('ForenamesName', xml(n.forenames.trim())))).join('');
    return { ns: NS.k16, inner: id + t('Product', refs + price + who + t('LandChargesBankruptcySearch', t('BankruptcySearchPrivateIndividual', t('BankruptcySearchTypeCode', '10') + people) + t('ContinueIfActualFeeExceedsExpectedFeeIndicator', 'false'))) };
  }
  return { ns: NS.official_copies, inner: id + t('Product', refs + t('SubjectProperty', t('TitleNumber', tidyTitle(o.titleNumber))) + price + who + t('TitleKnownOfficialCopy',
    t('RequestedOfficialCopyCode', o.plan ? '30' : '10') + t('PropertyDescription', xml(o.property.slice(0, 130))) + t('OfficialCopyTypeCode', '10')
    + t('ContinueIfTitleIsClosedAndContinuedIndicator', 'false') + t('NotifyIfPendingFirstRegistrationIndicator', 'false') + t('NotifyIfPendingApplicationIndicator', 'false')
    // An application pending on the title: the copies come back-dated to before it, and say so.
    + t('SendBackDatedIndicator', 'true') + t('ContinueIfActualFeeExceedsExpectedFeeIndicator', 'false'))) };
}
export function envelope(user: string, password: string, op: SoapOperation, arg: { ns: string; inner: string }): string {
  return `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header>`
    + `<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><wsse:UsernameToken><wsse:Username>${xml(user)}</wsse:Username>`
    + `<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${xml(password)}</wsse:Password></wsse:UsernameToken></wsse:Security>`
    + `<i18n:international xmlns:i18n="http://www.w3.org/2005/09/ws-i18n"><i18n:locale>en</i18n:locale></i18n:international></soapenv:Header>`
    + `<soapenv:Body><op:${op.name} xmlns:op="${xml(op.ns)}" xmlns:r="${arg.ns}"><arg0>${arg.inner}</arg0></op:${op.name}></soapenv:Body></soapenv:Envelope>`;
}

// ── replies ──
const unxml = (v: string): string => v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
/** The inside of every element of this name, whatever its prefix. */
const all = (s: string, name: string): string[] => [...s.matchAll(new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, 'g'))].map((m) => m[1]);
const one = (s: string, name: string): string | null => all(s, name)[0] ?? null;
const val = (s: string | null, name: string): string | null => { const v = s == null ? null : one(s, name); return v == null ? null : unxml(v) || null; };

export interface SoapOperation { name: string; ns: string; action: string }
export function wsdlOperation(wsdl: string): SoapOperation | null {
  const port = one(wsdl, 'portType') ?? '';
  const name = /<(?:[\w.-]+:)?operation\b[^>]*\bname="([^"]+)"/.exec(port)?.[1];
  const ns = /<(?:[\w.-]+:)?definitions\b[^>]*\btargetNamespace="([^"]+)"/.exec(wsdl)?.[1];
  return name && ns ? { name, ns, action: /\bsoapAction="([^"]*)"/.exec(wsdl)?.[1] ?? '' } : null;
}

export function soapReply(body: string): RegistryReply {
  const fault = one(body, 'Fault');
  if (fault) {
    const why = val(fault, 'faultstring') ?? 'The request failed.';
    throw new HmlrError([why, ...all(fault, 'SchemaException').map(unxml)].join(' ').slice(0, 400), val(fault, 'faultcode'));
  }
  const g = one(body, 'GatewayResponse');
  const code = g ? val(g, 'TypeCode') : null;
  if (!g || !code) throw new HmlrError('HM Land Registry sent a reply that could not be read.', null, true);
  const reference = val(one(g, 'HMLRReference'), 'Reference');
  if (code === '20') {
    const r = one(g, 'RejectionResponse') ?? '';
    const more = all(r, 'ValidationErrors').map((v) => val(v, 'Description')).filter((x): x is string => !!x);
    return { status: 'rejected', code: val(r, 'Code'), reason: [val(r, 'Reason') ?? 'Rejected.', val(r, 'OtherDescription'), ...more].filter(Boolean).join(' ') };
  }
  if (code === '10') {
    const a = one(g, 'AcknowledgementDetails');
    return { status: 'pending', reference, expectedAt: val(a, 'ExpectedResponseDateTime'), note: val(a, 'MessageDescription') };
  }
  const r = one(g, 'Results');
  if (!r) throw new HmlrError('HM Land Registry sent a reply that could not be read.', null, true);
  const note = val(one(r, 'MessageDetails'), 'Description');
  const kind = val(r, 'ResultTypeCode');
  if (kind === '40') return { status: 'rejected', code: null, reason: note ?? 'The application was cancelled.' };
  const files = [...r.matchAll(/<(?:[\w.-]+:)?EmbeddedFileBinaryObject\b([^>]*)>([\s\S]*?)<\//g)].map((m) => ({ name: /filename="([^"]*)"/.exec(m[1])?.[1] ?? 'result.pdf', bytes: Buffer.from(unxml(m[2]).replace(/\s+/g, ''), 'base64') })).filter((f) => f.bytes.length);
  // 50 is an interim result, with more to follow; 30 is coming by post.
  if (kind === '50' || !files.length) return { status: 'pending', reference, expectedAt: null, note: note ?? (kind === '30' ? 'The result is being sent by post.' : null) };
  return { status: 'returned', files, reference, note };
}

type Json = Record<string, unknown>;
export function os1Reply(status: number, body: string): RegistryReply {
  let j: Json = {};
  try { j = JSON.parse(body) as Json; } catch { /* not JSON: judged on its status below */ }
  const errors = Array.isArray(j.errors) ? (j.errors as Array<{ code?: string; detail?: string; title?: string }>) : [];
  if (status === 401 || status === 403) throw new HmlrError('HM Land Registry did not accept the user name and password.', String(status));
  if (status >= 500 || status === 0) throw new HmlrError(errors[0]?.detail ?? `HM Land Registry is not available (${status}).`, errors[0]?.code ?? String(status), true);
  if (status >= 400) return { status: 'rejected', code: errors[0]?.code ?? String(status), reason: errors.map((e) => e.detail ?? e.title).filter(Boolean).join(' ') || `Rejected (${status}).` };
  const d = (j.data ?? {}) as Json;
  const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null);
  const reference = str(d.hmlr_reference), cert = (d.certificate ?? {}) as Json, attached = str(cert.attachment);
  if (status === 202 || !attached) return { status: 'pending', reference, expectedAt: str(d.expected_response_at), note: str(d.acknowledgement_message) ?? str(d.warning_message) };
  const s = (d.official_search_data ?? null) as Json | null;
  const entries = ((s?.result_entries ?? {}) as { register_status_entry?: { entry_text?: string }; advisory_entries?: Array<{ entry_text?: string }> });
  const changed = typeof s?.has_register_changed === 'boolean' ? s.has_register_changed : null;
  return {
    status: 'returned', reference, note: str(d.warning_message), files: [{ name: `OS1 Priority Search - ${str(s?.title_number) ?? 'result'}.pdf`, bytes: Buffer.from(attached.replace(/\s+/g, ''), 'base64') }],
    os1: s ? {
      priorityEnds: str(s.priority_period_expiry_date), titleNumber: str(s.title_number), applicants: str(s.applicants), registerChanged: changed,
      // "No adverse entries" is not an entry: only a changed register and the advisory entries are.
      entries: [changed ? str(entries.register_status_entry?.entry_text) : null, ...(entries.advisory_entries ?? []).map((e) => str(e.entry_text))].filter((x): x is string => !!x),
      proprietors: Array.isArray(s.proprietor_names) ? (s.proprietor_names as string[]) : [],
    } : null,
  };
}

/** What Land Registry's refusals mean to the person who has to put them right. */
export function plainRejection(code: string | null, reason: string): string {
  const c = (code ?? '').toLowerCase();
  if (/nonamematch/.test(c) || /no name match/i.test(reason)) return 'The registered owner given does not match the register. Check the name against the official copies.';
  if (/title\.invalid/.test(c)) return 'The title number was not recognised.';
  if (/title\.closed/.test(c)) return 'The title is closed.';
  if (/title\.caution/.test(c)) return 'The title is a caution title and cannot be searched with priority.';
  if (/developertitle/.test(c)) return 'The title is being developed in plots. Order a search of part (OS2) on the HM Land Registry portal.';
  if (/pendingsearchofpart/.test(c)) return 'Searches of part are pending on the title. Order on the HM Land Registry portal.';
  if (/pendingfirstregistration/.test(c)) return 'The title is awaiting first registration. Official copies are not available yet.';
  if (/feemismatch/.test(c)) return 'The HM Land Registry fee has changed. Order on the HM Land Registry portal.';
  return reason;
}

export interface HmlrAccount { username: string; password: string }
export interface RegistryGateway {
  submit(o: RegistryOrder, messageId: string, matterRef: string, contact: RegistryContact): Promise<RegistryReply>;
  collect(kind: RegistryKind, messageId: string): Promise<RegistryReply>;
  /** Proves the certificate and the sign-in without ordering anything. */
  check(): Promise<void>;
}

const _operations = new Map<string, SoapOperation>();
export class HmlrClient implements RegistryGateway {
  constructor(private env: HmlrEnvironment, private account: HmlrAccount, private http: HmlrTransport) {}
  private basic(): string { return `Basic ${Buffer.from(`${this.account.username}:${this.account.password}`).toString('base64')}`; }
  private async send(url: string, init: Parameters<HmlrTransport>[1]): Promise<HttpReply> {
    try { return await this.http(url, init); }
    catch (err) { throw new HmlrError(`HM Land Registry could not be reached: ${(err as Error).message}`, null, true); }
  }
  private async operation(url: string): Promise<SoapOperation> {
    const known = _operations.get(url);
    if (known) return known;
    const r = await this.send(`${url}?wsdl`, { method: 'GET', headers: { authorization: this.basic() } }).catch((e: HmlrError) => { e.sent = false; throw e; });
    const op = r.status === 200 ? wsdlOperation(r.body.toString('utf8')) : null;
    if (!op) throw new HmlrError(`HM Land Registry's service definition could not be read (${r.status}).`, String(r.status));
    _operations.set(url, op);
    return op;
  }
  private async soap(service: string, arg: { ns: string; inner: string }): Promise<RegistryReply> {
    const url = `${HMLR_HOST[this.env]}/b2b/${ENGINE[this.env]}/${service}`;
    const op = await this.operation(url);
    const r = await this.send(url, { method: 'POST', headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: `"${op.action}"` }, body: envelope(this.account.username, this.account.password, op, arg) });
    const text = r.body.toString('utf8');
    if (r.status === 401 || r.status === 403) throw new HmlrError('HM Land Registry did not accept the user name and password.', String(r.status));
    if (!/Envelope/.test(text)) throw new HmlrError(`HM Land Registry is not available (${r.status}).`, String(r.status), true);
    return soapReply(text);
  }
  private rest(): string { return `${HMLR_HOST[this.env]}/${this.env === 'live' ? 'bg2' : 'bg2test'}/api/v1`; }
  async submit(o: RegistryOrder, messageId: string, matterRef: string, contact: RegistryContact): Promise<RegistryReply> {
    if (o.kind !== 'os1') return this.soap(SERVICE[o.kind].submit, soapArgument(o, messageId, matterRef, contact));
    const r = await this.send(`${this.rest()}/official-searches-of-whole`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: this.basic() }, body: JSON.stringify(os1Body(o, messageId, matterRef, contact)) });
    return os1Reply(r.status, r.body.toString('utf8'));
  }
  collect(kind: RegistryKind, messageId: string): Promise<RegistryReply> {
    return this.soap(SERVICE[kind].poll, { ns: NS.poll, inner: `<r:ID><r:MessageID>${messageId}</r:MessageID></r:ID>` });
  }
  async check(): Promise<void> {
    // The service definition is served only to a certificate holder; the availability of a title's copies, only to a signed-in user.
    await this.operation(`${HMLR_HOST[this.env]}/b2b/${ENGINE[this.env]}/${SERVICE.k16.submit}`);
    const r = await this.send(`${this.rest()}/titles/ZZ1/official-copies/availability`, { method: 'GET', headers: { accept: 'application/json', authorization: this.basic() } });
    if (r.status === 401) throw new HmlrError('HM Land Registry did not accept the user name and password.', '401');
    if (r.status >= 500) throw new HmlrError(`HM Land Registry is not available (${r.status}).`, String(r.status));
  }
}
