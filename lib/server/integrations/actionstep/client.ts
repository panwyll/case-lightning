/**
 * Actionstep as a case system: the PmsApi over Actionstep's REST API. Every call goes to the firm's own `api_endpoint`
 * (from its token), with the vnd.api+json media type. Paths live in endpoints.ts, field names in mapping.ts, tokens and
 * retries in pms/http.ts.
 */
import { OAuthHttp, type HttpTransport, type OAuthConfig, type PmsTokenStore } from '../pms/http';
import { PmsError, type PmsAccount, type PmsApi, type PmsDocument, type PmsListOptions, type PmsMatter, type PmsNewMatter, type PmsPage, type PmsParty, type PmsPracticeArea, type PmsStaff, PmsTask, type PmsTokens } from '../pms/types';
import { ACTIONSTEP_AUTH, ACTIONSTEP_MEDIA, ACTIONSTEP_PATHS, ACTIONSTEP_SCOPES, MODIFIED_SINCE, actionstepLink } from './endpoints';
import { fileIdOf, link, linked, nextPage, records, toActionType, toDocument, toMatter, toParty, toStaffFromParticipant } from './mapping';

type Raw = Record<string, unknown>;

export interface ActionstepAppConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes?: string[] | null;
  authorizeUrl?: string | null;
  tokenUrl?: string | null;
  maxRetries?: number;
  backoffMs?: number;
}

export function actionstepOAuth(cfg: ActionstepAppConfig): OAuthConfig {
  return {
    system: 'actionstep', label: 'Actionstep',
    authorizeUrl: cfg.authorizeUrl || ACTIONSTEP_AUTH.authorize, tokenUrl: cfg.tokenUrl || ACTIONSTEP_AUTH.token,
    clientId: cfg.clientId, clientSecret: cfg.clientSecret, redirectUri: cfg.redirectUri,
    scopes: cfg.scopes?.length ? cfg.scopes : ACTIONSTEP_SCOPES,
    // Never used on its own: the token says where this firm's data is.
    apiBaseUrl: 'https://api.actionstep.com/api/',
    // The firm's own address, kept with its tokens. A trailing slash, so `rest/...` joins under it.
    tokenExtras: (b) => {
      const ep = typeof b.api_endpoint === 'string' ? b.api_endpoint : null;
      return ep ? ({ apiBaseUrl: ep.endsWith('/') ? ep : `${ep}/` } as Partial<PmsTokens>) : {};
    },
    headers: { accept: ACTIONSTEP_MEDIA },
    maxRetries: cfg.maxRetries, backoffMs: cfg.backoffMs,
  };
}

export class ActionstepClient implements PmsApi {
  readonly system = 'actionstep' as const;
  readonly http: OAuthHttp;
  private me: PmsAccount | null = null;

  constructor(cfg: ActionstepAppConfig, tenantId: string, tokens: PmsTokenStore, transport?: HttpTransport, now?: () => number) {
    this.http = new OAuthHttp(actionstepOAuth(cfg), tenantId, tokens, transport, now);
  }

