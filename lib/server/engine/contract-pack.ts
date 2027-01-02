/**
 * The contract pack a sale sends to the buyer's solicitor, picked from the case's documents (docs/spec/triggers.md): the
 * draft contract, official copies and plan, the property forms, the lease and management pack on a leasehold, and the
 * certificates behind the forms. What the pack cannot go without blocks the send; the rest is listed as to follow.
 * Pure: the case and its list of documents in, the pack out.
 */
import { profileOf } from './transactions';
import { isUnregistered, type MatterState } from './types';

/** A document on the case, as the pack picks from it. `role` is what it was read as. Newest first. */
export interface PackDocument { id: string; fileName: string | null; docType: string | null; role: string | null }
export interface PackItem { key: string; label: string; required: boolean; files: Array<{ id: string; fileName: string }> }

/** Never the other side's to see, whatever the file is called. */
const NOT_THEIRS = /report on|client care|engagement|terms of business|attendance|file note|certificate of title|completion statement|invoice|\bbill\b|proof of funds|bank statement|\bID\b|passport/i;

export function contractPack(s: MatterState, docs: PackDocument[]): PackItem[] {
  const by = new Map(docs.map((d) => [d.id, d]));
  const file = (d: PackDocument, label: string) => ({ id: d.id, fileName: d.fileName ?? label });
  /** The document the case holds for it, else the newest one read as it or named as it. */
  const pick = (label: string, ids: Array<string | null | undefined>, role: string | null, name: RegExp | null): PackItem['files'] => {
    const held = ids.map((id) => (id ? by.get(id) : undefined)).find(Boolean);
    const d = held
      ?? (role ? docs.find((x) => x.role === role || x.docType?.toLowerCase() === role) : undefined)
      ?? (name ? docs.find((x) => name.test(x.fileName ?? '') && !NOT_THEIRS.test(x.fileName ?? '')) : undefined);
    return d ? [file(d, label)] : [];
  };
  const leasehold = profileOf(s.transactionType).tenure === 'leasehold';
  /** A form in its own file by name; else the file the forms were read from, when it holds this one. */
  const form = (code: 'TA6' | 'TA10' | 'TA7', words: string): PackItem['files'] => {
    const named = docs.find((x) => new RegExp(`\\b${code.replace('TA', 'TA ?')}(?!\\d)|${words}`, 'i').test(x.fileName ?? '') && !NOT_THEIRS.test(x.fileName ?? ''));
    if (named) return [file(named, code)];
    const held = s.propertyForms.documentId ? by.get(s.propertyForms.documentId) : undefined;
    return held && s.propertyForms.forms.includes(code) ? [file(held, code)] : [];
  };
  const unregistered = isUnregistered(s);
  const supporting = (s.title.supporting ?? []).flatMap((x) => { const d = by.get(x.documentId); return d ? [file(d, x.facts.title || 'Certificate')] : []; });
  return [
    { key: 'contract', label: 'Draft Contract', required: true, files: pick('Draft contract', [s.readiness.contractDocumentId], 'contract', /\bcontract\b/i) },
    { key: 'title', label: unregistered ? 'Epitome Of Title' : 'Official Copies', required: true, files: pick('Official copies', [s.title.documentId], 'title', unregistered ? /epitome/i : /official cop|\bregister\b/i) },
    ...(unregistered ? [] : [{ key: 'title_plan', label: 'Title Plan', required: false, files: pick('Title plan', (s.title.plans ?? []).map((x) => x.documentId).reverse(), 'title_plan', /title plan/i) }]),
    { key: 'ta6', label: 'Property Information Form (TA6)', required: true, files: form('TA6', 'property information') },
    { key: 'ta10', label: 'Fittings And Contents Form (TA10)', required: true, files: form('TA10', 'fittings') },
    ...(leasehold ? [
      { key: 'ta7', label: 'Leasehold Information Form (TA7)', required: true, files: form('TA7', 'leasehold information') },
      { key: 'lease', label: 'Lease', required: false, files: pick('Lease', [s.title.leaseDocumentId], 'lease', null) },
      { key: 'management_pack', label: 'Management Pack (LPE1)', required: false, files: pick('Management pack', [s.managementPack.documentId], 'management_pack', /\bLPE ?1\b/i) },
    ] : []),
    ...(supporting.length ? [{ key: 'supporting', label: 'Supporting Certificates', required: false, files: supporting }] : []),
  ];
}

/** As a sentence says it: "Draft Contract" is "draft contract", "TA10" stays. */
const said = (label: string): string => label.replace(/\b[A-Z][a-z]+/g, (w) => w.toLowerCase());
const listed = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] ?? '');

export const packMissing = (items: PackItem[]): PackItem[] => items.filter((i) => i.required && !i.files.length);
/** Why the pack cannot go yet, and the way on. */
export const packProblem = (missing: PackItem[]): string => `Not on the case: ${listed(missing.map((i) => said(i.label)))}. Upload ${missing.length > 1 ? 'them' : 'it'}, or choose Already Sent if the pack went another way.`;
/** Every file once: one file can hold two forms. */
export const packFiles = (items: PackItem[]): Array<{ id: string; fileName: string }> => [...new Map(items.flatMap((i) => i.files).map((f) => [f.id, f])).values()];
export const packIncludes = (items: PackItem[]): string[] => items.filter((i) => i.files.length).map((i) => said(i.label));
/** What the covering letter lists: what is attached, and what is to follow. */
export function packContext(items: PackItem[]): { packList: string; toFollow: string } {
  const list = items.flatMap((i) => (i.key === 'supporting' ? i.files.map((f) => f.fileName.replace(/\.[a-z0-9]{2,5}$/i, '')) : i.files.length ? [said(i.label).replace(/^./, (c) => c.toUpperCase())] : []));
  const later = items.filter((i) => !i.files.length).map((i) => said(i.label));
  return { packList: list.map((x) => `• ${x}`).join('\n'), toFollow: later.length ? `\n\nTo follow: ${listed(later)}.` : '' };
}
