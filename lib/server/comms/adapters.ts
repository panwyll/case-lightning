/**
 * Production CommsDeps: Postgres contacts + logging, WhatsApp Cloud API, Resend email,
 * the fee-earner's Graph mailbox, and routing to a person via a matter task +
 * notification. Everything is env-gated so the engine falls back to mocks cleanly.
 */
import { htmlToText, noEmDash } from '../text';
import { Resend } from 'resend';
import { isStandInEmail, realEmail } from '../../contact-email';
import { config, missingFor } from '../config';
import { query, queryOne } from '../db';
import { addAttachmentToMessage, createDraftMessage, sendMailTracked } from '../graph';
import { createTask } from '../tasks';
import { emitMatterEvent } from '../events';
import { addDraftReady } from '../worklist';
import { claudeLlm } from '../engine/llm';
import { WhatsAppClient } from './whatsapp';
import { holdForReply, sendUpdateNudge, whatsappFor, windowOpen } from './whatsapp-firm';
import { resolveCounterparty } from '../engine/counterparty';
import { ClientQaService, ProductionChaser, ProductionClientComms, type CommsDeps, type MailAttachment, type MatterContactInfo, type OutboundBase } from './client-comms';
import { holdOutgoing, placeHeld, statusOf, type HeldRow } from './outbound-hold';
import { devMailboxOn } from '../dev-mailbox';
import { sendHow, type SendHow } from './send-how';

export function whatsappConfigured(): boolean {
  return !!(config.whatsappPhoneNumberId && config.whatsappAccessToken);
}

let _wa: WhatsAppClient | null = null;
export function whatsappClient(): WhatsAppClient | null {
  if (!whatsappConfigured()) return null;
  if (!_wa) _wa = new WhatsAppClient({ phoneNumberId: config.whatsappPhoneNumberId!, accessToken: config.whatsappAccessToken!, appSecret: config.whatsappAppSecret, verifyToken: config.whatsappVerifyToken });
  return _wa;
}

