/**
 * Clio Manage (API v4) as a case system: the PmsApi over Clio's REST API. Paths and fields live in endpoints.ts, field
 * names in mapping.ts, tokens and retries in pms/http.ts. This file is what each call asks Clio, in what order.
 */
import { OAuthHttp, type HttpTransport, type OAuthConfig, type PmsTokenStore } from '../pms/http';
import { PmsError, type PmsAccount, type PmsApi, type PmsDocument, type PmsListOptions, type PmsMatter, type PmsNewMatter, type PmsPage, type PmsParty, type PmsPracticeArea, type PmsStaff } from '../pms/types';
import { CLIO_FIELDS, CLIO_HOSTS, CLIO_ORDER, CLIO_PATHS } from './endpoints';
import { clientParty, data, nextPage, toDocument, toMatter, toParty, toPracticeArea, toStaff } from './mapping';

type Raw = Record<string, unknown>;

export interface ClioAppConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** eu (UK firms), us, ca, au; or a host of its own. */
  region: string;
  host?: string | null;
  maxRetries?: number;
  backoffMs?: number;
}

export function clioHost(cfg: Pick<ClioAppConfig, 'region' | 'host'>): string {
  return (cfg.host || CLIO_HOSTS[cfg.region] || CLIO_HOSTS.eu).replace(/\/+$/, '');
}

export function clioOAuth(cfg: ClioAppConfig): OAuthConfig {
  const host = clioHost(cfg);
  return {
    system: 'clio', label: 'Clio',
    authorizeUrl: `${host}${CLIO_PATHS.authorize}`, tokenUrl: `${host}${CLIO_PATHS.token}`,
    clientId: cfg.clientId, clientSecret: cfg.clientSecret, redirectUri: cfg.redirectUri,
    // Clio's permissions are chosen on the app in its developer portal, not asked for per request.
    scopes: [],
    apiBaseUrl: host,
    // Without this Clio shows its own error page when the admin says no, instead of sending them back here.
    authorizeParams: { redirect_on_decline: 'true' },
    maxRetries: cfg.maxRetries, backoffMs: cfg.backoffMs,
  };
}

export class ClioClient implements PmsApi {
  readonly system = 'clio' as const;
  readonly http: OAuthHttp;
  private me: PmsAccount | null = null;

  constructor(cfg: ClioAppConfig, tenantId: string, tokens: PmsTokenStore, transport?: HttpTransport, now?: () => number) {
    this.http = new OAuthHttp(clioOAuth(cfg), tenantId, tokens, transport, now);
  }

  private get<T = Raw>(path: string, query?: Record<string, string | number | null | undefined>, allow404 = false) {
    return this.http.request<T>('GET', path, { query, allow404 });
  }

  async account(): Promise<PmsAccount> {
    if (this.me) return this.me;
    const u = toStaff(data(await this.get(CLIO_PATHS.whoAmI, { fields: CLIO_FIELDS.user })));
    this.me = { id: u?.id ?? null, name: u?.name ?? null, user: u };
    return this.me;
  }

  async practiceAreas(): Promise<PmsPracticeArea[]> {
    const out: PmsPracticeArea[] = [];
    let url: string | null = CLIO_PATHS.practiceAreas;
    let query: Record<string, string | number> | undefined = { fields: CLIO_FIELDS.practiceArea, order: CLIO_ORDER, limit: 200 };
    while (url) {
      const body: unknown = await this.get(url, query);
      for (const p of data<unknown[]>(body) ?? []) { const a = toPracticeArea(p); if (a) out.push(a); }
      url = nextPage(body);
      query = undefined; // the next-page URL carries its own query
    }
    return out;
  }

  async listMatters(opts: PmsListOptions = {}): Promise<PmsPage<PmsMatter>> {
    const host = await this.http.baseUrl();
    const body = opts.cursor
      ? await this.get(opts.cursor)
      : await this.get(CLIO_PATHS.matters, { fields: CLIO_FIELDS.matter, order: CLIO_ORDER, limit: Math.min(opts.limit ?? 200, 200), updated_since: opts.updatedSince ?? undefined });
    return { items: (data<unknown[]>(body) ?? []).map((m) => toMatter(m, host)), next: nextPage(body) };
  }

