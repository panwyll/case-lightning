/**
 * What a conveyancer does with the buyer's survey.
 *
 * The survey is the buyer's own report. A conveyancer is not a surveyor and does not advise
 * on condition, but two things in it are theirs:
 *
 *   1. The surveyor's "Issues for your legal advisers" (RICS Home Survey section H:
 *      regulation, guarantees, other matters). The Protocol lets the buyer's solicitor raise
 *      enquiries arising from the surveyor's report: each point becomes an enquiry to the
 *      seller's solicitor for the documents or confirmation it needs.
 *   2. Making sure the client has decided about the condition before exchange commits them:
 *      what the surveyor rates urgent (condition rating 3, where RICS says to get written
 *      quotes before commitment), the further investigations recommended, the risks, the
 *      reinstatement cost for buildings insurance. That is a letter to the client, and the
 *      client's answer is the physical-condition decision that holds exchange.
 */
import type { SurveyFacts, SurveyLegalIssue, SurveyRecommendation } from './types';

const pounds = (p: number) => `£${Math.round(p / 100).toLocaleString('en-GB')}`;
const bullet = (xs: string[]) => xs.map((x) => `• ${x}`).join('\n');
const clean = (t: string) => t.replace(/\s+/g, ' ').trim().replace(/[.;:,]+$/, '');

/** One enquiry to the seller's solicitor per legal-adviser point, in the words a conveyancer would use. */
export function surveyEnquiry(issue: SurveyLegalIssue): string {
  const point = clean(issue.text);
  if (issue.category === 'regulation') return `Our client's surveyor has raised the following: ${point}. Please supply copies of the planning permission and the building regulations approval and completion certificate for these works, or confirm that none was required and why.`;
  if (issue.category === 'guarantee') return `Our client's surveyor has raised the following: ${point}. Please supply the guarantee or warranty, with the original installer's details and confirmation that it is transferable to our client.`;
  return `Our client's surveyor has raised the following: ${point}. Please confirm the position and supply any documents that evidence it.`;
}

/** The client letter's blocks, filled from the survey. Empty strings where the report says nothing. */
export function surveyAdvice(f: SurveyFacts, opts: { purchasePricePennies: number | null; freehold: boolean; hasLender: boolean }): Record<string, string> {
  const recs = f.recommendations.filter((r) => r.code !== 'UNREAD');
  const urgent = recs.filter((r) => r.rating === 3 || (r.rating == null && r.severity === 'high'));
  const groups = investigationGroups(recs);
  const { seller: legal, ours } = sortLegalPoints(f.legalIssues ?? []);
  const risks = f.risks ?? [];
  const blocks: Record<string, string> = { urgentBlock: '', investigateBlock: '', legalBlock: '', riskBlock: '', valueBlock: '', insuranceBlock: '' };
  if (urgent.length) blocks.urgentBlock = `Your surveyor rates these as serious or urgent (condition rating 3):\n${bullet(urgent.map((r) => clean(r.text)))}\nWe recommend obtaining written quotations before exchange, when you become legally committed. These can support a request for a price reduction or for the work to be done before completion.\n\n`;
  if (groups.length) blocks.investigateBlock = `Your surveyor recommends the following inspections before exchange:\n${bullet(groups.map((g) => `${g.specialist}${g.items.length > 1 ? ` (${g.items.length} points in the report)` : `: ${clean(g.items[0].text)}`}`))}\n\nFor each inspection, you can:\n1. Ask us to request existing evidence from the seller's solicitor, for example ${groups.slice(0, 3).map((g) => evidenceFor(g.specialist).split(', and')[0]).join('; ')}. If you already have a specialist's report, please send it to us.\n2. Ask us to arrange access for your own specialist before exchange.\n3. Proceed without it, which you must confirm to us in writing.\nPlease confirm your choice for each inspection. We will not contact the seller's solicitor about them until you do.${groups.some((g) => g.specialist === 'Level 3 building survey') ? ' A Level 3 survey covers much of the above in one inspection. You may wish to commission it first, then only the specialists it recommends.' : ''}\n\n`;
  if (legal.length) blocks.legalBlock = `Your surveyor has asked us to check ${legal.length === 1 ? 'one point' : `${legal.length} points`} with the seller (planning and building regulations, guarantees, rights and boundaries). We are raising ${legal.length === 1 ? 'it' : 'them'} with the seller's solicitor and will report the reply to you.\n\n`;
  const insurance = ours.filter((o) => o.startsWith('Client: ')).map((o) => o.slice(8));
  if (risks.length) blocks.riskBlock = `The report also notes these risks:\n${bullet(risks.map(clean))}\n\n`;
  if (insurance.length) blocks.riskBlock = `${blocks.riskBlock}Your surveyor also suggests you check:\n${bullet(insurance)}\n\n`;
  if (f.marketValuePennies && opts.purchasePricePennies && f.marketValuePennies < opts.purchasePricePennies) blocks.valueBlock = `Your surveyor values the property at ${pounds(f.marketValuePennies)}, below the ${pounds(opts.purchasePricePennies)} you have agreed to pay.${opts.hasLender ? ' Your lender makes its own valuation, but you should tell your broker about the difference.' : ''} It may support a request for a price reduction.\n\n`;
  if (f.reinstatementCostPennies && opts.freehold) blocks.insuranceBlock = `The surveyor puts the reinstatement cost for buildings insurance at ${pounds(f.reinstatementCostPennies)}. You are responsible for insuring the property from exchange. Please arrange cover from that date for at least that amount.\n\n`;
  return blocks;
}

