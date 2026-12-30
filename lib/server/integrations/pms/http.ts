/**
 * The OAuth 2.0 HTTP layer shared by Clio and Actionstep: the authorization-code flow, token refresh (60 s before expiry,
 * and once more on a 401), retries on 429 and 5xx with the server's Retry-After, and JSON or bytes back. Each vendor's
 * client builds its paths and payloads on top of this and knows nothing about tokens.
 *
 * Tokens live in a PmsTokenStore (Postgres, encrypted: adapters.ts). A refresh token the system refuses marks the
 * connection as needing to be reconnected, rather than retrying forever.
 */
import crypto from 'node:crypto';
import { fetchTransport, type HttpResponse, type HttpTransport } from '../leap/client';
import { PmsError, type PmsSystemKey, type PmsTokens } from './types';

export type { HttpResponse, HttpTransport };

export interface PmsTokenStore {
  load(tenantId: string, system: PmsSystemKey): Promise<PmsTokens | null>;
  save(tenantId: string, system: PmsSystemKey, tokens: PmsTokens): Promise<void>;
  /** The system refused our refresh token: the firm has to connect again. */
  markDisconnected(tenantId: string, system: PmsSystemKey, reason: string): Promise<void>;
}

export interface OAuthConfig {
  system: PmsSystemKey;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
  /** Where the API lives when the token response does not say (Clio's region host). */
  apiBaseUrl: string;
  /** Anything else the sign-in address carries. */
  authorizeParams?: Record<string, string>;
  /** Read anything else the token response carries (Actionstep's api_endpoint). */
  tokenExtras?: (body: Record<string, unknown>) => Partial<PmsTokens>;
  /** Headers every API call carries besides the bearer token (Actionstep's JSON:API media type). */
  headers?: Record<string, string>;
  maxRetries?: number;
  backoffMs?: number;
}

export interface RequestOptions {
  query?: Record<string, string | number | null | undefined>;
  json?: unknown;
  body?: string | Buffer | FormData;
  headers?: Record<string, string>;
  /** Return the bytes, not parsed JSON. */
  raw?: boolean;
  /** Treat 404 as null rather than an error. */
  allow404?: boolean;
  /** Send without our bearer token (a signed upload URL). */
  anonymous?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(48).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

/** The address a firm's admin is sent to, to allow CONVEYi in. */
export function authorizeUrl(cfg: Pick<OAuthConfig, 'authorizeUrl' | 'clientId' | 'redirectUri' | 'scopes' | 'authorizeParams'>, state: string, challenge?: string | null): string {
  const qs = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: cfg.redirectUri, state, ...(cfg.authorizeParams ?? {}) });
  if (cfg.scopes.length) qs.set('scope', cfg.scopes.join(' '));
  if (challenge) { qs.set('code_challenge', challenge); qs.set('code_challenge_method', 'S256'); }
  return `${cfg.authorizeUrl}?${qs}`;
}

export class OAuthHttp {
  private inflight: Promise<PmsTokens> | null = null;

  constructor(
    readonly cfg: OAuthConfig,
    readonly tenantId: string,
    private tokens: PmsTokenStore,
    private transport: HttpTransport = fetchTransport,
    private now: () => number = () => Date.now()
  ) {}

