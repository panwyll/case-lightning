import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { query, queryOne } from '@/lib/server/db';
import { localOnly } from '@/lib/server/local-demo';
import { normaliseE164 } from '@/lib/server/comms/whatsapp';
import { receiveInbound, whatsappFor } from '@/lib/server/comms/whatsapp-firm';
import { sendStaffAlert, sendSummaryNow } from '@/lib/server/comms/staff-whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type As = 'client' | 'fee_earner' | 'management';
type Msg = { id: string; direction: 'IN' | 'OUT'; body: string; template: string | null; status: string; at: string; subject?: string | null; buttons?: Array<{ id: string; title: string }> };

/**
 * Demo servers only: the demo phone (/dev/whatsapp). Choose who is holding it (a case's client, its fee earner, or the
 * firm's management) and the case; that person is made ready for WhatsApp as they would be live (a number, the client's
 * agreement to updates, a fee earner's proved number with alerts on, management's daily heads-up). A message typed on
 * the phone arrives as Meta would deliver it (receiveInbound), so what CONVEYi does with it is what it does live. Nothing
 * is sent anywhere (lib/server/dev-whatsapp.ts). Numbers are from Ofcom's range kept for drama: 07700 900000 to 900999.
 */
const asOf = (v: string | null): As => (v === 'fee_earner' || v === 'management' ? v : 'client');

/** A demo mobile no one else in the firm has: clients from 07700 900001, the firm's people from 07700 900501. */
async function freeNumber(tenantId: string, staff: boolean): Promise<string> {
  const used = new Set([
    ...(await query<{ phone: string }>(`select phone from matter_contact where tenant_id = $1 and phone is not null`, [tenantId])).map((r) => normaliseE164(r.phone)),
    ...(await query<{ phone: string }>(`select whatsapp_phone as phone from app_user where tenant_id = $1 and whatsapp_phone is not null`, [tenantId])).map((r) => normaliseE164(r.phone)),
  ]);
  for (let n = staff ? 501 : 1; n < (staff ? 1000 : 500); n++) {
    const p = `447700900${String(n).padStart(3, '0')}`;
    if (!used.has(p)) return p;
  }
  throw Object.assign(new Error('Every demo number is in use.'), { status: 409 });
}