  async getMatter(id: string): Promise<PmsMatter | null> {
    const body = await this.get(CLIO_PATHS.matter(id), { fields: CLIO_FIELDS.matter }, true);
    return body ? toMatter(data(body), await this.http.baseUrl()) : null;
  }

  /** The client, then every contact related to the matter, once each. */
  async matterParties(matterId: string, known?: PmsParty | null): Promise<PmsParty[]> {
    const out = new Map<string, PmsParty>();
    const m = known ? null : await this.get(CLIO_PATHS.matter(matterId), { fields: CLIO_FIELDS.matter }, true);
    const client = known ?? (m ? clientParty(data(m)) : null);
    if (client) out.set(client.id, client);
    let url: string | null = CLIO_PATHS.relationships;
    let query: Record<string, string | number> | undefined = { matter_id: matterId, fields: CLIO_FIELDS.relationship, limit: 200 };
    while (url) {
      const body: unknown = await this.get(url, query);
      for (const r of data<unknown[]>(body) ?? []) { const p = toParty(r); if (p && !out.has(p.id)) out.set(p.id, p); }
      url = nextPage(body);
      query = undefined;
    }
    return [...out.values()];
  }

  async listDocuments(matterId: string, opts: PmsListOptions = {}): Promise<PmsPage<PmsDocument>> {
    const body = opts.cursor
      ? await this.get(opts.cursor)
      : await this.get(CLIO_PATHS.documents, { matter_id: matterId, fields: CLIO_FIELDS.document, order: CLIO_ORDER, limit: Math.min(opts.limit ?? 200, 200), updated_since: opts.updatedSince ?? undefined });
    return { items: (data<unknown[]>(body) ?? []).map((d) => toDocument(d, matterId)).filter((d): d is PmsDocument => !!d), next: nextPage(body) };
  }

  /** Changed documents on every matter at once: one request for a firm, not one for each of its cases. */
  async listChangedDocuments(opts: PmsListOptions): Promise<PmsPage<PmsDocument>> {
    const body = opts.cursor
      ? await this.get(opts.cursor)
      : await this.get(CLIO_PATHS.documents, { fields: CLIO_FIELDS.changedDocument, order: CLIO_ORDER, limit: Math.min(opts.limit ?? 200, 200), updated_since: opts.updatedSince ?? undefined });
    const items = (data<Raw[]>(body) ?? []).flatMap((d) => {
      const matterId = (d?.matter as Raw | null | undefined)?.id;
      const doc = matterId ? toDocument(d, String(matterId)) : null; // one on a contact, or loose, is on no case
      return doc ? [doc] : [];
    });
    return { items, next: nextPage(body) };
  }

  downloadDocument(documentId: string) {
    return this.http.request<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>('GET', CLIO_PATHS.documentDownload(documentId), { raw: true });
  }

  /** Clio's three steps: create the document, PUT the bytes to the URL it gives, mark it fully uploaded. */
  async uploadDocument(matterId: string, input: { fileName: string; mimeType: string; bytes: Buffer }): Promise<{ id: string }> {
    const created = data<Raw>(await this.http.request('POST', CLIO_PATHS.documents, { query: { fields: CLIO_FIELDS.documentUpload }, json: { data: { name: input.fileName, parent: { id: Number(matterId) || matterId, type: 'Matter' } } } }));
    const id = String(created?.id ?? '');
    const version = (created?.latest_document_version ?? {}) as Raw;
    const putUrl = typeof version.put_url === 'string' ? version.put_url : null;
    if (!id || !putUrl) throw new PmsError('Clio did not give an upload address for the document.', 502, true, created);
    const headers: Record<string, string> = {};
    for (const h of (Array.isArray(version.put_headers) ? version.put_headers : []) as Array<{ name?: string; value?: string }>) if (h?.name) headers[h.name.toLowerCase()] = String(h.value ?? ''); // lower case, or a second Content-Type breaks the upload's signature
    headers['content-type'] ??= input.mimeType;
    await this.http.request('PUT', putUrl, { body: input.bytes, headers, anonymous: true });
    await this.http.request('PATCH', CLIO_PATHS.document(id), { query: { fields: 'id' }, json: { data: { uuid: version.uuid, fully_uploaded: true } } });
    return { id };
  }

