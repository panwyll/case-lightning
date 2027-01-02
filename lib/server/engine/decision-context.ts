/**
 * A decision's brief as the panel shows it (checklist, narrative, files), built the same way for showing it
 * (GET /decisions/:id) and for checking an approval against its warnings (POST /decisions/:id/resolve).
 */
import { storedFacts } from './stored-facts';
import { currentDetail } from './waiting-message';
import { concise } from './concise';
import { engine, productionPorts } from './adapters';
import { query, queryOne } from '../db';
import { taskContext } from './context';
import { loadCrossChecks, loadCaseRecord } from './crosscheck-run';
import { outboundChecklistFor } from './outbound-rules';
import { clientCopy, notOnFileClaims } from './client-copy';
import { previewProposal } from '../comms/preview';
import { partyOf, reviewSheet, sheetKindOf, type ReviewSheet } from './review-sheet';
import type { DecisionState, EngineEvent, Flag, MatterState } from './types';

export type DecisionMatterRow = { matter_ref: string; property_address: string; shadow_mode: boolean | null; buyer_names: string[] | null; seller_names: string[] | null; purchase_price: string | null; lender: string | null; counterparty_solicitor: string | null; counterparty_agent: string | null; exchange_target_date: string | null; completion_target_date: string | null };

export async function loadDecisionContext(tenantId: string, matterId: string, eventId: string, sourceDocumentId: string, pre?: { events?: EngineEvent[]; matter?: DecisionMatterRow | null }): Promise<{ context: (ReturnType<typeof taskContext> & { sheet?: ReviewSheet & { /** Each point is settled here; else it is only shown (a senior's escalation, a review already done). */ settles: boolean } }) | null; state: MatterState; events: EngineEvent[]; matter: DecisionMatterRow | null }> {
  const svc = engine();
  const [events, matter] = await Promise.all([
    pre?.events ?? svc.listEvents(tenantId, matterId),
    pre?.matter !== undefined ? pre.matter : queryOne<DecisionMatterRow>(`select matter_ref, property_address, shadow_mode, buyer_names, seller_names, purchase_price::text, lender, counterparty_solicitor, counterparty_agent, exchange_target_date::text, completion_target_date::text from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]).catch(() => null),
  ]);
  const [pageRow, factRows] = await Promise.all([
    queryOne<{ pages: string; read: string; with_facts: string; unreadable: string; unattested: string; text_chars: string }>(`select count(*)::text as pages, count(*) filter (where verdict <> 'unattested')::text as read, count(*) filter (where verdict = 'facts')::text as with_facts, count(*) filter (where verdict = 'unreadable')::text as unreadable, count(*) filter (where verdict = 'unattested')::text as unattested, coalesce(sum(text_chars), 0)::text as text_chars from document_page where tenant_id = $1 and document_id = $2`, [tenantId, sourceDocumentId]).catch(() => null),
    query<{ key: string; value: string; verified: boolean; note: string | null }>(`select key, value, verified, note from document_fact where tenant_id = $1 and document_id = $2 order by verified, key`, [tenantId, sourceDocumentId]).catch(() => []),
  ]);
  const review = pageRow && Number(pageRow.pages) > 0 ? { pages: Number(pageRow.pages), read: Number(pageRow.read), withFacts: Number(pageRow.with_facts), unreadable: Number(pageRow.unreadable), unattested: Number(pageRow.unattested), complete: Number(pageRow.unattested) === 0, facts: factRows.length, verified: factRows.filter((f) => f.verified).length, textLayer: Number(pageRow.text_chars) > 20, unverified: factRows.filter((f) => !f.verified).map((f) => ({ key: f.key, value: f.value, note: f.note })) } : null;
  const crosschecks = await loadCrossChecks(tenantId, matterId);
  const state = await svc.getState(tenantId, matterId);
  const live = state.decisions[eventId];
  // Proof of funds: the statements as read, so the brief can point at the salary lines and the gift arriving.
  const statementFacts = live?.kind === 'proof_of_funds'
    ? (await Promise.all((state.proofOfFunds.statements ?? []).filter((st) => st.readable).map(async (st) => { const doc = await productionPorts().documents.get(tenantId, st.documentId).catch(() => null); const f = storedFacts(doc?.extractedFacts) as { transactions?: unknown[]; salaryCredits?: unknown[] } | null; return f && Array.isArray(f.transactions) ? { documentId: st.documentId, fileName: doc?.fileName ?? st.fileName, facts: f as never } : null; }))).filter((x): x is NonNullable<typeof x> => !!x)
    : [];
  const context: Awaited<ReturnType<typeof loadDecisionContext>>['context'] = live
    ? taskContext({ state, events, target: { kind: 'decision', decision: live }, review, statementFacts, crosschecks, matter: { matterRef: matter?.matter_ref ?? null, propertyAddress: matter?.property_address ?? null, buyerNames: matter?.buyer_names, sellerNames: matter?.seller_names, purchasePrice: matter?.purchase_price, lender: matter?.lender, counterpartySolicitor: matter?.counterparty_solicitor, counterpartyAgent: matter?.counterparty_agent, exchangeTargetDate: matter?.exchange_target_date, completionTargetDate: matter?.completion_target_date } })
    : null;
  // Outbound: the report on title and every proposed message or document are run through their file's rules
  // (outbound-rules.ts). A broken rule is a warning the approver answers; each rule passed shows with its evidence.
  if (context && live && (live.kind === 'report_on_title' || live.kind === 'proposal')) {
    try {
      let content: string | null = null;
      let message: { subject: string; body: string } | null = null;
      if (live.kind === 'report_on_title') {
        const doc = await svc.getDocument(tenantId, matterId, sourceDocumentId).catch(() => null);
        const draft = ((doc?.extractedFacts as { content?: string } | null)?.content) ?? null;
        // The rules judge what the client will get (the clean copy); each claim the draft could not find on the file is
        // a warning of its own, answered or corrected in the Client Copy before Approve.
        content = draft ? clientCopy(draft) : null;
        if (draft) context.checklist.push(...notOnFileClaims(draft).map((c) => ({ text: c.line, status: 'flag' as const, evidence: [{ text: c.sentence, documentId: sourceDocumentId, quote: c.claim, warn: true }] })));
      } else {
        const pr = Object.values(state.proposals).find((x) => x.eventId === eventId) ?? null;
        const pv = pr ? await previewProposal(tenantId, matterId, pr.action, currentDetail(state, new Date(), pr)).catch(() => null) : null;
        if (pv && pv.kind !== 'action') message = { subject: pv.subject, body: pv.body };
      }
      if (content || message) {
        const [reg, record] = await Promise.all([productionPorts().documents.loadRegister?.(tenantId, matterId).catch(() => null) ?? null, loadCaseRecord(tenantId, matterId).catch(() => null)]);
        const signer = live.kind === 'report_on_title' ? (await queryOne<{ name: string | null }>(`select coalesce(u.display_name, u.email) as name from matter m left join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.id = $1 and m.tenant_id = $2`, [matterId, tenantId]).catch(() => null))?.name ?? null : undefined;
        const out = outboundChecklistFor(live, state, { content, message, signer, register: reg?.facts ?? [], record: record ? { matterRef: record.matterRef ?? null, propertyAddress: record.propertyAddress ?? null, purchasePricePennies: record.purchasePricePennies ?? null, buyerNames: record.buyerNames ?? [], sellerNames: record.sellerNames ?? [], lender: record.lender ?? null } : null });
        context.checklist.push(...out.flags.map((f) => ({ text: f.text, status: 'flag' as const, evidence: f.evidence.map((e) => ({ ...e, warn: true })) })));
        context.passed.push(...out.passed);
      }
    } catch (err) {
      console.warn('[decision-context] outbound rules could not run', (err as Error).message);
    }
  }
  // A warning another task on the case answers carries that task as its action (send the donor their ID check), so it is
  // done from the warning itself.
  if (context) {
    const pending = Object.values(state.proposals).filter((p) => p.status === 'pending');
    for (const it of context.checklist) {
      if (it.status !== 'flag' || it.action) continue;
      const hay = [it.text, ...it.evidence.map((e) => e.text)].join(' ');
      for (const pr of pending) {
        const det = (pr.detail ?? {}) as Record<string, unknown>;
        const who = typeof det.label === 'string' ? det.label.replace(/\s*\(.*\)\s*$/, '').trim() : '';
        if (det.kind === 'id_check_request' && who && hay.includes(who) && /ID|AML|identity/i.test(hay)) { it.action = { label: `Send ${who} The ID Check`, decisionEventId: pr.eventId }; break; }
      }
    }
  }
  // Each point the reading raised from this document is a warning on its review, answered here (approving closes it with
  // that answer: machine.ts resolveEvents). Not a task of its own while the review is open (work.ts issueInHand).
  if (context && sourceDocumentId) {
    const d = state.decisions[eventId];
    if (d?.status === 'pending') {
      const have = new Set(context.checklist.map((c) => c.text.toLowerCase()));
      for (const i of Object.values(state.issues)) {
        if ((i.status !== 'open' && i.status !== 'negotiating') || i.sourceDocumentId !== sourceDocumentId) continue;
        const title = i.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '').trim();
        if (have.has(title.toLowerCase())) continue;
        context.checklist.push({ text: title, status: 'flag', evidence: i.detail ? [{ text: i.detail.split('\n')[0].slice(0, 240), documentId: sourceDocumentId, warn: true }] : [] });
      }
    }
  }
  // Every warning titled by what is wrong in a few words, its particulars under it, no register or condition codes.
  if (context) context.checklist = concise(context.checklist);
  if (context && live) {
    // An escalation shows the review it came from.
    const origin = live.kind === 'escalation' ? state.decisions[live.origin?.decisionEventId ?? ''] ?? null : null;
    const sheet = await sheetFor(tenantId, state, events, origin ?? live, matter, statementFacts as never);
    // Every file the screen can open, by its own name.
    (context as { fileNames?: Record<string, string> }).fileNames = Object.fromEntries((await query<{ id: string; file_name: string | null }>(`select id, file_name from document where tenant_id = $1 and matter_id = $2`, [tenantId, matterId]).catch(() => [])).filter((r) => r.file_name).map((r) => [r.id, r.file_name!]));
    if (sheet) context.sheet = { ...sheet, settles: !origin && live.status === 'pending' };
  }
  return { context, state, events, matter };
}

/** The review sheet for a decision: what its document was read as, the flags it was raised with, and the case's own record. */
async function sheetFor(tenantId: string, state: MatterState, events: EngineEvent[], d: DecisionState, matter: DecisionMatterRow | null, statementFacts: NonNullable<Parameters<typeof reviewSheet>[0]['statementFacts']>): Promise<ReviewSheet | null> {
  const doc = await productionPorts().documents.get(tenantId, d.sourceDocumentId).catch(() => null);
  const { kind } = sheetKindOf(d);
  const raised = (events.find((e) => e.id === d.eventId)?.payload ?? {}) as { flags?: Flag[]; facts?: unknown };
  const party = kind === 'id_check' ? partyOf(state, d) : null;
  // One document can answer several letters: the reading that counts is the one recorded on this letter.
  const replied = kind === 'enquiry' ? [...events].reverse().map((e) => (e.type === 'enquiry_reply_received' && (e.payload as { enquiryId?: string }).enquiryId === sheetKindOf(d).subject ? (e.payload as { facts?: unknown }).facts : null)).find(Boolean) ?? null : null;
  const stored = storedFacts(doc?.extractedFacts, kind === 'search' ? `search:${sheetKindOf(d).subject}` : undefined);
  const facts = replied ?? (kind === 'id_check' ? raised.facts ?? [...events].reverse().map((e) => (/^id_check_(extracted|cleared|flagged)$/.test(e.type) && ((e.payload as { party?: string | null }).party ?? null) === party ? (e.payload as { facts?: unknown }).facts : null)).find(Boolean) ?? stored : stored);
  const read = (facts as { flags?: Flag[] } | null)?.flags;
  const flags = [...(raised.flags ?? []), ...(Array.isArray(read) ? read : [])];
  const seen = new Set<string>();
  const answers = Object.values(state.proofOfFunds.queries ?? {}).flatMap((q) => q.answerEvidenceDocumentIds);
  const names = kind === 'proof_of_funds' ? Object.fromEntries((await Promise.all([...new Set(answers)].map(async (id) => [id, (await productionPorts().documents.get(tenantId, id).catch(() => null))?.fileName ?? null] as const))).filter((x): x is [string, string] => !!x[1])) : {};
  // The enquiry as it was sent, for reference beside its reply.
  const q = kind === 'enquiry' ? state.enquiries[sheetKindOf(d).subject] : null;
  const start = q?.subject.replace(/\s+/g, ' ').trim().slice(0, 60) ?? '';
  const sentEmail = start ? await queryOne<{ address: string | null; subject: string | null; body: string; at: string }>(`select address, subject, body, created_at::text as at from client_message where tenant_id = $1 and matter_id = $2 and upper(direction) = 'OUT' and position($3 in regexp_replace(body, '\\s+', ' ', 'g')) > 0 order by created_at desc limit 1`, [tenantId, state.matterId, start]).catch(() => null) : null;
  return reviewSheet({
    sentEmail: sentEmail ? { to: sentEmail.address, at: sentEmail.at, subject: sentEmail.subject, body: sentEmail.body } : null,
    s: state, d, facts, flags: flags.filter((f) => { const k = `${f.code}|${f.description}`; if (seen.has(k)) return false; seen.add(k); return true; }), statementFacts, fileNames: names,
    matter: { propertyAddress: matter?.property_address, buyerNames: matter?.buyer_names, sellerNames: matter?.seller_names, purchasePrice: matter?.purchase_price, lender: matter?.lender, completionTargetDate: matter?.completion_target_date, exchangeTargetDate: matter?.exchange_target_date },
  });
}