/** Who holds the phone, made ready. A client whose number is also on another open case gets one of their own here. */
async function holder(tenantId: string, userId: string, as: As, matterId: string | null) {
  if (as === 'client') {
    if (!matterId) throw Object.assign(new Error('Choose a case.'), { status: 400 });
    const c = await queryOne<{ id: string; name: string | null; phone: string | null; opt_in: boolean }>(
      `select id, name, phone, coalesce(whatsapp_opt_in, false) as opt_in from matter_contact where tenant_id = $1 and matter_id = $2 and role = 'CLIENT' order by created_at limit 1`, [tenantId, matterId]
    );
    if (!c) throw Object.assign(new Error('This case has no client on it.'), { status: 400 });
    let phone = c.phone ? normaliseE164(c.phone) : null;
    if (phone) {
      const shared = await queryOne<{ n: number }>(
        `select count(distinct c.matter_id)::int as n from matter_contact c join matter m on m.id = c.matter_id
          where c.tenant_id = $1 and c.phone is not null and regexp_replace(c.phone, '\\D', '', 'g') in ($2, '0' || substr($2, 3)) and coalesce(m.status, 'OPEN') not in ('MERGED', 'CLOSED')`,
        [tenantId, phone]
      );
      if ((shared?.n ?? 0) > 1) phone = null;
    }
    if (!phone) phone = await freeNumber(tenantId, false);
    await query(`update matter_contact set phone = $2, whatsapp_opt_in = true where id = $1`, [c.id, phone]);
    return { phone, name: c.name ?? 'The client', userId: null as string | null, setUp: ['Updates On WhatsApp'] };
  }
  const u = as === 'management'
    ? await queryOne<{ id: string; display_name: string | null; email: string; whatsapp_phone: string | null }>(
        `select id, display_name, email, whatsapp_phone from app_user where tenant_id = $1 and role = 'ADMIN' and access_removed_at is null order by (id = $2) desc, created_at limit 1`, [tenantId, userId])
    : await queryOne<{ id: string; display_name: string | null; email: string; whatsapp_phone: string | null }>(
        `select u.id, u.display_name, u.email, u.whatsapp_phone from matter m join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.tenant_id = $1 and m.id = $2`, [tenantId, matterId]);
  if (!u) throw Object.assign(new Error(as === 'management' ? 'The firm has no admin.' : 'Choose a case.'), { status: 400 });
  const phone = u.whatsapp_phone ? normaliseE164(u.whatsapp_phone) : await freeNumber(tenantId, true);
  await query(
    `update app_user set whatsapp_phone = $2, whatsapp_confirmed_at = coalesce(whatsapp_confirmed_at, now()), whatsapp_confirm_code = null, whatsapp_alerts = true,
            whatsapp_summary = case when $3 then (case when whatsapp_summary = 'off' then 'daily' else whatsapp_summary end) else whatsapp_summary end where id = $1`,
    [u.id, phone, as === 'management']
  );
  // Drafts to approve with buttons (migration 151): on for the demo's people.
  await query(`update app_user set whatsapp_drafts = true where id = $1`, [u.id]).catch(() => {});
  return { phone, name: u.display_name ?? u.email, userId: u.id as string | null, setUp: as === 'management' ? ['Daily Heads-Up', 'Urgent Alerts', 'Drafts To Approve'] : ['Urgent Alerts On Their Cases', 'Drafts To Approve'] };
}

async function thread(tenantId: string, phone: string, clientOf: string | null): Promise<Msg[]> {
  const rows = await query<{ id: string; direction: 'IN' | 'OUT'; body: string; template: string | null; status: string; at: Date }>(
    `select id, direction, body, template, status, created_at as at from client_message
      where tenant_id = $1 and channel = 'whatsapp' and regexp_replace(coalesce(address, ''), '\\D', '', 'g') = $2 and status not in ('HELD', 'UNDONE')
      order by created_at asc, direction desc limit 300`,
    [tenantId, phone]
  );
  // A draft to approve carries its buttons (staff-approvals.ts), as the phone shows them.
  const { draftButtons } = await import('@/lib/server/comms/staff-approvals');
  const wa: Msg[] = rows.map((m) => ({ ...m, at: m.at.toISOString(), ...(m.template?.startsWith('staff_draft:') ? { buttons: draftButtons(m.template.slice('staff_draft:'.length)) } : {}) }));
  if (!clientOf) return wa;
  // A client's phone also carries every email to or from them: whatever reaches them by email reaches them here.
  // The 'there is an update' template is left out: here the message itself shows.
  const { clientEmailsAsChat } = await import('@/lib/server/dev-email-threads');
  const emails: Msg[] = (await clientEmailsAsChat(tenantId, clientOf)).map((e) => ({ id: e.id, direction: e.direction, body: e.body, subject: e.subject, template: null, status: 'SENT', at: e.at }));
  return [...wa.filter((m) => m.template !== 'conveyi_case_update'), ...emails].sort((a, b) => a.at.localeCompare(b.at)).slice(-300);
}