  async addNote(matterId: string, input: { subject: string; body: string }): Promise<{ id: string }> {
    const n = data<Raw>(await this.http.request('POST', CLIO_PATHS.notes, { query: { fields: 'id' }, json: { data: { type: 'Matter', matter: { id: Number(matterId) || matterId }, subject: input.subject, detail: input.body } } }));
    return { id: String(n?.id ?? '') };
  }

  /** A sent email as a Clio email communication on the matter; where Clio refuses it, a note with the same text. */
  async fileEmail(matterId: string, input: { subject: string; body: string; to: string | null; from: string | null; at: string }): Promise<{ id: string }> {
    try {
      const c = data<Raw>(await this.http.request('POST', CLIO_PATHS.communications, { query: { fields: 'id' }, json: { data: { type: 'EmailCommunication', subject: input.subject, body: input.body, received_at: input.at, matter: { id: Number(matterId) || matterId } } } }));
      return { id: String(c?.id ?? '') };
    } catch (err) {
      if (err instanceof PmsError && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 429) {
        return this.addNote(matterId, { subject: `Email: ${input.subject}`.slice(0, 120), body: `Sent ${input.at.slice(0, 16).replace('T', ' ')}${input.from ? ` by ${input.from}` : ''}${input.to ? ` to ${input.to}` : ''}\n\n${input.body}` });
      }
      throw err;
    }
  }

  /** Clio gives every task to someone: the fee earner where known, else whoever connected Clio. */
  async createTask(matterId: string, input: { name: string; description: string; dueDate?: string | null; assigneeId?: string | null }): Promise<{ id: string }> {
    const assignee = input.assigneeId ?? (await this.account()).user?.id ?? null;
    const t = data<Raw>(await this.http.request('POST', CLIO_PATHS.tasks, {
      query: { fields: 'id' },
      json: { data: { name: input.name, description: input.description, matter: { id: Number(matterId) || matterId }, ...(assignee ? { assignee: { id: Number(assignee) || assignee, type: 'User' } } : {}), ...(input.dueDate ? { due_at: input.dueDate } : {}) } },
    }));
    return { id: String(t?.id ?? '') };
  }

  async completeTask(taskId: string): Promise<void> {
    await this.http.request('PATCH', CLIO_PATHS.task(taskId), { query: { fields: 'id' }, json: { data: { status: 'complete' } } });
  }

  async staff(): Promise<PmsStaff[]> {
    const out: PmsStaff[] = [];
    let url: string | null = CLIO_PATHS.users;
    let query: Record<string, string | number> | undefined = { fields: CLIO_FIELDS.user, order: CLIO_ORDER, limit: 200 };
    while (url) {
      const body: unknown = await this.get(url, query);
      for (const u of data<unknown[]>(body) ?? []) { const s = toStaff(u); if (s) out.push(s); }
      url = nextPage(body);
      query = undefined;
    }
    return out;
  }

  /** A new matter for a new case: the client contact first (Clio needs one), then the matter. */
  async createMatter(input: PmsNewMatter): Promise<{ id: string; number: string; link: string | null }> {
    const contact = data<Raw>(await this.http.request('POST', CLIO_PATHS.contacts, {
      query: { fields: 'id' },
      json: { data: { type: 'Person', first_name: input.clientFirstName ?? '', last_name: input.clientLastName, ...(input.clientEmail ? { email_addresses: [{ name: 'Home', address: input.clientEmail, default_email: true }] } : {}) } },
    }));
    if (!contact?.id) throw new PmsError('Clio did not create the client contact.', 502, false, contact);
    const responsible = input.responsibleEmail ? (await this.staff().catch(() => [])).find((s) => s.email?.toLowerCase() === input.responsibleEmail!.toLowerCase()) : null;
    const m = data<Raw>(await this.http.request('POST', CLIO_PATHS.matters, {
      query: { fields: CLIO_FIELDS.matter },
      json: { data: { client: { id: contact.id }, description: input.description, status: 'Open', ...(input.practiceAreaId ? { practice_area: { id: Number(input.practiceAreaId) || input.practiceAreaId } } : {}), ...(responsible ? { responsible_attorney: { id: Number(responsible.id) || responsible.id } } : {}) } },
    }));
    const matter = toMatter(m, await this.http.baseUrl());
    if (!matter.id) throw new PmsError('Clio did not create the matter.', 502, false, m);
    return { id: matter.id, number: matter.number, link: matter.link };
  }
}
