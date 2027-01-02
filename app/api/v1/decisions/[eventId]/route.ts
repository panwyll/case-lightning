import { currentDetail } from '@/lib/server/engine/waiting-message';
import { effectText, effectChanges, noteTaskTitle, nothingToActTitle, acknowledgementTitle, replyTitle } from '@/lib/server/engine/notes';
import { getPolicy } from '@/lib/server/policy';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { isJeopardy } from '@/lib/server/engine/health';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';
import { query, queryOne } from '@/lib/server/db';
import { SUBFLOW_OF_KIND, openPofQueries, type DecisionKind, type NoteAction, type Payloads } from '@/lib/server/engine/types';
import { matterWork } from '@/lib/server/engine/work';
import { escalationTarget } from '@/lib/server/engine/escalation';
import { ISSUE_KIND_SPEC } from '@/lib/server/engine/issues';
import { loadDecisionContext, type DecisionMatterRow } from '@/lib/server/engine/decision-context';
import { offeredOptions } from '@/lib/server/engine/rules';
import { previewProposal } from '@/lib/server/comms/preview';
import { clientOverview } from '@/lib/server/engine/client-overview';
import { clientCopy } from '@/lib/server/engine/client-copy';

type MatterRow = DecisionMatterRow;

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One decision for the panel (addendum 3 §3): the decision itself, the resolving event
 * (option, reason, engagement, who, when) when it has been resolved, the names behind
 * the ids, and — for a RESOLVED decision — the source for read-only display. A pending
 * decision's source comes from POST ./open-source, which logs the opening.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const svc = engine();
    const d = await svc.eventStore.findDecision(user.tenantId, eventId);
    if (!d) return fail(Object.assign(new Error('Decision not found.'), { status: 404 }));
    await assertMatterAccess(user, d.matterId);
    const [events, subflows, matter] = await Promise.all([
      svc.listEvents(user.tenantId, d.matterId),
      svc.levels(user.tenantId),
      queryOne<MatterRow>(`select matter_ref, property_address, shadow_mode, buyer_names, seller_names, purchase_price::text, lender, counterparty_solicitor, counterparty_agent, exchange_target_date::text, completion_target_date::text from matter where id = $1 and tenant_id = $2`, [d.matterId, user.tenantId]).catch(() => null),
    ]);
    const raised = events.find((e) => e.id === eventId) ?? null;
    const resolving = events.find((e) => e.type !== 'decision_source_opened' && (e.payload as { decisionEventId?: string }).decisionEventId === eventId) ?? null;
    const escalation = events.find((e) => e.type === 'escalation_raised' && (e.payload as { origin?: { decisionEventId?: string } }).origin?.decisionEventId === eventId) ?? null;
    const opens = events.filter((e) => e.type === 'decision_source_opened' && (e.payload as { decisionEventId?: string }).decisionEventId === eventId).map((e) => ({ by: e.actor, at: e.createdAt, documentId: (e.payload as { documentId: string }).documentId }));
    const ids = Array.from(new Set([d.resolvedBy, resolving?.actor, ...opens.map((o) => o.by)].filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x))));
    const people = ids.length ? await query<{ id: string; name: string }>(`select id, coalesce(display_name, email) as name from app_user where tenant_id = $1 and id = any($2::uuid[])`, [user.tenantId, ids]).catch(() => []) : [];
    const shadowed = null;
    let source: { id: string; fileName: string | null; webUrl: string | null; docType: string | null; content: string | null; rawUrl: string | null; draftCheck?: unknown } | null = null;
    if (d.status !== 'pending') {
      const doc = await svc.getDocument(user.tenantId, d.matterId, d.sourceDocumentId);
      if (doc) {
        const blob = await queryOne<{ ok: boolean; draft_check: unknown }>(`select (exists (select 1 from document_blob b where b.document_id = d.id) or d.leap_document_id is not null) as ok, d.draft_check from document d where d.id = $1`, [doc.id]).catch(() => null);
        source = { id: doc.id, fileName: doc.fileName, webUrl: doc.webUrl, docType: doc.docType, content: (doc.extractedFacts as { content?: string } | null)?.content ?? null, rawUrl: blob?.ok ? `/api/v1/documents/${doc.id}/raw` : null, draftCheck: blob?.draft_check ?? null };
      }
    }
    // A note's decision is a list of lines, not one verdict: the panel needs each
    // proposal, the words it came from, and what it would do (docs/intake.md).
    let noteActions = null as null | Record<string, unknown>;
    if (d.kind === 'note_actions' && raised?.type === 'note_extracted') {
      const p = raised.payload as Payloads['note_extracted'];
      const state = await svc.getState(user.tenantId, d.matterId);
      const note = state.notes[p.noteId] ?? null;
      const applied = resolving?.type === 'note_actions_applied' ? (resolving.payload as Payloads['note_actions_applied']) : null;
      noteActions = {
        title: note?.kind === 'email' && (note.messages?.length || note.reply) ? replyTitle(note.from, note.actions) : noteTaskTitle(p.actions) ?? (note?.kind === 'email' ? (note.acknowledgement ? acknowledgementTitle(note.from, note.text) : nothingToActTitle(note.from)) : null),
        messages: note?.messages ?? (note?.reply ? [{ id: 'reply', to: 'client', purposes: [], subject: note.reply.subject, body: note.reply.body, drafter: note.reply.drafter, on: true }] : []),
        messagesSent: applied?.messages ?? (applied?.reply ? [{ id: 'reply', to: 'client', subject: applied.reply.subject, body: applied.reply.body }] : null),
        noteId: p.noteId,
        noteKind: note?.kind ?? 'typed',
        actions: p.actions.map((a: NoteAction) => ({
          id: a.id,
          kind: a.kind,
          summary: a.summary,
          quote: a.quote,
          confidence: a.confidence,
          command: a.command?.type ?? null,
          ...(() => {
            // A document the client asked for that is attached to the reply: that is what ticking it does.
            const c = a.command;
            const files = c?.type === 'send_file_copy' ? (note?.messages ?? []).filter((m) => m.to === 'client').flatMap((m) => m.attach ?? []).filter((x) => x.what === c.what).map((x) => x.fileName) : [];
            if (files.length) return { effect: `Attaches ${files.join(', ')} to the reply`, changes: [] as string[] };
            return { effect: a.command ? effectText(a.command, { withMessages: !!note?.messages?.length }) : null, changes: a.command ? effectChanges(a.command, { jeopardy: isJeopardy }) : [] };
          })(),
        })),
        applied: applied?.applied ?? null,
        skipped: applied?.skipped ?? null,
        refused: note?.refusedActions ?? [],
      };
    }
    const { context, state: stateForContext } = await loadDecisionContext(user.tenantId, d.matterId, eventId, d.sourceDocumentId, { events, matter });
    // A proposal is decided on what it would actually send or do: the exact message, form or order.
    let message = null as Awaited<ReturnType<typeof previewProposal>>;
    if (d.kind === 'proposal') {
      const pr = Object.values(stateForContext.proposals).find((x) => x.eventId === eventId) ?? null;
      if (pr) message = await previewProposal(user.tenantId, d.matterId, pr.action, currentDetail(stateForContext, new Date(), pr), { overview: clientOverview(stateForContext, new Date(), { reminderHours: await getPolicy(user.tenantId, 'clientReminderHours').catch(() => undefined) }).text }).catch(() => null);
    }
    // The client's copy of a document that goes (the report on title; the completion statement with its message): the
    // reviewer sees the marked-up draft as the source, and edits this, the words the client gets.
    let copy = null as null | { kind: 'report_on_title' | 'completion_statement'; text: string; edited: boolean };
    {
      const contentOf = async (id: string | null | undefined) => (id ? ((await svc.getDocument(user.tenantId, d.matterId, id).catch(() => null)) as { docType?: string | null; extractedFacts?: unknown } | null) : null);
      if (d.kind === 'report_on_title') {
        const rot = stateForContext.reportOnTitle;
        const doc = await contentOf(rot.draftId === d.subject ? rot.draftDocumentId : d.sourceDocumentId);
        const draft = (doc?.extractedFacts as { content?: string } | null)?.content ?? null;
        const approved = resolving?.type === 'report_on_title_approved' ? (resolving.payload as Payloads['report_on_title_approved']).clientCopy ?? null : null;
        if (draft) copy = { kind: 'report_on_title', text: approved ?? clientCopy(draft), edited: !!approved };
      } else if (d.kind === 'proposal') {
        const pr = Object.values(stateForContext.proposals).find((x) => x.eventId === eventId) ?? null;
        const det = (pr?.detail ?? {}) as { attachDocumentId?: string; clientCopy?: string | null };
        const approved = resolving?.type === 'action_approved' ? ((resolving.payload as { detail?: { clientCopy?: string | null } }).detail?.clientCopy ?? null) : null;
        const doc = await contentOf(det.attachDocumentId);
        const draft = doc?.docType === 'COMPLETION_STATEMENT' ? (doc.extractedFacts as { content?: string } | null)?.content ?? null : null;
        if (draft) copy = { kind: 'completion_statement', text: approved ?? det.clientCopy ?? clientCopy(draft), edited: !!(approved ?? det.clientCopy) };
      }
    }
    // A timer's escalation opens its work: the chase, the issue, the step, the letter (escalation.ts).
    const aim = d.status === 'pending' && stateForContext.decisions[eventId] ? escalationTarget(stateForContext, stateForContext.decisions[eventId], new Date()) : null;
    const target = aim?.type === 'letter' ? { type: 'letter' as const, ...(await svc.escalationLetter(user.tenantId, d.matterId, eventId)) } : aim?.type === 'dates' || aim?.type === 'review'
      // What is left, as the Tasks list and the waiting list name it.
      ? { ...aim, outstanding: [...new Set(matterWork(stateForContext, new Date()).items.filter((i) => i.ref.id !== eventId && i.kind !== 'escalation').map((i) => i.what.charAt(0).toUpperCase() + i.what.slice(1)))].slice(0, 12) } : aim;
    return ok({
      context,
      target,
      noteActions,
      message,
      clientCopy: copy,
      openQueries: d.kind === 'proof_of_funds' ? openPofQueries(stateForContext).length : 0,
      decision: { ...d, options: offeredOptions(d.kind, d.options), sourceOpenedByMe: d.openedBy.includes(user.userId) },
      matter: matter ? { matterRef: matter.matter_ref, propertyAddress: matter.property_address, shadowMode: !!matter.shadow_mode } : null,
      raised: raised ? { seq: raised.seq, type: raised.type, actor: raised.actor, createdAt: raised.createdAt, confidenceScore: raised.confidenceScore } : null,
      resolution: resolving
        ? { eventId: resolving.id, type: resolving.type, by: resolving.actor, at: resolving.createdAt, option: (resolving.payload as { option?: string }).option ?? d.resolution, note: (resolving.payload as { note?: string | null }).note ?? null, engagement: (resolving.payload as { engagement?: unknown }).engagement ?? null, verification: (resolving.payload as { method?: string; reference?: string | null }).method ? { method: (resolving.payload as { method: string }).method, reference: (resolving.payload as { reference?: string | null }).reference ?? null } : null }
        : null,
      escalation: escalation ? { eventId: escalation.id, at: escalation.createdAt } : null,
      opens,
      people: Object.fromEntries(people.map((p) => [p.id, p.name])),
      shadowed,
      source,
    });
  } catch (error) {
    return fail(error);
  }
}
