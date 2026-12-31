import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailsProblem, type KnownDetails } from '../../../lib/server/comms/details-check';
import { outboundChecklistFor, outboundHoldReason, outboundRuleCatalogue, isLenderReport, parseStatement, runOutboundRules, type OutboundCtx, type OutboundKind } from '../../../lib/server/engine/outbound-rules';
import { ProductionChaser, ProductionClientComms, type CommsDeps, type MatterContactInfo } from '../../../lib/server/comms/client-comms';
import { explainSendError } from '../../../lib/server/comms/errors';
import { initialState, type DecisionState, type MatterState } from '../../../lib/server/engine/types';
import type { RegisterFact } from '../../../lib/server/engine/draft-check';
import { computeSdlt } from '../../../lib/server/engine/sdlt';
import { finishedStatement } from '../../../lib/server/engine/scenarios/statement';
import { TENANT, MATTER, titleClear } from './helpers';

// ───────────────────────────── the details check ─────────────────────────────

const KNOWN: KnownDetails = {
  propertyAddress: '14 Oak Street, Leeds LS6 2QE',
  titleNumbers: ['WYK812045'],
  parties: ['Anna Smith', 'Ben Smith', 'Carol Jones'],
  others: ['Pat Lee', 'Lee & Co Solicitors', 'Other Side LLP', 'Big Bank plc', 'Search Provider Ltd'],
  pricePennies: 30_000_000,
  depositPennies: 3_000_000,
  advancePennies: 24_000_000,
  refs: ['CL12345'],
};

test('details: a wrong title number is a problem, with the one on the file', () => {
  assert.equal(detailsProblem('Title number WYK812054 is registered with absolute title.', KNOWN), 'it names title number WYK812054, the file has WYK812045');
  assert.match(detailsProblem('Title number AB123456.', { ...KNOWN, titleNumbers: [] })!, /file holds no title number/);
  assert.equal(detailsProblem('Our ref CL12345.', KNOWN), null, 'our own reference is not a title number');
});

test('details: a wrong postcode is a problem; the firm\'s own address is not', () => {
  assert.equal(detailsProblem('The property at 14 Oak Street, Leeds LS6 2QF.', KNOWN), 'it names postcode LS6 2QF, the property is LS6 2QE');
  assert.equal(detailsProblem('Post the deeds to 1 High Street, York YO1 7HH.', { ...KNOWN, addresses: ['1 High Street, York YO1 7HH'] }), null);
});

test('details: a wrong client name after a title or in the Dear line is a problem', () => {
  assert.match(detailsProblem('Dear Mrs Smyth,\n\nYour purchase…', KNOWN)!, /it names Mrs Smyth, the file has (Anna|Ben) Smith/);
  assert.match(detailsProblem('Dear Brian,\n\nThank you.', KNOWN)!, /"Dear Brian"/);
  assert.equal(detailsProblem('Dear Anna and Ben,\n\nThank you.', KNOWN), null);
  assert.equal(detailsProblem('Dear Mr and Mrs Smith,\n\nThank you.', KNOWN), null);
});

test('details: staff, providers, the other side and ordinary words are never flagged', () => {
  const text = 'Dear Colleagues,\n\nWe act for the buyer. Please reply to Pat Lee. Search Provider Ltd has the search. Big Bank plc has made the offer.\n\nDear Sir or Madam\n\nPat Lee\nLee & Co Solicitors';
  assert.equal(detailsProblem(text, KNOWN), null);
  assert.equal(detailsProblem('Dear Other Side LLP,\n\nPlease see below.', KNOWN), null);
  assert.equal(detailsProblem('The property is on Lord Street. Our fee is £1,250.', KNOWN), null, 'a street, a fee');
});

test('details: a labelled price, deposit or advance that differs from the file is a problem; a share of it is not', () => {
  assert.equal(detailsProblem('The purchase price of £310,000 is agreed.', KNOWN), 'it gives the price as £310,000, the file has £300,000');
  assert.equal(detailsProblem('Your deposit: £25,000.', KNOWN), 'it gives the deposit as £25,000, the file has £30,000');
  assert.equal(detailsProblem('The mortgage advance of £240,000 is in.', KNOWN), null);
  assert.equal(detailsProblem('Your deposit (normally 10% of the price: £30,000).', KNOWN), null);
});

