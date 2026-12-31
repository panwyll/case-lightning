/**
 * The case-system sync shared by Clio and Actionstep, end to end: the real client over each stand-in, the real mapping,
 * and the real engine underneath on the in-memory store. The rules it exists to keep: only conveyancing comes across,
 * nothing lands twice, a closed matter is put to a person rather than acted on, and nothing is written back until the
 * firm turns it on (and never for a shadow-mode case).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE_LEVELS } from '../engine/helpers';
import { EngineService } from '../../../lib/server/engine/service';
import { MemoryEventStore } from '../../../lib/server/engine/store';
import { mockPorts } from '../../../lib/server/engine/mocks';
import type { EngineEvent, MatterState } from '../../../lib/server/engine/types';
import { ClioClient } from '../../../lib/server/integrations/clio/client';
import { clioOAuth } from '../../../lib/server/integrations/clio/client';
import { MockClio } from '../../../lib/server/integrations/clio/mock';
import { ActionstepClient, actionstepOAuth } from '../../../lib/server/integrations/actionstep/client';
import { MockActionstep } from '../../../lib/server/integrations/actionstep/mock';
import { OAuthHttp } from '../../../lib/server/integrations/pms/http';
import { addressFrom, isConveyancing, likelyConveyancingAreas, partyRoleOf, plainLine, postcodeIn, transactionTypeOf } from '../../../lib/server/integrations/pms/mapping';
import { syncPms, type PmsMirrorRef, type PmsMirrorStore, type PmsProgress, type PmsSyncDeps } from '../../../lib/server/integrations/pms/sync';
import { writeBackToPms, type PmsWritebackOptions, type PmsWritebackStore } from '../../../lib/server/integrations/pms/writeback';
import { newMatterOf } from '../../../lib/server/integrations/pms/case-system';
import type { PmsApi, PmsDocument, PmsMatter, PmsParty, PmsSyncSummary, PmsSystemKey } from '../../../lib/server/integrations/pms/types';
import { MemoryTokens } from './pms-helpers';

const TENANT = '11111111-1111-4111-8111-111111111111';
const ALICE = '33333333-3333-4333-8333-333333333333';

class MemoryMirror implements PmsMirrorStore, PmsWritebackStore {
  matters = new Map<string, { matterId: string; m: PmsMatter }>();
  contacts = new Map<string, PmsParty[]>();
  documents = new Map<string, string>();
  applied = new Map<string, string | null>();
  syncs: PmsSyncSummary[] = [];
  since: string | null = null;
  areas: string[] = [];
  opts: PmsWritebackOptions = { documents: false, notes: false, emails: false, tasks: false };
  outgoing: Array<{ id: string; fileName: string; docType: string | null }> = [];
  emails: Array<{ id: string; at: string; subject: string; text: string; to: string | null; from: string | null }> = [];
  events: EngineEvent[] = [];
  private n = 0;
  readonly writeback = this;
  constructor(private engine: EngineService, private docs: ReturnType<typeof mockPorts>['documents']) {}

  async upsertMatter(_t: string, _s: PmsSystemKey, m: PmsMatter) {
    const hit = this.matters.get(m.id);
    if (hit) { hit.m = m; return { matterId: hit.matterId, created: false, linked: false }; }
    const matterId = `matter-${++this.n}`;
    this.matters.set(m.id, { matterId, m });
    await this.engine.run(TENANT, matterId, { type: 'enrol', actor: ALICE, hasLender: false, requiredSearches: [] });
    return { matterId, created: true, linked: false };
  }
  async matterByExternalId(_t: string, _s: PmsSystemKey, id: string): Promise<PmsMirrorRef | null> {
    const m = this.matters.get(id);
    return m ? { matterId: m.matterId, externalId: id } : null;
  }
  async upsertContacts(_t: string, _s: PmsSystemKey, matterId: string, parties: PmsParty[]) { this.contacts.set(matterId, parties); }
  async upsertDocument(_t: string, _s: PmsSystemKey, matterId: string, d: PmsDocument, fetchBytes: () => Promise<{ bytes: Buffer }>) {
    const hit = this.documents.get(d.id);
    if (hit) return { documentId: hit, created: false };
    await fetchBytes();
    const doc = this.docs.seed({ tenantId: TENANT, matterId, docType: d.folder ?? 'CASE_FILE', extractedFacts: null });
    this.documents.set(d.id, doc.id);
    return { documentId: doc.id, created: true };
  }
  async staffToUser() { return ALICE; }
  async seen(_t: string, _s: PmsSystemKey, kind: string, id: string) { return this.applied.has(`${kind}:${id}`); }
  async markSeen(_t: string, _s: PmsSystemKey, _m: string | null, kind: string, id: string, detail?: string | null) { this.applied.set(`${kind}:${id}`, detail ?? null); }
  async mattersWatermark() { return this.since; }
  async setMattersWatermark(_t: string, _s: PmsSystemKey, iso: string) { this.since = iso; }
  async mirrors(): Promise<PmsMirrorRef[]> { return [...this.matters.entries()].filter(([, v]) => v.m.status !== 'closed').map(([id, v]) => ({ matterId: v.matterId, externalId: id })); }
  place: PmsProgress = { mattersCursor: null, mattersCursorFrom: null, documentsSince: null };
  listed = new Set<string>();
  async progress() { return { ...this.place }; }
  async saveProgress(_t: string, _s: PmsSystemKey, p: Partial<PmsProgress>) { Object.assign(this.place, p); }
  async filesListed() { return this.listed; }
  async markFilesListed(_t: string, _s: PmsSystemKey, _m: string, id: string) { this.listed.add(id); }
  async practiceAreas() { return this.areas; }
  async recordSync(_t: string, _s: PmsSystemKey, s: PmsSyncSummary) { this.syncs.push(s); }
  // write-back
  async options() { return this.opts; }
  async outgoingDocuments() { return this.outgoing.filter((d) => !this.applied.has(`document_out:${d.id}`)); }
  async documentBytes(_t: string, id: string) { return { name: `${id}.pdf`, bytes: Buffer.from(`%PDF ${id}`), contentType: 'application/pdf' }; }
  async documentSent(_t: string, _s: PmsSystemKey, _m: string, documentId: string, externalId: string) { this.applied.set(`document_out:${documentId}`, externalId); this.applied.set(`document:${externalId}`, 'ours'); }
  async unnotedEvents(_t: string, _s: PmsSystemKey, _m: string, types: string[]) { return this.events.filter((e) => types.includes(e.type) && !this.applied.has(`note_out:${e.id}`)); }
  async outgoingEmails() { return this.emails.filter((e) => !this.applied.has(`email_out:${e.id}`)); }
  async decisionTasks() {
    return [...this.applied.entries()].filter(([k, v]) => k.startsWith('task_out:') && v).map(([k, v]) => ({ eventId: k.slice('task_out:'.length), taskId: v!, done: this.applied.has(`task_done:${k.slice('task_out:'.length)}`) }));
  }
  async mark(_t: string, _s: PmsSystemKey, _m: string, kind: string, id: string, detail?: string | null) { this.applied.set(`${kind}:${id}`, detail ?? null); }
  async assigneeFor() { return null; }
  decisionLink(eventId: string) { return `https://app.test/conveyi/decisions/${eventId}`; }
}

async function harness(system: PmsSystemKey) {
  const tokens = new MemoryTokens();
  let api: PmsApi;
  let vendor: MockClio | MockActionstep;
  if (system === 'clio') {
    const clio = new MockClio();
    const app = { clientId: 'c', clientSecret: 's', redirectUri: 'https://app.test/cb', region: 'eu', backoffMs: 1 };
    await new OAuthHttp(clioOAuth(app), TENANT, tokens, clio.transport).exchangeCode('good-code');
    api = new ClioClient(app, TENANT, tokens, clio.transport);
    vendor = clio;
  } else {
    const as = new MockActionstep();
    const app = { clientId: 'c', clientSecret: 's', redirectUri: 'https://app.test/cb', backoffMs: 1 };
    await new OAuthHttp(actionstepOAuth(app), TENANT, tokens, as.transport).exchangeCode('good-code');
    api = new ActionstepClient(app, TENANT, tokens, as.transport);
    vendor = as;
  }
  const ports = mockPorts(new Date('2026-12-14T09:00:00Z'));
  const engine = new EngineService(new MemoryEventStore(FIXTURE_LEVELS), ports);
  const store = new MemoryMirror(engine, ports.documents);
  const deps: PmsSyncDeps = { api, store, engine, label: system === 'clio' ? 'Clio' : 'Actionstep', systemUserId: ALICE, log: () => {} };
  return { api, vendor, engine, store, deps };
}

for (const system of ['clio', 'actionstep'] as const) {
  test(`${system} sync: conveyancing matters come across with their parties and files; probate stays where it is`, async () => {
    const { store, deps } = await harness(system);
    const s = await syncPms(deps, TENANT);
    assert.equal(s.matters, 2);
    assert.equal(s.created, 2);
    assert.equal(s.skipped, 1, 'the probate matter');
    assert.deepEqual(s.errors, []);
    const oak = [...store.matters.values()].find((v) => /Oak Street/.test(v.m.description))!;
    assert.ok(store.contacts.get(oak.matterId)!.some((p) => p.role === 'client' && p.name === 'Priya Okafor'));
    assert.ok(store.contacts.get(oak.matterId)!.some((p) => p.role === 'other_side_solicitor'));
    assert.ok(s.documents >= 1);
    assert.ok(store.since, 'the watermark moved');
  });

  test(`${system} sync: nothing lands twice however often it runs`, async () => {
    const { store, deps, engine } = await harness(system);
    await syncPms(deps, TENANT);
    const docs = store.documents.size;
    const matterIds = [...store.matters.values()].map((v) => v.matterId);
    const before = await Promise.all(matterIds.map((m) => engine.listEvents(TENANT, m).then((e) => e.length)));
    const again = await syncPms(deps, TENANT, { full: true });
    assert.equal(again.created, 0);
    assert.equal(again.documents, 0);
    assert.equal(store.documents.size, docs);
    const after = await Promise.all(matterIds.map((m) => engine.listEvents(TENANT, m).then((e) => e.length)));
    assert.deepEqual(after, before, 'no engine event from a second read');
  });

  test(`${system} sync: the firm's own choice of practice areas decides what comes across`, async () => {
    const { store, deps } = await harness(system);
    store.areas = system === 'clio' ? ['11'] : ['7']; // probate only, to prove the choice is followed exactly
    const s = await syncPms(deps, TENANT);
    assert.equal(s.matters, 1);
    assert.match([...store.matters.values()][0].m.description, /Estate/);
  });

  test(`${system} sync: a matter closed there is put to a person once, never recorded as completed on its word`, async () => {
    const { store, deps, engine, vendor } = await harness(system);
    await syncPms(deps, TENANT);
    const later = '2026-12-20T09:00:00';
    if (vendor instanceof MockClio) Object.assign(vendor.matters.find((m) => m.id === 501)!, { status: 'Closed', updated_at: `${later}Z` });
    else Object.assign(vendor.actions.find((a) => a.id === '601')!, { status: 'Closed', modifiedTimestamp: later });
    const s = await syncPms(deps, TENANT, { full: true });
    assert.equal(s.ended, 1);
    const oak = [...store.matters.values()].find((v) => /Oak Street/.test(v.m.description))!;
    const st: MatterState = await engine.getState(TENANT, oak.matterId);
    const issues = Object.values(st.issues).filter((i) => /^Closed in /.test(i.title));
    assert.equal(issues.length, 1);
    assert.equal(st.completion.confirmedAt, null);
    await syncPms(deps, TENANT, { full: true });
    assert.equal(Object.values((await engine.getState(TENANT, oak.matterId)).issues).filter((i) => /^Closed in /.test(i.title)).length, 1, 'asked once');
  });

  test(`${system} write-back: off until turned on; then notes, emails and documents go once, and ours never come back`, async () => {
    const { store, deps, engine, vendor } = await harness(system);
    await syncPms(deps, TENANT);
    const ref = [...store.matters.entries()].find(([, v]) => /Oak Street/.test(v.m.description))!;
    await engine.run(TENANT, ref[1].matterId, { type: 'raise_issue', actor: ALICE, kind: 'other', title: 'Restrictive covenant to check', detail: null, gate: 'exchange' });
    const st = await engine.getState(TENANT, ref[1].matterId);
    store.events = Object.values(st.issues).map((i) => ({ id: `ev-${i.id}`, type: 'issue_raised', payload: { title: i.title, gate: 'exchange' }, createdAt: '2026-12-14T09:00:00.000Z' }) as unknown as EngineEvent);
    store.emails = [{ id: 'm1', at: '2026-12-14T09:05:00.000Z', subject: 'Your purchase', text: 'Hello Priya', to: 'priya@example.com', from: 'alice@firm.example' }];
    store.outgoing = [{ id: 'd1', fileName: 'letter.pdf', docType: 'LETTER' }, { id: 'd2', fileName: 'draft.pdf', docType: 'REPORT_ON_TITLE_DRAFT' }];
    const notes = () => (vendor instanceof MockClio ? vendor.notes.length + vendor.communications.length : vendor.fileNotes.length);
    await syncPms(deps, TENANT, { full: true });
    assert.equal(notes(), 0, 'nothing written while every switch is off');
    store.opts = { documents: true, notes: true, emails: true, tasks: false };
    const s = await syncPms(deps, TENANT, { full: true });
    assert.equal(s.notesOut, 1);
    assert.equal(s.emailsOut, 1);
    assert.equal(s.documentsOut, 1, 'the draft is never sent');
    assert.equal(notes(), 2);
    const again = await syncPms(deps, TENANT, { full: true });
    assert.equal(again.notesOut + again.emailsOut + again.documentsOut, 0, 'once each');
    assert.equal(again.documents, 0, 'the letter we wrote there is not mirrored back');
  });
}

/** A Clio firm with `n` open conveyancing cases, one document each, and a page as big as Clio's. */
async function bigFirm(n: number) {
  const h = await harness('clio');
  const clio = h.vendor as MockClio;
  clio.pageSize = 200;
  const like = clio.matters[0];
  clio.matters = Array.from({ length: n }, (_, i) => ({ ...like, id: 10_000 + i, display_number: `BIG/${i}`, description: `Purchase of ${i + 1} Long Lane, Leeds LS6 2AB` }));
  clio.relationships = [];
  clio.documents = [];
  for (const m of clio.matters) clio.addDocument(m.id, `file-${m.id}.pdf`, null, 'x');
  clio.calls = [];
  return { ...h, clio };
}

