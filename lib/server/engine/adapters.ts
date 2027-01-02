/**
 * Production wiring for the engine: Postgres for the log and for documents, MOCKS for
 * everything that is not built yet. This file is the one place that says which
 * component is real. As #2–#5 land, swap the mock here and nothing else changes.
 *
 *   documents      → PgDocumentRepository        (real: the existing `document` table)
 *   event log      → PgEventStore                (real: migration 065)
 *   extractor      → ClaudeExtractor when ANTHROPIC_API_KEY is set (component #2, extraction.ts);
 *                    FixtureExtractor otherwise (reads document.extracted_facts)
 *   summariser     → ClaudeSummariser when a key is set (component #3, ai.ts); validated,
 *                    falls back to the deterministic template prose
 *   reportDrafter  → ClaudeReportDrafter when a key is set (component #3); TemplateReportDrafter otherwise
 *   searchProvider → InfoTrack on the firm's own account (infotrack_connection); placeholder stand-in otherwise
 *   idCheckProvider→ InfoTrack on the firm's own account; stand-in otherwise
 *   clientComms    → ProductionClientComms when WhatsApp/Resend/Graph is configured (component #5); mock otherwise
 *   chaser         → ProductionChaser (draft-by-default template chases from the fee-earner mailbox); mock otherwise
 */
import { getPolicy } from '../policy';
import { PgLenderDirectory } from './lender-directory';
import { sandboxGuard } from './sandbox';
import { previewProposal } from '../comms/preview';
import { recordError, stackTop } from '../error-log';
import { findFiles, fileBytes } from './file-finder';
import { billOnIdResolved } from './billing-reaction';
import crypto from 'node:crypto';
import { query, queryOne } from '../db';
import { config } from '../config';
import { DeterministicNoteReader } from './notes';
import { FixtureExtractor, MockChaser, MockClientComms, MockIdCheckProvider, MockSearchProvider, MockSigning, TemplateReportDrafter, TemplateSummariser } from './mocks';
import type { DocumentClassification, DocumentClassifier, DocumentRef, DocumentRepository, EnginePorts } from './ports';
import { EngineService } from './service';
import { PgEventStore } from './store';
import { claudeLlm, type EngineDocumentInput } from './llm';
import { ClaudeExtractor, type DocumentBytesLoader, type DocumentFactsWriter } from './extraction';
import { ClaudeSummariser, ClaudeReportDrafter, ClaudeProofOfFundsSummariser, ClaudeNoteReader, ClaudeSurveyAdviser, ClaudeEnquiryWriter, ClaudeAckChecker, ClaudeReplyDrafter } from './ai';
import { PgProofOfFundsForms } from './pof-store';
import { infotrackRouter } from '../integrations/infotrack-adapters';
import { chaser as productionChaser, clientComms as productionClientComms, commsConfigured } from '../comms/adapters';
import { runAsSystem, runAsAutomation, runOutsideAutomation } from '../db';
import { createTask } from '../tasks';
import { emitMatterEvent } from '../events';
import { resolveCounterparty } from './counterparty';
import type { LinkedMatterNotifier } from './ports';
import { leapBackendActive } from '../integrations/leap/adapters';
import type { CaseBackend } from './backend';
import { nativeBackend } from '../backends/native';
import { leapBackend } from '../backends/leap';
import { PgDocumentBytesLoader, PgDocumentFactsWriter, PgDocumentRepository, setDocumentFacts } from './pg-documents';
import { localOnly } from '../local-demo';
export { PgDocumentBytesLoader, PgDocumentFactsWriter, PgDocumentRepository, setDocumentFacts };

/** Adapts the extractor's classify() to the DocumentClassifier port. */
class ClaudeClassifier implements DocumentClassifier {
  readonly name: string;
  constructor(private extractor: ClaudeExtractor) {
    this.name = `claude-classifier:${extractor.name}`;
  }
  async classify(doc: DocumentRef): Promise<DocumentClassification> {
    const c = await this.extractor.classify(doc);
    return {
      role: c.role,
      paper: c.paper === 'NONE' ? null : c.paper,
      searchType: c.searchType === 'NONE' ? null : c.searchType,
      alsoSearchType: c.alsoSearchType === 'NONE' || c.alsoSearchType === c.searchType ? null : c.alsoSearchType,
      enquiryReferences: c.enquiryReferences,
      titleNumber: c.titleNumber || null,
      lender: c.lender || null,
      confidence: c.scanQuality === 'unreadable' ? 0 : c.confidence,
      reason: c.reason,
    };
  }
}

