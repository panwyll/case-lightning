/** HM Land Registry and InfoTrack orders: the requests against Land Registry's own published examples, the replies, and what the case does with them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HmlrClient, HmlrError, orderFee, orderProblems, os1Body, os1Reply, soapArgument, soapReply, splitName, wsdlOperation, type HmlrTransport, type RegistryOrder } from '@/lib/server/integrations/hmlr';
import { InfoTrackRegistry } from '@/lib/server/integrations/infotrack-registry';
import { InfoTrackClient, type HttpTransport } from '@/lib/server/integrations/infotrack';
import { dueSteps } from '@/lib/server/engine/due';
import { decide, type Command } from '@/lib/server/engine/machine';
import { applyEvent } from '@/lib/server/engine/projection';
import { initialState, type EngineEvent, type MatterState } from '@/lib/server/engine/types';
import { MATTER, TENANT, USER, offerClear, titleClear } from './helpers';

const WHO = { name: 'Fred Blogs', phone: '0113 496 0000' };
const COPIES: RegistryOrder = { kind: 'official_copies', titleNumber: 'ST500681', property: 'A Nice House', plan: false };
const K16: RegistryOrder = { kind: 'k16', names: [{ forenames: 'Asha', surname: 'Patel' }, { forenames: 'Ben', surname: 'Carter' }] };
const OS1: RegistryOrder = { kind: 'os1', titleNumber: 'ST500681', property: 'A Nice House', searchFrom: '2026-10-01', proprietor: 'Smith', applicant: 'Mock Building Society', priority: 'Charge' };

// The element order in Land Registry's published sample for an official copy request (OC1, title known).
const SAMPLE = ['ID', 'MessageID', 'Product', 'ExternalReference', 'Reference', 'CustomerReference', 'Reference', 'SubjectProperty', 'TitleNumber', 'ExpectedPrice', 'GrossPriceAmount', 'Contact', 'Name', 'Communication', 'Telephone', 'TitleKnownOfficialCopy', 'RequestedOfficialCopyCode', 'PropertyDescription', 'OfficialCopyTypeCode', 'ContinueIfTitleIsClosedAndContinuedIndicator', 'NotifyIfPendingFirstRegistrationIndicator', 'NotifyIfPendingApplicationIndicator', 'SendBackDatedIndicator', 'ContinueIfActualFeeExceedsExpectedFeeIndicator'];
test('the official copies request has the elements of the published sample, in its order', () => {
  const { inner } = soapArgument(COPIES, 'm-1', 'CL-1', WHO);
  assert.deepEqual([...inner.matchAll(/<r:(\w+)>/g)].map((m) => m[1]), SAMPLE);
  assert.match(inner, /<r:TitleNumber>ST500681<\/r:TitleNumber>/);
});

test('fees and missing details', () => {
  assert.equal(orderFee(K16), 1200); assert.equal(orderFee(OS1), 700); assert.equal(orderFee(COPIES), 700); assert.equal(orderFee({ ...COPIES, plan: true }), 1400);
  assert.deepEqual(orderProblems(OS1, WHO, '2026-11-02'), []);
  assert.ok(orderProblems({ ...OS1, searchFrom: '' }, WHO, '2026-11-02').length);
  assert.ok(orderProblems({ ...OS1, searchFrom: '2026-12-02' }, WHO, '2026-11-02').length, 'a search cannot start in the future');
  assert.ok(orderProblems({ kind: 'k16', names: [{ forenames: '', surname: 'Patel' }] }, WHO, '2026-11-02').length);
  assert.deepEqual(splitName('Mr John Paul Smith'), { forenames: 'John Paul', surname: 'Smith' });
  assert.equal(os1Body(OS1, 'm', 'CL-1', WHO).message_id, 'm');
});

test('a name with an ampersand or a bracket cannot break the request', () => {
  const { inner } = soapArgument({ kind: 'k16', names: [{ forenames: 'A & B', surname: '<Smith>' }] }, 'm', 'CL-1', WHO);
  assert.match(inner, /A &amp; B/); assert.ok(!inner.includes('<Smith>'));
});

test('the operation is read from the service definition; a fault and a refused sign-in order nothing', async () => {
  const wsdl = '<wsdl:definitions targetNamespace="http://x.gov.uk/"><wsdl:portType name="P"><wsdl:operation name="performIt"/></wsdl:portType><wsdl:binding><soap:operation soapAction=""/></wsdl:binding></wsdl:definitions>';
  assert.deepEqual(wsdlOperation(wsdl), { name: 'performIt', ns: 'http://x.gov.uk/', action: '' });
  const refuse: HmlrTransport = async (url) => (url.endsWith('?wsdl') ? { status: 200, headers: {}, body: Buffer.from(wsdl) } : { status: 401, headers: {}, body: Buffer.from('') }) as never;
  await assert.rejects(new HmlrClient('test', { username: 'u', password: 'p' }, refuse).submit(K16, 'm', 'CL-1', WHO), (e: HmlrError) => /did not accept/.test(e.message) && !e.sent);
  assert.throws(() => soapReply('<s:Envelope><s:Body><s:Fault><faultstring>Bad</faultstring></s:Fault></s:Body></s:Envelope>'), /Bad/);
  assert.throws(() => os1Reply(503, 'down'), HmlrError);
});

test('InfoTrack takes the same orders and its reference is how the result is collected; a refusal is a refusal', async () => {
  const seen: string[] = [];
  const reply = (status: number, body: unknown) => ({ status, headers: {}, text: async () => JSON.stringify(body), arrayBuffer: async () => new TextEncoder().encode('%PDF-1').buffer }) as never;
  let order: () => unknown = () => reply(200, { orderId: 'IT-9', status: 'PLACED' });
  const http: HttpTransport = async (url) => { seen.push(url.replace('https://it', '')); return (url.endsWith('/oauth/token') ? reply(200, { access_token: 't' }) : url.endsWith('/IT-9') ? reply(200, { status: 'COMPLETED' }) : url.endsWith('/document') ? reply(200, {}) : order()) as never; };
  const g = new InfoTrackRegistry(new InfoTrackClient({ baseUrl: 'https://it', clientId: 'c', clientSecret: 's', backoffMs: 0, maxRetries: 0 }, http));
  for (const o of [OS1, K16, COPIES]) assert.deepEqual(await g.submit(o, 'm', 'CL-1', WHO), { status: 'pending', reference: 'IT-9', expectedAt: null, note: null });
  const back = await g.collect('k16', 'IT-9');
  assert.equal(back.status, 'returned');
  order = () => reply(400, { error: 'no' });
  assert.equal((await g.submit(OS1, 'm', 'CL-1', WHO)).status, 'rejected');
  order = () => reply(500, {});
  await assert.rejects(g.submit(OS1, 'm', 'CL-1', WHO), (e: HmlrError) => e.sent, 'it may have arrived');
  assert.equal(new Set(seen.filter((u) => /v1\/orders\/land/.test(u))).size, 3);
});

const NOW = new Date('2026-11-02T10:00:00Z');
let seq = 0;
const fold = (s: MatterState, cmd: Record<string, unknown>, at = NOW): MatterState => decide(s, { actor: USER, ...cmd } as unknown as Command, { now: at }).events
  .map((e) => ({ ...e, id: `r${++seq}`, seq, tenantId: TENANT, matterId: MATTER, createdAt: at.toISOString(), sourceDocumentId: e.sourceDocumentId ?? null } as unknown as EngineEvent)).reduce(applyEvent, s);
const i0 = initialState(TENANT, MATTER);
const exchanged = (x: Partial<MatterState> = {}): MatterState => ({ ...i0, enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_completion', hasLender: true, parties: 2, partyNames: ['Asha Patel', 'Ben Carter'],
  title: { ...i0.title, status: 'cleared', facts: titleClear() }, mortgage: { ...i0.mortgage, status: 'cleared', facts: offerClear() }, exchange: { ...i0.exchange, exchangedAt: '2026-10-30T10:00:00Z', completionDate: '2026-11-10' }, ...x });
const keys = (s: MatterState, at = NOW) => dueSteps(s, at).map((d) => d.key);

test('an ordered search leaves the list until it is back; refused, it returns to be ordered; late, it returns to be recorded', () => {
  const s = exchanged();
  assert.ok(keys(s).includes('bankruptcy_search'));
  const order = { type: 'registry_order', kind: 'k16', messageId: 'm1', feePennies: 1200, names: ['Asha Patel', 'Ben Carter'] };
  const placed = fold(s, order);
  assert.ok(!keys(placed).some((k) => k.startsWith('bankruptcy_search')));
  assert.throws(() => fold(placed, { ...order, messageId: 'm2' }), /./, 'never paid for twice');
  assert.ok(keys(placed, new Date('2026-11-06T10:00:00Z')).includes('bankruptcy_search_result'), 'nothing back after three working days');
  const refused = fold(placed, { type: 'registry_result', kind: 'k16', messageId: 'm1', refused: 'Name not valid' });
  assert.ok(keys(refused).includes('bankruptcy_search'));
  assert.equal(refused.registry?.k16?.reason, 'Name not valid');
  const back = fold(placed, { type: 'registry_result', kind: 'k16', messageId: 'm1', documentId: 'd1' });
  assert.ok(keys(back).includes('bankruptcy_search_result'), 'a person reads it and records the result');
});

test('the advance: a missed or moved completion asks for it back, an agreement to hold stops the ask, and returning it reopens the certificate', () => {
  const s = exchanged({ completion: { ...i0.completion, receivedFrom: ['lender'] }, advance: { receivedAt: '2026-11-09T09:00:00Z' }, deeds: { ...i0.deeds, certificateOfTitleAt: '2026-11-03T09:00:00Z' } });
  assert.ok(!keys(s).includes('advance_return'));
  const late = new Date('2026-11-12T10:00:00Z');
  assert.ok(keys(s, late).includes('advance_return'));
  assert.ok(!keys(fold(s, { type: 'advance_held', until: '2026-11-16' }, late), late).includes('advance_return'));
  const back = fold(s, { type: 'advance_returned', amountPennies: 25_000_000, returnedOn: '2026-11-12' }, late);
  assert.ok(!back.completion.receivedFrom.includes('lender'));
  assert.equal(back.deeds.certificateOfTitleAt, null, 'a fresh certificate asks for it again');
  assert.ok(!keys(back, late).includes('advance_return'));
  assert.throws(() => fold(back, { type: 'advance_returned' }, late), /not held/);
});
