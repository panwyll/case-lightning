import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { assertCanSend } from '@/lib/server/comms/can-send';
import { personAction } from '@/lib/server/engine/person-action';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { assertEntitled } from '@/lib/server/plan';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The letter a date on the case calls for (docs/spec/decisions.md), sent as the person wrote it; its task is done with it. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    await assertEntitled(user.tenantId);
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const body = z.object({ subject: z.string().min(1).max(300), body: z.string().min(1).max(20_000) }).parse(await req.json());
    const svc = engine();
    const d = await svc.eventStore.findDecision(user.tenantId, eventId);
    if (!d) return fail(Object.assign(new Error('Decision not found.'), { status: 404 }));
    await assertMatterAccess(user, d.matterId);
    const draft = await svc.escalationLetter(user.tenantId, d.matterId, eventId);
    if (draft) await assertCanSend(user.tenantId, d.matterId, draft.to);
    const res = await personAction({ tenantId: user.tenantId, matterId: d.matterId, userId: user.userId, title: `Send Letter: ${body.subject}` }, (work) => after(work), () => svc.sendEscalationLetter(user.tenantId, d.matterId, eventId, { actor: user.userId, ...body }));
    await writeAudit({ tenantId: user.tenantId, matterId: d.matterId, actorUserId: user.userId, actionType: 'ENGINE_DECISION_RESOLVED', actionStatus: 'SUCCESS', payload: { decisionEventId: eventId, kind: d.kind, option: 'approve', wrote: true } });
    return ok({ events: res.events });
  } catch (error) {
    return fail(error);
  }
}
