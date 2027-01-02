/**
 * The preview a person sees before a send from the Tasks list goes: the covering message exactly as it
 * would go (the same templates and contact details as the send) and the form or documents with it.
 * Built from `sendPlan` (engine/send-preview.ts); nothing is sent, filed or linked.
 */
import { APP_BASE } from '../../paths';
import { engine } from '../engine/adapters';
import { clientCopy } from '../engine/client-copy';
import { clientOverview } from '../engine/client-overview';
import { profileOf } from '../engine/transactions';
import { getPolicy } from '../policy';
import { localOnly } from '../local-demo';
import { clientBase } from '../portal-domain';
import { packContext, packMissing, packProblem } from '../engine/contract-pack';
import { draftTransferGaps, draftTransferProblem } from '../engine/draft-transfer';
import { LINK_PLACEHOLDER, sendPlan, type SendPreviewItem, type SendPreviewMessage, type SendPreviewView, type SendTarget } from '../engine/send-preview';
import { signedLabel, type MatterState, type SignedDocument } from '../engine/types';
import { idRequestMessage, personName, thirdPartyOf } from '../engine/id-request';
import { commsDeps } from './adapters';
import { PORTAL_LINE, ProductionClientComms, SURVEY_LINE, fileLinkBlock, withPortal } from './client-comms';
import { previewProposal } from './preview';
import { isSandboxMatter, sandboxCommsDeps } from '../engine/sandbox';
import { fundsAsk, openFundsIssues } from '../engine/service';

/** The plan, with what the send itself works out at the time: a further proof-of-funds round says what more is needed (requestProofOfFunds). */
function planFor(s: MatterState, target: SendTarget) {
  const plan = sendPlan(s, target);
  if (plan && 'step' in target && target.step === 'proof_of_funds_followup' && !plan.detail.noteToClient) {
    const note = openFundsIssues(s).map((i) => fundsAsk(i.title)).join('\n') || Object.values(s.proofOfFunds.queries ?? {}).filter((q) => q.status === 'draft').map((q) => `• ${q.question}`).join('\n');
    if (note) plan.detail = { ...plan.detail, noteToClient: note };
  }
  return plan;
}

const raw = (id: string) => `/api/v1/documents/${id}/raw`;
const contentOf = (doc: { extractedFacts?: unknown } | null): string => ((doc?.extractedFacts as { content?: string } | null)?.content ?? '');

/** The file-link block goes in before the portal line, as the send puts it (sendStatusUpdate adds the block, deliver adds the portal after it). */
function withLinkBlock(body: string, files: string[]): string {
  const block = fileLinkBlock({ url: LINK_PLACEHOLDER, files });
  const lines = body.split('\n');
  const leads = [PORTAL_LINE, SURVEY_LINE.exchanged, SURVEY_LINE.completed];
  const i = lines.findIndex((l) => leads.includes(l.trim()));
  if (i < 0 || i + 1 >= lines.length) return `${body.trimEnd()}\n\n${block}`;
  const lead = lines[i].trim();
  const url = lines[i + 1].trim();
  const rest = [...lines.slice(0, i), ...lines.slice(i + 2)].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  return withPortal(`${rest}\n\n${block}`, url, lead);
}