let _backend: CaseBackend | null = null;
/**
 * The case backend in use: LEAP when configured (or injected for tests/demos), otherwise
 * CaseLightning's own tables. Everything backend-specific the engine touches — document
 * bytes, generated-document filing, where conclusions are shown — comes from here.
 */
export function backend(): CaseBackend {
  if (!_backend) {
    _backend = leapBackendActive() ? leapBackend() : nativeBackend((t) => engine().levels(t));
  }
  return _backend;
}
/** Test/demo hook: swap the backend (and reset the ports built from it). */
export function setBackend(b: CaseBackend | null): void {
  _backend = b;
  _ports = null;
  _service = null;
}

/** Where document bytes come from: the backend decides (LEAP download, or OneDrive / document_blob). */
export function documentBytesLoader(): DocumentBytesLoader {
  return backend().bytes;
}

/** Real pipeline when a Claude key is present (or forced), otherwise the fixture stub. */
function chooseExtractor(): { extractor: EnginePorts['extractor']; classifier: DocumentClassifier | null } {
  const useClaude = config.engineExtractor === 'claude' || (config.engineExtractor === 'auto' && !!config.anthropicApiKey);
  if (!useClaude) return { extractor: new FixtureExtractor(), classifier: null };
  const ex = new ClaudeExtractor(claudeLlm(), documentBytesLoader(), new PgDocumentFactsWriter(), { model: config.engineExtractModel, classifyModel: config.engineClassifyModel, criticalModel: config.engineCriticalModel });
  return { extractor: ex, classifier: new ClaudeClassifier(ex) };
}

/** Real AI layer (#3) when a Claude key is present (or forced), otherwise the deterministic templates. */
function chooseAi(log: (msg: string, detail?: unknown) => void): { summariser: EnginePorts['summariser']; reportDrafter: EnginePorts['reportDrafter']; pofSummariser: EnginePorts['pofSummariser']; noteExtractor: EnginePorts['noteExtractor']; surveyAdviser: EnginePorts['surveyAdviser']; enquiryWriter: EnginePorts['enquiryWriter']; ackChecker: EnginePorts['ackChecker']; replyDrafter: EnginePorts['replyDrafter'] } {
  const useClaude = config.engineAi === 'claude' || (config.engineAi === 'auto' && !!config.anthropicApiKey);
  // The deterministic reader is the floor, not a stub: with no key it still lifts the
  // handful of unmistakable lines out of a note, and with a key it catches the failures.
  const floor = new DeterministicNoteReader();
  if (!useClaude) return { summariser: new TemplateSummariser(), reportDrafter: new TemplateReportDrafter(), pofSummariser: null, noteExtractor: floor, surveyAdviser: null, enquiryWriter: null, ackChecker: null, replyDrafter: null };
  const llm = claudeLlm();
  return {
    summariser: new ClaudeSummariser(llm, documentBytesLoader(), { model: config.engineDraftModel, effort: 'medium', log }),
    reportDrafter: new ClaudeReportDrafter(llm, { model: config.engineCriticalModel, effort: 'medium', log }),
    pofSummariser: new ClaudeProofOfFundsSummariser(llm, documentBytesLoader(), { model: config.engineDraftModel, effort: 'medium', log }),
    noteExtractor: new ClaudeNoteReader(llm, { model: config.engineDraftModel, effort: 'medium', log, fallback: floor }),
    surveyAdviser: new ClaudeSurveyAdviser(llm, { model: config.engineDraftModel, log }),
    enquiryWriter: new ClaudeEnquiryWriter(llm, { model: config.engineDraftModel, log }),
    ackChecker: new ClaudeAckChecker(llm, { model: config.engineDraftModel, log }),
    replyDrafter: new ClaudeReplyDrafter(llm, { model: config.engineDraftModel, log }),
  };
}

