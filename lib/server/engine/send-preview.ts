/**
 * What a send from the Tasks list carries, worked out from the case alone: the message the send would
 * make (an action and its detail, the same shape a proposal has, so `previewProposal` can render it)
 * and the form or documents that go with it. The route turns this into the preview a person sees
 * before Send; nothing here reads a database or sends anything.
 */
import { currentDetail } from './waiting-message';
import { profileOf } from './transactions';
import { signedLabel, deedSigned, deedsToSign, type MatterState, type SignedDocument } from './types';

/** What a send carries besides its covering message. Resolved to something viewable by the route. */
export type SendItem =
  /** A form the client fills in on our site (rendered from the real form page, read-only). */
  | { kind: 'form'; form: 'proof_of_funds' | 'tax_questions'; label: string }
  /** A file on the case, as it is. */
  | { kind: 'document'; label: string; documentId: string; fileName?: string | null }
  /** The client's copy of a document the engine drafted (the report on title, the completion statement): the words that go. */
  | { kind: 'client_copy'; label: string; documentId: string | null; text: string | null }
  /** The contract pack: each of its documents, picked from the case when the preview is built (contract-pack.ts). */
  | { kind: 'contract_pack'; label: string }
  /** A deed in the signing pack: whichever file on the case is that deed. */
  | { kind: 'deed'; label: string; deed: SignedDocument }
  /** Something that lives on someone else's site (the ID provider's check): named, not shown. */
  | { kind: 'external'; label: string; provider: string };

export interface SendPlan {
  /** The message, as a proposal's action and detail; `report_on_title` is the report's own covering email. */
  action: string;
  detail: Record<string, unknown>;
  items: SendItem[];
}

export type SendTarget = { decision: string } | { step: string };

/** A form or a document goes with this send (the row opens a preview before it goes). */
export function sendsFormOrDocument(action: string, detail: Record<string, unknown>): boolean {
  return itemsFor(action, detail, null).length > 0;
}

function itemsFor(action: string, detail: Record<string, unknown>, s: MatterState | null): SendItem[] {
  if (action !== 'client_update') return [];
  const kind = typeof detail.kind === 'string' ? detail.kind : null;
  if (kind === 'proof_of_funds_request') return [{ kind: 'form', form: 'proof_of_funds', label: 'Proof-Of-Funds Form' }];
  if (kind === 'tax_questions') return [{ kind: 'form', form: 'tax_questions', label: 'Tax Questions' }];
  if (kind === 'id_check_request') return [{ kind: 'external', label: 'ID Check', provider: typeof detail.provider === 'string' ? detail.provider : 'the ID provider' }];
  if (kind === 'signing_pack') {
    const docs = (Array.isArray(detail.documents) ? detail.documents : []) as SignedDocument[];
    return docs.filter((d) => !s || !deedSigned(s, d)).map((d) => ({ kind: 'deed' as const, label: signedLabel(d, s?.deedJob) ?? d, deed: d }));
  }
  const out: SendItem[] = [];
  const ids = Array.isArray(detail.attachFileIds) ? (detail.attachFileIds as string[]) : [];
  const names = Array.isArray(detail.attachFileNames) ? (detail.attachFileNames as string[]) : [];
  ids.forEach((id, i) => out.push({ kind: 'document', label: names[i] ?? 'Document', documentId: id, fileName: names[i] ?? null }));
  if (typeof detail.attachDocumentId === 'string') {
    const tpl = typeof detail.template === 'string' ? detail.template : '';
    out.push(tpl === 'completion_statement'
      ? { kind: 'client_copy', label: 'Completion Statement', documentId: detail.attachDocumentId, text: typeof detail.clientCopy === 'string' && detail.clientCopy.trim() ? detail.clientCopy : null }
      : { kind: 'document', label: 'Document', documentId: detail.attachDocumentId });
  }
  return out;
}

