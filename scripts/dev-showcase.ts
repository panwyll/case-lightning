/**
 * Local development only: two cases for showing people what CONVEYi's reading does, on the demo firm
 * (scripts/dev-seed.ts). Run by scripts/dev-db.sh after the book; run alone with DATABASE_URL on localhost.
 *
 *   SHOW-001  27 Ashgrove Road: a purchase whose contract pack has just come in. The official copies, the mortgage
 *             offer and the draft contract each carry what a careful conveyancer must catch: the marks of a seller
 *             impersonation fraud on the register, a Form A restriction with one proprietor left, a covenant to pay
 *             towards a shared drive, a 5% deposit held as agent, a completion date after the mortgage offer expires,
 *             a shortened notice to complete, no fittings and contents form, three one-sided special conditions, and
 *             a title number on the contract one transposed digit away from the register's. Two tasks wait: the title
 *             and the contract, each finding with the clause it comes from.
 *   SHOW-002  9 Kirkstall Lane: the ID and AML check came back to refer: a possible PEP match, an address that does
 *             not match, and the passport name against the instruction's.
 *
 * Every step goes through the real engine and its rules (the document readings are given, as the fixture extractor
 * takes them), and nothing is sent. The documents say at the foot that they are made up for the demonstration.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

/** On the command line, the local database's settings (.env.development.local). */
function loadLocalEnv(): void {
  for (const file of ['.env.development.local']) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  }
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const long = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const FOOT = ['', '', 'Demonstration copy made for CONVEYi. The people, the property and the figures are made up.'];

/** As rungs of the demo ladder (dev-demo-ladder.ts): its refs, its client and house, and when each was instructed. */
export interface ShowcaseOptions {
  idRef?: string; packRef?: string; idDaysAgo?: number; packDaysAgo?: number;
  /** The pack's house number on Ashgrove Road (27 by default). */
  packHouse?: number;
  /** Who ran the ID check (ID Verify, a made-up provider, by default). */
  idProvider?: string;
  /** The ID report as the provider's PDF (the demo's: scripts/dev-demo-documents.ts); a typed report otherwise. */
  idReportPdf?: (c: { name: string; passport: string; dob: string; short: string; born: string; addressGiven: string; addressOnProof: string; completed: Date }) => Buffer;
  story?: { client: string; email: string; address: string; price: string; lender: string; seller: string };
  /** The pack's papers as the issuer's PDF (the demo's: scripts/dev-demo-papers.ts renderPaper); a typed page otherwise. */
  renderPaper?: (docType: string, facts: unknown) => { name: string; bytes: Buffer } | null;
}

