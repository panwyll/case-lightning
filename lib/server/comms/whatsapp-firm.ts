/**
 * WhatsApp, per firm (migration 146). Each firm connects its own WhatsApp Business number on Meta's Cloud API, so
 * clients hear from the firm and the firm owns the conversation. WHATSAPP_* in the environment is only a fallback for
 * a deployment that serves one firm.
 *
 * Meta's rule shapes everything here: a business may write freely only within 24 hours of the person's last message
 * to it. Inside that window a message to a client goes on WhatsApp as written. Outside it, an approved template tells
 * them there is an update, the message itself is held, and it goes the moment they reply (email still carries it
 * meanwhile: client-comms.ts deliver).
 *
 * What a client sends is filed to their case (the number on the case's client), read as an email is (a task, with a
 * reply drafted for a person to approve), and a photo or document is filed and read like any file that arrives. A
 * number on no case, or on more than one, waits on the WhatsApp page for a person to file.
 */
import crypto from 'node:crypto';
import { query, queryOne, runAsSystem } from '../db';
import { config } from '../config';
import { decryptSecret, encryptSecret } from '../crypto';
import { putBlob } from '../blob-store';
import { WhatsAppClient, exchangeSignupCode, normaliseE164, type InboundItem, type InboundStatus } from './whatsapp';
import { answerClient, botOnlyReply, clientIntent, type ClientIntent } from './client-answers';
import { devWhatsAppOn, devWhatsAppTransport } from '../dev-whatsapp';

/** The template that tells a client there is an update, outside Meta's 24 hours. Submitted from the WhatsApp page. */
export const UPDATE_TEMPLATE = {
  name: 'conveyi_case_update',
  language: 'en_GB',
  body: 'Hello {{1}}, we have an update on your {{2}}. Reply to this message and we will send it to you here.',
  example: ['Sam', 'purchase of 12 High Street'],
};

/** Meta's 24 hours, less a margin so a message never lands just after the window shuts. */
export const WINDOW_MS = 24 * 3_600_000 - 10 * 60_000;
/** A held message older than this is not sent on a late reply: by then it has been overtaken. */
const HOLD_MS = 7 * 86_400_000;

export interface WhatsAppConnection {
  tenantId: string;
  phoneNumberId: string;
  wabaId: string;
  displayPhone: string | null;
  verifiedName: string | null;
  verifyToken: string;
  status: string;
  statusDetail: string | null;
  templateStatus: string | null;
  connectedAt: string;
  accessToken: string;
  appSecret: string;
  /** Connected through Meta's Connect WhatsApp popup (Embedded Signup), not with the firm's own Meta app. */
  embedded: boolean;
}

/** What is kept encrypted: the token and, for a firm's own Meta app, its secret; for the popup, the two-step PIN we set. */
interface Credentials { accessToken?: string; appSecret?: string; embedded?: boolean; pin?: string }

type Row = { tenant_id: string; phone_number_id: string; waba_id: string; display_phone: string | null; verified_name: string | null; credentials_enc: string; verify_token: string; status: string; status_detail: string | null; template_status: string | null; connected_at: Date };

function fromRow(r: Row): WhatsAppConnection | null {
  try {
    const c = JSON.parse(decryptSecret(r.credentials_enc)) as Credentials;
    // Connected through Meta's popup, the firm's deliveries are signed by our own app (CONVEYi's secret, read live so a rotation needs no reconnect).
    const appSecret = c.appSecret || (c.embedded ? config.whatsappAppSecret ?? '' : '');
    return { tenantId: r.tenant_id, phoneNumberId: r.phone_number_id, wabaId: r.waba_id, displayPhone: r.display_phone, verifiedName: r.verified_name, verifyToken: r.verify_token, status: r.status, statusDetail: r.status_detail, templateStatus: r.template_status, connectedAt: r.connected_at.toISOString(), accessToken: c.accessToken ?? '', appSecret, embedded: !!c.embedded };
  } catch {
    return null;
  }
}

/** The firm's saved connection, decrypted (any status), or null. Before migration 146: null. */
export async function whatsappConnection(tenantId: string): Promise<WhatsAppConnection | null> {
  const r = await runAsSystem(() => queryOne<Row>(`select * from whatsapp_connection where tenant_id = $1`, [tenantId])).catch(() => null);
  return r ? fromRow(r) : null;
}

/** The firm whose webhook verify token this is (Meta's handshake carries no other identity). */
export async function connectionByVerifyToken(tenantId: string, token: string): Promise<WhatsAppConnection | null> {
  const c = await whatsappConnection(tenantId);
  if (!c || !token) return null;
  const a = Buffer.from(c.verifyToken), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? c : null;
}

export const clientOf = (c: Pick<WhatsAppConnection, 'phoneNumberId' | 'accessToken' | 'appSecret' | 'verifyToken'>): WhatsAppClient =>
  // On localhost the connection talks to a stand-in for Meta (dev-whatsapp.ts): nothing leaves the machine.
  devWhatsAppOn()
    ? new WhatsAppClient({ phoneNumberId: c.phoneNumberId, accessToken: c.accessToken, appSecret: c.appSecret, verifyToken: c.verifyToken }, devWhatsAppTransport)
    : new WhatsAppClient({ phoneNumberId: c.phoneNumberId, accessToken: c.accessToken, appSecret: c.appSecret, verifyToken: c.verifyToken });

