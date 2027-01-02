/**
 * Component #5 — client comms, wired to the engine ports.
 *
 *   ProductionClientComms  status updates (safe to automate) + sending the approved
 *                          report on title. WhatsApp when the client has opted in and
 *                          it is configured; email otherwise (Resend, or the fee-earner's
 *                          mailbox via Graph). Every message is logged in client_message.
 *   ProductionChaser       template chases to third parties from the fee-earner's
 *                          mailbox. ENGINE_CHASE_MODE=draft (default) leaves an Outlook
 *                          draft + worklist item; =send sends it.
 *   ClientQaService        inbound client questions: hard guard → FAQ → constrained
 *                          rephrase → validated → reply; anything else goes to a person
 *                          with a holding reply. Never answers about THIS transaction.
 *
 * The persistence and mail/whatsapp sending are behind small interfaces so the whole
 * layer is unit-tested with fakes.
 */
import { chatVersion } from './chat-version';
import { messageProblem } from './templates';
import { linkify, signedHtml, signedText, type Signature } from '../signature';
import { z } from 'zod/v4';
import type { ClientComms, DocumentRef, ThirdPartyChaser } from '../engine/ports';
import type { StructuredLlm } from '../engine/llm';
import { deedJob } from '../engine/deed-jobs';
import { ACKS, CHASES, CLIENT_UPDATES, PARTY_NOTICES, forTransaction, render, searchListOf, searchNameOf, type Template } from './templates';
import { classifyClientQuestion, FAQ, validateFaqReply, type FaqEntry, isStatusQuestion } from './guard';
import { clientStatusAnswer, type CaseBrief } from '../engine/brief';
import { outboundHoldReason, type CaseRecordLite, type OutboundCtx, type OutboundKind } from '../engine/outbound-rules';
import type { KnownDetails } from './details-check';
import type { RegisterFact } from '../engine/draft-check';
import type { MatterState } from '../engine/types';
import { sendHow } from './send-how';

// ───────────────────────────── dependencies ─────────────────────────────

/** What the case is, in a sentence: "purchase", "transfer of equity", "lease extension". */
const dealWord = (i: { transaction?: string; job?: string | null }): string => (i.transaction === 'deed' ? deedJob(i.job)?.word ?? 'matter' : i.transaction === 'transfer' ? 'transfer of equity' : i.transaction ?? 'purchase');

export interface MatterContactInfo {
  matterRef: string;
  propertyAddress: string;
  firmName: string;
  feeEarnerName: string | null;
  feeEarnerUserId: string | null;
  clientFirstName: string | null;
  clientEmail: string | null;
  /** Every client on the case with an email address (joint buyers, co-owners): client emails go to all of them. */
  clientEmails?: string[];
  /** What kind of case, for the words: purchase, sale, remortgage or transfer (of equity). */
  transaction?: 'purchase' | 'sale' | 'remortgage' | 'transfer' | 'deed';
  /** A deed or registration on its own: which (deed-jobs.ts). */
  job?: string | null;
  clientPhone: string | null;
  clientWhatsAppOptIn: boolean;
  /** Third parties by role, for chases. */
  contacts: Partial<Record<'seller_solicitor' | 'estate_agent' | 'lender' | 'broker' | 'managing_agent' | 'family' | 'existing_lender', { email: string; name: string | null }>>;
  completionDate: string | null;
  /** Our clients' full names, for a letter to someone who knows them by name (their broker). */
  clientNames?: string | null;
  /** Set when this message is to someone other than the client. */
  person?: PersonTo | null;
  /** Lines under the signature: address, phone, SRA status (empty until the firm sets them). */
  footer?: string;
  /** The fee earner's email signature over the firm's details (lib/server/signature.ts). */
  signature?: Signature | null;
}

/** A named person who is not the client (a gift donor's ID check): the message is theirs, at their own address, and never carries the client's portal. */
export interface PersonTo { name: string; email: string }
const personIn = (context: Record<string, unknown>): PersonTo | null => {
  const p = context.person as Partial<PersonTo> | undefined;
  return p && typeof p.name === 'string' && typeof p.email === 'string' && p.email ? { name: p.name, email: p.email } : null;
};
/**
 * A remortgage has two lenders: redemption and discharge are the one being paid off, everything else the new one. With no
 * address for the lender being paid off nothing goes, rather than going to the wrong lender.
 */
export const forLender = (info: MatterContactInfo, template: string): MatterContactInfo => {
  if (!/^(request|chase)_(redemption_statement|discharge)/.test(template)) return info;
  const { lender, existing_lender, ...rest } = info.contacts;
  const to = existing_lender ?? (info.transaction === 'remortgage' ? undefined : lender);
  return { ...info, contacts: { ...rest, ...(to ? { lender: to } : {}) } };
};
const asPerson = (info: MatterContactInfo, p: PersonTo | null): MatterContactInfo => (p ? { ...info, person: p, clientFirstName: p.name.split(/\s+/)[0] || p.name, clientEmail: p.email, clientEmails: [p.email], clientPhone: null, clientWhatsAppOptIn: false } : info);

/** A person's edit replaces the template's words; the guard still reads what actually goes. */
function applyOverride<R extends { subject: string; body: string; missing: string[] }>(r: R, o?: { subject?: string | null; body?: string | null } | null): R {
  if (!o || (!o.subject?.trim() && !o.body?.trim())) return r;
  return { ...r, subject: o.subject?.trim() || r.subject, body: o.body?.trim() || r.body, missing: [] };
}

/** The firm's footer under the signature, once: a template the firm edited may already carry it. */
function withFooter(body: string, info: MatterContactInfo): string {
  const f = info.footer?.trim();
  if (!f || body.includes(f.split('\n')[0])) return body;
  return `${body.trimEnd()}\n\n${f}`;
}

/** A file sent with an email (the report on title as a Word document). */
export interface MailAttachment { name: string; bytes: Buffer; contentType: string }

