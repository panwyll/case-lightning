/**
 * Component #2, the front door: a document has been filed on a matter — work out what
 * it is and hand it to the right engine sub-flow.
 *
 *   document filed (OneDrive upload, email attachment, InfoTrack webhook, manual)
 *     → classify (ClaudeExtractor.classify, or the explicit role a caller supplied)
 *     → routeClassification (PURE: given the matter's state, what should happen?)
 *     → EngineService sub-flow (searchReturned / enquiryReplyReceived / …)
 *
 * The routing function is deterministic and unit-tested; it never invents state. A
 * search result for a search the log doesn't show as ordered is recorded as a manual
 * order first (actor 'external', provider 'document arrived') so the log stays truthful.
 * A reply that can't be matched to exactly one open enquiry is NOT guessed — it is
 * reported for a human to file with the /ingest route.
 */
import { titleNumberSlips, titlesHeld } from './title-numbers';
import { paperNamed } from './papers';
import { MIN_EXTRACTION_CONFIDENCE } from './rules';
import type { EngineService, RunResult } from './service';
import type { DocumentClassification, DocumentRef, EnginePorts } from './ports';
import type { Paper } from './papers';
import type { MatterState, SearchType } from './types';
import { EXTERNAL } from './types';
import { referencesMatch } from './extraction';

/** Below this the classifier's verdict is not acted on automatically. */
export const MIN_CLASSIFICATION_CONFIDENCE = 0.8;

export type IngestAction =
  | { kind: 'search'; searchType: SearchType; recordOrderFirst: boolean; also?: SearchType | null }
  | { kind: 'enquiry_reply'; enquiryId: string; /** Other letters open at the same time: the reply is read against each. */ among?: string[] }
  | { kind: 'mortgage_offer' }
  | { kind: 'title' }
  | { kind: 'title_plan' }
  | { kind: 'supporting_document' }
  | { kind: 'id_check'; party: string | null }
  | { kind: 'management_pack' }
  | { kind: 'property_forms' }
  | { kind: 'lease' }
  | { kind: 'contract' }
  | { kind: 'survey' }
  | { kind: 'specialist_report'; forIssueId: string | null }
  | { kind: 'hmlr_requisition' }
  | { kind: 'paper'; paper: Paper }
  | { kind: 'skip'; reason: string };

