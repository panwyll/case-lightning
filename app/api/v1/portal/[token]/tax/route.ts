import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { queryOne, runAsSystem } from '@/lib/server/db';
import { engine } from '@/lib/server/engine/adapters';
import { EXTERNAL } from '@/lib/server/engine/types';
import { clientSdltFacts } from '@/lib/server/engine/sdlt-facts';
import type { MatterState } from '@/lib/server/engine/types';
import { openPortal, portalAccess, portalCookieName } from '@/lib/server/client-portal';
import { devHarness, DEV_MATTER, DEV_TENANT } from '@/lib/server/dev-harness';
import { saveTaxIdentity } from '@/lib/server/case-papers-facts';
import { identityProblem } from '@/lib/tax-questions';
import { isDevPortal } from '@/lib/server/dev-portal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(['sdlt', 'cgt']), answers: z.record(z.string(), z.boolean()),
  identity: z.object({ name: z.string().max(120), niNumber: z.string().max(20), born: z.string().max(10) }).partial().nullish() });
const CGT_KEYS = ['mainResidenceThroughout', 'ukResident'];

/** The client's own answers to the tax questions (sdlt-facts.ts): recorded on the case as theirs, so the firm's task clears. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const body = Body.parse(await req.json());
    const who = body.kind === 'sdlt' ? body.identity ?? {} : {}, wrong = identityProblem(who);
    if (wrong) throw Object.assign(new Error(wrong), { status: 400 });
    const command = (s: MatterState, address: string | null) => (body.kind === 'sdlt'
      ? { type: 'record_sdlt_facts', actor: EXTERNAL, ...clientSdltFacts(s, body.answers, address) }
      : { type: 'record_cgt_facts', actor: EXTERNAL, ...Object.fromEntries(CGT_KEYS.map((k) => [k, !!body.answers[k]])) }) as never;
    if (isDevPortal(token)) {
      const h = await devHarness();
      await h.svc.run(DEV_TENANT, DEV_MATTER, command(await h.svc.getState(DEV_TENANT, DEV_MATTER), null));
      return ok({ saved: true });
    }
    const row = await openPortal(token);
    if (!row) throw Object.assign(new Error('This link no longer works.'), { status: 410 });
    if (!portalAccess(row.id, (await cookies()).get(portalCookieName(row.id))?.value)) throw Object.assign(new Error('Enter the code first.'), { status: 401 });
    await runAsSystem(async () => {
      if (who.niNumber?.trim()) await saveTaxIdentity(row.tenant_id, row.id, { name: who.name!.trim(), niNumber: who.niNumber.replace(/\s/g, '').toUpperCase(), born: who.born! });
      const m = await queryOne<{ property_address: string | null }>(`select property_address from matter where tenant_id = $1 and id = $2`, [row.tenant_id, row.matter_id]);
      await engine().run(row.tenant_id, row.matter_id, command(await engine().getState(row.tenant_id, row.matter_id), m?.property_address ?? null));
    });
    return ok({ saved: true });
  } catch (error) {
    return fail(error);
  }
}
