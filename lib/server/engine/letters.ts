/**
 * Letters a step sends (docs/spec/tasks.md, "A step that says Send sends"): drafted from the case, edited and sent by a
 * person, with the documents they need attached, and the step recorded by the same click. Pure: the case, its people and
 * its documents in; the letter out.
 */
import { chargeeOf, isFinancialCharge, openCharges } from './charges';
import { profileOf } from './transactions';
import type { PackDocument } from './contract-pack';
import type { MatterState, MessageParty, TitleFacts } from './types';
import type { Command } from './machine';

export const LETTER_STEPS = ['signed_contract_out', 'transfer_approve', 'undertaking', 'completion_information_reply', 'transfer_out', 'buyer_enquiries', 'certificate_of_title', 'notice_of_assignment'] as const;
export type LetterStep = (typeof LETTER_STEPS)[number];
export const isLetterStep = (k: string): k is LetterStep => (LETTER_STEPS as readonly string[]).includes(k);
export const LETTER_TO: Record<LetterStep, MessageParty> = { signed_contract_out: 'seller_solicitor', transfer_approve: 'seller_solicitor', undertaking: 'seller_solicitor', completion_information_reply: 'seller_solicitor', transfer_out: 'seller_solicitor', buyer_enquiries: 'seller_solicitor', certificate_of_title: 'lender', notice_of_assignment: 'managing_agent' };

export interface LetterPeople { property: string; buyers: string[]; sellers: string[]; lender: string | null; otherSolicitor: string | null; managingAgent: string | null }
export interface LetterNeed { label: string; role: string; files: Array<{ id: string; fileName: string }>; required: boolean }
export interface LetterDraft {
  step: LetterStep; to: MessageParty; subject: string; body: string; send: string;
  /** What goes with it. */ needs: LetterNeed[];
  /** One answer each, numbered into the letter where it says {answers}. */ questions?: Array<{ id: string; text: string }>;
}

const list = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
const day = (iso: string | null | undefined): string | null => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }) : null);
const gbp = (p: number | null | undefined): string | null => (p == null ? null : `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
/** The lenders a sale repays from the completion money. */
export function chargeesToRedeem(s: MatterState): string[] {
  const main = s.hasExistingMortgage && s.redemption.status !== 'not_required' ? s.redemption.lender ?? ((s.title.facts as TitleFacts | null)?.charges ?? []).filter((c) => isFinancialCharge(c.text)).map((c) => chargeeOf(c.text))[0] ?? 'the existing lender' : null;
  const all = [...new Set([...(main ? [main] : []), ...openCharges(s).map((c) => c.chargee)])];
  // Nothing recorded, but a charge on the register: the undertaking still names who is to be paid.
  return all.length ? all : ((s.title.facts as TitleFacts | null)?.charges ?? []).filter((c) => isFinancialCharge(c.text)).map((c) => chargeeOf(c.text));
}
export const undertakingTerms = (s: MatterState): string => `On completion we undertake to pay to ${list(chargeesToRedeem(s))} the money required to redeem every mortgage and charge they hold on the property, and to send you the form of discharge (DS1), or confirmation of electronic discharge, as soon as we receive it.`;

export function draftLetter(step: LetterStep, s: MatterState, p: LetterPeople, docs: PackDocument[]): LetterDraft {
  const seller = profileOf(s.transactionType).side === 'seller';
  const held = (ids: Array<string | null | undefined>, name: RegExp | null, type: RegExp | null): LetterNeed['files'] => {
    const d = ids.map((id) => docs.find((x) => x.id === id)).find(Boolean) ?? docs.find((x) => !!type && type.test(x.docType ?? '')) ?? docs.find((x) => !!name && name.test(x.fileName ?? ''));
    return d ? [{ id: d.id, fileName: d.fileName ?? 'Document' }] : [];
  };
  const completion = day(s.exchange.completionDate ?? s.targetCompletionDate), title = s.title.facts?.titleNumber && s.title.facts.titleNumber !== 'unknown' ? s.title.facts.titleNumber : null;
  const open = 'Dear Colleagues,\n\n', about = `${p.property}${title ? ` (title number ${title})` : ''}`, ours = list(seller ? p.sellers : p.buyers) || 'our client';
  const base = { step, to: LETTER_TO[step] };
  switch (step) {
    case 'signed_contract_out':
      return { ...base, send: 'Send Contract', subject: `${p.property}: contract exchanged ${day(s.exchange.exchangedAt) ?? ''}`.trim(),
        body: `${open}We enclose our client's signed part of the contract, dated ${day(s.exchange.exchangedAt)}${s.exchange.formula ? `, exchanged under Law Society Formula ${s.exchange.formula}` : ''}. Completion is fixed for ${completion ?? 'the contractual completion date'}.\n\nPlease send us your client's signed part if you have not already done so.`,
        needs: [{ label: 'Signed Contract', role: 'SIGNED_CONTRACT', required: true, files: held([s.signing.received?.contract?.documentId], /signed.*contract|contract.*signed/i, /^signed_contract$/i) }] };
    case 'transfer_approve':
      return { ...base, send: 'Send Approval', subject: `${p.property}: draft transfer (TR1)`,
        body: `${open}We approve the draft transfer (TR1) of ${about} in the form you sent. Please send us the engrossment for our client's signature, or confirm that our client may sign the draft.`, needs: [] };
    case 'undertaking':
    case 'completion_information_reply': {
      const charged = step === 'undertaking';
      const points = [
        'Completion will take place by post under the Law Society Code for Completion by Post. We will act as your agent without charge.',
        'The keys will be released by the estate agent once we confirm receipt of the completion money.',
        'The completion statement and our client account details are sent separately. Please confirm the account details with us by telephone, on a number you already hold, before sending money.',
        'The signed transfer (TR1) and the deeds and documents we hold will be dated and sent to you on completion.',
        ...(charged ? [`Undertaking to redeem: ${undertakingTerms(s)}`] : ['There is no mortgage or charge to redeem.']),
      ];
      return { ...base, send: charged ? 'Send Undertaking' : 'Send Replies', subject: `${p.property}: completion information${charged ? ' and undertaking' : ''}`,
        body: `${open}We reply to your completion information and undertakings requisitions as follows.\n\n${points.map((x, i) => `${i + 1}. ${x}`).join('\n\n')}`,
        needs: [{ label: 'Completed TA13', role: 'TA13', required: false, files: held([], /\bTA ?13\b/i, /^ta13$/i) }] };
    }
    case 'transfer_out':
      return { ...base, send: 'Send Transfer', subject: `${p.property}: completion and dated transfer (TR1)`,
        body: `${open}Completion took place on ${day(s.completion.confirmedAt)}. We enclose the signed transfer (TR1), dated ${day(s.completion.confirmedAt)}. ${chargeesToRedeem(s).length ? `We are redeeming the charge in favour of ${list(chargeesToRedeem(s))} and will send you the discharge as soon as we receive it.` : 'There was no charge to redeem.'}`,
        needs: [{ label: 'Dated TR1', role: 'TR1', required: true, files: held([s.signing.received?.transfer?.documentId], /\bTR ?1\b/i, /^(tr1|transfer_deed)$/i) }] };
    case 'buyer_enquiries': {
      const qs = Object.values(s.inboundEnquiries ?? {}).filter((q) => !q.repliedAt);
      return { ...base, send: 'Send Replies', subject: `${p.property}: replies to enquiries`, body: `${open}We reply to your enquiries as follows, on our client's instructions.\n\n{answers}`, needs: [], questions: qs.map((q) => ({ id: q.id, text: q.question })) };
    }
    case 'certificate_of_title': {
      const k = s.lenderInstructions, a = s.mortgage.facts?.amountPennies;
      return { ...base, send: 'Send Certificate', subject: `${k?.accountNumber ? `Account ${k.accountNumber}: ` : ''}certificate of title, ${p.property}`,
        body: `${open}We enclose our certificate of title and request for the advance.\n\n${[['Borrower', list(p.buyers)], ['Property', p.property], ['Title number', title], ['Mortgage account', k?.accountNumber], ['Advance', gbp(a)], ['Completion date', completion]].filter((r) => r[1]).map(([x, y]) => `${x}: ${y}`).join('\n')}\n\nPlease release the advance to our client account to arrive by the completion date. Our account details are on the certificate. Please confirm receipt.`,
        needs: [{ label: 'Completed Certificate Of Title', role: 'CERTIFICATE_OF_TITLE', required: true, files: held([], /certificate of title/i, /^certificate_of_title$/i) }] };
    }
    case 'notice_of_assignment':
      return { ...base, send: 'Serve Notice', subject: `${p.property}: notice of transfer${s.hasLender ? ' and charge' : ''}`,
        body: `Dear Sir or Madam,\n\nWe act for ${ours} and give you notice of the following dealings with the lease of ${about}.\n\n1. Transfer: dated ${day(s.completion.confirmedAt)}, from ${list(p.sellers) || 'the previous leaseholder'} to ${list(p.buyers)}.${s.hasLender ? `\n\n2. Charge: dated ${day(s.completion.confirmedAt)}, in favour of ${p.lender ?? s.mortgage.facts?.lender ?? 'the lender'}.` : ''}\n\nPlease acknowledge receipt by returning a signed and dated copy of this notice. Please confirm the registration fee, and the account it is to be paid to, if it has not been paid.\n\nPlease address future service charge and ground rent demands to the new leaseholder at the property.`, needs: [] };
  }
}

