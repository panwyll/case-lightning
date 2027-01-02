/** A title used inside a sentence: its first letter falls, unless it opens with a name or an abbreviation. */
export const inSentence = (t: string): string => (/^[A-Z]{2}|^(?:I|HM|UK|Help to Buy|Lifetime ISA|Right to Buy)\b/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));

/**
 * What the lender is told about a point, as a letter says it (docs/spec/issues.md, "Reports to the lender"). The issue's title
 * is our own note of what to do and is never sent as it stands. Null: nothing goes to the lender on its own. Either the point
 * is the client's to put right first, or telling the lender needs the client's agreement.
 */
export interface LenderPoint { title: string; detail?: string | null; event?: string | null; /** The letter to the lender the issue's own steps offer, when it was written for this event. */ own?: string | null }

/** Nothing is reported while these stand: confidential until the client agrees, or the client's own policy to correct first. */
const NOT_REPORTED = new Set(['withhold_from_lender', 'insurance_terms']);
const CONFIRM = 'Please confirm that this is acceptable and that your offer stands.';
const stop = (x: string) => x.trim().replace(/[\s.;,]+$/, '');
const our = (who: string) => (/^client$/i.test(who.trim()) ? 'Our client' : who.trim());

const WRITTEN: Array<[RegExp, (m: RegExpExecArray, p: LenderPoint) => string | null]> = [
  [/^Disclosure to lender refused\b/i, () => null],
  [/^Re-issued offer\b/i, () => null],
  [/^Home purchase plan\b/i, () => null],
  [/^Separate representation\b/i, () => 'We understand that we are not on your panel for this case and that you will be separately represented.\n\nPlease send us your solicitor\'s contact details, and confirm the title documents and undertakings they require from us.'],
  [/^Good leasehold title\b/i, () => 'The title to the property is registered as good leasehold: the landlord\'s title was not examined on registration.\n\nPlease confirm whether this is acceptable, and whether you require an indemnity policy.'],
  [/^Seller's ownership under six months: since (.+)$/i, (m) => `The seller has owned the property for less than six months, since ${stop(m[1])}.\n\n${CONFIRM}`],
  [/^Mortgage offer not in the buyers' names$/i, (_, p) => `Your offer is not in the names of the buyers. ${stop((p.detail ?? '').split('. ')[0] ?? '')}.\n\nPlease issue a corrected offer.`.replace(' .\n', '\n')],
  [/^Mortgage offer price incorrect: offer (£[\d,.]+), agreed price (£[\d,.]+)$/i, (m) => `Your offer states a purchase price of ${m[1]}. The agreed price is ${m[2]}.\n\nPlease issue a corrected offer, or confirm in writing that your offer stands at the agreed price.`],
  [/^Lender approval required: (Client|.+?) (has .+|is .+|was .+|died.*)$/i, (m) => `${our(m[1])} ${stop(m[2])}.\n\nPlease confirm your instructions. We will not request the advance until we have them.`],
  [/^The mortgage offer expires before the long-stop date \(offer ends (.+?), long-stop (.+?)\)$/i, (m) => `The long-stop date for completion under the contract is ${m[2]}. Your offer expires before it, on ${m[1]}.\n\nPlease confirm whether the offer can be extended, and on what terms.`],
  [/^Seller incentive: (.+)$/i, (m) => `The seller is giving our client the following incentive: ${stop(m[1])}.\n\n${CONFIRM}`],
  [/^change of transferee$/i, () => 'The property is to be transferred to, or together with, a person who is not named on your offer.\n\nPlease confirm your requirements, and whether a new application is needed.'],
  [/^terms renegotiated \((.+)\)$/i, (m) => `The terms of the purchase have been renegotiated: ${stop(m[1])}.\n\n${CONFIRM}`],
  [/^price changed to (£[\d,.]+)(?: \((.+)\))?$/i, (m) => `The purchase price has changed to ${m[1]}${m[2] ? `. Reason: ${inSentence(stop(m[2]))}` : ''}.\n\nPlease confirm that your offer stands at this price.`],
  [/^price reduced for (.+)$/i, (m) => `The purchase price has been reduced to reflect the following: ${stop(m[1])}.\n\nPlease confirm that your offer stands at the reduced price.`],
  [/^retention agreed for (.+)$/i, (m) => `A retention from the purchase price has been agreed in respect of the following: ${stop(m[1])}.\n\n${CONFIRM}`],
  [/^indemnity policy obtained for (.+)$/i, (m) => `An indemnity policy has been obtained in respect of the following: ${stop(m[1])}.\n\n${CONFIRM}`],
  [/^indemnity policy proposed for (.+)$/i, (m) => `An indemnity policy is proposed in respect of ${stop(m[1]).replace(/^title$/i, 'the title')}.\n\nPlease confirm that a policy is acceptable, and the level of cover you require.`],
  [/^gifted deposit (£[\d,.]+)(?: from (.+))?$/i, (m) => `${m[1]} of the deposit is a gift${m[2] ? ` from ${stop(m[2])}` : ''}.\n\n${CONFIRM}`],
  [/^gifted deposit changed to (£[\d,.]+)(?: from (.+))?$/i, (m) => `The gifted deposit we reported has changed. It is now ${m[1]}${m[2] ? `, from ${stop(m[2])}` : ''}.\n\n${CONFIRM}`],
  [/^no gifted deposit, other funds evidenced$/i, () => `The gift we reported is no longer part of the deposit. Our client has evidenced other funds in its place.\n\n${CONFIRM}`],
  [/^gift withdrawn by (.+)$/i, (m) => `The gift we reported from ${stop(m[1])} has been withdrawn.\n\n${CONFIRM}`],
  [/^change of borrowers \((.+)\)$/i, (m) => `The borrowers on your offer are to change: ${stop(m[1])}.\n\nPlease confirm your requirements, and whether a new application is needed.`],
  [/^application cancelled$/i, () => 'HM Land Registry has cancelled the application to register the transfer and your charge. We will confirm when it has been lodged again.\n\nPlease tell us if you have any requirements in the meantime.'],
];

/** The body of the report after "We act for …", or null when nothing should go. */
export function lenderReportText(p: LenderPoint): string | null {
  if (p.event && NOT_REPORTED.has(p.event)) return null;
  const title = p.title.replace(/^(?:Tell the lender|Report to lender):\s*/i, '').replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim();
  for (const [re, say] of WRITTEN) { const m = re.exec(title); if (m) return say(m, p); }
  if (p.own) return p.own.replace(/:?\s*\{issue\}/g, '');
  return `We report the following under the UK Finance Mortgage Lenders' Handbook: ${inSentence(title)}.\n\nPlease confirm your instructions.`;
}