test('details: a correct message passes', () => {
  assert.equal(detailsProblem('Dear Anna,\n\nYour purchase of 14 Oak Street, Leeds LS6 2QE (title WYK812045) for £300,000 is progressing.', KNOWN), null);
});

// ───────────────────────────── a case ─────────────────────────────

function state(over: Partial<MatterState> = {}): MatterState {
  const s = initialState(TENANT, MATTER);
  return { ...s, enrolled: true, transactionType: 'freehold_purchase', partyNames: ['Anna Smith'], purchasePricePennies: 30_000_000, title: { ...s.title, facts: { ...titleClear(), titleNumber: 'WYK812045' }, status: 'reviewed' }, ...over };
}
const record = { matterRef: 'CL12345', propertyAddress: '14 Oak Street, Leeds LS6 2QE', purchasePricePennies: 30_000_000, buyerNames: ['Anna Smith'], sellerNames: ['Carol Jones'], lender: null };
const ctx = (over: Partial<OutboundCtx>): OutboundCtx => ({ text: '', state: state(), record, register: [], known: { others: ['Pat Lee', 'Lee & Co'] }, ...over });
const held = (kind: OutboundKind, c: OutboundCtx) => outboundHoldReason(kind, c);

// ───────────────────────────── the send path ─────────────────────────────

function deps(base: Partial<MatterState> = {}): { deps: CommsDeps; sent: string[] } {
  const sent: string[] = [];
  const info: MatterContactInfo = { matterRef: 'CL12345', propertyAddress: record.propertyAddress, firmName: 'Lee & Co', feeEarnerName: 'Pat Lee', feeEarnerUserId: 'u1', clientFirstName: 'Anna', clientEmail: 'anna@example.invalid', clientEmails: ['anna@example.invalid'], transaction: 'purchase', clientPhone: null, clientWhatsAppOptIn: false, contacts: { seller_solicitor: { email: 'other@example.invalid', name: 'Other Side LLP' } }, completionDate: null };
  return {
    sent,
    deps: {
      contactInfo: async () => info, whatsapp: null, email: null,
      mailbox: { send: async (_u, _to, subject, html) => { sent.push(`${subject}\n${html}`); return { messageId: 'm1' }; }, draft: async () => ({ messageId: 'd1' }) },
      log: async () => {}, routeToHuman: async () => {}, matterForAddress: async () => null, tenantForAddress: async () => null, chaseMode: 'send',
      outboundContext: async () => ({ state: state(base), record, register: [] }),
    },
  };
}

test('send path: a message naming the wrong title number is held, with the reason a person reads', async () => {
  const { deps: d, sent } = deps();
  const chaser = new ProductionChaser(d);
  await assert.rejects(() => chaser.sendMessage({ tenantId: TENANT, matterId: MATTER, recipientRole: 'seller_solicitor', subject: '14 Oak Street', body: 'Dear Colleagues,\n\nPlease confirm title WYK812054 is the whole of the property.\n\nPat Lee' }), (err: Error) => {
    assert.equal(err.name, 'MessageHeldError');
    assert.match(explainSendError(err).reason, /held back because the details do not match the file: it names title number WYK812054, the file has WYK812045/);
    return true;
  });
  assert.equal(sent.length, 0, 'nothing went');
});

test('send path: a wrong postcode or a wrong client name in an edited client update is held; the right one goes', async () => {
  const { deps: d, sent } = deps();
  const comms = new ProductionClientComms(d);
  await assert.rejects(() => comms.sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'searches_ordered', context: {}, override: { body: 'Hello Anna,\n\nWe have ordered the searches for 14 Oak Street, Leeds LS6 2QF and will let you know.\n\nPat Lee' } }), /postcode LS6 2QF, the property is LS6 2QE/);
  await assert.rejects(() => comms.sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'searches_ordered', context: {}, override: { body: 'Dear Mrs Smyth,\n\nWe have ordered the searches for 14 Oak Street and will let you know.\n\nPat Lee' } }), /Mrs Smyth, the file has Anna Smith/);
  await comms.sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'searches_ordered', context: {}, override: { body: 'Dear Mrs Smith,\n\nWe have ordered the searches for 14 Oak Street, Leeds LS6 2QE and will let you know.\n\nPat Lee' } });
  assert.equal(sent.length, 1);
});