export async function contactInfo(tenantId: string, matterId: string): Promise<MatterContactInfo> {
  const m = await queryOne<{ matter_ref: string; property_address: string; buyer_names: string[]; seller_names: string[] | null; transaction_type: string | null; assigned_to: string | null; created_by: string; completion_target_date: string | null; tenant_name: string; fee_name: string | null; deed_job: string | null }>(
    `select es.state->>'deedJob' as deed_job, m.matter_ref, m.property_address, m.buyer_names, m.seller_names, m.transaction_type, m.assigned_to, m.created_by, m.completion_target_date::text, t.name as tenant_name,
            coalesce(u.display_name, u.email) as fee_name
       from matter m join tenant t on t.id = m.tenant_id
       left join app_user u on u.id = coalesce(m.assigned_to, m.created_by)
       left join matter_engine_state es on es.matter_id = m.id
      where m.id = $1 and m.tenant_id = $2`,
    [matterId, tenantId]
  );
  if (!m) throw new Error('Matter not found.');
  const rows = await query<{ email: string; name: string | null; role: string; phone: string | null; whatsapp_opt_in: boolean }>(
    `select email, name, role, phone, whatsapp_opt_in from matter_contact where matter_id = $1 and tenant_id = $2 order by last_seen_at desc`,
    [matterId, tenantId]
  ).catch(() => []);
  // Someone with no address on file has none here (contact-email.ts), and comes after anyone in the same role who has.
  const contacts = rows.map((c) => ({ ...c, email: realEmail(c.email) ?? '' })).sort((a, b) => Number(!a.email) - Number(!b.email));
  const client = contacts.find((c) => c.role === 'CLIENT') ?? null;
  // The other side is a RESOLVER (addendum): external firm or walled-off internal matter,
  // either way just a name and an email to write to.
  const cp = await resolveCounterparty(tenantId, matterId).catch(() => null);
  const other = cp?.email ? { email: cp.email, name: cp.name } : contacts.find((c) => c.role === 'OTHER_SIDE') ?? null;
  const agent = contacts.find((c) => c.role === 'AGENT') ?? null;
  const lender = contacts.find((c) => c.role === 'LENDER') ?? null;
  const broker = contacts.find((c) => c.role === 'BROKER' && c.email) ?? null;
  const existingLender = contacts.find((c) => c.role === 'EXISTING_LENDER') ?? null;
  const managing = contacts.find((c) => c.role === 'MANAGING_AGENT') ?? null;
  const family = contacts.find((c) => c.role === 'FAMILY') ?? null;
  // Joint clients are all written to, and all greeted: "Anna and Ben".
  const clients = contacts.filter((c) => c.role === 'CLIENT' && c.email);
  const clientEmails = [...new Set(clients.map((c) => c.email.trim().toLowerCase()))];
  const onFile = (/_sale$/.test(m.transaction_type ?? '') ? m.seller_names : m.buyer_names) ?? m.buyer_names ?? [];
  const names = (clients.some((c) => c.name) ? clients.map((c) => c.name ?? '') : onFile).map((n) => n.trim().split(/\s+/)[0]).filter(Boolean);
  const firsts = [...new Set(names)];
  const firstName = firsts.length > 1 ? `${firsts.slice(0, -1).join(', ')} and ${firsts[firsts.length - 1]}` : firsts[0] ?? ((client?.name ?? m.buyer_names?.[0] ?? '').split(/\s+/)[0] || null);
  const { getFirmProfile, firmFooter } = await import('../firm');
  const footer = firmFooter(await getFirmProfile(tenantId));
  const { signatureFor } = await import('../signature');
  const signature = await signatureFor(tenantId, m.assigned_to ?? m.created_by).catch(() => null);
  return {
    matterRef: m.matter_ref,
    propertyAddress: m.property_address,
    // A firm that has not named itself yet signs as its conveyancer, never as the placeholder the account started with.
    firmName: /^Tenant-[0-9a-f-]{36}$/i.test(m.tenant_name ?? '') ? (m.fee_name ?? 'Your conveyancing team') : m.tenant_name,
    feeEarnerName: m.fee_name,
    feeEarnerUserId: m.assigned_to ?? m.created_by,
    clientFirstName: firstName,
    clientEmail: client?.email || null,
    clientEmails,
    transaction: /_sale$/.test(m.transaction_type ?? '') ? 'sale' : m.transaction_type === 'remortgage' ? 'remortgage' : m.transaction_type === 'transfer_of_equity' ? 'transfer' : m.transaction_type === 'deed_registration' ? 'deed' : 'purchase',
    job: m.transaction_type === 'deed_registration' ? m.deed_job : null,
    clientPhone: client?.phone ?? null,
    clientWhatsAppOptIn: !!client?.whatsapp_opt_in,
    footer,
    signature,
    contacts: {
      ...(other ? { seller_solicitor: { email: other.email, name: other.name } } : {}),
      ...(agent ? { estate_agent: { email: agent.email, name: agent.name } } : {}),
      ...(lender ? { lender: { email: lender.email, name: lender.name } } : {}),
      ...(broker ? { broker: { email: broker.email, name: broker.name } } : {}),
      ...(existingLender ? { existing_lender: { email: existingLender.email, name: existingLender.name } } : {}),
      ...(managing ? { managing_agent: { email: managing.email, name: managing.name } } : {}),
      ...(family ? { family: { email: family.email, name: family.name } } : {}),
    },
    completionDate: m.completion_target_date,
    clientNames: onFile.map((n) => n.trim()).filter(Boolean).join(' and ') || null,
  };
}

/** A Word document we produced (the report on title as sent), filed on the case and kept in storage. */
async function fileGeneratedDocx(tenantId: string, matterId: string, fileName: string, bytes: Buffer): Promise<void> {
  const { putBlob } = await import('../blob-store');
  const crypto = await import('node:crypto');
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const row = await queryOne<{ id: string }>(
    `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, hash_sha256, doc_type) values ($1,$2,'GENERATED',$3,$4,$5,$6,$7,'GENERATED_DOCUMENT') returning id`,
    [tenantId, matterId, `generated://report-on-title/${matterId}`, fileName, mime, bytes.length, crypto.createHash('sha256').update(bytes).digest('hex')]
  );
  if (row) await putBlob(tenantId, row.id, bytes, { mime });
}

/** The case's files a task chose to attach, read from the case (a file no longer there is left out). */
async function chosenFiles(how: SendHow | undefined): Promise<Array<{ name: string; bytes: Buffer; contentType: string }>> {
  if (!how?.attach.length) return [];
  const { fileBytes } = await import('../engine/file-finder');
  const out: Array<{ name: string; bytes: Buffer; contentType: string }> = [];
  for (const id of how.attach) { const f = await fileBytes(how.tenantId, id).catch(() => null); if (f) out.push(f); }
  return out;
}

