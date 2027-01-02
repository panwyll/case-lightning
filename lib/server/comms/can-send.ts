/**
 * Whether a message can go at all, asked before a person's click is accepted (docs/spec/ui.md, "Every action says what
 * happened"). The send itself runs after the answer, so without this a row said Sent and the failure came back later as
 * an issue. Only what is certain is refused: nobody to write to, or no mailbox to write from.
 */
import { queryOne } from '../db';
import { devMailboxOn } from '../dev-mailbox';
import { isSandboxMatter } from '../engine/sandbox';
import { commsDeps } from './adapters';
import { clientRecipients } from './client-comms';

const WHO: Record<string, string> = { client: 'the client', seller_solicitor: "the other side's solicitor", estate_agent: 'the estate agent', lender: 'the lender', broker: 'the mortgage broker', managing_agent: 'the managing agent', family: "the client's family" };

/** Who a proposal writes to; null where it writes to nobody, or to someone it names itself. */
export function recipientOf(action: string, detail: Record<string, unknown>): string | null {
  const ctx = (detail.context ?? {}) as Record<string, unknown>;
  if (detail.party || ctx.party || detail.person || ctx.person || detail.email) return null;
  if (action === 'client_update') return detail.kind === 'id_check_request' ? null : 'client';
  if (action === 'chase' || action === 'acknowledgement') return typeof detail.recipientRole === 'string' ? detail.recipientRole : null;
  if (action === 'counterparty_update') return detail.to === 'estate_agent' ? 'estate_agent' : 'seller_solicitor';
  return null;
}

/** Why it cannot go, in a sentence for the row; null when it can, or when that is not known. */
export async function cannotSend(tenantId: string, matterId: string, role: string | null): Promise<string | null> {
  if (!role || !WHO[role]) return null;
  // A rehearsal case writes to its own stand-in addresses.
  if (await isSandboxMatter(tenantId, matterId)) return null;
  const deps = commsDeps();
  const info = await deps.contactInfo(tenantId, matterId);
  if (role === 'client') {
    const wa = deps.whatsapp;
    if (info.clientPhone && wa && (!wa.available || (await wa.available(tenantId).catch(() => false)))) {
      if (info.clientWhatsAppOptIn || (wa.windowOpen && (await wa.windowOpen(tenantId, info.clientPhone).catch(() => false)))) return null;
    }
  }
  const c = info.contacts as Record<string, { email: string } | undefined>;
  const has = role === 'client' ? clientRecipients(info).length > 0 : !!(c[role]?.email || (role === 'lender' && c.existing_lender?.email));
  if (!has) return `Not sent: there is no email address for ${WHO[role]}. Add it to the case\'s contacts.`;
  if (deps.email) return null;
  const none = 'Not sent: no mailbox is connected for the fee earner on this case. Connect Microsoft 365 on the Team page.';
  if (!deps.mailbox || !info.feeEarnerUserId) return none;
  if (devMailboxOn()) return null;
  const u = await queryOne<{ ok: boolean }>(`select graph_refresh_token is not null or token_expires_at > now() as ok from app_user where id = $1`, [info.feeEarnerUserId]);
  return u && u.ok !== true ? none : null;
}

/** The buttons that send straight from a step, and who each writes to. */
export const STEP_SENDS: Record<string, string> = {
  request_terms: 'client', request_tax_answers: 'client', request_proof_of_funds: 'client', resend_proof_of_funds: 'client', request_deposit: 'client', send_report_on_title: 'client',
  send_contract_pack: 'seller_solicitor', send_draft_transfer: 'seller_solicitor', undertaking_discharged: 'seller_solicitor',
};

export async function assertCanSend(tenantId: string, matterId: string, role: string | null): Promise<void> {
  const why = await cannotSend(tenantId, matterId, role);
  if (why) throw Object.assign(new Error(why), { status: 422 });
}
