import { profileOf } from './transactions';
import type { MatterState } from './types';

/**
 * The message an ID check request makes, for the send (service.requestIdCheck) and its preview (comms/send-preview.ts):
 * the client's own check, a co-client's (their own link, named), or someone else's (a gift donor, an attorney, a director).
 * We have no address for the last, so the client, who knows them, is asked to pass on the link or send us their details.
 */
export function idRequestMessage(s: MatterState, party: string | null, how: { link: string | null; providerSendsLink: boolean; providerLabel: string }): { template: 'id_check_request' | 'id_check_request_party'; context: Record<string, string> } {
  const pc = party ? s.partyChecks[party] : null;
  const transaction = profileOf(s.transactionType ?? 'freehold_purchase').side === 'seller' ? 'sale' : 'purchase';
  const coClient = !!pc && ['buyer', 'seller', 'owner'].includes(pc.role);
  if (!pc || coClient) {
    const who = coClient ? `${pc!.label}: ` : '';
    const idLinkLine = how.link ? `${who}Please start your check here: ${how.link}` : how.providerSendsLink ? `${who}You will receive an email from ${how.providerLabel} with a secure link to start it.` : `${who}We will send you a secure link to start it shortly.`;
    return { template: 'id_check_request', context: { idLinkLine, transaction } };
  }
  const name = pc.label.replace(/\s*\([^)]*\)\s*$/, '');
  const first = name.split(/\s+/)[0] || name;
  const reason: Record<string, string> = {
    donor: `As ${name} is giving you money towards the ${transaction}, we must verify ${first}'s identity too.`,
    attorney: `As ${name} is acting for you under a power of attorney, we must verify ${first}'s identity too.`,
    director: `As ${name} is a director or person with significant control of the company, we must verify ${first}'s identity too.`,
    executor: `As ${name} is acting as a personal representative or trustee, we must verify ${first}'s identity too.`,
  };
  const partyLinkLine = how.link ? `Please forward ${first} this link to start the check: ${how.link}` : `Please send us ${first}'s email address and mobile number, and we will send ${first} a secure link to start the check.`;
  return { template: 'id_check_request_party', context: { partyName: name, partyReason: reason[pc.role] ?? `We must verify ${first}'s identity too.`, partyLinkLine, transaction } };
}