/** A draft in the fee earner's Outlook, with its files: the person finishes and sends it there. Its id. */
async function outlookDraft(userId: string, to: string[], subject: string, bodyHtml: string, files: Array<{ name: string; bytes: Buffer; contentType: string }>): Promise<string | null> {
  const d = (await createDraftMessage(userId, subject, bodyHtml, to)) as { id?: string } | null;
  const id = d?.id ?? null;
  if (id) for (const f of files) await addAttachmentToMessage(userId, id, f.name, f.bytes, f.contentType);
  return id;
}

/** Send from a person's own mailbox: in two minutes (outbound-hold.ts), or now when it cannot wait. */
export async function sendFromMailbox(userId: string, to: string[], subject: string, bodyHtml: string, attachments: MailAttachment[] = []): Promise<{ messageId: string | null }> {
  if (!to.length || to.some((a) => isStandInEmail(a))) throw new Error('No email address on file for this contact. Add it to the case contacts, then try again.');
  const held = await holdOutgoing({ kind: 'mailbox', tenantId: null, fromUser: userId, to, subject, payload: { html: bodyHtml }, attachments });
  return { messageId: held ?? (await sendMailTracked(userId, to, subject, bodyHtml, attachments)).internetMessageId };
}

const resendClient = () => (config.resendApiKey && config.resendFromEmail ? new Resend(config.resendApiKey) : null);
async function viaResend(to: string[], subject: string, text: string, attachments?: MailAttachment[]): Promise<{ messageId: string | null }> {
  const r = await resendClient()!.emails.send({ from: config.resendFromEmail!, to, subject: noEmDash(subject, ': '), text: noEmDash(text), ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.name, content: a.bytes })) } : {}) });
  if (r.error) throw new Error(r.error.message);
  return { messageId: r.data?.id ?? null };
}

/** A message whose two minutes are up, by the way it was to go. */
export async function deliverHeld(row: HeldRow): Promise<{ messageId: string | null }> {
  const files = row.attachment_names.map((a, i) => ({ name: a.name, contentType: a.contentType, bytes: row.attachment_bytes[i] }));
  const p = row.payload as { html?: string; text?: string; body?: string; template?: string; params?: [string, string] };
  const to = row.recipients;
  switch (row.kind) {
    case 'mailbox':
      try { return { messageId: (await sendMailTracked(row.from_user!, to, row.subject ?? '', p.html ?? '', files)).internetMessageId }; }
      catch (err) { if (!resendClient()) throw err; return viaResend(to, row.subject ?? '', htmlToText(p.html), files); }
    case 'email': return viaResend(to, row.subject ?? '', p.text ?? '', files);
    case 'whatsapp': {
      const client = (await whatsappFor(row.tenant_id))?.client;
      if (!client) throw new Error('WhatsApp is not connected for this firm.');
      return client.sendText(to[0], p.body ?? '');
    }
    case 'whatsapp_nudge': {
      const r = await sendUpdateNudge(row.tenant_id, to[0], p.params ?? ['there', 'your case']);
      if (!r) throw new Error('The WhatsApp update template is not approved.');
      return r;
    }
    case 'whatsapp_reply': await holdForReply(row.tenant_id, row.matter_id, to[0], p.body ?? '', p.template ?? null); return { messageId: null };
  }
}