/** Whether the report gives the client anything to decide or the conveyancer anything to raise. */
export const surveyNeedsAdvice = (f: SurveyFacts): boolean => f.confidence > 0 && !f.recommendations.some((r) => r.code === 'UNREAD') && (f.recommendations.some((r) => r.rating === 3 || r.furtherInvestigation || r.severity === 'high') || (f.legalIssues?.length ?? 0) > 0 || (f.risks?.length ?? 0) > 0 || !!f.reinstatementCostPennies);

/** The specialist a recommendation needs, by what it is about: so ten sentences about damp are one damp specialist. */
const SPECIALISTS: Array<[RegExp, string]> = [
  [/\b(obtain|commission|arrange|instruct|recommend(ed)?|advise)\b[^.]{0,40}\b(level\s*3|building survey|full structural survey)/i, 'Level 3 building survey'],
  [/asbestos/i, 'Asbestos surveyor'],
  [/\b(drain|drainage|cctv|sewer)/i, 'Drainage (CCTV) survey'],
  [/\b(gas|boiler|heating|hot water|cylinder|flue|hetas|wood ?burn|stove)/i, 'Gas and heating engineer'],
  [/\b(electric|niceic|napit|wiring|cabling|consumer unit)/i, 'Electrician'],
  [/\b(damp|timber|rot|woodworm|condensation|musty)/i, 'Damp and timber specialist'],
  [/\b(movement|crack|subsidence|structural|beam|joist|lintel|leaning|bulg|settle)/i, 'Structural engineer'],
  [/\b(roof|chimney|flashing)/i, 'Roofer'],
  [/\b(tree|arbor|root)/i, 'Arboriculturalist'],
  [/\b(plumb|pipework|water supply|leak)/i, 'Plumber'],
];
export function specialistFor(r: Pick<SurveyRecommendation, 'text' | 'specialist'>): string {
  const hay = `${r.specialist ?? ''} ${r.text}`;
  for (const [re, label] of SPECIALISTS) if (re.test(hay)) return label;
  return r.specialist?.trim() ? r.specialist.trim().replace(/^./, (c) => c.toUpperCase()) : 'Other points';
}
/** Further-investigation recommendations grouped by the specialist who would do them. */
/** The same point made twice, in the report's summary and again in its body: most of the shorter one's words are in the longer. */
const words = (t: string) => new Set(t.toLowerCase().match(/[a-z]{4,}/g) ?? []);
function once(items: SurveyRecommendation[]): SurveyRecommendation[] {
  const kept: SurveyRecommendation[] = [];
  for (const r of [...items].sort((a, b) => b.text.length - a.text.length)) {
    const w = words(r.text);
    if (w.size && kept.some((k) => { const kw = words(k.text); return [...w].filter((x) => kw.has(x)).length / w.size >= 0.45; })) continue;
    kept.push(r);
  }
  return items.filter((r) => kept.includes(r));
}
export function investigationGroups(recs: SurveyRecommendation[]): Array<{ specialist: string; items: SurveyRecommendation[]; urgent: boolean }> {
  const by = new Map<string, SurveyRecommendation[]>();
  for (const r of recs.filter((x) => x.furtherInvestigation && x.code !== 'UNREAD')) by.set(specialistFor(r), [...(by.get(specialistFor(r)) ?? []), r]);
  return [...by.entries()].map(([specialist, all]) => [specialist, once(all)] as const).map(([specialist, items]) => ({ specialist, items, urgent: items.some((r) => r.rating === 3 || (r.rating == null && r.severity === 'high')) }));
}
export const investigationTitle = (specialist: string) => `Further investigation: ${specialist}`;

