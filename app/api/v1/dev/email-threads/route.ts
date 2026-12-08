import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { queryOne } from '@/lib/server/db';
import { localOnly } from '@/lib/server/local-demo';
import { threadList, threadMessages, waThreadList, waThreadMessages } from '@/lib/server/dev-email-threads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Demo servers only: the Emails sidebar. With no question, every case's conversation (the latest first). With
 * ?matter=<id> (or none, for emails on no case), that conversation. With ?decision=<id>, which case a decision page is on.
 */
export async function GET(req: NextRequest) {
  try {
    if (!localOnly()) return fail(Object.assign(new Error('Not found.'), { status: 404 }));
    const user = await requireUser();
    const p = req.nextUrl.searchParams;
    const decision = p.get('decision');
    if (decision) {
      const id = z.string().min(1).max(200).parse(decision);
      const row = await queryOne<{ matter_id: string }>(`select matter_id from matter_engine_state where tenant_id = $1 and state->'decisions' ? $2 limit 1`, [user.tenantId, id]).catch(() => null);
      return ok({ matterId: row?.matter_id ?? null });
    }
    const matter = p.get('matter');
    // The client's WhatsApp (?channel=whatsapp): their messages, and every email to or from them, as their phone has it.
    if (p.get('channel') === 'whatsapp') {
      if (matter) return ok({ messages: matter === 'none' ? [] : await waThreadMessages(user.tenantId, z.string().uuid().parse(matter)) });
      return ok({ threads: await waThreadList(user.tenantId) });
    }
    if (matter) {
      const matterId = matter === 'none' ? null : z.string().uuid().parse(matter);
      return ok({ messages: await threadMessages(user.tenantId, matterId) });
    }
    return ok({ threads: await threadList(user.tenantId) });
  } catch (error) {
    return fail(error);
  }
}