/** The plan for one send from the Tasks list: a proposal (approve) or a due step whose button sends. Null when it sends no form or document. */
export function sendPlan(s: MatterState, target: SendTarget): SendPlan | null {
  if ('decision' in target) {
    const pr = s.proposals[target.decision];
    if (!pr || pr.status !== 'pending') return null;
    return planOf(s, pr.action, currentDetail(s, new Date(), pr));
  }
  const key = target.step;
  if (key.startsWith('resend:')) {
    const pr = s.proposals[key.slice('resend:'.length)];
    return pr ? planOf(s, pr.action, currentDetail(s, new Date(), pr)) : null;
  }
  if (key === 'tax_questions') return planOf(s, 'client_update', { kind: 'tax_questions', side: profileOf(s.transactionType ?? 'freehold_purchase').side === 'seller' ? 'cgt' : 'sdlt' });
  if (key === 'client_terms') return { action: 'client_update', detail: { kind: 'terms', template: 'terms_request' }, items: [{ kind: 'client_copy', label: 'Client Care Letter', documentId: null, text: null }] };
  if (key === 'contract_pack') return { action: 'chase', detail: { kind: 'request', recipientRole: 'seller_solicitor', template: 'send_contract_pack', context: { transaction: 'sale' } }, items: [{ kind: 'contract_pack', label: 'Contract Pack' }] };
  // The confirmation that our undertaking is met: the letter itself, before it goes.
  if (key === 'undertaking_discharge') return { action: 'chase', detail: { kind: 'request', recipientRole: 'seller_solicitor', template: 'undertaking_discharged', context: { transaction: 'sale' } }, items: [] };
  if (key === 'draft_transfer') return { action: 'chase', detail: { kind: 'request', recipientRole: 'seller_solicitor', template: 'draft_transfer', context: { transaction: 'purchase' } }, items: [{ kind: 'client_copy', label: 'Draft Transfer (TR1)', documentId: null, text: null }] };
  if (key === 'proof_of_funds_request') return planOf(s, 'client_update', { kind: 'proof_of_funds_request' });
  if (key === 'proof_of_funds_followup') return planOf(s, 'client_update', { kind: 'proof_of_funds_request', followUpOf: s.proofOfFunds.requestId ?? 'previous' });
  if (key === 'report_on_title_send') {
    const r = s.reportOnTitle;
    return { action: 'report_on_title', detail: {}, items: [{ kind: 'client_copy', label: r.interim ? 'Report On Title (Interim)' : 'Report On Title', documentId: r.draftDocumentId, text: r.clientCopy?.trim() ? r.clientCopy : null }] };
  }
  return null;
}

function planOf(s: MatterState, action: string, detail: Record<string, unknown>): SendPlan | null {
  // A signing pack approved without naming its deeds sends everything still unsigned (service.sendSigningPack).
  const d = action === 'client_update' && detail.kind === 'signing_pack' && !(Array.isArray(detail.documents) && detail.documents.length) ? { ...detail, documents: deedsToSign(s) } : detail;
  const items = itemsFor(action, d, s);
  return items.length ? { action, detail: d, items } : null;
}

/** The step keys whose row button sends a form or a document (the rest of the due steps record or open a form). */
export function stepSendsFormOrDocument(s: MatterState, key: string): boolean {
  return !!sendPlan(s, { step: key });
}

/** The preview as the Tasks list shows it: the covering message, then each form or document that goes. */
export type SendPreviewMessage =
  | { kind: 'message' | 'form'; to: string; address: string | null; channel: 'whatsapp' | 'email' | 'draft' | 'none'; subject: string; body: string; note?: string | null }
  | { kind: 'action'; title: string; lines: string[] };
export type SendPreviewItem =
  /** A form on our site, rendered from the real page in preview mode (nothing can be submitted). */
  | { kind: 'form'; label: string; url: string }
  /** A file on the case: the document viewer opens `url` (/api/v1/documents/:id/raw). */
  | { kind: 'document'; label: string; fileName: string | null; url: string }
  /** The words of a document the engine wrote, as the client gets them. */
  | { kind: 'text'; label: string; text: string }
  /** Something that cannot be shown here, and why. */
  | { kind: 'unavailable'; label: string; reason: string; /** A standard document that can be added to the firm's templates from here. */ addTemplate?: string; /** It can be uploaded from here; `required`: nothing goes without it. */ upload?: { required: boolean } };
export interface SendPreviewView { /** An address the message cannot go without, asked for on the preview. */ needsEmail?: string | null; message: SendPreviewMessage | null; items: SendPreviewItem[]; /** What would stop the send (a deed not on file). */ problem: string | null; /** A proposal whose words can be changed before it goes. */ editable?: boolean; /** Worth knowing before Send (the check costs the firm a fee). */ note?: string | null }

/** A secure-link block with the link still to be made: the words the client gets, less the address. */
export const LINK_PLACEHOLDER = '[secure link, made when this is sent]';
