/**
 * Demo servers only (local-demo.ts): what the stand-in identity check does when the client finishes it. The link's
 * reference finds the case and the person; a clear report is filed and goes through the engine as a provider's would,
 * so the result is on Tasks. Anywhere else, and for a reference no case holds (the preview's), nothing happens.
 */
import crypto from 'node:crypto';
import { localOnly } from './local-demo';
import { DEMO_REFERENCE } from './demo-id-reference';
import { query, queryOne, runAsSystem } from './db';
import { putBlob } from './blob-store';
import { engine } from './engine/adapters';
import type { IdCheckFacts } from './engine/types';


export async function completeDemoIdCheck(reference: string): Promise<{ recorded: boolean }> {
  if (!localOnly()) throw Object.assign(new Error('Not found.'), { status: 404 });
  if (!DEMO_REFERENCE.test(reference)) return { recorded: false };
  return runAsSystem(async () => {
    const asked = await queryOne<{ tenant_id: string; matter_id: string; party: string | null; name: string | null }>(
      `select e.tenant_id, e.matter_id, e.payload->>'party' as party, coalesce(case when m.transaction_type like '%sale' then m.seller_names[1] end, m.buyer_names[1], m.seller_names[1]) as name
         from matter_event e join matter m on m.id = e.matter_id
        where e.type = 'id_check_requested' and e.payload->>'reference' = $1 order by e.seq desc limit 1`, [reference]);
    if (!asked) return { recorded: false };
    const state = await engine().getState(asked.tenant_id, asked.matter_id);
    const check = asked.party ? state.partyChecks[asked.party] : state.idCheck;
    // Done already (the link opened twice): the first result stands.
    if (check?.status !== 'requested') return { recorded: false };
    const name = (asked.party ? state.partyChecks[asked.party]?.label : asked.name) ?? 'the client';
    const facts: IdCheckFacts = { provider: 'ID Verify', outcome: 'clear', flags: [], confidence: 0.98 };
    const bytes = await reportFile(name, reference);
    const doc = await queryOne<{ id: string }>(
      `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, hash_sha256, doc_type, extracted_facts, extraction_confidence)
       values ($1, $2, 'ENGINE', $3, $4, $5, $6, $7, 'ID_CHECK', $8::jsonb, 0.98) returning id`,
      [asked.tenant_id, asked.matter_id, `engine://${asked.matter_id}/${reference}`, `ID and AML report - ${name}.${bytes.ext}`, bytes.mime, bytes.data.length, crypto.createHash('sha256').update(bytes.data).digest('hex'), JSON.stringify(facts)]);
    await putBlob(asked.tenant_id, doc!.id, bytes.data, { mime: bytes.mime });
    await engine().idCheckResultReceived(asked.tenant_id, asked.matter_id, doc!.id, asked.party);
    return { recorded: true };
  });
}

/** The demo's own report where its (gitignored) papers are here; its words as text otherwise. */
async function reportFile(name: string, reference: string): Promise<{ data: Buffer; mime: string; ext: string }> {
  const file = 'demo-documents'; // resolved when it runs, so a build without it still builds (demo-readings.ts does the same)
  const mod = (await import(`../../scripts/dev-${file}.ts`).catch(() => null)) as { clearIdReport?: (name: string, reference: string) => Buffer } | null;
  if (mod?.clearIdReport) return { data: mod.clearIdReport(name, reference), mime: 'application/pdf', ext: 'pdf' };
  return { data: Buffer.from(`ID AND AML REPORT\n\nSubject: ${name}\nReference: ${reference}\nOutcome: CLEAR\nIdentity verified electronically; no sanctions or PEP matches.`, 'utf8'), mime: 'text/plain', ext: 'txt' };
}
