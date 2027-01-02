/**
 * What a record form opens with (docs/spec/ui.md "Record forms"): every value the case or the document already gives, and
 * the facts it is checked against, the ones that do not match first. Pure: the route loads, this works it out. It fills
 * in and compares; a person records.
 */
import { asHeading, deedJob } from './deed-jobs';
import { completionBalance } from './completion-balance';
import { nameMatches } from './id-document';
import { keptReading, type PaperReading } from './paper-reading';
import { computeSdlt, sdltLabel } from './sdlt';
import { chargeableConsideration } from './sdlt-facts';
import { isUnregistered, type MatterState } from './types';
import { COMPLETION_CONTRACTS, contractFor } from './completion';
import { position } from './money';
import { priorityForm } from './transactions';
import { subtractWorkingDays, EW_CALENDAR } from './working-days';
import { retentionDates } from './machine';

export interface PrepRow { label: string; value: string; /** What the case says, where the two are compared. */ against?: string | null; state?: 'ok' | 'flag' }
export interface PrepDoc { id: string; docType: string | null; createdAt: string; facts: unknown }
export interface PrepInput {
  state: MatterState;
  matter: { address: string | null; clients: string[]; sellers: string[]; lender: string | null };
  docs: PrepDoc[];
  otherSolicitor: string | null;
  agent: string | null;
  now: Date;
  subject?: string | null;
  /** The document the person chose, when they chose one. */
  documentId?: string | null;
}
export interface PreparedForm {
  values: Record<string, unknown>;
  /** The names a name field offers, one tick each. */
  people: Record<string, string[]>;
  signatories: string[];
  signed: string[];
  witness: string | null;
  /** Checklist items the case itself already shows are done: stated in the rows, not ticked. */
  settled: string[];
  rows: PrepRow[];
  documentId: string | null;
  /** The form's own heading on this case, where the contract's is too general. */
  title?: string;
  /** The chosen document: read; not read yet; could not be read. */
  reading: 'read' | 'unread' | null;
}

