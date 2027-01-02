/**
 * The one-line hook other parts of the product call when a document lands on a matter
 * (files.ts, the InfoTrack webhook, mail attachment filing). Kept separate from
 * adapters.ts so importing it from files.ts doesn't drag the whole engine wiring into
 * every call site's module graph until it is actually used.
 */
import { documentBytesLoader, engine, productionPorts } from './adapters';
import { ingestDocument, type IngestReport } from './ingest';
import { emitMatterEvent } from '../events';
import { query, runAsAutomation } from '../db';
import { paperNamed, PAPER_TYPE } from './papers';
import { indexIfUnindexed } from './file-index';

export async function ingestFiledDocument(tenantId: string, matterId: string, documentId: string, known?: import('./ports').DocumentClassification | null): Promise<IngestReport | null> {
  const ports = productionPorts();
  let doc = await ports.documents.get(tenantId, documentId);
  if (!doc) return null;
  // Demo only: one of the demo's own attachments is read as its stored facts say (lib/server/demo-readings.ts).
  if (!known && doc.extractedFacts == null) {
    const demo = await (await import('../demo-readings')).demoReading(doc.fileName);
    if (demo) {
      await runAsAutomation(() => query(`update document set doc_type = $3, extracted_facts = $4::jsonb, extraction_confidence = $5 where id = $1 and tenant_id = $2`, [documentId, tenantId, demo.docType, JSON.stringify(demo.facts), demo.classification.confidence]));
      doc = (await ports.documents.get(tenantId, documentId)) ?? doc;
      known = demo.classification;
    }
  }
  // A later paper whose name says what it is (the K16, the OS1, a signed deed): no reader needed to say so (papers.ts).
  if (!known && doc.docType !== 'EMAIL') {
    const paper = paperNamed(doc.fileName, doc.docType);
    if (paper) known = { role: 'paper', paper, searchType: null, enquiryReferences: [], titleNumber: null, lender: null, confidence: 0.95, reason: `Named ${doc.fileName}` };
  }
  // Ingestion is automation: it may extract, flag and clear, never write a human-gated event.
  const report = await runAsAutomation(() => ingestDocument(engine(), ports, tenantId, matterId, doc, known));
  // Filed under its own type, so the form for its step finds it.
  if (report.action.kind === 'paper') {
    const type = PAPER_TYPE[report.action.paper];
    await runAsAutomation(() => query(`update document set doc_type = $3 where id = $1 and tenant_id = $2`, [documentId, tenantId, type])).catch((err) => ports.log('the paper could not be given its type', err));
  }
  // Read or not, every document on the case is searchable: one the engine did not read is indexed as it stands.
  await indexIfUnindexed(doc, () => documentBytesLoader().load(doc)).catch(() => {});
  // An email's own words are read as a note by the caller (files.ts), which puts them before a person; a
  // "received but not filed" notice for them would only repeat it.
  if (report.action.kind === 'skip' && report.classification && report.classification.role !== 'other' && doc.docType !== 'EMAIL') {
    // Something recognisable arrived but could not be routed automatically — tell the
    // fee-earner, don't lose it (the /ingest route files it with an explicit role).
    await emitMatterEvent({
      tenantId,
      matterId,
      eventType: 'ENGINE_INGEST_SKIPPED',
      title: `Engine: ${report.classification.role.replace('_', ' ')} received but not filed automatically`,
      details: `${doc.fileName ?? documentId}: ${report.action.reason}`,
      notify: { kind: 'DOC_RECEIVED', headline: `${doc.fileName ?? 'A document'} needs filing into the engine`, did: `Read it as a ${report.classification.role.replace('_', ' ')} (${Math.round(report.classification.confidence * 100)}% sure)`, action: report.action.reason, dedupKey: `engine-ingest:${documentId}` },
    });
  }
  return report;
}