test('at scale: once a firm is across, a sync asks for its changes, not for each of its cases', async () => {
  const { deps, store, clio } = await bigFirm(120);
  const first = await syncPms(deps, TENANT);
  assert.equal(first.documents, 120);
  assert.equal(first.unfinished, undefined);
  assert.equal(clio.calls.filter((c) => /^\/api\/v4\/matters\/\d+\.json$/.test(c.path)).length, 0, 'the client came with the matter: not asked for again');
  clio.calls = [];
  const quiet = await syncPms(deps, TENANT);
  assert.ok(clio.calls.length <= 3, `a quiet sync of 120 cases took ${clio.calls.length} requests`);
  assert.equal(quiet.documents, 0);
  const later = new Date(Date.now() + 60_000).toISOString();
  clio.addDocument(10_007, 'Mortgage offer.pdf', null, 'offer', later);
  clio.calls = [];
  const next = await syncPms(deps, TENANT);
  assert.equal(next.documents, 1, 'the one new file came across');
  assert.ok(clio.calls.length <= 4, `${clio.calls.length} requests`);
  assert.equal(store.documents.size, 121);
});

test('at scale: a first read that runs out of time carries on from where it stopped', async () => {
  const { deps, store } = await bigFirm(120);
  let t = Date.parse('2026-12-14T09:00:00Z');
  // Every look at the clock is a second: a pass of 60 seconds gets through one page of 50, not three.
  const clocked = { ...deps, now: () => new Date((t += 1000)) };
  let runs = 0;
  let s = await syncPms(clocked, TENANT, { full: true, mattersOnly: true, deadline: t + 60_000 });
  assert.equal(s.unfinished, true);
  assert.equal(store.since, null, 'the watermark waits for the whole read');
  const began = store.place.mattersCursorFrom;
  assert.ok(store.place.mattersCursor && began);
  while (s.unfinished && ++runs < 20) s = await syncPms(clocked, TENANT, { deadline: t + 60_000 });
  assert.equal(s.unfinished, undefined, 'finished in the end');
  assert.equal(store.matters.size, 120);
  assert.equal(store.documents.size, 120);
  assert.ok(store.since, 'and only then the watermark');
  assert.equal(store.place.mattersCursor, null);
});

