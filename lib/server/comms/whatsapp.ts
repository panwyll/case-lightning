/**
 * WhatsApp via the Meta Cloud API (component #5). Sending is a single POST; inbound
 * messages arrive on a webhook that Meta verifies with a GET challenge and signs with
 * X-Hub-Signature-256 (HMAC-SHA256 of the raw body with the app secret).
 * Transport is injectable for tests.
 */
import crypto from 'node:crypto';

export type WhatsAppTransport = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; text(): Promise<string> }>;

export interface WhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  appSecret?: string;
  verifyToken?: string;
  apiVersion?: string;
}

export class WhatsAppClient {
  constructor(
    private cfg: WhatsAppConfig,
    private transport: WhatsAppTransport = async (url, init) => {
      const r = await fetch(url, init);
      return { status: r.status, text: () => r.text(), arrayBuffer: () => r.arrayBuffer() } as { status: number; text(): Promise<string> };
    }
  ) {}

  private get root(): string {
    return `https://graph.facebook.com/${this.cfg.apiVersion ?? 'v21.0'}`;
  }
  private get base(): string {
    return `${this.root}/${this.cfg.phoneNumberId}`;
  }

  private async get<T>(url: string): Promise<T> {
    const res = await this.transport(url, { method: 'GET', headers: { authorization: `Bearer ${this.cfg.accessToken}` } });
    const text = await res.text();
    if (res.status >= 400) throw new Error(metaError(res.status, text));
    return JSON.parse(text || '{}') as T;
  }

  /** The number as Meta has it: proves the ID and the token belong together. */
  async phoneInfo(): Promise<{ displayPhone: string | null; verifiedName: string | null; quality: string | null }> {
    const r = await this.get<{ display_phone_number?: string; verified_name?: string; quality_rating?: string }>(`${this.base}?fields=display_phone_number,verified_name,quality_rating`);
    return { displayPhone: r.display_phone_number ?? null, verifiedName: r.verified_name ?? null, quality: r.quality_rating ?? null };
  }

  /** Where a template stands at Meta (APPROVED, PENDING, REJECTED), or null when the account has none by that name. */
  async templateStatus(wabaId: string, name: string): Promise<string | null> {
    const r = await this.get<{ data?: Array<{ name?: string; status?: string; language?: string }> }>(`${this.root}/${wabaId}/message_templates?name=${encodeURIComponent(name)}&fields=name,status,language`);
    return r.data?.find((t) => t.name === name)?.status ?? null;
  }

