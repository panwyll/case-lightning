/**
 * Papers the firm draws up from the case (docs/spec/tasks.md, "Papers drawn up from the case"): the SDLT return, the
 * registration application, the final bill and the draft contract. Every answer the case holds is filled in; what it does not
 * hold is a field left to complete, and the paper is not made with a required one blank. Pure: the case and its people
 * in, the fields out; the finished fields in, the lines of the document out.
 *
 * SDLT1 question numbers and codes: HMRC's guide to the paper return (20 February 2026). AP1 panels: HM Land Registry's guidance
 * on completing AP1 (23 November 2026). Nothing here is sent to HMRC or HM Land Registry: the firm files through its
 * own account (its SDLT software, the portal or InfoTrack), and these are the answers to enter there.
 */
import { chargeeOf, isFinancialCharge } from './charges';
import { chargeableConsideration, type SdltFacts } from './sdlt-facts';
import { computeSdlt } from './sdlt';
import { deedJob } from './deed-jobs';
import { registryFee } from './land-registry-fee';
import { isUnregistered, type MatterState, type TitleFacts } from './types';

export const CASE_PAPERS = ['sdlt_return', 'ap1', 'final_bill', 'sale_contract'] as const;
export type CasePaper = (typeof CASE_PAPERS)[number];

export interface PaperField {
  key: string; label: string; value: string;
  kind: 'text' | 'long' | 'money' | 'date' | 'choice';
  required: boolean;
  options?: Array<[string, string]>;
  /** The question or panel it answers on the official form. */
  ref?: string;
}
export interface PaperDraft { paper: CasePaper; title: string; submit: string; groups: Array<{ label: string; fields: PaperField[] }>; /** What to settle before it goes. */ checks: string[] }