/** The letter with its answers in place; throws on what is still to be filled in. */
export function finishLetter(d: LetterDraft, body: string, answers: Record<string, string>): string {
  if (!d.questions) return body.trim();
  const given = d.questions.filter((q) => answers[q.id]?.trim());
  if (!given.length) throw Object.assign(new Error('Enter at least one reply.'), { status: 400 });
  return body.replace('{answers}', given.map((q, i) => `${i + 1}. ${q.text.trim()}\nReply: ${answers[q.id].trim()}`).join('\n\n')).trim();
}

/** What sending it records. */
export function letterCommand(step: LetterStep, s: MatterState, actor: string, x: { body: string; attach: string[]; answered: string[]; toName: string | null }): Command {
  switch (step) {
    case 'signed_contract_out': return { type: 'signed_contract_sent', actor, documentId: x.attach[0] ?? null };
    case 'transfer_approve': return { type: 'draft_transfer_approved', actor };
    // The undertaking on record is the one that went, in the words that went.
    case 'undertaking': return { type: 'undertaking_given', actor, to: x.toName ?? "The buyer's solicitor", terms: (/Undertaking to redeem:\s*([\s\S]+?)(?:\n\n|$)/i.exec(x.body)?.[1] ?? undertakingTerms(s)).trim().slice(0, 1000) };
    case 'completion_information_reply': return { type: 'completion_information_replied', actor, documentId: x.attach[0] ?? null };
    case 'transfer_out': return { type: 'transfer_sent', actor, documentId: x.attach[0] ?? null };
    case 'buyer_enquiries': return { type: 'enquiry_replies_sent', actor, enquiryIds: x.answered, channel: 'email' };
    case 'certificate_of_title': return { type: 'certificate_of_title_sent', actor, via: 'email' };
    case 'notice_of_assignment': return { type: 'notice_of_assignment_served', actor, servedOn: x.toName ?? 'The managing agent' };
  }
}
