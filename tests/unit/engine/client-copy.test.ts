import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientCopy, copyGaps, gapsReason, notOnFileClaims } from '../../../lib/server/engine/client-copy';
import { checkDraft, renderChecked, type RegisterFact } from '../../../lib/server/engine/draft-check';
import { assembleReport } from '../../../lib/server/engine/ai';
import { buildCompletionStatement } from '../../../lib/server/engine/completion-statement';
import { runOutboundRules } from '../../../lib/server/engine/outbound-rules';
import { explainSendError } from '../../../lib/server/comms/errors';
import { initialState, type MatterState } from '../../../lib/server/engine/types';
import { harness, firstDecision, TENANT, MATTER, USER, idClear, searchClear, titleClear } from './helpers';

const reg = (id: string, key: string, value: string, label = 'Official copy'): RegisterFact => ({ id, documentId: `doc-${id}`, documentLabel: label, key, value, page: 1, quote: null });
/** What the report's own no_markers rule finds in a text: [] = it would go. */
const markers = (text: string) => runOutboundRules('report_on_title', { text, state: null, record: null, register: [] }).problems.filter((p) => p.id === 'no_markers').map((p) => p.text);

test('client copy of the template drafter shape: no DRAFT heading, no [n], no source lists; struck claims unwrapped', () => {
  const draft = [
    'REPORT ON TITLE (DRAFT — requires conveyancer approval before sending)',
    '',
    'Title: ON123456 (freehold).',
    '  Covenant: Not to use the property other than as a private dwelling.',
    '',
    'Searches:',
    '  CON29: resolved — no issues',
    '',
    'The price is £385,000 and the ground rent is £250 a year.',
  ].join('\n');
  const checked = renderChecked(draft, checkDraft(draft, [reg('t1', 'title.number', 'ON123456'), reg('o1', 'offer.price_pennies', '38500000', 'Mortgage offer')]));
  assert.match(checked, /\[NOT ON FILE: £250\]/);
  assert.match(checked, /\[1\]/);
  assert.match(checked, /^SOURCES$/m);
  const copy = clientCopy(checked);
  assert.doesNotMatch(copy, /DRAFT|REPORT ON TITLE|SOURCES|NOT FROM THE FILE|NOT ON FILE|\[\d/);
  assert.match(copy, /^Title: ON123456 \(freehold\)\.$/m);
  assert.match(copy, /ground rent is £250 a year\.$/m);
  assert.match(copy, /  Covenant: Not to use/, 'indentation kept');
  assert.deepEqual(markers(copy), []);
  assert.deepEqual(markers(checked).length, 1, 'the draft itself would be held');
});

test('client copy of the AI drafter shape: "Sources:" lines and the points to confirm go; a [CONVEYANCER TO CONFIRM] gap stays', () => {
  const known = new Map([['d1', { id: 'd1', tenantId: TENANT, matterId: MATTER, docType: 'TITLE', fileName: 'Official copy.pdf', webUrl: null, extractedFacts: null, extractionConfidence: 1 }]]);
  const { content } = assembleReport({
    sections: [
      { heading: 'Introduction', body: 'Dear Anna, this is our report on 7 Mill Lane.', sourceDocumentIds: [] },
      { heading: 'The title', body: 'The property is freehold. The boundary on the north side is [CONVEYANCER TO CONFIRM].', sourceDocumentIds: ['d1'] },
    ],
    outstanding: ['Check the boundary with the seller', 'Confirm the rights of way'],
  }, known);
  const copy = clientCopy(content);
  assert.doesNotMatch(copy, /DRAFT|Sources:|POINTS FOR THE CONVEYANCER|Check the boundary with the seller/);
  assert.match(copy, /^THE TITLE$/m);
  assert.match(copy, /north side is \[CONVEYANCER TO CONFIRM\]\./);
  assert.deepEqual(copyGaps(copy).map((g) => g.marker), ['[CONVEYANCER TO CONFIRM]']);
  assert.deepEqual(markers(copy), ['It still carries a [CONVEYANCER TO CONFIRM] gap'], 'the gap still holds the send');
});

test('client copy of the completion statement: the title stays without "(DRAFT …)", the lists go, every [TO CONFIRM] stays', () => {
  const state: MatterState = { ...initialState(TENANT, MATTER), transactionType: 'freehold_purchase', hasLender: false, exchange: { ...initialState(TENANT, MATTER).exchange, completionDate: '2027-01-15' } } as MatterState;
  const register = [reg('c1', 'contract.price_pennies', '30000000', 'Contract'), reg('c2', 'contract.deposit_pennies', '3000000', 'Contract')];
  const built = buildCompletionStatement({ state, side: 'buyer', register, record: { propertyAddress: '14 Oak Street, Leeds LS6 2QE', purchasePricePennies: 30000000, buyerNames: ['Anna Smith'], sellerNames: [] } });
  const checked = renderChecked(built.text, checkDraft(built.text, register, { allowed: [...built.allowed, '2027-01-15', 'Anna Smith', '14 Oak Street, Leeds LS6 2QE'] }));
  assert.match(checked, /POINTS FOR THE CONVEYANCER TO CONFIRM/);
  const copy = clientCopy(checked);
  assert.match(copy, /^COMPLETION STATEMENT$/m);
  assert.doesNotMatch(copy, /DRAFT|POINTS FOR THE CONVEYANCER|SOURCES|Every figure above|\[\d+\]/);
  assert.match(copy, /Our fees\s+\[TO CONFIRM\]/);
  assert.match(copy, /Purchase price\s+£300,000/);
  const why = gapsReason('completion statement', copy)!;
  assert.match(why, /^the completion statement still has \d+ gaps a person must fill in before it goes to the client: “Our fees \[TO CONFIRM\]”/);
  // With the gaps filled in it reads clean to the statement's own hold rule.
  const filled = copy.replace(/\[TO CONFIRM\]/g, '£100');
  assert.equal(gapsReason('completion statement', filled), null);
  assert.equal(runOutboundRules('completion_statement', { text: filled, state, record: null, register: [] }).problems.filter((p) => p.id === 'cs_no_to_confirm').length, 0);
});

test('a held gap reads plainly on its task', () => {
  const ex = explainSendError(new Error(`Not sent: the message looks wrong (${gapsReason('report', 'Title: ON1 (freehold).\nThe boundary is [CONVEYANCER TO CONFIRM].')}). Check it and send it by hand, or fix the case and try again.`));
  assert.match(ex.reason, /^The report still has 1 gap a person must fill in before it goes to the client: “The boundary is \[CONVEYANCER TO CONFIRM\]\.”\. Nothing was sent\.$/);
  assert.match(ex.steps.join(' '), /Mark Complete/);
});

test('every [NOT ON FILE] claim, once, as a checklist line', () => {
  const t = 'The rent is [NOT ON FILE: £250] a year [2].\nThe lease began on [NOT ON FILE: 1 April 1999]. It was [NOT ON FILE: £250] then.';
  const c = notOnFileClaims(t);
  assert.deepEqual(c.map((x) => x.claim), ['£250', '1 April 1999']);
  assert.equal(c[0].sentence, 'The rent is £250 a year.');
  assert.match(c[0].line, /^Not on the file: “£250” \(in “The rent is £250 a year\.”\)/);
  assert.deepEqual(notOnFileClaims('Nothing struck here [1].'), []);
});

// ── the service path: what is approved is what goes, and is filed ──────────────────────

async function toApproval() {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, requireProofOfFunds: false, requireExchangeAuthority: false, hasLender: false, requiredSearches: ['CON29'], targetExchangeDate: '2026-11-20', targetCompletionDate: '2026-12-04' });
  await h.svc.requestIdCheck(TENANT, MATTER, USER);
  await h.svc.idCheckResultReceived(TENANT, MATTER, h.doc(idClear()));
  await h.svc.searchReturned(TENANT, MATTER, 'CON29', h.doc(searchClear('CON29')));
  const titleDoc = h.doc(titleClear());
  h.ports.documents.register = { facts: [{ id: 'f-title', documentId: titleDoc, documentLabel: 'Official copy', key: 'title.number', value: titleClear().titleNumber, page: 1, quote: null }], allowed: [] };
  await h.svc.titleReceived(TENANT, MATTER, titleDoc);
  const rot = firstDecision(await h.svc.getState(TENANT, MATTER), 'report_on_title');
  await h.svc.openDecisionSource(TENANT, MATTER, rot.eventId, USER);
  const draft = h.ports.documents.all().find((d) => d.docType === 'REPORT_ON_TITLE_DRAFT')!;
  return { h, rot, draftText: (draft.extractedFacts as { content: string }).content };
}