test('send path: enquiries on a sale say we act for the seller, and are numbered', async () => {
  const { deps: d, sent } = deps({ transactionType: 'freehold_sale' });
  const info = await d.contactInfo(TENANT, MATTER);
  d.contactInfo = async () => ({ ...info, transaction: 'sale' });
  await new ProductionChaser(d).sendEnquiries({ tenantId: TENANT, matterId: MATTER, enquiryId: 'E1', text: 'Please confirm the boundary.' });
  assert.match(sent[0], /We act for the seller of/);
  assert.match(sent[0], /1\. Please confirm the boundary/);
});

test('send path: the report on title is held while it carries draft markers, and goes clean', async () => {
  const { deps: d, sent } = deps();
  const comms = new ProductionClientComms(d);
  const draft = (content: string) => ({ id: 'doc', tenantId: TENANT, matterId: MATTER, docType: 'REPORT_ON_TITLE_DRAFT', fileName: 'r', webUrl: null, extractedFacts: { content }, extractionConfidence: 1 });
  await assert.rejects(() => comms.sendReportOnTitle({ tenantId: TENANT, matterId: MATTER, draftDocument: draft('REPORT ON TITLE (DRAFT)\nThe price is [NOT ON FILE: £310,000] [1].\n\nSOURCES\n1. Contract') as never }), /\[NOT ON FILE: …\] marker/);
  await comms.sendReportOnTitle({ tenantId: TENANT, matterId: MATTER, draftDocument: draft('Report on title for Anna Smith\n\n14 Oak Street, Leeds LS6 2QE, title WYK812045. The price is £300,000.') as never });
  assert.equal(sent.length, 1);
});

// ───────────────────────────── rule sets: pass and fail ─────────────────────────────

test('client messages: wrong-side words, raw dates, a death and an away client are held', () => {
  const sale = state({ transactionType: 'freehold_sale' });
  assert.match(held('client_message', ctx({ state: sale, subject: 'x', text: 'Hello Anna,\n\nYour purchase of 14 Oak Street is going well. More soon from us.' }))!, /purchase words on a sale/);
  assert.match(held('client_message', ctx({ subject: 'x', text: 'Hello Anna,\n\nWe chased the enquiry raised 2026-11-30 again today for you.' }))!, /raw date/);
  const dead = state({ partyEvents: [{ event: 'died', party: 'Anna Smith', at: '2026-11-01', hasAttorney: null }] });
  assert.match(held('client_message', ctx({ state: dead, subject: 'x', text: 'Hello Anna,\n\nA quick update on 14 Oak Street from us all here.' }))!, /has died/);
  const away = state({ availability: [{ party: 'client', from: '2026-12-01', until: '2026-12-20', note: null } as never] });
  assert.match(held('client_message', ctx({ state: away, template: 'chase_property_forms', now: new Date('2026-12-07T10:00:00Z'), subject: 'x', text: 'Hello Anna,\n\nWe still need your property forms for 14 Oak Street.' }))!, /away until 2026-12-20/);
  assert.equal(held('client_message', ctx({ template: 'searches_ordered', subject: 'x', text: 'Hello Anna,\n\nWe have ordered the searches for 14 Oak Street, Leeds LS6 2QE.' })), null);
});