/** The firm's WhatsApp, connected; else the deployment's one number when set; else none. */
export async function whatsappFor(tenantId: string): Promise<{ client: WhatsAppClient; connection: WhatsAppConnection | null } | null> {
  const c = await whatsappConnection(tenantId);
  if (c && c.status === 'CONNECTED') return { client: clientOf(c), connection: c };
  if (config.whatsappPhoneNumberId && config.whatsappAccessToken) {
    return { client: new WhatsAppClient({ phoneNumberId: config.whatsappPhoneNumberId, accessToken: config.whatsappAccessToken, appSecret: config.whatsappAppSecret, verifyToken: config.whatsappVerifyToken }), connection: null };
  }
  return null;
}

export const webhookUrlFor = (tenantId: string): string => `${config.appUrl}/api/v1/comms/whatsapp/webhook?firm=${tenantId}`;

/**
 * Save the firm's number and prove it: Meta is asked for the number with the token given, and the update template's
 * standing is read. A token or secret left blank keeps the one saved. The verify token is ours, made once.
 */
export async function saveWhatsAppConnection(tenantId: string, input: { phoneNumberId: string; wabaId: string; accessToken?: string | null; appSecret?: string | null }): Promise<WhatsAppConnection> {
  const was = await whatsappConnection(tenantId);
  const accessToken = input.accessToken?.trim() || was?.accessToken || '';
  const appSecret = input.appSecret?.trim() || was?.appSecret || '';
  if (!accessToken) throw Object.assign(new Error('Paste the access token from your Meta system user.'), { status: 400 });
  if (!appSecret) throw Object.assign(new Error("Paste your Meta app's secret, so we can check each message really came from Meta."), { status: 400 });
  const verifyToken = was?.verifyToken ?? crypto.randomBytes(24).toString('base64url');
  const client = clientOf({ phoneNumberId: input.phoneNumberId.trim(), accessToken, appSecret, verifyToken });
  const info = await client.phoneInfo().catch((err: Error) => {
    throw Object.assign(new Error(`Meta did not accept those details. ${err.message}`), { status: 400 });
  });
  const templateStatus = await client.templateStatus(input.wabaId.trim(), UPDATE_TEMPLATE.name).catch(() => null);
  await runAsSystem(() => query(
    `insert into whatsapp_connection (tenant_id, phone_number_id, waba_id, display_phone, verified_name, credentials_enc, verify_token, status, status_detail, template_status, connected_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,'CONNECTED',null,$8,now(),now())
     on conflict (tenant_id) do update set phone_number_id = $2, waba_id = $3, display_phone = $4, verified_name = $5, credentials_enc = $6,
       status = 'CONNECTED', status_detail = null, template_status = $8, updated_at = now()`,
    [tenantId, input.phoneNumberId.trim(), input.wabaId.trim(), info.displayPhone, info.verifiedName, encryptSecret(JSON.stringify({ accessToken, appSecret })), verifyToken, templateStatus]
  ));
  return (await whatsappConnection(tenantId))!;
}

/** Meta's Connect WhatsApp popup, where it can open: our app's ID and its sign-up configuration; the stand-in on a demo server. */
export function signupConfig(): { appId: string; configId: string; standIn: boolean } | null {
  if (devWhatsAppOn()) return { appId: 'stand-in', configId: 'stand-in', standIn: true };
  return config.whatsappAppId && config.whatsappSignupConfigId && config.whatsappAppSecret ? { appId: config.whatsappAppId, configId: config.whatsappSignupConfigId, standIn: false } : null;
}

/**
 * Connect through Meta's popup (Embedded Signup): the code it returned is exchanged for a token scoped to this firm,
 * kept before anything else (the code is good once, for five minutes), then our app is subscribed to the firm's
 * account with the firm's own webhook address, and the number registered. A registration Meta refuses (a two-step PIN
 * already set on the number) leaves the connection waiting for that PIN, not lost: registerFirmNumber tries again.
 */
