import { NextRequest, after } from 'next/server';
import { personAction } from '@/lib/server/engine/person-action';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { assertEntitled } from '@/lib/server/plan';
import { ok, fail } from '@/lib/server/http';
import { engine } from '@/lib/server/engine/adapters';
import { writeAudit } from '@/lib/server/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventId: string }> };

/**
 * "Ask The Client For More Information" on a review (docs/spec/decisions.md): GET drafts the email to the client for the
 * person to write into; POST sends it and resolves the review as asking for more.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const svc = engine();
    const d = await svc.eventStore.findDecision(user.tenantId, eventId);
    if (!d) return fail(Object.assign(new Error('Decision not found.'), { status: 404 }));
    await assertMatterAccess(user, d.matterId);
    const { commsDeps } = await import('@/lib/server/comms/adapters');
    const info = await commsDeps().contactInfo(user.tenantId, d.matterId);
    const deal = info.transaction === 'transfer' ? 'transfer of equity in' : `${info.transaction ?? 'purchase'} of`;
    const what = d.kind === 'id_check' ? 'your identity check' : 'your case';
    return ok({
      to: info.clientFirstName ? `${info.clientFirstName} (the client)` : 'The client',
      subject: `Your ${deal} ${info.propertyAddress}: ${d.kind === 'id_check' ? 'your identity check' : 'more information needed'}`,
      body: `Hello ${info.clientFirstName ?? 'there'},\n\nWe need more information to complete ${what}:\n\n• \n\nPlease reply to this email with it.`,
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    await assertEntitled(user.tenantId);
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const body = z.object({ subject: z.string().max(300), body: z.string().min(1).max(20_000), engagement: z.object({ scrolledSource: z.boolean(), dwellMs: z.number() }).nullish() }).parse(await req.json());
    const svc = engine();
    const d = await svc.eventStore.findDecision(user.tenantId, eventId);
    if (!d) return fail(Object.assign(new Error('Decision not found.'), { status: 404 }));
    await assertMatterAccess(user, d.matterId);
    const res = await personAction({ tenantId: user.tenantId, matterId: d.matterId, userId: user.userId, title: `Email Client: ${body.subject}` }, (work) => after(work), () => svc.askClientOnDecision(user.tenantId, d.matterId, eventId, { actor: user.userId, subject: body.subject, body: body.body, engagement: body.engagement ?? null }));
    await writeAudit({ tenantId: user.tenantId, matterId: d.matterId, actorUserId: user.userId, actionType: 'ENGINE_DECISION_RESOLVED', actionStatus: 'SUCCESS', payload: { decisionEventId: eventId, kind: d.kind, option: 'request_further', askedClient: true } }).catch(() => {});
    return ok({ events: res.events });
  } catch (error) {
    return fail(error);
  }
}