  /** A path under the firm's api_endpoint (which ends in /api/), or a full next-page URL. */
  private async url(path: string): Promise<string> {
    if (/^https?:\/\//.test(path)) return path;
    return `${(await this.http.baseUrl())}/${path}`;
  }

  private async get(path: string, query?: Record<string, string | number | null | undefined>, allow404 = false): Promise<Raw | null> {
    return this.http.request<Raw | null>('GET', await this.url(path), { query, allow404 });
  }

  private async send(method: 'POST' | 'PUT', path: string, body: unknown): Promise<Raw> {
    return (await this.http.request<Raw>(method, await this.url(path), { json: body, headers: { 'content-type': ACTIONSTEP_MEDIA } })) ?? {};
  }

  /** Every page of a list, following meta.paging. */
  private async all(path: string, resource: string, query: Record<string, string | number | null | undefined>, each: (body: Raw) => void): Promise<void> {
    let next: string | null = path;
    let q: typeof query | undefined = { pageSize: 200, ...query };
    while (next) {
      const body: Raw = (await this.get(next, q)) ?? {};
      each(body);
      next = records(body, resource).length ? nextPage(body, resource) : null;
      q = undefined;
    }
  }

  async account(): Promise<PmsAccount> {
    if (this.me) return this.me;
    const body = await this.get(ACTIONSTEP_PATHS.currentUser, { include: 'participant' }).catch(() => null);
    const u = body ? records(body, 'users')[0] : null;
    const pid = u ? link(u, 'participant') : null;
    const p = pid ? linked(body, 'participants').get(pid) : null;
    const staff = p ? toStaffFromParticipant(p) : u ? { id: String(u.id ?? ''), name: (u.name as string) ?? null, email: (u.email as string) ?? null } : null;
    this.me = { id: null, name: null, user: staff };
    return this.me;
  }

  async practiceAreas(): Promise<PmsPracticeArea[]> {
    const out: PmsPracticeArea[] = [];
    await this.all(ACTIONSTEP_PATHS.actionTypes, 'actiontypes', {}, (b) => { for (const r of records(b, 'actiontypes')) { const t = toActionType(r); if (t) out.push(t); } });
    return out;
  }

  async listMatters(opts: PmsListOptions = {}): Promise<PmsPage<PmsMatter>> {
    const body = opts.cursor
      ? await this.get(opts.cursor)
      : await this.get(ACTIONSTEP_PATHS.actions, { pageSize: Math.min(opts.limit ?? 100, 200), include: 'actionType,assignedTo', ...(opts.updatedSince ? { [MODIFIED_SINCE]: opts.updatedSince.replace(/\.\d{3}Z$/, 'Z') } : {}) });
    const types = linked(body, 'actiontypes'), people = linked(body, 'participants');
    const items = records(body, 'actions').map((a) => toMatter(a, types, people)).filter((m) => m.id);
    return { items, next: items.length ? nextPage(body, 'actions') : null };
  }

  async getMatter(id: string): Promise<PmsMatter | null> {
    const body = await this.get(ACTIONSTEP_PATHS.action(id), { include: 'actionType,assignedTo' }, true);
    const a = body ? records(body, 'actions')[0] : null;
    return a ? toMatter(a, linked(body, 'actiontypes'), linked(body, 'participants')) : null;
  }

  async matterParties(matterId: string): Promise<PmsParty[]> {
    const out = new Map<string, PmsParty>();
    await this.all(ACTIONSTEP_PATHS.actionParticipants, 'actionparticipants', { action: matterId, include: 'participant,participantType' }, (b) => {
      const people = linked(b, 'participants'), types = linked(b, 'participanttypes');
      for (const ap of records(b, 'actionparticipants')) {
        const p = toParty(ap, people, types);
        // A participant on a matter in more than one role: the most telling one (a client over "other").
        if (p && (!out.has(p.id) || out.get(p.id)!.role === 'other')) out.set(p.id, p);
      }
    });
    return [...out.values()];
  }

  /** Document id → its file identifier, for the download (filled as documents are listed). */
  private files = new Map<string, string>();

  async listDocuments(matterId: string, opts: PmsListOptions = {}): Promise<PmsPage<PmsDocument>> {
    const body = opts.cursor
      ? await this.get(opts.cursor)
      : await this.get(ACTIONSTEP_PATHS.actionDocuments, { action: matterId, pageSize: Math.min(opts.limit ?? 100, 200), include: 'folder', ...(opts.updatedSince ? { [MODIFIED_SINCE]: opts.updatedSince.replace(/\.\d{3}Z$/, 'Z') } : {}) });
    const folders = linked(body, 'actionfolders');
    const items: PmsDocument[] = [];
    for (const d of records(body, 'actiondocuments')) {
      const doc = toDocument(d, matterId, folders);
      if (!doc) continue;
      const f = fileIdOf(d);
      if (f) this.files.set(doc.id, f);
      items.push(doc);
    }
    return { items, next: items.length ? nextPage(body, 'actiondocuments') : null };
  }

  async downloadDocument(documentId: string) {
    let fileId = this.files.get(documentId);
    if (!fileId) {
      const body = await this.get(`${ACTIONSTEP_PATHS.actionDocuments}/${encodeURIComponent(documentId)}`);
      const d = body ? records(body, 'actiondocuments')[0] : null;
      fileId = (d && fileIdOf(d)) || documentId;
    }
    return this.http.request<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>('GET', await this.url(ACTIONSTEP_PATHS.file(fileId)), { raw: true, headers: { accept: '*/*' } });
  }

  /** The file first, then the document on the action that holds it. */
  async uploadDocument(matterId: string, input: { fileName: string; mimeType: string; bytes: Buffer }): Promise<{ id: string }> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }), input.fileName);
    const up = (await this.http.request<Raw>('POST', await this.url(ACTIONSTEP_PATHS.files), { query: { part_count: 1, part_number: 1 }, body: form })) ?? {};
    const fileId = String(records(up, 'files')[0]?.id ?? '');
    if (!fileId) throw new PmsError('Actionstep did not accept the file.', 502, true, up);
    const d = records(await this.send('POST', ACTIONSTEP_PATHS.actionDocuments, { actiondocuments: { name: input.fileName, file: fileId, links: { action: matterId } } }), 'actiondocuments')[0];
    if (!d?.id) throw new PmsError('Actionstep did not attach the document.', 502, true, d);
    return { id: String(d.id) };
  }

  async addNote(matterId: string, input: { subject: string; body: string }): Promise<{ id: string }> {
    const n = records(await this.send('POST', ACTIONSTEP_PATHS.fileNotes, { filenotes: { text: `${input.subject}\n\n${input.body}`, links: { action: matterId } } }), 'filenotes')[0];
    return { id: String(n?.id ?? '') };
  }

  /** Actionstep has no email record the API writes: the email is a file note with its whole text. */
  fileEmail(matterId: string, input: { subject: string; body: string; to: string | null; from: string | null; at: string }): Promise<{ id: string }> {
    return this.addNote(matterId, { subject: `Email sent: ${input.subject}`, body: `${input.at.slice(0, 16).replace('T', ' ')}${input.from ? `, from ${input.from}` : ''}${input.to ? `, to ${input.to}` : ''}\n\n${input.body}` });
  }

  /** The action's tasks. Filtered by the documented link filter, and each checked against the action it says it is on. */
  async listTasks(matterId: string): Promise<PmsTask[]> {
    const out: PmsTask[] = [];
    await this.all(ACTIONSTEP_PATHS.tasks, 'tasks', { action_eq: matterId }, (b) => {
      for (const t of records(b, 'tasks')) {
        const status = String(t.status ?? '');
        if (!t.id || link(t, 'action') !== matterId || status === 'Deleted' || status === 'Hidden') continue;
        out.push({ id: String(t.id), matterId, name: String(t.name ?? ''), completed: status === 'Complete' });
      }
    });
    return out;
  }

  async createTask(matterId: string, input: { name: string; description: string; dueDate?: string | null; assigneeId?: string | null }): Promise<{ id: string }> {
    const assignee = input.assigneeId ?? (await this.account()).user?.id ?? null;
    const t = records(await this.send('POST', ACTIONSTEP_PATHS.tasks, { tasks: { name: input.name, description: input.description, status: 'Incomplete', ...(input.dueDate ? { dueTimestamp: input.dueDate } : {}), links: { action: matterId, ...(assignee ? { assignee } : {}) } } }), 'tasks')[0];
    return { id: String(t?.id ?? '') };
  }

  async completeTask(taskId: string): Promise<void> {
    await this.send('PUT', ACTIONSTEP_PATHS.task(taskId), { tasks: { status: 'Complete', completedTimestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') } });
  }

  /** The firm's users, as the participants Actionstep assigns actions and tasks to. */
  async staff(): Promise<PmsStaff[]> {
    const out: PmsStaff[] = [];
    await this.all(ACTIONSTEP_PATHS.users, 'users', { include: 'participant' }, (b) => {
      const people = linked(b, 'participants');
      for (const u of records(b, 'users')) {
        const pid = link(u, 'participant');
        const s = pid && people.get(pid) ? toStaffFromParticipant(people.get(pid)) : null;
        if (s) out.push({ ...s, email: s.email ?? ((u.email as string) || null) });
      }
    });
    return out;
  }

  /** The client as a participant, the action, then the client joined to it as its Client. */
  async createMatter(input: PmsNewMatter): Promise<{ id: string; number: string; link: string | null }> {
    const person = records(await this.send('POST', ACTIONSTEP_PATHS.participants, { participants: { firstName: input.clientFirstName ?? '', lastName: input.clientLastName, ...(input.clientEmail ? { email: input.clientEmail } : {}) } }), 'participants')[0];
    if (!person?.id) throw new PmsError('Actionstep did not create the client.', 502, false, person);
    const responsible = input.responsibleEmail ? (await this.staff().catch(() => [])).find((s) => s.email?.toLowerCase() === input.responsibleEmail!.toLowerCase()) : null;
    if (!input.practiceAreaId) throw new PmsError('Choose the action type new cases are opened as, under Tools then Actionstep.', 400, false);
    const a = records(await this.send('POST', ACTIONSTEP_PATHS.actions, { actions: { name: input.description, reference: input.reference, links: { actionType: input.practiceAreaId, ...(responsible ? { assignedTo: responsible.id } : {}) } } }), 'actions')[0];
    const id = String(a?.id ?? '');
    if (!id) throw new PmsError('Actionstep did not create the action.', 502, false, a);
    // Joined as the Client where the firm has that participant type; the action stands without it otherwise.
    let clientType: string | null = null;
    await this.all(ACTIONSTEP_PATHS.participantTypes, 'participanttypes', {}, (b) => { for (const t of records(b, 'participanttypes')) if (!clientType && /^client$|primary client/i.test(String(t.name ?? ''))) clientType = String(t.id); }).catch(() => {});
    if (clientType) await this.send('POST', ACTIONSTEP_PATHS.actionParticipants, { actionparticipants: { links: { action: id, participant: String(person.id), participantType: clientType } } }).catch(() => {});
    return { id, number: String(a?.reference ?? input.reference), link: actionstepLink(id) };
  }
}