/** InfoTrack (#4) on each firm's own account; for a firm with none, placeholder searches and our own ID check request. */
function chooseIntegrations(): { searchProvider: EnginePorts['searchProvider']; idCheckProvider: EnginePorts['idCheckProvider'] } {
  const router = infotrackRouter({ search: new MockSearchProvider({ placeholders: true }), idCheck: new MockIdCheckProvider() });
  return { searchProvider: router, idCheckProvider: router };
}

/** Real client comms + chaser (#5) when any channel is configured (WhatsApp, Resend or Graph); mocks otherwise. */
function chooseComms(): { clientComms: EnginePorts['clientComms']; chaser: EnginePorts['chaser'] } {
  // A demo server always sends for real into the stand-in mailbox, so what went shows in the Emails sidebar; nothing
  // leaves it (dev-mailbox.ts).
  const useReal = localOnly() || config.engineComms === 'real' || (config.engineComms === 'auto' && commsConfigured());
  if (!useReal) return { clientComms: new MockClientComms(), chaser: new MockChaser() };
  return { clientComms: productionClientComms(), chaser: productionChaser() };
}

/** Delivers an enquiry to the linked matter's handler as inbound correspondence (a task + notification on THEIR matter). */
class PgLinkedMatterNotifier implements LinkedMatterNotifier {
  readonly name = 'linked-matter-notifier';
  async enquiryRaised(input: { tenantId: string; fromMatterId: string; enquiryId: string; subject: string }): Promise<void> {
    const cp = await resolveCounterparty(input.tenantId, input.fromMatterId);
    if (!cp || cp.type !== 'internal' || !cp.matterId) return;
    const other = cp.matterId;
    const from = await runAsSystem(() => queryOne<{ matter_ref: string; handler: string | null }>(`select m.matter_ref, coalesce(u.display_name, u.email) as handler from matter m left join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.id = $1`, [input.fromMatterId]));
    const title = `Enquiry ${input.enquiryId} received from ${from?.handler ?? 'the buyer\'s handler'} (our ref ${from?.matter_ref ?? input.fromMatterId})`;
    await runAsSystem(async () => {
      const m = await queryOne<{ assigned_to: string | null; created_by: string }>(`select assigned_to, created_by from matter where id = $1 and tenant_id = $2`, [other, input.tenantId]);
      const handler = m?.assigned_to ?? m?.created_by;
      if (!handler) return;
      await createTask({ userId: handler, tenantId: input.tenantId, role: 'CONVEYANCER', email: '', displayName: null }, other, { type: 'ENQUIRY', detail: `${title}: ${input.subject}`, assigneeUserId: handler, source: 'ASSISTANT' }).catch(() => {});
      await emitMatterEvent({ tenantId: input.tenantId, matterId: other, eventType: 'LINKED_ENQUIRY_RECEIVED', title, details: `${input.subject}\n\nCounterparty type: internal (ethical wall). Reply by email as you would to an external firm; the reply is filed on the buyer's matter as a document.`, notify: { kind: 'EMAIL_TRIAGED', headline: title, did: 'Logged it on your matter', action: 'Reply to the enquiry', dedupKey: `linked-enquiry:${input.fromMatterId}:${input.enquiryId}` } });
    });
  }
}

let _ports: EnginePorts | null = null;
let _service: EngineService | null = null;

function productionSigningPort(): NonNullable<EnginePorts['signing']> {
  // The module is loaded when a pack is actually sent, not when the ports are built: a module still
  // initialising at build time (an import cycle) once left the port undefined for the life of the server,
  // and every signing pack failed as "not available". If it cannot load, the error says why.
  const port = async () => {
    const m = await import('../signing');
    if (!m.productionSigning) throw new Error('The signing module loaded without its sender (productionSigning); this is a deployment fault, not the case.');
    return m.productionSigning;
  };
  return {
    name: 'signing:mailbox+provider',
    defaults: async (tenantId, lender) => (await port()).defaults(tenantId, lender),
    sendPack: async (input) => (await port()).sendPack(input),
  };
}