export async function connectEmbedded(tenantId: string, input: { code: string; phoneNumberId: string; wabaId: string }): Promise<WhatsAppConnection> {
  const sc = signupConfig();
  if (!sc) throw Object.assign(new Error('Connect WhatsApp is not set up on this server.'), { status: 400 });
  const accessToken = sc.standIn
    ? `stand-in-${crypto.randomBytes(8).toString('hex')}`
    : await exchangeSignupCode({ appId: sc.appId, appSecret: config.whatsappAppSecret!, code: input.code }).catch((err: Error) => {
      throw Object.assign(new Error(`Meta did not accept the sign-up. ${err.message} Try Connect WhatsApp again.`), { status: 400 });
    });
  const was = await whatsappConnection(tenantId);
  const verifyToken = was?.verifyToken ?? crypto.randomBytes(24).toString('base64url');
  const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await saveRow(tenantId, { phoneNumberId: input.phoneNumberId, wabaId: input.wabaId, displayPhone: null, verifiedName: null, credentials: { accessToken, embedded: true, pin }, verifyToken, status: 'REGISTERING', detail: null, templateStatus: null });
  const client = clientOf({ phoneNumberId: input.phoneNumberId, accessToken, appSecret: config.whatsappAppSecret ?? '', verifyToken });
  await client.subscribeApp(input.wabaId, { uri: webhookUrlFor(tenantId), verifyToken }).catch(async (err: Error) => {
    await setStatus(tenantId, 'REGISTERING', `Meta did not subscribe us to your WhatsApp account. ${err.message}`);
    throw Object.assign(new Error(`Meta did not subscribe us to your WhatsApp account. ${err.message}`), { status: 400 });
  });
  return registerFirmNumber(tenantId, null);
}

/** Register the popup's number (again): with the PIN we set, or the number's existing two-step PIN when the admin gives it. */
export async function registerFirmNumber(tenantId: string, pinGiven: string | null): Promise<WhatsAppConnection> {
  const r = await runAsSystem(() => queryOne<Row>(`select * from whatsapp_connection where tenant_id = $1`, [tenantId]));
  if (!r) throw Object.assign(new Error('Connect WhatsApp first.'), { status: 400 });
  const creds = JSON.parse(decryptSecret(r.credentials_enc)) as Credentials;
  if (!creds.embedded) throw Object.assign(new Error('This number was connected with your own Meta app.'), { status: 400 });
  const pin = pinGiven?.trim() || creds.pin || '';
  if (!/^\d{6}$/.test(pin)) throw Object.assign(new Error('The two-step PIN is six digits.'), { status: 400 });
  const client = clientOf({ phoneNumberId: r.phone_number_id, accessToken: creds.accessToken ?? '', appSecret: config.whatsappAppSecret ?? '', verifyToken: r.verify_token });
  try {
    await client.registerNumber(pin);
  } catch (err) {
    const detail = `Meta did not register the number. ${(err as Error).message} If the number already has a two-step PIN, enter it and register again.`;
    await setStatus(tenantId, 'REGISTERING', detail);
    throw Object.assign(new Error(detail), { status: 400 });
  }
  const info = await client.phoneInfo().catch(() => ({ displayPhone: null, verifiedName: null }));
  const templateStatus = await client.templateStatus(r.waba_id, UPDATE_TEMPLATE.name).catch(() => null);
  await saveRow(tenantId, { phoneNumberId: r.phone_number_id, wabaId: r.waba_id, displayPhone: info.displayPhone, verifiedName: info.verifiedName, credentials: { ...creds, pin }, verifyToken: r.verify_token, status: 'CONNECTED', detail: null, templateStatus });
  return (await whatsappConnection(tenantId))!;
}

async function saveRow(tenantId: string, v: { phoneNumberId: string; wabaId: string; displayPhone: string | null; verifiedName: string | null; credentials: Credentials; verifyToken: string; status: string; detail: string | null; templateStatus: string | null }): Promise<void> {
  await runAsSystem(() => query(
    `insert into whatsapp_connection (tenant_id, phone_number_id, waba_id, display_phone, verified_name, credentials_enc, verify_token, status, status_detail, template_status, connected_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),now())
     on conflict (tenant_id) do update set phone_number_id = $2, waba_id = $3, display_phone = $4, verified_name = $5, credentials_enc = $6, verify_token = $7,
       status = $8, status_detail = $9, template_status = $10, updated_at = now()`,
    [tenantId, v.phoneNumberId.trim(), v.wabaId.trim(), v.displayPhone, v.verifiedName, encryptSecret(JSON.stringify(v.credentials)), v.verifyToken, v.status, v.detail, v.templateStatus]
  ));
}

async function setStatus(tenantId: string, status: string, detail: string | null): Promise<void> {
  await runAsSystem(() => query(`update whatsapp_connection set status = $2, status_detail = $3, updated_at = now() where tenant_id = $1`, [tenantId, status, detail])).catch(() => {});
}

/** Stop sending and reading. The details stay, so connecting again is one click. */
export async function disconnectWhatsApp(tenantId: string): Promise<void> {
  await runAsSystem(() => query(`update whatsapp_connection set status = 'DISCONNECTED', updated_at = now() where tenant_id = $1`, [tenantId]));
}

