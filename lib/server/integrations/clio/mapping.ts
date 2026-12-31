/**
 * Clio's JSON → our shapes. The single seam that changes when a field name in Clio's reference differs from what is
 * read here; every read is defensive, so a missing field is a null, never a crash.
 */
import { addressFrom, names, partyRoleOf, postcodeIn } from '../pms/mapping';
import type { PmsDocument, PmsMatter, PmsMatterStatus, PmsParty, PmsPracticeArea, PmsStaff, PmsTask } from '../pms/types';
import { clioMatterLink } from './endpoints';

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const iso = (v: unknown): string | null => { const s = str(v); if (!s) return null; const t = Date.parse(s); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

/** `{ data: [...] }` or `{ data: {...} }`: what Clio wraps everything in. */
export function data<T = Raw>(body: unknown): T {
  return (obj(body)?.data ?? body) as T;
}

/** The next page's URL, or null. */
export function nextPage(body: unknown): string | null {
  return str(obj(obj(obj(body)?.meta)?.paging)?.next);
}

export function clioStatus(s: unknown): PmsMatterStatus {
  const v = (str(s) ?? '').toLowerCase();
  if (v === 'open') return 'open';
  if (v === 'pending') return 'pending';
  if (v === 'closed') return 'closed';
  return 'unknown';
}

export function toStaff(u: unknown): PmsStaff | null {
  const o = obj(u);
  const id = str(o?.id);
  return id ? { id, name: str(o?.name), email: str(o?.email) } : null;
}

export function toPracticeArea(p: unknown): PmsPracticeArea | null {
  const o = obj(p);
  const id = str(o?.id);
  return id ? { id, name: str(o?.name) ?? '' } : null;
}

export function toMatter(raw: unknown, host: string): PmsMatter {
  const m = obj(raw) ?? {};
  const id = str(m.id) ?? '';
  const description = str(m.description) ?? '';
  const client = obj(m.client);
  const clientName = str(client?.name) ?? names(str(client?.first_name), str(client?.last_name)).join(' ');
  return {
    id,
    number: str(m.display_number) ?? id,
    description,
    status: clioStatus(m.status),
    practiceArea: toPracticeArea(m.practice_area),
    responsible: toStaff(m.responsible_attorney),
    clientNames: clientName ? [clientName] : [],
    client: clientParty(m),
    propertyAddress: addressFrom(description),
    postcode: postcodeIn(description),
    link: id ? clioMatterLink(host, id) : null,
    createdAt: iso(m.created_at) ?? iso(m.open_date),
    updatedAt: iso(m.updated_at),
    closedAt: iso(m.close_date),
  };
}

function contactName(c: Raw): string {
  return str(c.name) ?? names(str(c.first_name), str(c.last_name)).join(' ');
}

/** The matter's client (always there in Clio) as a party. */
export function clientParty(matterRaw: unknown): PmsParty | null {
  const c = obj(obj(matterRaw)?.client);
  const id = str(c?.id);
  if (!c || !id) return null;
  return { id, name: contactName(c), email: str(c.primary_email_address), phone: str(c.primary_phone_number), role: 'client', rawRole: 'Client' };
}

/** A relationship: a contact on the matter, described in the firm's own words ("Seller's Solicitor"). */
export function toParty(raw: unknown): PmsParty | null {
  const r = obj(raw) ?? {};
  const c = obj(r.contact);
  const id = str(c?.id);
  if (!c || !id) return null;
  const rawRole = str(r.description) ?? '';
  return { id, name: contactName(c), email: str(c.primary_email_address), phone: str(c.primary_phone_number), role: partyRoleOf(rawRole), rawRole };
}

export function toDocument(raw: unknown, matterId: string): PmsDocument | null {
  const d = obj(raw) ?? {};
  const id = str(d.id);
  if (!id) return null;
  const parent = obj(d.parent);
  const version = obj(d.latest_document_version);
  return {
    id,
    matterId,
    name: str(d.name) ?? `document-${id}`,
    mimeType: str(d.content_type) ?? str(version?.content_type),
    sizeBytes: typeof version?.size === 'number' ? version.size : null,
    // A document straight on the matter has the matter as its parent; one in a folder, the folder.
    folder: parent && str(parent.type)?.toLowerCase() === 'folder' ? str(parent.name) : null,
    createdAt: iso(d.created_at),
    updatedAt: iso(d.updated_at),
  };
}

export function toTask(raw: unknown): PmsTask | null {
  const t = obj(raw) ?? {};
  const id = str(t.id);
  if (!id) return null;
  return { id, matterId: str(obj(t.matter)?.id), name: str(t.name) ?? '', completed: (str(t.status) ?? '').toLowerCase() === 'complete' };
}

/** "Priya Okafor" → first and last name for a new Clio contact. */
export function splitName(full: string): { first: string | null; last: string } {
  const parts = full.replace(/\s+/g, ' ').trim().split(' ');
  if (parts.length < 2) return { first: null, last: parts[0] || 'Client' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}
