/**
 * Case systems with a public OAuth API (Clio, Actionstep): the shapes the shared connector works in.
 *
 * Each vendor's raw JSON is turned into these in its own mapping.ts (clio/mapping.ts, actionstep/mapping.ts), the one
 * seam that changes when a field name differs from what we read. Everything above that seam (the sync, write-back,
 * creating cases, the settings page) is shared.
 */

export type PmsSystemKey = 'clio' | 'actionstep';

export interface PmsAccount {
  id: string | null;
  /** The firm's name as the system has it, or the connecting user's where the system gives no firm name. */
  name: string | null;
  /** The person who connected, as the system knows them. */
  user: { id: string; name: string | null; email: string | null } | null;
}

/** Clio's practice area, Actionstep's action type: what kind of work a matter is. */
export interface PmsPracticeArea {
  id: string;
  name: string;
}

export type PmsMatterStatus = 'open' | 'pending' | 'closed' | 'unknown';

export interface PmsStaff {
  id: string;
  name: string | null;
  email: string | null;
}

export interface PmsMatter {
  id: string;
  /** The firm's matter number as shown in the system (our firm_ref). */
  number: string;
  description: string;
  status: PmsMatterStatus;
  practiceArea: PmsPracticeArea | null;
  /** The responsible fee earner. */
  responsible: PmsStaff | null;
  /** The client's name(s) as the matter shows them. */
  clientNames: string[];
  /** The client as a party, where the system sends it with the matter: saves asking for the matter again. */
  client?: PmsParty | null;
  /** Read from the matter's own fields where the system has one; else from the description. */
  propertyAddress: string | null;
  postcode: string | null;
  /** A link a person can open to the matter in the system. */
  link: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  closedAt: string | null;
}

export type PmsPartyRole = 'client' | 'other_side' | 'other_side_solicitor' | 'agent' | 'lender' | 'broker' | 'other';

export interface PmsParty {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: PmsPartyRole;
  /** The system's own word for the relationship, before we read it ("Seller's Solicitor"). */
  rawRole: string;
}

export interface PmsDocument {
  id: string;
  matterId: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number | null;
  /** The folder it sits in on the matter. */
  folder: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PmsTask {
  id: string;
  matterId: string | null;
  name: string;
  completed: boolean;
}

export interface PmsPage<T> {
  items: T[];
  /** Opaque: the next page's cursor, or null on the last page. */
  next: string | null;
}

export interface PmsListOptions {
  updatedSince?: string | null;
  cursor?: string | null;
  limit?: number;
}

/** What creating a case there needs (case-system.ts NewCase, plus the practice area the firm chose). */
export interface PmsNewMatter {
  reference: string;
  description: string;
  practiceAreaId: string | null;
  clientFirstName: string | null;
  clientLastName: string;
  clientEmail: string | null;
  responsibleEmail: string | null;
}

/** OAuth tokens for one firm's connection, stored encrypted. */
export interface PmsTokens {
  accessToken: string;
  refreshToken: string | null;
  /** epoch ms */
  expiresAt: number;
  /** Where this firm's API lives, when the system says per firm (Actionstep's api_endpoint). */
  apiBaseUrl?: string | null;
}

export class PmsError extends Error {
  constructor(message: string, public status: number, public retryable = false, public detail?: unknown) {
    super(message);
    this.name = 'PmsError';
  }
}

/** Everything CONVEYi asks of a case system. Each vendor's client implements it; each mock serves it. */
export interface PmsApi {
  readonly system: PmsSystemKey;
  account(): Promise<PmsAccount>;
  practiceAreas(): Promise<PmsPracticeArea[]>;
  /** Matters changed since `updatedSince` (all, without it), newest pages last. */
  listMatters(opts?: PmsListOptions): Promise<PmsPage<PmsMatter>>;
  getMatter(id: string): Promise<PmsMatter | null>;
  /** Everyone on the matter. `client`: the client already read with the matter, where the caller has it. */
  matterParties(matterId: string, client?: PmsParty | null): Promise<PmsParty[]>;
  listDocuments(matterId: string, opts?: PmsListOptions): Promise<PmsPage<PmsDocument>>;
  /** Every document changed on any of the firm's matters, in one list, where the system has one (Clio). */
  listChangedDocuments?(opts: PmsListOptions): Promise<PmsPage<PmsDocument>>;
  downloadDocument(documentId: string): Promise<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>;
  uploadDocument(matterId: string, input: { fileName: string; mimeType: string; bytes: Buffer }): Promise<{ id: string }>;
  addNote(matterId: string, input: { subject: string; body: string }): Promise<{ id: string }>;
  /** File a sent email on the matter. Where the system has no email record, a note. */
  fileEmail(matterId: string, input: { subject: string; body: string; to: string | null; from: string | null; at: string }): Promise<{ id: string }>;
  createTask(matterId: string, input: { name: string; description: string; dueDate?: string | null; assigneeId?: string | null }): Promise<{ id: string }>;
  completeTask(taskId: string): Promise<void>;
  /** The staff on the account, to give a task to the case's fee earner. */
  staff(): Promise<PmsStaff[]>;
  createMatter(input: PmsNewMatter): Promise<{ id: string; number: string; link: string | null }>;
}

/** What one sync pass did, shown on the settings page. */
export interface PmsSyncSummary {
  at: string;
  matters: number;
  created: number;
  linked: number;
  skipped: number;
  ended: number;
  parties: number;
  documents: number;
  documentsOut: number;
  notesOut: number;
  emailsOut: number;
  tasksOut: number;
  errors: string[];
  /** Out of time, or over the system's rate limit: the next run carries on from here. */
  unfinished?: boolean;
}