/** Submit the update template to Meta (or read where it stands), and keep its status. */
export async function submitUpdateTemplate(tenantId: string): Promise<string | null> {
  const c = await whatsappConnection(tenantId);
  if (!c || c.status !== 'CONNECTED') throw Object.assign(new Error('Connect WhatsApp first.'), { status: 400 });
  const client = clientOf(c);
  let status = await client.templateStatus(c.wabaId, UPDATE_TEMPLATE.name).catch(() => null);
  if (!status) status = (await client.createTemplate(c.wabaId, UPDATE_TEMPLATE)).status;
  await runAsSystem(() => query(`update whatsapp_connection set template_status = $2, updated_at = now() where tenant_id = $1`, [tenantId, status]));
  // The firm's own people's templates (an urgent alert; the summary is ready) go with it (staff-whatsapp.ts).
  const { STAFF_ALERT_TEMPLATE, SUMMARY_TEMPLATE } = await import('./staff-whatsapp');
  const all: Record<string, string | null> = { [UPDATE_TEMPLATE.name]: status };
  for (const t of [STAFF_ALERT_TEMPLATE, SUMMARY_TEMPLATE]) {
    let s = await client.templateStatus(c.wabaId, t.name).catch(() => null);
    if (!s) s = await client.createTemplate(c.wabaId, t).then((r) => r.status).catch((err: Error) => `REJECTED: ${err.message.slice(0, 200)}`);
    all[t.name] = s;
  }
  await runAsSystem(() => query(`update whatsapp_connection set templates = $2::jsonb, updated_at = now() where tenant_id = $1`, [tenantId, JSON.stringify(all)])).catch(() => {});
  return status;
}

/** Where each of the firm's templates stands at Meta, as last read (migration 147). */
export async function templateStatuses(tenantId: string): Promise<Record<string, string | null>> {
  const r = await runAsSystem(() => queryOne<{ templates: Record<string, string | null> | null; template_status: string | null }>(`select templates, template_status from whatsapp_connection where tenant_id = $1`, [tenantId])).catch(() => null);
  return { [UPDATE_TEMPLATE.name]: r?.template_status ?? null, ...(r?.templates ?? {}) };
}

/** Whether the firm may write to this number freely now: they wrote to it within Meta's 24 hours. */
export async function windowOpen(tenantId: string, phone: string): Promise<boolean> {
  const r = await runAsSystem(() => queryOne<{ last_inbound_at: Date }>(`select last_inbound_at from whatsapp_window where tenant_id = $1 and phone = $2`, [tenantId, normaliseE164(phone)])).catch(() => null);
  return !!r && Date.now() - new Date(r.last_inbound_at).getTime() < WINDOW_MS;
}

/** Keep a message for a client until they reply (then it goes on WhatsApp). */
export async function holdForReply(tenantId: string, matterId: string | null, phone: string, body: string, template: string | null): Promise<void> {
  await runAsSystem(() => query(`insert into whatsapp_pending (tenant_id, matter_id, phone, body, template) values ($1,$2,$3,$4,$5)`, [tenantId, matterId, normaliseE164(phone), body, template]));
}

/** The update template, when Meta has approved it for this firm; null otherwise (then only email carries the message). */
export async function sendUpdateNudge(tenantId: string, phone: string, params: [string, string]): Promise<{ messageId: string | null } | null> {
  const wa = await whatsappFor(tenantId);
  if (!wa?.connection || wa.connection.templateStatus !== 'APPROVED') return null;
  return wa.client.sendTemplate(phone, UPDATE_TEMPLATE.name, params.map((p) => p.slice(0, 200)), UPDATE_TEMPLATE.language);
}

/** The client replied: what was held for them goes now, oldest first, each once. */
async function releaseHeld(tenantId: string, phone: string, client: WhatsAppClient): Promise<number> {
  const held = await runAsSystem(() => query<{ id: string; matter_id: string | null; body: string; template: string | null; created_at: Date }>(
    `select id, matter_id, body, template, created_at from whatsapp_pending where tenant_id = $1 and phone = $2 and sent_at is null order by created_at asc limit 10`,
    [tenantId, phone]
  )).catch(() => []);
  let sent = 0;
  for (const h of held) {
    // Claimed first, so two webhooks at once never send it twice.
    const claimed = await runAsSystem(() => queryOne<{ id: string }>(`update whatsapp_pending set sent_at = now() where id = $1 and sent_at is null returning id`, [h.id]));
    if (!claimed) continue;
    if (Date.now() - new Date(h.created_at).getTime() > HOLD_MS) continue; // overtaken: the email carried it
    const r = await client.sendText(phone, h.body).catch((err: Error) => ({ messageId: null, error: err.message }));
    await logMessage({ tenantId, matterId: h.matter_id, direction: 'OUT', address: phone, template: h.template, body: h.body, providerRef: r.messageId, status: 'error' in r ? `FAILED: ${r.error}` : 'SENT (held until the client replied)' });
    if (r.messageId) sent += 1;
  }
  return sent;
}

async function logMessage(i: { tenantId: string; matterId: string | null; direction: 'IN' | 'OUT'; address: string; template: string | null; body: string; providerRef: string | null; status: string }): Promise<void> {
  await runAsSystem(() => query(
    `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,$2,$3,'whatsapp',$4,$5,null,$6,$7,$8)`,
    [i.tenantId, i.matterId, i.direction, i.address, i.template, i.body, i.providerRef, i.status]
  )).catch(() => {});
}

