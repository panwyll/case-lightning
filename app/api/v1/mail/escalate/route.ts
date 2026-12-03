import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { query, queryOne } from '@/lib/server/db';
import { assertMatterAccess } from '@/lib/server/guard';
import { resolveMailbox } from '@/lib/server/access';
import { resolveConversation } from '@/lib/server/mail/queue';
import { fraudSigns } from '@/lib/server/mail/fraud';
import { engine } from '@/lib/server/engine/adapters';
import { writeAudit } from '@/lib/server/audit';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ messageId: z.string().min(1).max(500), matterId: z.string().uuid(), mailboxUserId: z.string().uuid().nullish() });

/**
 * Escalate To Fee Earner: an email that may be a fraud attempt goes to the fee earner on the case it names, as an
 * issue on their Tasks list ("Someone not on the file wrote in", High), and leaves the filing queue. It is not filed:
 * nothing in it is read into the case, so no bank details or instructions from it are recorded or acted on.
 */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const input = schema.parse(await req.json());
    await assertMatterAccess(user, input.matterId);
    const owner = await resolveMailbox(user, input.mailboxUserId);
    const row = await queryOne<{ graph_conversation_id: string | null; subject: string | null; from_name: string | null; from_address: string | null; body_preview: string | null; received_at: Date | null; sender: { verdict?: string; warnings?: string[] } | null }>(
      `select graph_conversation_id, subject, from_name, from_address, body_preview, received_at, sender from email_queue
        where tenant_id = $1 and mailbox_user_id = $2 and graph_message_id = $3 order by created_at desc limit 1`,
      [user.tenantId, owner.userId, input.messageId]
    );
    if (!row) throw Object.assign(new Error('That email is no longer waiting to be filed.'), { status: 404 });
    const matter = await queryOne<{ matter_ref: string | null; handler: string | null }>(
      `select m.matter_ref, u.display_name as handler from matter m left join app_user u on u.id = m.assigned_to where m.id = $1 and m.tenant_id = $2`,
      [input.matterId, user.tenantId]
    );

    const who = row.from_name && row.from_address ? `${row.from_name} <${row.from_address}>` : row.from_address ?? row.from_name ?? 'an unknown sender';
    const signs = fraudSigns(row);
    const detail = [
      `Escalated from the Email page by ${user.displayName ?? user.email} as a possible fraud attempt. It has not been filed: nothing in it has been recorded or acted on.`,
      `From: ${who}`,
      `Subject: ${row.subject ?? '(no subject)'}`,
      row.received_at ? `Received: ${new Date(row.received_at).toISOString().slice(0, 16).replace('T', ' ')}` : null,
      ...signs.map((s) => `• ${s}`),
      '',
      (row.body_preview ?? '').slice(0, 1500),
      '',
      'Do not reply to it or use any details in it. Check with the client on the number already on file.',
    ].filter((x) => x !== null).join('\n');
    await engine().run(user.tenantId, input.matterId, { type: 'raise_issue', actor: user.userId, kind: 'unknown_correspondent', title: `Possible fraud: email from ${who}`.slice(0, 160), detail, gate: 'none', severity: 'critical', resolveBy: new Date().toISOString().slice(0, 10) });

    const conversationId = row.graph_conversation_id ?? input.messageId;
    await query(
      `insert into email_not_filed (tenant_id, graph_conversation_id, subject, dismissed_by, reason) values ($1,$2,$3,$4,$5) on conflict (tenant_id, graph_conversation_id) do nothing`,
      [user.tenantId, conversationId, row.subject, user.userId, `possible fraud: escalated to ${matter?.matter_ref ?? 'the case'}`]
    );
    await resolveConversation(user.tenantId, conversationId, 'SET_ASIDE').catch(() => {});
    await writeAudit({ tenantId: user.tenantId, matterId: input.matterId, actorUserId: user.userId, actionType: 'EMAIL_ESCALATED', actionStatus: 'SUCCESS', payload: { messageId: input.messageId, signs } }).catch(() => {});
    return ok({ escalated: true, matterRef: matter?.matter_ref ?? null, handler: matter?.handler ?? null });
  } catch (error) {
    return fail(error);
  }
}
