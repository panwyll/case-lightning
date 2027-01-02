/** Stands in for HM Land Registry on a demo server and on a sandbox case: answers at once, with papers marked as a demonstration. */
import { PdfDoc } from '../pdf/layout';
import { addWorkingDays, EW_CALENDAR } from '../engine/working-days';
import { paper } from '../engine/paper-reading';
import type { RegistryGateway, RegistryOrder, RegistryReply } from './hmlr';

const day = (d: Date | string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
function certificate(title: string, form: string, rows: Array<[string, string]>, result: string): Buffer {
  const d = new PdfDoc({ top: 64 });
  d.onEveryPage((p) => p.text(p.margin, 30, 'Demonstration: not issued by HM Land Registry', { size: 9, bold: true, color: [0.7, 0.1, 0.1] }));
  d.heading(title, { size: 16, gap: 0 });
  d.para(form, { size: 10, gap: 2 });
  d.rule(10);
  for (const [k, v] of rows) { const y = d.y; d.text(d.margin, y, k, { size: 10, bold: true }); d.para(v, { x: d.margin + 150, w: d.width - 2 * d.margin - 150, size: 10 }); d.y += 4; }
  d.heading('Result', { size: 12 });
  d.para(result, { size: 10.5 });
  return d.finish(title);
}
export class DemoRegistry implements RegistryGateway {
  async check(): Promise<void> {}
  async collect(): Promise<RegistryReply> { return { status: 'pending', reference: null, expectedAt: null, note: null }; }
  async submit(o: RegistryOrder, messageId: string, matterRef: string): Promise<RegistryReply> {
    const now = new Date(), reference = messageId.slice(0, 7).toUpperCase(), made: [string, string] = ['Search made', `${day(now)}, reference ${reference}`];
    if (o.kind === 'os1') {
      const ends = addWorkingDays(now, 30, EW_CALENDAR).toISOString().slice(0, 10);
      const bytes = certificate('Official Search Result With Priority', 'Form OS1: whole of a registered title', [['Title number', o.titleNumber], ['Property', o.property], ['Applicant', o.applicant], ['Search from', day(o.searchFrom)], ['Priority expires', day(ends)], made, ['Your reference', matterRef]], `Since ${day(o.searchFrom)} no adverse entries have been made.`);
      return { status: 'returned', reference, note: null, files: [{ name: 'os1.pdf', bytes }], os1: { priorityEnds: ends, titleNumber: o.titleNumber, applicants: o.applicant, registerChanged: false, entries: [], proprietors: [] } };
    }
    if (o.kind === 'k16') {
      const names = o.names.map((n) => `${n.forenames} ${n.surname}`);
      const bytes = certificate('Bankruptcy Search Result', 'Form K16: Land Charges Register', [...names.map((n, i): [string, string] => [`Name ${i + 1}`, n]), made, ['Your reference', matterRef]], 'No subsisting entries.');
      return { status: 'returned', reference, note: null, files: [{ name: 'k16.pdf', bytes }], facts: { paper: paper({ searchedNames: names, legible: true }) } };
    }
    return { status: 'rejected', code: null, reason: 'Official copies are not issued for a demonstration title. Upload them instead.' };
  }
}