export const gbp = (p: number | null | undefined): string => (p == null ? '' : `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
const day = (d: string | Date | null | undefined): string => { if (!d) return ''; const t = new Date(d); return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }); };
const at = (d: string): string => `${day(d)}, ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}`;
const iso = (d: string | Date | null | undefined): string | undefined => { if (!d) return undefined; const t = new Date(d); return Number.isNaN(t.getTime()) ? undefined : t.toISOString().slice(0, 10); };
const plus = (d: string, n: number): string => { const t = new Date(d); t.setUTCDate(t.getUTCDate() + n); return t.toISOString(); };
const same = (a: string | null | undefined, b: string | null | undefined): boolean => (a ?? '').replace(/\s/g, '').toUpperCase() === (b ?? '').replace(/\s/g, '').toUpperCase();
const plainFirm = (x: string): string => x.toLowerCase().replace(/\b(plc|limited|ltd|building society|bank|the|uk)\b|[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const firmIn = (text: string, firm: string): boolean => { const f = plainFirm(firm); return !!f && plainFirm(text).includes(f); };
/** A register's "PROPRIETOR: X of ..." as the lender's name alone. */
const chargee = (text: string): string => /PROPRIETOR:?\s*(.+?)(?:\s*\(Co\. Regn|\s+of\s+|\.|$)/i.exec(text)?.[1]?.trim() ?? /in favour of (.+?)(?:\s+of\s+|\.|,|$)/i.exec(text)?.[1]?.trim() ?? text;

/** The document a form is about: the one the person chose, the one filed as this deed coming back, or the newest of its kind. */
function pick(command: string, i: PrepInput): PrepDoc | null {
  if (i.documentId) return i.docs.find((d) => d.id === i.documentId) ?? null;
  const roles = (COMPLETION_CONTRACTS[command as keyof typeof COMPLETION_CONTRACTS]?.documentRoles ?? []).map((r) => r.toLowerCase());
  if (!roles.length) return null;
  const s = i.state;
  const filed: Record<string, string | undefined> = { signed_contract_held: s.signing?.received?.contract?.documentId, transfer_deed_executed: s.signing?.received?.transfer?.documentId, mortgage_deed_executed: s.signing?.received?.mortgage_deed?.documentId, deed_of_trust_executed: s.signing?.received?.deed_of_trust?.documentId };
  const mine = i.docs.find((d) => d.id === filed[command]);
  if (mine) return mine;
  // A plain draft or the register from before completion is never offered as the signed, dated or new one.
  const before = new Set([s.title.documentId, command === 'signed_contract_held' ? s.readiness.contractDocumentId : null, command === 'completed_transfer_received' ? s.signing?.received?.transfer?.documentId : null].filter(Boolean));
  const want = command === 'signed_contract_held' ? ['signed_contract'] : roles;
  const fits = i.docs.filter((d) => want.includes((d.docType ?? '').toLowerCase()) && !before.has(d.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (command === 'completed_transfer_received') return fits.find((d) => keptReading(d.facts)?.date) ?? null;
  return fits[0] ?? null;
}

export function prepareForm(command: string, i: PrepInput): PreparedForm {
  const s = i.state;
  const c = contractFor(command, s);
  const doc = pick(command, i);
  const r: PaperReading | null = doc ? keptReading(doc.facts) : null;
  const clients = s.partyNames?.length ? s.partyNames : i.matter.clients;
  const title = s.title.facts;
  const sellers = i.matter.sellers.length ? i.matter.sellers : title?.proprietors ?? [];
  const price = s.purchasePricePennies;
  const lender = s.mortgage.facts?.lender ?? i.matter.lender;
  const buying = s.transactionType === 'freehold_purchase' || s.transactionType === 'leasehold_purchase';
  const completionDay = s.exchange.completionDate ?? s.targetCompletionDate;
  const out: PreparedForm = { values: {}, people: {}, signatories: [], signed: [], witness: null, settled: [], rows: [], documentId: doc?.id ?? null, reading: doc ? (r ? 'read' : 'unread') : null };
  const v = (key: string, value: unknown) => { if (value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length)) out.values[key] = value; };
  const row = (label: string, value: string | null | undefined, against?: string | null, state?: PrepRow['state']) => { if (value) out.rows.push({ label, value, ...(against ? { against } : {}), ...(state ? { state } : {}) }); };
  /** A value read off the paper against the case's own: silent when the paper does not give it. */
  const check = (label: string, read: string | null | undefined, held: string | null | undefined, match: boolean) => { if (read) row(label, read, held ? (match ? 'Matches' : held) : null, held ? (match ? 'ok' : 'flag') : undefined); };

  // ── who signed, and the deed's own particulars ──
  if (c?.signatories) {
    out.signatories = c.signatories === 'sellers' ? sellers : clients;
    if (r) {
      out.signed = out.signatories.filter((n) => r.signatures.some((x) => x.signed && nameMatches(x.name, n)));
      out.witness = r.witnesses.map((w) => [w.name, w.address].filter(Boolean).join(', ')).join('; ') || null;
      for (const n of out.signatories) if (!out.signed.includes(n)) row(n, 'No Signature Found', null, 'flag');
      if (c.witness && !out.witness) row('Witness', 'None Found', null, 'flag');
      const dated = command === 'completed_transfer_received';
      if (!dated) row('Date', r.date ? day(r.date) : 'Blank', r.date ? 'Left undated until completion' : null, r.date ? 'flag' : 'ok');
      else if (!r.date) row('Date', 'Blank', s.completion.confirmedAt ? `Completed ${day(s.completion.confirmedAt)}` : null, 'flag');
      else check('Date', day(r.date), s.completion.confirmedAt ? `Completed ${day(s.completion.confirmedAt)}` : null, !s.completion.confirmedAt || iso(r.date) === iso(s.completion.confirmedAt));
      check('Title Number', r.titleNumber, title?.titleNumber, same(r.titleNumber, title?.titleNumber));
      if (command !== 'mortgage_deed_executed') check('Price', gbp(r.pricePennies), gbp(price), r.pricePennies === price);
      if (command === 'mortgage_deed_executed') check('Lender', r.lender, lender, !!lender && !!r.lender && firmIn(r.lender, lender));
      const named = (xs: string[], ys: string[]) => ys.every((y) => xs.some((x) => nameMatches(x, y)));
      if (r.sellers.length) check(command === 'signed_contract_held' ? 'Seller' : 'Transferor', r.sellers.join(', '), sellers.join(', '), named(r.sellers, sellers));
      if (r.buyers.length && buying) check(command === 'mortgage_deed_executed' ? 'Borrower' : command === 'signed_contract_held' ? 'Buyer' : 'Transferee', r.buyers.join(', '), clients.join(', '), named(r.buyers, clients));
    }
  }

  /** The contract as read against the case: names, title, price. */
  const contractChecks = () => {
    const k = (doc?.facts ?? null) as { sellers?: string[]; buyers?: string[]; titleNumber?: string | null; pricePennies?: number | null; depositPennies?: number | null } | null;
    const all = (xs: string[], ys: string[]) => !ys.length || ys.every((y) => xs.some((x) => nameMatches(x, y)));
    if (!k?.pricePennies && !k?.titleNumber && !k?.sellers?.length) { row('Seller', sellers.join(', ')); if (buying) row('Buyer', clients.join(', ')); row('Title Number', title?.titleNumber); row('Price', gbp(price)); return; }
    check('Seller', (k.sellers ?? []).join(', '), sellers.join(', '), all(k.sellers ?? [], sellers));
    if (buying) check('Buyer', (k.buyers ?? []).join(', '), clients.join(', '), all(k.buyers ?? [], clients));
    check('Title Number', k.titleNumber, title?.titleNumber, same(k.titleNumber, title?.titleNumber));
    check('Price', gbp(k.pricePennies), gbp(price), k.pricePennies === price);
    row('Deposit', gbp(k.depositPennies));
  };
  const insured = s.preCompletion.insuranceConfirmedAt;
  const names = (key: string, list: string[], ticked = list) => { out.people[key] = list; v(key, ticked); };
  // What a buyer must send on the price, the tax and the lending alone: a statement or a request below this leaves completion or the tax unpaid.
  const owed = () => {
    if (!/_purchase$/.test(s.transactionType ?? '') || price == null) return;
    const wales = !!s.sdltBasis?.wales, cons = chargeableConsideration(s) ?? price;
    const tax = wales || s.sdltNotRequiredAt ? 0 : computeSdlt(cons, { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }) }).totalPennies;
    const held = s.deposit.received ? s.deposit.amountPennies ?? s.deposit.contractPennies ?? 0 : 0, loan = s.hasLender ? s.mortgage.facts?.amountPennies ?? 0 : 0;
    row('Price', gbp(price)); if (tax) row('Stamp Duty', gbp(tax)); if (held) row('Less Deposit', gbp(held)); if (loan) row('Less Mortgage Advance', gbp(loan));
    row(wales ? 'Balance Before Land Transaction Tax And Our Costs' : 'Balance Before Our Costs', gbp(Math.max(0, price + tax - held - loan)));
  };
  switch (command) {
    case 'contracts_exchanged': {
      const offer = s.mortgage.facts?.expiryDate ?? null;
      const auth = s.clientDecisions.exchange_authority;
      const deposit = s.deposit.amountPennies ?? null, due = s.deposit.contractPennies ?? null;
      v('completionDate', iso(s.targetCompletionDate)); v('exchangedAt', i.now.toISOString()); v('formula', 'B'); v('spokeWith', i.otherSolicitor); if (buying) v('depositRoute', 'sent_to_seller_solicitor');
      row('Price', gbp(price));
      if (s.deposit.received) { row('Deposit', `${gbp(deposit ?? due)} Held`, due != null ? `${gbp(due)} in the contract` : null, due != null && deposit != null && deposit < due ? 'flag' : 'ok'); out.settled.push('deposit_held'); }
      // On a sale it comes on exchange, from the buyer's solicitor: nothing is late yet.
      else row('Deposit', buying ? 'Not Received' : "Due From Buyer's Solicitor", due != null ? `${gbp(due)} in the contract` : null, buying ? 'flag' : undefined);
      if (auth || s.requireExchangeAuthority || buying) row('Client Authority', auth?.decision === 'authorised' ? `Given ${day(auth.at)}` : 'Not Given', null, auth?.decision === 'authorised' ? 'ok' : s.requireExchangeAuthority ? 'flag' : undefined);
      row('Our Signed Contract', s.readiness.signedContractHeldAt ? `Held Since ${day(s.readiness.signedContractHeldAt)}` : 'Not Held', null, s.readiness.signedContractHeldAt ? 'ok' : 'flag');
      if (buying && s.hasLender && offer) row('Mortgage Offer', `Expires ${day(offer)}`, completionDay ? `Completion ${day(completionDay)}` : null, completionDay && offer < completionDay.slice(0, 10) ? 'flag' : 'ok');
      if (buying) row('Buildings Insurance', insured ? `${s.preCompletion.insurer ?? 'Confirmed'}, Confirmed ${day(insured)}` : 'Not Confirmed', insured ? null : 'Needed from exchange', insured ? 'ok' : 'flag');
      break;
    }
    case 'completed_transfer_received': v('datedOn', r?.date ? iso(r.date) : undefined); break;
    case 'transfer_deed_executed': break;
    case 'deed_of_trust_executed': v('shares', s.coOwnership?.shares?.length ? s.coOwnership.shares.map((x) => `${x.party} ${(x.shareBp / 100).toFixed(x.shareBp % 100 ? 2 : 0)}%`).join(', ') : undefined); break;
    case 'completion_payment_sent': {
      const p = s.payments.find((x) => x.payeeKind === 'seller_solicitor' && x.purpose === 'completion_monies');
      const b = p ? s.bankDetails[p.bankDetailsId] : null;
      v('sentAt', i.now.toISOString());
      if (p) row('Amount', gbp(p.amountPennies));
      if (b) { row('Paid To', b.details.accountName); row('Account', `${b.details.sortCode.replace(/(\d\d)(?=\d)/g, '$1-')}, ending ${b.details.accountNumber.slice(-4)}`); }
      if (p) row('Authorised', at(p.at));
      if (completionDay) row('Due', `${day(completionDay)}, By 2pm`);
      break;
    }
    case 'completion_confirmed': {
      const p = s.completion.paymentSent;
      v('completedAt', i.now.toISOString());
      if (p) row('CHAPS Payment', `${p.reference}, Sent ${at(p.at)}`, null, 'ok');
      if (s.exchange.completionDate) row('Contract Date', day(s.exchange.completionDate), null, iso(i.now)! > s.exchange.completionDate.slice(0, 10) ? 'flag' : undefined);
      if (s.completionInformation) row('Undertaking To Redeem', s.completionInformation.undertakingToRedeem ? 'Given' : 'Not Given', null, s.completionInformation.undertakingToRedeem ? 'ok' : s.title.facts?.charges.length ? 'flag' : undefined);
      break;
    }
    case 'sdlt_submitted': {
      const basis = { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false };
      const cons = chargeableConsideration(s) ?? price;
      const est = cons != null ? computeSdlt(cons, basis) : null;
      const eff = s.completion.confirmedAt;
      v('amountPennies', r?.taxPennies ?? est?.totalPennies); v('reference', r?.reference); v('paidOn', iso(s.postCompletion.sdltPaidOn));
      if (r) { check('SDLT5 Tax', gbp(r.taxPennies), gbp(est?.totalPennies), r.taxPennies === est?.totalPennies); check('SDLT5 Effective Date', day(r.effectiveDate), day(eff), iso(r.effectiveDate) === iso(eff)); check('SDLT5 Title Number', r.titleNumber, title?.titleNumber, same(r.titleNumber, title?.titleNumber)); }
      if (eff) { row('File By', day(plus(eff, 14)), null, i.now.toISOString() > plus(eff, 14) ? 'flag' : undefined); row('Effective Date', day(eff)); }
      row('Property', i.matter.address); row('Title Number', title?.titleNumber);
      row('Property Type', basis.mixedUse ? 'Mixed Use (02)' : basis.additionalProperty || basis.company ? 'Residential, Additional Property (04)' : 'Residential (01)');
      row('Tenure', title?.tenure === 'leasehold' ? 'Leasehold' : title?.tenure === 'freehold' ? 'Freehold' : null);
      row('Purchaser', clients.join(', ')); row('Vendor', sellers.join(', '));
      row('Vendor Agent', buying ? i.otherSolicitor : null);
      row('Consideration', gbp(cons));
      if ((basis.linkedConsiderationPennies ?? 0) > 0) row('Linked Consideration', gbp(basis.linkedConsiderationPennies));
      row('Relief Or Surcharge', basis.firstTimeBuyer ? 'First-Time Buyers (Relief Code 32)' : sdltLabel(basis) === 'standard' ? 'None' : sdltLabel(basis).replace(/^./, (x) => x.toUpperCase()), s.sdltBasis ? null : 'No client answers recorded', s.sdltBasis ? undefined : 'flag');
      if (est) { row('Tax Due', gbp(est.totalPennies) || '£0', est.bands.filter((b) => b.rate > 0).map((b) => `${Math.round(b.rate * 1000) / 10}% above ${gbp(b.fromPennies)}: ${gbp(b.taxPennies)}`).join(', ') || null); }
      break;
    }
    case 'sdlt_not_required': row('Consideration', gbp(chargeableConsideration(s) ?? price)); break;
    case 'ap1_submitted': {
      const pr = s.preCompletion.prioritySearchExpiresAt;
      if (pr) row('Lodge By', day(pr), 'Priority ends', i.now.toISOString().slice(0, 10) > pr.slice(0, 10) ? 'flag' : undefined);
      row('Title Number', title?.titleNumber); row('Applicant', clients.join(', ')); row('Price', gbp(price));
      if (s.hasLender) row('Charge', lender);
      if (buying) { row('Dated Transfer', s.deeds.transferDatedAt ? 'Held' : 'Not Held', null, s.deeds.transferDatedAt ? 'ok' : 'flag'); row('SDLT Certificate', s.postCompletion.sdltSubmittedAt ? 'Held' : s.sdltNotRequiredAt ? 'Not Required' : 'Not Held', null, s.postCompletion.sdltSubmittedAt || s.sdltNotRequiredAt ? 'ok' : 'flag'); }
      if (s.hasLender) row('Mortgage Deed', s.deeds.mortgageDeedAt ? 'Held' : 'Not Held', null, s.deeds.mortgageDeedAt ? 'ok' : 'flag');
      break;
    }
    case 'ap1_confirmed':
      v('titleNumber', r?.titleNumber ?? title?.titleNumber);
      if (r) { check('Title Number', r.titleNumber, title?.titleNumber, same(r.titleNumber, title?.titleNumber)); check('Registered Owner', r.proprietors.join(', '), clients.join(', '), clients.every((n) => r.proprietors.some((p) => nameMatches(p, n)))); }
      break;
    case 'register_checked': {
      if (!r) break;
      const held = s.postCompletion.registeredTitle ?? title?.titleNumber;
      check('Title Number', r.titleNumber, held, same(r.titleNumber, held));
      const ours = clients.every((n) => r.proprietors.some((p) => nameMatches(p, n))) && r.proprietors.length === clients.length;
      row('Registered Owner', r.proprietors.join(', ') || 'None Shown', ours ? 'Matches' : clients.join(', '), ours ? 'ok' : 'flag');
      if (buying) check('Price', gbp(r.pricePennies), gbp(price), r.pricePennies === price);
      const charges = r.charges.map(chargee);
      if (s.hasLender) { const first = charges[0]; const ours = charges.some((x) => lender && firmIn(x, lender)); row('Charge', ours ? charges.find((x) => lender && firmIn(x, lender))! : first ?? 'None Shown', ours ? 'Matches' : lender, ours ? 'ok' : 'flag'); }
      const old = (title?.charges ?? []).map((x) => chargee(x.text));
      const left = charges.filter((x) => old.some((o) => firmIn(x, o)) && !(lender && firmIn(x, lender)));
      if (old.length || left.length) row("Seller's Charge", left.length ? `${left.join(', ')} Still Registered` : 'Removed', null, left.length ? 'flag' : 'ok');
      const formA = r.restrictions.some((x) => /no disposition by a sole proprietor/i.test(x));
      const tic = /^tenants_in_common/.test(s.clientDecisions.ownership_basis?.decision ?? '');
      if (tic) row('Tenants In Common Restriction', formA ? 'Entered (Form A)' : 'Missing', 'Form A', formA ? 'ok' : 'flag');
      else if (formA) row('Restriction', 'Form A Entered', clients.length > 1 ? 'Joint tenants' : 'Sole owner', 'flag');
      const wrong = out.rows.filter((x) => x.state === 'flag');
      if (wrong.length) v('note', wrong.map((x) => `${x.label}: ${x.value}${x.against ? `, should be ${x.against}` : ''}.`).join(' '));
      break;
    }
    case 'buildings_insurance_confirmed':
      v('insurer', r?.insurer); v('fromDate', r?.coverFrom ? iso(r.coverFrom) : iso(s.exchange.exchangedAt)); {
        // A flat: the landlord insures the building; the lender's interest is what is checked.
        const block = s.transactionType === 'leasehold_purchase', who = block ? [...new Set([...(r?.insured ?? []), 'Landlord'])] : clients;
        names('insuredNames', who, block ? [who[0]] : r ? clients.filter((n) => r.insured.some((x) => nameMatches(x, n))) : clients);
        if (block) { row('Insured By', 'Landlord'); row('Policy', s.managementPack.status === 'not_started' ? null : 'In The Management Pack'); if (s.hasLender) row('Interest To Be Noted', lender); }
      }
      if (r && s.exchange.exchangedAt) check('Cover From', day(r.coverFrom), `Exchanged ${day(s.exchange.exchangedAt)}`, !!r.coverFrom && iso(r.coverFrom)! <= iso(s.exchange.exchangedAt)!);
      row('Sum Insured', gbp(r?.sumInsuredPennies));
      break;
    case 'order_completion_search': {
      if (i.subject === 'k16') {
        out.title = 'Bankruptcy Search (K16)';
        clients.forEach((n, x) => row(clients.length > 1 ? `Name ${x + 1}` : 'Name', n));
        row('For', lender ?? 'The Lender'); row('Completion', day(completionDay));
        break;
      }
      const form = priorityForm(s);
      out.title = isUnregistered(s) ? 'Land Charges Search (K15)' : `Priority Search (${form})`;
      if (isUnregistered(s)) { sellers.forEach((n, x) => row(sellers.length > 1 ? `Name ${x + 1}` : 'Name', n)); row('Property', i.matter.address); }
      else {
        row('Title Number', title?.titleNumber);
        row(form === 'OS2' ? 'Part Of' : 'Property', i.matter.address);
        // The lender applies where there is one: its search protects the buyer's transfer too.
        row('Applicant', s.hasLender && lender ? lender : clients.join(', '));
        row('Reason', s.hasLender ? 'Registered Charge' : 'Purchase');
        row('Search From', title?.copyDate ? day(title.copyDate) : 'Official Copy Date Not Read', 'Date on the official copy', title?.copyDate ? undefined : 'flag');
      }
      row('Completion', day(completionDay));
      break;
    }
    case 'bankruptcy_search_clear':
      names('subjects', clients, r ? clients.filter((n) => r.searchedNames.some((x) => nameMatches(x, n))) : clients);
      if (r) { clients.forEach((n) => { if (!r.searchedNames.some((x) => nameMatches(x, n))) row(n, 'Not On The Result', null, 'flag'); }); row('Entries', r.entries.length ? r.entries.join('; ') : 'None', null, r.entries.length ? 'flag' : 'ok'); }
      break;
    case 'bankruptcy_search_entry': v('subject', clients.length === 1 ? clients[0] : undefined); v('entry', r?.entries.join('; ')); break;
    case 'priority_search_made': {
      v('titleNumber', r?.titleNumber ?? title?.titleNumber); v('expiresAt', r?.priorityEnds ? iso(r.priorityEnds) : undefined); v('newEntries', r?.entries.join('; '));
      names('applicants', r?.searchedNames.length ? r.searchedNames : s.hasLender && lender ? [lender] : clients);
      if (r) { check('Title Number', r.titleNumber, title?.titleNumber, same(r.titleNumber, title?.titleNumber)); row('New Entries', r.entries.length ? r.entries.join('; ') : 'None', null, r.entries.length ? 'flag' : 'ok'); }
      row('Completion', day(completionDay));
      const ends = r?.priorityEnds ? iso(r.priorityEnds) : null;
      if (ends && completionDay && ends < completionDay.slice(0, 10)) row('Priority Ends', day(ends), 'Before completion', 'flag');
      break;
    }
    case 'lender_instructions_received': {
      const all = (xs: string[], ys: string[]) => ys.every((y) => xs.some((x) => nameMatches(x, y)));
      v('accountNumber', r?.accountNumber); v('noticeDays', r?.noticeDays);
      if (r) { check('Lender', r.lender, lender, !!lender && !!r.lender && firmIn(r.lender, lender)); if (r.buyers.length) check('Borrower', r.buyers.join(', '), clients.join(', '), all(r.buyers, clients)); check('Title Number', r.titleNumber, title?.titleNumber, same(r.titleNumber, title?.titleNumber)); }
      else { row('Lender', lender); row('Borrower', clients.join(', ')); row('Title Number', title?.titleNumber); }
      row('Advance', gbp(s.mortgage.facts?.amountPennies));
      break;
    }
    case 'completion_information_received': {
      const ch = (title?.charges ?? []).map((x) => chargee(x.text));
      names('chargesCovered', ch, []);
      row("Seller's Charges", ch.length ? ch.join(', ') : 'None On The Register');
      break;
    }
    case 'certificate_of_title_sent': {
      const k = s.lenderInstructions, notice = k?.noticeDays ?? s.lenderRequirements?.dealing?.noticeDays, acct = Object.values(s.bankDetails).find((b) => b.payeeKind === 'firm_client_account' && b.status === 'verified');
      v('completionDate', iso(completionDay)); v('via', k?.certificateVia ?? s.lenderRequirements?.dealing?.certificateVia);
      row('Lender', lender); row('Panel Number', s.lenderRequirements?.dealing?.panelNumber); row('Mortgage Account', k?.accountNumber); row('Borrower', clients.join(', ')); row('Property', i.matter.address); row('Title Number', title?.titleNumber);
      row('Tenure', title?.tenure === 'leasehold' ? 'Leasehold' : title?.tenure === 'freehold' ? 'Freehold' : null); if (buying) row('Price', gbp(price)); row('Advance', gbp(s.mortgage.facts?.amountPennies));
      row('Advance Paid To', acct ? `${acct.details.accountName}, ${acct.details.sortCode.replace(/(\d\d)(?=\d)/g, '$1-')}, ending ${acct.details.accountNumber.slice(-4)}` : null);
      if (completionDay) row('Submit By', day(subtractWorkingDays(new Date(completionDay), Math.max(1, notice ?? 5), EW_CALENDAR)), notice != null ? `${notice} working days' notice` : null);
      break;
    }
    case 'deposit_received': { const left = s.deposit.contractPennies != null ? s.deposit.contractPennies - (s.deposit.amountPennies ?? 0) : null; v('amountPennies', left && left > 0 ? left : undefined); row('Contract Deposit', gbp(s.deposit.contractPennies)); break; }
    case 'close_matter': {
      const job = deedJob(s.deedJob), b = s.finalBill, keep = retentionDates(s, i.now);
      row('Client', clients.join(', ')); row(job ? 'Completed' : 'Completion', day(s.completion.confirmedAt));
      if (s.postCompletion.ap1ConfirmedAt) row('Registered', day(s.postCompletion.ap1ConfirmedAt));
      if (s.redemption?.status === 'discharged') row('Mortgage Discharged', s.redemption.lender ?? 'Yes');
      if (b) row('Final Bill', gbp(b.amountPennies), `delivered ${day(b.deliveredAt)}`);
      row('File Kept Until', day(keep.destroyAfter));
      break;
    }
    case 'funds_received': {
      const from = i.subject ?? '';
      const asked = (s.money.requested as Record<string, number | undefined>)[from] ?? (from === 'lender' ? s.mortgage.facts?.amountPennies : from === 'buyer_solicitor' ? completionBalance(s) ?? (price != null ? price - (s.deposit.received ? s.deposit.amountPennies ?? s.deposit.contractPennies ?? 0 : 0) : undefined) : from === 'incoming_owner' ? s.considerationPennies ?? undefined : undefined);
      const got = (s.money.received as Record<string, number | undefined>)[from] ?? 0;
      // Paid in full as first asked, and asked again: what is wanted now is the shortfall.
      const short = asked != null && got >= asked ? position(s).shortfallPennies : 0;
      if (short > 0) { v('amountPennies', short); row('Shortfall Requested', gbp(short), `${gbp(got)} already in`); }
      else if (asked != null) { v('amountPennies', Math.max(0, asked - got) || undefined); row('Expected', gbp(asked), got ? `${gbp(got)} already in` : null); }
      v('remitter', from === 'client' ? clients[0] : from === 'lender' ? lender : undefined);
      break;
    }
    case 'funds_requested': if (i.subject === 'client') {
      // A shortfall: what was asked for, what has come, and the difference this request is for.
      const asked = s.money.requested?.client, in_ = position(s);
      if (asked != null && in_.shortfallPennies > 0) { row('Requested', gbp(in_.expectedPennies)); row('Received', gbp(in_.receivedPennies) || '£0'); row('Shortfall', gbp(in_.shortfallPennies), null, 'flag'); break; }
      if (s.deedJob || !/_purchase$/.test(s.transactionType ?? '')) { const job = deedJob(s.deedJob); row('For', job ? asHeading(job.word) : s.transactionType === 'remortgage' ? 'Remortgage' : 'Transfer Of Equity'); if (job?.pays) row('Paid On To', asHeading(job.otherWord)); row('Completion', day(completionDay)); row('Redemption Figure', gbp(s.redemption?.redemptionPennies)); }
      owed(); row('Statement Balance', gbp(s.money.statementBalancePennies == null ? null : Math.abs(s.money.statementBalancePennies))); } break;
    case 'completion_statement_generated': owed(); v('balancePennies', s.money.statementBalancePennies == null ? undefined : Math.abs(s.money.statementBalancePennies)); if (!/_purchase$/.test(s.transactionType ?? '')) row('Price', gbp(price)); break;
    case 'mortgage_redeemed': v('amountPennies', s.redemption?.redemptionPennies); row('Redemption Figure', gbp(s.redemption?.redemptionPennies), s.redemption?.validUntil ? `Valid until ${day(s.redemption.validUntil)}` : null); break;
    case 'redemption_statement_received': row('Lender', s.redemption?.lender ?? lender); row('Completion', day(completionDay)); break;
    case 'record_sdlt_facts': for (const [k, x] of Object.entries(s.sdltFacts ?? {})) v(k, x); break;
    case 'record_cgt_facts': for (const [k, x] of Object.entries(s.cgtFacts ?? {})) v(k, x); break;
    case 'terms_agreed': v('agreedOn', iso(i.now)); break;
    case 'lender_panel_checked': v('lender', lender); v('panelNumber', s.lenderRequirements?.dealing?.panelNumber); break;
    case 'final_bill_delivered': {
      const got = Object.values(s.money.received ?? {}).reduce((a: number, x) => a + (x ?? 0), 0), out_ = s.payments.reduce((a, p) => a + (p.amountPennies ?? 0), 0);
      // What the statement charged the client: our fees and what we paid out for them.
      const billed = (s.money.statementLines ?? []).filter((l) => l.pennies && /fee|disbursement|search|land registry/i.test(l.label) && !/reservation fee|deducted from the advance/i.test(l.label));
      billed.forEach((l) => row(l.label.replace(/^Less /, '').replace(/^./, (x) => x.toUpperCase()), gbp(l.pennies)));
      v('amountPennies', billed.reduce((a, l) => a + (l.pennies ?? 0), 0) || undefined);
      row('Client', clients.join(', ')); row('Completed', day(s.completion.confirmedAt)); row('Price', gbp(price)); row('Received On Client Account', got ? gbp(got) : null); row('Paid Out', out_ ? gbp(out_) : null);
      break;
    }
    case 'notice_of_assignment_served': row('New Owner', clients.join(', ')); row('Title Number', title?.titleNumber); if (s.hasLender) row('Lender', lender); break;
    case 'formula_c_release_given': { const t = new Date(i.now); t.setHours(17, 0, 0, 0); v('until', t.toISOString()); v('givenTo', i.otherSolicitor); break; }
    case 'undertaking_given': row('Charges To Redeem', (title?.charges ?? []).map((x) => chargee(x.text)).join(', ') || (s.hasExistingMortgage ? s.redemption?.lender ?? 'Existing Mortgage' : 'None On The Register')); break;
    case 'draft_transfer_approved': row('Registered Owner', (title?.proprietors ?? []).join(', ')); row('Title Number', title?.titleNumber); row('Price', gbp(price)); break;
    case 'longstop_date_recorded': v('date', iso(s.longStopDate)); break;
    case 'contract_pack_sent': {
      row('To', i.otherSolicitor); row('Title Number', title?.titleNumber);
      const forms = s.propertyForms.forms;
      row('Property Forms', s.propertyForms.status === 'received' ? `Received${forms.length ? `: ${forms.join(', ')}` : ''}` : 'Not Received', null, s.propertyForms.status === 'received' ? 'ok' : 'flag');
      row('Official Copies', s.title.documentId ? 'Held' : 'Not Held', null, s.title.documentId ? 'ok' : 'flag');
      if (s.transactionType === 'leasehold_sale') row('Management Pack', ['not_started', 'requested'].includes(s.managementPack.status) ? 'Not Received' : 'Held', null, ['not_started', 'requested'].includes(s.managementPack.status) ? 'flag' : 'ok');
      contractChecks(); break;
    }
    case 'contract_approved': contractChecks(); if (s.targetCompletionDate) row('Target Completion', day(s.targetCompletionDate)); break;
    case 'auction_result': v('on', iso(s.targetExchangeDate && s.targetExchangeDate.slice(0, 10) <= i.now.toISOString().slice(0, 10) ? s.targetExchangeDate : i.now)); row('Price', gbp(price)); if (price) row('10% Deposit', gbp(Math.round(price / 10))); break;
    case 'charge_statement_received': case 'charge_redeemed': {
      const ch = s.otherCharges.find((x) => x.id === i.subject);
      if (!ch) break;
      row('Charge', ch.chargee);
      if (command === 'charge_redeemed') { v('amountPennies', ch.redemptionPennies); row('Redemption Figure', gbp(ch.redemptionPennies), ch.validUntil ? `Valid until ${day(ch.validUntil)}` : null, ch.validUntil && ch.validUntil.slice(0, 10) < i.now.toISOString().slice(0, 10) ? 'flag' : undefined); }
      else row('Completion', day(completionDay));
      break;
    }
    case 'completion_information_replied': {
      const ours = Object.values(s.bankDetails).filter((b) => b.payeeKind === 'firm_client_account'), ok = ours.find((b) => b.status === 'verified');
      row('Completion', day(completionDay));
      row('Our Client Account', ok ? `${ok.details.accountName}, ending ${ok.details.accountNumber.slice(-4)}` : ours.length ? 'Not Verified' : 'Not Recorded', null, ok ? 'ok' : 'flag');
      if ((title?.charges ?? []).length) row('Undertaking To Redeem', (title?.charges ?? []).map((x) => chargee(x.text)).join(', '));
      break;
    }
    case 'draft_transfer_sent': row('To', i.otherSolicitor); row('Title Number', title?.titleNumber); row('Transferor', (title?.proprietors ?? []).join(', ') || sellers.join(', ')); row('Transferee', clients.join(', ')); row('Price', gbp(price)); break;
    case 'retention_released': {
      const kept = Object.values(s.issues).filter((x) => x.kind === 'retention_held' || x.resolution === 'retention_agreed').find((x) => x.costPennies || x.status === 'open');
      if (kept) { v('amountPennies', kept.costPennies); row('Retention', kept.title, gbp(kept.costPennies)); if (kept.details?.releasedWhen) row('Released When', String(kept.details.releasedWhen)); }
      row('Lender', lender); break;
    }
    case 'formula_c_release_lapsed': { const rel = s.exchange.release; if (rel) { row('Released To', rel.givenTo); row('Until', at(rel.until)); v('reason', `No call before the release ended at ${new Date(rel.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}`); } break; }
    case 'client_money_reviewed': {
      for (const [from, got] of Object.entries(s.money.received)) if (got) row(`Received From ${{ lender: 'Lender', client: 'Client', buyer_solicitor: "Buyer's Solicitor", incoming_owner: 'Incoming Owner', isa_provider: 'ISA Provider' }[from] ?? from}`, gbp(got));
      for (const x of s.money.refunds.filter((y) => !y.paidAt)) row('To Be Returned', gbp(x.amountPennies) || 'Amount To Confirm', x.reason);
      if (s.moneyReview) { row('Last Reviewed', day(s.moneyReview.at), s.moneyReview.reason); v('reason', s.moneyReview.reason); }
      v('reviewOn', iso(plus(i.now.toISOString(), 30))); break;
    }
    case 'records_destroyed': case 'records_kept_longer': {
      const cdd = i.subject === 'cdd', due = cdd ? s.retention?.cddUntil : s.retention?.destroyAfter;
      row('Records', cdd ? 'Identity And Source Of Funds Records' : 'The Whole File'); row('Client', clients.join(', ')); row('Completed', day(s.completion.confirmedAt)); row('Keep Until', day(due));
      const live = Object.values(s.issues).filter((x) => (x.status === 'open' || x.status === 'negotiating') && x.gate !== 'none' || (x.kind === 'complaint' && x.status === 'open'));
      if (live.length) row('Open Issues', live.map((x) => x.title).join('; '), null, 'flag');
      if (command === 'records_kept_longer' && due) { const t = new Date(due); t.setUTCFullYear(t.getUTCFullYear() + 1); v('until', iso(t)); }
      break;
    }
    case 'requisition_extended': {
      const q = s.postCompletion.requisitions.find((x) => x.eventId === i.subject) ?? s.postCompletion.requisitions.find((x) => !x.respondedAt);
      if (q) { row('Requisition Received', day(q.receivedAt)); row('Reply Date', day(q.deadline), null, q.deadline && q.deadline.slice(0, 10) < i.now.toISOString().slice(0, 10) ? 'flag' : undefined); }
      if (s.preCompletion.prioritySearchExpiresAt) row('Priority Ends', day(s.preCompletion.prioritySearchExpiresAt));
      break;
    }
    case 'refund_paid': {
      const x = s.money.refunds.find((y) => y.id === i.subject);
      if (!x) break;
      row('Amount', gbp(x.amountPennies) || 'To Be Confirmed'); row('To', x.to ?? ({ lender: lender ?? 'Lender', client: clients.join(', '), buyer_solicitor: i.otherSolicitor ?? "Buyer's Solicitor", incoming_owner: 'Incoming Owner', isa_provider: 'ISA Provider' } as Record<string, string>)[x.toRole]);
      row('Reason', x.reason); row('Return By', day(x.dueAt), null, x.dueAt.slice(0, 10) < i.now.toISOString().slice(0, 10) ? 'flag' : undefined);
      break;
    }
    case 'property_forms_received': {
      const f = s.propertyForms.forms; row('Client', clients.join(', ')); row('Property', i.matter.address);
      row('Requested', s.propertyForms.status === 'requested' ? f.join(', ') || 'TA6, TA10' : null);
      break;
    }
    case 'enquiry_replies_sent': { const open = Object.values(s.inboundEnquiries).filter((q) => !q.repliedAt); row('To', i.otherSolicitor); row('Enquiries', open.length ? `${open.length} To Answer` : null); open.slice(0, 12).forEach((q, n) => row(`${n + 1}`, q.question)); break; }
    case 'lender_consent_received': row('Lender', s.lenderConsent.lender ?? lender); row('Property', i.matter.address); row('Owners After The Transfer', (s.partyNames ?? []).join(', ')); break;
    case 'management_pack_requested': break;
    default: break;
  }
  if (r && ['discharge_confirmed', 'charge_discharged', 'seller_discharge_received'].includes(command)) v('reference', r.reference);
  // What does not match comes first; the rest keeps its order.
  out.rows = [...out.rows.filter((x) => x.state === 'flag'), ...out.rows.filter((x) => x.state !== 'flag')];
  return out;
}
