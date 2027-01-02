/**
 * The client's proof-of-funds form as the conveyancer opens it: a laid-out PDF of what they submitted (the money,
 * each source with its account and evidence, a gift's donor, the three declarations, their note and their answers),
 * with the source-of-funds analysis after it. The text version (renderDeclaration) stays the document's content, which
 * is what is read and searched; this is what a person looks at.
 */
import { PdfDoc, INK, MUTED, RULE, SOFT, type RGB } from '../pdf/layout';
import { FUND_SOURCE_LABEL, gbp, type ProofOfFundsFacts, type ProofOfFundsSubmission } from './proof-of-funds';

const BRAND: RGB = [0.353, 0.153, 0.878];
const GREEN: RGB = [0.08, 0.5, 0.24], GREEN_BG: RGB = [0.86, 0.99, 0.91];
const RED: RGB = [0.72, 0.11, 0.11], RED_BG: RGB = [1, 0.89, 0.89];
const AMBER: RGB = [0.57, 0.25, 0.05];

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}`; };

export function declarationPdf(f: ProofOfFundsFacts, sub: ProofOfFundsSubmission, evidenceNames: Record<string, string>, opts: { property?: string | null; analysis?: string | null } = {}): Buffer {
  const d = new PdfDoc({ top: 112 });
  const L = d.margin, R = d.width - d.margin;
  d.onEveryPage((doc, page, pages) => {
    doc.rect(0, 0, doc.width, 84, { fill: SOFT });
    doc.rect(0, 84, doc.width, 1.5, { fill: BRAND });
    doc.text(L, 24, 'Proof of funds', { size: 18, bold: true });
    doc.text(L, 50, `Form response${(sub.round ?? f.round) > 1 ? ` · round ${sub.round ?? f.round}` : ''}${opts.property ? ` · ${opts.property}` : ''}`, { size: 9.5, color: MUTED });
    doc.text(R, 26, sub.declarant.fullName, { size: 10, bold: true, align: 'right' });
    doc.text(R, 42, `Submitted ${when(sub.submittedAt)}`, { size: 9, color: MUTED, align: 'right' });
    if (sub.declarant.email) doc.text(R, 56, sub.declarant.email, { size: 9, color: MUTED, align: 'right' });
    doc.line(L, doc.height - 40, R, doc.height - 40);
    doc.text(L, doc.height - 34, 'Completed by the client on their secure form. Sent through CONVEYi.', { size: 7.5, color: MUTED });
    doc.text(R, doc.height - 34, `Page ${page} of ${pages}`, { size: 7.5, color: MUTED, align: 'right' });
  });

  // The money: four figures across, the shortfall in red when there is one.
  const figs: Array<[string, string, RGB?]> = [
    ['Purchase price', f.purchasePricePennies != null ? gbp(f.purchasePricePennies) : 'Not stated'],
    ['Mortgage', f.mortgageAdvancePennies != null ? gbp(f.mortgageAdvancePennies) : 'None'],
    ['To find, with costs', f.requiredPennies != null ? gbp(f.requiredPennies) : 'Unknown'],
    ['Declared', gbp(f.totalDeclaredPennies), f.shortfallPennies ? RED : GREEN],
  ];
  const bw = (R - L - 3 * 10) / 4;
  figs.forEach(([k, v, c], i) => {
    const x = L + i * (bw + 10);
    d.rect(x, d.y, bw, 52, { stroke: RULE, radius: 6 });
    d.text(x + 10, d.y + 10, k.toUpperCase(), { size: 7, bold: true, color: MUTED });
    d.text(x + 10, d.y + 26, v, { size: 15, bold: true, color: c ?? INK });
  });
  d.y += 60;
  if (f.shortfallPennies) d.para(`Short by ${gbp(f.shortfallPennies)} against what the purchase needs, including the Stamp Duty estimate.`, { size: 9, color: RED });
  else if (f.sdltEstimatePennies) d.para(`What the client must find includes an estimated ${gbp(f.sdltEstimatePennies)} Stamp Duty.`, { size: 9, color: MUTED });

  d.heading('Where the money comes from');
  d.table(
    [{ label: '', w: 4 }, { label: 'Source', w: 22 }, { label: 'Amount', w: 14, align: 'right' }, { label: 'Details', w: 36 }, { label: 'Evidence', w: 24 }],
    sub.sources.map((s, i) => {
      const ev = [...s.evidenceDocumentIds, ...(s.gift?.donorEvidenceDocumentIds ?? [])].map((id) => evidenceNames[id] ?? 'Attached file');
      const details = [s.description, [s.bankName, s.accountHolder].filter(Boolean).join(', '), s.jointHolderName ? `Joint with ${s.jointHolderName}` : '', s.overseas ? `From ${s.overseas.country}${s.overseas.alreadyInUk ? ', now in a UK account' : ', not yet transferred'}` : '', s.notYetReceived ? 'Not received yet' : ''].filter(Boolean).join('. ');
      return [String(i + 1), { t: FUND_SOURCE_LABEL[s.kind], bold: true }, { t: gbp(s.amountPennies), bold: true }, details, ev.length ? { t: ev.join(', ') } : { t: 'None attached', color: AMBER }];
    }),
    { size: 9 },
  );

  for (const s of sub.sources.filter((x) => x.gift)) {
    const g = s.gift!;
    d.heading(`Gift from ${g.donorName}`);
    d.fields([
      ['Donor', `${g.donorName} (${g.donorRelationship})`],
      ['Amount', gbp(s.amountPennies)],
      ['Donor lives', [g.donorAddress, g.donorCountry].filter(Boolean).join(', ') || (g.donorAbroad ? 'Abroad' : 'In the UK')],
      ['Donor contact', [g.donorEmail, g.donorPhone].filter(Boolean).join(', ') || 'Not given'],
      ['Paid from', g.jointDonorName ? `A joint account with ${g.jointDonorName}` : `${g.donorName}'s own account`],
      ['To be repaid', g.repayable ? 'Yes: this is a loan' : 'No'],
      ['Share in the property', g.expectsShare ? 'Expects a share' : g.willLiveThere ? 'Will live there' : 'None'],
    ]);
  }

  d.heading('Declarations');
  const decl: Array<[string, boolean]> = [
    ['The information I have given is complete and accurate.', sub.declarations.accurate],
    ['No one else has an interest in the money or the property.', sub.declarations.noThirdPartyInterest],
    ['None of the money is borrowed except as stated.', sub.declarations.noUndisclosedBorrowing],
  ];
  for (const [t, yes] of decl) {
    d.need(22);
    d.pill(L, d.y, yes ? 'Confirmed' : 'Not confirmed', yes ? GREEN_BG : RED_BG, yes ? GREEN : RED);
    d.text(L + 92, d.y + 3, t, { size: 10 });
    d.y += 22;
  }
  if (sub.coDeclarants?.length) d.para(`Also declared by ${sub.coDeclarants.join(', ')}.`, { size: 9.5, color: MUTED, gap: 4 });

  if (sub.clientNote) { d.heading('Note from the client'); d.para(sub.clientNote, { size: 10 }); }
  if (sub.answers?.length) {
    d.heading('Answers to your questions');
    sub.answers.forEach((a, i) => d.para(`${i + 1}. ${a.answer}${a.evidenceDocumentIds.length ? ` (${a.evidenceDocumentIds.some((id) => evidenceNames[id]) ? `Evidence: ${a.evidenceDocumentIds.map((id) => evidenceNames[id]).filter(Boolean).join(', ')}` : 'evidence attached'})` : ''}`, { size: 10, gap: 2 }));
  }
  if (opts.analysis?.trim()) {
    d.heading('What the statements show');
    for (const l of opts.analysis.trim().split('\n').filter((x) => x.trim() && !/^[A-Z][A-Z ]+$/.test(x.trim()))) d.para(l.trim(), { size: 9, color: MUTED, gap: 1 });
  }
  return d.finish(`Proof of funds - ${sub.declarant.fullName}`);
}
