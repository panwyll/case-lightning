/**
 * A stand-in Clio, in memory: serves exactly the calls endpoints.ts makes, in Clio's shapes (data envelope, fields,
 * meta.paging.next, the three-step upload), so the real client runs end to end in tests and on the local demo without
 * a Clio account. Seeded with a small UK conveyancing firm.
 */
import type { HttpResponse, HttpTransport } from '../pms/http';
import { SAMPLE_CON29, SAMPLE_OFFER } from '../mock-papers';

type Raw = Record<string, unknown>;
const json = (status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return { status, headers: { 'content-type': 'application/json', ...headers }, text: async () => text, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer };
};
const bytesRes = (bytes: Buffer, type: string, name: string): HttpResponse => ({
  status: 200, headers: { 'content-type': type, 'content-disposition': `attachment; filename="${name}"` },
  text: async () => bytes.toString('utf8'), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
});

export interface MockClioMatter { id: number; display_number: string; description: string; status: 'Open' | 'Pending' | 'Closed'; practice_area: { id: number; name: string } | null; responsible_attorney: { id: number; name: string; email: string } | null; client: { id: number; name: string; first_name?: string; last_name?: string; primary_email_address?: string | null; primary_phone_number?: string | null }; created_at: string; updated_at: string; close_date?: string | null }

export class MockClio {
  readonly host = 'https://eu.app.clio.com';
  token = 'clio-access-1';
  refresh = 'clio-refresh-1';
  calls: Array<{ method: string; path: string; body?: unknown }> = [];
  /** Make the next n API calls answer 429 (rate limit), to exercise Retry-After. */
  throttle = 0;
  users = [{ id: 1, name: 'Alice Okafor', email: 'alice@firm.example' }, { id: 2, name: 'Ben Hale', email: 'ben@firm.example' }];
  practiceAreas = [{ id: 10, name: 'Residential Conveyancing' }, { id: 11, name: 'Probate' }, { id: 12, name: 'Commercial Property' }];
  matters: MockClioMatter[] = [];
  relationships: Array<{ id: number; matter_id: number; description: string; contact: Raw }> = [];
  documents: Array<{ id: number; matter_id: number; name: string; content_type: string; created_at: string; updated_at: string; folder: string | null; bytes: Buffer; fully_uploaded: boolean; uuid: string }> = [];
  notes: Array<{ id: number; matter_id: number; subject: string; detail: string }> = [];
  communications: Array<{ id: number; matter_id: number; subject: string; body: string; received_at: string }> = [];
  tasks: Array<{ id: number; matter_id: number; name: string; description: string; status: string; assignee: number | null }> = [];
  contacts: Array<{ id: number; name: string; email: string | null }> = [];
  private n = 1000;

  constructor(opts: { seed?: boolean } = {}) {
    if (opts.seed !== false) this.seed();
  }

  private nextId() { return ++this.n; }

  seed(): void {
    const at = '2026-12-01T09:00:00Z';
    const conv = this.practiceAreas[0], probate = this.practiceAreas[1];
    const alice = this.users[0];
    this.matters.push(
      { id: 501, display_number: 'OKA/1042', description: 'Purchase of 14 Oak Street, Leeds LS6 2AB', status: 'Open', practice_area: conv, responsible_attorney: alice, client: { id: 701, name: 'Priya Okafor', first_name: 'Priya', last_name: 'Okafor', primary_email_address: 'priya@example.com', primary_phone_number: '07700 900123' }, created_at: at, updated_at: at },
      { id: 502, display_number: 'HAL/2210', description: 'Leasehold sale: Flat 3, 7 Mill Lane, York YO1 7HP', status: 'Open', practice_area: conv, responsible_attorney: alice, client: { id: 702, name: 'Tom Hale', primary_email_address: 'tom@example.com' }, created_at: at, updated_at: at },
      { id: 503, display_number: 'EST/0007', description: 'Estate of the late M. Green', status: 'Open', practice_area: probate, responsible_attorney: alice, client: { id: 703, name: 'Sarah Green' }, created_at: at, updated_at: at },
    );
    this.relationships.push(
      { id: 801, matter_id: 501, description: "Seller's Solicitor", contact: { id: 901, name: 'Bricks & Co Solicitors', type: 'Company', primary_email_address: 'conveyancing@bricks.example' } },
      { id: 802, matter_id: 501, description: 'Estate Agent', contact: { id: 902, name: 'Leeds Homes', type: 'Company', primary_email_address: 'sales@leedshomes.example' } },
      { id: 803, matter_id: 501, description: 'Lender', contact: { id: 903, name: 'Northern Building Society', type: 'Company', primary_email_address: null } },
    );
    this.addDocument(501, 'Local authority search (CON29).pdf', 'Searches', SAMPLE_CON29());
    this.addDocument(501, 'Mortgage offer.pdf', null, SAMPLE_OFFER());
  }