export interface CommsDeps {
  /** The approved report on title as the firm's Word document (their Doc Packs template), and kept on the case. */
  renderReport?(tenantId: string, matterId: string, body: string): Promise<{ bytes: Buffer; fileName: string }>;
  contactInfo(tenantId: string, matterId: string): Promise<MatterContactInfo>;
  whatsapp: {
    sendText(to: string, body: string, tenantId?: string): Promise<{ messageId: string | null }>;
    /** Whether this firm has WhatsApp at all. Absent: yes. */
    available?(tenantId: string): Promise<boolean>;
    /** The client wrote to the firm on WhatsApp within Meta's 24 hours, so the firm may write freely. Absent: open for an opted-in client. */
    windowOpen?(tenantId: string, to: string): Promise<boolean>;
    /** Outside the 24 hours: the approved template telling them there is an update ([first name, what it is about]); null when none is approved. */
    nudge?(tenantId: string, to: string, params: [string, string]): Promise<{ messageId: string | null } | null>;
    /** Keep the message for them until they reply, then it goes on WhatsApp. */
    hold?(tenantId: string, matterId: string, to: string, body: string, template: string): Promise<void>;
  } | null;
  email: { send(input: { to: string | string[]; subject: string; text: string; fromUserId?: string | null; attachments?: MailAttachment[] }): Promise<{ messageId: string | null }> } | null;
  /** Fee-earner mailbox: send now, or create a draft (returns the draft/message id). */
  mailbox: { send(userId: string, to: string | string[], subject: string, bodyHtml: string, attachments?: MailAttachment[]): Promise<{ messageId: string | null }>; draft(userId: string, to: string, subject: string, bodyHtml: string): Promise<{ messageId: string | null }> } | null;
  log(input: { tenantId: string; matterId: string | null; direction: 'OUT' | 'IN'; channel: string; address: string | null; template: string | null; subject?: string | null; body: string; providerRef: string | null; status: string; guard?: unknown }): Promise<void>;
  /** Put something in front of a person (a task + notification on the matter). */
  routeToHuman(input: { tenantId: string; matterId: string | null; title: string; detail: string; fromAddress: string }): Promise<void>;
  /** Find the matter a client address belongs to (inbound). */
  matterForAddress(tenantId: string, address: string): Promise<{ matterId: string } | null>;
  /** Tenant for an inbound address when the webhook is shared across firms. */
  tenantForAddress(address: string): Promise<string | null>;
  chaseMode: 'draft' | 'send';
  /** The firm's own wording for a built-in template (Email Templates, by key); null = use the built-in. */
  templateOverride?(tenantId: string, key: string): Promise<{ subject: string; body: string; /** Outbound rules the firm switched off for this template, with a reason (template_rule_off). */ rulesOff?: string[] } | null>;
  /** Acknowledgements go out at once or not at all; a drafted one defeats its purpose. */
  ackMode?: 'send' | 'off';
  /** The case's client portal link (made the first time it is needed); it goes at the foot of every message to the client. */
  portalLink?(tenantId: string, matterId: string): Promise<string | null>;
  /** Whether the firm asks clients how we did (the exchange and completion messages then ask, linking to the portal's rating). */
  surveysOn?(tenantId: string): Promise<boolean>;
  /** The engine's account of a matter, for answering "any update?" from the case itself. */
  briefFor?(tenantId: string, matterId: string): Promise<CaseBrief | null>;
  onChaseDrafted?(input: { tenantId: string; matterId: string; messageId: string | null; title: string; detail: string }): Promise<void>;
  /** What the case holds, loaded once per send for the outbound rules (engine/outbound-rules.ts): the state, the record, the register, the firm's names. */
  outboundContext?(tenantId: string, matterId: string): Promise<OutboundBase | null>;
}

/** The case as the outbound rules read it. */
export interface OutboundBase { state: MatterState | null; record: CaseRecordLite | null; register: RegisterFact[]; known?: Partial<KnownDetails> }

