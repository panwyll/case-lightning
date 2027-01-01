import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { runAsSystem } from '@/lib/server/db';
import { engine } from '@/lib/server/engine/adapters';
import { EXTERNAL } from '@/lib/server/engine/types';
import { openPortal, portalAccess, portalCookieName } from '@/lib/server/client-portal';
import { devHarness, DEV_MATTER, DEV_TENANT } from '@/lib/server/dev-harness';
import { isDevPortal } from '@/lib/server/dev-portal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ startNow: z.boolean() });

/** The client agrees our terms in their portal: recorded on the case as theirs, with whether they asked us to start at once. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { startNow } = Body.parse(await req.json());
    const command = { type: 'terms_agreed' as const, actor: EXTERNAL, how: 'portal' as const, startNow };
    if (isDevPortal(token)) {
      await (await devHarness()).svc.run(DEV_TENANT, DEV_MATTER, command);
      return ok({ saved: true });
    }
    const row = await openPortal(token);
    if (!row) throw Object.assign(new Error('This link no longer works.'), { status: 410 });
    if (!portalAccess(row.id, (await cookies()).get(portalCookieName(row.id))?.value)) throw Object.assign(new Error('Enter the code first.'), { status: 401 });
    await runAsSystem(() => engine().run(row.tenant_id, row.matter_id, command));
    return ok({ saved: true });
  } catch (error) {
    return fail(error);
  }
}