test('client messages: a chase for the proof-of-funds form must carry the form; an edited date must be one the case holds', () => {
  const s = state({ proofOfFunds: { ...initialState(TENANT, MATTER).proofOfFunds, status: 'requested', formUrl: 'https://x.invalid/pof/abc' } });
  assert.match(held('client_message', ctx({ state: s, template: 'chase_proof_of_funds', subject: 'x', text: 'Hello Anna,\n\nPlease complete the proof-of-funds form we sent.' }))!, /without the form's link/);
  assert.equal(held('client_message', ctx({ state: s, template: 'chase_proof_of_funds', subject: 'x', text: 'Hello Anna,\n\nPlease complete the form: https://x.invalid/pof/abc' })), null);
  const t = state({ targetCompletionDate: '2027-01-15' });
  assert.match(held('client_message', ctx({ state: t, edited: true, now: new Date('2026-12-07T00:00:00Z'), subject: 'x', text: 'Hello Anna,\n\nWe expect to complete on 22 January 2027 for 14 Oak Street.' }))!, /22 January 2027, which the case does not hold/);
  assert.equal(held('client_message', ctx({ state: t, edited: true, now: new Date('2026-12-07T00:00:00Z'), subject: 'x', text: 'Hello Anna,\n\nWe are aiming to complete on 15 January 2027 for 14 Oak Street.' })), null);
});

test('counterparty: finances, gifts, AML, the client\'s chain and tipping off are held; progress passes', () => {
  assert.match(held('counterparty_message', ctx({ subject: 'x', text: 'Dear Colleagues,\n\nOur client is waiting for a gifted deposit from her parents.' }))!, /a gift/);
  assert.match(held('counterparty_message', ctx({ subject: 'x', text: 'Dear Colleagues,\n\nThe ID check on our client is still with the provider.' }))!, /ID \/ AML/);
  const chain = state({ relatedMatter: { matterId: 'm2', relation: 'sale', linkedAt: '2026-10-01' }, shareChain: false });
  assert.match(held('counterparty_message', ctx({ state: chain, subject: 'x', text: 'Dear Colleagues,\n\nOur client\'s sale is ready to exchange as well.' }))!, /without their consent/);
  const aml = state({ abandoned: { at: '2026-11-01', reason: 'aml', detail: null, stage: 'pre_contract' } });
  assert.match(held('counterparty_message', ctx({ state: aml, subject: 'x', text: 'Dear Colleagues,\n\nOur client will not proceed with the purchase.' }))!, /AML or suspected fraud/);
  assert.equal(held('counterparty_message', ctx({ subject: 'x', text: 'Dear Colleagues,\n\nWe act for the buyer of 14 Oak Street. Searches are back and we are ready to exchange.' })), null);
});

test('a report to the lender may say where the money comes from; the other side and the agent never hear it, nor the lender about ID or health', () => {
  const gift = 'Dear Colleagues,\n\nOur client is using a gifted deposit of £40,000 from her mother towards 14 Oak Street.';
  const to = (role: 'lender' | 'estate_agent') => [{ role, addresses: ['x@x.invalid'] }];
  assert.equal(held('counterparty_message', ctx({ lenderReport: true, recipients: to('lender'), subject: 'x', text: gift })), null);
  assert.match(held('counterparty_message', ctx({ recipients: to('lender'), subject: 'x', text: gift }))!, /a gift/, 'a progress update to the lender still says nothing of it');
  assert.match(held('counterparty_message', ctx({ recipients: to('estate_agent'), subject: 'x', text: gift }))!, /a gift/);
  assert.match(held('counterparty_message', ctx({ lenderReport: true, recipients: to('lender'), subject: 'x', text: 'Dear Colleagues,\n\nThe ID check on our client is still with the provider.' }))!, /ID \/ AML/);
  assert.equal(isLenderReport({ kind: 'party_message', recipientRole: 'lender' }), true);
  assert.equal(isLenderReport({ kind: 'party_message', recipientRole: 'estate_agent' }), false);
});

test('a finished completion statement has no draft marker left, and its balance is the sum of its lines', () => {
  const r = (l: string, v: string) => `${l.padEnd(52)}${v.padStart(16)}`;
  const draft = ['COMPLETION STATEMENT (DRAFT — requires conveyancer approval before sending)', '', 'Completion date: 2027-01-04', '', r('Purchase price', '£385,000.00'), r('Less deposit paid on exchange', '(£38,500.00)'), r('Our fees', '[TO CONFIRM]'), r('Bank transfer fee', '[TO CONFIRM]'), '', r('BALANCE REQUIRED FROM YOU (before the items to confirm)', '£346,500.00'), '', 'POINTS FOR THE CONVEYANCER TO CONFIRM', '- SDLT: check', ''].join('\n');
  const done = finishedStatement(draft, 'buyer');
  assert.doesNotMatch(done.text!, /TO CONFIRM|DRAFT|before the items/);
  assert.equal(done.balancePennies, 38_500_000 - 3_850_000 + 174_000 + 3_600);
  assert.equal(parseStatement(done.text!).balance, done.balancePennies);
  assert.equal(finishedStatement(`${draft}\n- Mortgage advance: amount not on the file`, 'buyer').text, null, 'a statement missing the advance cannot be finished');
});

test('enquiries: unnumbered, already answered, wrong side or without our reference are held', () => {
  const s = state({ enquiries: { E1: { enquiryId: 'E1', subject: 'Boundary', status: 'replied', raisedAt: '2026-11-01', repliedAt: '2026-11-05', documentId: null, decisionEventId: null, resolution: null } } });
  const ok = 'Dear Colleagues,\n\nWe act for the buyer of 14 Oak Street. Our ref CL12345.\n\n1. Please confirm the boundary.';
  assert.match(held('enquiries', ctx({ state: s, enquiryId: 'E1', subject: 'x', text: ok }))!, /already replied/);
  assert.match(held('enquiries', ctx({ subject: 'x', text: ok.replace('1. ', '') }))!, /not numbered/);
  assert.match(held('enquiries', ctx({ state: state({ transactionType: 'freehold_sale' }), subject: 'x', text: ok }))!, /we act for the buyer/i);
  assert.match(held('enquiries', ctx({ subject: 'x', text: ok.replace('Our ref CL12345.', '') }))!, /reference CL12345/);
  assert.match(held('enquiries', ctx({ subject: 'x', text: `${ok}\n2. Is the gift from the donor declared?` }))!, /a gift/);
  assert.equal(held('enquiries', ctx({ subject: 'x', text: ok, recipients: [{ role: 'seller_solicitor', addresses: ['o@x.invalid'] }] })), null);
});

test('signing pack: missing witness or dating words, a borrower missing from the offer, a contract against the register', () => {
  const deeds = { wet: ['transfer' as const, 'mortgage_deed' as const], electronic: [], missingFiles: [] };
  const good = 'Hello Anna,\n\nSign in front of an independent adult witness. Please do not date anything.\n\nPat Lee';
  assert.match(held('signing_pack', ctx({ deeds, subject: 'x', text: 'Hello Anna,\n\nPlease sign the attached and post them back to us.\n\nPat Lee' }))!, /witness instructions and the instruction not to date/);
  const offer = state({ partyNames: ['Anna Smith', 'Ben Brown'], mortgage: { ...initialState(TENANT, MATTER).mortgage, facts: { lender: 'Big Bank', borrowerNames: ['Anna Smith'], conditions: [], confidence: 1 } } });
  assert.match(held('signing_pack', ctx({ state: offer, deeds, subject: 'x', text: good }))!, /does not name Ben Brown as a borrower/);
  const reg: RegisterFact[] = [{ id: 'f1', documentId: 'd1', documentLabel: 'Contract', key: 'contract.title_number', value: 'WYK999999', page: 1, quote: null }];
  assert.match(held('signing_pack', ctx({ register: reg, deeds, subject: 'x', text: good }))!, /contract's title number WYK999999 is not the register's WYK812045/);
  assert.equal(held('signing_pack', ctx({ deeds, subject: 'x', text: good })), null);
});

const STATEMENT = (over: { deposit?: string; balance?: string; extra?: string } = {}) => [
  'COMPLETION STATEMENT',
  '',
  'Property: 14 Oak Street, Leeds LS6 2QE',
  'Buyer: Anna Smith',
  'Completion date: 2027-01-15',
  '',
  'PURCHASE',
  `${'Purchase price'.padEnd(52)}${'£300,000.00'.padStart(16)}`,
  `${'Less deposit paid on exchange'.padEnd(52)}${`(${over.deposit ?? '£30,000.00'})`.padStart(16)}`,
  `${'Stamp Duty Land Tax (estimate, England)'.padEnd(52)}${`£${(computeSdlt(30_000_000, { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }).totalPennies / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`.padStart(16)}`,
  ...(over.extra ? [over.extra] : []),
  '',
  `${'BALANCE REQUIRED FROM YOU'.padEnd(52)}${(over.balance ?? `£${((30_000_000 - 3_000_000 + computeSdlt(30_000_000, { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }).totalPennies) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`).padStart(16)}`,
].join('\n');

test('completion statement: reconciles, price and deposit as the contract, SDLT as computed, nothing left to confirm', () => {
  const s = state({ exchange: { ...initialState(TENANT, MATTER).exchange, completionDate: '2027-01-15' }, deposit: { received: true, at: '2026-12-01', amountPennies: 3_000_000, contractPennies: 3_000_000 } });
  const reg: RegisterFact[] = [{ id: 'f1', documentId: 'd1', documentLabel: 'Contract', key: 'contract.price_pennies', value: '30000000', page: 1, quote: null }, { id: 'f2', documentId: 'd1', documentLabel: 'Contract', key: 'contract.deposit_pennies', value: '3000000', page: 1, quote: null }];
  const msg = { subject: 'x', body: 'Hello Anna,\n\nNever send money to bank details you receive by email.' };
  assert.equal(parseStatement(STATEMENT()).rows.length, 3);
  const pass = runOutboundRules('completion_statement', ctx({ state: s, register: reg, text: STATEMENT(), message: msg }));
  assert.deepEqual(pass.problems, []);
  assert.ok(pass.passed.some((p) => p.id === 'cs_reconciles'));
  const bad = runOutboundRules('completion_statement', ctx({ state: s, register: reg, text: STATEMENT({ deposit: '£25,000.00', extra: `${'Our fees'.padEnd(52)}${'[TO CONFIRM]'.padStart(16)}` }), message: { subject: 'x', body: 'Hello Anna, the statement is attached.' } }));
  const ids = bad.problems.map((p) => p.id);
  for (const id of ['cs_reconciles', 'cs_deposit', 'cs_no_to_confirm', 'cs_fraud_warning']) assert.ok(ids.includes(id), `${id} flagged: ${ids.join(', ')}`);
  assert.ok(bad.problems.find((p) => p.id === 'cs_no_to_confirm')!.enforce === 'hold');
});

test('report on title: the checklist flags what it does not cover and lists what passed', () => {
  const s = state({ searches: { LLC1: { searchType: 'LLC1', cycle: 1, status: 'reviewed', orderedAt: null, returnedAt: null, documentId: 'ds', facts: null, flags: [], decisionEventId: null, resolution: null } }, reportOnTitle: { ...initialState(TENANT, MATTER).reportOnTitle, status: 'drafted', draftDocumentId: 'r1' } });
  const d = { kind: 'report_on_title', eventId: 'ev1', summary: '', sourceDocumentId: 'r1', citations: [], options: ['approve'], summarisedBy: 'x', seq: 1, createdAt: '', status: 'pending', openedBy: [], resolvedBy: null, resolvedAt: null, resolution: null, resolutionEventId: null, note: null, subject: null, origin: null } as DecisionState;
  const thin = outboundChecklistFor(d, s, { content: 'Dear Anna Smith,\n\nYour purchase of 14 Oak Street, Leeds LS6 2QE.', record, signer: 'Pat Lee' });
  const flags = thin.flags.map((f) => f.text).join('\n');
  assert.match(flags, /title number WYK812045/);
  assert.match(flags, /local land charges search/);
  assert.match(flags, /SDLT estimate/);
  assert.ok(thin.passed.some((p) => p.text === 'Names every buyer'));
  const sdlt = computeSdlt(30_000_000, { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }).totalPennies;
  const full = outboundChecklistFor(d, s, { content: `Dear Anna Smith,\n\n14 Oak Street, Leeds LS6 2QE, title WYK812045, freehold, absolute title. The price is £300,000. The local land charges search is clear. Stamp duty will be £${(sdlt / 100).toLocaleString('en-GB')}.`, record, signer: 'Pat Lee' });
  assert.deepEqual(full.flags.map((f) => f.text), []);
});

test('catalogue: every kind, every rule with a why and an enforcement; the manual ones say so', () => {
  const c = outboundRuleCatalogue();
  const kinds = new Set(c.map((r) => r.kind));
  for (const k of ['report_on_title', 'completion_statement', 'enquiries', 'client_message', 'counterparty_message', 'signing_pack', 'certificate_of_title', 'sdlt_return', 'ap1', 'notice_to_complete', 'memorandum_of_exchange']) assert.ok(kinds.has(k as never), k);
  assert.ok(c.every((r) => r.why.length > 10 && ['hold', 'warn', 'manual'].includes(r.enforce)));
  assert.ok(c.filter((r) => r.enforce === 'manual').length >= 4);
});
