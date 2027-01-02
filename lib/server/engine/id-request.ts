import { profileOf } from './transactions';
import type { IdPartyCheck, MatterState } from './types';

/**
 * The message an ID check request makes, for the send (service.requestIdCheck) and its preview (comms/send-preview.ts):
 * the client's own check, a co-client's (their own link, named), or someone else's (a gift donor, an attorney, a director),
 * which goes to that person and not through the client: it is their identity, and the link is theirs. `person` in the
 * context is who it is addressed to (client-comms.ts); without an address the send is refused and the task asks for it.
 */
export function idRequestMessage(s: MatterState, party: string | null, how: { link: string | null; providerSendsLink: boolean; providerLabel: string }): { template: 'id_check_request' | 'id_check_request_party'; context: Record<string, unknown> } {
  const pc = party ? s.partyChecks[party] : null;
  const transaction = profileOf(s.transactionType ?? 'freehold_purchase').side === 'seller' ? 'sale' : 'purchase';
  const coClient = !!pc && ['buyer', 'seller', 'owner'].includes(pc.role);
  if (!pc || coClient) {
    const who = coClient ? `${pc!.label}: ` : '';
    const idLinkLine = how.link ? `${who}Please complete the check here: ${how.link}` : how.providerSendsLink ? `${who}${how.providerLabel} will email you a secure link.` : `${who}We will send you a secure link.`;
    return { template: 'id_check_request', context: { idLinkLine, transaction } };
  }
  // Someone else who must be identified: the check goes to them, at their own address. They are told who we act for and why.
  const name = personName(pc.label);
  const first = name.split(/\s+/)[0] || name;
  const client = s.partyNames?.length ? s.partyNames.join(' and ') : 'our client';
  const need = 'As required by the Money Laundering Regulations 2017, we need to confirm your identity.';
  const reason: Record<string, string> = {
    donor: `${client} ${(s.partyNames?.length ?? 1) > 1 ? 'have' : 'has'} identified you as a donor towards the ${transaction} of {{property}}. ${need}`,
    attorney: `We act for ${client} in the ${transaction} of {{property}}, and you are acting under a power of attorney. ${need}`,
    director: `We act for ${client} in the ${transaction} of {{property}}, and you are a director or person with significant control. ${need}`,
    executor: `You are an executor or trustee in the ${transaction} of {{property}}. ${need}`,
  };
  const partyLinkLine = how.link ? `Please complete the check here: ${how.link}` : how.providerSendsLink ? `${how.providerLabel} will email you a secure link.` : 'Please reply with clear photos of your passport or photocard driving licence, and of a bank statement or utility bill dated within the last three months showing your address.';
  return { template: 'id_check_request_party', context: { partyName: name, partyReason: reason[pc.role] ?? need, partyLinkLine, notOurClient: pc.role === 'donor' ? `We act only for ${client} and cannot advise you on the gift. You may wish to take independent legal advice.` : `We act only for ${client}.`, ...(pc.email ? { person: { name, email: pc.email } } : {}) } };
}

/** The name without what they are ("Susan Bennett (donor)" is Susan Bennett). */
export const personName = (label: string): string => label.replace(/\s*\([^)]*\)\s*$/, '');

/** Someone on the case who is not our client, so is written to at their own address: a donor, an attorney, a director, an executor. Null for a client. */
export function thirdPartyOf(s: MatterState, party: string | null | undefined): IdPartyCheck | null {
  const pc = party ? s.partyChecks[party] : null;
  return pc && !['buyer', 'seller', 'owner'].includes(pc.role) ? pc : null;
}
