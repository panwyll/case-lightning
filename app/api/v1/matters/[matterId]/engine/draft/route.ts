import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { engine } from '@/lib/server/engine/adapters';
import { contributionsFrom } from '@/lib/server/engine/proof-of-funds';
import { LETTER_STEPS } from '@/lib/server/engine/letters';
import { CASE_PAPERS } from '@/lib/server/engine/case-papers';
import { profileOf } from '@/lib/server/engine/transactions';
import { cannotSend } from '@/lib/server/comms/can-send';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What a document drawn up on screen starts from: the declaration of trust, or the completion statement line by line. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId } = z.object({ matterId: z.string().uuid() }).parse(await params);
    await assertMatterAccess(user, matterId);
    const kind = z.enum(['trust_deed', 'statement', 'letter', 'paper']).parse(req.nextUrl.searchParams.get('kind'));
    const svc = engine();
    if (kind === 'letter') {
      const step = z.enum(LETTER_STEPS).parse(req.nextUrl.searchParams.get('step'));
      const { draft, people, state } = await svc.letterFor(user.tenantId, matterId, step);
      const other = profileOf(state.transactionType).side === 'seller' ? "The buyer's solicitor" : "The seller's solicitor";
      const toLabel = draft.to === 'lender' ? people.lender ?? 'The lender' : draft.to === 'managing_agent' ? people.managingAgent ?? 'The managing agent' : people.otherSolicitor ?? other;
      return ok({ ...draft, toLabel, cannot: await cannotSend(user.tenantId, matterId, draft.to, { byEmail: true }) });
    }
    if (kind === 'paper') {
      const paper = z.enum(CASE_PAPERS).parse(req.nextUrl.searchParams.get('paper'));
      const { draft } = await svc.casePaper(user.tenantId, matterId, paper);
      const s = await svc.getState(user.tenantId, matterId);
      return ok({ ...draft, madeAs: s.papers?.[paper]?.documentId ?? null, cannot: paper === 'final_bill' ? await cannotSend(user.tenantId, matterId, 'client', { template: 'final_bill' }) : null });
    }
    if (kind === 'statement') {
      const { built, side } = await svc.completionStatement(user.tenantId, matterId);
      return ok({ side, lines: built.lines, toConfirm: built.toConfirm });
    }
    const s = await svc.getState(user.tenantId, matterId);
    const facts = await svc.trustDeedFacts(user.tenantId, matterId, s);
    const names = s.partyNames ?? [];
    const funds = s.proofOfFunds.facts ? contributionsFrom(s.proofOfFunds.facts as never, names) : null;
    return ok({ facts, contributions: s.coOwnership?.contributions ?? funds ?? names.map((party) => ({ party, pennies: null })), from: s.coOwnership ? 'recorded' : funds ? 'proof_of_funds' : null });
  } catch (error) {
    return fail(error);
  }
}