/** Who a number is on the firm's open cases: one case, or none (several cases is no answer: a person files it). */
export async function matterForPhone(tenantId: string, phone: string): Promise<{ matterId: string; role: string; name: string | null } | null> {
  const want = normaliseE164(phone);
  const rows = await runAsSystem(() => query<{ matter_id: string; phone: string; role: string; name: string | null }>(
    `select c.matter_id, c.phone, c.role, c.name from matter_contact c join matter m on m.id = c.matter_id
      where c.tenant_id = $1 and c.phone is not null and coalesce(m.status, 'OPEN') not in ('MERGED', 'CLOSED')`,
    [tenantId]
  )).catch(() => []);
  const hits = rows.filter((r) => normaliseE164(r.phone) === want);
  const cases = [...new Set(hits.map((h) => h.matter_id))];
  if (cases.length !== 1) return null;
  const h = hits.find((x) => x.role === 'CLIENT') ?? hits[0];
  return { matterId: h.matter_id, role: h.role, name: h.name };
}

const RELATION: Record<string, 'client' | 'other_side' | 'agent' | 'lender' | 'broker' | 'colleague' | 'unknown'> = { CLIENT: 'client', OTHER_SIDE: 'other_side', AGENT: 'agent', LENDER: 'lender', BROKER: 'broker' };

/**
 * One message a client sent: kept once (Meta retries), their 24 hours noted, anything held for them sent, and filed to
 * their case when the number is on exactly one; otherwise it waits on the WhatsApp page.
 */
export async function receiveInbound(tenantId: string, item: InboundItem, client: WhatsAppClient): Promise<'filed' | 'waiting' | 'duplicate' | 'staff'> {
  const phone = normaliseE164(item.from);
  const row = await runAsSystem(() => queryOne<{ id: string }>(
    `insert into whatsapp_inbound (tenant_id, wa_message_id, phone, profile_name, body, media) values ($1,$2,$3,$4,$5,$6::jsonb)
     on conflict (tenant_id, wa_message_id) do nothing returning id`,
    [tenantId, item.messageId, phone, item.profileName, item.text || null, item.media ? JSON.stringify(item.media) : null]
  ));
  if (!row) return 'duplicate';
  await runAsSystem(() => query(
    `insert into whatsapp_window (tenant_id, phone, last_inbound_at) values ($1,$2,now()) on conflict (tenant_id, phone) do update set last_inbound_at = now()`,
    [tenantId, phone]
  ));
  const released = await releaseHeld(tenantId, phone, client).catch((err) => { console.error('[whatsapp] held messages not sent', (err as Error).message); return 0; });
  // One of the firm's own people (replying to an alert or for their summary): their reply opened the window and released
  // what was held for them. It is not client correspondence, so it is never filed or listed.
  const { isStaffPhone, confirmStaffPhone } = await import('./staff-whatsapp');
  if (await confirmStaffPhone(tenantId, phone, item.text, client).catch(() => false) || await isStaffPhone(tenantId, phone)) {
    await runAsSystem(() => query(`update whatsapp_inbound set set_aside_at = now() where id = $1`, [row.id]));
    // A tap on a draft's Send / Don't Send / Later (staff-approvals.ts), and the drafts held while their 24 hours were closed.
    const { answerDraftButton, offerHeldDrafts } = await import('./staff-approvals');
    const tapped = await answerDraftButton(tenantId, phone, item.buttonId, client).catch((err) => { console.error('[whatsapp] draft button failed', (err as Error).message); return false; });
    const drafts = await offerHeldDrafts(tenantId, phone, client).catch((err) => { console.error('[whatsapp] held drafts not sent', (err as Error).message); return 0; });
    // A question about the firm or their own cases (staff-answers.ts). Not a tap, and not a reply that only fetched what was held.
    if (!tapped && !item.buttonId && item.text) {
      const { answerStaff, staffIntent } = await import('./staff-answers');
      const fetched = released + drafts > 0;
      if (!fetched || staffIntent(item.text, []) !== null) await answerStaff(tenantId, phone, item.text, client).catch(() => false);
    }
    return 'staff';
  }
  const match = await matterForPhone(tenantId, phone);
  if (!match) return 'waiting';
  // Arrived from a number on exactly this one case: the only way a message is ever answered automatically.
  await fileInbound(tenantId, row.id, match.matterId, client, { arrived: true });
  return 'filed';
}

/**
 * File a client's WhatsApp message on a case: a photo or document as a file read like any that arrives, and the words
 * as an email's are read (lines, a reply drafted for a person to approve). Used on arrival, and when a person files one
 * that came from a number on no case.
 */