/** What the case's own records say beyond its state. */
export interface PaperFacts {
  property: string | null; postcode?: string | null; reference: string | null;
  buyers: string[]; sellers: string[];
  firm: { name: string; address: string | null; phone: string | null; email: string | null; vatNumber?: string | null };
  other: { name: string | null; address: string | null; email: string | null };
  lender: string | null;
  /** From the identity documents read, and the client's own answers. */
  born: Record<string, string>; niNumber: string | null;
  /** Papers on the case, by what they are. */
  held: Array<{ docType: string | null; fileName: string | null }>;
  /** What was entered when this paper was last drawn up. */
  previous: { values: Record<string, string>; filled: Record<string, string> } | null;
}

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');
const long = (iso: string): string => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const pounds = (p: number | null | undefined): string => (p == null ? '' : (p / 100).toFixed(2));
export const penniesOf = (v: string | undefined): number | null => { const x = (v ?? '').replace(/[£,\s]/g, ''); return x === '' || !/^\d+(\.\d{1,2})?$/.test(x) ? null : Math.round(Number(x) * 100); };
const gbp = (v: string): string => { const p = penniesOf(v); return p == null ? v : `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const YN: Array<[string, string]> = [['Yes', 'Yes'], ['No', 'No']];
const f = (key: string, label: string, value: string | null | undefined, x: Partial<PaperField> = {}): PaperField => ({ key, label, value: value ?? '', kind: 'text', required: true, ...x });
const title = (s: MatterState): TitleFacts | null => s.title.facts as TitleFacts | null;
const split = (full: string): { first: string; last: string } => { const p = full.replace(/^(mr|mrs|ms|miss|mx|dr|prof)\.?\s+/i, '').trim().split(/\s+/); return p.length < 2 ? { first: '', last: p[0] ?? '' } : { first: p.slice(0, -1).join(' '), last: p[p.length - 1] }; };
const isCompany = (n: string) => /\b(ltd|limited|llp|plc|cic)\b\.?$/i.test(n.trim());

export function preparePaper(paper: CasePaper, s: MatterState, x: PaperFacts, now = new Date()): PaperDraft {
  const d = paper === 'sdlt_return' ? sdltReturn(s, x) : paper === 'ap1' ? ap1(s, x) : paper === 'final_bill' ? finalBill(s, x, now) : saleContract(s, x);
  // What a person changed last time stands, unless the case's own answer has moved since.
  if (x.previous) for (const g of d.groups) for (const q of g.fields) { const was = x.previous.values[q.key]; if (was != null && was !== x.previous.filled[q.key] && q.value === (x.previous.filled[q.key] ?? '')) q.value = was; }
  return d;
}

// ───────────────────────────── SDLT return ─────────────────────────────

const PROPERTY: Array<[string, string]> = [['01', '01 Residential'], ['02', '02 Mixed Use'], ['03', '03 Non-Residential'], ['04', '04 Residential, Additional Property']];
const TRANSACTION: Array<[string, string]> = [['F', 'F Conveyance Or Transfer'], ['L', 'L Grant Of Lease'], ['A', 'A Other, Involving A Lease'], ['O', 'O Other']];
const INTEREST: Array<[string, string]> = [['FP', 'FP Freehold, Vacant Possession'], ['FT', 'FT Freehold, Subject To A Tenancy'], ['FG', 'FG Freehold, Subject To Ground Rent Leases'], ['LG', 'LG Long Lease At Ground Rent, Vacant Possession'], ['LP', 'LP Lease, Vacant Possession'], ['LT', 'LT Lease, Subject To A Tenancy'], ['OT', 'OT Other']];

function sdltReturn(s: MatterState, x: PaperFacts): PaperDraft {
  const basis = { ...(s.sdltBasis ?? { firstTimeBuyer: false, additionalProperty: false, nonUkResident: false }), company: s.shapes?.includes('company_buyer') ?? false };
  const consideration = chargeableConsideration(s) ?? s.purchasePricePennies ?? null;
  const tax = consideration == null ? null : computeSdlt(consideration, { ...basis, effectiveDate: s.completion.confirmedAt ?? null });
  const t = title(s), lease = t?.tenure === 'leasehold';
  const buyers = (s.partyNames?.length ? s.partyNames : x.buyers), sellers = t?.proprietors?.length ? t.proprietors : x.sellers;
  const person = (who: string, n: string | undefined, from: number, address: string | null | undefined, req: boolean): PaperField[] => {
    const company = !!n && isCompany(n), p = n && !company ? split(n) : { first: '', last: n ?? '' };
    return [f(`${who}_surname`, `${label(who)} Surname Or Company`, p.last, { ref: `Q${from + 1}`, required: req }), f(`${who}_first`, `${label(who)} First Names`, p.first, { ref: `Q${from + 2}`, required: req && !company }), ...(address === undefined ? [] : [f(`${who}_address`, `${label(who)} Address`, address, { ref: `Q${from + 3}`, required: req })])];
  };
  const first = buyers[0];
  const wales = !!basis.wales, company = !!first && isCompany(first);
  const relief = basis.firstTimeBuyer && tax?.scheme === "first-time buyers' relief";
  const checks: string[] = [];
  if (wales) checks.push('The land is in Wales: this is a Land Transaction Tax return to the Welsh Revenue Authority, whose questions are its own. Use these answers for it.');
  if (!s.sdltBasis) checks.push('The client has not answered the tax questions. The tax is worked out at the standard rates.');
  if (sellers.length > 2 || buyers.length > 2) checks.push('More than two sellers or buyers: the others go on the SDLT2 supplementary form.');
  if (basis.mixedUse || basis.sixOrMore) checks.push('Mixed-use or non-residential: the SDLT4 supplementary form is needed too.');
  if (basis.company || company) checks.push('A company or other body: answer question 51 (tax reference) in place of question 49.');
  return {
    paper: 'sdlt_return', title: wales ? 'LTT Return' : 'SDLT Return', submit: wales ? 'Prepare LTT Return' : 'Prepare SDLT Return', checks,
    groups: [
      { label: 'About The Transaction', fields: [
        f('q1', 'Type Of Property', basis.sixOrMore ? '03' : basis.mixedUse ? '02' : basis.additionalProperty || basis.company ? '04' : '01', { kind: 'choice', options: PROPERTY, ref: 'Q1' }),
        f('q2', 'Description Of Transaction', (s.sdltFacts as SdltFacts | null)?.newLeaseTermYears ? 'L' : 'F', { kind: 'choice', options: TRANSACTION, ref: 'Q2' }),
        f('q3', 'Interest Transferred', lease ? 'LG' : 'FP', { kind: 'choice', options: INTEREST, ref: 'Q3' }),
        f('q4', 'Effective Date', day(s.completion.confirmedAt ?? s.exchange.completionDate), { kind: 'date', ref: 'Q4' }),
        f('q5', 'Restrictions Or Covenants Affecting Value', 'No', { kind: 'choice', options: YN, ref: 'Q5' }),
        f('q6', 'Date Of Contract', day(s.exchange.exchangedAt), { kind: 'date', ref: 'Q6', required: !!s.exchange.exchangedAt }),
        f('q7', 'Land Exchanged Or Part-Exchanged', (s.sdltFacts as SdltFacts | null)?.partExchangePennies ? 'Yes' : 'No', { kind: 'choice', options: YN, ref: 'Q7' }),
        f('q8', 'Under An Earlier Option Agreement', 'No', { kind: 'choice', options: YN, ref: 'Q8' }),
      ] },
      { label: 'Tax', fields: [
        f('q9', 'Relief Claimed', relief ? '32' : '', { ref: 'Q9', required: false, kind: 'choice', options: [['', 'None'], ['32', "32 First-Time Buyers' Relief"], ['20', '20 Charities Relief'], ['12', '12 Group Relief'], ['other', 'Other, Entered On The Return']] }),
        f('q10', 'Total Consideration', pounds(consideration), { kind: 'money', ref: 'Q10' }),
        f('q12', 'Form Of Consideration', s.transactionType === 'transfer_of_equity' ? '31' : '30', { kind: 'choice', ref: 'Q12', options: [['30', '30 Cash'], ['31', '31 Debt'], ['37', '37 Other Land'], ['34', '34 Other']] }),
        f('q13', 'Linked Transactions, Total', basis.linkedConsiderationPennies ? pounds((consideration ?? 0) + basis.linkedConsiderationPennies) : '', { kind: 'money', ref: 'Q13', required: false }),
        f('q14', 'Tax Due', pounds(tax?.totalPennies), { kind: 'money', ref: 'Q14' }),
        f('q15', 'Tax Paid With The Return', pounds(tax?.totalPennies), { kind: 'money', ref: 'Q15' }),
      ] },
      { label: 'The Land', fields: [
        f('q26', 'Number Of Properties', '1', { ref: 'Q26' }), f('q28', 'Address', x.property, { ref: 'Q28' }), f('q29', 'Local Authority Number', '', { ref: 'Q29' }),
        f('q30', 'Title Number', t?.titleNumber && t.titleNumber !== 'UNKNOWN' ? t.titleNumber : '', { ref: 'Q30', required: !isUnregistered(s) }),
      ] },
      { label: 'Seller', fields: [
        f('q34', 'Number Of Sellers', String(sellers.length || ''), { ref: 'Q34' }), ...person('seller1', sellers[0], 35, t?.proprietorAddresses?.[0] ?? '', true),
        f('q39', "Seller's Solicitor", x.other.name, { ref: 'Q39', required: false }), f('q40', "Seller's Solicitor Address", x.other.address, { ref: 'Q40', required: false }),
        ...(sellers[1] ? person('seller2', sellers[1], 45, undefined, true) : []),
      ] },
      { label: 'Buyer', fields: [
        ...(company ? [f('q51', 'Company Tax Reference', '', { ref: 'Q51' })] : [f('q49', 'National Insurance Number, First Buyer', x.niNumber, { ref: 'Q49' }), f('q49b', 'Date Of Birth, First Buyer', first ? x.born[first] ?? '' : '', { kind: 'date', ref: 'Q49' })]),
        f('q52', 'Number Of Buyers', String(buyers.length || ''), { ref: 'Q52' }), f('q52b', 'Any Buyer Not UK Resident', basis.nonUkResident ? 'Yes' : 'No', { kind: 'choice', options: YN, ref: 'Q52' }),
        ...person('buyer1', first, 53, x.property, true),
        f('q57', 'First Buyer Acting As Trustee', 'No', { kind: 'choice', options: YN, ref: 'Q57' }), f('q59', 'Buyer And Seller Connected', (s.sdltFacts as SdltFacts | null)?.connectedMarketValuePennies ? 'Yes' : 'No', { kind: 'choice', options: YN, ref: 'Q59' }),
        ...(buyers[1] ? person('buyer2', buyers[1], 67, undefined, true) : []),
      ] },
      { label: 'Agent', fields: [f('q62', 'Agent', x.firm.name, { ref: 'Q62' }), f('q63', 'Agent Address', x.firm.address, { ref: 'Q63', required: false }), f('q65', 'Agent Reference', x.reference, { ref: 'Q65', required: false }), f('q66', 'Agent Telephone', x.firm.phone, { ref: 'Q66', required: false })] },
    ],
  };
}
const label = (who: string): string => ({ seller1: 'First Seller', seller2: 'Second Seller', buyer1: 'First Buyer', buyer2: 'Second Buyer' }[who] ?? who);

// ───────────────────────────── AP1 ─────────────────────────────

function ap1(s: MatterState, x: PaperFacts): PaperDraft {
  const t = title(s), job = deedJob(s.deedJob), buying = /_purchase$/.test(s.transactionType ?? '') || s.transactionType === 'transfer_of_equity';
  const clients = s.partyNames?.length ? s.partyNames : x.buyers, form = isUnregistered(s) || s.deedJob === 'first_registration' ? 'FR1' : 'AP1';
  const held = (...types: RegExp[]) => x.held.some((d) => types.some((r) => r.test(d.docType ?? '') || r.test(d.fileName ?? '')));
  const discharges = (t?.charges ?? []).filter((c) => isFinancialCharge(c.text)).map((c) => chargeeOf(c.text));
  const fee = registryFee(s, s.purchasePricePennies ?? null);
  const price = s.purchasePricePennies ?? s.considerationPennies ?? null;
  const applications = [buying && discharges.length ? 'Discharge' : null, buying ? 'Transfer' : job ? job.word.replace(/^./, (c) => c.toUpperCase()) : null, s.hasLender ? 'Charge' : null].filter(Boolean) as string[];
  const documents = [
    buying ? 'Certified copy transfer (TR1)' : null,
    s.postCompletion.sdltSubmittedAt ? (s.sdltBasis?.wales ? 'LTT certificate (WRA5)' : 'SDLT certificate (SDLT5)') : null,
    s.hasLender ? `Certified copy mortgage deed${x.lender ? ` (${x.lender})` : ''}` : null,
    buying && discharges.length ? (held(/DS1|DISCHARGE/i) ? 'Form of discharge (DS1)' : null) : null,
    held(/certificate of compliance|RX1/i) ? 'Certificate of compliance with the restriction' : null,
    held(/NOTICE_OF_ASSIGNMENT_RECEIPT/i) ? 'Receipted notice of assignment' : null,
    held(/^LPA|power of attorney/i) ? 'Certified copy power of attorney' : null,
    held(/probate/i) ? 'Certified copy grant of probate' : null,
  ].filter(Boolean) as string[];
  const checks: string[] = [];
  if (buying && !s.deeds.transferDatedAt) checks.push('The dated transfer is not on the case yet.');
  if (buying && !s.postCompletion.sdltSubmittedAt && !s.sdltNotRequiredAt) checks.push('No SDLT certificate is held: the application is rejected without one, or a reason why none is due.');
  if (buying && discharges.length && !held(/DS1|DISCHARGE/i)) checks.push(`The discharge from ${discharges.join(' and ')} is not on the case. Where the lender sends it to HM Land Registry electronically, say so on the application.`);
  if ((t?.restrictions ?? []).length) checks.push('The register has a restriction. Lodge what it asks for.');
  if (s.preCompletion.prioritySearchExpiresAt) checks.push(`Priority ends on ${long(s.preCompletion.prioritySearchExpiresAt)}.`);
  const equity = clients.length > 1 && s.clientDecisions.ownership_basis?.decision && s.clientDecisions.ownership_basis.decision !== 'joint_tenants';
  if (equity) checks.push('Tenants in common: HM Land Registry enters a Form A restriction from the trust panel of the transfer.');
  return {
    paper: 'ap1', title: `${form} Application`, submit: `Prepare ${form}`, checks,
    groups: [
      { label: 'The Application', fields: [
        f('p1', 'Local Authority', '', { ref: 'Panel 1' }), f('p2', 'Title Number', t?.titleNumber && t.titleNumber !== 'UNKNOWN' ? t.titleNumber : '', { ref: 'Panel 2', required: form === 'AP1' }),
        f('p3', 'Affects', /part/i.test(s.deedJob ?? '') ? 'Part' : 'Whole', { kind: 'choice', options: [['Whole', 'The Whole Of The Title'], ['Part', 'Part Of The Title']], ref: 'Panel 3' }),
        f('p4', 'Applications In Priority Order', applications.join('\n'), { kind: 'long', ref: 'Panel 4' }), f('p4v', 'Value', pounds(price), { kind: 'money', ref: 'Panel 4', required: false }), f('p4f', 'Fee', pounds(fee?.pennies), { kind: 'money', ref: 'Panel 4' }),
        f('p5', 'Documents Lodged', documents.join('\n'), { kind: 'long', ref: 'Panel 5' }),
      ] },
      { label: 'The Parties', fields: [
        f('p6', 'Applicant', [...clients, ...(s.hasLender && x.lender ? [x.lender] : [])].join('\n'), { kind: 'long', ref: 'Panel 6' }),
        f('p7', 'Lodged By', [x.firm.name, x.firm.address, x.firm.email, x.firm.phone].filter(Boolean).join('\n'), { kind: 'long', ref: 'Panel 7' }), f('p7r', 'Our Reference', x.reference, { ref: 'Panel 7', required: false }),
        f('p9', 'Address For Service', x.property, { kind: 'long', ref: 'Panel 9' }),
        ...(s.hasLender ? [f('p10', "New Lender's Name And Address", x.lender, { kind: 'long', ref: 'Panel 10' })] : []),
        f('p11', 'Overriding Interests To Disclose', 'None', { kind: 'long', ref: 'Panel 11' }),
      ] },
      { label: 'Confirmation Of Identity', fields: [
        f('id_ours', 'Our Clients, Acted For By Us', clients.join('\n'), { kind: 'long', ref: 'Panels 12 To 14' }),
        ...(buying ? [f('id_other', 'Other Party', (t?.proprietors?.length ? t.proprietors : x.sellers).join('\n'), { kind: 'long', ref: 'Panels 12 To 14' }), f('id_conv', 'Their Conveyancer, Name And Address', [x.other.name, x.other.address].filter(Boolean).join('\n'), { kind: 'long', ref: 'Panels 12 To 14' })] : []),
        ...(s.hasLender ? [f('id_lender', "New Lender's Conveyancer", x.firm.name, { ref: 'Panels 12 To 14' })] : []),
      ] },
    ],
  };
}

// ───────────────────────────── Final bill ─────────────────────────────

const OURS = /^(less )?our fees/i, PAID_OUT = /disbursement|search|land registry|bank|telegraphic|chaps|indemnity|management pack|lpe1|id check/i, NOT_OURS = /reservation fee|deducted from the advance|stamp duty|land transaction/i;
/** What a bill is made of, from its fields. Fees carry VAT; each thing paid out is as entered. */
export function billTotals(v: Record<string, string>): { feesPennies: number; vatPennies: number; paidOutPennies: number; totalPennies: number; receivedPennies: number; balancePennies: number } {
  const sum = (prefix: string) => Object.entries(v).filter(([k]) => k.startsWith(prefix)).reduce((a, [, x]) => a + (penniesOf(x) ?? 0), 0);
  const fees = sum('fee_'), vat = penniesOf(v.vat) ?? 0, out = sum('out_'), got = penniesOf(v.received) ?? 0;
  return { feesPennies: fees, vatPennies: vat, paidOutPennies: out, totalPennies: fees + vat + out, receivedPennies: got, balancePennies: fees + vat + out - got };
}
function finalBill(s: MatterState, x: PaperFacts, now: Date): PaperDraft {
  const lines = (s.money.statementLines ?? []).filter((l) => l.pennies && !NOT_OURS.test(l.label));
  const clean = (l: string) => l.replace(/^Less /, '').replace(/\s*\(.*$/, '').replace(/^./, (c) => c.toUpperCase());
  // The statement's fee has VAT in it: what the client was told they would pay stays what they pay.
  const gross = lines.filter((l) => OURS.test(l.label)).reduce((a, l) => a + l.pennies!, 0);
  const net = Math.round(gross / 1.2), out = lines.filter((l) => !OURS.test(l.label) && PAID_OUT.test(l.label));
  const settled = gross + out.reduce((a, l) => a + l.pennies!, 0);
  const clients = s.partyNames?.length ? s.partyNames : x.buyers.length ? x.buyers : x.sellers;
  const what = /_sale$/.test(s.transactionType ?? '') ? 'the sale of' : /_purchase$/.test(s.transactionType ?? '') ? 'the purchase of' : s.transactionType === 'remortgage' ? 'the remortgage of' : 'work on';
  const checks = [
    lines.length ? 'The fee is the completion statement figure, with its VAT taken out. Change it if that figure was before VAT.' : 'No completion statement on the case: enter the fees and what was paid out.',
    ...(x.firm.vatNumber ? [] : ['The VAT registration number is not on the firm\'s details. Enter it here.']),
  ];
  return {
    paper: 'final_bill', title: 'Final Bill', submit: 'Send Final Bill', checks,
    groups: [
      { label: 'Bill', fields: [f('number', 'Invoice Number', x.reference ? `${x.reference}-1` : ''), f('date', 'Date', now.toISOString().slice(0, 10), { kind: 'date' }), f('to', 'To', clients.join(' and ')), f('work', 'Work Done', `Our charges for acting in ${what} ${x.property ?? 'the property'}`, { kind: 'long' }), f('vat_no', 'VAT Registration Number', x.firm.vatNumber)] },
      { label: 'Our Charges', fields: [f('fee_legal', 'Legal Fees, Before VAT', gross ? pounds(net) : '', { kind: 'money' }), f('vat', 'VAT', gross ? pounds(gross - net) : '', { kind: 'money' })] },
      { label: 'Paid For You', fields: [...out.map((l, i) => f(`out_${i}`, clean(l.label), pounds(l.pennies), { kind: 'money' })), ...Array.from({ length: Math.max(1, 3 - out.length) }, (_, i) => f(`out_x${i}`, `Other Payment${i ? ` ${i + 1}` : ''}`, '', { kind: 'money', required: false }))] },
      { label: 'Account', fields: [f('received', 'Already Paid Or Taken On Completion', settled ? pounds(settled) : '', { kind: 'money' }), f('left', 'Balance Left On Client Account To Send Back', '', { kind: 'money', required: false })] },
    ],
  };
}

// ───────────────────────────── Draft contract ─────────────────────────────

/** Sold with someone living there under a tenancy, as recorded on the case. */
const tenanted = (s: MatterState): boolean => Object.values(s.issues).some((i) => i.title.startsWith('Tenant in occupation'));
function saleContract(s: MatterState, x: PaperFacts): PaperDraft {
  const t = title(s), lease = t?.tenure === 'leasehold', price = s.purchasePricePennies ?? null;
  const burdens = [...(t?.covenants ?? []), ...(t?.notices ?? []), ...(t?.propertyEntries ?? [])].map((e) => e.text.trim()).filter(Boolean);
  const checks: string[] = [];
  if (!t) checks.push('The official copies are not read yet: the title number and what the property is sold subject to are blank.');
  for (const c of (t?.charges ?? []).filter((c) => isFinancialCharge(c.text))) checks.push(`The charge to ${chargeeOf(c.text)} is paid off on completion, so it is not one the buyer takes subject to.`);
  if (tenanted(s)) checks.push('The property is sold with a tenancy: name it in the special conditions.');
  return {
    paper: 'sale_contract', title: 'Draft Contract', submit: 'Prepare Draft Contract', checks,
    groups: [
      { label: 'Particulars', fields: [
        f('seller', 'Seller', (t?.proprietors?.length ? t.proprietors : s.partyNames?.length ? s.partyNames : x.sellers).join(' and ')), f('seller_address', "Seller's Address", t?.proprietorAddresses?.[0] ?? x.property, { kind: 'long' }),
        f('buyer', 'Buyer', x.buyers.join(' and ')), f('buyer_address', "Buyer's Address", '', { kind: 'long', required: false }),
        f('property', 'Property', x.property), f('tenure', 'Tenure', lease ? 'Leasehold' : 'Freehold', { kind: 'choice', options: [['Freehold', 'Freehold'], ['Leasehold', 'Leasehold']] }),
        f('title_number', 'Title Number', t?.titleNumber && t.titleNumber !== 'UNKNOWN' ? t.titleNumber : '', { required: !isUnregistered(s) }),
        f('guarantee', 'Title Guarantee', s.shapes?.some((k) => /probate|executor|repossession|attorney/.test(k)) ? 'Limited' : 'Full', { kind: 'choice', options: [['Full', 'Full Title Guarantee'], ['Limited', 'Limited Title Guarantee'], ['None', 'No Title Guarantee']] }),
        f('incumbrances', 'Sold Subject To', burdens.join('\n'), { kind: 'long', required: false }),
      ] },
      { label: 'Money And Dates', fields: [
        f('price', 'Price', pounds(price), { kind: 'money' }), f('deposit', 'Deposit', pounds(price == null ? null : Math.round(price / 10)), { kind: 'money' }), f('contents', 'Contents Price', '', { kind: 'money', required: false }),
        f('rate', 'Contract Rate', "The Law Society's interest rate from time to time in force"), f('completion', 'Completion Date', '', { kind: 'date', required: false }),
      ] },
      { label: 'Special Conditions', fields: [
        f('possession', 'Possession', tenanted(s) ? 'Tenancy' : 'Vacant', { kind: 'choice', options: [['Vacant', 'Vacant Possession On Completion'], ['Tenancy', 'Subject To The Tenancy Below']] }),
        f('occupiers', 'Adult Occupiers Who Must Sign', '', { required: false }), f('special', 'Further Special Conditions', '', { kind: 'long', required: false }),
      ] },
    ],
  };
}

// ───────────────────────────── the document ─────────────────────────────

/** What the case itself filled in, kept with the paper so a later draft knows which answers a person changed. */
export const filledIn = (d: PaperDraft): Record<string, string> => Object.fromEntries(d.groups.flatMap((g) => g.fields).map((q) => [q.key, q.value]));

/** The required fields still blank, or a figure or date that cannot be read, by label. */
export function paperGaps(d: PaperDraft, v: Record<string, string>): string[] {
  return d.groups.flatMap((g) => g.fields).filter((q) => { const x = (v[q.key] ?? '').trim(); if (!x) return q.required; return q.kind === 'money' ? penniesOf(x) == null : q.kind === 'date' ? !/^\d{4}-\d{2}-\d{2}$/.test(x) : false; }).map((q) => q.label);
}

const shown = (q: PaperField, v: string): string => (!v ? '' : q.kind === 'money' ? gbp(v) : q.kind === 'date' ? long(v) : q.kind === 'choice' ? q.options?.find(([k]) => k === v)?.[1] ?? v : v);

export function paperLines(d: PaperDraft, v: Record<string, string>, x: Pick<PaperFacts, 'property' | 'reference' | 'firm'>): string[] {
  if (d.paper === 'final_bill') return billLines(d, v, x);
  if (d.paper === 'sale_contract') return contractLines(v, x);
  return [
    d.title.toUpperCase(), ...(x.reference ? [`Our reference: ${x.reference}`] : []), '',
    ...d.groups.flatMap((g) => [g.label.toUpperCase(), ...g.fields.filter((q) => (v[q.key] ?? '').trim()).map((q) => `${q.ref ? `${q.ref}. ` : ''}${q.label}: ${shown(q, v[q.key].trim()).split('\n').map((y) => y.trim()).filter(Boolean).join('; ')}`), '']),
  ];
}

function billLines(d: PaperDraft, v: Record<string, string>, x: Pick<PaperFacts, 'property' | 'reference' | 'firm'>): string[] {
  const t = billTotals(v), m = (p: number) => `£${(Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const out = d.groups.flatMap((g) => g.fields).filter((q) => q.key.startsWith('out_') && penniesOf(v[q.key]));
  return [
    x.firm.name, ...(x.firm.address ? [x.firm.address] : []), `VAT registration number: ${v.vat_no}`, '',
    'INVOICE', `Invoice number: ${v.number}`, `Date: ${long(v.date)}`, ...(x.reference ? [`Our reference: ${x.reference}`] : []), `To: ${v.to}`, '', v.work, '',
    `Legal fees: ${m(t.feesPennies)}`, `VAT: ${m(t.vatPennies)}`, '', ...(out.length ? ['Paid for you', ...out.map((q) => `${q.label}: ${gbp(v[q.key])}`), ''] : []),
    `Total: ${m(t.totalPennies)}`, `Already paid: ${m(t.receivedPennies)}`, t.balancePennies > 0 ? `Balance due from you: ${m(t.balancePennies)}` : t.balancePennies < 0 ? `Balance due to you: ${m(t.balancePennies)}` : 'Nothing further to pay.', '',
    'If you are unhappy with this bill, tell us. You can also ask the Legal Ombudsman to consider a complaint about it, and you may have a right to have the bill assessed by the court under Part III of the Solicitors Act 1974.',
  ];
}

function contractLines(v: Record<string, string>, x: Pick<PaperFacts, 'firm' | 'property' | 'reference'>): string[] {
  const has = (k: string) => (v[k] ?? '').trim(), flat = (k: string) => has(k).split('\n').map((y) => y.trim()).filter(Boolean).join(', ');
  const price = penniesOf(v.price) ?? 0, deposit = penniesOf(v.deposit) ?? 0, contents = penniesOf(v.contents) ?? 0, balance = price + contents - deposit;
  const special = [
    'This contract incorporates the Standard Conditions of Sale (Fifth Edition, 2018 Revision). Where they conflict with this contract, this contract prevails.',
    `The property is sold with ${v.guarantee === 'None' ? 'no' : v.guarantee.toLowerCase()} title guarantee.`,
    v.possession === 'Vacant' ? 'The property is sold with vacant possession on completion.' : 'The property is sold subject to the tenancy described in these special conditions.',
    'The sale includes the items marked as included in the fittings and contents form (TA10), and excludes those marked as excluded.',
    'The buyer takes the property subject to the incumbrances listed above, and indemnifies the seller against any future breach of them for which the seller would remain liable.',
    ...(has('occupiers') ? [`${has('occupiers')} agrees to the sale, and to leave the property on or before completion, and releases any rights in it.`] : []),
    ...has('special').split('\n').map((y) => y.trim()).filter(Boolean),
  ];
  return [
    'CONTRACT', `Draft for approval, prepared by ${x.firm.name}`, '', 'Date: to be completed on exchange', '',
    `Seller: ${has('seller')}, of ${flat('seller_address')}`, `Buyer: ${has('buyer')}${has('buyer_address') ? `, of ${flat('buyer_address')}` : ''}`,
    `Property (${v.tenure.toLowerCase()}): ${has('property')}`, `Title number: ${has('title_number') || 'unregistered, root of title as supplied'}`, `Title guarantee: ${v.guarantee.toLowerCase()}`, '',
    'Specified incumbrances:', ...(has('incumbrances') ? has('incumbrances').split('\n').map((y) => y.trim()).filter(Boolean) : ['None.']), '',
    `Completion date: ${has('completion') ? long(v.completion) : 'to be agreed before exchange'}`, `Contract rate: ${has('rate')}`, '',
    `Purchase price: ${gbp(v.price)}`, `Deposit: ${gbp(v.deposit)}`, ...(contents ? [`Contents price: ${gbp(v.contents)}`] : []), `Balance: £${(balance / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`, '',
    'The seller will sell and the buyer will buy the property for the purchase price.', '',
    'SPECIAL CONDITIONS', ...special.map((y, i) => `${i + 1}. ${y}`), '', 'Signed (seller):', '', 'Signed (buyer):', '',
  ];
}

/** How each is filed. */
export const PAPER_FILE: Record<CasePaper, { docType: string; fileName: string }> = {
  sdlt_return: { docType: 'SDLT_RETURN', fileName: 'SDLT return.docx' }, ap1: { docType: 'AP1_APPLICATION', fileName: 'Registration application.docx' },
  final_bill: { docType: 'FINAL_BILL', fileName: 'Final bill.docx' }, sale_contract: { docType: 'CONTRACT', fileName: 'Draft contract.docx' },
};
