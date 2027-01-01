/**
 * The tax figures against the worked examples HMRC and the Welsh Government publish, and the facts that used to give the
 * wrong one: Wales, the replacement exception, company relief, a non-resident spouse, linked purchases, six or more
 * dwellings, trustees and personal representatives.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientSdltFacts, deriveSdltBasis, knownWales, landCountry, type SdltFacts } from '../../../lib/server/engine/sdlt-facts';
import { computeSdlt, type SdltBasis } from '../../../lib/server/engine/sdlt';
import { decide, type Command } from '../../../lib/server/engine/machine';
import { applyEvent } from '../../../lib/server/engine/projection';
import { COMPLETION_CONTRACTS } from '../../../lib/server/engine/completion';
import { userCommandSchema } from '../../../lib/server/engine/http';
import { initialState, type EngineEvent, type MatterState } from '../../../lib/server/engine/types';
import { sdltQuestions } from '../../../lib/tax-questions';
import { TENANT, MATTER, USER } from './helpers';

const gbp = (n: number) => Math.round(n * 100);
const plain: SdltBasis = { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false };
const tax = (price: number, b: Partial<SdltBasis> = {}) => computeSdlt(gbp(price), { ...plain, ...b }).totalPennies;
const buy: MatterState = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_purchase', stage: 'pre_contract' };
const company = { ...buy, shapes: ['company_buyer'] } as MatterState;
const from = (price: number, f: SdltFacts, s: MatterState = buy) => tax(price, deriveSdltBasis(f, s).basis);
let seq = 0;
const fold = (s: MatterState, cmd: Record<string, unknown>): MatterState => decide(s, { actor: USER, ...cmd } as unknown as Command, { now: new Date('2026-10-01T10:00:00Z') }).events
  .map((e) => ({ ...e, id: `e${++seq}`, seq, tenantId: TENANT, matterId: MATTER, createdAt: '2026-10-01T10:00:00Z', sourceDocumentId: e.sourceDocumentId ?? null } as unknown as EngineEvent)).reduce(applyEvent, s);

test('the published worked examples', () => {
  // gov.uk/stamp-duty-land-tax/residential-property-rates
  assert.equal(tax(295_000), gbp(4_750));
  assert.equal(tax(500_000, { firstTimeBuyer: true }), gbp(10_000));
  // gov.uk/guidance/stamp-duty-land-tax-buying-an-additional-residential-property
  assert.equal(tax(300_000, { additionalProperty: true }), gbp(20_000));
  // gov.uk/stamp-duty-land-tax/nonresidential-and-mixed-rates
  assert.equal(tax(275_000, { mixedUse: true }), gbp(3_250));
  // gov.wales/land-transaction-tax-rates-and-bands
  assert.equal(tax(280_000, { wales: true }), gbp(3_300));
  assert.equal(tax(260_000, { wales: true, additionalProperty: true }), gbp(15_950));
  // gov.wales technical guidance, LTTA/3030, example 1: £350,000 linked with £500,000 bears 7/17 of the tax on the total.
  // (The guidance's own figures, £31,000 and £12,764.71, use the bands before 22 December 2020; £850,000 is £30,250 now.)
  assert.equal(tax(350_000, { wales: true, mixedUse: true, linkedConsiderationPennies: gbp(500_000) }), gbp(12_455.88));
});

test('Wales is read from the postcode or the title; a border postcode is not guessed', () => {
  assert.equal(landCountry('1 High Street, Cardiff CF10 1AA'), 'wales');
  assert.equal(landCountry('2 Hill Road, Newtown SY16 2AB'), 'wales');
  assert.equal(landCountry('3 Church Lane, Shrewsbury SY1 1AA'), 'england');
  assert.equal(landCountry('4 Bridge Street, Chepstow NP16 5AA'), null);
  assert.equal(landCountry('5 Mill Lane, Presteigne LD8 2AA'), null);
  assert.equal(landCountry('Land at Hill Farm'), null);
  const titled = { ...buy, title: { ...buy.title, facts: { propertyDescription: '12 Castle Street, Swansea (SA1 1AA)' } } } as unknown as MatterState;
  assert.equal(knownWales(titled), true);
  assert.equal(knownWales({ ...titled, sdltFacts: { wales: false } } as MatterState), true, 'the title beats a wrong answer');
  assert.equal(deriveSdltBasis({ mainResidence: true }, titled).basis.wales, true);
});

test("the client's answers never undo Wales, and say it where nothing else does", () => {
  const no = { mainResidence: true, anyEverOwned: false, wales: false };
  assert.equal(clientSdltFacts({ ...buy, sdltBasis: { ...plain, wales: true } }, no).wales, true);
  assert.equal(clientSdltFacts(buy, no, '1 High Street, Cardiff CF10 1AA').wales, true);
  assert.equal(clientSdltFacts(buy, { ...no, wales: true }, '4 Bridge Street, Chepstow NP16 5AA').wales, true);
  assert.equal(clientSdltFacts(buy, { ...no, wales: true }, '3 Church Lane, Gloucester GL1 2AB').wales, false);
  assert.ok(sdltQuestions(false).some((q) => q.key === 'wales'));
  assert.ok(!sdltQuestions(true).some((q) => q.key === 'wales'));
  // £300,000, never owned: LTT has no first-time buyer relief, £4,500 and not £0.
  const s = fold({ ...buy, purchasePricePennies: gbp(300_000) }, { type: 'record_sdlt_facts', ...clientSdltFacts(buy, no, 'Cardiff CF10 1AA') });
  assert.equal(s.sdltBasis?.wales, true);
  assert.equal(tax(300_000, s.sdltBasis!), gbp(4_500));
});

test("the client's answers keep what the firm had recorded", () => {
  const held = fold(buy, { type: 'record_sdlt_facts', mainResidence: true, mixedUse: true, buyerType: 'bare_trust' });
  const f = clientSdltFacts(held, { mainResidence: true });
  assert.equal(f.mixedUse, true);
  assert.equal(f.buyerType, 'bare_trust');
  assert.ok(!('reasons' in f));
});

test('replacing a home: only for a new main home, and a sale in the last three years counts', () => {
  const owns = { anyEverOwned: true, anyOwnsOther: true };
  const notMain = deriveSdltBasis({ ...owns, mainResidence: false, replacing: true, replacingFirst: true }, buy);
  assert.equal(tax(300_000, notMain.basis), gbp(20_000));
  assert.equal(notMain.refundDiary, false);
  assert.equal(deriveSdltBasis({ ...owns, mainResidence: false, replacing: true }, buy).refundDiary, false, 'no refund to chase either');
  assert.equal(from(300_000, { ...owns, mainResidence: true, soldMainHome: true }), gbp(5_000));
  assert.equal(from(300_000, { ...owns, mainResidence: false, soldMainHome: true }), gbp(20_000));
});

test('a company with a relief pays the higher rates, not 17%, and the case keeps it', () => {
  assert.equal(from(600_000, {}, company), gbp(102_000));
  const s = fold({ ...company, purchasePricePennies: gbp(600_000) }, { type: 'record_sdlt_facts', companyRelief: 'rental' });
  // As the statement and the deadlines work it out: the basis on the case, the company from the shape.
  assert.equal(tax(600_000, { ...s.sdltBasis!, company: true }), gbp(50_000));
});

test('a non-resident buying with a UK-resident spouse is not surcharged', () => {
  const f = { mainResidence: true, anyEverOwned: true, anyNonResident: true };
  assert.equal(from(400_000, f), gbp(18_000));
  assert.equal(from(400_000, { ...f, nonResidentCouple: true }), gbp(10_000));
  assert.equal(deriveSdltBasis({ ...f, nonResidentCouple: true, buyerType: 'discretionary_trust' }, buy).basis.nonUkResident, true, 'not for trustees');
});

test('linked purchases: no first-time buyer relief, Wales shares too, and later answers keep the figure', () => {
  const linked = { ...buy, purchasePricePennies: gbp(250_000), sdltBasis: { ...plain, firstTimeBuyer: true, linkedConsiderationPennies: gbp(200_000) } } as MatterState;
  // £450,000 in all: £12,500 × 250/450.
  assert.equal(tax(250_000, linked.sdltBasis!), gbp(6_944.44));
  const s = fold(linked, { type: 'record_sdlt_facts', mainResidence: true, anyEverOwned: false });
  assert.equal(s.sdltBasis?.linkedConsiderationPennies, gbp(200_000));
  assert.equal(s.sdltBasis?.firstTimeBuyer, false);
  assert.equal(tax(250_000, s.sdltBasis!), gbp(6_944.44));
  // Garden or grounds only: the relief stands. £450,000 at the relief rates is £7,500, × 250/450.
  assert.equal(from(250_000, { mainResidence: true, anyEverOwned: false, linkedGroundsOnly: true, linkedConsiderationPennies: gbp(200_000) }), gbp(4_166.67));
  assert.equal(from(250_000, { mainResidence: true, anyEverOwned: true, linkedConsiderationPennies: 0 }, linked), gbp(2_500), '0 clears it');
  // Wales: £600,000 in all is £25,500, half here.
  assert.equal(tax(300_000, { wales: true, linkedConsiderationPennies: gbp(300_000) }), gbp(12_750));
});

test('six or more dwellings: the non-residential rates and no surcharge', () => {
  const d = deriveSdltBasis({ dwellingsInPurchase: 6, anyOwnsOther: true, anyEverOwned: true, anyNonResident: true }, buy);
  assert.equal(tax(900_000, d.basis), gbp(34_500));
  assert.equal(d.basis.additionalProperty, false);
  assert.equal(d.basis.nonUkResident, false);
  assert.equal(from(900_000, { dwellingsInPurchase: 6 }, company), gbp(34_500));
  assert.equal(from(900_000, { dwellingsInPurchase: 5 }), gbp(80_000));
});

test('trustees pay the higher rates but never 17%; personal representatives go to a person', () => {
  assert.equal(from(700_000, { buyerType: 'discretionary_trust' }), gbp(60_000));
  const pr = deriveSdltBasis({ buyerType: 'personal_representatives' }, buy);
  assert.equal(tax(700_000, pr.basis), gbp(60_000));
  assert.ok(pr.contradictions.some((c) => /a person confirms/.test(c)));
});

test('the SDLT form asks for each of these and the command accepts them', () => {
  const keys = COMPLETION_CONTRACTS.record_sdlt_facts!.fields!.map((f) => f.key);
  for (const k of ['soldMainHome', 'nonResidentCouple', 'companyRelief', 'buyerType', 'linkedConsiderationPennies', 'linkedGroundsOnly', 'wales']) assert.ok(keys.includes(k), k);
  const parse = (x: object) => userCommandSchema.parse({ type: 'record_sdlt_facts', ...x }) as Record<string, unknown>;
  assert.equal(parse({ wales: 'wales' }).wales, true);
  assert.equal(parse({ wales: 'england' }).wales, false);
  assert.equal(parse({}).wales ?? null, null);
  for (const o of COMPLETION_CONTRACTS.record_sdlt_facts!.fields!.find((f) => f.key === 'companyRelief')!.options!) assert.equal(parse({ companyRelief: o.value }).companyRelief, o.value);
});