export async function run(opts: ShowcaseOptions = {}): Promise<void> {
  const PACK = opts.packRef ?? 'SHOW-001', ID = opts.idRef ?? 'SHOW-002';
  const story = opts.story;
  const HOUSE = opts.packHouse ?? 27;
  // The ID check's client: the story's, else the showcase's own.
  const idClient = story ? { name: story.client, email: story.email, address: story.address, price: story.price, passport: 'OLIVIA ROSE BENNETT', full: 'Olivia Rose Bennett', born: '1990', dob: '03/06/1990', short: 'Olivia Bennett', first: 'Olivia' }
    : { name: 'Jon Price', email: 'jon.price@demo.test', address: '9 Kirkstall Lane, Leeds LS5 3BE', price: '£410,000', passport: 'JONATHAN EDWARD PRICE', full: 'Jonathan Edward Price', born: '1979', dob: '14/02/1979', short: 'Jonathan Price', first: 'Jon' };
  const { isDemoDatabase } = await import('../lib/server/local-demo');
  if (!isDemoDatabase()) throw new Error('dev-showcase only runs against a demo database: local, or the hosted demo one.');
  const { query, queryOne, runAsSystem, pool } = await import('../lib/server/db');
  const { EngineService } = await import('../lib/server/engine/service');
  const { PgEventStore } = await import('../lib/server/engine/store');
  const { PgDocumentRepository } = await import('../lib/server/engine/pg-documents');
  const { FixtureExtractor, TemplateSummariser, TemplateReportDrafter, MockSearchProvider, MockIdCheckProvider, MockClientComms, MockChaser, MockProofOfFundsForms, MockFileShares, MockSigning } = await import('../lib/server/engine/mocks');
  const { DeterministicNoteReader } = await import('../lib/server/engine/notes');
  const { textPdf } = await import('../lib/server/engine/text-pdf');
  const { runCrossChecks } = await import('../lib/server/engine/crosscheck-run');

  const tenant = await queryOne<{ id: string; name: string }>(`select id, name from tenant where name = 'Anwyll & Co (Demo)'`);
  if (!tenant) throw new Error('No demo firm: run scripts/dev-db.sh first.');
  const T = tenant.id;
  if (await queryOne(`select 1 from matter where tenant_id = $1 and matter_ref = $2`, [T, PACK])) { console.log('The showcase cases are already there.'); return; }
  const admin = (await queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and role = 'ADMIN' order by created_at limit 1`, [T]))!.id;

  // Nothing leaves the building: the engine with the fixture extractor and every sender mocked, as stage-cases.ts wires it.
  let clock = new Date();
  const svc = new EngineService(new PgEventStore(), {
    documents: new PgDocumentRepository(), extractor: new FixtureExtractor(), summariser: new TemplateSummariser(), reportDrafter: new TemplateReportDrafter(),
    noteExtractor: new DeterministicNoteReader(), searchProvider: new MockSearchProvider(), idCheckProvider: new MockIdCheckProvider(), clientComms: new MockClientComms(),
    chaser: new MockChaser(), pofForms: new MockProofOfFundsForms(), fileShares: new MockFileShares(), signing: new MockSigning(),
    now: () => clock, newId: () => crypto.randomUUID(), log: () => {},
  });

  /** A document on the case as the reading would leave it: the PDF a person opens, and what was read from it. */
  const file = async (matterId: string, fileName: string, docType: string, lines: string[], facts: unknown, register: Array<{ role: string; key: string; value: string; page: number; quote?: string }> = [], drawn?: Buffer | null) => {
    const paper = drawn ? null : opts.renderPaper?.(docType === 'TITLE_REGISTER' ? 'TITLE' : docType, facts) ?? null;
    if (paper) fileName = `${paper.name}.pdf`;
    const bytes = drawn ?? paper?.bytes ?? textPdf([...lines, ...FOOT], { title: fileName, linesPerPage: 46 });
    const d = (await runAsSystem(() => queryOne<{ id: string }>(
      `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, hash_sha256, doc_type, extracted_facts, extraction_confidence, created_by, created_at)
       values ($1,$2,'EMAIL_ATTACHMENT',$3,$4,'application/pdf',$5,$6,$7,$8::jsonb,0.96,$9,$10) returning id`,
      [T, matterId, `showcase://${matterId}/${crypto.randomUUID()}`, fileName, bytes.length, crypto.createHash('sha256').update(bytes).digest('hex'), docType, JSON.stringify(facts), admin, clock.toISOString()]
    )))!.id;
    await runAsSystem(() => query(`insert into document_blob (document_id, tenant_id, bytes) values ($1,$2,$3)`, [d, T, bytes]));
    for (const f of register) {
      await runAsSystem(() => query(`insert into document_fact (document_id, tenant_id, matter_id, role, key, value, page, quote, confidence, extractor) values ($1,$2,$3,$4,$5,$6,$7,$8,0.96,'showcase')`, [d, T, matterId, f.role, f.key, f.value, f.page, f.quote ?? null]));
    }
    return d;
  };
  /** What the engine proposed along the way (updates, acknowledgements, a search order), approved as a firm would, so the reviews stand out. */
  const settle = async (matterId: string) => {
    for (let round = 0; round < 4; round++) {
      const s = await svc.getState(T, matterId);
      const open = Object.values(s.decisions).filter((x) => x.status === 'pending' && (x.kind === 'proposal' || x.kind === 'auto_clear'));
      if (!open.length) return;
      for (const d of open) {
        await svc.openDecisionSource(T, matterId, d.eventId, admin).catch(() => null);
        await svc.resolveDecision(T, matterId, d.eventId, admin, 'approve', 'Approved').catch(() => null);
      }
    }
  };
  const approve = async (matterId: string, kinds: string[]) => {
    const s = await svc.getState(T, matterId);
    for (const d of Object.values(s.decisions).filter((x) => x.status === 'pending' && kinds.includes(x.kind))) {
      await svc.openDecisionSource(T, matterId, d.eventId, admin);
      await svc.resolveDecision(T, matterId, d.eventId, admin, 'approve', 'Read and accepted');
    }
  };

  // ───────────────── SHOW-001: the contract pack ─────────────────
  const now = Date.now();
  const offerExpiry = iso(now + 40 * DAY);
  const contractCompletion = iso(now + 56 * DAY);
  const m1 = (await queryOne<{ id: string }>(
    `insert into matter (tenant_id, matter_ref, property_address, buyer_names, seller_names, created_by, assigned_to, transaction_type, purchase_price, lender, track, exchange_target_date, completion_target_date, created_at)
     values ($1, $5, '${HOUSE} Ashgrove Road, Leeds LS6 2QE', $2, $3, $4, $4, 'freehold_purchase', '£385,000', 'Northgate Building Society', 'PURCHASE', current_date + 21, current_date + 35, now() - make_interval(days => $6)) returning id`,
    [T, ['Olivia Bennett'], ['Margaret Anne Hollis'], admin, PACK, opts.packDaysAgo ?? 26]
  ))!.id;
  await query(`insert into matter_contact (tenant_id, matter_id, email, name, role) values ($1, $2, $3, 'Olivia Bennett', 'CLIENT')`, [T, m1, story?.email ?? 'olivia.bennett@demo.test']);
  // Instructed, ID done, searches back and accepted: through the same staging as the rest of the book.
  const host = new URL(process.env.DATABASE_URL!).hostname;
  await (await import('./stage-cases')).stageCases(['--tenant', tenant.name, '--confirm-host', host, '--plan', 'searches_done']);

  clock = new Date(now - 4 * DAY);
  const offer = await file(m1, 'Mortgage offer - Northgate Building Society.pdf', 'MORTGAGE_OFFER', [
    'NORTHGATE BUILDING SOCIETY', 'OFFER OF LOAN', '',
    `Date of offer: ${long(iso(now - 5 * DAY))}`, 'Applicant: Olivia Bennett', `Property: ${HOUSE} Ashgrove Road, Leeds LS6 2QE`, '',
    'Purchase price:            GBP 385,000', 'Amount of loan:            GBP 250,000', 'Term:                      30 years', '',
    `This offer is valid until ${long(offerExpiry)}. Funds will not be released after that date.`, '',
    'SPECIAL CONDITIONS', '1. Buildings insurance must be in place from completion with the Society\'s interest noted.', '2. The property must be occupied by the applicant as her main residence.',
  ], { lender: 'Northgate Building Society', borrowerNames: ['Olivia Bennett'], propertyAddress: `${HOUSE} Ashgrove Road, Leeds LS6 2QE`, purchasePricePennies: 38_500_000, amountPennies: 25_000_000, expiryDate: offerExpiry, conditions: [{ code: 'SC1', text: 'Buildings insurance from completion with the Society\'s interest noted', standard: true }, { code: 'SC2', text: 'Owner-occupation as main residence', standard: true }], confidence: 0.97 },
  [{ role: 'mortgage_offer', key: 'offer.lender', value: 'Northgate Building Society', page: 1 }, { role: 'mortgage_offer', key: 'offer.borrower.0', value: 'Olivia Bennett', page: 1 }, { role: 'mortgage_offer', key: 'offer.address', value: `${HOUSE} Ashgrove Road, Leeds LS6 2QE`, page: 1 }, { role: 'mortgage_offer', key: 'offer.price_pennies', value: '38500000', page: 1 }]);
  await svc.mortgageOfferReceived(T, m1, offer);
  await approve(m1, ['mortgage']);

  // The contract pack: the official copies and the draft contract, the same day.
  clock = new Date(now - 2 * 3_600_000);
  const editionDate = iso(now - 3 * DAY);
  const title = await file(m1, 'Official copy of register - WYK812045.pdf', 'TITLE_REGISTER', [
    'HM LAND REGISTRY', 'OFFICIAL COPY OF REGISTER OF TITLE', '', 'Title number WYK812045', `Edition date ${long(editionDate)}`, '',
    'A: Property Register', 'This register describes the land and estate comprised in the title.', 'WEST YORKSHIRE : LEEDS',
    `1. The Freehold land shown edged with red on the plan of the above title filed at the Registry and being ${HOUSE} Ashgrove Road, Leeds (LS6 2QE).`, '',
    'B: Proprietorship Register', 'This register specifies the class of title and identifies the owner.', 'Title absolute',
    '1. (12 June 2003) PROPRIETOR: MARGARET ANNE HOLLIS of Calle del Mar 14, 03590 Altea, Alicante, Spain.',
    '2. (12 June 2003) The price stated to have been paid on 23 May 2003 was GBP 134,500.',
    '3. (12 June 2003) RESTRICTION: No disposition by a sole proprietor of the registered estate (except a trust corporation) under which capital money arises is to be registered unless authorised by an order of the court.',
    '', 'C: Charges Register', 'This register contains any charges and other matters that affect the land.',
    '1. A Conveyance of the land in this title dated 4 March 1931 made between (1) Headingley Estates Limited and (2) Arthur Wray contains covenants details of which are set out in the schedule of restrictive covenants hereto.',
    '', 'Schedule of restrictive covenants', `1. The purchaser shall contribute towards the cost of maintaining the shared driveway to the side of the property, in equal shares with the owner of ${HOUSE + 2} Ashgrove Road.`,
    '2. No trade or business shall be carried on upon the land.', '', 'End of register',
  ], {
    titleNumber: 'WYK812045', tenure: 'freehold', titleClass: 'absolute', editionDate, propertyDescription: `${HOUSE} Ashgrove Road, Leeds (LS6 2QE)`,
    proprietors: ['MARGARET ANNE HOLLIS'], proprietorAddresses: ['Calle del Mar 14, 03590 Altea, Alicante, Spain'], proprietorSince: '2003-06-12', pricePaidPennies: 13_450_000,
    restrictions: [{ code: 'B3', register: 'B', text: 'RESTRICTION: No disposition by a sole proprietor of the registered estate (except a trust corporation) under which capital money arises is to be registered unless authorised by an order of the court.', locator: { page: 1, section: 'B3', quote: 'No disposition by a sole proprietor' } }],
    charges: [],
    covenants: [
      { code: 'C1.1', register: 'C', text: `The purchaser shall contribute towards the cost of maintaining the shared driveway to the side of the property, in equal shares with the owner of ${HOUSE + 2} Ashgrove Road.`, locator: { page: 1, section: 'Schedule 1', quote: 'contribute towards the cost of maintaining the shared driveway' } },
      { code: 'C1.2', register: 'C', text: 'No trade or business shall be carried on upon the land.', locator: { page: 1, section: 'Schedule 2' } },
    ],
    confidence: 0.96,
  }, [
    { role: 'title_register', key: 'title.title_number', value: 'WYK812045', page: 1, quote: 'Title number WYK812045' },
    { role: 'title_register', key: 'title.proprietor.0', value: 'MARGARET ANNE HOLLIS', page: 1 },
    { role: 'title_register', key: 'title.address', value: `${HOUSE} Ashgrove Road, Leeds (LS6 2QE)`, page: 1 },
  ]);
  await svc.titleReceived(T, m1, title);

  const contract = await file(m1, `Draft contract - ${HOUSE} Ashgrove Road.pdf`, 'CONTRACT', [
    'CONTRACT', 'Incorporating the Standard Conditions of Sale (Fifth Edition - 2018 Revision)', '',
    'Agreement date:        ', 'Seller:                Margaret Anne Hollis', 'Buyer:                 Olivia Bennett',
    `Property (freehold):   ${HOUSE} Ashgrove Road, Leeds LS6 2QE`, 'Title number:          WYK812054', 'Specified incumbrances: those in the Charges Register',
    `Completion date:       ${long(contractCompletion)}`, 'Contract rate:         4% above the Bank of England base rate',
    'Purchase price:        GBP 385,000', 'Deposit:               GBP 19,250', 'Contents price:        nil', '',
    'SPECIAL CONDITIONS', '',
    '1. This contract incorporates the Standard Conditions of Sale (Fifth Edition - 2018 Revision).',
    "2. The deposit is to be paid to the Seller's conveyancer, who shall hold it as agent for the Seller.",
    '3. Standard Condition 6.8.2 is varied so that the notice to complete is 5 working days.',
    '4. Standard Condition 7.2 shall not apply to this contract.',
    '5. The Buyer shall indemnify the Seller against all liability arising from any future breach of the covenants referred to in the Charges Register.',
    '6. The Buyer has inspected the Property and buys it in its present state and condition.',
    '7. The Property is sold with vacant possession on completion.', '',
    'Signed: ................................  Seller / Buyer',
  ], {
    sellers: ['Margaret Anne Hollis'], buyers: ['Olivia Bennett'], propertyAddress: `${HOUSE} Ashgrove Road, Leeds LS6 2QE`, titleNumber: 'WYK812054',
    pricePennies: 38_500_000, depositPennies: 1_925_000, depositHolder: "the Seller's conveyancer as agent for the Seller", completionDate: contractCompletion,
    chattelsPricePennies: null, vat: null, incorporatedConditions: 'Standard Conditions of Sale (Fifth Edition - 2018 Revision)', noticeToCompleteDays: 5, fixturesListPresent: false,
    specialConditions: [
      { code: 'SC2', text: "The deposit is to be paid to the Seller's conveyancer, who shall hold it as agent for the Seller.", locator: { page: 1, section: 'Special condition 2' } },
      { code: 'SC3', text: 'Standard Condition 6.8.2 is varied so that the notice to complete is 5 working days.', locator: { page: 1, section: 'Special condition 3' } },
      { code: 'SC4', text: 'Standard Condition 7.2 shall not apply to this contract.', locator: { page: 1, section: 'Special condition 4', quote: 'Standard Condition 7.2 shall not apply' } },
      { code: 'SC5', text: 'The Buyer shall indemnify the Seller against all liability arising from any future breach of the covenants referred to in the Charges Register.', locator: { page: 1, section: 'Special condition 5', quote: 'The Buyer shall indemnify the Seller' } },
      { code: 'SC6', text: 'The Buyer has inspected the Property and buys it in its present state and condition.', locator: { page: 1, section: 'Special condition 6', quote: 'buys it in its present state and condition' } },
    ],
    indemnities: [{ text: 'The Buyer indemnifies the Seller against future breaches of the title covenants (special condition 5).', locator: { page: 1, section: 'Special condition 5' } }],
    flags: [
      { code: 'TITLE_NUMBER', severity: 'high', description: 'The title number on the contract (WYK812054) is not the one on the official copies (WYK812045)', locator: { page: 1, quote: 'Title number:          WYK812054' } },
      { code: 'DEPOSIT', severity: 'medium', description: 'Deposit of £19,250 is 5% of the price, held as agent for the seller (special condition 2)', locator: { page: 1, section: 'Special condition 2' } },
      { code: 'COMPLETION_DATE', severity: 'high', description: `Completion date ${long(contractCompletion)} is after the mortgage offer runs out on ${long(offerExpiry)}`, locator: { page: 1, quote: 'Completion date' } },
      { code: 'NOTICE_TO_COMPLETE', severity: 'medium', description: 'Notice to complete cut to 5 working days (special condition 3)', locator: { page: 1, section: 'Special condition 3' } },
    ],
    signedBy: [], dated: false, confidence: 0.95,
  }, [
    { role: 'contract', key: 'contract.title_number', value: 'WYK812054', page: 1, quote: 'Title number:          WYK812054' },
    { role: 'contract', key: 'contract.seller.0', value: 'Margaret Anne Hollis', page: 1 },
    { role: 'contract', key: 'contract.buyer.0', value: 'Olivia Bennett', page: 1 },
    { role: 'contract', key: 'contract.address', value: `${HOUSE} Ashgrove Road, Leeds LS6 2QE`, page: 1 },
    { role: 'contract', key: 'contract.price_pennies', value: '38500000', page: 1 },
    { role: 'contract', key: 'contract.completion_date', value: contractCompletion, page: 1 },
  ]);
  await runCrossChecks(T, m1).catch((e) => console.error('cross-checks:', (e as Error).message));
  await svc.contractReceived(T, m1, contract);

  // ───────────────── SHOW-002: the ID and AML check ─────────────────
  clock = new Date(now - 9 * DAY);
  const m2 = (await queryOne<{ id: string }>(
    `insert into matter (tenant_id, matter_ref, property_address, buyer_names, created_by, assigned_to, transaction_type, purchase_price, lender, track, created_at)
     values ($1, $4, $5, $2, $3, $3, 'freehold_purchase', $6, 'Northgate Building Society', 'PURCHASE', now() - make_interval(days => $7)) returning id`,
    [T, [idClient.name], admin, ID, idClient.address, idClient.price, opts.idDaysAgo ?? 9]
  ))!.id;
  await query(`insert into matter_contact (tenant_id, matter_id, email, name, role) values ($1, $2, $3, $4, 'CLIENT')`, [T, m2, idClient.email, idClient.name]);
  await runAsSystem(() => svc.run(T, m2, { type: 'enrol', actor: admin, transactionType: 'freehold_purchase', hasLender: true, requiredSearches: ['LLC1', 'CON29', 'DRAINAGE_WATER'], partyNames: [idClient.name], shadowMode: false }));
  await svc.requestIdCheck(T, m2, admin);
  clock = new Date(now - 6 * 3_600_000);
  const idReport = await file(m2, `ID and AML report - ${idClient.name}.pdf`, 'ID_CHECK_REPORT', [
    'IDENTITY AND ANTI-MONEY LAUNDERING CHECK', `Provider: ${opts.idProvider ?? 'ID Verify (demonstration)'}`, `Completed: ${long(iso(now - DAY))}`, '',
    `Subject as instructed:   ${idClient.name}`, `Name on passport:        ${idClient.passport}`, `Date of birth:           ${idClient.dob}`,
    'Document:                UK passport, in date, chip read, no signs of tampering', 'Likeness:                Match (selfie and passport photo)', '',
    'OUTCOME: REFER', '',
    'Address', 'Address given at instruction:  9 Elmete Grove, Leeds LS8 2JN', 'Address on proof of address:   Flat 2, 41 Cardigan Road, Leeds LS6 1DQ (bank statement, October)', 'Result: does not match', '',
    'Screening', 'Sanctions:        No match', 'Adverse media:    No match',
    `PEP:              Possible match. A ${idClient.short}, born ${idClient.born}, served as a councillor on Leeds City Council (2019 to 2023). Same name and year of birth.`,
  ], {
    provider: opts.idProvider ?? 'ID Verify (demonstration)', outcome: 'refer', confidence: 0.96,
    flags: [
      { code: 'PEP_MATCH', severity: 'high', description: `Possible PEP match: ${idClient.short}, born ${idClient.born}, a councillor on Leeds City Council (2019 to 2023)`, locator: { page: 1, quote: 'Possible match' } },
      { code: 'ADDRESS_MISMATCH', severity: 'medium', description: 'The proof of address (Flat 2, 41 Cardigan Road, Leeds LS6 1DQ) is not the address given at instruction (9 Elmete Grove, Leeds LS8 2JN)', locator: { page: 1, section: 'Address' } },
    ],
  }, [{ role: 'id_check', key: 'id.subject.0', value: idClient.full, page: 1 }], opts.idReportPdf?.({ name: idClient.name, passport: idClient.passport, dob: idClient.dob, short: idClient.short, born: idClient.born, addressGiven: '9 Elmete Grove, Leeds LS8 2JN', addressOnProof: 'Flat 2, 41 Cardigan Road, Leeds LS6 1DQ', completed: new Date(now - DAY) }) ?? null);
  await svc.idCheckResultReceived(T, m2, idReport);
  await runCrossChecks(T, m2).catch(() => {});

  await settle(m1);
  await settle(m2);
  const s1 = await svc.getState(T, m1);
  const s2 = await svc.getState(T, m2);
  const pending = (s: typeof s1) => Object.values(s.decisions).filter((d) => d.status === 'pending').map((d) => d.kind).join(', ');
  const issues = (s: typeof s1) => Object.values(s.issues).filter((i) => i.status === 'open').map((i) => `    - ${i.title}`).join('\n');
  console.log(`Showcase: ${PACK} ${HOUSE} Ashgrove Road (${s1.stage}; waiting: ${pending(s1)})\n${issues(s1)}`);
  console.log(`Showcase: ${ID} ${idClient.address} (${s2.stage}; waiting: ${pending(s2)})`);
}

if (/dev\-showcase\.ts$/.test(process.argv[1] ?? '')) {
  loadLocalEnv();
  run().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
