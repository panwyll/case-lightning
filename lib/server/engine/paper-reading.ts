/**
 * What a signed or issued paper says, read once and kept with the document (docs/spec/ui.md "Record forms"): who signed a
 * deed and who witnessed it, its date, the title number and price; the reference on an SDLT5; an insurance schedule; a
 * new register. Handwriting is read as well as print. A reading only fills the form in: a person records the step.
 *
 * Kept at `extracted_facts.paper` on the document, so it is read once. Nothing read (no key, a failure, a file that
 * cannot be opened) is null, and the form says Not Read.
 */
import { z } from 'zod/v4';
import type { StructuredLlm, EngineDocumentInput } from './llm';
import type { UsageContext } from '../usage';

const str = z.string().nullable();
export const PaperSchema = z.object({
  signatures: z.array(z.object({ name: z.string().describe('The signatory, from the printed name beside the signature or the attestation clause.'), signed: z.boolean().describe('true only if ink (or an electronic signature) is in their signature space.') })).describe('Every party the document has a signature space for, witnesses excluded.'),
  witnesses: z.array(z.object({ name: z.string(), address: str })).describe('Each witness who signed, with the address written by them. Read the handwriting; empty if none.'),
  date: str.describe('ISO date written in the document\'s own date panel. Null when the panel is blank.'),
  titleNumber: str,
  pricePennies: z.number().int().nullable().describe('The consideration or price stated, in pennies.'),
  sellers: z.array(z.string()).describe('Transferors or sellers as named.'),
  buyers: z.array(z.string()).describe('Transferees, buyers or borrowers as named.'),
  lender: str,
  reference: str.describe('SDLT5: the UTRN. A discharge, receipt or policy: its own reference.'),
  taxPennies: z.number().int().nullable().describe('SDLT: the tax due, in pennies.'),
  effectiveDate: str.describe('SDLT: the effective date, ISO.'),
  insurer: str,
  coverFrom: str.describe('Insurance: the ISO date cover starts.'),
  insured: z.array(z.string()).describe('Insurance: the policyholders named.'),
  sumInsuredPennies: z.number().int().nullable().describe('Insurance: the buildings sum insured, in pennies.'),
  proprietors: z.array(z.string()).describe('An official copy: the registered proprietors.'),
  charges: z.array(z.string()).describe('An official copy: each registered charge\'s lender, in order.'),
  restrictions: z.array(z.string()).describe('An official copy: each restriction, in its own words.'),
  accountNumber: str.describe('Mortgage deed or lender\'s instructions: the mortgage account or roll number.'),
  noticeDays: z.number().int().nullable().describe('Lender\'s instructions: the working days\' notice the lender needs to release the advance.'),
  priorityEnds: str.describe('A search result (OS1, OS2, K15): the ISO date the priority period ends.'),
  searchedNames: z.array(z.string()).describe('A search result: the applicants (OS1, OS2) or the names searched against (K16, K15).'),
  entries: z.array(z.string()).describe('A search result: each entry it reveals, in its own words. Empty when it says there are none.'),
  legible: z.boolean().describe('false when the scan is too poor to rely on.'),
});
export type PaperReading = z.infer<typeof PaperSchema>;

const EMPTY: PaperReading = { signatures: [], witnesses: [], date: null, titleNumber: null, pricePennies: null, sellers: [], buyers: [], lender: null, reference: null, taxPennies: null, effectiveDate: null, insurer: null, coverFrom: null, accountNumber: null, noticeDays: null, priorityEnds: null, searchedNames: [], entries: [], insured: [], sumInsuredPennies: null, proprietors: [], charges: [], restrictions: [], legible: true };
export const paper = (p: Partial<PaperReading>): PaperReading => ({ ...EMPTY, ...p });

/** The reading already kept with a document: its own, or the register facts the title reader wrote. */
export function keptReading(facts: unknown): PaperReading | null {
  const f = (facts ?? {}) as Record<string, unknown>;
  if (f.paper && typeof f.paper === 'object') {
    const r = PaperSchema.safeParse({ ...EMPTY, ...(f.paper as object) });
    return r.success && r.data.legible ? r.data : null;
  }
  if (Array.isArray(f.charges) && typeof f.titleNumber === 'string') {
    const text = (xs: unknown) => (Array.isArray(xs) ? xs : []).map((x) => String((x as { text?: string })?.text ?? ''));
    return paper({ titleNumber: f.titleNumber, proprietors: (f.proprietors as string[] | undefined) ?? [], pricePennies: (f.pricePaidPennies as number | null | undefined) ?? null, charges: text(f.charges), restrictions: text(f.restrictions) });
  }
  return null;
}

const INSTRUCTIONS =
  'Read one conveyancing paper that has come back signed or been issued: a contract, transfer (TR1), mortgage deed or declaration of trust; an SDLT5 certificate; an insurance schedule; an official copy of the register; the result of a priority search (OS1, OS2, K15) or a bankruptcy search (K16). ' +
  'Fill in only what the paper shows and leave the rest null or empty. Signatures, dates and witness details are usually handwritten: read them. ' +
  'A printed name with an empty space beside it is NOT signed. A word or digit you cannot make out is null, never a guess. Set legible to false if the scan is too poor to rely on.';

export async function readPaper(llm: StructuredLlm, input: EngineDocumentInput, meter: Omit<UsageContext, 'feature'>, model?: string): Promise<PaperReading> {
  const res = await llm.call({ schema: PaperSchema, instructions: INSTRUCTIONS, documents: [input], prompt: 'Read this paper.', model, effort: 'medium', maxTokens: 4000, meter: { ...meter, feature: 'DOC_EXTRACT' } });
  return res.output;
}
