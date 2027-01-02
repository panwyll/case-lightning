/**
 * What the case's records hold for a paper drawn up from it (engine/case-papers.ts): the parties, the firm, the other
 * side, what identity documents and the client's own answers say, and what was entered last time.
 */
import crypto from 'crypto';
import { query, queryOne } from './db';
import { decryptSecret, encryptSecret } from './crypto';
import { getFirmProfile } from './firm';
import { createMinimalDocx } from './doc-templates';
import { putBlob } from './blob-store';
import { nameMatches } from './engine/id-document';
import { PAPER_FILE, type CasePaper, type PaperFacts } from './engine/case-papers';
import type { MatterState } from './engine/types';

export interface TaxIdentity { name: string; niNumber: string; born: string }
export async function saveTaxIdentity(tenantId: string, portalId: string, t: TaxIdentity): Promise<void> {
  await query(`update client_portal set tax_identity_enc = $3 where tenant_id = $1 and id = $2`, [tenantId, portalId, encryptSecret(JSON.stringify(t))]);
}
async function taxIdentity(tenantId: string, matterId: string): Promise<TaxIdentity | null> {
  const r = await queryOne<{ x: string | null }>(`select to_jsonb(client_portal)->>'tax_identity_enc' as x from client_portal where tenant_id = $1 and matter_id = $2 and to_jsonb(client_portal)->>'tax_identity_enc' is not null order by created_at desc limit 1`, [tenantId, matterId]);
  return r?.x ? (JSON.parse(decryptSecret(r.x)) as TaxIdentity) : null;
}

export async function casePaperFacts(tenantId: string, matterId: string, paper: CasePaper, s: MatterState): Promise<PaperFacts> {
  const [m, firm, other, ids, held, tax, last] = await Promise.all([
    queryOne<{ property_address: string | null; matter_ref: string | null; firm_ref: string | null; buyer_names: string[] | null; seller_names: string[] | null; lender: string | null; counterparty_solicitor: string | null }>(`select property_address, matter_ref, firm_ref, buyer_names, seller_names, lender, counterparty_solicitor from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]),
    getFirmProfile(tenantId),
    queryOne<{ name: string | null; email: string | null }>(`select name, email from matter_contact where matter_id = $1 and tenant_id = $2 and role = 'OTHER_SIDE' and coalesce(name, '') <> '' order by created_at limit 1`, [matterId, tenantId]),
    query<{ name: string | null; born: string | null }>(`select extracted_facts->>'fullName' as name, extracted_facts->>'dateOfBirth' as born from document where tenant_id = $1 and matter_id = $2 and superseded_at is null and extracted_facts->>'dateOfBirth' is not null`, [tenantId, matterId]),
    query<{ docType: string | null; fileName: string | null }>(`select doc_type as "docType", file_name as "fileName" from document where tenant_id = $1 and matter_id = $2 and superseded_at is null order by created_at desc limit 300`, [tenantId, matterId]),
    taxIdentity(tenantId, matterId).catch(() => null),
    queryOne<{ values: Record<string, string> | null; filled: Record<string, string> | null }>(`select extracted_facts->'values' as values, extracted_facts->'filled' as filled from document where tenant_id = $1 and matter_id = $2 and doc_type = $3 and source_type = 'GENERATED' and superseded_at is null order by created_at desc limit 1`, [tenantId, matterId, PAPER_FILE[paper].docType]),
  ]);
  const clients = s.partyNames?.length ? s.partyNames : m?.buyer_names ?? [];
  const born: Record<string, string> = {};
  for (const c of clients) { const hit = ids.find((d) => d.name && d.born && nameMatches(d.name, c)); if (hit) born[c] = hit.born!; if (tax?.born && nameMatches(tax.name, c)) born[c] = tax.born; }
  const address = [firm.addressLine1, firm.addressLine2, firm.town, firm.postcode].map((x) => x?.trim()).filter(Boolean).join(', ') || null;
  return {
    property: m?.property_address ?? null, reference: m?.firm_ref ?? m?.matter_ref ?? null, buyers: m?.buyer_names ?? [], sellers: m?.seller_names ?? [],
    firm: { name: firm.name, address, phone: firm.phone, email: null, vatNumber: firm.vatNumber ?? null },
    other: { name: other?.name ?? m?.counterparty_solicitor ?? null, address: null, email: other?.email ?? null },
    lender: s.mortgage.facts?.lender ?? m?.lender ?? null, born, niNumber: tax?.niNumber ?? null, held, previous: last?.values ? { values: last.values, filled: last.filled ?? {} } : null,
  };
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Filed on the case as a Word document, in place of the one before it. */
export async function fileCasePaper(tenantId: string, matterId: string, userId: string, paper: CasePaper, lines: string[], values: Record<string, string>, filled: Record<string, string>): Promise<{ id: string; fileName: string }> {
  const { docType, fileName } = PAPER_FILE[paper], buffer = createMinimalDocx(lines);
  const doc = await queryOne<{ id: string }>(
    `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, hash_sha256, doc_type, extracted_facts, created_by)
     values ($1,$2,'GENERATED',$3,$4,$5,$6,$7,$9,$10::jsonb,(select id from app_user where id::text = $8)) returning id`,
    [tenantId, matterId, `generated://${paper}/${matterId}`, fileName, DOCX, buffer.length, crypto.createHash('sha256').update(buffer).digest('hex'), userId, docType, JSON.stringify({ content: lines.join('\n'), values, filled })]
  );
  await putBlob(tenantId, doc!.id, buffer, { mime: DOCX });
  await query(`update document set superseded_at = now() where tenant_id = $1 and matter_id = $2 and id <> $3 and source_type = 'GENERATED' and storage_path = $4 and superseded_at is null`, [tenantId, matterId, doc!.id, `generated://${paper}/${matterId}`]);
  return { id: doc!.id, fileName };
}