/** Pure: decide what to do with a classified document given the matter's projected state. */
export function routeClassification(state: MatterState, c: DocumentClassification): IngestAction {
  if (!state.enrolled) return { kind: 'skip', reason: 'matter not enrolled in the engine' };
  if (state.manualHandling.required) return { kind: 'skip', reason: `matter is in manual handling (${state.manualHandling.reason ?? 'unspecified'})` };
  // A paper filed beside the title moves nothing on by itself: a fair idea of what it is will do.
  if (c.confidence < (c.role === 'supporting_document' ? 0.6 : MIN_CLASSIFICATION_CONFIDENCE)) return { kind: 'skip', reason: `classification confidence ${c.confidence.toFixed(2)} below ${MIN_CLASSIFICATION_CONFIDENCE}: ${c.reason}` };

  switch (c.role) {
    case 'search': {
      if (!c.searchType) return { kind: 'skip', reason: 'search result but the search type could not be determined' };
      const sr = state.searches[c.searchType];
      if (sr && sr.status !== 'ordered') return { kind: 'skip', reason: `${c.searchType} search already ${sr.status}: file manually if this is a re-issued result` };
      return { kind: 'search', searchType: c.searchType, recordOrderFirst: !sr, ...(c.alsoSearchType && (state.searches[c.alsoSearchType]?.status ?? 'ordered') === 'ordered' ? { also: c.alsoSearchType } : {}) };
    }
    case 'enquiry_reply': {
      const open = Object.values(state.enquiries).filter((q) => q.status === 'raised');
      if (open.length === 0) return { kind: 'skip', reason: 'reply received but no enquiry is awaiting one' };
      // Several letters out and a numbered set of replies: its numbers are its own, so what each reply says decides which letter it answers.
      if (open.length > 1 && (c.enquiryReferences.length > 1 || !open.some((q) => c.enquiryReferences.some((ref) => referencesMatch(ref, q.enquiryId))))) return { kind: 'enquiry_reply', enquiryId: open[0].enquiryId, among: open.map((q) => q.enquiryId) };
      const matched = open.filter((q) => c.enquiryReferences.some((ref) => referencesMatch(ref, q.enquiryId)));
      if (matched.length === 1) return { kind: 'enquiry_reply', enquiryId: matched[0].enquiryId };
      if (matched.length === 0 && open.length === 1) return { kind: 'enquiry_reply', enquiryId: open[0].enquiryId };
      return { kind: 'skip', reason: `could not match the reply to exactly one open enquiry (references: ${c.enquiryReferences.join(', ') || 'none'}; open: ${open.map((q) => q.enquiryId).join(', ')})` };
    }
    case 'mortgage_offer':
      if (!state.hasLender) return { kind: 'skip', reason: 'mortgage offer received on a cash purchase' };
      if (state.mortgage.status === 'flagged') return { kind: 'skip', reason: 'a mortgage decision is pending' };
      return { kind: 'mortgage_offer' };
    case 'paper':
      if (!c.paper) return { kind: 'skip', reason: 'one of the later papers, but not clear which' };
      return { kind: 'paper', paper: c.paper };
    case 'title':
      // After the application is lodged, a register is the new one: it is checked, not reported on.
      if (state.postCompletion.ap1SubmittedAt && !state.postCompletion.ap1ConfirmedAt) return { kind: 'paper', paper: 'NEW_REGISTER' };
      // A second title is read beside the first, whatever stage the first one's review has reached.
      if (c.titleNumber && state.title.facts?.titleNumber && titleNumberSlips(c.titleNumber, [...titlesHeld(state)]).unknown.length) return { kind: 'title' };
      if (state.title.status === 'flagged') return { kind: 'skip', reason: 'a title decision is pending' };
      if (state.reportOnTitle.status === 'sent') return { kind: 'skip', reason: 'report on title already sent' };
      return { kind: 'title' };
    case 'id_check': {
      // A result with no name on it goes to the one check that is waiting; two waiting means a person says whose it is.
      const waiting = Object.values(state.partyChecks).filter((pc) => pc.status === 'requested');
      if (state.idCheck.status === 'requested' || (state.idCheck.status === 'not_started' && !waiting.length)) return waiting.length ? { kind: 'skip', reason: `${waiting.length + 1} ID checks are awaiting results; file it against the right person` } : { kind: 'id_check', party: null };
      if (waiting.length === 1) return { kind: 'id_check', party: waiting[0].party };
      if (waiting.length > 1) return { kind: 'skip', reason: `${waiting.length} ID checks are awaiting results; file it against the right person` };
      return { kind: 'skip', reason: `ID check is ${state.idCheck.status}, not awaiting a result` };
    }
    case 'title_plan':
      return { kind: 'title_plan' };
    case 'supporting_document':
      return { kind: 'supporting_document' };
    case 'contract':
      if (state.exchange.exchangedAt) return { kind: 'skip', reason: 'contracts already exchanged; file the contract under Documents' };
      return { kind: 'contract' };
    case 'survey':
      if (state.exchange.exchangedAt) return { kind: 'skip', reason: 'contracts exchanged: a survey now is manual handling' };
      return { kind: 'survey' };
    case 'hmlr_requisition':
      if (!state.postCompletion.ap1SubmittedAt || state.postCompletion.ap1ConfirmedAt) return { kind: 'skip', reason: 'a Land Registry requisition arrived but no application is pending' };
      return { kind: 'hmlr_requisition' };
    case 'specialist_report': {
      if (state.exchange.exchangedAt) return { kind: 'skip', reason: 'contracts exchanged: a specialist report now is manual handling' };
      const open = Object.values(state.issues).filter((i) => i.kind === 'survey_further_investigation' && (i.status === 'open' || i.status === 'negotiating'));
      // One open further-investigation issue → the report is for it; several → a person links it (the route accepts forIssueId).
      return { kind: 'specialist_report', forIssueId: open.length === 1 ? open[0].id : null };
    }
    case 'lease':
      if (state.transactionType !== 'leasehold_purchase' && state.transactionType !== 'leasehold_sale') return { kind: 'skip', reason: 'a lease on a freehold matter' };
      if (state.title.status === 'flagged') return { kind: 'skip', reason: 'a title decision is pending' };
      return { kind: 'lease' };
    case 'property_forms':
      if (state.exchange.exchangedAt) return { kind: 'skip', reason: 'contracts exchanged; file the forms under Documents' };
      return { kind: 'property_forms' };
    case 'management_pack':
      if (state.transactionType !== 'leasehold_purchase') return { kind: 'skip', reason: 'management pack on a freehold matter' };
      if (state.managementPack.status === 'flagged') return { kind: 'skip', reason: 'a management-pack decision is pending' };
      return { kind: 'management_pack' };
    default:
      return { kind: 'skip', reason: `document classified as ${c.role}` };
  }
}

