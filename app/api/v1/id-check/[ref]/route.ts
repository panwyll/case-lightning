import { ok, fail } from '@/lib/server/http';
import { completeDemoIdCheck } from '@/lib/server/demo-id-check';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The client finished the demo's identity check (app/id-check). Not there on any other server. */
export async function POST(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    return ok(await completeDemoIdCheck((await params).ref));
  } catch (error) {
    return fail(error);
  }
}