  /** Submit a utility template for Meta's approval. */
  async createTemplate(wabaId: string, t: { name: string; language: string; body: string; example: string[] }): Promise<{ status: string | null }> {
    const res = await this.transport(`${this.root}/${wabaId}/message_templates`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: t.name, language: t.language, category: 'UTILITY', components: [{ type: 'BODY', text: t.body, example: { body_text: [t.example] } }] }),
    });
    const text = await res.text();
    if (res.status >= 400) throw new Error(metaError(res.status, text));
    return { status: (JSON.parse(text || '{}') as { status?: string }).status ?? 'PENDING' };
  }

  /** A photo or document a client sent: its bytes, from Meta's short-lived media link (which takes the same token). */
  async downloadMedia(mediaId: string): Promise<{ bytes: Buffer; mimeType: string }> {
    const meta = await this.get<{ url?: string; mime_type?: string }>(`${this.root}/${mediaId}`);
    if (!meta.url) throw new Error('Meta gave no link for that file.');
    const res = await this.transport(meta.url, { method: 'GET', headers: { authorization: `Bearer ${this.cfg.accessToken}` } });
    if (res.status >= 400) throw new Error(`The file could not be fetched from Meta (${res.status}).`);
    const r = res as unknown as { arrayBuffer?: () => Promise<ArrayBuffer> };
    const bytes = r.arrayBuffer ? Buffer.from(await r.arrayBuffer()) : Buffer.from(await res.text(), 'binary');
    return { bytes, mimeType: meta.mime_type ?? 'application/octet-stream' };
  }

  /**
   * Embedded Signup, step 2: our app subscribed to the firm's WhatsApp account, so its messages reach us. With an
   * override, that account's deliveries go to the firm's own webhook address (Meta: Webhooks > Override), checked
   * there with the verify token given.
   */
  async subscribeApp(wabaId: string, override?: { uri: string; verifyToken: string }): Promise<void> {
    const res = await this.transport(`${this.root}/${wabaId}/subscribed_apps`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(override ? { override_callback_uri: override.uri, verify_token: override.verifyToken } : {}),
    });
    if (res.status >= 400) throw new Error(metaError(res.status, await res.text()));
  }

  /** Embedded Signup, step 3: the number registered for the Cloud API. The PIN becomes (or must be) its two-step PIN. */
  async registerNumber(pin: string): Promise<void> {
    const res = await this.transport(`${this.base}/register`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
    });
    if (res.status >= 400) throw new Error(metaError(res.status, await res.text()));
  }

  /** Free-form text (allowed inside the 24h customer-service window; otherwise Meta requires an approved template). */
  async sendText(to: string, body: string): Promise<{ messageId: string | null }> {
    const res = await this.transport(`${this.base}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: normaliseE164(to), type: 'text', text: { preview_url: false, body } }),
    });
    const text = await res.text();
    if (res.status >= 400) throw new Error(metaError(res.status, text));
    const parsed = JSON.parse(text || '{}') as { messages?: Array<{ id: string }> };
    return { messageId: parsed.messages?.[0]?.id ?? null };
  }

  /**
   * Up to three reply buttons under a message (inside the 24h window only). Meta's limits: body 1024 characters, each
   * button's title 20 and id 256, footer 60. A tap comes back as a message carrying the button's id.
   */
  async sendButtons(to: string, body: string, buttons: Array<{ id: string; title: string }>, footer?: string): Promise<{ messageId: string | null }> {
    const res = await this.transport(`${this.base}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normaliseE164(to),
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: body.slice(0, 1024) },
          ...(footer ? { footer: { text: footer.slice(0, 60) } } : {}),
          action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
        },
      }),
    });
    const text = await res.text();
    if (res.status >= 400) throw new Error(metaError(res.status, text));
    const parsed = JSON.parse(text || '{}') as { messages?: Array<{ id: string }> };
    return { messageId: parsed.messages?.[0]?.id ?? null };
  }

  /** Approved message template with positional body parameters (outside the 24h window). */
  async sendTemplate(to: string, templateName: string, params: string[], language = 'en_GB'): Promise<{ messageId: string | null }> {
    const res = await this.transport(`${this.base}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.cfg.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: normaliseE164(to),
        type: 'template',
        template: { name: templateName, language: { code: language }, components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) }] : [] },
      }),
    });
    const text = await res.text();
    if (res.status >= 400) throw new Error(metaError(res.status, text));
    const parsed = JSON.parse(text || '{}') as { messages?: Array<{ id: string }> };
    return { messageId: parsed.messages?.[0]?.id ?? null };
  }

  verifyChallenge(params: { mode: string | null; token: string | null; challenge: string | null }): string | null {
    if (params.mode === 'subscribe' && this.cfg.verifyToken && params.token === this.cfg.verifyToken) return params.challenge;
    return null;
  }

  verifySignature(rawBody: string, header: string | null): boolean {
    if (!this.cfg.appSecret) return false;
    if (!header) return false;
    const expected = crypto.createHmac('sha256', this.cfg.appSecret).update(rawBody).digest('hex');
    const given = header.replace(/^sha256=/, '').trim();
    if (given.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
  }
}

export interface InboundMessage {
  from: string; // E.164 without '+'
  messageId: string;
  text: string;
  timestamp: string;
  profileName: string | null;
}

/** Pull text messages out of a Meta webhook payload (statuses and non-text are ignored). */
export function parseInbound(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = ((payload as { entry?: unknown[] })?.entry ?? []) as Array<{ changes?: Array<{ value?: { messages?: Array<Record<string, unknown>>; contacts?: Array<{ wa_id?: string; profile?: { name?: string } }> } }> }>;
  for (const e of entries) {
    for (const ch of e.changes ?? []) {
      const v = ch.value;
      const names = new Map((v?.contacts ?? []).map((c) => [c.wa_id ?? '', c.profile?.name ?? null]));
      for (const m of v?.messages ?? []) {
        if (m.type !== 'text') continue;
        const body = (m.text as { body?: string } | undefined)?.body ?? '';
        if (!body.trim()) continue;
        out.push({ from: String(m.from ?? ''), messageId: String(m.id ?? ''), text: body, timestamp: String(m.timestamp ?? ''), profileName: names.get(String(m.from ?? '')) ?? null });
      }
    }
  }
  return out;
}

/** Meta's error in its own words ("(#131047) Re-engagement message"), with the status. */
export function metaError(status: number, text: string): string {
  try {
    const e = (JSON.parse(text) as { error?: { message?: string; code?: number; error_data?: { details?: string } } }).error;
    if (e?.message) return `WhatsApp said: ${e.error_data?.details ?? e.message}${e.code ? ` (code ${e.code})` : ''}`;
  } catch { /* not JSON */ }
  return `WhatsApp refused it (${status}): ${text.slice(0, 300)}`;
}

/** A client message as filed: words, or a photo or document (with its caption), from a number. */
export interface InboundItem {
  from: string;
  messageId: string;
  text: string;
  timestamp: string;
  profileName: string | null;
  /** The business number it was sent to (Meta's phone_number_id): which firm it is for. */
  toPhoneNumberId: string | null;
  media: { id: string; mimeType: string | null; fileName: string | null } | null;
  /** A tapped button: its id (an interactive reply button's id, or a template quick reply's payload). */
  buttonId?: string | null;
}

/** A delivery report: sent, delivered, read, or failed (with Meta's reason). */
export interface InboundStatus { messageId: string; status: string; recipient: string; error: string | null }

/** Everything in a Meta webhook payload: client messages (words, photos, documents) and delivery reports. */
export function parseWebhook(payload: unknown): { messages: InboundItem[]; statuses: InboundStatus[] } {
  const messages: InboundItem[] = [];
  const statuses: InboundStatus[] = [];
  type Value = { metadata?: { phone_number_id?: string }; messages?: Array<Record<string, any>>; statuses?: Array<Record<string, any>>; contacts?: Array<{ wa_id?: string; profile?: { name?: string } }> };
  const entries = ((payload as { entry?: unknown[] })?.entry ?? []) as Array<{ changes?: Array<{ value?: Value }> }>;
  for (const e of entries) {
    for (const ch of e.changes ?? []) {
      const v = ch.value;
      const names = new Map((v?.contacts ?? []).map((c) => [c.wa_id ?? '', c.profile?.name ?? null]));
      for (const m of v?.messages ?? []) {
        const from = String(m.from ?? '');
        const base = { from, messageId: String(m.id ?? ''), timestamp: String(m.timestamp ?? ''), profileName: names.get(from) ?? null, toPhoneNumberId: v?.metadata?.phone_number_id ?? null };
        if (m.type === 'text') {
          const body = String(m.text?.body ?? '');
          if (body.trim()) messages.push({ ...base, text: body, media: null });
        } else if (m.type === 'image' || m.type === 'document' || m.type === 'audio') {
          const media = m[m.type] ?? {};
          if (media.id) messages.push({ ...base, text: String(media.caption ?? ''), media: { id: String(media.id), mimeType: media.mime_type ?? null, fileName: media.filename ?? null } });
        } else if (m.type === 'button' || m.type === 'interactive') {
          const body = String(m.button?.text ?? m.interactive?.button_reply?.title ?? '');
          const buttonId = m.interactive?.button_reply?.id ?? m.button?.payload ?? null;
          if (body.trim()) messages.push({ ...base, text: body, media: null, buttonId: buttonId ? String(buttonId) : null });
        }
      }
      for (const st of v?.statuses ?? []) {
        const err = st.errors?.[0];
        statuses.push({ messageId: String(st.id ?? ''), status: String(st.status ?? ''), recipient: String(st.recipient_id ?? ''), error: err ? `${err.error_data?.details ?? err.title ?? err.message ?? 'failed'}${err.code ? ` (code ${err.code})` : ''}` : null });
      }
    }
  }
  return { messages, statuses };
}

export function normaliseE164(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return `44${digits.slice(1)}`; // UK national → E.164
  return digits;
}

/**
 * Embedded Signup, step 1: the code Meta's popup returns (good for five minutes) exchanged, server to server, for a
 * business token scoped to that one firm (Meta: Onboarding business customers as a Tech Provider).
 */
export async function exchangeSignupCode(input: { appId: string; appSecret: string; code: string; apiVersion?: string }, transport?: WhatsAppTransport): Promise<string> {
  const url = `https://graph.facebook.com/${input.apiVersion ?? 'v21.0'}/oauth/access_token?client_id=${encodeURIComponent(input.appId)}&client_secret=${encodeURIComponent(input.appSecret)}&code=${encodeURIComponent(input.code)}`;
  const send: WhatsAppTransport = transport ?? (async (u, init) => { const r = await fetch(u, init); return { status: r.status, text: () => r.text() }; });
  const res = await send(url, { method: 'GET', headers: {} });
  const text = await res.text();
  if (res.status >= 400) throw new Error(metaError(res.status, text));
  const token = (JSON.parse(text || '{}') as { access_token?: string }).access_token;
  if (!token) throw new Error('Meta returned no token for that sign-up.');
  return token;
}