export interface IngestReport {
  documentId: string;
  classification: DocumentClassification | null;
  action: IngestAction;
  result: RunResult | null;
}

/**
 * A file whose own name settles what it is, where the reader wavers between two: a search company's report is the
 * environmental search, an index map result and a copy of an old deed are papers beside the title.
 */
export function asNamed(fileName: string | null | undefined, c: DocumentClassification): DocumentClassification {
  const n = (fileName ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  if (/\b(groundsure|envirosearch|envirocheck|homecheck)\b/.test(n) && ['specialist_report', 'supporting_document', 'search', 'other'].includes(c.role)) return { ...c, role: 'search', searchType: 'ENVIRONMENTAL', alsoSearchType: null, confidence: Math.max(c.confidence, 0.95) };
  if (c.role === 'contract' && /\btransfer\b/.test(n) && !/\bcontract\b/.test(n)) return { ...c, role: 'paper', paper: paperNamed(fileName) ?? 'DRAFT_TRANSFER' };
  if (/\bta ?13\b/.test(n) && c.role !== 'paper') return { ...c, role: 'paper', paper: 'TA13' };
  if (/\b(index map|sim search)\b/.test(n) && (c.role === 'search' || c.role === 'other')) return { ...c, role: 'supporting_document', searchType: null, confidence: Math.max(c.confidence, 0.95) };
  if (/\bofficial copy (conveyance|transfer|deed|assignment|assent|charge)\b|\b(conveyance|transfer) (dated )?(\d{1,2} )?(\w+ )?1[89]\d\d\b/.test(n) && c.role === 'title') return { ...c, role: 'supporting_document' };
  return c;
}

/** Classify + route + run. Best-effort at the call site; throws only on programmer error. */
const EMAIL_BODY_ROLES: ReadonlySet<string> = new Set(['enquiry_reply', 'other']);

export async function ingestDocument(svc: EngineService, ports: EnginePorts, tenantId: string, matterId: string, doc: DocumentRef, known?: DocumentClassification | null): Promise<IngestReport> {
  const state = await svc.getState(tenantId, matterId);
  if (!state.enrolled) return { documentId: doc.id, classification: null, action: { kind: 'skip', reason: 'matter not enrolled in the engine' }, result: null };
  // Read again: what the document is is already known, so the classify call is not paid for twice.
  if (known) {
    const action = routeClassification(state, known);
    const result = await runAction(svc, tenantId, matterId, doc.id, action);
    return { documentId: doc.id, classification: known, action, result };
  }
  if (!ports.classifier) return { documentId: doc.id, classification: null, action: { kind: 'skip', reason: 'no document classifier configured: use the /ingest route with an explicit role' }, result: null };

  let classification: DocumentClassification;
  try {
    classification = await ports.classifier.classify(doc);
  } catch (err) {
    ports.log(`classification failed for document ${doc.id}`, err);
    // The reason travels with it: the task and the Documents tab say what went wrong, not just that something did.
    return { documentId: doc.id, classification: null, action: { kind: 'skip', reason: `classification failed (${String((err as Error)?.message ?? err).slice(0, 200)})` }, result: null };
  }
  // An email's own words are a reply at most (enquiries answered inline). An email that quotes or
  // describes an offer, a title or a search is not that document: the document is its attachment,
  // and the words are read as a note.
  if (doc.docType === 'EMAIL' && !EMAIL_BODY_ROLES.has(classification.role)) classification = { ...classification, role: 'other' };
  if (doc.docType !== 'EMAIL') classification = asNamed(doc.fileName, classification);
  const action = routeClassification(state, classification);
  const result = await runAction(svc, tenantId, matterId, doc.id, action);
  // A reply that deals with none of the letters we have out is for a person to place.
  if (action.kind === 'enquiry_reply' && action.among && !result?.events.length) return { documentId: doc.id, classification, action: { kind: 'skip', reason: 'the replies do not deal with any enquiry awaiting one' }, result: null };
  return { documentId: doc.id, classification, action, result };
}

export async function runAction(svc: EngineService, tenantId: string, matterId: string, documentId: string, action: IngestAction): Promise<RunResult | null> {
  switch (action.kind) {
    case 'search':
      if (action.recordOrderFirst) {
        await svc.run(tenantId, matterId, { type: 'record_search_ordered', actor: EXTERNAL, searchType: action.searchType, provider: 'unknown (result arrived without a recorded order)' });
      }
      if (action.also) {
        const first = await svc.searchReturned(tenantId, matterId, action.searchType, documentId);
        const now = await svc.getState(tenantId, matterId);
        if (!now.searches[action.also]) await svc.run(tenantId, matterId, { type: 'record_search_ordered', actor: EXTERNAL, searchType: action.also, provider: 'unknown (result arrived without a recorded order)' });
        return (await svc.searchReturned(tenantId, matterId, action.also, documentId)) ?? first;
      }
      return svc.searchReturned(tenantId, matterId, action.searchType, documentId);
    case 'enquiry_reply':
      return action.among ? svc.repliesReceived(tenantId, matterId, action.among, documentId) : svc.enquiryReplyReceived(tenantId, matterId, action.enquiryId, documentId);
    case 'mortgage_offer':
      return svc.mortgageOfferReceived(tenantId, matterId, documentId);
    case 'title':
      return svc.titleReceived(tenantId, matterId, documentId);
    case 'id_check':
      return svc.idCheckResultReceived(tenantId, matterId, documentId, action.party);
    case 'title_plan':
      return svc.titlePlanReceived(tenantId, matterId, documentId);
    case 'supporting_document':
      return svc.supportingDocumentReceived(tenantId, matterId, documentId);
    case 'contract':
      return svc.contractReceived(tenantId, matterId, documentId);
    case 'management_pack':
      return svc.managementPackReceived(tenantId, matterId, documentId);
    case 'property_forms':
      return svc.propertyFormsReceived(tenantId, matterId, documentId);
    case 'lease':
      return svc.leaseReceived(tenantId, matterId, documentId);
    case 'survey':
      return svc.surveyReceived(tenantId, matterId, documentId);
    case 'specialist_report':
      return svc.specialistReportReceived(tenantId, matterId, documentId, action.forIssueId);
    case 'hmlr_requisition':
      return svc.hmlrRequisitionReceived(tenantId, matterId, documentId);
    case 'paper':
      return svc.paperReceived(tenantId, matterId, documentId, action.paper);
    case 'skip':
      return null;
  }
}

export { MIN_EXTRACTION_CONFIDENCE };
