/** The stand-in case systems' sample files (clio/mock.ts, actionstep/mock.ts): real one-page PDFs, so they open and read like any other. */
import { PdfDoc } from '../pdf/layout';

function paper(title: string, issuer: string, fields: Array<[string, string]>, lines: string[]): Buffer {
  const d = new PdfDoc();
  d.text(d.margin, d.y, issuer, { size: 16, bold: true });
  d.y += 34;
  d.heading(title);
  d.fields(fields);
  for (const l of lines) d.para(l);
  return d.finish(title);
}

export const SAMPLE_CON29 = () => paper('Local Authority Search (CON29)', 'Leeds City Council', [['Property', '14 Oak Street, Leeds LS6 2AB'], ['Date of search', '1 December 2026']], [
  '2.1 Roads: Oak Street is adopted and maintained at public expense.',
  '3.7 Outstanding notices: none.',
  '3.9 Planning enforcement: none.',
  '3.12 Compulsory purchase: none.',
]);
export const SAMPLE_OFFER = () => paper('Mortgage Offer', 'Northern Building Society', [['Borrower', 'Priya Okafor'], ['Property', '14 Oak Street, Leeds LS6 2AB'], ['Loan amount', '£240,000.00'], ['Offer expires', '1 June 2027']], [
  '1. Buildings insurance must be in force from completion with the Society\'s interest noted.',
  '2. The borrower must live in the property as their only or main home.',
]);