export async function fileInbound(tenantId: string, inboundId: string, matterId: string, client?: WhatsAppClient | null, opts: { arrived?: boolean } = {}): Promise<void> {
  const r = await runAsSystem(() => queryOne<{ phone: string; profile_name: string | null; body: string | null; media: { id: string; mimeType: string | null; fileName: string | null } | null; received_at: Date; filed_at: Date | null }>(
    `select phone, profile_name, body, media, received_at, filed_at from whatsapp_inbound where id = $1 and tenant_id = $2`, [inboundId, tenantId]
  ));
  if (!r || r.filed_at) return;
  const m = await runAsSystem(() => queryOne<{ handler: string; contact: string | null; role: string | null }>(
    `select coalesce(m.assigned_to, m.created_by) as handler,
            (select c.name from matter_contact c where c.matter_id = m.id and c.phone is not null and regexp_replace(c.phone, '\\D', '', 'g') like '%' || right($3, 9) limit 1) as contact,
            (select c.role from matter_contact c where c.matter_id = m.id and c.phone is not null and regexp_replace(c.phone, '\\D', '', 'g') like '%' || right($3, 9) limit 1) as role
       from matter m where m.id = $1 and m.tenant_id = $2`,
    [matterId, tenantId, r.phone]
  ));
  if (!m) throw Object.assign(new Error('That case was not found.'), { status: 404 });
  const who = r.profile_name || m.contact || `+${r.phone}`;
  const filedNames: string[] = [];
  let spoken: string | null = null;
  if (r.media) {
    const wa = client ?? (await whatsappFor(tenantId))?.client;
    if (!wa) throw new Error('WhatsApp is not connected, so the file cannot be fetched.');
    const { bytes, mimeType } = await wa.downloadMedia(r.media.id);
    const ext = (mimeType.split('/')[1] ?? 'bin').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = (r.media.fileName || `WhatsApp ${r.received_at.toISOString().slice(0, 10)}.${ext}`).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const doc = await runAsSystem(() => queryOne<{ id: string }>(
      `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, hash_sha256)
       values ($1, $2, 'CLIENT_UPLOAD', $3, $4, $5, $6, $7) returning id`,
      [tenantId, matterId, `whatsapp://${tenantId}/${crypto.randomUUID()}/${name}`, name, mimeType, bytes.length, crypto.createHash('sha256').update(bytes).digest('hex')]
    ));
    await putBlob(tenantId, doc!.id, bytes);
    filedNames.push(name);
    if (mimeType.startsWith('audio/')) {
      // A voice note is words: transcribed, and read as the message (below). Kept on the case to listen to. Never dropped:
      // when it cannot be transcribed, the message says so and a person listens.
      const { transcribeAudio } = await import('../ai');
      spoken = await transcribeAudio({ buffer: bytes, mimeType, fileName: name }).then((t) => (t ? `Voice note: "${t}"` : null)).catch(() => null)
        ?? `${who} sent a voice note on WhatsApp that could not be transcribed. Listen to it on the case (${name}).`;
    } else {
      const { ingestFiledDocument } = await import('../engine/ingest-hook');
      await ingestFiledDocument(tenantId, matterId, doc!.id).catch((err) => console.error('[whatsapp] file not read', (err as Error).message));
      const { emitMatterEvent } = await import('../events');
      await runAsSystem(() => emitMatterEvent({
        tenantId, matterId, eventType: 'WHATSAPP_FILE', title: `${who} sent ${name} on WhatsApp`, details: r.body ?? null,
        notify: { kind: 'DOC_RECEIVED', headline: `${who} sent ${name} on WhatsApp`, did: 'Filed it on the case and read it', action: 'Check it is what was needed', dedupKey: `whatsapp:${inboundId}` },
      })).catch(() => {});
    }
  }
  const words = [r.body?.trim(), spoken].filter(Boolean).join('\n\n');
  let loggedIn = false;
  // A client on the automatic line: told what it is for, so their words are read but no reply is drafted.
  let fromClientLine = false;
  if (words) {
    const { engine, productionPorts } = await import('../engine/adapters');
    const text = `From: ${who} (+${r.phone}), on WhatsApp\nDate: ${r.received_at.toISOString()}\n\n${words}`;
    const doc = await productionPorts().documents.createGenerated({ tenantId, matterId, docType: 'WHATSAPP', fileName: `WhatsApp ${r.received_at.toISOString().slice(0, 16).replace('T', ' ')}.txt`, content: text, createdBy: m.handler });
    // A client's plain question (where things are, how long, what is waiting on them, a file already sent) is answered
    // at once from their portal, and kept on the case: no task. Anything else is filed as below, and they are told
    // the line is automatic and to email anything else.
    const wa = client ?? (await whatsappFor(tenantId))?.client ?? null;
    // Only a message that arrived from a client's own number on this case (exactly, not a near match, and never one a
    // person filed here by hand) is answered or told what the line is for: anything said back describes this case.
    if (opts.arrived && wa && r.body && !r.media && (await isClientOf(tenantId, matterId, r.phone))) {
      // Their message first, so the case's message history reads in order.
      await logMessage({ tenantId, matterId, direction: 'IN', address: r.phone, template: null, body: words, providerRef: null, status: 'RECEIVED' });
      loggedIn = true;
      const answered = await answerClientMessage(tenantId, matterId, r.phone, who, r.body, wa).catch((err) => {
        console.error('[whatsapp] client answer failed', (err as Error).message);
        return false;
      });
      if (answered) {
        await runAsSystem(() => query(`update whatsapp_inbound set matter_id = $3, filed_at = now() where id = $1 and tenant_id = $2`, [inboundId, tenantId, matterId]));
        return;
      }
      await tellPassedOn(tenantId, matterId, r.phone, r.body, wa).catch((err) => console.error('[whatsapp] holding reply failed', (err as Error).message));
      fromClientLine = true;
    }
    // Read as an email is: what it says becomes lines (bank details, a complaint, a problem raise what they would by
    // email). A client on the automatic line was told to email anything else, so no reply is drafted and only what needs
    // doing comes to a person. Anyone else (another number on the case, or one a person filed by hand): a reply is
    // drafted for a person to approve, and it always comes to them.
    await runAsSystem(() => engine().recordNote(tenantId, matterId, {
      text: words.slice(0, 20_000), kind: 'email', actor: m.handler, documentId: doc.id,
      from: { address: `+${r.phone}`, name: who, relation: RELATION[m.role ?? ''] ?? 'unknown' },
      surface: !fromClientLine, noReply: fromClientLine, subject: 'WhatsApp message', attachments: filedNames,
    }));
  }
  if (!loggedIn) await logMessage({ tenantId, matterId, direction: 'IN', address: r.phone, template: null, body: words || (filedNames.length ? `(sent ${filedNames.join(', ')})` : ''), providerRef: null, status: 'RECEIVED' });
  await runAsSystem(() => query(`update whatsapp_inbound set matter_id = $3, filed_at = now() where id = $1 and tenant_id = $2`, [inboundId, tenantId, matterId]));
}

