/**
 * A stand-in Actionstep, in memory: serves exactly the calls endpoints.ts makes, in Actionstep's shapes (records under
 * the resource's name, `linked` for includes, meta.paging, the firm's own api_endpoint from the token), so the real
 * client runs end to end in tests and on the local demo without an Actionstep account.
 */
import type { HttpResponse, HttpTransport } from '../pms/http';
import { SAMPLE_CON29 } from '../mock-papers';

type Raw = Record<string, unknown>;
const json = (status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse => {
  const text = body === undefined ? '' : JSON.stringify(body);
  return { status, headers: { 'content-type': 'application/vnd.api+json', ...headers }, text: async () => text, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer };
};

export class MockActionstep {
  /** Where this firm's data lives: what the token answer sends back as api_endpoint. */
  readonly apiEndpoint = 'https://uk-1.actionstep.com/api/';
  token = 'as-access-1';
  refresh = 'as-refresh-1';
  calls: Array<{ method: string; path: string; body?: unknown }> = [];
  throttle = 0;
  participants: Raw[] = [
    { id: '11', firstName: 'Alice', lastName: 'Okafor', displayName: 'Alice Okafor', email: 'alice@firm.example', isCompany: false },
    { id: '21', firstName: 'Priya', lastName: 'Okafor', displayName: 'Priya Okafor', email: 'priya@example.com', phone1Number: '07700 900123', isCompany: false },
    { id: '22', companyName: 'Bricks & Co Solicitors', displayName: 'Bricks & Co Solicitors', email: 'conveyancing@bricks.example', isCompany: true },
    { id: '23', firstName: 'Tom', lastName: 'Hale', displayName: 'Tom Hale', email: 'tom@example.com', isCompany: false },
  ];
  users = [{ id: '1', email: 'alice@firm.example', links: { participant: '11' } }];
  actionTypes = [{ id: '5', name: 'Residential Conveyancing - Purchase' }, { id: '6', name: 'Residential Conveyancing - Sale' }, { id: '7', name: 'Wills and Probate' }];
  participantTypes = [{ id: '30', name: 'Client' }, { id: '31', name: 'Other Side Solicitor' }, { id: '32', name: 'Estate Agent' }];
  actions: Raw[] = [];
  actionParticipants: Raw[] = [];
  folders = [{ id: '40', name: 'Searches' }];
  documents: Array<Raw & { bytes: Buffer }> = [];
  files = new Map<string, Buffer>();
  fileNotes: Raw[] = [];
  tasks: Raw[] = [];
  private n = 2000;

  constructor(opts: { seed?: boolean } = {}) {
    if (opts.seed !== false) this.seed();
  }

  private nextId() { return String(++this.n); }

  seed(): void {
    const at = '2026-12-01T09:00:00';
    this.actions.push(
      { id: '601', name: 'Purchase of 14 Oak Street, Leeds LS6 2AB', reference: 'OKA-1042', status: 'Active', createdTimestamp: at, modifiedTimestamp: at, links: { actionType: '5', assignedTo: '11' } },
      { id: '602', name: 'Sale of 9 Mill Lane, York YO1 7HP', reference: 'HAL-2210', status: 'Active', createdTimestamp: at, modifiedTimestamp: at, links: { actionType: '6', assignedTo: '11' } },
      { id: '603', name: 'Estate of M. Green', reference: 'EST-0007', status: 'Active', createdTimestamp: at, modifiedTimestamp: at, links: { actionType: '7', assignedTo: '11' } },
    );
    this.actionParticipants.push(
      { id: '601--30--21', links: { action: '601', participantType: '30', participant: '21' } },
      { id: '601--31--22', links: { action: '601', participantType: '31', participant: '22' } },
      { id: '602--30--23', links: { action: '602', participantType: '30', participant: '23' } },
    );
    this.addDocument('601', 'Local authority search (CON29)', 'pdf', SAMPLE_CON29(), '40');
  }

  addDocument(action: string, name: string, extension: string, content: string | Buffer, folder: string | null = null, at = '2026-12-02T10:00:00'): string {
    const id = this.nextId();
    const file = `DL::Actions::${action}::${id}`;
    this.files.set(file, Buffer.from(content as Buffer));
    this.documents.push({ id, name, extension, fileSize: content.length, file, createdTimestamp: at, modifiedTimestamp: at, links: { action, folder }, bytes: Buffer.from(content as Buffer) });
    return id;
  }

  /** Two to a page, to exercise paging. */
  private page(resource: string, items: Raw[], url: URL, linkedBody: Raw = {}): Raw {
    const size = Math.min(Number(url.searchParams.get('pageSize') ?? 50), 2);
    const page = Number(url.searchParams.get('page') ?? 1);
    const slice = items.slice((page - 1) * size, page * size);
    const next = new URL(url.toString());
    next.searchParams.set('page', String(page + 1));
    return { [resource]: slice, linked: linkedBody, meta: { paging: { [resource]: { recordCount: items.length, page, pageSize: size, nextPage: page * size < items.length ? next.toString() : null } } } };
  }

  private byIds(list: Raw[], ids: Array<string | null | undefined>): Raw[] {
    const want = new Set(ids.filter(Boolean) as string[]);
    return list.filter((x) => want.has(String(x.id)));
  }

  readonly transport: HttpTransport = async (urlStr, init) => {
    const url = new URL(urlStr);
    const p = url.pathname;
    const body = typeof init.body === 'string' && /json/.test(init.headers['content-type'] ?? '') ? JSON.parse(init.body) as Raw : null;
    this.calls.push({ method: init.method, path: p, body: body ?? undefined });

    if (url.origin === 'https://api.actionstep.com' && p === '/api/oauth/token') {
      const form = new URLSearchParams(String(init.body));
      if (form.get('grant_type') === 'authorization_code' && form.get('code') !== 'good-code') return json(400, { error: 'invalid_grant' });
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') !== this.refresh) return json(400, { error: 'invalid_grant' });
      this.token = `as-access-${this.nextId()}`;
      return json(200, { access_token: this.token, refresh_token: this.refresh, token_type: 'bearer', expires_in: 3600, api_endpoint: this.apiEndpoint, orgkey: 'okaforlaw' });
    }
    if (!urlStr.startsWith(this.apiEndpoint)) return json(404, { error: `not this firm's endpoint: ${url.origin}${p}` });
    if (init.headers.authorization !== `Bearer ${this.token}`) return json(401, { error: 'unauthorized' });
    if (this.throttle > 0) { this.throttle -= 1; return json(429, {}, { 'retry-after': '0' }); }
    const rest = p.replace(/^\/api\/rest\//, '');
    const now = new Date().toISOString().slice(0, 19);
    const people = (ids: Array<string | null | undefined>) => this.byIds(this.participants, ids);

    if (rest === 'users/current') return json(200, { users: this.users[0], linked: { participants: people([String((this.users[0].links as Raw).participant)]) } });
    if (rest === 'users') return json(200, this.page('users', this.users, url, { participants: people(this.users.map((u) => String((u.links as Raw).participant))) }));
    if (rest === 'actiontypes') return json(200, this.page('actiontypes', this.actionTypes, url));
    if (rest === 'participanttypes') return json(200, this.page('participanttypes', this.participantTypes, url));
    if (rest === 'actions' && init.method === 'GET') {
      const since = url.searchParams.get('modifiedTimestamp_gt');
      const list = this.actions.filter((a) => !since || `${a.modifiedTimestamp}Z` > since);
      const lk = (a: Raw, k: string) => String((a.links as Raw)[k] ?? '');
      return json(200, this.page('actions', list, url, { actiontypes: this.byIds(this.actionTypes, list.map((a) => lk(a, 'actionType'))), participants: people(list.map((a) => lk(a, 'assignedTo'))) }));
    }
    if (rest === 'actions' && init.method === 'POST') {
      const a = { ...(body!.actions as Raw), id: this.nextId(), status: 'Active', createdTimestamp: now, modifiedTimestamp: now };
      this.actions.push(a);
      return json(201, { actions: a });
    }
    const actionM = /^actions\/(\d+)$/.exec(rest);
    if (actionM) {
      const a = this.actions.find((x) => x.id === actionM[1]);
      if (!a) return json(404, {});
      const l = a.links as Raw;
      return json(200, { actions: a, linked: { actiontypes: this.byIds(this.actionTypes, [String(l.actionType)]), participants: people([String(l.assignedTo)]) } });
    }
    if (rest === 'actionparticipants' && init.method === 'GET') {
      const list = this.actionParticipants.filter((ap) => (ap.links as Raw).action === url.searchParams.get('action'));
      return json(200, this.page('actionparticipants', list, url, { participants: people(list.map((ap) => String((ap.links as Raw).participant))), participanttypes: this.byIds(this.participantTypes, list.map((ap) => String((ap.links as Raw).participantType))) }));
    }
    if (rest === 'actionparticipants' && init.method === 'POST') {
      const l = (body!.actionparticipants as Raw).links as Raw;
      const ap = { id: `${l.action}--${l.participantType}--${l.participant}`, links: l };
      this.actionParticipants.push(ap);
      return json(201, { actionparticipants: ap });
    }
    if (rest === 'participants' && init.method === 'POST') {
      const p0 = { ...(body!.participants as Raw), id: this.nextId() };
      this.participants.push(p0);
      return json(201, { participants: p0 });
    }
    if (rest === 'actiondocuments' && init.method === 'GET') {
      const list = this.documents.filter((d) => (d.links as Raw).action === url.searchParams.get('action')).map(({ bytes: _b, ...d }) => d);
      return json(200, this.page('actiondocuments', list, url, { actionfolders: this.folders }));
    }
    if (rest === 'actiondocuments' && init.method === 'POST') {
      const d = body!.actiondocuments as Raw;
      const bytes = this.files.get(String(d.file));
      if (!bytes) return json(422, { error: 'no such file' });
      const id = this.nextId();
      const file = `DL::Actions::${(d.links as Raw).action}::${id}`;
      this.files.set(file, bytes);
      const doc = { id, name: d.name, extension: String(d.name).split('.').pop(), fileSize: bytes.length, file, createdTimestamp: now, modifiedTimestamp: now, links: { action: (d.links as Raw).action, folder: null }, bytes };
      this.documents.push(doc);
      return json(201, { actiondocuments: { ...doc, bytes: undefined } });
    }
    if (rest === 'files' && init.method === 'POST') {
      const form = init.body as FormData;
      const f = form.get('file') as Blob | null;
      if (!f) return json(422, { error: 'no file part' });
      const id = `tmp-${this.nextId()}`;
      this.files.set(id, Buffer.from(await f.arrayBuffer()));
      return json(200, { files: { id, status: 'Uploaded' } });
    }
    const fileM = /^files\/(.+)$/.exec(rest);
    if (fileM && init.method === 'GET') {
      const b = this.files.get(decodeURIComponent(fileM[1]));
      if (!b) return json(404, {});
      return { status: 200, headers: { 'content-type': 'application/pdf' }, text: async () => b.toString('utf8'), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
    }
    if (rest === 'filenotes' && init.method === 'POST') {
      const n = { ...(body!.filenotes as Raw), id: this.nextId() };
      this.fileNotes.push(n);
      return json(201, { filenotes: n });
    }
    if (rest === 'tasks' && init.method === 'GET') {
      const a = url.searchParams.get('action_eq');
      const list = this.tasks.filter((t) => String((t.links as Raw)?.action) === a);
      return json(200, { tasks: list, meta: { paging: { tasks: { recordCount: list.length, nextPage: null } } } });
    }
    if (rest === 'tasks' && init.method === 'POST') {
      const t = { ...(body!.tasks as Raw), id: this.nextId() };
      this.tasks.push(t);
      return json(201, { tasks: t });
    }
    const taskM = /^tasks\/(\d+)$/.exec(rest);
    if (taskM && init.method === 'PUT') {
      const t = this.tasks.find((x) => x.id === taskM[1]);
      if (!t) return json(404, {});
      Object.assign(t, body!.tasks as Raw);
      return json(200, { tasks: t });
    }
    return json(404, { error: `mock Actionstep has no ${init.method} ${rest}` });
  };
}
