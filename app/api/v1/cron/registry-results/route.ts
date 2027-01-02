import { NextRequest } from 'next/server';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { collectRegistryResults } from '@/lib/server/integrations/hmlr-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Searches and official copies ordered from a case and not answered at once (hmlr-orders.ts). Every ten minutes; protected by CRON_SECRET. */
export async function GET(req: NextRequest) {
  try {
    assertFeature('db');
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
      return fail(Object.assign(new Error('Unauthorized'), { status: 401 }));
    }
    return ok(await collectRegistryResults());
  } catch (error) {
    return fail(error);
  }
}