test('an approved report goes to the client clean, and the clean copy is filed and recorded on the sent event', async () => {
  const { h, rot, draftText } = await toApproval();
  assert.match(draftText, /\(DRAFT|SOURCES|\[\d\]/, 'the reviewer sees the marked-up draft');
  await h.svc.resolveDecision(TENANT, MATTER, rot.eventId, USER, 'approve', null);
  const s = await h.svc.getState(TENANT, MATTER);
  assert.equal(s.reportOnTitle.status, 'sent');
  const sent = h.ports.clientComms.reports.at(-1)!;
  assert.equal(sent.content, clientCopy(draftText));
  assert.deepEqual(markers(sent.content), []);
  const filed = h.ports.documents.all().find((d) => d.id === sent.documentId)!;
  assert.equal(filed.docType, 'REPORT_ON_TITLE');
  assert.equal(s.reportOnTitle.clientCopyDocumentId, filed.id);
});

test('an edited client copy is what is sent, and the approval event keeps it', async () => {
  const { h, rot } = await toApproval();
  const words = 'Dear Anna,\n\nYour report on title for 7 Mill Lane. The title is clear.\n\nPat Lee';
  await h.svc.resolveDecision(TENANT, MATTER, rot.eventId, USER, 'approve', null, null, null, null, { body: words });
  assert.equal(h.ports.clientComms.reports.at(-1)!.content, words);
  const approval = (await h.svc.listEvents(TENANT, MATTER)).find((e) => e.type === 'report_on_title_approved')!;
  assert.equal((approval.payload as { clientCopy?: string }).clientCopy, words);
  assert.equal((await h.svc.getState(TENANT, MATTER)).reportOnTitle.status, 'sent');
});

test('a [TO CONFIRM] left in the client copy holds the send, with a task that says which gap to fill', async () => {
  const { h, rot } = await toApproval();
  await h.svc.resolveDecision(TENANT, MATTER, rot.eventId, USER, 'approve', null, null, null, null, { body: 'Dear Anna,\n\nThe boundary on the north side is [CONVEYANCER TO CONFIRM].\n\nPat Lee' });
  const s = await h.svc.getState(TENANT, MATTER);
  assert.equal(s.reportOnTitle.status, 'approved', 'not sent');
  assert.equal(h.ports.clientComms.reports.length, 0);
  const issue = Object.values(s.issues).find((i) => i.kind === 'send_failed')!;
  assert.ok(issue, 'a task, never silence');
  assert.match(issue.detail ?? '', /The report still has 1 gap a person must fill in before it goes to the client: “The boundary on the north side is \[CONVEYANCER TO CONFIRM\]\.”/);
});

// ── the report written without a model passes every rot_* rule ─────────────────────────
import { templateReport } from '../../../lib/server/engine/report-template';

test('the template report on a full leasehold purchase with a mortgage passes every rot_* rule, and its clean copy has no gap', () => {
  const s0 = initialState(TENANT, MATTER);
  const state: MatterState = {
    ...s0, enrolled: true, stage: 'contract_review', transactionType: 'leasehold_purchase', partyNames: ['Anna Smith', 'Ben Brown'], purchasePricePennies: 30_000_000, hasLender: true,
    targetExchangeDate: '2027-01-08', targetCompletionDate: '2027-01-22',
    deposit: { ...s0.deposit, contractPennies: 3_000_000 },
    title: { ...s0.title, status: 'reviewed', facts: { titleNumber: 'WYK812045', tenure: 'leasehold', titleClass: 'good_leasehold', confidence: 1,
      restrictions: [{ code: 'R1', text: 'No disposition of the registered estate is to be registered without a certificate signed by the management company', register: 'B' } as never],
      charges: [{ code: 'C1', text: 'Registered charge dated 12 May 2019 in favour of Big Bank plc', register: 'C' } as never],
      covenants: [{ code: 'K1', text: 'Covenants contained in the lease restricting use to a single private dwelling', register: 'C' } as never],
      notices: [{ code: 'N1', text: 'Unilateral notice in respect of a right of pre-emption in favour of Grange Estates Limited', register: 'C' } as never] },
      lease: { unexpiredYears: 96.4, groundRentPenniesPa: 25_000, groundRentReview: 'The rent doubles every 25 years' } },
    managementPack: { ...s0.managementPack, facts: { ...(s0.managementPack.facts ?? {}), serviceChargePenniesPa: 180_000 } as never },
    mortgage: { ...s0.mortgage, status: 'reviewed', facts: { lender: 'Big Bank plc', amountPennies: 24_000_000, borrowerNames: ['Anna Smith', 'Ben Brown'], conditions: [{ code: 'S1', text: 'The valuer requires a satisfactory electrical safety report before completion', standard: false }, { code: 'G1', text: 'Buildings insurance from completion', standard: true }], confidence: 1 } },
    searches: { CON29: { searchType: 'CON29', cycle: 1, status: 'reviewed', orderedAt: null, returnedAt: null, documentId: 'd-con29', facts: null, flags: [], decisionEventId: null, resolution: 'approve' }, DRAINAGE_WATER: { searchType: 'DRAINAGE_WATER', cycle: 1, status: 'reviewed', orderedAt: null, returnedAt: null, documentId: 'd-dw', facts: null, flags: [{ code: 'F', severity: 'low', description: 'A public sewer runs within 3 metres of the building' } as never], decisionEventId: null, resolution: 'approve' } },
    enquiries: { 'CON29-F1': { enquiryId: 'CON29-F1', subject: 'Please confirm the boundary fence on the north side belongs to the property', status: 'reviewed', raisedAt: '2026-11-01', repliedAt: '2026-11-10', documentId: 'd-e1', decisionEventId: null, resolution: 'approve' } },
  } as MatterState;
  const record = { propertyAddress: 'Flat 3, 14 Oak Street, Leeds LS6 2QE', purchasePricePennies: 30_000_000, buyerNames: ['Anna Smith', 'Ben Brown'], sellerNames: ['Carol Jones'], lender: 'Big Bank plc', feeEarnerName: 'Pat Lee', firmName: 'Lee & Co' };
  const { content, allowed } = templateReport({ state, record, register: [] });
  const copy = clientCopy(content);
  const res = runOutboundRules('report_on_title', { text: copy, state, record: { matterRef: 'CL1', ...record }, register: [], signer: 'Pat Lee' });
  assert.deepEqual(res.problems.map((p) => `${p.id}: ${p.text}`), []);
  assert.ok(res.passed.filter((p) => p.id.startsWith('rot_')).length >= 15, res.passed.map((p) => p.id).join(', '));
  assert.deepEqual(copyGaps(copy), []);
  assert.doesNotMatch(copy, /CON29-F1|\b\d{4}-\d{2}-\d{2}\b/, 'no internal key, no raw date');
  assert.match(copy, /^Dear Anna Smith and Ben Brown,/);
  assert.match(copy, /Pat Lee\nLee & Co$/);
  assert.ok(allowed.length === 1, 'the SDLT estimate may stand uncited');
  // The draft check still runs on it: the reviewer's copy marks what the register does not hold.
  assert.match(renderChecked(content, checkDraft(content, [reg('t', 'title.number', 'WYK812045')])), /\[NOT ON FILE: /);
});
