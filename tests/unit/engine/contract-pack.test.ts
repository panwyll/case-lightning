/**
 * A sale's contract pack goes to the buyer's solicitor with its documents attached (contract-pack.ts), and the mortgage
 * offer is chased with the client's broker when the case has one. The real chaser composes and sends; only the mailbox is a stand-in.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER, idClear, titleClear, titleLeasehold } from './helpers';
import { ProductionChaser, type CommsDeps, type MatterContactInfo } from '../../../lib/server/comms/client-comms';
import { contractPack, packMissing, type PackDocument } from '../../../lib/server/engine/contract-pack';
import { decisionSentence, decisionTask } from '../../../lib/server/engine/work';
import { initialState, type MatterState } from '../../../lib/server/engine/types';

interface Mail { to: string; subject: string; html: string; files: string[] }
function realChaser(contacts: MatterContactInfo['contacts'], transaction: 'sale' | 'purchase') {
  const mail: Mail[] = [];
  const info: MatterContactInfo = { matterRef: 'CL12345', propertyAddress: '14 Oak Street, Leeds LS6 2QE', firmName: 'Lee & Co', feeEarnerName: 'Pat Lee', feeEarnerUserId: 'u1', clientFirstName: 'Anna', clientNames: 'Anna Smith', clientEmail: 'anna@example.invalid', clientEmails: ['anna@example.invalid'], transaction, clientPhone: null, clientWhatsAppOptIn: false, completionDate: null, contacts } as MatterContactInfo;
  const deps = {
    contactInfo: async () => info, whatsapp: null, email: null,
    mailbox: { send: async (_u: string, to: string | string[], subject: string, html: string, files?: Array<{ name: string }>) => { mail.push({ to: [to].flat().join(','), subject, html, files: (files ?? []).map((f) => f.name) }); return { messageId: `m${mail.length}` }; }, draft: async () => ({ messageId: 'd1' }) },
    log: async () => {}, routeToHuman: async () => {}, matterForAddress: async () => null, tenantForAddress: async () => null, chaseMode: 'send',
  } as unknown as CommsDeps;
  return { mail, chaser: new ProductionChaser(deps) };
}

async function saleWithForms(leasehold = false) {
  const h = harness();
  const { mail, chaser } = realChaser({ seller_solicitor: { email: 'buyers@example.invalid', name: 'Chloe Patel' } }, 'sale');
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: leasehold ? 'leasehold_sale' : 'freehold_sale', hasLender: false, hasExistingMortgage: false, requireExchangeAuthority: false });
  await h.svc.requestIdCheck(TENANT, MATTER, USER);
  await h.svc.idCheckResultReceived(TENANT, MATTER, h.doc(idClear()));
  const title = h.doc(leasehold ? titleLeasehold() : titleClear());
  await h.svc.titleReceived(TENANT, MATTER, title);
  const forms = h.doc({ content: 'forms' });
  await h.svc.run(TENANT, MATTER, { type: 'property_forms_received', actor: USER, forms: leasehold ? ['TA6', 'TA7', 'TA10'] : ['TA6', 'TA10'], documentId: forms } as never);
  const docs: PackDocument[] = [
    { id: title, fileName: 'Official Copy (Register) AB123456.pdf', docType: 'PDF', role: 'title' },
    { id: forms, fileName: 'Property forms.pdf', docType: 'PDF', role: 'property_forms' },
    { id: 'report', fileName: 'Report on contract.pdf', docType: 'PDF', role: 'other' },
  ];
  h.ports.packDocuments = async () => docs;
  h.ports.files = { find: async () => [], bytes: async (_t: string, id: string) => { const d = docs.find((x) => x.id === id); return d ? { name: d.fileName!, bytes: Buffer.from('%PDF'), contentType: 'application/pdf' } : null; } } as never;
  (h.ports as { chaser: unknown }).chaser = chaser;
  return { h, mail, docs };
}
const packsSent = (h: ReturnType<typeof harness>) => h.store.dump(TENANT, MATTER).filter((e) => e.type === 'contract_pack_sent');

test('the pack is held while the draft contract is missing, and sends with every document attached once it is in', async () => {
  const { h, mail, docs } = await saleWithForms();
  await assert.rejects(h.svc.sendContractPack(TENANT, MATTER, USER), /Not on the case: draft contract\. Upload it, or choose Already Sent/);
  assert.equal(mail.length, 0);
  assert.equal(packsSent(h).length, 0);

  docs.unshift({ id: 'contract', fileName: 'Draft contract.docx', docType: 'DOCX', role: null });
  await h.svc.sendContractPack(TENANT, MATTER, USER);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, 'buyers@example.invalid');
  assert.deepEqual(mail[0].files, ['Draft contract.docx', 'Official Copy (Register) AB123456.pdf', 'Property forms.pdf'], 'one file holding two forms goes once, and our own report never goes');
  assert.match(mail[0].html, /To follow: title plan\./);
  const [e] = packsSent(h);
  assert.equal(e.sourceDocumentId, 'contract');
  assert.deepEqual((e.payload as { includes: string[] }).includes, ['draft contract', 'official copies', 'property information form (TA6)', 'fittings and contents form (TA10)']);
  await assert.rejects(h.svc.sendContractPack(TENANT, MATTER, USER));
  assert.equal(mail.length, 1, 'never twice');
});

test('a file that cannot be read, or a send that fails, sends nothing and records nothing', async () => {
  const { h, mail, docs } = await saleWithForms();
  docs.unshift({ id: 'contract', fileName: 'Draft contract.docx', docType: 'DOCX', role: 'contract' });
  const bytes = h.ports.files!.bytes;
  h.ports.files!.bytes = async (t, id) => (id === 'contract' ? null : bytes(t, id));
  await assert.rejects(h.svc.sendContractPack(TENANT, MATTER, USER), /could not be read/);
  assert.equal(mail.length + packsSent(h).length, 0);
});

test('a leasehold pack needs the TA7, and says the lease and management pack are to follow', async () => {
  const { h, docs } = await saleWithForms(true);
  docs.unshift({ id: 'contract', fileName: 'Draft contract.docx', docType: 'DOCX', role: 'contract' });
  const s = await h.svc.getState(TENANT, MATTER);
  assert.deepEqual(packMissing(contractPack(s, docs)), []);
  assert.deepEqual(contractPack(s, docs).filter((i) => !i.files.length).map((i) => i.key), ['title_plan', 'lease', 'management_pack']);
  const noTa7: MatterState = { ...s, propertyForms: { ...s.propertyForms, forms: ['TA6', 'TA10'] } };
  assert.deepEqual(packMissing(contractPack(noTa7, docs)).map((i) => i.key), ['ta7']);
});

async function purchase(broker: boolean) {
  const h = harness();
  const on = { email: 'sam@broker.invalid', name: 'Sam Carter' };
  const { mail, chaser } = realChaser(broker ? { broker: on } : {}, 'purchase');
  (h.ports as { chaser: unknown }).chaser = chaser;
  if (broker) h.ports.broker = async () => on;
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_purchase', hasLender: true });
  for (let i = 0; i < 40 && !(await h.svc.getState(TENANT, MATTER)).waits.some((w) => w.key === 'mortgage_offer'); i++) { h.advanceDays(1); await h.svc.tick(TENANT, MATTER); }
  for (let i = 0; i < 30; i++) { h.advanceDays(1); await h.svc.tick(TENANT, MATTER); }
  const chased = h.store.dump(TENANT, MATTER).filter((e) => e.type === 'chase_sent' && (e.payload as { waitKey: string }).waitKey === 'mortgage_offer').map((e) => (e.payload as { recipientRole: string }).recipientRole);
  return { mail, chased };
}

test('the mortgage offer is chased with the broker when there is one, never with both', async () => {
  const { mail, chased } = await purchase(true);
  assert.ok(chased.length > 0);
  assert.deepEqual([...new Set(chased)], ['broker']);
  const m = mail.find((x) => x.to === 'sam@broker.invalid')!;
  assert.match(m.html, /We act for Anna Smith on their purchase of/);
  assert.ok(!mail.some((x) => x.to === 'anna@example.invalid' && /mortgage offer/i.test(x.subject)));
});

test('with no broker the client is asked, and asked who the broker is', async () => {
  const { mail, chased } = await purchase(false);
  assert.deepEqual([...new Set(chased)], ['client']);
  assert.match(mail.find((x) => /mortgage offer/i.test(x.subject))!.html, /name and email address/);
});

test('a proposed chase to the broker is titled for the broker', () => {
  const s = initialState(TENANT, MATTER);
  s.enrolled = true;
  s.proposals['p1'] = { eventId: 'p1', action: 'chase', detail: { waitKey: 'mortgage_offer', recipientRole: 'broker', template: 'chase_mortgage_offer_broker' }, status: 'pending', proposedAt: '2026-10-01T10:00:00Z', dedupKey: 'k' } as never;
  s.decisions['p1'] = { eventId: 'p1', kind: 'proposal', status: 'pending', raisedAt: '2026-10-01T10:00:00Z', summary: '' } as never;
  assert.match(decisionSentence(s, s.decisions['p1']), /^Chase .*broker/);
  assert.equal(decisionTask(s, s.decisions['p1']).chip, 'Broker Chaser');
});