  addDocument(matterId: number, name: string, folder: string | null, content: string | Buffer, at = '2026-12-02T10:00:00Z'): number {
    const id = this.nextId();
    this.documents.push({ id, matter_id: matterId, name, content_type: 'application/pdf', created_at: at, updated_at: at, folder, bytes: Buffer.from(content as Buffer), fully_uploaded: true, uuid: `u${id}` });
    return id;
  }

  private matterJson(m: MockClioMatter): Raw {
    return { ...m, etag: `"${m.updated_at}"` };
  }

  /** Lists 2 to a page, to exercise paging. */
  private page<T>(items: T[], url: URL): Raw {
    const size = Math.min(Number(url.searchParams.get('limit') ?? 200), 2);
    const start = Number(url.searchParams.get('page_token') ?? 0);
    const slice = items.slice(start, start + size);
    const more = start + size < items.length;
    const next = new URL(url.toString());
    next.searchParams.set('page_token', String(start + size));
    return { data: slice, meta: { records: items.length, paging: more ? { next: next.toString() } : {} } };
  }

  readonly transport: HttpTransport = async (urlStr, init) => {
    const url = new URL(urlStr);
    const p = url.pathname;
    const body = typeof init.body === 'string' && init.headers['content-type']?.includes('json') ? JSON.parse(init.body) : init.body;
    this.calls.push({ method: init.method, path: p, body: typeof body === 'object' && !Buffer.isBuffer(body) ? body : undefined });

    if (p === '/oauth/token') {
      const form = new URLSearchParams(String(init.body));
      if (form.get('grant_type') === 'authorization_code' && form.get('code') !== 'good-code') return json(400, { error: 'invalid_grant' });
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') !== this.refresh) return json(400, { error: 'invalid_grant' });
      this.token = `clio-access-${this.nextId()}`;
      return json(200, { access_token: this.token, refresh_token: this.refresh, token_type: 'bearer', expires_in: 2592000 });
    }
    // The signed upload URL takes no bearer token.
    if (p.startsWith('/upload/') && init.method === 'PUT') {
      const doc = this.documents.find((d) => d.uuid === p.slice('/upload/'.length));
      if (!doc) return json(404, {});
      // Signed with one Content-Type: sent twice (in two cases), fetch joins them and the signature fails.
      if (Object.keys(init.headers).filter((k) => k.toLowerCase() === 'content-type').length !== 1) return json(403, { error: 'SignatureDoesNotMatch' });
      doc.bytes = Buffer.isBuffer(init.body) ? init.body : Buffer.from(String(init.body ?? ''));
      return json(200, undefined);
    }
    if (init.headers.authorization !== `Bearer ${this.token}`) return json(401, { error: 'unauthorized' });
    if (this.throttle > 0) { this.throttle -= 1; return json(429, { error: 'rate limited' }, { 'retry-after': '0' }); }
    // Clio refuses the whole call for one field it does not have.
    if (/\bapp_url\b/.test(url.searchParams.get('fields') ?? '')) return json(400, { error: { type: 'ArgumentError', message: 'app_url is not a valid field' } });
    const now = new Date().toISOString();

    if (p === '/api/v4/users/who_am_i.json') return json(200, { data: this.users[0] });
    if (p === '/api/v4/users.json') return json(200, this.page(this.users, url));
    if (p === '/api/v4/practice_areas.json') return json(200, this.page(this.practiceAreas, url));
    if (p === '/api/v4/matters.json' && init.method === 'GET') {
      const since = url.searchParams.get('updated_since');
      const list = this.matters.filter((m) => !since || m.updated_at > since).map((m) => this.matterJson(m));
      return json(200, this.page(list, url));
    }
    if (p === '/api/v4/matters.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      const contact = this.contacts.find((c) => c.id === Number((d.client as Raw).id));
      const id = this.nextId();
      const pa = this.practiceAreas.find((a) => a.id === Number((d.practice_area as Raw | undefined)?.id)) ?? null;
      const ra = this.users.find((u) => u.id === Number((d.responsible_attorney as Raw | undefined)?.id)) ?? null;
      const m: MockClioMatter = { id, display_number: `${String(id).padStart(5, '0')}`, description: String(d.description ?? ''), status: 'Open', practice_area: pa, responsible_attorney: ra, client: { id: contact?.id ?? 0, name: contact?.name ?? '', primary_email_address: contact?.email ?? null }, created_at: now, updated_at: now };
      this.matters.push(m);
      return json(201, { data: this.matterJson(m) });
    }
    const matterM = /^\/api\/v4\/matters\/(\d+)\.json$/.exec(p);
    if (matterM) { const m = this.matters.find((x) => x.id === Number(matterM[1])); return m ? json(200, { data: this.matterJson(m) }) : json(404, {}); }
    if (p === '/api/v4/relationships.json') return json(200, this.page(this.relationships.filter((r) => r.matter_id === Number(url.searchParams.get('matter_id'))), url));
    if (p === '/api/v4/contacts.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      const id = this.nextId();
      const email = ((d.email_addresses as Raw[] | undefined)?.[0]?.address as string | undefined) ?? null;
      this.contacts.push({ id, name: [d.first_name, d.last_name].filter(Boolean).join(' '), email });
      return json(201, { data: { id } });
    }
    if (p === '/api/v4/documents.json' && init.method === 'GET') {
      const mid = Number(url.searchParams.get('matter_id'));
      const list = this.documents.filter((d) => d.matter_id === mid && d.fully_uploaded).map((d) => ({ id: d.id, name: d.name, content_type: d.content_type, created_at: d.created_at, updated_at: d.updated_at, parent: d.folder ? { id: 1, name: d.folder, type: 'Folder' } : { id: mid, type: 'Matter' }, latest_document_version: { id: d.id, size: d.bytes.length, content_type: d.content_type } }));
      return json(200, this.page(list, url));
    }
    if (p === '/api/v4/documents.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      const id = this.nextId();
      const uuid = `u${id}`;
      this.documents.push({ id, matter_id: Number((d.parent as Raw).id), name: String(d.name), content_type: 'application/octet-stream', created_at: now, updated_at: now, folder: null, bytes: Buffer.alloc(0), fully_uploaded: false, uuid });
      return json(201, { data: { id, latest_document_version: { uuid, put_url: `${this.host}/upload/${uuid}`, put_headers: [{ name: 'Content-Type', value: 'application/pdf' }, { name: 'x-amz-server-side-encryption', value: 'AES256' }] } } });
    }
    const docM = /^\/api\/v4\/documents\/(\d+)\.json$/.exec(p);
    if (docM && init.method === 'PATCH') {
      const doc = this.documents.find((d) => d.id === Number(docM[1]));
      if (!doc) return json(404, {});
      const d = (body as Raw).data as Raw;
      if (d.uuid !== doc.uuid) return json(422, { error: 'uuid does not match' });
      doc.fully_uploaded = !!d.fully_uploaded;
      return json(200, { data: { id: doc.id } });
    }
    const dl = /^\/api\/v4\/documents\/(\d+)\/download\.json$/.exec(p);
    if (dl) { const d = this.documents.find((x) => x.id === Number(dl[1])); return d ? bytesRes(d.bytes, d.content_type, d.name) : json(404, {}); }
    if (p === '/api/v4/notes.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      const id = this.nextId();
      this.notes.push({ id, matter_id: Number((d.matter as Raw).id), subject: String(d.subject), detail: String(d.detail) });
      return json(201, { data: { id } });
    }
    if (p === '/api/v4/communications.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      if (!d.received_at) return json(422, { error: { type: 'ArgumentError', message: 'received_at is required' } });
      const id = this.nextId();
      this.communications.push({ id, matter_id: Number((d.matter as Raw).id), subject: String(d.subject), body: String(d.body), received_at: String(d.received_at) });
      return json(201, { data: { id } });
    }
    if (p === '/api/v4/tasks.json' && init.method === 'GET') {
      const m = Number(url.searchParams.get('matter_id'));
      return json(200, { data: this.tasks.filter((t) => t.matter_id === m).map((t) => ({ id: t.id, name: t.name, status: t.status, matter: { id: t.matter_id } })), meta: { paging: {} } });
    }
    if (p === '/api/v4/tasks.json' && init.method === 'POST') {
      const d = (body as Raw).data as Raw;
      if (!d.assignee) return json(422, { error: 'assignee is required' });
      const id = this.nextId();
      this.tasks.push({ id, matter_id: Number((d.matter as Raw).id), name: String(d.name), description: String(d.description ?? ''), status: 'pending', assignee: Number((d.assignee as Raw).id) });
      return json(201, { data: { id } });
    }
    const taskM = /^\/api\/v4\/tasks\/(\d+)\.json$/.exec(p);
    if (taskM && init.method === 'PATCH') {
      const t = this.tasks.find((x) => x.id === Number(taskM[1]));
      if (!t) return json(404, {});
      t.status = String(((body as Raw).data as Raw).status ?? t.status);
      return json(200, { data: { id: t.id } });
    }
    return json(404, { error: `mock Clio has no ${init.method} ${p}` });
  };
}