export function productionCommsDeps(): CommsDeps {
  const wa = whatsappClient();
  const resend = resendClient();
  // A demo server sends through the stand-in mailbox (dev-mailbox.ts): kept for the Emails sidebar, never delivered.
  const graphOk = missingFor('graph').length === 0 || devMailboxOn();
  return {
    contactInfo,
    portalLink: async (tenantId, matterId) => {
      const { featureOn } = await import('../features');
      if (!(await featureOn(tenantId, 'clientPortal'))) return null;
      const { ensurePortal } = await import('../client-portal');
      return ensurePortal(tenantId, matterId);
    },
    surveysOn: async (tenantId) => {
      const { featureOn } = await import('../features');
      return featureOn(tenantId, 'satisfactionSurveys');
    },
    renderReport: async (tenantId, matterId, body) => {
      const { renderReportOnTitleDocx } = await import('../doc-templates');
      const out = await renderReportOnTitleDocx(tenantId, matterId, body);
      // Kept on the case: the document as the client received it.
      await fileGeneratedDocx(tenantId, matterId, out.fileName, out.bytes).catch(() => {});
      return out;
    },
    // Each firm's own number (whatsapp-firm.ts), else the deployment's one number.
    whatsapp: {
      sendText: async (to, body, tenantId) => {
        const client = tenantId ? (await whatsappFor(tenantId))?.client : wa;
        if (!client) throw new Error('WhatsApp is not connected for this firm.');
        const held = tenantId ? await holdOutgoing({ kind: 'whatsapp', tenantId, fromUser: null, to: [to], subject: null, payload: { body: noEmDash(body) } }) : null;
        return held ? { messageId: held } : client.sendText(to, noEmDash(body));
      },
      available: async (tenantId) => !!(await whatsappFor(tenantId)),
      windowOpen: (tenantId, to) => windowOpen(tenantId, to),
      nudge: async (tenantId, to, params) => {
        // Only a firm whose template Meta has approved can write first: known now, so the message is not promised on WhatsApp.
        if ((await whatsappFor(tenantId))?.connection?.templateStatus !== 'APPROVED') return null;
        const held = await holdOutgoing({ kind: 'whatsapp_nudge', tenantId, fromUser: null, to: [to], subject: null, payload: { params } });
        return held ? { messageId: held } : sendUpdateNudge(tenantId, to, params);
      },
      hold: async (tenantId, matterId, to, body, template) => {
        if (!(await holdOutgoing({ kind: 'whatsapp_reply', tenantId, matterId, fromUser: null, to: [to], subject: null, payload: { body, template } }))) await holdForReply(tenantId, matterId, to, body, template);
      },
    },
    email: resend
      ? {
          send: async ({ to, subject, text, attachments, fromUserId }) => {
            const held = await holdOutgoing({ kind: 'email', tenantId: null, fromUser: fromUserId ?? null, to: [to].flat(), subject, payload: { text }, attachments });
            return held ? { messageId: held } : viaResend([to].flat(), subject, text, attachments);
          },
        }
      : null,
    mailbox: graphOk
      ? {
          send: async (userId, to, subject, bodyHtml, attachments) => {
            // As the task asked (send-how.ts): the case's files chosen on it, and Open In Outlook leaves a draft instead.
            const how = sendHow();
            const all = [...(attachments ?? []), ...(await chosenFiles(how))];
            if (how?.outlook) return { messageId: await outlookDraft(userId, Array.isArray(to) ? to : [to], subject, bodyHtml, all) };
            return sendFromMailbox(userId, [to].flat(), subject, bodyHtml, all);
          },
          draft: async (userId, to, subject, bodyHtml) => {
            return { messageId: await outlookDraft(userId, Array.isArray(to) ? to : [to], subject, bodyHtml, await chosenFiles(sendHow())) };
          },
        }
      : null,
    log: async (i) => {
      await query(
        `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status, guard) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
        [i.tenantId, i.matterId, i.direction, i.channel, i.address, i.template, i.subject ?? null, i.body, i.providerRef, statusOf(i.providerRef, i.status), i.guard === undefined ? null : JSON.stringify(i.guard)]
      ).catch(() => {});
      await placeHeld(i.providerRef, i.matterId);
    },
    routeToHuman: async (i) => {
      if (!i.matterId) return;
      const m = await queryOne<{ assigned_to: string | null; created_by: string }>(`select assigned_to, created_by from matter where id = $1 and tenant_id = $2`, [i.matterId, i.tenantId]);
      const userId = m?.assigned_to ?? m?.created_by;
      if (!userId) return;
      await createTask({ userId, tenantId: i.tenantId, role: 'CONVEYANCER', email: '', displayName: null }, i.matterId, { type: 'TASK', detail: `${i.title}: ${i.detail}`, assigneeUserId: userId, source: 'ASSISTANT' }).catch(() => {});
      await emitMatterEvent({ tenantId: i.tenantId, matterId: i.matterId, eventType: 'CLIENT_QUESTION_ROUTED', title: i.title, details: i.detail, notify: { kind: 'EMAIL_TRIAGED', headline: i.title, did: 'Sent the client a holding reply', action: 'Reply to the client personally', dedupKey: `client-q:${i.fromAddress}` } });
    },
    matterForAddress: async (tenantId, address) => {
      const digits = address.replace(/[^\d]/g, '');
      const r = await queryOne<{ matter_id: string }>(
        `select c.matter_id from matter_contact c join matter m on m.id = c.matter_id
          where c.tenant_id = $1 and m.status = 'OPEN' and c.role = 'CLIENT' and regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g') like '%' || right($2, 10)
          order by c.last_seen_at desc limit 1`,
        [tenantId, digits]
      ).catch(() => null);
      return r ? { matterId: r.matter_id } : null;
    },
    tenantForAddress: async (address) => {
      const digits = address.replace(/[^\d]/g, '');
      const r = await queryOne<{ tenant_id: string }>(
        `select tenant_id from matter_contact where role = 'CLIENT' and regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') like '%' || right($1, 10) order by last_seen_at desc limit 1`,
        [digits]
      ).catch(() => null);
      if (r) return r.tenant_id;
      // One of a firm's own people replying to an alert or their summary (staff-whatsapp.ts).
      const s = await queryOne<{ tenant_id: string }>(
        `select tenant_id from app_user where whatsapp_phone = $1 and access_removed_at is null and (whatsapp_confirmed_at is not null or whatsapp_confirm_code is not null) limit 1`,
        [digits]
      ).catch(() => null);
      return s?.tenant_id ?? null;
    },
    chaseMode: config.chaseMode,
    templateOverride: async (tenantId, key) => {
      const r = await query<{ id: string; subject_template: string | null; body_template: string }>(`select id, subject_template, body_template from template where tenant_id = $1 and name = $2 and category = 'Engine' and is_active = true and updated_at > created_at limit 1`, [tenantId, key]).catch(() => []);
      if (!r[0]) return null;
      // The outbound rules the firm switched off for its version (migration 149; none before it).
      const off = await query<{ rule_id: string }>(`select rule_id from template_rule_off where tenant_id = $1 and template_id = $2`, [tenantId, r[0].id]).catch(() => []);
      return { subject: r[0].subject_template ?? '', body: r[0].body_template, rulesOff: off.map((o) => o.rule_id) };
    },
    ackMode: config.ackMode,
    briefFor,
    outboundContext,
    onChaseDrafted: async (i) => {
      await addDraftReady({ tenantId: i.tenantId, matterId: i.matterId, dedupKey: `chase:${i.messageId ?? i.title}`, title: i.title, detail: i.detail, graphMessageId: i.messageId ?? undefined }).catch(() => {});
    },
  };
}

