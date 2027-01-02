/** A contract pack as one really arrives: two registers for one house, a slip in the contract, both owners selling, forms answered by ticks. Invented details throughout. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { crossCheck, type CaseRecord, type RegisterRow } from '../../../lib/server/engine/crosscheck';
import { titleNumberSlips, titleNumbersIn } from '../../../lib/server/engine/title-numbers';
import { propertyFormsIssues } from '../../../lib/server/engine/property-forms';
import { asNamed, routeClassification } from '../../../lib/server/engine/ingest';
import { asSearchEntry } from '../../../lib/server/engine/extraction';
import { investigationGroups } from '../../../lib/server/engine/survey-review';
import { headingOf } from '../../../lib/server/engine/review-sheet';
import { storedFacts } from '../../../lib/server/engine/stored-facts';
import { reportFacts } from '../../../lib/server/engine/ai';
import { canonsOf, checkDraft } from '../../../lib/server/engine/draft-check';
import { leanDocument } from '../../../lib/server/engine/llm';
import { initialState, type PropertyFormsFacts } from '../../../lib/server/engine/types';

const record = { matterRef: 'X', propertyAddress: null, purchasePricePennies: null, buyerNames: [], sellerNames: [], lender: null, completionDate: null } as unknown as CaseRecord;
const row = (doc: string, key: string, value: string): RegisterRow => ({ documentId: doc, documentLabel: doc, key, value, page: 1 }) as RegisterRow;
const title = (rows: RegisterRow[]) => crossCheck(record, rows).find((x) => x.check === 'title_number');
const two = [row('house.pdf', 'title.number', 'ON120001'), row('garden.pdf', 'title.number', 'ON120002')];

test('two registers for one purchase do not disagree with each other', () => {
  assert.equal(title(two), undefined);
  assert.equal(title([...two, row('contract.pdf', 'contract.title_number', 'ON120001 & ON120002')])?.status, 'match');
  assert.equal(title([...two, row('plan.pdf', 'plan.title_number', 'NOT STATED ON THE PLAN')]), undefined, 'a plan that gives no number says nothing');
});

test('a contract number on no register is named, and so is a register the contract leaves out', () => {
  const slip = title([...two, row('contract.pdf', 'contract.title_number', 'ON120001 & ON1220002')]);
  assert.equal(slip?.status, 'mismatch');
  assert.match(slip!.message, /contract\.pdf gives ON1220002, which is not on any register held/);
  assert.match(title([...two, row('contract.pdf', 'contract.title_number', 'ON120001')])!.message, /does not include ON120002/);
  assert.deepEqual(titleNumberSlips('ON 120 001', ['ON120001']), { unknown: [], missing: [] });
  assert.deepEqual(titleNumbersIn('not stated'), []);
});

test('a seller named as living there is not another occupier; anyone else is', () => {
  const f = (occupiers: string) => ({ forms: ['TA6'], pages: {}, answers: { occupiers }, disclosures: [] }) as unknown as PropertyFormsFacts;
  const codes = (o: string) => propertyFormsIssues(f(o), 'buyer', { owners: ['THOMAS JAMES HALE', 'REBECCA ANNE HALE'] }).map((x) => x.flag.code);
  assert.ok(!codes('13.4(a): "Rebecca Hale"').includes('TA6_OCCUPIERS'));
  assert.ok(codes('Rebecca Hale and Oliver Hale').includes('TA6_OCCUPIERS'), 'a son of full age is');
  assert.ok(codes('a lodger').includes('TA6_OCCUPIERS'), 'somebody not named is');
});

test("a specialist's report is read before any survey is on file", () => {
  const s = { ...initialState('t', 'm'), enrolled: true };
  assert.equal(routeClassification(s, { role: 'specialist_report', confidence: 0.95, paper: null, searchType: null, enquiryReferences: [], titleNumber: null, lender: null, reason: '' } as never).kind, 'specialist_report');
});

test('a scan with only a stamped footer goes to the reader as pages, not as its footer', async () => {
  const m = await import('mupdf');
  const pdf = (lines: string[]) => {
    const d = new m.PDFDocument();
    for (const t of lines) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F: d.addSimpleFont(new m.Font('Helvetica')) } } as never, `BT /F 10 Tf 40 400 Td (${t}) Tj ET`));
    return { kind: 'pdf' as const, data: Buffer.from(d.saveToBuffer('').asUint8Array()).toString('base64'), title: 'x' };
  };
  const cover = 'These are the notes referred to on the following official copy. The electronic official copy of the document follows this message and it is the only official copy that will be issued to you.';
  assert.equal((await leanDocument(pdf([cover, 'This official copy is incomplete without the preceding notes page.']))).kind, 'pdf');
  assert.equal((await leanDocument(pdf([cover, cover]))).kind, 'text');
});

test('a file whose name settles what it is, is that', () => {
  const as = (name: string, role: string) => { const c = asNamed(name, { role, confidence: 0.75, paper: null, searchType: null, enquiryReferences: [], titleNumber: null, lender: null, reason: '' } as never); return `${c.role}${c.searchType ? `:${c.searchType}` : ''}`; };
  assert.equal(as('REF 1 - Groundsure Homebuyers.pdf', 'specialist_report'), 'search:ENVIRONMENTAL');
  assert.equal(as('REF 1 - Search Of The Index Map.pdf', 'search'), 'supporting_document');
  assert.equal(as('Official Copy (Transfer) 03.12.1987 - ON120002.pdf', 'title'), 'supporting_document');
  assert.equal(as('Official Copy (Register) - ON120002.pdf', 'title'), 'title');
});

test('the seller says there are no rights; the register shows a right of way', () => {
  const f = { forms: ['TA6'], pages: {}, answers: { rightsOfWayOverProperty: 'No' }, disclosures: [{ code: 'INFO_TA10_INCLUDED_ITEMS', severity: 'info', description: 'Carpets are included.' }] } as unknown as PropertyFormsFacts;
  const codes = (titleEntries: string[]) => propertyFormsIssues(f, 'buyer', { titleEntries }).map((x) => x.flag.code);
  assert.deepEqual(codes(['The land is subject to the following rights: a right of way on foot over the passage']), ['TA6_RIGHTS_CONTRADICT']);
  assert.deepEqual(codes([]), [], 'what is included in the sale is not a point to raise');
});

test('a search entry that says a thing is not there is not that finding', () => {
  const e = (code: string, description: string, severity = 'medium') => { const r = asSearchEntry({ code, description, severity, locator: { page: 1, section: '', quote: '' }, confidence: 0.9 } as never); return `${r.code}:${r.severity}`; };
  assert.equal(e('CIL_LIABILITY', 'Charging schedules apply, but no liability, demand or enforcement notices have been issued.'), 'CIL_LIABILITY_CLEAR:info');
  assert.equal(e('DRAINAGE_NOT_CONNECTED', 'This code is not applicable as both drain to the public sewer.'), 'DRAINAGE_NOT_CONNECTED_CLEAR:info');
  assert.equal(e('PLANNING_ENFORCEMENT', 'An application for a roof extension was refused and the appeal dismissed.', 'high'), 'PLANNING_REFUSED:low');
  assert.equal(e('MINOR_PARTY', 'A smoke control order covers the borough.', 'high'), 'OTHER_ENTRY:medium');
  assert.equal(e('PLANNING_ENFORCEMENT', 'An enforcement notice was served after the application was refused.', 'high'), 'PLANNING_ENFORCEMENT:high', 'a live notice still is one');
  for (const [c, w] of [['PLANNING_ENFORCEMENT', 'No enforcement notices, stop notices or similar actions were found to subsist.'], ['COMPULSORY_PURCHASE', 'No enforceable order has been made to acquire the property.'], ['PUBLIC_RIGHT_OF_WAY', 'No public right of way crosses or abuts the property.'], ['ROAD_UNADOPTED', 'The road is confirmed as a highway maintainable at public expense (adopted road).'], ['CONSERVATION_AREA', 'The property is not within a conservation area.']]) assert.equal(e(c, w, 'info'), `${c}_CLEAR:info`, w);
  assert.equal(asSearchEntry({ code: 'FINANCIAL_CHARGE', description: 'A surface water charge is payable each year.', severity: 'medium', locator: { page: 1, section: '', quote: '' }, confidence: 0.9 } as never, 'DRAINAGE_WATER').code, 'WATER_CHARGES');
  assert.equal(e('BUILD_OVER_AGREEMENT_CLEAR', 'No records exist of any approval to build over a public sewer.', 'info'), 'BUILD_OVER_NOT_RECORDED:low');
  assert.equal(e('ROAD_UNADOPTED', 'The road is not maintainable at public expense.'), 'ROAD_UNADOPTED:medium');
  assert.equal(e('DRAINAGE_NOT_CONNECTED', 'No foul drainage connection to the public sewer is recorded.'), 'DRAINAGE_NOT_CONNECTED:medium');
  assert.equal(e('PLANNING_ENFORCEMENT', 'No stop notice, but an enforcement notice dated 2024 is in force.', 'high'), 'PLANNING_ENFORCEMENT:high');
  assert.equal(e('CIL_LIABILITY', 'A liability notice was issued and is unpaid.'), 'CIL_LIABILITY:medium');
});

test('a second register is read while the first is still waiting for its review', () => {
  const s = { ...initialState('t', 'm'), enrolled: true }; s.title = { ...s.title, status: 'flagged', facts: { titleNumber: 'ON120001' } } as never;
  const c = (titleNumber: string) => routeClassification(s, { role: 'title', confidence: 0.99, paper: null, searchType: null, enquiryReferences: [], titleNumber, lender: null, reason: '' } as never).kind;
  assert.equal(c('ON120002'), 'title');
  assert.equal(c('ON120001'), 'skip');
});

test('the same point in the summary and the body of a survey is one point', () => {
  const r = (text: string) => ({ code: 'X', text, furtherInvestigation: true, severity: 'medium' as const });
  const g = investigationGroups([r('The chamber could not be lifted, so a CCTV drains survey is recommended before exchange.'), r('A CCTV drains survey is recommended before exchange as the chamber could not be lifted; repair any defects found.'), r('Ask who maintains the shared drain under the garden path.')]);
  assert.equal(g.length, 1); assert.equal(g[0].items.length, 2);
});

test('a seller who answers No has disclosed nothing, and consents for works are asked for once', () => {
  const f = (answers: object, disclosures: object[] = []) => propertyFormsIssues({ forms: ['TA6'], answers, disclosures, pages: {} } as never, 'buyer').map((i) => i.flag.code);
  assert.ok(!f({ rightsOfWayOverProperty: 'No' }).includes('TA6_RIGHTS'));
  assert.ok(f({ rightsOfWayOverProperty: 'The neighbour may cross the yard' }).includes('TA6_RIGHTS'));
  const d = (code: string, description: string) => ({ code, description, severity: 'medium', locator: { page: 7 } });
  const got = f({ alterations: 'Rear extension', alterationsConsented: false }, [d('CONSENT_PAPERS', 'Completion certificates for the disclosed works are not supplied'), d('KNOWN_BREACH', 'The seller is aware of a breach of planning permission')]);
  assert.ok(!got.includes('CONSENT_PAPERS')); assert.ok(got.includes('KNOWN_BREACH'));
});

test('a No written out in full is still a No, whatever the question', () => {
  const f = (answers: object) => propertyFormsIssues({ forms: ['TA6'], answers, disclosures: [], pages: {} } as never, 'buyer').map((i) => i.flag.code);
  assert.deepEqual(f({ disputes: '3.1 No disputes or complaints about the property. 3.2 No awareness of anything that might lead to one.', notices: '4.1 No notices or discussions. 4.2 No plans to develop nearby land.', guaranteesOutstandingClaims: '6.2 No claims (none held per 6.1, all answered No).', insuranceClaims: 'None.', boundariesUnclear: 'Not known.' }), []);
  assert.deepEqual(f({ rightsOfWayOverProperty: '9.1 Seller does not exercise rights over any other property (No). 9.4 Owners of other properties do not exercise rights over this one (No).' }), []);
  assert.deepEqual(f({ disputes: '3.1 No disputes now. 3.2 A complaint about the hedge was made in 2021.' }), ['TA6_DISPUTE']);
  assert.deepEqual(f({ notices: 'No notices, except a letter about the party wall.' }), ['TA6_NOTICE']);
  assert.equal(asSearchEntry({ code: 'PLANNING_ENFORCEMENT', description: 'An application was refused and the appeal dismissed; this is history rather than an active enforcement notice.', severity: 'high', locator: { page: 1, section: '', quote: '' }, confidence: 0.9 } as never).code, 'PLANNING_REFUSED');
});

test('facts are found whether the reader wrote them or a demo carries them', () => {
  const facts = { titleNumber: 'ON120001' };
  assert.equal(storedFacts(facts), facts);
  assert.equal(storedFacts({ facts, _pipeline: { role: 'contract' } }), facts);
  assert.equal(storedFacts({ facts, _pipeline: { role: 'search:CON29' } }, 'search:LLC1'), null, 'the other search in the same file is not this one');
  assert.equal(storedFacts(null), null);
});

test('a date as the register writes it is the same date', () => {
  const d = (key: string, v: string) => canonsOf(key, v).filter((c) => c.kind === 'date').map((c) => c.canon);
  assert.deepEqual(d('title.restriction.B3', '(04.05.1996) RESTRICTION'), ['1996-05-04']);
  assert.deepEqual(d('x', '4 May 1996'), ['1996-05-04']);
});

test('a report is written from every title before the survey, and a quote counts as the document saying so', () => {
  const fact = (key: string, i: number, quote: string | null = null) => ({ id: `${key}${i}`, documentId: 'd', documentLabel: 'x.pdf', key, value: 'x', page: 1, quote });
  const facts = [...Array.from({ length: 30 }, (_, i) => fact('survey.defect', i)), fact('title.number', 1), fact('reply.1', 1)];
  assert.deepEqual(reportFacts(facts, 2).map((f) => f.key), ['title.number', 'reply.1']);
  const c = checkDraft('The order was made on 4 May 2020.', [fact('search.flag', 1, 'Order 2020 dated 4 May 2020')]);
  assert.equal(c.summary.struck, 0);
  assert.equal(checkDraft('Sources: P123456 - Damp Report.pdf', [{ ...fact('support.note', 1), documentLabel: 'P123456 - Damp Report.pdf' }]).summary.struck, 0);
});

test('a heading is never a sentence cut off', () => {
  const long = 'The contract refers to an attached list of contents and fixtures but no list is attached to the document supplied.';
  assert.equal(headingOf('FIXTURES_LIST_MISSING', long), 'Fixtures list missing');
  assert.equal(headingOf('X', 'No deposit holder is named.'), 'No deposit holder is named');
  assert.match(headingOf('OTHER', long), /…$/);
});
