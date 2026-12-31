/**
 * THE ONE FILE THAT KNOWS CLIO'S URLS (Clio Manage API v4, docs.developers.clio.com).
 *
 * Checked on 30 December 2026 against Clio's published OpenAPI spec (docs.developers.clio.com/openapi.json): every path,
 * field and required body field below is in it. Not yet run against a live account.
 *   - OAuth 2.0 authorization code: {host}/oauth/authorize, {host}/oauth/token; access tokens last 30 days and refresh.
 *   - Regions are separate hosts; a token from one region is refused by another. UK firms are on the EU region.
 *   - Every resource is /api/v4/<resource>.json; only `id` and `etag` come back unless `fields` names more; nested
 *     records are asked for as `client{id,name}`, one level deep. A field Clio does not have is a 400 for the whole call,
 *     so never ask for one that is not in the spec (a matter has no link of its own: clioMatterLink makes it).
 *   - Lists: `limit` (at most 200), `updated_since`, and `meta.paging.next`, a full URL for the next page. `order=id(asc)`
 *     asks for cursor paging, which has no record limit. Relationships take no `order`.
 *   - Bodies are wrapped: { data: {...} } in and out.
 *   - A document is uploaded in three steps: create it (asking for its latest version's put_url and put_headers), PUT the
 *     bytes there, then PATCH it fully_uploaded.
 *   - 429 with Retry-After when over the rate limit (about 50 a minute per token at peak).
 * Confirm with a live account: [ ] the upload's three steps [ ] relationships as the parties of a matter
 * [ ] communications as filed emails.
 */
export const CLIO_HOSTS: Record<string, string> = {
  eu: 'https://eu.app.clio.com',
  us: 'https://app.clio.com',
  ca: 'https://ca.app.clio.com',
  au: 'https://au.app.clio.com',
};

export const CLIO_PATHS = {
  authorize: '/oauth/authorize',
  token: '/oauth/token',
  whoAmI: '/api/v4/users/who_am_i.json',
  users: '/api/v4/users.json',
  practiceAreas: '/api/v4/practice_areas.json',
  matters: '/api/v4/matters.json',
  matter: (id: string) => `/api/v4/matters/${encodeURIComponent(id)}.json`,
  relationships: '/api/v4/relationships.json',
  contacts: '/api/v4/contacts.json',
  contact: (id: string) => `/api/v4/contacts/${encodeURIComponent(id)}.json`,
  documents: '/api/v4/documents.json',
  document: (id: string) => `/api/v4/documents/${encodeURIComponent(id)}.json`,
  documentDownload: (id: string) => `/api/v4/documents/${encodeURIComponent(id)}/download.json`,
  notes: '/api/v4/notes.json',
  communications: '/api/v4/communications.json',
  tasks: '/api/v4/tasks.json',
  task: (id: string) => `/api/v4/tasks/${encodeURIComponent(id)}.json`,
} as const;

/** Cursor paging: no limit on how many records a list can run to. */
export const CLIO_ORDER = 'id(asc)';

/** The fields each read asks for. */
export const CLIO_FIELDS = {
  user: 'id,name,email',
  practiceArea: 'id,name',
  matter: 'id,etag,display_number,description,status,open_date,close_date,created_at,updated_at,practice_area{id,name},responsible_attorney{id,name,email},client{id,name,first_name,last_name,primary_email_address,primary_phone_number}',
  relationship: 'id,description,contact{id,name,type,first_name,last_name,primary_email_address,primary_phone_number}',
  document: 'id,name,content_type,created_at,updated_at,parent{id,name,type},latest_document_version{id,size,content_type}',
  /** Across the firm: which matter each is on. */
  changedDocument: 'id,name,content_type,created_at,updated_at,parent{id,name,type},matter{id},latest_document_version{id,size,content_type}',
  documentUpload: 'id,latest_document_version{uuid,put_url,put_headers}',
  task: 'id,name,status,matter{id}',
} as const;

/** Clio's matter page, for a link a person can follow. */
export const clioMatterLink = (host: string, id: string) => `${host.replace(/\/api\/v4\/?$/, '').replace(/\/+$/, '')}/nc/#/matters/${encodeURIComponent(id)}`;