export async function GET(req: NextRequest) {
  try {
    if (!localOnly()) return new NextResponse('Not found.', { status: 404 });
    const user = await requireUser();
    const p = req.nextUrl.searchParams;
    const wa = await whatsappFor(user.tenantId);
    const firm = await queryOne<{ name: string }>(`select name from tenant where id = $1`, [user.tenantId]);
    const cases = await query<{ id: string; ref: string; address: string | null; client: string | null; handler: string | null }>(
      `select m.id, m.matter_ref as ref, m.property_address as address,
              (select c.name from matter_contact c where c.matter_id = m.id and c.role = 'CLIENT' order by c.created_at limit 1) as client,
              coalesce(u.display_name, u.email) as handler
         from matter m left join app_user u on u.id = coalesce(m.assigned_to, m.created_by)
        where m.tenant_id = $1 and coalesce(m.status, 'OPEN') = 'OPEN' and coalesce(m.sandbox, false) = false
        order by m.matter_ref limit 300`,
      [user.tenantId]
    );
    const base = { connected: !!wa, firm: (firm?.name ?? 'The firm').replace(/\s*\(Demo\)$/, ''), firmNumber: wa?.connection?.displayPhone ?? null, cases };
    if (!p.get('as')) return ok(base);
    const as = asOf(p.get('as'));
    const matterId = p.get('matter') ? z.string().uuid().parse(p.get('matter')) : null;
    const who = await holder(user.tenantId, user.userId, as, matterId);
    return ok({ ...base, holder: { as, ...who }, thread: await thread(user.tenantId, who.phone, as === 'client' ? matterId : null) });
  } catch (error) {
    return fail(error);
  }
}

const body = z.union([
  z.object({ phone: z.string().min(6).max(30), text: z.string().min(1).max(2000), name: z.string().max(120).nullish() }),
  z.object({ phone: z.string().min(6).max(30), action: z.literal('summary') }),
  z.object({ phone: z.string().min(6).max(30), action: z.literal('alert'), matter: z.string().uuid() }),
  z.object({ phone: z.string().min(6).max(30), action: z.literal('drafts'), matter: z.string().uuid() }),
  z.object({ phone: z.string().min(6).max(30), button: z.object({ id: z.string().max(256), title: z.string().max(20) }) }),
]);

/** What became of a message typed on the phone, in a few words for whoever is watching the demo. */
async function what(tenantId: string, phone: string, outcome: string, since: Date): Promise<string> {
  if (outcome === 'staff') return 'One of the firm\'s own people: it opened their 24 hours, and anything held for them went.';
  if (outcome === 'waiting') return 'From a number on no case (or on more than one): it waits on the WhatsApp page for a person to file.';
  if (outcome === 'duplicate') return 'Already had that one.';
  const answered = await queryOne<{ n: number }>(
    `select count(*)::int as n from client_message where tenant_id = $1 and channel = 'whatsapp' and direction = 'OUT' and regexp_replace(coalesce(address, ''), '\\D', '', 'g') = $2 and created_at >= $3`,
    [tenantId, phone, since]
  );
  return (answered?.n ?? 0) > 0
    ? 'Filed to the case, and answered at once from what the client\'s portal already shows.'
    : 'Filed to the case and given to the fee earner as a task, with a reply drafted for them to approve.';
}