test('at scale: over the rate limit the pass stops with its place kept, and nothing is lost', async () => {
  const { deps, store, clio } = await bigFirm(6);
  await syncPms(deps, TENANT, { mattersOnly: true });
  const since = store.place.documentsSince;
  clio.throttle = 1000;
  const s = await syncPms(deps, TENANT);
  assert.equal(s.unfinished, true);
  assert.deepEqual(s.errors, []);
  assert.equal(store.place.documentsSince, since);
  clio.throttle = 0;
  assert.equal((await syncPms(deps, TENANT)).documents, 6);
});

test('write-back: a decision waiting here is a task there, completed once decided; never for a shadow-mode case', async () => {
  const { api, store, vendor } = await harness('clio');
  const clio = vendor as MockClio;
  store.opts = { documents: false, notes: false, emails: false, tasks: true };
  const decision = { eventId: 'dec-1', seq: 1, kind: 'search_review', subject: 'search:CON29', summary: 'The CON29 shows a road scheme within 200m.\nMore.', status: 'pending', options: [] };
  const state = (over: Partial<MatterState> = {}) => ({ enrolled: true, shadowMode: false, decisions: { 'dec-1': decision }, ...over }) as unknown as MatterState;
  await writeBackToPms(api, store, TENANT, { matterId: 'm1', externalId: '501' }, state({ shadowMode: true }), () => {});
  assert.equal(clio.tasks.length, 0, 'shadow mode: nothing');
  const r = await writeBackToPms(api, store, TENANT, { matterId: 'm1', externalId: '501' }, state(), () => {});
  assert.equal(r.tasks, 1);
  assert.match(clio.tasks[0].name, /^CONVEYi: decide search review: CON29$/);
  assert.match(clio.tasks[0].description, /road scheme[\s\S]*https:\/\/app\.test\/conveyi\/decisions\/dec-1/);
  await writeBackToPms(api, store, TENANT, { matterId: 'm1', externalId: '501' }, state(), () => {});
  assert.equal(clio.tasks.length, 1, 'once');
  await writeBackToPms(api, store, TENANT, { matterId: 'm1', externalId: '501' }, state({ decisions: { 'dec-1': { ...decision, status: 'resolved' } } } as never), () => {});
  assert.equal(clio.tasks[0].status, 'complete');
});