/** Whether a number is, exactly, one of this case's clients' numbers. */
export async function isClientOf(tenantId: string, matterId: string, phone: string): Promise<boolean> {
  const rows = await runAsSystem(() => query<{ phone: string }>(
    `select phone from matter_contact where tenant_id = $1 and matter_id = $2 and role = 'CLIENT' and phone is not null`, [tenantId, matterId]
  )).catch(() => []);
  return sameClientNumber(rows.map((r) => r.phone), phone);
}

/** Exact match after normalising (07700… and +447700… are the same number; 9 trailing digits in common are not). */
export const sameClientNumber = (numbers: string[], phone: string): boolean => {
  const want = normaliseE164(phone);
  return !!want && numbers.some((n) => normaliseE164(n) === want);
};

const INTENT_WORDS: Record<ClientIntent, string> = { status: 'where things are', timing: 'how long things take', waiting_on_me: 'what is waiting on them', files: 'documents sent to them', portal: 'their portal link', chasing: 'when we chase next' };

/**
 * Answer a client's plain question from their portal (client-answers.ts), on WhatsApp inside the 24 hours their message
 * opened, and keep both on the case's timeline. False when it needs a person after all.
 */
async function answerClientMessage(tenantId: string, matterId: string, phone: string, who: string, body: string, wa: WhatsAppClient): Promise<boolean> {
  const intent = clientIntent(body);
  if (!intent) return false;
  const { engine } = await import('../engine/adapters');
  const state = await runAsSystem(() => engine().getState(tenantId, matterId));
  if (!state.enrolled) return false;
  const { clientPortalView } = await import('../engine/client-portal');
  const { caseBrief, clientStatusAnswer } = await import('../engine/brief');
  const { commsDeps } = await import('./adapters');
  const { ensurePortal, portalDocuments } = await import('../client-portal');
  const now = new Date();
  const brief = caseBrief(state, now);
  const status = clientStatusAnswer(brief, now);
  const { addWorkingDays } = await import('../engine/working-days');
  const chasing = brief.waiting.filter((w) => w.role !== 'client').map((w) => ({ who: w.who, what: w.what.replace(/^./, (x) => x.toUpperCase()), chasesSent: w.chasesSent, next: w.chaseInWorkingDays === null ? null : addWorkingDays(now, Math.max(0, w.chaseInWorkingDays)).toISOString().slice(0, 10) }));
  const info = await commsDeps().contactInfo(tenantId, matterId);
  const reply = answerClient(intent, {
    view: clientPortalView(state, now),
    firstName: info.clientFirstName,
    feeEarner: info.feeEarnerName ?? info.firmName,
    portalUrl: await runAsSystem(() => ensurePortal(tenantId, matterId)).catch(() => null),
    documents: await portalDocuments({ tenant_id: tenantId, matter_id: matterId }).catch(() => []),
    quietReason: status.canAnswer ? null : status.reason,
    chasing,
    now,
  });
  if (!reply) return false;
  const sent = await wa.sendText(phone, reply);
  await logMessage({ tenantId, matterId, direction: 'OUT', address: phone, template: `answer:${intent}`, body: reply, providerRef: sent.messageId, status: 'SENT (answered from the case)' });
  const { emitMatterEvent } = await import('../events');
  await runAsSystem(() => emitMatterEvent({
    tenantId, matterId, eventType: 'WHATSAPP_ANSWERED',
    title: `${who} asked on WhatsApp about ${INTENT_WORDS[intent]}, and was answered from the case`,
    details: `They wrote: "${body.slice(0, 500)}"\n\nAnswered:\n${reply}`,
  })).catch(() => {});
  return true;
}