export async function POST(req: NextRequest) {
  try {
    if (!localOnly()) return new NextResponse('Not found.', { status: 404 });
    const user = await requireUser();
    const b = body.parse(await req.json());
    const wa = await whatsappFor(user.tenantId);
    if (!wa) throw Object.assign(new Error('WhatsApp is not connected for this firm. Reseed the demo.'), { status: 400 });
    const phone = normaliseE164(b.phone);
    if ('action' in b) {
      const who = await queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and whatsapp_phone = $2`, [user.tenantId, phone]);
      if (!who) throw Object.assign(new Error('That is not one of the firm\'s people.'), { status: 400 });
      if (b.action === 'drafts') {
        // The drafts already waiting on the case, as a new one would arrive (its buttons need their 24 hours open).
        await query(`insert into whatsapp_window (tenant_id, phone, last_inbound_at) values ($1,$2,now()) on conflict (tenant_id, phone) do update set last_inbound_at = now()`, [user.tenantId, phone]);
        const { offerWaitingDrafts } = await import('@/lib/server/comms/staff-approvals');
        const n = await offerWaitingDrafts(user.tenantId, b.matter, who.id);
        return ok({ note: n ? `${n === 1 ? 'The draft' : `${n} drafts`} waiting on the case went, each with Send, Don't Send and Later.` : 'No standard drafts waiting on this case (or they went already).' });
      }
      if (b.action === 'summary') {
        await sendSummaryNow(user.tenantId, who.id);
        return ok({ note: 'The heads-up went, as it does each working morning.' });
      }
      // An alert on the case, from what the case shows now: its most urgent reason, else what is waiting on the fee earner.
      const m = await queryOne<{ ref: string; address: string | null; state: { decisions?: Record<string, { status?: string; title?: string; kind?: string }> } | null }>(
        `select m.matter_ref as ref, m.property_address as address, s.state from matter m left join matter_engine_state s on s.matter_id = m.id where m.tenant_id = $1 and m.id = $2`, [user.tenantId, b.matter]
      );
      if (!m) throw Object.assign(new Error('That case is not here.'), { status: 404 });
      const { caseHealth } = await import('@/lib/server/engine/health');
      const reason = m.state ? caseHealth(m.state as never).reasons.find((r) => r.band === 'critical') ?? caseHealth(m.state as never).reasons[0] : null;
      const pending = Object.values(m.state?.decisions ?? {}).find((d) => d.status === 'pending');
      const headline = reason ? `the case is ${reason.band === 'critical' ? 'Critical' : 'at risk'}: ${reason.headline.replace(/\.$/, '')}` : pending ? `waiting on you: ${(pending.title ?? pending.kind ?? 'a task').replace(/\.$/, '')}` : 'a task is waiting on you';
      const caseLabel = [m.ref, m.address?.split(',')[0]].filter(Boolean).join(', ');
      const r = await sendStaffAlert(user.tenantId, who.id, { key: `demo:${crypto.randomUUID()}`, caseLabel, headline, matterId: b.matter });
      return ok({ note: r === 'sent' ? 'The alert went, as it would the moment the case turned urgent.' : `Not sent (${r}).` });
    }
    if ('button' in b) {
      // A tap on a button, as Meta delivers it: the button's id and title. Shown on the phone as their reply.
      await query(`insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,null,'IN','whatsapp',$2,null,null,$3,null,'RECEIVED')`, [user.tenantId, phone, b.button.title]).catch(() => {});
      const outcome = await receiveInbound(user.tenantId, {
        from: phone, messageId: `dev-in-${crypto.randomUUID()}`, text: b.button.title, timestamp: String(Math.floor(Date.now() / 1000)),
        profileName: null, toPhoneNumberId: wa.connection?.phoneNumberId ?? null, media: null, buttonId: b.button.id,
      }, wa.client);
      return ok({ outcome, note: b.button.id.startsWith('cv:ap:') ? 'Approved as them: it went, as from the Tasks list.' : b.button.id.startsWith('cv:rj:') ? 'Not sent, as them, with the reason saying it was decided on WhatsApp.' : 'Left on their Tasks.' });
    }
    const since = new Date(Date.now() - 1000);
    // As Meta delivers it: the same path a real message takes, awaited so the phone shows the answer when it returns.
    const outcome = await receiveInbound(user.tenantId, {
      from: phone, messageId: `dev-in-${crypto.randomUUID()}`, text: b.text, timestamp: String(Math.floor(Date.now() / 1000)),
      profileName: b.name ?? null, toPhoneNumberId: wa.connection?.phoneNumberId ?? null, media: null,
    }, wa.client);
    // The firm's own people's messages are never filed as correspondence; the demo phone still shows what they typed.
    if (outcome === 'staff') await query(`insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status, created_at) values ($1,null,'IN','whatsapp',$2,null,null,$3,null,'RECEIVED',$4)`, [user.tenantId, phone, b.text, since]).catch(() => {});
    return ok({ outcome, note: await what(user.tenantId, phone, outcome, since) });
  } catch (error) {
    return fail(error);
  }
}