const same = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 70);
/** Points for the seller's solicitor, and points we check ourselves (searches, the client's insurance): never both. */
export function sortLegalPoints(points: SurveyLegalIssue[]): { seller: SurveyLegalIssue[]; ours: string[] } {
  const seen = new Set<string>();
  const seller: SurveyLegalIssue[] = [];
  const ours: string[] = [];
  for (const p of points) {
    const k = same(p.text);
    if (seen.has(k)) continue;
    seen.add(k);
    if (/insur/i.test(p.text)) ours.push(`Client: ${clean(p.text)}`);
    // What the searches answer (ground, mining, flood, radon, the council tax band, road adoption), not what the seller must produce.
    else if (/(council tax|made ground|mining|flood|radon|\bsearch|adopted|adoption)/i.test(p.text) && !/(vendor|seller|approval|consent|certificate|permission)/i.test(p.text)) ours.push(`Searches: ${clean(p.text)}`);
    else seller.push(p);
  }
  return { seller, ours };
}
const ASK: Record<SurveyLegalIssue['category'], string> = {
  regulation: 'Please supply the planning permission and building regulations approval and completion certificate, or confirm none was required and why.',
  guarantee: 'Please supply the guarantee or certificate and confirm it is transferable.',
  other: 'Please confirm the position and supply any documents that evidence it.',
};
/** One set of additional enquiries arising from the survey, numbered, as a conveyancer sends them. */
export function surveyEnquiries(points: SurveyLegalIssue[]): string | null {
  if (!points.length) return null;
  return [`Additional enquiries arising from our client's survey:`, ...points.map((p, i) => `${i + 1}. ${clean(p.text)}. ${ASK[p.category]}`)].join('\n');
}
/** The gist of a surveyor's sentence: its first clause, unquoted, at most a line. */
const brief = (t: string) => {
  const s = clean(t).replace(/^["“']+|["”']+$/g, '').replace(/["“”]/g, '');
  const first = s.split(/(?<=[.;])\s|\s(?:and|which|as|so that)\s/)[0] ?? s;
  const cut = first.length > 110 ? `${first.slice(0, 107).replace(/\s+\S*$/, '')}…` : first;
  return cut.replace(/^./, (c) => c.toLowerCase());
};
/** One request for access, naming each specialist and what they are to look at. */
export function accessEnquiry(groups: Array<{ specialist: string; items: Array<{ text: string }> }>, note?: string | null): string {
  return [
    `Our client wishes to have the following inspections carried out before exchange, as recommended by their surveyor. Please confirm your client will permit access, on what dates, and on what conditions (including whether any lifting of floor coverings or minor opening-up is acceptable and who makes good):`,
    ...groups.map((g, i) => `${i + 1}. ${g.specialist}${g.items.length ? `: ${brief(g.items[0].text)}` : ''}${g.items.length > 1 ? ` (and ${g.items.length - 1} related point${g.items.length - 1 === 1 ? '' : 's'} in the report)` : ''}.`),
    ...(note ? [`Our client adds: ${note}`] : []),
  ].join('\n');
}

/** What the seller may already hold that answers each kind of concern: asked for before anyone is sent in. */
export const EVIDENCE: Record<string, string> = {
  'Structural engineer': "any structural engineer's report, and details of any subsidence or movement claim on the buildings insurance",
  'Damp and timber specialist': 'any damp-proofing or timber treatment reports and guarantees',
  'Gas and heating engineer': 'the latest gas safety record and boiler service history, and building regulations or HETAS certification for any stove or flue',
  Electrician: 'a recent Electrical Installation Condition Report (EICR) and Part P certificates for any electrical work',
  'Drainage (CCTV) survey': 'any drainage (CCTV) survey, and any build-over agreement with the water company',
  'Asbestos surveyor': 'any asbestos survey or register',
  Roofer: 'any roofing guarantee and details of recent roof work',
  Arboriculturalist: "any tree survey, and whether any tree is protected by a preservation order",
  Plumber: 'details and certificates for any recent plumbing work',
  'Level 3 building survey': 'any recent full building survey',
};
export const evidenceFor = (specialist: string): string => EVIDENCE[specialist] ?? `any report, certificate or guarantee relating to what the ${specialist.toLowerCase()} would look at`;

/** One enquiry asking the seller's solicitor for what they already hold, specialist by specialist. */
export function evidenceEnquiry(groups: Array<{ specialist: string; items: Array<{ text: string }> }>, note?: string | null): string {
  return [
    `Our client's surveyor has recommended further investigation of the points below. Before our client instructs specialists, please supply any of the following your client holds, or confirm that they hold none:`,
    ...groups.map((g, i) => `${i + 1}. ${g.specialist}${g.items.length ? ` (${brief(g.items[0].text)})` : ''}: ${evidenceFor(g.specialist)}.`),
    ...(note ? [`Our client adds: ${note}`] : []),
  ].join('\n');
}

/** The template letter, when no model drafted one: the same substance, fixed wording. */
export function templateAdvice(blocks: Record<string, string>): string {
  return `We have reviewed your survey. We cannot advise on the condition of the property, which is a matter for your surveyor. The points below need to be resolved before exchange of contracts.\n\n${blocks.urgentBlock}${blocks.investigateBlock}${blocks.legalBlock}${blocks.riskBlock}${blocks.valueBlock}${blocks.insuranceBlock}Please confirm whether you wish to proceed on the current terms, request a price reduction or repairs, carry out any of the checks above first, or withdraw. We will not exchange contracts without your instructions.`.replace(/\n{3,}/g, '\n\n').trim();
}

/** What the client's reply may be answering: the survey, as we put it to them. For the note reader. */
export function surveyContext(f: SurveyFacts, sentAt: string | null): string {
  const urgent = f.recommendations.filter((r) => r.code !== 'UNREAD' && (r.rating === 3 || (r.rating == null && r.severity === 'high'))).map((r) => clean(r.text));
  const groups = investigationGroups(f.recommendations).map((g) => `${g.specialist}: ${g.items.map((x) => clean(x.text)).slice(0, 3).join('; ')}`);
  return [
    `${sentAt ? `On ${sentAt.slice(0, 10)} we` : 'We'} wrote to the client about their survey, offered to ask the seller's solicitor for supporting evidence or for access for their own specialists, and asked how they want to proceed.`,
    urgent.length ? `Rated urgent: ${urgent.join(' | ')}` : null,
    groups.length ? `Further checks the surveyor suggested: ${groups.join(' | ')}` : null,
    f.legalIssues?.length ? `Points for the legal adviser (we raise these ourselves): ${f.legalIssues.map((l) => clean(l.text)).slice(0, 8).join(' | ')}` : null,
  ].filter(Boolean).join('\n');
}