export function productionPorts(): EnginePorts {
  if (!_ports) {
    // A warning that carries an error is also kept for the owner's console (Errors).
    const log = (msg: string, detail?: unknown) => {
      console.warn(`[engine] ${msg}`, detail instanceof Error ? detail.message : detail ?? '');
      if (detail instanceof Error) recordError({ source: 'engine', message: `${msg}: ${detail.message}`, detail: stackTop(detail.stack) });
    };
    const { extractor, classifier } = chooseExtractor();
    const { summariser, reportDrafter, pofSummariser, noteExtractor, surveyAdviser, enquiryWriter, ackChecker, replyDrafter } = chooseAi(log);
    const { searchProvider, idCheckProvider } = chooseIntegrations();
    const { clientComms, chaser } = chooseComms();
    // The backend (CaseLightning's own tables, or LEAP) supplies the document store and
    // the conclusion sink; the engine is the same either way.
    const be = backend();
    _ports = sandboxGuard({
      asApprover: runOutsideAutomation,
      otherSideReplaced: async ({ tenantId, matterId, name }) => {
        await query(`update matter_contact set role = 'OTHER' where tenant_id = $1 and matter_id = $2 and role = 'OTHER_SIDE'`, [tenantId, matterId]);
        await query(`update matter set buyer_names = $3, counterparty_ref = null, counterparty_solicitor = null, updated_at = now() where tenant_id = $1 and id = $2`, [tenantId, matterId, name.split(/\s*(?:,| and | & )\s*/).filter(Boolean)]);
      },
      linked: new PgLinkedMatterNotifier(),
      lenderDirectory: new PgLenderDirectory(),
      lenderRoute: async (tenantId, matterId, purpose, s) => {
        const { isSandboxMatter } = await import('./sandbox');
        if (await isSandboxMatter(tenantId, matterId)) return { via: 'email', lender: null, dealing: {} };
        const [{ commsDeps }, { forLender }] = await Promise.all([import('../comms/adapters'), import('../comms/client-comms')]);
        const info = await commsDeps().contactInfo(tenantId, matterId);
        const c = (purpose === 'redemption' ? forLender(info, 'request_redemption_statement') : info).contacts.lender;
        const m = await queryOne<{ lender: string | null }>(`select lender from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]);
        const named = (v: string | null | undefined) => (v && v !== 'unknown' ? v : null);
        const lender = purpose === 'redemption' ? named(s.redemption.lender) ?? named(c?.name) ?? (s.hasLender ? null : named(m?.lender)) : named(s.mortgage.facts?.lender) ?? named(m?.lender) ?? named(c?.name);
        const dealing = (lender ? await new PgLenderDirectory().find(tenantId, lender).catch(() => null) : null)?.dealing ?? {};
        const set = purpose === 'redemption' ? dealing.redemptionVia : purpose === 'certificate' ? dealing.certificateVia : dealing.reportVia;
        return { via: set && set !== 'email' ? set : c?.email ? 'email' : null, lender, dealing };
      },
      letterPeople: async (tenantId, matterId, s) => {
        const [m, cs] = await Promise.all([
          queryOne<{ property_address: string | null; buyer_names: string[] | null; seller_names: string[] | null; lender: string | null; counterparty_solicitor: string | null }>(`select property_address, buyer_names, seller_names, lender, counterparty_solicitor from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]),
          query<{ role: string; name: string | null }>(`select role, name from matter_contact where matter_id = $1 and tenant_id = $2 and role in ('OTHER_SIDE', 'MANAGING_AGENT') and coalesce(name, '') <> '' order by created_at`, [matterId, tenantId]),
        ]);
        const named = (role: string) => cs.find((c) => c.role === role)?.name ?? null;
        return { property: m?.property_address ?? 'the property', buyers: m?.buyer_names ?? [], sellers: m?.seller_names ?? [], lender: s.mortgage.facts?.lender ?? m?.lender ?? null, otherSolicitor: named('OTHER_SIDE') ?? m?.counterparty_solicitor ?? null, managingAgent: named('MANAGING_AGENT') };
      },
      documents: be.documents,
      onEvents: async (input) => {
        // The case is counted when its ID/AML check comes back; then whatever the backend does with conclusions.
        await billOnIdResolved(input).catch((err) => console.warn('[case-billing] reaction failed', (err as Error).message));
        if (be.conclusions) await be.conclusions.onEvents(input);
        // Anything urgent for the fee earner who asked to hear on WhatsApp (staff-whatsapp.ts): once each, never throws.
        await (await import('../comms/staff-whatsapp')).alertOnCaseChange(input);
        // A standard draft for a fee earner who approves on WhatsApp (staff-approvals.ts): with its buttons. Never throws.
        await (await import('../comms/staff-approvals')).offerDraftsOnCaseChange(input);
        // A case mirrored from InTouch: what the firm writes back goes now (documents, notes, emails, tasks).
        await (await import('../integrations/intouch/adapters')).writeBackNow(input.tenantId, input.matterId).catch((err) => console.warn('[intouch] write-back after events failed', (err as Error).message));
        // The same for a case mirrored from Clio or Actionstep.
        await (await import('../integrations/pms/adapters')).pmsWriteBackNow(input.tenantId, input.matterId).catch((err) => console.warn('[case system] write-back after events failed', (err as Error).message));
      },
      extractor,
      classifier,
      summariser,
      pofSummariser,
      noteExtractor,
      surveyAdviser,
      enquiryWriter,
      ackChecker,
      replyDrafter,
      pofForms: new PgProofOfFundsForms(),
      reportDrafter,
      searchProvider,
      idCheckProvider,
      // Loaded when asked: the InTouch adapters import the engine.
      orderedIn: async (tenantId: string, matterId: string) => (await import('../integrations/intouch/adapters')).inTouchOrdering(tenantId, matterId),
      caseSystem: { create: async (tenantId: string, matterId: string) => { await (await import('../integrations/case-system')).createInCaseSystem(tenantId, matterId, { retry: true }); } },
      clientComms,
      clientReminderHours: (tenantId: string) => getPolicy(tenantId, 'clientReminderHours'),
      chaser,
      // With mock mail (local development) the signing pack is mocked too, so a case moves as it would in production.
      signing: clientComms.name.startsWith('mock') ? new MockSigning() : productionSigningPort(),
      // import(), not require(): in the built app the module loads asynchronously and require() hands back a promise.
      mailFolders: clientComms.name.startsWith('mock') ? null : { archiveCase: async (t: string, m: string) => (await import('../mail/archive')).archiveCaseFolders(t, m) },
      now: () => new Date(),
      newId: () => crypto.randomUUID(),
      asAutomation: runAsAutomation,
      outsideAutomation: runOutsideAutomation,
      messagePreview: previewProposal,
      files: { find: findFiles, bytes: fileBytes },
      draftTransfer: async (tenantId, matterId, userId, lines) => (await import('../doc-generate')).fileDraftTransfer(tenantId, matterId, userId, lines),
      trustDeed: async (tenantId, matterId, userId, lines) => (await import('../doc-generate')).fileTrustDeed(tenantId, matterId, userId, lines),
      casePapers: { facts: async (t, m, p, s) => (await import('../case-papers-facts')).casePaperFacts(t, m, p, s), file: async (t, m, u, p, l, v, was) => (await import('../case-papers-facts')).fileCasePaper(t, m, u, p, l, v, was) },
      saveLenderPanel: async (t, u, lender, panelNumber) => (await import('./lender-directory')).savePanelNumber(t, u, lender, panelNumber),
      packDocuments: async (tenantId, matterId) => (await import('./file-finder')).packDocuments(tenantId, matterId),
      broker: async (tenantId, matterId) => (await import('../contacts')).brokerOn(tenantId, matterId),
      firmName: async (tenantId) => (await queryOne<{ name: string | null }>(`select name from tenant where id = $1`, [tenantId]))?.name ?? null,
      termsLetter: async (tenantId, matterId, userId) => (await import('../doc-generate')).termsLetter(tenantId, matterId, userId),
      // Loaded when a link is made, not when the ports are built: at build time it sits in an import
      // cycle (file-shares → comms/adapters → …), and constructing it then broke every engine route.
      fileShares: {
        create: async (input: { tenantId: string; matterId: string; files: Array<{ id: string; fileName: string }> }) => new (await import('../file-shares')).PgFileShares().create(input),
        latest: async (tenantId: string, matterId: string) => new (await import('../file-shares')).PgFileShares().latest(tenantId, matterId),
      },
      entitled: (tenantId: string) => import('../plan').then((m) => m.isEntitled(tenantId)),
      log,
    });
  }
  return _ports;
}

/** The singleton service the API routes and cron use. */
export function engine(): EngineService {
  if (!_service) _service = new EngineService(new PgEventStore(), productionPorts());
  return _service;
}
