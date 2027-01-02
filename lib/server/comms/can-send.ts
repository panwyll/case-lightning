/**
 * Whether a message can go at all, asked before a person's click is accepted (docs/spec/ui.md, "Every action says what
 * happened"). The send itself runs after the answer, so without this a row said Sent and the failure came back later as
 * an issue. Only what is certain is refused: nobody to write to, or no mailbox to write from.
 */
import type { SendTarget } from '../engine/send-preview';
import { queryOne } from '../db';
import { devMailboxOn } from '../dev-mailbox';
import { isSandboxMatter } from '../engine/sandbox';
import { commsDeps } from './adapters';
import { clientRecipients, forLender } from './client-comms';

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
export async function cannotSend(tenantId: string, matterId: string, role: string | null, how: { template?: string | null; byEmail?: boolean } = {}): Promise<string | null> {
  if (!role || !WHO[role]) return null;
  // A lender with a portal, or with no address, is a task to enter it there (engine/lender-route.ts): never refused.
  if (role === 'lender' && !how.byEmail) return null;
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
  const c = (how.template ? forLender(info, how.template) : info).contacts as Record<string, { email: string } | undefined>;
  const has = role === 'client' ? clientRecipients(info).length > 0 : !!c[role]?.email;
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
  send_completion_statement: 'client',
  send_contract_pack: 'seller_solicitor', send_draft_transfer: 'seller_solicitor', undertaking_discharged: 'seller_solicitor',
};

export async function assertCanSend(tenantId: string, matterId: string, role: string | null, how: { template?: string | null; byEmail?: boolean } = {}): Promise<void> {
  const why = await cannotSend(tenantId, matterId, role, how);
  if (why) throw Object.assign(new Error(why), { status: 422 });
}

/** The same buttons, as the step each belongs to: what its preview is built from. */
export const SEND_STEP: Record<string, string> = {
  request_terms: 'client_terms', request_tax_answers: 'tax_questions', request_proof_of_funds: 'proof_of_funds_request', send_report_on_title: 'report_on_title_send',
  send_contract_pack: 'contract_pack', send_draft_transfer: 'draft_transfer', undertaking_discharged: 'undertaking_discharge',
};

/**
 * A send that carries a form or a document is refused while its own preview says it cannot go (a deed not on the case, a
 * pack with a document missing, a draft with a blank in it): the row and the preview are the same check. What the preview
 * itself cannot build is left to the send.
 */
export async function assertSendReady(tenantId: string, matterId: string, target: SendTarget): Promise<void> {
  const { sendPreview } = await import('./send-preview');
  const p = await sendPreview(tenantId, matterId, target).catch((err) => { console.warn('[send] preview check', (err as Error).message); return null; });
  if (p?.problem) throw Object.assign(new Error(`Not sent. ${p.problem}`), { status: 409 });
  const missing = p?.items.find((x) => x.kind === 'unavailable' && /No longer on the case|no words yet/i.test(x.reason));
  if (missing) throw Object.assign(new Error(`Not sent. ${missing.label} is not on the case.`), { status: 409 });
}
