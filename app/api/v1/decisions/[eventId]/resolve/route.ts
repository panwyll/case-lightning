import { assertEntitled } from '@/lib/server/plan';
import { NextRequest, after } from 'next/server';
import { personAction } from '@/lib/server/engine/person-action';
import { OPTION_DONE, taskTitle } from '@/lib/server/engine/action-title';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';
import { stageBlockers } from '@/lib/server/engine/machine';
import { pendingDecisions } from '@/lib/server/engine/types';
import { requireDeciderFor, resolveSchema } from '@/lib/server/engine/http';
import { decisionTask } from '@/lib/server/engine/work';
import { optionFor, settle, sheetKindOf, unsettled } from '@/lib/server/engine/review-sheet';
import { writeAudit } from '@/lib/server/audit';
import { queryOne } from '@/lib/server/db';
import { canAccessMatter } from '@/lib/server/access';
import { loadDecisionContext } from '@/lib/server/engine/decision-context';
import { assertCanSend, assertSendReady, recipientOf } from '@/lib/server/comms/can-send';
import { warningsApply, unanswered, noteWithAnswers } from '@/lib/server/engine/warnings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Resolve a pending decision. 400 without a reason for a non-approve action; 409 if it is no longer pending or the matter/sub-flow is in shadow. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    // A suspended firm (unpaid past its grace) can read its cases but not act on them.
    await assertEntitled(user.tenantId);
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const input = resolveSchema.parse(await req.json());
    const svc = engine();
    const d = await svc.eventStore.findDecision(user.tenantId, eventId);
    if (!d) return fail(Object.assign(new Error('Decision not found.'), { status: 404 }));
    await assertMatterAccess(user, d.matterId);
    // An assistant may send what the engine drafted to move the file along; judgement and money stay with a conveyancer.
    const before = await svc.getState(user.tenantId, d.matterId);
    const task = before.decisions[eventId] ? decisionTask(before, before.decisions[eventId]) : null;
    if (user.role === 'ASSISTANT') requireDeciderFor(user, task?.kind ?? null);
    const act = { tenantId: user.tenantId, matterId: d.matterId, userId: user.userId };
    // An escalation goes to a colleague who can open this case.
    if (input.option === 'escalate' && input.escalateTo) {
      const to = await queryOne<{ id: string; role: string }>(`select id, role from app_user where tenant_id = $1 and id = $2`, [user.tenantId, input.escalateTo]);
      if (!to || !(await canAccessMatter({ ...user, userId: to.id, role: to.role as never, caseAccess: undefined, mailboxAccess: undefined } as never, d.matterId))) return fail(Object.assign(new Error('That person cannot open this case. Choose someone who can.'), { status: 400 }));
    }
    // How the source was read, for the log only: nothing waits on it.
    const engagement = input.engagement ?? { scrolledSource: false, dwellMs: 0 };
    // A review settled point by point: checked against the sheet as it stands now, then done as each point says.
    if (input.points) {
      const { context, state } = await loadDecisionContext(user.tenantId, d.matterId, eventId, d.sourceDocumentId);
      const sheet = context?.sheet;
      if (!sheet?.settles) return fail(Object.assign(new Error('This task is not settled point by point.'), { status: 400 }));
      const missing = unsettled(sheet, input.points);
      if (missing) return fail(Object.assign(new Error(missing), { status: 400 }));
      const points = settle(sheet, input.points);
      const settled = await personAction({ ...act, title: taskTitle(before, eventId) }, (work) => after(work), () => svc.settleReview(user.tenantId, d.matterId, eventId, user.userId, points, engagement));
      await writeAudit({ tenantId: user.tenantId, matterId: d.matterId, actorUserId: user.userId, actionType: 'ENGINE_DECISION_RESOLVED', actionStatus: 'SUCCESS', payload: { decisionEventId: eventId, kind: d.kind, option: optionFor(sheetKindOf(state.decisions[eventId]).kind, points), moves: points.map((p) => p.move), engagement } }).catch(() => {});
      return ok({ events: settled.events, stage: settled.state.stage, blockers: stageBlockers(settled.state), pendingDecisions: pendingDecisions(settled.state) });
    }
    // Approving a review with warnings: each flagged line needs the person's answer, saved with the decision.
    let note = input.note ?? null;
    if (input.option === 'approve' && warningsApply(d.kind)) {
      const { context } = await loadDecisionContext(user.tenantId, d.matterId, eventId, d.sourceDocumentId);
      const checklist = context?.checklist ?? [];
      const missing = unanswered(checklist, input.warnings);
      if (missing.length) return fail(Object.assign(new Error(`Say why each warning is fine before approving, or choose another option. Not answered: ${missing.join('; ')}`), { status: 400 }));
      note = noteWithAnswers(note, checklist, input.warnings);
    }
    // Approving a message that cannot go is refused now, with why: the row never says Sent for it.
    const pr = d.kind === 'proposal' && input.option === 'approve' && !input.edited?.to ? before.proposals[eventId] : null;
    if (pr) await assertCanSend(user.tenantId, d.matterId, recipientOf(pr.action, (pr.detail ?? {}) as Record<string, unknown>));
    if (pr) await assertSendReady(user.tenantId, d.matterId, { decision: eventId });
    // Answer once the decision is recorded; what it sets off (drafting, sending) runs after the response.
    const result = await personAction({ ...act, title: `${taskTitle(before, eventId)}${OPTION_DONE[input.option] && !(d.kind === 'proposal' && input.option === 'approve') ? `: ${OPTION_DONE[input.option]}` : ''}` }, (work) => after(work), () => svc.resolveDecision(user.tenantId, d.matterId, eventId, user.userId, input.option, note, input.verification ?? null, engagement, input.selection ?? null, input.edited ?? null, input.escalateTo ?? null));
    await writeAudit({ tenantId: user.tenantId, matterId: d.matterId, actorUserId: user.userId, actionType: 'ENGINE_DECISION_RESOLVED', actionStatus: 'SUCCESS', payload: { decisionEventId: eventId, kind: d.kind, option: input.option, hasNote: !!note, warnings: input.warnings?.length ?? 0, verificationMethod: input.verification?.method ?? null, engagement, selection: input.selection ?? null } }).catch(() => {});
    return ok({ events: result.events, stage: result.state.stage, blockers: stageBlockers(result.state), pendingDecisions: pendingDecisions(result.state) });
  } catch (error) {
    return fail(error);
  }
}