  /** Swap the code the system sent back for tokens, and keep them. */
  async exchangeCode(code: string, verifier?: string | null): Promise<PmsTokens> {
    const t = await this.tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: this.cfg.redirectUri, ...(verifier ? { code_verifier: verifier } : {}) });
    await this.tokens.save(this.tenantId, this.cfg.system, t);
    return t;
  }

  private async tokenRequest(params: Record<string, string>): Promise<PmsTokens> {
    const res = await this.transport(this.cfg.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, ...params }).toString(),
    });
    const text = await res.text();
    if (res.status !== 200) throw new PmsError(`${this.cfg.label} refused the sign-in (${res.status}): ${text.slice(0, 200)}`, res.status, res.status >= 500);
    const body = JSON.parse(text) as Record<string, unknown>;
    if (typeof body.access_token !== 'string') throw new PmsError(`${this.cfg.label} sent no access token.`, 502, false);
    return {
      accessToken: body.access_token,
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
      expiresAt: this.now() + (Number(body.expires_in) || 3600) * 1000,
      ...(this.cfg.tokenExtras?.(body) ?? {}),
    };
  }

  private async current(force = false): Promise<PmsTokens> {
    const t = await this.tokens.load(this.tenantId, this.cfg.system);
    if (!t) throw new PmsError(`${this.cfg.label} is not connected for this firm. Connect it under Tools.`, 503, false);
    if (!force && t.expiresAt - 60_000 > this.now()) return t;
    if (!t.refreshToken) throw new PmsError(`The ${this.cfg.label} sign-in has expired. Connect it again under Tools.`, 401, false);
    if (!this.inflight) {
      this.inflight = this.tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refreshToken })
        .then(async (n) => {
          const merged: PmsTokens = { ...n, refreshToken: n.refreshToken ?? t.refreshToken, apiBaseUrl: n.apiBaseUrl ?? t.apiBaseUrl ?? null };
          await this.tokens.save(this.tenantId, this.cfg.system, merged);
          return merged;
        })
        .catch(async (err: PmsError) => {
          if (!err.retryable) await this.tokens.markDisconnected(this.tenantId, this.cfg.system, err.message);
          throw err;
        })
        .finally(() => { this.inflight = null; });
    }
    return this.inflight;
  }

  /** Where this firm's API is. */
  async baseUrl(): Promise<string> {
    const t = await this.tokens.load(this.tenantId, this.cfg.system);
    return (t?.apiBaseUrl || this.cfg.apiBaseUrl).replace(/\/+$/, '');
  }

  /** One API call: a path under the firm's base URL, or a full URL (a next-page link, a signed upload URL). */
  async request<T = unknown>(method: string, pathOrUrl: string, opts: RequestOptions = {}): Promise<T> {
    const max = this.cfg.maxRetries ?? 3;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const full = /^https?:\/\//.test(pathOrUrl);
      const url = new URL(full ? pathOrUrl : `${await this.baseUrl()}${pathOrUrl}`);
      // Our token goes only to the firm's own API host: a next-page link that pointed anywhere else is refused.
      if (full && !opts.anonymous && url.origin !== new URL(await this.baseUrl()).origin) {
        throw new PmsError(`${this.cfg.label} sent a link to another host (${url.host}); not followed.`, 502, false);
      }
      for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, String(v));
      const headers: Record<string, string> = { accept: 'application/json', ...(opts.anonymous ? {} : this.cfg.headers ?? {}), ...(opts.headers ?? {}) };
      if (!opts.anonymous) headers.authorization = `Bearer ${(await this.current()).accessToken}`;
      let body = opts.body;
      if (opts.json !== undefined) { body = JSON.stringify(opts.json); headers['content-type'] ??= 'application/json'; }
      const res = await this.transport(url.toString(), { method, headers, body });
      if (res.status === 401 && !opts.anonymous && !refreshed) {
        refreshed = true;
        await this.current(true);
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < max) {
        const after = Number(res.headers['retry-after']);
        await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 30_000) : (this.cfg.backoffMs ?? 500) * 2 ** attempt);
        continue;
      }
      if (res.status === 404 && opts.allow404) return null as T;
      if (res.status < 200 || res.status >= 300) {
        const text = await res.text().catch(() => '');
        throw new PmsError(`${this.cfg.label} answered ${res.status} to ${method} ${url.pathname}: ${text.slice(0, 300)}`, res.status, res.status === 429 || res.status >= 500, text);
      }
      if (opts.raw) {
        const bytes = Buffer.from(await res.arrayBuffer());
        return { bytes, mimeType: res.headers['content-type']?.split(';')[0] ?? null, fileName: fileNameOf(res.headers['content-disposition']) } as T;
      }
      const text = await res.text();
      return (text ? JSON.parse(text) : null) as T;
    }
  }
}

function fileNameOf(cd: string | undefined): string | null {
  if (!cd) return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd);
  if (star) return decodeURIComponent(star[1].replace(/"/g, ''));
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  return plain ? plain[1] : null;
}
