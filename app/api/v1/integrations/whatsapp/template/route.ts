import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { submitUpdateTemplate } from '@/lib/server/comms/whatsapp-firm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Submit the update template to Meta for approval, or read where it stands. */
export async function POST() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    if (user.role !== 'ADMIN') throw Object.assign(new Error('Only an admin submits the template.'), { status: 403 });
    return ok({ templateStatus: await submitUpdateTemplate(user.tenantId) });
  } catch (error) {
    return fail(error);
  }
}
