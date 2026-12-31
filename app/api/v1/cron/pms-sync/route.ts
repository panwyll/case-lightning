import { NextRequest } from 'next/server';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { runAsAutomation } from '@/lib/server/db';
import { PMS_SYNC_BUDGET_MS, connectedPmsFirms, runPmsSync } from '@/lib/server/integrations/pms/adapters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Firms at once. Each has its own rate limit there, so they do not slow each other; our database pool is the limit. */
const AT_ONCE = 5;
/** Start no firm with less than this left, and stop well inside maxDuration. */
const RUN_MS = 240_000;
const LEAST_MS = 20_000;

/**
 * The Clio and Actionstep sync for every connected firm: matters changed since the last run, new documents on every open
 * case, and write-back. Protected by CRON_SECRET like the other crons. One firm's failure never stops the rest. Several
 * firms at a time, the longest-waiting first; a firm not reached, or not finished, goes on at the next run.
 */
export async function GET(req: NextRequest) {
  try {
    assertFeature('db');
    const secret = process.env.CRON_SECRET;
    const given = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? req.nextUrl.searchParams.get('secret');
    if (!secret || given !== secret) return fail(Object.assign(new Error('Unauthorized.'), { status: 401 }));
    const end = Date.now() + RUN_MS;
    const results: Record<string, unknown> = {};
    const waiting = await connectedPmsFirms();
    const worker = async () => {
      while (waiting.length && end - Date.now() > LEAST_MS) {
        const { tenantId, system } = waiting.shift()!;
        try {
          results[`${tenantId}:${system}`] = (await runAsAutomation(() => runPmsSync(tenantId, system, { budgetMs: Math.min(PMS_SYNC_BUDGET_MS, end - Date.now()) }))) ?? { skipped: 'already running' };
        } catch (err) {
          results[`${tenantId}:${system}`] = { error: (err as Error).message };
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    return ok({ results, notReached: waiting.length });
  } catch (error) {
    return fail(error);
  }
}
