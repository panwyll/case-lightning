import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { engine } from '@/lib/server/engine/adapters';
import { query, queryOne } from '@/lib/server/db';
import { getMessage } from '@/lib/server/graph';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const page = (title: string, words: string, status = 200) =>
  new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
      `<body style="font-family:system-ui,sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#0f172a;line-height:1.5"><h1 style="font-size:20px">${title}</h1><p>${words}</p><p><a href="javascript:window.close()" style="color:#5A27E0">Close This Tab</a></p></body>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } }
  );

/**
 * Open In Outlook (DecisionPanel): the tab opens here at the click, while the task is approved behind it. Once the email
 * has been made as a draft in the fee earner's Outlook (comms/send-how.ts), this sends the tab to it. The draft is the
 * case's latest email made since the click (?since=), found on the case's message record.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { eventId } = z.object({ eventId: z.string().uuid() }).parse(await params);
    const since = new Date(z.string().datetime().parse(req.nextUrl.searchParams.get('since')));
    const d = await engine().eventStore.findDecision(user.tenantId, eventId);
    if (!d) return page('Not Found', 'That task is not here.', 404);
    await assertMatterAccess(user, d.matterId);
    const owner = (await queryOne<{ id: string }>(`select coalesce(assigned_to, created_by) as id from matter where id = $1 and tenant_id = $2`, [d.matterId, user.tenantId]))?.id ?? user.userId;
    // The send runs just after the approval: wait for it, a little.
    for (let i = 0; i < 25; i++) {
      const rows = await query<{ provider_ref: string; status: string }>(
        `select provider_ref, status from client_message where tenant_id = $1 and matter_id = $2 and direction = 'OUT' and channel = 'email' and provider_ref is not null and created_at >= $3 order by created_at desc limit 3`,
        [user.tenantId, d.matterId, since]
      );
      for (const r of rows) {
        for (const who of [owner, user.userId]) {
          const m = await getMessage(who, r.provider_ref).catch(() => null);
          const link = (m as { webLink?: string | null } | null)?.webLink;
          if (link) return NextResponse.redirect(link);
          if (m) return page('Draft Ready In Outlook', 'The email is in Drafts in the fee earner\'s Outlook, with its attachments. Open it there to check it and send.');
        }
      }
      const failed = await queryOne<{ status: string }>(
        `select status from client_message where tenant_id = $1 and matter_id = $2 and direction = 'OUT' and status like 'FAILED%' and created_at >= $3 order by created_at desc limit 1`,
        [user.tenantId, d.matterId, since]
      );
      if (failed) return page('Not Made', `The draft could not be made: ${failed.status.replace(/^FAILED:\s*/, '')}`, 502);
      // The engine could not do it at all (a file it needs is not on the case): it says why on the case, as an issue.
      const st = await engine().getState(user.tenantId, d.matterId).catch(() => null);
      const issue = Object.values(st?.issues ?? {}).find((x) => x.status === 'open' && / unsuccessful$/.test(x.title) && Date.parse(x.raisedAt) >= since.getTime());
      if (issue) return page('Not Made', `${issue.title}. ${(issue.detail ?? '').replace(/[<>&]/g, '')}`, 502);
      await new Promise((r) => setTimeout(r, 1500));
    }
    return page('Still Working', 'The draft is still being made. It will be in Drafts in the fee earner\'s Outlook in a moment.');
  } catch (error) {
    return page('Not Opened', error instanceof Error ? error.message.replace(/[<>&]/g, '') : 'Something went wrong.', 400);
  }
}
