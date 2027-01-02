import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, resolve, TENANT, MATTER, USER, idClear, searchFlagged } from './helpers';
import { pendingDecisions, type MatterState, type ProposalState } from '@/lib/server/engine/types';
import { matterWork } from '@/lib/server/engine/work';
import { currentDetail } from '@/lib/server/engine/waiting-message';

/**
 * A message waiting to be sent keeps step with the case (lib/server/engine/waiting-message.ts, docs/spec/triggers.md):
 * overtaken, it goes; still true, it says what is true now; several pieces of news for the client are one email.
 */
type H = ReturnType<typeof harness>;
const st = (h: H) => h.svc.getState(TENANT, MATTER);
const pending = (s: MatterState, f: (d: Record<string, unknown>, p: ProposalState) => boolean) => Object.values(s.proposals).filter((p) => p.status === 'pending' && f(p.detail as Record<string, unknown>, p));
const clientNews = (s: MatterState) => pending(s, (d, p) => p.action === 'client_update' && Array.isArray(d.news));
async function start(hasLender = true, requireProofOfFunds = true): Promise<H> {
  const h = harness();
  // Everything waits for a person, as a firm starts.
  for (const k of Object.keys(h.store as object)) { const v = (h.store as unknown as Record<string, { chase?: string }>)[k]; if (v?.chase === 'auto') (h.store as unknown as Record<string, unknown>)[k] = {}; }
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender, requireProofOfFunds, partyNames: ['Priya Shah'], requiredSearches: ['CON29'] });
  return h;
}
const sub = (gift: number) => ({ declarant: { fullName: 'Priya Shah', email: 'p@example.com', phone: null }, purchasePricePennies: 32_500_000, mortgageAdvancePennies: 24_000_000, sources: [{ kind: 'savings', amountPennies: 8_500_000 - gift, description: 'Saved from salary', bankName: 'N', accountHolder: 'P Shah', evidenceDocumentIds: ['d1', 'd2'] }, ...(gift ? [{ kind: 'gift', amountPennies: gift, description: 'Gift from parent', evidenceDocumentIds: [], gift: { donorName: 'Anita Shah', donorEmail: 'a@shah.example', donorRelationship: 'mother', repayable: false, donorAbroad: false, donorInterestInProperty: false, donorEvidenceDocumentIds: ['g1'] } }] : [])], declarations: { accurate: true, noThirdPartyInterest: true, noUndisclosedBorrowing: true }, clientNote: null, submittedAt: '2026-09-20T10:00:00Z' }) as never;
async function funds(h: H, gift: number): Promise<void> {
  await h.svc.requestProofOfFunds(TENANT, MATTER, USER);
  await h.svc.proofOfFundsSubmitted(TENANT, MATTER, (await st(h)).proofOfFunds.requestId!, sub(gift));
  const d = pendingDecisions(await st(h)).find((x) => x.kind === 'proof_of_funds')!;
  await resolve(h, d.eventId, 'approve', USER, 'Evidence seen');
}
const reopen = (h: H) => h.svc.run(TENANT, MATTER, { type: 'reopen_step', actor: USER, step: 'proof_of_funds', reason: 'The gift changed' });
const reports = (s: MatterState) => Object.values(s.issues).filter((i) => i.kind === 'lender_approval' && i.status === 'open').map((i) => i.title);
const letters = (s: MatterState) => pending(s, (d) => d.recipientRole === 'lender');
const sendLetter = async (h: H) => { const [p] = letters(await st(h)); await resolve(h, p.eventId, 'approve', USER); };

test('enquiries raised, then the last search reviewed: one client update, which says both', async () => {
  const h = await start(true, false);
  await h.svc.requestIdCheck(TENANT, MATTER, USER);
  await h.svc.idCheckResultReceived(TENANT, MATTER, h.doc(idClear(), 'ID_REPORT'));
  for (const d of pendingDecisions(await st(h)).filter((x) => x.kind === 'id_check' || x.kind === 'auto_clear')) await resolve(h, d.eventId, 'approve', USER, 'Checked');
  for (const p of clientNews(await st(h))) await resolve(h, p.eventId, 'approve', USER);
  await h.svc.run(TENANT, MATTER, { type: 'record_search_ordered', actor: USER, searchType: 'CON29', provider: 'test' } as never);
  await h.svc.run(TENANT, MATTER, { type: 'raise_enquiry', actor: USER, enquiryId: 'E1', subject: 'Boundaries' });
  const first = clientNews(await st(h));
  assert.equal(first.length, 1);
  await h.svc.searchReturned(TENANT, MATTER, 'CON29', h.doc(searchFlagged('CON29')));
  await resolve(h, pendingDecisions(await st(h)).find((d) => d.kind === 'search')!.eventId, 'approve', USER, 'Nothing adverse');
  const s = await st(h);
  const news = clientNews(s);
  assert.equal(news.length, 1, 'one email, not one for each step');
  const d = currentDetail(s, new Date(), news[0]) as { context: { done: string; doneLine: string } };
  assert.equal(d.context.done, 'enquiries raised and all searches received');
  assert.match(d.context.doneLine, /enquir[\s\S]*searches/i);
  assert.ok(!/We have ordered/.test(d.context.doneLine), 'searches that are back are not "ordered"');
  assert.deepEqual(matterWork(s).items.filter((i) => i.chip === 'Client Update').map((i) => i.what), ['Update client: enquiries raised and all searches received']);
  // Sent: neither piece of news goes again on its own.
  await resolve(h, news[0].eventId, 'approve', USER);
  assert.ok((await st(h)).clientUpdateLastSentAt.searches_all_back && (await st(h)).clientUpdateLastSentAt.enquiries_raised);
  assert.equal(clientNews(await st(h)).length, 0);
});

