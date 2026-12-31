/**
 * The Actionstep connector: the real HTTP client against the stand-in Actionstep, every call to the firm's own
 * api_endpoint from its token, JSON:API-style records with `linked` includes, paging, the two-step upload.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActionstepClient, actionstepOAuth } from '../../../lib/server/integrations/actionstep/client';
import { MockActionstep } from '../../../lib/server/integrations/actionstep/mock';
import { actionStatus, linked, participantName, records, toDocument } from '../../../lib/server/integrations/actionstep/mapping';
import { OAuthHttp, authorizeUrl } from '../../../lib/server/integrations/pms/http';
import { MemoryTokens } from './pms-helpers';

const TENANT = '11111111-1111-4111-8111-111111111111';
const APP = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'https://app.test/api/v1/integrations/pms/actionstep/callback', backoffMs: 1 };

async function connected() {
  const as = new MockActionstep();
  const tokens = new MemoryTokens();
  await new OAuthHttp(actionstepOAuth(APP), TENANT, tokens, as.transport).exchangeCode('good-code');
  return { as, tokens, client: new ActionstepClient(APP, TENANT, tokens, as.transport) };
}

test('actionstep: sign-in at go.actionstep.com asks for the scopes; the token says where the firm\'s data is', async () => {
  const u = new URL(authorizeUrl(actionstepOAuth(APP), 's1'));
  assert.equal(u.origin, 'https://go.actionstep.com');
  assert.match(u.searchParams.get('scope') ?? '', /actions .*filenotes/);
  const { tokens } = await connected();
  assert.equal((await tokens.load(TENANT, 'actionstep'))?.apiBaseUrl, 'https://uk-1.actionstep.com/api/');
});

test('actionstep: every call goes to the firm\'s own endpoint, as vnd.api+json', async () => {
  const { as, client } = await connected();
  await client.practiceAreas();
  assert.ok(as.calls.filter((c) => c.path !== '/api/oauth/token').every((c) => c.path.startsWith('/api/rest/')));
});

test('actionstep: actions page by meta.paging, with their action type and fee earner from `linked`', async () => {
  const { client } = await connected();
  const all = [];
  let cursor: string | null = null;
  do { const p = await client.listMatters({ cursor }); all.push(...p.items); cursor = p.next; } while (cursor);
  assert.equal(all.length, 3);
  const oak = all.find((m) => m.number === 'OKA-1042')!;
  assert.equal(oak.practiceArea?.name, 'Residential Conveyancing - Purchase');
  assert.equal(oak.responsible?.email, 'alice@firm.example');
  assert.equal(oak.propertyAddress, '14 Oak Street, Leeds LS6 2AB');
  assert.equal(oak.status, 'open');
  assert.equal(oak.createdAt, '2026-12-01T09:00:00.000Z', 'Actionstep timestamps without a zone are read as UTC');
  assert.equal((await client.listMatters({ updatedSince: '2030-01-01T00:00:00.000Z' })).items.length, 0);
});

test('actionstep: a matter\'s parties are its actionparticipants, in the firm\'s participant types', async () => {
  const { client } = await connected();
  const parties = await client.matterParties('601');
  const by = Object.fromEntries(parties.map((p) => [p.name, p]));
  assert.equal(by['Priya Okafor'].role, 'client');
  assert.equal(by['Priya Okafor'].phone, '07700 900123');
  assert.equal(by['Bricks & Co Solicitors'].role, 'other_side_solicitor');
});

test('actionstep: documents list with folder and extension, download by their file, upload as a file then a document', async () => {
  const { as, client } = await connected();
  const [doc] = (await client.listDocuments('601')).items;
  assert.equal(doc.name, 'Local authority search (CON29).pdf');
  assert.equal(doc.folder, 'Searches');
  assert.equal(doc.mimeType, 'application/pdf');
  assert.match((await client.downloadDocument(doc.id)).bytes.toString('latin1'), /^%PDF-1\.4[\s\S]*Planning enforcement/);
  // A fresh client (nothing listed yet) still finds the file through the document.
  const { id } = await client.uploadDocument('601', { fileName: 'Report on title.pdf', mimeType: 'application/pdf', bytes: Buffer.from('%PDF report') });
  const stored = as.documents.find((d) => d.id === id)!;
  assert.equal(stored.name, 'Report on title.pdf');
  assert.equal(as.files.get(String(stored.file))!.toString(), '%PDF report');
});

test('actionstep: notes and emails are file notes; a task goes to the fee earner and is completed', async () => {
  const { as, client } = await connected();
  await client.addNote('601', { subject: 'CONVEYi: Searches ordered', body: 'CON29 ordered' });
  await client.fileEmail('601', { subject: 'Update', body: 'Hello', to: 'priya@example.com', from: null, at: '2026-12-03T10:00:00Z' });
  assert.equal(as.fileNotes.length, 2);
  assert.match(String(as.fileNotes[1].text), /^Email sent: Update/);
  const t = await client.createTask('601', { name: 'CONVEYi: decide search', description: 'link' });
  assert.equal((as.tasks[0].links as Record<string, string>).assignee, '11', 'no fee earner given: the person who connected');
  await client.completeTask(t.id);
  assert.equal(as.tasks[0].status, 'Complete');
});

test('actionstep: a new case is a participant, an action of the chosen type, and the client joined as Client', async () => {
  const { as, client } = await connected();
  const r = await client.createMatter({ reference: 'CL-0042', description: 'Purchase of 2 Elm Road, Leeds LS6 1AA', practiceAreaId: '5', clientFirstName: 'Sam', clientLastName: 'Jones', clientEmail: 'sam@example.com', responsibleEmail: 'alice@firm.example' });
  const a = as.actions.find((x) => x.id === r.id)!;
  assert.equal((a.links as Record<string, string>).actionType, '5');
  assert.equal((a.links as Record<string, string>).assignedTo, '11');
  assert.equal(r.number, 'CL-0042');
  assert.ok(as.actionParticipants.some((ap) => (ap.links as Record<string, string>).action === r.id && (ap.links as Record<string, string>).participantType === '30'));
  await assert.rejects(client.createMatter({ reference: 'x', description: 'x', practiceAreaId: null, clientFirstName: null, clientLastName: 'X', clientEmail: null, responsibleEmail: null }), /Choose the action type/);
});

test('actionstep mapping: one record or many, linked records, status words, names', () => {
  assert.equal(records({ actions: { id: '1' } }, 'actions').length, 1);
  assert.equal(records({ actions: [{ id: '1' }, { id: '2' }] }, 'actions').length, 2);
  assert.equal(records({}, 'actions').length, 0);
  assert.equal(linked({ linked: { participants: [{ id: '9', displayName: 'X' }] } }, 'participants').get('9')?.displayName, 'X');
  assert.equal(actionStatus('Active'), 'open');
  assert.equal(actionStatus('Closed'), 'closed');
  assert.equal(actionStatus('Inactive'), 'pending');
  assert.equal(participantName({ firstName: 'Sam', lastName: 'Jones' }), 'Sam Jones');
  assert.equal(participantName({ isCompany: true, companyName: 'Acme Ltd', displayName: 'Acme' }), 'Acme Ltd');
  assert.equal(toDocument({ name: 'x' }, '1', new Map()), null);
});