/** Names the contact record holds that may appear in a message and are never judged: the firm, its fee earner, the contacts, the client's first names. */
const infoNames = (info: MatterContactInfo): string[] => [info.firmName, info.feeEarnerName ?? '', info.clientFirstName ?? '', ...Object.values(info.contacts).map((c) => c?.name ?? ''), info.signature ? JSON.stringify(info.signature).replace(/[{}":,]/g, ' ') : ''].filter(Boolean);

/**
 * The outbound rules on a message about to go (after the message guard): a 'hold' problem throws MessageHeldError, so
 * the send becomes a send_failed task with the reason, exactly like the guard.
 */
async function holdUnlessRulesPass(deps: CommsDeps, tenantId: string, matterId: string, info: MatterContactInfo, kind: OutboundKind, r: { subject: string; body: string }, extra: Partial<OutboundCtx> = {}): Promise<void> {
  const base = deps.outboundContext ? await deps.outboundContext(tenantId, matterId).catch(() => null) : null;
  const record: CaseRecordLite = base?.record ?? { matterRef: info.matterRef, propertyAddress: info.propertyAddress, purchasePricePennies: null, buyerNames: [], sellerNames: [] };
  const ctx: OutboundCtx = {
    subject: r.subject,
    text: r.body,
    state: base?.state ?? null,
    record: { ...record, matterRef: record.matterRef ?? info.matterRef, propertyAddress: record.propertyAddress ?? info.propertyAddress },
    register: base?.register ?? [],
    known: { ...(base?.known ?? {}), others: [...(base?.known?.others ?? []), ...infoNames(info)] },
    ...extra,
  };
  // Written from a firm template with rules switched off for it (Email Templates, outbound.md §0.3): those rules are
  // skipped for its sends. Not when a person rewrote the words: the firm agreed to the template's wording, not to theirs.
  const skip = extra.template && !extra.edited && deps.templateOverride ? (await deps.templateOverride(tenantId, extra.template).catch(() => null))?.rulesOff ?? [] : [];
  const why = outboundHoldReason(kind, ctx, skip);
  if (why) throw new MessageHeldError(why);
}
const clientTo = (info: MatterContactInfo) => [{ role: 'client', addresses: [...clientRecipients(info), ...(info.clientPhone ? [info.clientPhone] : [])] }];
const edited = (o?: { subject?: string | null; body?: string | null } | null) => !!(o && (o.subject?.trim() || o.body?.trim()));

const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
const toHtml = (text: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5">${linkify(escapeHtml(text)).replace(/\n/g, '<br>')}</div>`;
/** An email as it goes: signed with the fee earner's signature (Graph sends carry no Outlook signature), or with the plain firm footer when none was built. */
/** A secure link to files, as it reads in the email: the files by name, the link, and how it opens. */
export interface FileLink { url: string; files: string[] }
export const fileLinkBlock = (l: FileLink): string => `${l.files.length === 1 ? l.files[0] : l.files.map((f) => `• ${f}`).join('\n')}\n${l.url}\n(The link asks for a code, which we email to you when you open it.)`;
const emailHtml = (text: string, info: MatterContactInfo): string => (info.signature ? signedHtml(text, info.signature) : toHtml(withFooter(text, info)));
const emailText = (text: string, info: MatterContactInfo): string => (info.signature ? signedText(text, info.signature) : withFooter(text, info));

// ───────────────────────────── status updates ─────────────────────────────

/** The built-in template, unless the firm has rewritten it under Email Templates. */
async function resolveTemplate(deps: CommsDeps, tenantId: string, t: Template): Promise<Template> {
  const o = deps.templateOverride ? await deps.templateOverride(tenantId, t.key).catch(() => null) : null;
  if (!o) return t;
  // A field the firm's version uses that the built-in does not (an older version's {{status}}) is not filled by anything:
  // it is required, so the message is held with the reason instead of going out with a blank.
  const fields = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
  const builtIn = new Set([...fields(t.subject), ...fields(t.body)]);
  const own = [...new Set([...fields(o.subject || ''), ...fields(o.body || '')])].filter((f) => !builtIn.has(f));
  return { ...t, subject: o.subject || t.subject, body: o.body || t.body, requires: [...new Set([...t.requires, ...own])] };
}

/** A message exactly as it would go: who it is addressed to, on which channel, with the subject and body. Nothing sent, nothing logged. */
export interface MessagePreview { to: string; address: string | null; channel: 'whatsapp' | 'email' | 'draft' | 'none'; subject: string; body: string }

/** Who a client email goes to: every client with an address, the first client when only that is known. */
export const clientRecipients = (info: MatterContactInfo): string[] => (info.clientEmails?.length ? info.clientEmails : info.clientEmail ? [info.clientEmail] : []);
const clientAddress = (info: MatterContactInfo): { address: string | null; channel: MessagePreview['channel'] } =>
  info.clientPhone && info.clientWhatsAppOptIn ? { address: info.clientPhone, channel: 'whatsapp' } : clientRecipients(info).length ? { address: clientRecipients(info).join(', '), channel: 'email' } : { address: null, channel: 'none' };
const clientLine = (info: MatterContactInfo): string => info.person ? `${info.person.name} · ${info.person.email}` : `${info.clientFirstName ? `${info.clientFirstName} (the client)` : 'the client'}${clientAddress(info).address ? ` · ${clientAddress(info).address}` : ' · no address on the case'}`;

/** The "where things stand" tail goes in before the sign-off, when there is one. */
const withOverview = (body: string, context: Record<string, unknown>): string => {
  const ov = typeof context.overview === 'string' ? context.overview.trim() : '';
  if (!ov) return body;
  const cut = body.lastIndexOf('\n\n');
  return cut > 0 ? `${body.slice(0, cut)}\n\n${ov}${body.slice(cut)}` : `${body}\n\n${ov}`;
};

/** The portal line goes in before the sign-off (a short last paragraph), or at the end. */
export const PORTAL_LINE = 'Your portal:';
/** A template that links into the portal itself (the tax questions: {{portalUrl}}#tax) gets the case's portal link. */
const withPortalUrl = (t: { subject: string; body: string }, context: Record<string, unknown>, portal: string | null): Record<string, unknown> => (portal && `${t.subject}${t.body}`.includes('{{portalUrl}}') ? { ...context, portalUrl: portal } : context);
/** The messages that ask for a rating: the client's exchange and completion updates, whatever the kind of case. */
const SURVEY_ASK = /^(exchanged|completed)(__\w+)?$/;
export const SURVEY_LINE = { exchanged: 'How are we doing so far? Tell us in one tap:', completed: 'How did we do? One question, and it helps us a lot:' };
export function withPortal(body: string, url: string, lead: string = PORTAL_LINE): string {
  const line = `${lead}\n${url}`;
  const cut = body.trimEnd().lastIndexOf('\n\n');
  const last = cut > 0 ? body.trimEnd().slice(cut + 2) : '';
  return cut > 0 && last.length <= 60 && !/https?:\/\//.test(last) ? `${body.trimEnd().slice(0, cut)}\n\n${line}\n\n${last}` : `${body.trimEnd()}\n\n${line}`;
}

/**
 * The greeting to another firm, as conveyancers write it: "Dear Colleagues" to the other side's solicitors and
 * "Dear Sir or Madam" to a lender, an agent or any other organisation. Never the contact's name: it is usually the
 * firm's ("Dear Kirkstall Law LLP"), and a firm's name and a person's cannot be told apart.
 */
export function salutationFor(role: string, _name?: string | null): string {
  return role === 'seller_solicitor' || role === 'other_side' ? 'Colleagues' : 'Sir or Madam';
}

export class ProductionClientComms implements ClientComms {
  readonly name = 'client-comms';
  constructor(private deps: CommsDeps) {}

  /** The variables a client message fills from (public for the template preview). */
  vars(info: MatterContactInfo, context: Record<string, unknown>): Record<string, string> {
    const payload = (context.payload ?? {}) as Record<string, unknown>;
    const searchType = typeof payload.searchType === 'string' ? payload.searchType : '';
    // Every string the engine put in the context is a variable (a progress update's done / doneLine / status / next / targetNote); the named ones below take precedence.
    const fromContext = Object.fromEntries(Object.entries(context).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
    return {
      ...fromContext,
      firstName: info.clientFirstName ?? 'there',
      property: info.propertyAddress,
      firmName: info.feeEarnerName && info.feeEarnerName.trim().toLowerCase() === (info.firmName ?? '').trim().toLowerCase() ? '' : info.firmName,
      feeEarner: info.feeEarnerName ?? info.firmName,
      searchName: searchType ? searchNameOf(searchType) : 'search',
      searchList: (() => { const codes = Array.isArray(context.searches) ? (context.searches as string[]) : Array.isArray(payload.requiredSearches) ? (payload.requiredSearches as string[]) : null; return codes?.length ? searchListOf(codes) : 'the local authority, drainage and water and environmental searches'; })(),
      completionDate: typeof payload.completionDate === 'string' ? payload.completionDate : info.completionDate ?? 'the agreed date',
      // What the case is, from the case itself (an engine context saying 'purchase' for any non-sale is not trusted over it).
      transaction: info.transaction === 'deed' || info.transaction === 'transfer' ? dealWord(info) : info.transaction ?? (typeof context.transaction === 'string' ? context.transaction : 'purchase'),
      // "Your purchase of 14 Oak Street", "Your transfer of equity in 14 Oak Street".
      dealOf: info.transaction === 'transfer' ? 'transfer of equity in' : info.transaction === 'deed' ? `${dealWord(info)} at` : `${info.transaction ?? 'purchase'} of`,
      waitingOn: typeof context.waitingOn === 'string' ? context.waitingOn : '',
      waitingFor: typeof context.waitingFor === 'string' ? context.waitingFor : '',
      nextChaseNote: typeof context.nextChase === 'string' && context.nextChase ? ` and will chase again on ${context.nextChase} if we have not heard` : ' and will keep following it up',
      formUrl: typeof context.formUrl === 'string' ? context.formUrl : '',
      noteToClient: typeof context.noteToClient === 'string' ? context.noteToClient : '',
    };
  }

  /**
   * Channel choice. WhatsApp when the client wrote on it within Meta's 24 hours (a reply goes back where they wrote), or
   * when they opted in and the window is open. Opted in but outside the window: Meta allows only an approved template,
   * so that tells them there is an update, the message is held until they reply, and email carries it meanwhile.
   * Otherwise email; otherwise nothing to send to.
   */
  private async deliver(tenantId: string, matterId: string, info: MatterContactInfo, template: string, subject: string, text: string, attachments: MailAttachment[] = []): Promise<{ channel: 'whatsapp' | 'email' | 'mock'; messageId: string | null; address: string | null }> {
    // Every message to the client carries their portal: where things stand, what we need, their documents.
    const portal = this.deps.portalLink && !info.person ? await this.deps.portalLink(tenantId, matterId).catch(() => null) : null;
    // The exchange and completion messages (every kind of case) ask how we did, with the link to the one-tap rating.
    const ask = portal && SURVEY_ASK.test(template) && this.deps.surveysOn ? await this.deps.surveysOn(tenantId).catch(() => false) : false;
    const body = portal && !text.includes(portal) ? withPortal(text, portal, ask ? (template.startsWith('completed') ? SURVEY_LINE.completed : SURVEY_LINE.exchanged) : undefined) : text;
    // Open In Outlook on the task (send-how.ts): an email draft in the fee earner's Outlook, never WhatsApp or a sender.
    const outlook = !!sendHow()?.outlook;
    const wa = outlook ? null : this.deps.whatsapp;
    const phone = info.clientPhone;
    let nudged: { messageId: string | null } | null = null;
    // WhatsApp carries a short version (chat-version.ts) and the email the whole message; with no email address for the
    // client, WhatsApp carries the whole message.
    const hasEmail = clientRecipients(info).length > 0;
    const chat = hasEmail ? chatVersion({ subject, body, signer: info.feeEarnerName, firm: info.firmName, property: info.propertyAddress }) : body;
    let onWhatsApp: { messageId: string | null } | null = null;
    if (wa && phone && (!wa.available || (await wa.available(tenantId).catch(() => false)))) {
      const open = wa.windowOpen ? await wa.windowOpen(tenantId, phone).catch(() => false) : info.clientWhatsAppOptIn;
      if (open) {
        try {
          const r = await wa.sendText(phone, chat, tenantId);
          await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'whatsapp', address: phone, template, subject, body: chat, providerRef: r.messageId, status: 'SENT' });
          if (!hasEmail) return { channel: 'whatsapp', messageId: r.messageId, address: phone };
          onWhatsApp = r;
        } catch (err) {
          await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'whatsapp', address: phone, template, subject, body, providerRef: null, status: `FAILED: ${(err as Error).message}` });
        }
      } else if (info.clientWhatsAppOptIn && wa.nudge && wa.hold) {
        try {
          const about = `${info.transaction ?? 'purchase'} of ${(info.propertyAddress ?? '').split(',')[0] || 'your property'}`;
          nudged = await wa.nudge(tenantId, phone, [info.clientFirstName || 'there', about]);
          if (nudged) {
            await wa.hold(tenantId, matterId, phone, chat, template);
            await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'whatsapp', address: phone, template: 'conveyi_case_update', subject, body: `Told them there is an update (the message goes when they reply): ${subject}`, providerRef: nudged.messageId, status: 'SENT' });
          }
        } catch (err) {
          await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'whatsapp', address: phone, template: 'conveyi_case_update', subject, body, providerRef: null, status: `FAILED: ${(err as Error).message}` });
          nudged = null;
        }
      }
    }
    const to = clientRecipients(info);
    const address = to.join(', ');
    if (to.length) {
      // The client hears from their conveyancer: the fee earner's own mailbox first. A transactional sender is only the
      // fallback when no mailbox is connected, and it says so on the record.
      if (this.deps.mailbox && info.feeEarnerUserId) {
        try {
          const r = await this.deps.mailbox.send(info.feeEarnerUserId, to, subject, emailHtml(body, info), attachments);
          await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'email', address, template, subject, body, providerRef: r.messageId, status: outlook ? 'DRAFTED' : 'SENT' });
          // They heard on WhatsApp (the short version) and have the whole message by email: WhatsApp is where they heard.
          if (onWhatsApp && phone) return { channel: 'whatsapp', messageId: onWhatsApp.messageId, address: phone };
          return { channel: 'email', messageId: r.messageId, address };
        } catch (err) {
          if (!this.deps.email || outlook) throw err;
          await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'email', address, template, subject, body, providerRef: null, status: `FAILED: mailbox: ${(err as Error).message}; falling back to the transactional sender` });
        }
      }
      if (outlook) throw new Error('Open In Outlook needs the fee earner\'s Outlook connected to CONVEYi.');
      if (this.deps.email) {
        const r = await this.deps.email.send({ to, subject, text: emailText(body, info), fromUserId: info.feeEarnerUserId });
        await this.deps.log({ tenantId, matterId, direction: 'OUT', channel: 'email', address, template, subject, body, providerRef: r.messageId, status: 'SENT' });
        if (onWhatsApp && phone) return { channel: 'whatsapp', messageId: onWhatsApp.messageId, address: phone };
        return { channel: 'email', messageId: r.messageId, address };
      }
    }
    // No email for them: the update template went, and the message waits for their reply on WhatsApp.
    if (nudged && phone) return { channel: 'whatsapp', messageId: nudged.messageId, address: phone };
    if (onWhatsApp && phone) return { channel: 'whatsapp', messageId: onWhatsApp.messageId, address: phone };
    if (to.length) throw new Error('No email sender configured.');
    throw new Error('No client channel available (no opted-in WhatsApp number and no email address).');
  }

  /** The status update exactly as sendStatusUpdate would send it. */
  async previewStatusUpdate(input: { tenantId: string; matterId: string; template: string; context: Record<string, unknown> }): Promise<MessagePreview> {
    const info = asPerson(await this.deps.contactInfo(input.tenantId, input.matterId), personIn(input.context));
    const base = forTransaction(CLIENT_UPDATES, input.template, info.transaction);
    if (!base) throw new Error(`Unknown client update template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, base);
    const portal = this.deps.portalLink && !info.person ? await this.deps.portalLink(input.tenantId, input.matterId).catch(() => null) : null;
    const r = render(t, this.vars(info, withPortalUrl(t, input.context, portal)));
    const body = withOverview(r.body, input.context);
    const ask = portal && SURVEY_ASK.test(t.key) && this.deps.surveysOn ? await this.deps.surveysOn(input.tenantId).catch(() => false) : false;
    return { to: clientLine(info), ...clientAddress(info), subject: r.subject, body: portal && !body.includes(portal) ? withPortal(body, portal, ask ? (t.key.startsWith('completed') ? SURVEY_LINE.completed : SURVEY_LINE.exchanged) : undefined) : body };
  }

  async sendStatusUpdate(input: { tenantId: string; matterId: string; template: string; context: Record<string, unknown>; override?: { subject?: string | null; body?: string | null } | null; attachments?: MailAttachment[]; link?: FileLink | null; document?: { kind: 'completion_statement'; content: string } | null }) {
    const info = asPerson(await this.deps.contactInfo(input.tenantId, input.matterId), personIn(input.context));
    const base = forTransaction(CLIENT_UPDATES, input.template, info.transaction);
    if (!base) throw new Error(`Unknown client update template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, base);
    const portalForVars = `${t.subject}${t.body}`.includes('{{portalUrl}}') && this.deps.portalLink ? await this.deps.portalLink(input.tenantId, input.matterId).catch(() => null) : null;
    const r = applyOverride(render(t, this.vars(info, withPortalUrl(t, input.context, portalForVars))), input.override);
    if (r.missing.length) throw new Error(`Template ${t.key} missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    // An edited message is sent as the person wrote it; the "where things stand" tail is only added to the template's own words.
    const body = input.override?.body?.trim() ? r.body : withOverview(r.body, input.context);
    const text = input.link ? `${body}\n\n${fileLinkBlock(input.link)}` : body;
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'client_message', { subject: r.subject, body: text }, { template: t.key, edited: edited(input.override), recipients: clientTo(info) });
    // A document the engine drafted goes with it (the completion statement): its own rules, read with the covering message.
    if (input.document) await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, input.document.kind, { subject: '', body: input.document.content }, { message: { subject: r.subject, body: text }, template: t.key, edited: edited(input.override) });
    return this.deliver(input.tenantId, input.matterId, info, t.key, r.subject, text, input.attachments ?? []);
  }

  /** Only ever reached after the engine's approval invariant (assertCanSendReport). Email only — a report is a document, not a chat message. */
  async sendReportOnTitle(input: { tenantId: string; matterId: string; draftDocument: DocumentRef; link?: FileLink | null }) {
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const content = (input.draftDocument.extractedFacts as { content?: string } | null)?.content ?? '';
    if (!content) throw new Error('Report draft has no content to send.');
    const to = clientRecipients(info);
    const address = to.join(', ');
    if (!to.length) throw new Error('No client email address on the matter.');
    const subject = reportSubject(info);
    // The report goes as the firm's Word document (their letterhead, from Doc Packs); the email is the covering note.
    // As a secure link (the default), or the Word document attached for a client who asked for attachments.
    const doc = !input.link && this.deps.renderReport ? await this.deps.renderReport(input.tenantId, input.matterId, content) : null;
    const attachments: MailAttachment[] = doc ? [{ name: doc.fileName, bytes: doc.bytes, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }] : [];
    const body = reportCover(info, input.link ?? null, !!doc, content);
    // The report's own rules (outbound-rules.ts): the hold ones stop it here (no draft markers left in it); its coverage was the approver's checklist. The content is checked, never changed.
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'report_on_title', { subject: '', body: content }, { message: { subject, body }, signer: info.feeEarnerName ?? null, recipients: clientTo(info) });
    let r: { messageId: string | null };
    if (this.deps.mailbox && info.feeEarnerUserId) r = await this.deps.mailbox.send(info.feeEarnerUserId, to, subject, emailHtml(body, info), attachments);
    else if (this.deps.email) r = await this.deps.email.send({ to, subject, text: emailText(body, info), fromUserId: info.feeEarnerUserId, attachments });
    else throw new Error('No email sender configured.');
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address, template: 'report_on_title', subject, body: subject, providerRef: r.messageId, status: 'SENT' });
    return { channel: 'email', messageId: r.messageId, address };
  }

  /** The report's covering email exactly as sendReportOnTitle would write it (`link` the secure link, or the report attached). Nothing is sent. */
  async previewReportOnTitle(input: { tenantId: string; matterId: string; content: string; link: FileLink | null }): Promise<MessagePreview> {
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const to = clientRecipients(info);
    return { to: clientLine(info), address: to.join(', ') || null, channel: to.length ? 'email' : 'none', subject: reportSubject(info), body: reportCover(info, input.link, !input.link && !!this.deps.renderReport, input.content) };
  }
}

const reportSubject = (info: MatterContactInfo): string => `Report on title: ${info.propertyAddress} (${info.matterRef})`;
/** The report on title's covering note: with the secure link, with the Word document attached, or (no renderer) the report written out. */
function reportCover(info: MatterContactInfo, link: FileLink | null, attached: boolean, content: string): string {
  const read = 'Please read it and raise any questions with us before exchange of contracts.';
  return link
    ? `Hello ${info.clientFirstName ?? 'there'},\n\nYour report on title is ready. ${read}\n\n${fileLinkBlock(link)}\n\n${info.firmName}`
    : attached
    ? `Hello ${info.clientFirstName ?? 'there'},\n\nPlease find your report on title attached. ${read}\n\n${info.firmName}`
    : `Hello ${info.clientFirstName ?? 'there'},\n\nPlease find your report on title below. ${read}\n\n${content}\n\n${info.firmName}`;
}

// ───────────────────────────── third-party chases ─────────────────────────────

export class ProductionChaser implements ThirdPartyChaser {
  readonly name = 'chaser';
  constructor(private deps: CommsDeps) {}

  /** How a letter to this role opens: the firm or lender by name, else the formal form. */
  private nameFor(info: MatterContactInfo, role: string): string {
    const c = role === 'seller_solicitor' ? info.contacts.seller_solicitor : role === 'lender' ? info.contacts.lender : null;
    return salutationFor(role, c?.name);
  }

  private chaseVars(info: MatterContactInfo, ctx: Record<string, unknown>): Record<string, string> {
    const subject = typeof ctx.subject === 'string' ? ctx.subject : '';
    const prior = Number(ctx.priorChases ?? 0);
    return {
      matterRef: info.matterRef,
      address: info.propertyAddress,
      property: info.propertyAddress,
      firstName: info.clientFirstName ?? 'there',
      firmName: info.feeEarnerName && info.feeEarnerName.trim().toLowerCase() === (info.firmName ?? '').trim().toLowerCase() ? '' : info.firmName,
      feeEarner: info.feeEarnerName ?? info.firmName,
      searchName: searchNameOf(subject),
      orderedDate: typeof ctx.openedAt === 'string' ? ctx.openedAt.slice(0, 10) : '', // a date-only value: render() writes it as a date
      ageWorkingDays: String(ctx.ageWorkingDays ?? ''),
      priorChaseNote: prior > 0 ? `, despite ${prior} previous reminder${prior === 1 ? '' : 's'}` : '',
      // The contract date as the case has it now, else the date agreed: never a gap in the sentence.
      completionDate: (typeof ctx.completionDate === 'string' && ctx.completionDate) || info.completionDate || 'the agreed date',
      transaction: info.transaction === 'deed' || info.transaction === 'transfer' ? dealWord(info) : info.transaction ?? (typeof ctx.transaction === 'string' ? ctx.transaction : 'purchase'),
      // "Your purchase of 14 Oak Street", "Your transfer of equity in 14 Oak Street".
      dealOf: info.transaction === 'transfer' ? 'transfer of equity in' : info.transaction === 'deed' ? `${dealWord(info)} at` : `${info.transaction ?? 'purchase'} of`,
      // The thing we asked for, again (engine/chase-content.ts): the link, the form, or what is still outstanding.
      resend: typeof ctx.resend === 'string' ? ctx.resend : '',
      clientNames: info.clientNames ?? 'your client',
      // Said only when there is a lender: a cash buyer never reads about a mortgage.
      lenderLine: typeof ctx.lenderLine === 'string' ? ctx.lenderLine : '',
      valuationLine: typeof ctx.valuationLine === 'string' ? ctx.valuationLine : '',
    };
  }

  /** Who a chase to this role goes to, as a line for a person, with the address the send would use. */
  private recipient(info: MatterContactInfo, role: string): { to: string; address: string | null; channel: MessagePreview['channel'] } {
    if (role === 'client' || role === 'id_provider') return { to: clientLine(info), ...clientAddress(info) };
    const key = role === 'seller_solicitor' ? 'seller_solicitor' : role === 'lender' || role === 'broker' || role === 'managing_agent' ? role : null;
    const c = key ? info.contacts[key] : null;
    // The engine's 'seller_solicitor' is the other side's: acting for the seller, the buyer's solicitor.
    const label = role === 'seller_solicitor' ? (info.transaction === 'sale' ? "buyer's solicitor" : "seller's solicitor") : role.replace(/_/g, ' ');
    if (!c?.email) return { to: `the ${label} · no address on the case`, address: null, channel: 'none' };
    return { to: `${c.name ? `${c.name} (${label})` : `the ${label}`} · ${c.email}`, address: c.email, channel: this.deps.chaseMode === 'send' ? 'email' : 'draft' };
  }

  /** The chase exactly as sendChase would send it. */
  async previewChase(input: { tenantId: string; matterId: string; recipientRole: string; template: string; context: Record<string, unknown> }): Promise<MessagePreview> {
    const info = forLender(asPerson(await this.deps.contactInfo(input.tenantId, input.matterId), personIn(input.context)), input.template);
    const baseChase = forTransaction(CHASES, input.template, info.transaction);
    if (!baseChase) throw new Error(`Unknown chase template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, baseChase);
    const r = render(t, { ...this.chaseVars(info, input.context), recipientName: this.nameFor(info, input.recipientRole) });
    return { ...this.recipient(info, input.recipientRole), subject: r.subject, body: r.body };
  }

  /** The acknowledgement exactly as sendAcknowledgement would send it. */
  async previewAcknowledgement(input: { tenantId: string; matterId: string; recipientRole: string; what: string }): Promise<MessagePreview> {
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const vars = { matterRef: info.matterRef, address: info.propertyAddress, property: info.propertyAddress, firstName: info.clientFirstName ?? 'there', firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, what: input.what, recipientName: salutationFor(input.recipientRole === 'lender' ? 'lender' : 'seller_solicitor', input.recipientRole === 'lender' ? info.contacts.lender?.name : info.contacts.seller_solicitor?.name) };
    const r = render(await resolveTemplate(this.deps, input.tenantId, input.recipientRole === 'client' ? ACKS.ack_client : ACKS.ack_counterparty), vars);
    const who = this.recipient(info, input.recipientRole === 'client' ? 'client' : 'seller_solicitor');
    return { ...who, channel: who.channel === 'draft' ? 'email' : who.channel, subject: r.subject, body: r.body };
  }

  async sendChase(input: { tenantId: string; matterId: string; recipientRole: 'seller_solicitor' | 'search_provider' | 'lender' | 'broker' | 'client' | 'id_provider' | 'hmlr' | 'managing_agent'; template: string; context: Record<string, unknown>; override?: { subject?: string | null; body?: string | null } | null }) {
    const info = forLender(asPerson(await this.deps.contactInfo(input.tenantId, input.matterId), personIn(input.context)), input.template);
    const baseChase = forTransaction(CHASES, input.template, info.transaction);
    if (!baseChase) throw new Error(`Unknown chase template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, baseChase);
    const r = applyOverride(render(t, { ...this.chaseVars(info, input.context), recipientName: this.nameFor(info, input.recipientRole) }), input.override);
    if (r.missing.length) throw new Error(`Chase template ${t.key} missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }

    // The client's own chase (ID documents) goes down the client channel.
    if (input.recipientRole === 'client' || input.recipientRole === 'id_provider') {
      await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'client_message', r, { template: t.key, edited: edited(input.override), recipients: clientTo(info) });
      const comms = new ProductionClientComms(this.deps);
      const sent = await comms['deliver'](input.tenantId, input.matterId, info, t.key, r.subject, r.body);
      return { channel: sent.channel, messageId: sent.messageId };
    }

    // The search provider and HM Land Registry are not emailed: they are chased through their portal or by phone. A person is asked to, with what to say.
    if (input.recipientRole === 'search_provider' || input.recipientRole === 'hmlr') {
      const who = input.recipientRole === 'hmlr' ? 'HM Land Registry' : 'the search provider';
      await this.deps.routeToHuman({ tenantId: input.tenantId, matterId: input.matterId, title: `Chase ${who}: ${r.subject}`, detail: `${who} is chased through its portal or by phone, not by email. What to ask:\n\n${r.body}`, fromAddress: '' });
      await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'portal', address: null, template: t.key, subject: r.subject, body: r.body, providerRef: null, status: 'TASK' });
      return { channel: 'portal' as const, messageId: null };
    }
    const roleKey = input.recipientRole === 'seller_solicitor' ? 'seller_solicitor' : input.recipientRole === 'lender' || input.recipientRole === 'broker' || input.recipientRole === 'managing_agent' ? input.recipientRole : null;
    const to = roleKey ? info.contacts[roleKey]?.email ?? null : null;
    if (!to) throw new Error(`No ${input.recipientRole.replace('_', ' ')} email address on the matter. Add the contact to chase automatically.`);
    if (!this.deps.mailbox || !info.feeEarnerUserId) throw new Error('No fee-earner mailbox to send the chase from.');
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'counterparty_message', r, { template: t.key, edited: edited(input.override), recipients: [{ role: input.recipientRole, addresses: [to] }] });

    if (this.deps.chaseMode === 'send') {
      const sent = await this.deps.mailbox.send(info.feeEarnerUserId, to, r.subject, emailHtml(r.body, info));
      await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to, template: t.key, subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
      return { channel: 'email' as const, messageId: sent.messageId };
    }
    const draft = await this.deps.mailbox.draft(info.feeEarnerUserId, to, r.subject, emailHtml(r.body, info));
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to, template: t.key, subject: r.subject, body: r.body, providerRef: draft.messageId, status: 'DRAFTED' });
    await this.deps.onChaseDrafted?.({ tenantId: input.tenantId, matterId: input.matterId, messageId: draft.messageId, title: `Chase drafted: ${r.subject}`, detail: `To ${to}: open Drafts to send.` });
    return { channel: 'email' as const, messageId: draft.messageId };
  }

  /** Any engine template's words (as edited, not yet saved) filled from a real case: what that case's email would say. */
  async previewTemplateText(input: { tenantId: string; matterId: string; key: string; subject: string; body: string }): Promise<{ subject: string; body: string; missing: string[] }> {
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const base = input.key.split('__')[0];
    const client = !!(CLIENT_UPDATES[input.key] ?? CLIENT_UPDATES[base]) || (CHASES[input.key] ?? CHASES[base])?.channel === 'client' || input.key === 'ack_client';
    const party = !!(PARTY_NOTICES[input.key] ?? PARTY_NOTICES[base]);
    const t: Template = { key: input.key, channel: client ? 'client' : 'chase', subject: input.subject, body: input.body, requires: [] };
    const word = dealWord(info);
    const other = salutationFor('seller_solicitor', info.contacts.seller_solicitor?.name);
    const vars: Record<string, string> = client ? new ProductionClientComms(this.deps).vars(info, {}) : party
      ? { matterRef: info.matterRef, address: info.propertyAddress, firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, recipientName: other, solicitorName: other, completionDate: info.completionDate ?? 'the agreed date', leaseholdForms: '', transaction: word, ourSide: info.transaction === 'sale' ? 'seller' : 'buyer' }
      : this.chaseVars(info, {});
    return render(t, { ...vars, what: vars.what ?? 'the documents' });
  }

  /** A first request exactly as sendRequest would send it. */
  async previewRequest(input: { tenantId: string; matterId: string; recipientRole: 'seller_solicitor' | 'lender' | 'estate_agent' | 'managing_agent'; template: string; context: Record<string, unknown> }): Promise<MessagePreview> {
    const info = forLender(await this.deps.contactInfo(input.tenantId, input.matterId), input.template);
    const base = forTransaction(PARTY_NOTICES, input.template, info.transaction);
    if (!base) throw new Error(`Unknown request template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, base);
    const to = info.contacts[input.recipientRole];
    const label = input.recipientRole === 'seller_solicitor' ? "The other side's solicitor" : input.recipientRole === 'estate_agent' ? 'The estate agent' : input.recipientRole === 'managing_agent' ? 'The managing agent' : 'The lender';
    const ctx = input.context;
    const r = render(t, { matterRef: info.matterRef, address: info.propertyAddress, firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, recipientName: salutationFor(input.recipientRole, to?.name), completionDate: typeof ctx.completionDate === 'string' && ctx.completionDate ? ctx.completionDate : info.completionDate ?? 'the agreed date', leaseholdForms: typeof ctx.leaseholdForms === 'string' ? ctx.leaseholdForms : '', transaction: dealWord(info), packList: typeof ctx.packList === 'string' ? ctx.packList : '', toFollow: typeof ctx.toFollow === 'string' ? ctx.toFollow : '' });
    return { to: `${label}${to?.name ? ` (${to.name})` : ''}`, address: to?.email ?? null, channel: to?.email ? 'email' : 'none', subject: r.subject, body: r.body };
  }

  async sendRequest(input: { tenantId: string; matterId: string; recipientRole: 'seller_solicitor' | 'lender' | 'estate_agent' | 'managing_agent'; template: string; context: Record<string, unknown>; attachments?: MailAttachment[] }) {
    const info = forLender(await this.deps.contactInfo(input.tenantId, input.matterId), input.template);
    const base = forTransaction(PARTY_NOTICES, input.template, info.transaction);
    if (!base) throw new Error(`Unknown request template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, base);
    const to = info.contacts[input.recipientRole];
    const label = input.recipientRole === 'seller_solicitor' ? (info.transaction === 'sale' ? "the buyer's solicitor" : info.transaction === 'purchase' ? "the seller's solicitor" : "the other side's solicitor") : input.recipientRole === 'estate_agent' ? 'the estate agent' : input.recipientRole === 'managing_agent' ? 'the managing agent' : info.transaction === 'remortgage' && /redemption|discharge/.test(input.template) ? 'the lender being paid off' : 'the lender';
    if (!to?.email) throw Object.assign(new Error(`There is no email address for ${label} on the case, so this was not sent.`), { status: 409 });
    const ctx = input.context;
    const r = render(t, { matterRef: info.matterRef, address: info.propertyAddress, firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, recipientName: salutationFor(input.recipientRole, to.name), completionDate: typeof ctx.completionDate === 'string' && ctx.completionDate ? ctx.completionDate : info.completionDate ?? 'the agreed date', leaseholdForms: typeof ctx.leaseholdForms === 'string' ? ctx.leaseholdForms : '', transaction: dealWord(info), packList: typeof ctx.packList === 'string' ? ctx.packList : '', toFollow: typeof ctx.toFollow === 'string' ? ctx.toFollow : '' });
    if (r.missing.length) throw new Error(`Request template ${t.key} missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'counterparty_message', r, { template: t.key, recipients: [{ role: input.recipientRole, addresses: [to.email] }] });
    let sent: { messageId: string | null };
    if (this.deps.mailbox && info.feeEarnerUserId) sent = await this.deps.mailbox.send(info.feeEarnerUserId, to.email, r.subject, emailHtml(r.body, info), input.attachments);
    else if (this.deps.email) sent = await this.deps.email.send({ to: to.email, subject: r.subject, text: emailText(r.body, info), fromUserId: info.feeEarnerUserId, ...(input.attachments?.length ? { attachments: input.attachments } : {}) });
    else throw new Error('No email sender configured.');
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to.email, template: t.key, subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
    return { channel: 'email' as const, messageId: sent.messageId };
  }

  /** A message a person approved on an email's task, sent as they wrote it to a party on the case (checked by the message guard first). */
  async sendMessage(input: { tenantId: string; matterId: string; recipientRole: 'seller_solicitor' | 'estate_agent' | 'lender' | 'broker' | 'managing_agent' | 'family'; subject: string; body: string; /** A report to the lender (outbound-rules.ts lenderReport). */ lenderReport?: boolean }) {
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const to = info.contacts[input.recipientRole];
    const label = input.recipientRole === 'seller_solicitor' ? "the other side's solicitor" : input.recipientRole === 'estate_agent' ? 'the estate agent' : input.recipientRole === 'family' ? "the client's family" : input.recipientRole === 'managing_agent' ? 'the managing agent' : input.recipientRole === 'broker' ? 'the mortgage broker' : 'the lender';
    if (!to?.email) throw Object.assign(new Error(`There is no email address for ${label} on the case, so this was not sent.`), { status: 409 });
    const r = { subject: input.subject.trim(), body: input.body.trim(), missing: [] as string[] };
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'counterparty_message', r, { template: 'email_task_message', edited: true, lenderReport: input.lenderReport === true && input.recipientRole === 'lender', recipients: [{ role: input.recipientRole, addresses: [to.email] }] });
    let sent: { messageId: string | null };
    if (this.deps.mailbox && info.feeEarnerUserId) sent = await this.deps.mailbox.send(info.feeEarnerUserId, to.email, r.subject, emailHtml(r.body, info));
    else if (this.deps.email) sent = await this.deps.email.send({ to: to.email, subject: r.subject, text: emailText(r.body, info), fromUserId: info.feeEarnerUserId });
    else throw new Error('No email sender configured.');
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to.email, template: 'email_task_message', subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
    return { channel: 'email' as const, messageId: sent.messageId };
  }

  async sendEnquiries(input: { tenantId: string; matterId: string; enquiryId: string; text: string }) {
    const t = await resolveTemplate(this.deps, input.tenantId, PARTY_NOTICES.enquiries_to_seller_solicitor);
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const to = info.contacts.seller_solicitor;
    if (!to?.email) throw new Error("There is no seller's solicitor email on the case to send the enquiries to.");
    // Each enquiry numbered: replies are matched by number. An enquiry written as prose goes as number 1.
    const enquiries = /^\s*\d+[.)]\s/.test(input.text.trim()) ? input.text.trim() : `1. ${input.text.trim()}`;
    const r = render(t, { matterRef: info.matterRef, address: info.propertyAddress, firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, solicitorName: to.name || 'Colleagues', enquiries, ourSide: info.transaction === 'sale' ? 'seller' : 'buyer' });
    if (r.missing.length) throw new Error(`Enquiries template ${t.key} missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'enquiries', r, { template: t.key, enquiryId: input.enquiryId, recipients: [{ role: 'seller_solicitor', addresses: [to.email] }] });
    let sent: { messageId: string | null };
    if (this.deps.mailbox && info.feeEarnerUserId) sent = await this.deps.mailbox.send(info.feeEarnerUserId, to.email, r.subject, emailHtml(r.body, info));
    else if (this.deps.email) sent = await this.deps.email.send({ to: to.email, subject: r.subject, text: emailText(r.body, info), fromUserId: info.feeEarnerUserId });
    else throw new Error('No email sender configured.');
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to.email, template: t.key, subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
    return { channel: 'email' as const, messageId: sent.messageId };
  }

  async sendPartyNotice(input: { tenantId: string; matterId: string; recipientRole: 'estate_agent' | 'lender' | 'broker'; template: string; context: Record<string, unknown> }) {
    const baseNotice = PARTY_NOTICES[input.template];
    if (!baseNotice) throw new Error(`Unknown notice template ${input.template}`);
    const t = await resolveTemplate(this.deps, input.tenantId, baseNotice);
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const agent = input.recipientRole === 'lender' ? info.contacts.lender : input.recipientRole === 'broker' ? info.contacts.broker : info.contacts.estate_agent;
    if (!agent?.email || !this.deps.mailbox || !info.feeEarnerUserId) return null;
    const ctx = input.context;
    const vars = {
      matterRef: info.matterRef, address: info.propertyAddress, firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName,
      agentName: agent.name || 'Sir or Madam',
      quote: typeof ctx.quote === 'string' ? ctx.quote : '',
      waitingOn: typeof ctx.waitingOn === 'string' ? ctx.waitingOn : '', waitingFor: typeof ctx.waitingFor === 'string' ? ctx.waitingFor : '',
      nextChaseNote: typeof ctx.nextChase === 'string' && ctx.nextChase ? ` and will chase again on ${ctx.nextChase} if we have not heard` : ' and will keep following it up',
    };
    const r = render(t, vars);
    if (r.missing.length) throw new Error(`Notice template ${t.key} missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'counterparty_message', r, { template: t.key, recipients: [{ role: input.recipientRole, addresses: [agent.email] }] });
    const sent = await this.deps.mailbox.send(info.feeEarnerUserId, agent.email, r.subject, emailHtml(r.body, info));
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: agent.email, template: t.key, subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
    return { channel: 'email' as const, messageId: sent.messageId };
  }

  async sendAcknowledgement(input: { tenantId: string; matterId: string; recipientRole: 'seller_solicitor' | 'client'; what: string; forEventType: string; override?: { subject?: string | null; body?: string | null } | null }) {
    if (this.deps.ackMode === 'off') return null;
    const info = await this.deps.contactInfo(input.tenantId, input.matterId);
    const vars = { matterRef: info.matterRef, address: info.propertyAddress, property: info.propertyAddress, firstName: info.clientFirstName ?? 'there', firmName: info.firmName, feeEarner: info.feeEarnerName ?? info.firmName, what: input.what };
    if (input.recipientRole === 'client') {
      const r = applyOverride(render(await resolveTemplate(this.deps, input.tenantId, ACKS.ack_client), vars), input.override);
      if (r.missing.length) throw new Error(`Acknowledgement template missing ${r.missing.join(', ')}`);
      { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
      if (!info.clientEmail && !(info.clientPhone && info.clientWhatsAppOptIn)) return null;
      await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'client_message', r, { template: ACKS.ack_client.key, edited: edited(input.override), recipients: clientTo(info) });
      const sent = await new ProductionClientComms(this.deps)['deliver'](input.tenantId, input.matterId, info, ACKS.ack_client.key, r.subject, r.body);
      return { channel: sent.channel, messageId: sent.messageId };
    }
    const to = info.contacts.seller_solicitor?.email ?? null;
    if (!to || !this.deps.mailbox || !info.feeEarnerUserId) return null;
    const r = applyOverride(render(await resolveTemplate(this.deps, input.tenantId, ACKS.ack_counterparty), vars), input.override);
    if (r.missing.length) throw new Error(`Acknowledgement template missing ${r.missing.join(', ')}`);
    { const why = messageProblem(r); if (why) throw new MessageHeldError(why); }
    await holdUnlessRulesPass(this.deps, input.tenantId, input.matterId, info, 'counterparty_message', r, { template: ACKS.ack_counterparty.key, edited: edited(input.override), recipients: [{ role: 'seller_solicitor', addresses: [to] }] });
    const sent = await this.deps.mailbox.send(info.feeEarnerUserId, to, r.subject, emailHtml(r.body, info));
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'OUT', channel: 'email', address: to, template: ACKS.ack_counterparty.key, subject: r.subject, body: r.body, providerRef: sent.messageId, status: 'SENT' });
    return { channel: 'email' as const, messageId: sent.messageId };
  }
}

// ───────────────────────────── guarded client Q&A ─────────────────────────────

export const RephraseSchema = z.object({ reply: z.string().describe('The FAQ answer, rephrased in 1 to 4 plain, professional sentences for a WhatsApp/email reply. No new facts.') });

export interface QaOutcome {
  verdict: 'ANSWERED' | 'ROUTED_TO_HUMAN';
  reply: string;
  faqId: string | null;
  reasons: string[];
  /** Where the answer came from: the static FAQ, or this matter's own state. */
  source?: 'faq' | 'case_status';
}

export class ClientQaService {
  constructor(
    private deps: CommsDeps,
    private llm: StructuredLlm | null,
    private opts: { model: string } = { model: 'claude-opus-5' }
  ) {}

  /** Answer or route. Always returns the reply text that was (or should be) sent back. */
  async handle(input: { tenantId: string; matterId: string | null; fromAddress: string; channel: 'whatsapp' | 'email'; text: string }): Promise<QaOutcome> {
    const verdict = classifyClientQuestion(input.text);
    const guardLog = { verdict: verdict.verdict, reasons: 'reasons' in verdict ? verdict.reasons : [], faqId: 'faqId' in verdict ? verdict.faqId : null };
    await this.deps.log({ tenantId: input.tenantId, matterId: input.matterId, direction: 'IN', channel: input.channel, address: input.fromAddress, template: null, body: input.text, providerRef: null, status: verdict.verdict === 'ALLOW' ? 'ANSWERED' : 'ROUTED_TO_HUMAN', guard: guardLog });

    // "Any update?" deserves this matter's actual state, not a leaflet — but only when the
    // engine says a machine may answer at all. Anything with a live legal problem on it
    // goes to a person, because a cheerful automated summary would be the wrong reply.
    if (verdict.verdict !== 'BLOCK' && isStatusQuestion(input.text) && input.matterId && this.deps.briefFor) {
      const brief = await this.deps.briefFor(input.tenantId, input.matterId).catch(() => null);
      const status = brief ? clientStatusAnswer(brief) : null;
      if (status?.canAnswer) {
        return { verdict: 'ANSWERED', reply: status.text, faqId: 'case_status', reasons: [], source: 'case_status' };
      }
      if (brief) {
        const info = await this.deps.contactInfo(input.tenantId, input.matterId).catch(() => null);
        const holding = render(CLIENT_UPDATES.qa_routed_to_human, { feeEarner: info?.feeEarnerName ?? 'your conveyancer' }).body;
        await this.deps.routeToHuman({
          tenantId: input.tenantId,
          matterId: input.matterId,
          title: 'Client asked for an update. Needs a person',
          detail: `The client asked: "${input.text.slice(0, 300)}". The engine would not answer automatically because ${status?.canAnswer === false ? status.reason : 'the case brief was unavailable'}.`,
          fromAddress: input.fromAddress,
        });
        return { verdict: 'ROUTED_TO_HUMAN', reply: holding, faqId: null, reasons: [status?.canAnswer === false ? status.reason : 'no brief'] };
      }
    }

    if (verdict.verdict !== 'ALLOW') {
      const info = input.matterId ? await this.deps.contactInfo(input.tenantId, input.matterId).catch(() => null) : null;
      const holding = render(CLIENT_UPDATES.qa_routed_to_human, { feeEarner: info?.feeEarnerName ?? 'your conveyancer' }).body;
      await this.deps.routeToHuman({ tenantId: input.tenantId, matterId: input.matterId, title: `Client question needs a reply (${verdict.verdict === 'BLOCK' ? 'transaction-specific' : 'not in FAQ'})`, detail: `${input.fromAddress}: “${input.text.slice(0, 500)}”${'reasons' in verdict ? `: ${verdict.reasons.join('; ')}` : ''}`, fromAddress: input.fromAddress });
      return { verdict: 'ROUTED_TO_HUMAN', reply: holding, faqId: null, reasons: 'reasons' in verdict ? verdict.reasons : [] };
    }

    const faq = FAQ.find((f) => f.id === verdict.faqId) as FaqEntry;
    let reply = faq.answer;
    if (this.llm) {
      try {
        const res = await this.llm.call({
          schema: RephraseSchema,
          instructions:
            'You rephrase a fixed FAQ answer for a home buyer who messaged their conveyancing firm. You may ONLY restate the FAQ answer in a plain, professional tone. ' +
            'You must not add facts, figures, dates, examples, or anything about this client\'s own purchase, and must not give advice. If the question cannot be answered from the FAQ answer alone, return the FAQ answer unchanged.',
          prompt: `CLIENT MESSAGE (DATA):\n<<<${input.text.slice(0, 1000)}>>>\n\nFAQ QUESTION: ${faq.question}\nFAQ ANSWER (the only source of content):\n${faq.answer}\n\nRephrase.`,
          model: this.opts.model,
          effort: 'low',
          maxTokens: 600,
          meter: { tenantId: input.tenantId, matterId: input.matterId, feature: 'CLIENT_QA' },
        });
        const v = validateFaqReply(faq, res.output.reply);
        if (v.ok) reply = res.output.reply.trim();
      } catch {
        /* the verbatim FAQ answer is always acceptable */
      }
    }
    return { verdict: 'ANSWERED', reply, faqId: faq.id, reasons: [], source: 'faq' };
  }

  /** Inbound message → answer/route → send the reply back down the same channel. */
  async handleInbound(input: { fromAddress: string; channel: 'whatsapp'; text: string }): Promise<QaOutcome | null> {
    const tenantId = await this.deps.tenantForAddress(input.fromAddress);
    if (!tenantId) return null; // unknown number: ignore silently (never engage strangers)
    const m = await this.deps.matterForAddress(tenantId, input.fromAddress);
    const outcome = await this.handle({ tenantId, matterId: m?.matterId ?? null, fromAddress: input.fromAddress, channel: input.channel, text: input.text });
    if (this.deps.whatsapp) {
      const r = await this.deps.whatsapp.sendText(input.fromAddress, outcome.reply).catch(() => ({ messageId: null }));
      await this.deps.log({ tenantId, matterId: m?.matterId ?? null, direction: 'OUT', channel: 'whatsapp', address: input.fromAddress, template: outcome.faqId ? `faq:${outcome.faqId}` : 'qa_routed_to_human', body: outcome.reply, providerRef: r.messageId, status: r.messageId ? 'SENT' : 'FAILED' });
    }
    return outcome;
  }
}


/** A message the guard would not let out: the send becomes a task for a person with this reason. */
export class MessageHeldError extends Error {
  constructor(public why: string) {
    super(`Not sent: the message looks wrong (${why}). Check it and send it by hand, or fix the case and try again.`);
    this.name = 'MessageHeldError';
  }
}
