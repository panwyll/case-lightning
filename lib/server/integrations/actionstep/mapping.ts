/**
 * Actionstep's JSON → our shapes. The single seam that changes when a field name in Actionstep's reference differs from
 * what is read here; every read is defensive.
 */
import { addressFrom, names, partyRoleOf, postcodeIn } from '../pms/mapping';
import type { PmsDocument, PmsMatter, PmsMatterStatus, PmsParty, PmsPracticeArea, PmsStaff } from '../pms/types';
import { actionstepLink } from './endpoints';

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const iso = (v: unknown): string | null => { const s = str(v); if (!s) return null; const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/** The records under a resource's name: one or many, always a list. */
export function records(body: unknown, resource: string): Raw[] {
  const v = obj(body)?.[resource];
  return Array.isArray(v) ? (v as Raw[]) : obj(v) ? [v as Raw] : [];
}

/** Records of another type that came back with `include`. */
export function linked(body: unknown, resource: string): Map<string, Raw> {
  const list = obj(obj(body)?.linked)?.[resource];
  const out = new Map<string, Raw>();
  for (const r of Array.isArray(list) ? (list as Raw[]) : []) { const id = str(r.id); if (id) out.set(id, r); }
  return out;
}

/** The next page's URL, or null. */
export function nextPage(body: unknown, resource: string): string | null {
  const p = obj(obj(obj(obj(body)?.meta)?.paging)?.[resource]);
  return str(p?.nextPage);
}

export const link = (r: Raw, name: string): string | null => str(obj(r.links)?.[name]);

export function actionStatus(s: unknown): PmsMatterStatus {
  const v = (str(s) ?? '').toLowerCase();
  if (v === 'active' || v === 'open') return 'open';
  if (v === 'inactive' || v === 'pending' || v === 'on hold') return 'pending';
  if (v === 'closed' || v === 'archived' || v === 'deleted') return 'closed';
  return 'unknown';
}

export function participantName(p: Raw | null | undefined): string {
  if (!p) return '';
  if (p.isCompany === true || p.isCompany === 'T') return str(p.companyName) ?? str(p.displayName) ?? '';
  return str(p.displayName) ?? (names(str(p.firstName), str(p.lastName)).join(' ') || str(p.companyName) || '');
}

export function toStaffFromParticipant(p: Raw | null | undefined): PmsStaff | null {
  const id = str(p?.id);
  return id ? { id, name: participantName(p) || null, email: str(p?.email) } : null;
}

export function toActionType(raw: Raw): PmsPracticeArea | null {
  const id = str(raw.id);
  return id ? { id, name: str(raw.name) ?? '' } : null;
}

/** An action, with its action type and the staff member it is assigned to read from `linked`. */
export function toMatter(a: Raw, types: Map<string, Raw>, people: Map<string, Raw>): PmsMatter {
  const id = str(a.id) ?? '';
  const name = str(a.name) ?? '';
  const typeId = link(a, 'actionType');
  const t = typeId ? types.get(typeId) : null;
  const staffId = link(a, 'assignedTo');
  return {
    id,
    number: str(a.reference) ?? id,
    description: name,
    status: actionStatus(a.status),
    practiceArea: typeId ? { id: typeId, name: str(t?.name) ?? '' } : null,
    responsible: staffId ? toStaffFromParticipant(people.get(staffId) ?? { id: staffId }) : null,
    clientNames: [],
    propertyAddress: addressFrom(name),
    postcode: postcodeIn(name),
    link: id ? actionstepLink(id) : null,
    createdAt: iso(a.createdTimestamp),
    updatedAt: iso(a.modifiedTimestamp),
    closedAt: null,
  };
}

/** One actionparticipant: the participant, in the role the firm gives it on this action. */
export function toParty(ap: Raw, people: Map<string, Raw>, types: Map<string, Raw>): PmsParty | null {
  const pid = link(ap, 'participant');
  if (!pid) return null;
  const p = people.get(pid) ?? null;
  const rawRole = str(types.get(link(ap, 'participantType') ?? '')?.name) ?? '';
  return { id: pid, name: participantName(p), email: str(p?.email), phone: str(p?.phone1Number) ?? str(p?.phone), role: partyRoleOf(rawRole), rawRole };
}

const MIME: Record<string, string> = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', eml: 'message/rfc822', msg: 'application/vnd.ms-outlook', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', txt: 'text/plain', html: 'text/html' };

export function toDocument(d: Raw, matterId: string, folders: Map<string, Raw>): PmsDocument | null {
  const id = str(d.id);
  if (!id) return null;
  const ext = (str(d.extension) ?? str(d.name)?.split('.').pop() ?? '').replace(/^\./, '').toLowerCase();
  const name = str(d.name) ?? `document-${id}`;
  const folderId = link(d, 'folder');
  return {
    id,
    matterId,
    name: ext && !name.toLowerCase().endsWith(`.${ext}`) ? `${name}.${ext}` : name,
    mimeType: MIME[ext] ?? null,
    sizeBytes: typeof d.fileSize === 'number' ? d.fileSize : Number(d.fileSize) || null,
    folder: folderId ? str(folders.get(folderId)?.name) : null,
    createdAt: iso(d.createdTimestamp),
    updatedAt: iso(d.modifiedTimestamp),
  };
}

/** The identifier Actionstep downloads a document's bytes by (its `file`), falling back to the document's own id. */
export const fileIdOf = (d: Raw): string | null => str(d.file) ?? str(d.id);