/**
 * The engine's account of a matter, for answering a client's "any update?" from the case
 * itself rather than from a leaflet. Imported at call time because engine/adapters.ts
 * already imports this module for its comms ports.
 */
async function briefFor(tenantId: string, matterId: string) {
  try {
    const [{ engine }, { caseBrief }] = await Promise.all([import('../engine/adapters'), import('../engine/brief')]);
    const state = await engine().getState(tenantId, matterId);
    return state.enrolled ? caseBrief(state) : null;
  } catch {
    return null; // not enrolled, or the engine is unavailable — fall back to the FAQ path
  }
}

export function commsConfigured(): boolean {
  return whatsappConfigured() || !!(config.resendApiKey && config.resendFromEmail) || missingFor('graph').length === 0;
}

/**
 * What the case holds, for the outbound rules on a send (engine/outbound-rules.ts): the engine's state, the matter
 * record, the fact register, and the firm's own names and address (never judged as a party). Loaded once per send;
 * anything that cannot be loaded is left out, and a rule with nothing to run on does not run.
 */
export async function outboundContext(tenantId: string, matterId: string): Promise<OutboundBase | null> {
  const [{ engine }, { PgDocumentRepository }, { loadCaseRecord }, { getFirmProfile, postalAddress }] = await Promise.all([import('../engine/adapters'), import('../engine/pg-documents'), import('../engine/crosscheck-run'), import('../firm')]);
  const [state, register, record, staff, firm] = await Promise.all([
    engine().getState(tenantId, matterId).then((s) => (s.enrolled ? s : null)).catch(() => null),
    new PgDocumentRepository().loadRegister(tenantId, matterId).catch(() => null),
    loadCaseRecord(tenantId, matterId).catch(() => null),
    query<{ name: string | null }>(`select coalesce(display_name, email) as name from app_user where tenant_id = $1`, [tenantId]).catch(() => []),
    getFirmProfile(tenantId).catch(() => null),
  ]);
  return {
    state,
    record,
    register: register?.facts ?? [],
    known: { others: [firm?.name ?? '', ...staff.map((x) => x.name ?? '')].filter(Boolean), addresses: firm ? (postalAddress(firm) ?? []).concat(firm.postcode ?? []) : [] },
  };
}

let _deps: CommsDeps | null = null;
export function commsDeps(): CommsDeps {
  if (!_deps) _deps = productionCommsDeps();
  return _deps;
}
export const clientComms = () => new ProductionClientComms(commsDeps());
export const chaser = () => new ProductionChaser(commsDeps());
export const clientQa = () => new ClientQaService(commsDeps(), config.anthropicApiKey ? claudeLlm() : null, { model: config.engineQaModel });
