import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertEntitled } from '@/lib/server/plan';
import { assertMatterAccess } from '@/lib/server/guard';
import { requireWriter } from '@/lib/server/engine/http';
import { personAction } from '@/lib/server/engine/person-action';
import { draftRegistryOrder, placeRegistryOrder } from '@/lib/server/integrations/hmlr-orders';
import { writeAudit } from '@/lib/server/audit';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Params = z.object({ matterId: z.string().uuid() });
const str = (max: number) => z.string().max(max);
const Order = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('os1'), titleNumber: str(20), property: str(400), searchFrom: str(10), proprietor: str(400), applicant: str(400), priority: z.enum(['Purchase', 'Charge', 'Lease']) }),
  z.object({ kind: z.literal('k16'), names: z.array(z.object({ forenames: str(120), surname: str(120) })).min(1).max(6) }),
  z.object({ kind: z.literal('official_copies'), titleNumber: str(20), property: str(400), plan: z.boolean() }),
]);
const TITLE = { os1: 'Order Priority Search (OS1)', k16: 'Order Bankruptcy Search (K16)', official_copies: 'Order Official Copies' };

/** A Land Registry order as the case fills it in, and who will take it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId } = Params.parse(await params);
    await assertMatterAccess(user, matterId);
    return ok(await draftRegistryOrder(user.tenantId, matterId, z.enum(['os1', 'k16', 'official_copies']).parse(req.nextUrl.searchParams.get('kind')), user));
  } catch (error) {
    return fail(error);
  }
}

/** Place it: it costs the firm a fee, so it goes as soon as a person presses Order. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    await assertEntitled(user.tenantId);
    requireWriter(user);
    const { matterId } = Params.parse(await params);
    await assertMatterAccess(user, matterId);
    const body = z.object({ order: Order, contact: z.object({ name: str(100), phone: str(50) }) }).parse(await req.json());
    const r = await personAction({ tenantId: user.tenantId, matterId, userId: user.userId, title: TITLE[body.order.kind] }, (work) => after(work), () => placeRegistryOrder(user.tenantId, matterId, body.order, body.contact, user.userId));
    await writeAudit({ tenantId: user.tenantId, matterId, actorUserId: user.userId, actionType: 'REGISTRY_ORDER_PLACED', actionStatus: 'SUCCESS', payload: { kind: body.order.kind, outcome: r.outcome } }).catch(() => {});
    return ok({ outcome: r.outcome, events: r.events });
  } catch (error) {
    return fail(error);
  }
}
