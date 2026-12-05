import { NextRequest } from 'next/server';
import { assertFeature } from '@/lib/server/config';
import { ok, fail } from '@/lib/server/http';
import { sendDueSummaries } from '@/lib/server/comms/staff-whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * The firm summary on WhatsApp for the admins who asked for it (lib/server/comms/staff-whatsapp.ts): daily on working
 * days, weekly on Mondays, once a day each. Vercel Cron at 08:00 and 07:00 UTC (8am in winter and in summer); the
 * second run finds them already sent. Protected by CRON_SECRET like the other cron routes.
 */
export async function GET(req: NextRequest) {
  try {
    assertFeature('db');
    const secret = process.env.CRON_SECRET;
    if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
      return fail(Object.assign(new Error('Unauthorized'), { status: 401 }));
    }
    // Only at 8am London time, whichever of the two runs that is.
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/London' }).format(new Date()));
    if (hour !== 8 && !(secret && req.nextUrl.searchParams.get('now') === '1')) return ok({ due: 0, sent: 0, skipped: `not 8am in London (${hour}:00)` });
    return ok(await sendDueSummaries());
  } catch (error) {
    return fail(error);
  }
}