test('mapping: what is conveyancing, which transaction, where the property is, who each party is', () => {
  const m = (area: string | null, description = '') => ({ practiceArea: area ? { id: 'x', name: area } : null, description });
  assert.equal(isConveyancing(m('Residential Conveyancing'), []), true);
  assert.equal(isConveyancing(m('Real Estate'), []), true);
  assert.equal(isConveyancing(m('Wills and Probate'), []), false);
  assert.equal(isConveyancing(m('Family'), []), false);
  assert.equal(isConveyancing(m(null, 'Purchase of 1 High St, Leeds LS1 1AA'), []), true);
  assert.equal(isConveyancing(m('Anything'), ['x']), true, 'the firm\'s choice wins');
  assert.equal(isConveyancing(m('Residential Conveyancing'), ['y']), false);
  assert.deepEqual(likelyConveyancingAreas([{ id: '1', name: 'Conveyancing' }, { id: '2', name: 'Probate' }, { id: '3', name: 'Commercial Property' }]), ['1', '3']);
  assert.equal(transactionTypeOf(m('Residential Conveyancing', 'Purchase of Flat 2, 1 High St LS1 1AA')), 'leasehold_purchase');
  assert.equal(transactionTypeOf(m('Residential Conveyancing - Sale', '9 Mill Lane')), 'freehold_sale');
  assert.equal(transactionTypeOf(m('Remortgage')), 'remortgage');
  assert.equal(transactionTypeOf(m('Conveyancing', 'Transfer of equity, 4 Ash Way')), 'transfer_of_equity');
  assert.equal(transactionTypeOf(m('Conveyancing', 'Smith')), null);
  assert.equal(addressFrom('Purchase of 14 Oak Street, Leeds LS6 2AB'), '14 Oak Street, Leeds LS6 2AB');
  assert.equal(addressFrom('Leasehold sale: Flat 3, 7 Mill Lane, York yo17hp'), 'Flat 3, 7 Mill Lane, York YO1 7HP');
  assert.equal(addressFrom('Smith purchase'), null, 'no postcode, no address');
  assert.equal(postcodeIn('ls6 2ab'), 'LS6 2AB');
  assert.equal(partyRoleOf("Seller's Solicitor"), 'other_side_solicitor');
  assert.equal(partyRoleOf('Lender'), 'lender');
  assert.equal(partyRoleOf("Lender's Solicitor"), 'other');
  assert.equal(partyRoleOf('Estate Agent'), 'agent');
  assert.equal(partyRoleOf('Mortgage Broker'), 'broker');
  assert.equal(partyRoleOf('Vendor'), 'other_side');
  assert.equal(partyRoleOf('Client'), 'client');
  assert.equal(plainLine('Report sent — approved first → ok'), 'Report sent: approved first to ok');
});

test('a new case goes there as the side and address, with the client\'s name split', () => {
  const n = newMatterOf({ matterId: 'm', reference: 'CL-1', propertyAddress: '2 Elm Road, Leeds LS6 1AA', postcode: 'LS6 1AA', side: 'sale', clientNames: ['Sam Jones'], clientEmail: 'sam@example.com', feeEarnerName: 'Alice', feeEarnerEmail: 'alice@firm.example' }, '10');
  assert.equal(n.description, 'Sale of 2 Elm Road, Leeds LS6 1AA');
  assert.equal(n.clientFirstName, 'Sam');
  assert.equal(n.clientLastName, 'Jones');
  assert.equal(n.practiceAreaId, '10');
  assert.equal(n.responsibleEmail, 'alice@firm.example');
});