/** Tell a client what the automatic line is for, and to email anything else (not for a plain "thanks"). */
async function tellPassedOn(tenantId: string, matterId: string, phone: string, body: string, wa: WhatsAppClient): Promise<void> {
  const { isAcknowledgement } = await import('../engine/notes');
  if (isAcknowledgement(body)) return;
  const { commsDeps } = await import('./adapters');
  const info = await commsDeps().contactInfo(tenantId, matterId);
  const reply = botOnlyReply(info.clientFirstName, info.feeEarnerName ?? info.firmName);
  const sent = await wa.sendText(phone, reply);
  await logMessage({ tenantId, matterId, direction: 'OUT', address: phone, template: 'passed_on', body: reply, providerRef: sent.messageId, status: 'SENT' });
}

/** Messages from numbers on no case (or on more than one), for a person to file or set aside. */
export async function waitingInbound(tenantId: string): Promise<Array<{ id: string; phone: string; profileName: string | null; body: string | null; hasFile: boolean; receivedAt: string }>> {
  const rows = await runAsSystem(() => query<{ id: string; phone: string; profile_name: string | null; body: string | null; media: unknown; received_at: Date }>(
    `select id, phone, profile_name, body, media, received_at from whatsapp_inbound where tenant_id = $1 and filed_at is null and set_aside_at is null order by received_at desc limit 100`,
    [tenantId]
  )).catch(() => []);
  return rows.map((r) => ({ id: r.id, phone: r.phone, profileName: r.profile_name, body: r.body, hasFile: !!r.media, receivedAt: r.received_at.toISOString() }));
}

export async function setAsideInbound(tenantId: string, id: string): Promise<void> {
  await runAsSystem(() => query(`update whatsapp_inbound set set_aside_at = now() where id = $1 and tenant_id = $2`, [id, tenantId]));
}

/** Meta's delivery report: a failure is kept on the message's record with Meta's reason. */
export async function recordStatus(tenantId: string, s: InboundStatus): Promise<void> {
  if (s.status !== 'failed') return;
  await runAsSystem(() => query(
    `update client_message set status = $3 where tenant_id = $1 and channel = 'whatsapp' and provider_ref = $2`,
    [tenantId, s.messageId, `FAILED: ${s.error ?? 'WhatsApp could not deliver it'}`]
  )).catch(() => {});
}

/** What the client's portal shows about WhatsApp: whether the firm has it, whether this client has it on, and to which number. */
export async function portalWhatsApp(tenantId: string, matterId: string): Promise<{ available: boolean; on: boolean; phoneEnd: string | null; firmNumber: string | null }> {
  const wa = await whatsappFor(tenantId).catch(() => null);
  if (!wa) return { available: false, on: false, phoneEnd: null, firmNumber: null };
  const c = await runAsSystem(() => queryOne<{ phone: string | null; whatsapp_opt_in: boolean }>(
    `select phone, whatsapp_opt_in from matter_contact where matter_id = $1 and tenant_id = $2 and role = 'CLIENT' order by last_seen_at desc nulls last limit 1`, [matterId, tenantId]
  )).catch(() => null);
  const digits = c?.phone ? normaliseE164(c.phone) : null;
  return { available: true, on: !!c?.whatsapp_opt_in && !!digits, phoneEnd: digits ? digits.slice(-4) : null, firmNumber: wa.connection?.displayPhone ?? null };
}

/**
 * The client turns WhatsApp updates on (with their mobile, and their agreement, which Meta asks a business to have)
 * or off, from their portal. Recorded on the case's timeline with when and the number, as the record of consent.
 */
export async function setClientWhatsApp(tenantId: string, matterId: string, input: { on: boolean; phone?: string | null }): Promise<void> {
  const c = await runAsSystem(() => queryOne<{ id: string; phone: string | null }>(
    `select id, phone from matter_contact where matter_id = $1 and tenant_id = $2 and role = 'CLIENT' order by last_seen_at desc nulls last limit 1`, [matterId, tenantId]
  ));
  if (!c) throw Object.assign(new Error('We could not find you on this case. Please call us.'), { status: 404 });
  let phone = c.phone;
  if (input.on) {
    const digits = normaliseE164(input.phone ?? c.phone ?? '');
    if (!/^\d{10,15}$/.test(digits) || (digits.startsWith('44') && !/^447\d{9}$/.test(digits))) throw Object.assign(new Error('Enter your mobile number, like 07700 900123.'), { status: 400 });
    phone = `+${digits}`;
  }
  await runAsSystem(() => query(`update matter_contact set phone = $2, whatsapp_opt_in = $3 where id = $1`, [c.id, phone, input.on]));
  const { emitMatterEvent } = await import('../events');
  await runAsSystem(() => emitMatterEvent({
    tenantId, matterId, eventType: 'WHATSAPP_CONSENT',
    title: input.on ? `The client turned on WhatsApp updates (${phone})` : 'The client turned off WhatsApp updates',
    details: input.on ? 'On their portal, agreeing to updates about this case on WhatsApp.' : 'On their portal. Updates go by email.',
  })).catch(() => {});
}
