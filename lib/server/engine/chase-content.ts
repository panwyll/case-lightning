/**
 * What a chase puts back in front of the person: the thing we asked for, again, so nobody has
 * to dig out our first email. A client gets the same link or form, or the list of what is
 * needed and how to send it; a firm gets exactly what is still outstanding. Pure: built from
 * the case as it stands when the chase goes, never from when it was proposed.
 */
import { searchNameOf } from '../comms/templates';
import { signedLabel, deedSigned, deedsToSign, isLeasehold, type MatterState, type SignedDocument } from './types';

export const FORM_NAMES: Record<string, string> = {
  TA6: 'the property information form (TA6)',
  TA10: 'the fittings and contents form (TA10)',
  TA7: 'the leasehold information form (TA7)',
  TA13: 'the completion information form (TA13)',
};

const bullets = (xs: string[]) => xs.map((x) => `• ${x}`).join('\n');
/** A date as the recipient reads it ("3 December 2026"), never 2026-12-03 (outbound.md §17.3). */
const day = (iso: string | null | undefined) => { if (!iso) return ''; const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const clip = (s: string, n = 280) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

const ID_DOCUMENTS = [
  'photo ID: a current passport or photocard driving licence',
  'proof of address dated in the last three months: a bank statement, utility bill or council tax bill',
];

export interface ChaseContentOptions {
  /** The ID provider emails the person their own link (so, when we hold no link, the chase says where to look). */
  idProviderSendsLink?: boolean;
  idProviderLabel?: string | null;
}

/** The deeds the client still has to sign, each with how. */
export function unsignedDeeds(s: MatterState): Array<{ document: SignedDocument; label: string; method: 'wet' | 'electronic' }> {
  return deedsToSign(s)
    .filter((d) => !deedSigned(s, d))
    .map((d) => ({ document: d, label: signedLabel(d, s.deedJob), method: s.signing.envelopes[d] || s.signing.methods[d] === 'electronic' ? 'electronic' as const : 'wet' as const }));
}

/**
 * The block a chase carries, as template variables: `resend` (the thing again) and, for a chase
 * that covers several items, `outstandingCount`. Empty strings where there is nothing to add.
 */
export function chaseContent(s: MatterState, waitKey: string, subject: string | null, opts: ChaseContentOptions = {}): Record<string, string> {
  const sub = subject ?? '';
  switch (waitKey) {
    case 'id_check': {
      const target = sub ? s.partyChecks[sub] : s.idCheck;
      const who = sub && s.partyChecks[sub] ? s.partyChecks[sub].label : '';
      const link = target?.link ?? null;
      // A co-client's is named in the client's email; anyone else's goes to them, so it needs no introduction.
      const theirs = sub ? s.partyChecks[sub]?.email : null;
      const lead = who && !theirs ? `This is the identity check for ${who}.\n\n` : '';
      if (link) return { resend: `${lead}Please complete the check here:\n${link}\n\nYou will need your passport or photocard driving licence.`, idWho: who };
      if (opts.idProviderSendsLink) return { resend: `${lead}${opts.idProviderLabel ?? 'Our ID provider'} has emailed you a secure link. Please check your junk folder. If you cannot find it, reply to this email and we will arrange another.\n\nYou will need:\n${bullets(ID_DOCUMENTS)}`, idWho: who };
      return { resend: `${lead}What we need:\n${bullets(ID_DOCUMENTS)}\n\nPlease reply with clear, complete photos or scans.`, idWho: who };
    }
    case 'terms':
      return { resend: 'Please read the client care letter we sent you and confirm your agreement in your portal, under For You. The link is at the foot of this message.' };
    case 'tax_answers':
      return { resend: 'Please answer them in your portal, under For You. The link is at the foot of this message.' };
    case 'proof_of_funds': {
      const url = s.proofOfFunds.formUrl;
      if (url) return { resend: `Please complete the form here:\n${url}\n\nYou will need to state the source of each amount and attach bank statements or other evidence.` };
      return { resend: 'If you do not have the form, reply to this email and we will send it again.' };
    }
    case 'property_forms': {
      const forms = (s.propertyForms.forms.length ? s.propertyForms.forms : isLeasehold(s) ? ['TA6', 'TA10', 'TA7'] : ['TA6', 'TA10']).map((f) => FORM_NAMES[f] ?? f);
      return { resend: `The forms we need back:\n${bullets(forms)}\n\nPlease reply with clear photos or scans attached. Where you do not know the answer to a question, state "not known".` };
    }
    case 'signed_documents': {
      const deeds = unsignedDeeds(s);
      if (!deeds.length) return { resend: '' };
      const line = (d: (typeof deeds)[number]) => `${d.label}: ${d.method === 'electronic' ? 'to sign electronically, from the email our signing provider sent you' : d.document === 'contract' ? 'to print, sign in ink and post the original back to us' : 'to print, sign in ink in front of an independent adult witness, and post the original back to us'}`;
      return { resend: `Still to sign:\n${bullets(deeds.map(line))}\n\nPlease leave the date blank on every document. We will date them on completion.`, lenderLine: deeds.some((d) => d.document === 'mortgage_deed') ? ', and your lender will not release the mortgage money until we hold the signed mortgage deed' : '' };
    }
    case 'enquiry': {
      const open = Object.values(s.enquiries).filter((q) => q.status === 'raised').sort((a, b) => a.raisedAt.localeCompare(b.raisedAt));
      if (!open.length) return { resend: '', outstandingCount: '' };
      const list = open.map((q, i) => `${i + 1}. ${clip(q.subject)} (raised ${day(q.raisedAt)})`).join('\n');
      return { resend: `Outstanding:\n${list}`, outstandingCount: String(open.length) };
    }
    case 'contract_pack': {
      const items = ['the draft contract', 'official copies of the register and title plan', 'the property information form (TA6) and fittings and contents form (TA10)'];
      if (isLeasehold(s)) items.push('the leasehold information form (TA7), a copy of the lease and the management pack or details of the managing agent');
      items.push('any planning permissions, building regulations certificates and guarantees referred to in the forms');
      return { resend: `What we need:\n${bullets(items)}` };
    }
    case 'survey':
      return { resend: '', valuationLine: s.hasLender ? 'A mortgage valuation is prepared for the lender and does not report on the condition of the property. ' : '' };
    case 'management_pack':
      return { resend: `What we need:\n${bullets(['the LPE1 (or the managing agent\'s own form)', 'service charge accounts for the last three years and the current budget', 'the buildings insurance schedule', 'details of any planned major works and any section 20 notices'])}` };
    case 'search': {
      const name = searchNameOf(sub);
      return { resend: name ? `Outstanding: the ${name}.` : '' };
    }
    case 'completion_information':
      return { resend: `What we need:\n${bullets(['your undertaking to pay off and discharge every charge on the title', 'confirmation that you hold the transfer (TR1) signed by your client, to date and release on completion', 'your client account details for the completion money', 'where the keys will be, and that they will be released when the money arrives'])}` };
    case 'redemption': {
      const date = s.targetCompletionDate ? `to ${day(s.targetCompletionDate)}` : 'to the anticipated completion date';
      return { resend: `What we need: a redemption statement calculated ${date}, with the daily rate of interest and the account details for payment.` };
    }
    default:
      return { resend: '' };
  }
}

/**
 * One line a client update carries for something waiting on the client, so it can be done from
 * this message: the link, the form, or what to send. Null when there is nothing to hand them.
 */
export function clientToHand(s: MatterState, waitKey: string, subject: string | null, opts: ChaseContentOptions = {}): string | null {
  const sub = subject ?? '';
  switch (waitKey) {
    case 'id_check': {
      const target = sub ? s.partyChecks[sub] : s.idCheck;
      const who = sub && s.partyChecks[sub] ? ` for ${s.partyChecks[sub].label}` : '';
      // Theirs to do, and the link is theirs: the client can only remind them.
      if (sub && s.partyChecks[sub]?.email) return `Identity check${who}: please ask them to complete the check we have emailed to them`;
      if (target?.link) return `Identity check${who}: ${target.link}`;
      if (opts.idProviderSendsLink) return `Identity check${who}: the link is in the email from ${opts.idProviderLabel ?? 'our ID provider'}`;
      return `Identity check${who}: reply with clear photos of a passport or driving licence and a recent bank statement or utility bill`;
    }
    case 'terms':
      return 'Our terms: agree them in your portal, under For You';
    case 'tax_answers':
      return 'Tax questions: in your portal, under For You';
    case 'proof_of_funds':
      return s.proofOfFunds.formUrl ? `Proof-of-funds form: ${s.proofOfFunds.formUrl}` : null;
    case 'property_forms': {
      const forms = (s.propertyForms.forms.length ? s.propertyForms.forms : isLeasehold(s) ? ['TA6', 'TA10', 'TA7'] : ['TA6', 'TA10']).map((f) => FORM_NAMES[f] ?? f);
      return `Property forms: ${forms.join(', ')}; reply with them attached`;
    }
    case 'signed_documents': {
      const deeds = unsignedDeeds(s);
      return deeds.length ? `To sign: ${deeds.map((d) => d.label.toLowerCase()).join(', ')}; reply if you need the documents sent again` : null;
    }
    default:
      return null;
  }
}
