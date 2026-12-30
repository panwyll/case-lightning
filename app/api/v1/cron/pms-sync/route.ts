import { NextRequest } from 'next/server';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { runAsAutomation } from '@/lib/server/db';
import { connectedPmsFirms, runPmsSync } from '@/lib/server/integrations/pms/adapters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * The Clio and Actionstep sync for every connected firm: matters changed since the last run, every open case's new
 * documents, and write-back. Protected by CRON_SECRET like the other crons. One firm's failure never stops the rest.
 */
export async function GET(req: NextRequest) {
  try {
    assertFeature('db');
    const secret = process.env.CRON_SECRET;
    const given = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? req.nextUrl.searchParams.get('secret');
    if (!secret || given !== secret) return fail(Object.assign(new Error('Unauthorized.'), { status: 401 }));
    const results: Record<string, unknown> = {};
    for (const { tenantId, system } of await connectedPmsFirms()) {
      try {
        results[`${tenantId}:${system}`] = await runAsAutomation(() => runPmsSync(tenantId, system));
      } catch (err) {
        results[`${tenantId}:${system}`] = { error: (err as Error).message };
      }
    }
    return ok({ results });
  } catch (error) {
    return fail(error);
  }
}