test('news that stops being true leaves the update, and an update with none left is withdrawn', async () => {
  const h = await start();
  await funds(h, 0);
  const before = clientNews(await st(h));
  assert.equal(before.length, 1);
  await reopen(h);
  const s = await st(h);
  assert.equal(clientNews(s).length, 0, 'source of funds is no longer approved');
  assert.equal(s.proposals[before[0].eventId].status, 'rejected');
});

test('a gift that changes before its letter goes: the old report is replaced', async () => {
  const h = await start();
  await funds(h, 4_000_000);
  assert.deepEqual(reports(await st(h)), ['Report to lender: gifted deposit £40,000 from Anita Shah']);
  await reopen(h);
  assert.deepEqual(reports(await st(h)), [], 'not reported on figures being looked at again');
  assert.equal(letters(await st(h)).length, 0);
  await funds(h, 3_000_000);
  assert.deepEqual(reports(await st(h)), ['Report to lender: gifted deposit £30,000 from Anita Shah']);
  assert.equal(letters(await st(h)).length, 1);
});

test('a gift that changes after its letter went: the lender is corrected, once', async () => {
  const h = await start();
  await funds(h, 4_000_000);
  await sendLetter(h);
  await reopen(h);
  await funds(h, 3_000_000);
  assert.deepEqual(reports(await st(h)), ['Report to lender: gifted deposit changed to £30,000 from Anita Shah']);
  await sendLetter(h);
  await reopen(h);
  await funds(h, 3_000_000);
  assert.equal(letters(await st(h)).length, 0, 'the same figure is not reported twice');
});

test('redone with no gift: an unsent report goes, a sent one is corrected', async () => {
  const a = await start();
  await funds(a, 4_000_000); await reopen(a); await funds(a, 0);
  assert.deepEqual(reports(await st(a)), []);
  const b = await start();
  await funds(b, 4_000_000); await sendLetter(b); await reopen(b); await funds(b, 0);
  assert.deepEqual(reports(await st(b)), ['Report to lender: no gifted deposit, other funds evidenced']);
});

test('the gift is withdrawn by its donor', async () => {
  const a = await start();
  await funds(a, 4_000_000);
  await a.svc.run(TENANT, MATTER, { type: 'record_party_event', actor: USER, event: 'gift_withdrawn', party: 'Anita Shah' } as never);
  assert.deepEqual(reports(await st(a)), []);
  assert.equal(letters(await st(a)).length, 0);
  const b = await start();
  await funds(b, 4_000_000); await sendLetter(b);
  await b.svc.run(TENANT, MATTER, { type: 'record_party_event', actor: USER, event: 'gift_withdrawn', party: 'Anita Shah' } as never);
  assert.deepEqual(reports(await st(b)), ['Report to lender: gift withdrawn by Anita Shah']);
});

test('the client turns to cash: nothing is left to tell, or hear from, a lender', async () => {
  const h = await start();
  await funds(h, 4_000_000);
  await h.svc.run(TENANT, MATTER, { type: 'set_funding', actor: USER, hasLender: false, reason: 'Buying with cash' } as never);
  const s = await st(h);
  assert.deepEqual(reports(s), []);
  assert.equal(letters(s).length, 0);
});

test('a second price change replaces the first report', async () => {
  const h = await start();
  const price = (toPennies: number) => h.svc.run(TENANT, MATTER, { type: 'record_price_change', actor: USER, toPennies, reason: 'Renegotiated' } as never);
  await price(32_500_000); await price(32_000_000); await price(31_500_000);
  const r = reports(await st(h)).filter((t) => /price/.test(t));
  assert.equal(r.length, 1);
  assert.match(r[0], /£315,000/);
});
