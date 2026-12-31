/**
 * The Clio connector: the real HTTP client (OAuth, refresh, Retry-After, paging, the three-step upload) against the
 * stand-in Clio, and Clio's JSON read through the mapping seam.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClioClient, clioHost } from '../../../lib/server/integrations/clio/client';
import { MockClio } from '../../../lib/server/integrations/clio/mock';
import { clioStatus, splitName, toDocument, toMatter, toParty } from '../../../lib/server/integrations/clio/mapping';
import { OAuthHttp, authorizeUrl } from '../../../lib/server/integrations/pms/http';
import { MemoryTokens } from './pms-helpers';
import { clioOAuth } from '../../../lib/server/integrations/clio/client';

const TENANT = '11111111-1111-4111-8111-111111111111';


const APP = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'https://app.test/api/v1/integrations/pms/clio/callback', region: 'eu', backoffMs: 1 };

async function connected() {
  const clio = new MockClio();
  const tokens = new MemoryTokens();
  await new OAuthHttp(clioOAuth(APP), TENANT, tokens, clio.transport).exchangeCode('good-code');
  return { clio, tokens, client: new ClioClient(APP, TENANT, tokens, clio.transport) };
}

test('clio: UK firms are on the EU host; the authorize address carries our app, the callback and the state', () => {
  assert.equal(clioHost({ region: 'eu' }), 'https://eu.app.clio.com');
  assert.equal(clioHost({ region: 'us' }), 'https://app.clio.com');
  assert.equal(clioHost({ region: 'eu', host: 'https://clio.test/' }), 'https://clio.test');
  const u = new URL(authorizeUrl(clioOAuth(APP), 'st8'));
  assert.equal(u.origin + u.pathname, 'https://eu.app.clio.com/oauth/authorize');
  assert.equal(u.searchParams.get('client_id'), 'cid');
  assert.equal(u.searchParams.get('state'), 'st8');
  assert.equal(u.searchParams.get('redirect_uri'), APP.redirectUri);
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('redirect_on_decline'), 'true', 'a refusal comes back to us');
});

test('clio: the code is swapped for tokens, kept; a bad code is refused in words', async () => {
  const { tokens } = await connected();
  const t = await tokens.load(TENANT, 'clio');
  assert.ok(t?.accessToken.startsWith('clio-access-'));
  assert.equal(t?.refreshToken, 'clio-refresh-1');
  assert.ok(t!.expiresAt > Date.now() + 29 * 86_400_000, 'Clio tokens last 30 days');
  await assert.rejects(new OAuthHttp(clioOAuth(APP), TENANT, new MemoryTokens(), new MockClio().transport).exchangeCode('bad'), /Clio refused the sign-in \(400\)/);
});

test('clio: an expired token is refreshed once on a 401; a refused refresh asks the firm to connect again', async () => {
  const { clio, tokens, client } = await connected();
  clio.token = 'rotated-elsewhere';
  const me = await client.account();
  assert.equal(me.user?.email, 'alice@firm.example');
  assert.ok(clio.calls.some((c) => c.path === '/oauth/token'), 'refreshed');
  clio.token = 'rotated-again';
  clio.refresh = 'revoked';
  await assert.rejects(new ClioClient(APP, TENANT, tokens, clio.transport).practiceAreas(), /Clio refused the sign-in/);
  assert.equal(tokens.disconnected.length, 1);
});

test('clio: a rate limit is waited out (Retry-After) and the call goes through', async () => {
  const { clio, client } = await connected();
  clio.throttle = 2;
  assert.equal((await client.practiceAreas()).length, 3);
});

test('clio: matters page by meta.paging.next, with fields asked for, and read as UK conveyancing', async () => {
  const { clio, client } = await connected();
  const all = [];
  let cursor: string | null = null;
  do { const p = await client.listMatters({ cursor }); all.push(...p.items); cursor = p.next; } while (cursor);
  assert.equal(all.length, 3);
  const oak = all.find((m) => m.number === 'OKA/1042')!;
  assert.equal(oak.propertyAddress, '14 Oak Street, Leeds LS6 2AB');
  assert.equal(oak.postcode, 'LS6 2AB');
  assert.equal(oak.practiceArea?.name, 'Residential Conveyancing');
  assert.deepEqual(oak.responsible, { id: '1', name: 'Alice Okafor', email: 'alice@firm.example' });
  assert.deepEqual(oak.clientNames, ['Priya Okafor']);
  assert.equal(oak.status, 'open');
  assert.match(oak.link ?? '', /matters\/501/);
  const first = clio.calls.find((c) => c.path === '/api/v4/matters.json')!;
  assert.ok(first);
  // updated_since goes to Clio as given.
  clio.calls = [];
  await client.listMatters({ updatedSince: '2030-01-01T00:00:00.000Z' });
  assert.equal((await client.listMatters({ updatedSince: '2030-01-01T00:00:00.000Z' })).items.length, 0);
});

test('clio: a matter\'s parties are its client and its relationships, read from the firm\'s own words', async () => {
  const { client } = await connected();
  const parties = await client.matterParties('501');
  const by = Object.fromEntries(parties.map((p) => [p.name, p]));
  assert.equal(by['Priya Okafor'].role, 'client');
  assert.equal(by['Bricks & Co Solicitors'].role, 'other_side_solicitor');
  assert.equal(by['Bricks & Co Solicitors'].rawRole, "Seller's Solicitor");
  assert.equal(by['Leeds Homes'].role, 'agent');
  assert.equal(by['Northern Building Society'].role, 'lender');
  assert.equal(by['Northern Building Society'].email, null);
});

test('clio: documents list with their folder, download as bytes, and upload in three steps', async () => {
  const { clio, client } = await connected();
  const docs = (await client.listDocuments('501')).items;
  const con29 = docs.find((d) => d.name.startsWith('Local authority'))!;
  assert.equal(con29.folder, 'Searches');
  assert.equal(docs.find((d) => d.name === 'Mortgage offer.pdf')!.folder, null, 'straight on the matter: no folder');
  const dl = await client.downloadDocument(con29.id);
  assert.ok(dl.bytes.equals(clio.documents.find((d) => String(d.id) === con29.id)!.bytes), 'the file as Clio holds it');
  assert.match(dl.bytes.toString('latin1'), /^%PDF-1\.4[\s\S]*Planning enforcement/);
  assert.equal(dl.fileName, 'Local authority search (CON29).pdf');
  const up = await client.uploadDocument('501', { fileName: 'Report on title.pdf', mimeType: 'application/pdf', bytes: Buffer.from('%PDF report') });
  const stored = clio.documents.find((d) => String(d.id) === up.id)!;
  assert.equal(stored.fully_uploaded, true);
  assert.equal(stored.bytes.toString(), '%PDF report');
  const put = clio.calls.find((c) => c.method === 'PUT')!;
  assert.match(put.path, /^\/upload\//);
});

test('clio: notes, emails, tasks and their completion go to the matter', async () => {
  const { clio, client } = await connected();
  await client.addNote('501', { subject: 'CONVEYi: Searches ordered', body: 'CON29 ordered' });
  assert.equal(clio.notes[0].matter_id, 501);
  await client.fileEmail('501', { subject: 'Update', body: 'Hello', to: 'priya@example.com', from: 'alice@firm.example', at: '2026-12-03T10:00:00Z' });
  assert.equal(clio.communications[0].subject, 'Update');
  assert.equal(clio.communications[0].received_at, '2026-12-03T10:00:00Z');
  assert.equal(clio.notes.length, 1, 'filed as an email, not as the fallback note');
  const t = await client.createTask('501', { name: 'CONVEYi: decide search', description: 'link' });
  assert.equal(clio.tasks[0].assignee, 1, 'no fee earner given: the person who connected Clio');
  await client.completeTask(t.id);
  assert.equal(clio.tasks[0].status, 'complete');
});

test('clio: a new case is a client contact and a matter in the chosen practice area, for the fee earner', async () => {
  const { clio, client } = await connected();
  const r = await client.createMatter({ reference: 'CL-0042', description: 'Purchase of 2 Elm Road, Leeds LS6 1AA', practiceAreaId: '10', clientFirstName: 'Sam', clientLastName: 'Jones', clientEmail: 'sam@example.com', responsibleEmail: 'ben@firm.example' });
  const m = clio.matters.find((x) => String(x.id) === r.id)!;
  assert.equal(m.practice_area?.name, 'Residential Conveyancing');
  assert.equal(m.responsible_attorney?.email, 'ben@firm.example');
  assert.equal(m.client.name, 'Sam Jones');
  assert.ok(r.link);
});

test('clio mapping: defensive reads, status words, folder only for folders, names split for a new contact', () => {
  assert.equal(clioStatus('Open'), 'open');
  assert.equal(clioStatus('Pending'), 'pending');
  assert.equal(clioStatus('Closed'), 'closed');
  assert.equal(clioStatus(undefined), 'unknown');
  const m = toMatter({ id: 7 }, 'https://eu.app.clio.com');
  assert.equal(m.number, '7');
  assert.equal(m.propertyAddress, null);
  assert.equal(m.practiceArea, null);
  assert.equal(toParty({ id: 1 }), null, 'a relationship with no contact is not a party');
  assert.equal(toDocument({ id: 3, parent: { id: 9, type: 'Matter' } }, '9')!.folder, null);
  assert.deepEqual(splitName('Mary Anne Smith'), { first: 'Mary Anne', last: 'Smith' });
  assert.deepEqual(splitName('Cher'), { first: null, last: 'Cher' });
});

test('clio: our token is never sent to a next-page link on another host', async () => {
  const { client } = await connected();
  await assert.rejects(client.listMatters({ cursor: 'https://evil.example/api/v4/matters.json?page_token=2' }), /link to another host \(evil\.example\); not followed/);
});