export async function sendPreview(tenantId: string, matterId: string, target: SendTarget): Promise<SendPreviewView | null> {
  const svc = engine();
  const s: MatterState = await svc.getState(tenantId, matterId);
  const plan = planFor(s, target);
  if (!plan) return null;
  const deps = (await isSandboxMatter(tenantId, matterId)) ? sandboxCommsDeps() : commsDeps();
  const comms = new ProductionClientComms(deps);
  const byLink = s.fileDelivery !== 'attachments';
  const src = 'decision' in target ? `decision:${target.decision}` : `step:${target.step}`;
  const items: SendPreviewItem[] = [];
  let message: SendPreviewMessage | null = null;
  let problem: string | null = null;
  let needsEmail: string | null = null;
  const detail = plan.detail;

  // The documents and forms first: the message names them.
  const fileNames: string[] = [];
  for (const it of plan.items) {
    if (it.kind === 'form') items.push({ kind: 'form', label: it.label, url: it.form === 'tax_questions' ? `${APP_BASE}/form-preview/tax?k=${detail.side === 'cgt' ? 'cgt' : 'sdlt'}` : `${APP_BASE}/form-preview/pof?m=${matterId}&src=${encodeURIComponent(src)}` });
    else if (it.kind === 'external') {
      const { idProviderLabel, idProviderSendsLink } = svc.idProviderOpts(tenantId);
      // A demo server's stand-in check is our own page: show it, as the client will see it.
      if (!idProviderSendsLink && localOnly()) { items.push({ kind: 'form', label: it.label, url: '/id-check/preview' }); continue; }
      items.push({ kind: 'unavailable', label: it.label, reason: `Done on ${idProviderLabel || it.provider}'s site, through the link in the message.` });
    } else if (it.kind === 'document') {
      const doc = await svc.getDocument(tenantId, matterId, it.documentId).catch(() => null);
      const name = it.fileName ?? doc?.fileName ?? null;
      fileNames.push(name ?? 'Document');
      items.push(doc ? { kind: 'document', label: name ?? it.label, fileName: name, url: raw(doc.id) } : { kind: 'unavailable', label: name ?? it.label, reason: 'No longer on the case.' });
    } else if (it.kind === 'contract_pack') {
      const pack = await svc.contractPack(tenantId, matterId, s);
      detail.context = { transaction: 'sale', ...packContext(pack) };
      // What is missing first: it is what stops the send.
      for (const p of [...pack].sort((a, b) => Number(a.files.length > 0 || !a.required) - Number(b.files.length > 0 || !b.required))) {
        if (!p.files.length) items.push({ kind: 'unavailable', label: p.label, reason: p.required ? 'Not on the case.' : 'Not on the case. The letter says it is to follow.', upload: { required: p.required } });
        for (const f of p.files) items.push({ kind: 'document', label: p.key === 'supporting' ? f.fileName.replace(/\.[a-z0-9]{2,5}$/i, '') : p.label, fileName: f.fileName, url: raw(f.id) });
      }
      const missing = packMissing(pack);
      if (missing.length) problem = packProblem(missing);
    } else if (it.kind === 'client_copy') {
      const doc = it.documentId ? await svc.getDocument(tenantId, matterId, it.documentId).catch(() => null) : null;
      const terms = detail.template === 'terms_request' ? await (await import('../doc-generate')).termsLetterText(tenantId, matterId, '') : undefined;
      if (terms === null) { problem = 'There is no client care letter to send yet.'; items.push({ kind: 'unavailable', label: it.label, reason: 'Your firm has no client care letter yet. Add your own under Doc Packs, or use the standard one.', addTemplate: 'Client care letter' }); continue; }
      const transfer = detail.template === 'draft_transfer' ? await svc.draftTransferLines(tenantId, matterId, s) : null;
      const gaps = transfer ? draftTransferGaps(transfer) : [];
      if (gaps.length) problem = draftTransferProblem(gaps);
      const text = transfer ? transfer.join('\n') : terms !== undefined ? terms : it.text?.trim() || clientCopy(contentOf(doc));
      fileNames.push(plan.action === 'report_on_title' ? 'Report on title.docx' : `${it.label}`);
      items.push(text.trim() ? { kind: 'text', label: it.label, text } : { kind: 'unavailable', label: it.label, reason: 'The draft has no words yet.' });
    }
  }

  if (plan.action === 'report_on_title') {
    const item = items.find((x) => x.kind === 'text') as Extract<SendPreviewItem, { kind: 'text' }> | undefined;
    const m = await comms.previewReportOnTitle({ tenantId, matterId, content: item?.text ?? '', link: byLink ? { url: LINK_PLACEHOLDER, files: ['Report on title.docx'] } : null });
    message = { kind: 'message', ...m };
  } else if (detail.kind === 'signing_pack') {
    const { previewSigningPack } = await import('../signing');
    const deeds = (detail.documents as SignedDocument[]) ?? [];
    const pack = await previewSigningPack({ tenantId, matterId, deeds, methods: s.signing.methods as Partial<Record<SignedDocument, 'wet' | 'electronic'>>, lender: s.mortgage?.facts?.lender ?? null });
    message = { kind: 'message', to: pack.to, address: pack.address, channel: pack.channel, subject: pack.subject, body: pack.body };
    for (const f of pack.files) {
      const label = `${signedLabel(f.deed, s.deedJob)}${f.electronic ? ' (Signed Electronically)' : ''}`;
      items.push(f.id ? { kind: 'document', label, fileName: f.fileName, url: raw(f.id) } : { kind: 'unavailable', label, reason: 'Not on the case yet. Add it under Documents.' });
    }
    const missing = pack.files.filter((f) => !f.id).map((f) => signedLabel(f.deed, s.deedJob).toLowerCase());
    if (missing.length) problem = `The ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not on the case yet, so the pack cannot go.`;
    else if (pack.noAddress) problem = "The firm's postal address is not set (Team page, Firm Details), so the client would not know where to send the signed originals.";
  } else if (detail.kind === 'tax_questions') {
    const cgt = detail.side === 'cgt';
    const m = await comms.previewStatusUpdate({ tenantId, matterId, template: cgt ? 'tax_questions_request_cgt' : 'tax_questions_request', context: { transaction: cgt ? 'sale' : 'purchase' } });
    message = { kind: 'message', ...m };
  } else if (detail.kind === 'id_check_request') {
    const party = typeof detail.party === 'string' ? detail.party : null;
    // The link itself is made when the check is asked for; a demo server's stand-in check has a working page to link to.
    const { idProviderSendsLink, idProviderLabel } = svc.idProviderOpts(tenantId);
    const link = idProviderSendsLink ? null : localOnly() ? `${(await clientBase(tenantId)).replace(/\/$/, '')}/id-check/preview` : LINK_PLACEHOLDER.replace('secure link', 'the check link');
    const { template, context } = idRequestMessage(s, party, { link, providerSendsLink: !!idProviderSendsLink, providerLabel: idProviderLabel ?? '' });
    const who = thirdPartyOf(s, party);
    if (who && !who.email) needsEmail = personName(who.label);
    message = { kind: 'message', ...(await comms.previewStatusUpdate({ tenantId, matterId, template, context: needsEmail ? { ...context, person: { name: needsEmail, email: 'no email address yet' } } : context })), ...(needsEmail ? { address: null } : {}) };
  } else {
    const reminderHours = await getPolicy(tenantId, 'clientReminderHours').catch(() => undefined);
    const pv = await previewProposal(tenantId, matterId, plan.action, detail, { overview: clientOverview(s, new Date(), { ...svc.idProviderOpts(tenantId), reminderHours }).text }).catch((e: unknown) => { problem = e instanceof Error ? e.message : 'The message could not be built.'; return null; });
    message = pv && pv.kind !== 'action' && fileNames.length && byLink && plan.action !== 'chase' ? { ...pv, body: withLinkBlock(pv.body, fileNames) } : pv;
  }
  // A demo server: a link made only when the message goes is shown as a working one, to the page the client would open.
  if (localOnly() && message && message.kind !== 'action') {
    const base = (await clientBase(tenantId)).replace(/\/$/, '');
    const formPage = `${base}${APP_BASE}/form-preview/pof?m=${matterId}&src=${encodeURIComponent(src)}`;
    message = { ...message, body: message.body.replace(/\[the form link, (?:made|created) when this is sent\]/g, formPage) };
  }
  const editable = 'decision' in target && message?.kind === 'message' && !['proof_of_funds_request', 'tax_questions', 'id_check_request', 'signing_pack'].includes(String(detail.kind ?? ''));
  return { needsEmail, message, items, problem, editable, note: detail.kind === 'id_check_request' ? 'The check costs the firm a fee.' : null };
}

