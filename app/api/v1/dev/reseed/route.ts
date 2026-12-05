import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { localOnly } from '@/lib/server/local-demo';
import { resetDemo } from '@/lib/server/demo-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 800;

/** The top bar's Reseed (demo only): every case back to its known state. */
export async function POST() {
  try {
    if (!localOnly()) return fail(Object.assign(new Error('Not found.'), { status: 404 }));
    await requireUser();
    return ok(await resetDemo());
  } catch (error) {
    return fail(error);
  }
}
