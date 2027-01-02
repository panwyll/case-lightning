import { NextRequest } from 'next/server';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { releaseNow } from '@/lib/server/comms/outbound-hold';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Emails and WhatsApp messages whose two minutes are up (lib/server/comms/outbound-hold.ts). Vercel Cron, every minute; protected by CRON_SECRET like the other cron routes. */
export async function GET(req: NextRequest) {
  try {
    assertFeature('db');
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
      return fail(Object.assign(new Error('Unauthorized'), { status: 401 }));
    }
    return ok(await releaseNow({ limit: 40 }).catch((err) => { if ((err as { code?: string }).code === '42P01') return { sent: 0, failed: 0 }; throw err; }));
  } catch (error) {
    return fail(error);
  }
}