/** What the proof-of-funds form shows the client, for its preview: the same fields the form's own GET returns, from the case. */
export async function pofFormPreview(tenantId: string, matterId: string, target: SendTarget) {
  const { queryOne } = await import('../db');
  const svc = engine();
  const s = await svc.getState(tenantId, matterId);
  const plan = planFor(s, target);
  const m = await queryOne<{ property_address: string; matter_ref: string; buyer_names: string[] | null; tenant_name: string }>(
    `select m.property_address, m.matter_ref, m.buyer_names, t.name as tenant_name from matter m join tenant t on t.id = m.tenant_id where m.id = $1 and m.tenant_id = $2`,
    [matterId, tenantId]
  );
  if (!m) throw Object.assign(new Error('Case not found.'), { status: 404 });
  const followUp = !!plan?.detail.followUpOf;
  const note = typeof plan?.detail.noteToClient === 'string' ? plan.detail.noteToClient : null;
  return {
    status: 'requested',
    preview: true,
    firmName: m.tenant_name,
    propertyAddress: m.property_address,
    matterRef: m.matter_ref,
    firstName: (m.buyer_names?.[0] ?? '').split(/\s+/)[0] || null,
    fullName: m.buyer_names?.[0] ?? null,
    coBuyers: (s.partyNames ?? m.buyer_names ?? []).slice(1),
    purchasePricePennies: s.purchasePricePennies ?? null,
    hasLender: s.hasLender ?? null,
    noteToClient: note,
    followUp,
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    round: followUp ? (s.proofOfFunds.rounds ?? 1) + 1 : 1,
    // The questions that go with this round: the drafted ones (they are sent with it).
    queries: Object.values(s.proofOfFunds.queries ?? {}).filter((q) => q.status === 'draft').map((q) => ({ id: q.id, question: q.question, transaction: q.transaction ? { date: q.transaction.date, description: q.transaction.description, amountPennies: q.transaction.amountPennies } : null })),
    previous: null,
  };
}
