/**
 * THE ONE FILE THAT KNOWS ACTIONSTEP'S URLS (Actionstep REST API, docs.actionstep.com).
 *
 * Built without network access to the reference, from its documented conventions:
 *   - OAuth 2.0 authorization code at go.actionstep.com; the token response carries `api_endpoint`, the address of this
 *     firm's own data (its region and organisation), and every call goes there: {api_endpoint}rest/<resource>.
 *   - JSON:API-style bodies under the resource's own name ({ actions: [...] }), related records under `linked` when
 *     asked for with `include`, links between records under `links`. Requests and answers use the vnd.api+json type.
 *   - Matters are "actions"; contacts, including the firm's own staff, are "participants", joined to an action through
 *     "actionparticipants" with a participant type ("Client", "Other Side Solicitor").
 *   - Lists: `page` and `pageSize`, and meta.paging.<resource>.nextPage; filters as <field>_<operator>=value.
 *   - A document is uploaded as a file first (POST rest/files, multipart), then attached as an actiondocument.
 * Confirm against the reference with sandbox access: [ ] scope names [ ] the modified-since filter
 * [ ] downloading a document's file [ ] the upload's two steps [ ] task status words.
 */
export const ACTIONSTEP_AUTH = {
  authorize: 'https://go.actionstep.com/api/oauth/authorize',
  token: 'https://api.actionstep.com/api/oauth/token',
} as const;

/** What CONVEYi asks to read and write. Overridden by ACTIONSTEP_SCOPES once the reference confirms the names. */
export const ACTIONSTEP_SCOPES = ['actions', 'actiondocuments', 'actionparticipants', 'participants', 'filenotes', 'tasks', 'actiontypes', 'users', 'files'];

export const ACTIONSTEP_PATHS = {
  currentUser: 'rest/users/current',
  users: 'rest/users',
  actionTypes: 'rest/actiontypes',
  participantTypes: 'rest/participanttypes',
  actions: 'rest/actions',
  action: (id: string) => `rest/actions/${encodeURIComponent(id)}`,
  actionParticipants: 'rest/actionparticipants',
  participants: 'rest/participants',
  actionDocuments: 'rest/actiondocuments',
  file: (fileId: string) => `rest/files/${encodeURIComponent(fileId)}`,
  files: 'rest/files',
  fileNotes: 'rest/filenotes',
  tasks: 'rest/tasks',
  task: (id: string) => `rest/tasks/${encodeURIComponent(id)}`,
} as const;

export const ACTIONSTEP_MEDIA = 'application/vnd.api+json';

/** Modified-since filter on a list. */
export const MODIFIED_SINCE = 'modifiedTimestamp_gt';

/** An action's page in Actionstep, for a link a person can follow. */
export const actionstepLink = (id: string) => `https://go.actionstep.com/mym/asfw/workflow/action/overview/action_id/${encodeURIComponent(id)}`;
