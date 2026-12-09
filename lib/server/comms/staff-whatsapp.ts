/**
 * WhatsApp for the firm's own people (migration 147, docs/whatsapp.md "The firm's people").
 *
 *   Urgent alerts: a fee earner who turns them on hears on their mobile when one of their cases turns Critical (which
 *   takes in a payment hold on changed bank details), when an issue that holds exchange or completion is raised within
 *   a week of the date, and when an email is escalated to them as a possible fraud. Each once.
 *   The heads-up: an admin who turns it on gets the firm's position each working morning, or each Monday.
 *
 * Meta's 24 hours apply to staff as to clients. Inside them, the words go as they are. Outside, an alert goes as the
 * approved alert template (its words fit in one), and a heads-up as "your summary is ready", held and sent the moment
 * they reply, as a client's update is.
 */
import crypto from 'node:crypto';
import { query, queryOne, runAsSystem } from '../db';
import { config } from '../config';
import { normaliseE164 } from './whatsapp';
import { holdForReply, whatsappFor, windowOpen } from './whatsapp-firm';
import { caseHealth, type HealthBand } from '../engine/health';
import type { EngineEvent, MatterState } from '../engine/types';
import type { QueueRow } from '../engine/store';

export const STAFF_ALERT_TEMPLATE = {
  name: 'conveyi_staff_alert',
  language: 'en_GB',
  body: 'CONVEYi alert on {{1}}: {{2}}. Open CONVEYi to deal with it.',
  example: ['CL-2406, 9 Bramble Close', 'the case is Critical: changed bank details are waiting to be checked'],
};

export const SUMMARY_TEMPLATE = {
  name: 'conveyi_summary_ready',
  language: 'en_GB',
  body: 'Hello {{1}}, your {{2}} CONVEYi summary is ready. Reply to this message and we will send it to you here.',
  example: ['Pete', 'weekly'],
};

export type SummaryCadence = 'off' | 'daily' | 'weekly';

interface StaffRow { id: string; tenant_id: string; display_name: string | null; email: string; role: string; whatsapp_phone: string | null; whatsapp_alerts: boolean; whatsapp_summary: SummaryCadence; whatsapp_confirmed_at: Date | null; access_removed_at: Date | null }

/** Someone who may be sent anything: still has access, and has proved the number is theirs. */
const reachable = (u: StaffRow | null): u is StaffRow & { whatsapp_phone: string } => !!u && !u.access_removed_at && !!u.whatsapp_phone && !!u.whatsapp_confirmed_at;

const firstName = (u: Pick<StaffRow, 'display_name' | 'email'>) => (u.display_name?.trim().split(/\s+/)[0] || u.email.split('@')[0]);

/** Claim a key for a person: true the first time only, so nothing is said twice. Before migration 147: never. */
async function claim(tenantId: string, userId: string, key: string): Promise<boolean> {
  const r = await runAsSystem(() => queryOne<{ key: string }>(
    `insert into staff_whatsapp_sent (tenant_id, user_id, key) values ($1,$2,$3) on conflict do nothing returning key`, [tenantId, userId, key]
  )).catch(() => null);
  return !!r;
}

async function staff(tenantId: string, userId: string): Promise<StaffRow | null> {
  return runAsSystem(() => queryOne<StaffRow>(
    `select id, tenant_id, display_name, email, role, whatsapp_phone, whatsapp_alerts, whatsapp_summary, whatsapp_confirmed_at, access_removed_at from app_user where id = $1 and tenant_id = $2`, [userId, tenantId]
  )).catch(() => null);
}

async function logStaff(tenantId: string, phone: string, template: string | null, body: string, providerRef: string | null, status: string): Promise<void> {
  await runAsSystem(() => query(
    `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,null,'OUT','whatsapp',$2,$3,null,$4,$5,$6)`,
    [tenantId, phone, template, body, providerRef, status]
  )).catch(() => {});
}

/** level: critical (Critical cases, serious issues, dates at risk) or delayed (a case turning Blocked or Delayed). */
export interface StaffAlert { key: string; caseLabel: string; headline: string; matterId: string | null; level?: AlertLevel }
export type AlertLevel = 'critical' | 'delayed';
export type AlertScope = 'mine' | 'people' | 'all';

/** One alert to one person, once, if they have alerts on. What happened: sent, skipped (and why), or failed. */
export async function sendStaffAlert(tenantId: string, userId: string, alert: StaffAlert): Promise<'sent' | 'off' | 'duplicate' | 'no_whatsapp' | 'failed'> {
  const u = await staff(tenantId, userId);
  if (!reachable(u) || !u.whatsapp_alerts) return 'off';
  const wa = await whatsappFor(tenantId);
  if (!wa) return 'no_whatsapp';
  if (!(await claim(tenantId, userId, alert.key))) return 'duplicate';
  const phone = normaliseE164(u.whatsapp_phone);
  const link = alert.matterId ? `${config.appUrl}/conveyi/matters/${alert.matterId}` : `${config.appUrl}/conveyi/admin?tab=mywork`;
  const text = `CONVEYi alert on ${alert.caseLabel}: ${alert.headline}.\n\n${link}`;
  try {
    if (await windowOpen(tenantId, phone)) {
      const r = await wa.client.sendText(phone, text);
      await logStaff(tenantId, phone, 'staff_alert', text, r.messageId, 'SENT');
    } else {
      const r = await wa.client.sendTemplate(phone, STAFF_ALERT_TEMPLATE.name, [alert.caseLabel.slice(0, 200), alert.headline.slice(0, 400)], STAFF_ALERT_TEMPLATE.language);
      await logStaff(tenantId, phone, STAFF_ALERT_TEMPLATE.name, text, r.messageId, 'SENT');
    }
    return 'sent';
  } catch (err) {
    await logStaff(tenantId, phone, 'staff_alert', text, null, `FAILED: ${(err as Error).message}`);
    return 'failed';
  }
}

const caseLabelOf = (ref: string | null, address: string | null) => [ref, address?.split(',')[0]].filter(Boolean).join(', ') || 'a case';

/** Working days from today to a date (weekends skipped), negative once it has passed. */
export function workingDaysUntil(iso: string, now: Date): number {
  const target = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  if (target < d) return -1;
  let n = 0;
  while (d < target) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

/**
 * What a change to a case should tell its fee earner urgently (pure, for the tests): each Critical reason the case now
 * has, and an issue holding exchange or completion raised within five working days of that date.
 */
export function urgentAlerts(input: { matterId: string; matterRef: string | null; address: string | null; events: EngineEvent[]; state: MatterState; now: Date }): StaffAlert[] {
  const { matterId, state, now } = input;
  if (state.completion?.confirmedAt) return [];
  const caseLabel = caseLabelOf(input.matterRef, input.address);
  const out: StaffAlert[] = [];
  const health = caseHealth(state, now);
  for (const r of health.reasons) {
    const ref = r.ref ? `${r.ref.type}:${r.ref.id}` : '-';
    if (r.band === 'critical') out.push({ key: `critical:${matterId}:${r.code}:${ref}`, caseLabel, headline: `the case is Critical: ${r.headline.replace(/\.$/, '')}`, matterId, level: 'critical' });
    // For those who asked to hear about delays too: each reason a case is Blocked or Delayed, once.
    else if (r.band === 'blocked' || r.band === 'delayed') out.push({ key: `${r.band}:${matterId}:${r.code}:${ref}`, caseLabel, headline: `the case is ${r.band === 'blocked' ? 'Blocked' : 'Delayed'}: ${r.headline.replace(/\.$/, '')}`, matterId, level: 'delayed' });
  }
  const exchanged = !!state.exchange?.exchangedAt;
  const dates: Array<[string, string | null]> = exchanged
    ? [['completion', state.exchange?.completionDate ?? null]]
    : [['exchange', state.targetExchangeDate ?? null], ['completion', state.targetCompletionDate ?? null]];
  for (const e of input.events) {
    if (e.type !== 'issue_raised') continue;
    const p = e.payload as { issueId?: string; title?: string; gate?: string; severity?: string };
    // Raised as critical (a possible fraud escalated from the Email page, among others): told at once, whatever it holds.
    if (p.severity === 'critical') out.push({ key: `serious:${matterId}:${p.issueId ?? e.id}`, caseLabel, headline: (p.title ?? 'a critical issue was raised').replace(/\.$/, ''), matterId, level: 'critical' });
    if (!p.gate || p.gate === 'none') continue;
    const near = dates.find(([, d]) => d && (() => { const n = workingDaysUntil(d, now); return n >= 0 && n <= 5; })());
    if (!near) continue;
    out.push({ key: `at_risk:${matterId}:${p.issueId ?? e.id}`, caseLabel, headline: `${near[0]} is at risk: ${(p.title ?? 'an issue holding it was raised').replace(/\.$/, '')}`, matterId, level: 'critical' });
  }
  return out;
}

/** Everyone with alerts on who wants to hear about a case handled by this person, and at what level. */
async function alertRecipients(tenantId: string, handler: string): Promise<Array<{ id: string; role: string; email: string; level: AlertLevel }>> {
  const base = `tenant_id = $1 and whatsapp_alerts and whatsapp_phone is not null and whatsapp_confirmed_at is not null and access_removed_at is null`;
  return runAsSystem(() => query<{ id: string; role: string; email: string; level: AlertLevel }>(
    `select id, role, email, whatsapp_alert_level as level from app_user
      where ${base} and ((whatsapp_alert_scope in ('mine', 'people') and id = $2) or (whatsapp_alert_scope = 'people' and $2 = any(whatsapp_alert_people)) or (whatsapp_alert_scope = 'all' and role = 'ADMIN'))`,
    [tenantId, handler]
  )).catch(() => runAsSystem(() => query<{ id: string; role: string; email: string; level: AlertLevel }>(
    `select id, role, email, 'critical' as level from app_user where ${base} and id = $2`, [tenantId, handler]
  )).catch(() => []));
}

/** After a case changes (the engine's follow-on work): tell whoever asked to hear anything urgent. Never throws. */
export async function alertOnCaseChange(input: { tenantId: string; matterId: string; events: EngineEvent[]; state: MatterState }): Promise<void> {
  try {
    const m = await runAsSystem(() => queryOne<{ matter_ref: string | null; property_address: string | null; handler: string | null; sandbox: boolean | null }>(
      `select matter_ref, property_address, coalesce(assigned_to, created_by) as handler, sandbox from matter where id = $1 and tenant_id = $2`, [input.matterId, input.tenantId]
    ));
    if (!m?.handler || m.sandbox) return;
    // Who hears about this case (migration 152): the handler if they want their own cases, anyone who chose the handler,
    // and admins who want every case. Before 152: the handler alone, Critical only.
    const who = await alertRecipients(input.tenantId, m.handler);
    if (!who.length) return;
    const alerts = urgentAlerts({ matterId: input.matterId, matterRef: m.matter_ref, address: m.property_address, events: input.events, state: input.state, now: new Date() });
    if (!alerts.length) return;
    const { canAccessMatter } = await import('../access');
    for (const r of who) {
      // Never about a case they cannot open (a colleague chosen whose case is outside their access).
      if (r.id !== m.handler && r.role !== 'ADMIN' && !(await runAsSystem(() => canAccessMatter({ userId: r.id, tenantId: input.tenantId, role: r.role as never, email: r.email, displayName: null }, input.matterId)).catch(() => false))) continue;
      for (const a of alerts) if ((a.level ?? 'critical') === 'critical' || r.level === 'delayed') await sendStaffAlert(input.tenantId, r.id, a);
    }
  } catch (err) {
    console.warn('[staff-whatsapp] alert check failed', (err as Error).message);
  }
}

// ───────────────────────────── the heads-up ─────────────────────────────

const BAND_ORDER: HealthBand[] = ['critical', 'blocked', 'delayed', 'attention', 'normal'];

/** The firm's position in a few lines (pure, for the tests). */
export function composeSummary(input: { firstName: string; cadence: 'daily' | 'weekly'; rows: Array<Pick<QueueRow, 'matterRef' | 'propertyAddress' | 'health' | 'completedAt' | 'openedAt' | 'targetCompletionDate' | 'targetExchangeDate'> & { endedAt?: string | null }>; now: Date }): string {
  const { rows, now } = input;
  const since = new Date(now.getTime() - (input.cadence === 'weekly' ? 7 : 1) * 86_400_000).toISOString();
  // Live: not completed, not abandoned or closed.
  const live = rows.filter((r) => !r.completedAt && !r.endedAt);
  const count = (b: HealthBand) => live.filter((r) => r.health.band === b).length;
  const worst = [...live].filter((r) => r.health.band === 'critical' || r.health.band === 'blocked' || r.health.band === 'delayed')
    .sort((a, b) => BAND_ORDER.indexOf(a.health.band) - BAND_ORDER.indexOf(b.health.band)).slice(0, 5);
  const completed = rows.filter((r) => r.completedAt && r.completedAt >= since).length;
  const opened = rows.filter((r) => r.openedAt && r.openedAt >= since).length;
  const period = input.cadence === 'weekly' ? 'this past week' : 'since yesterday';
  const lines = [
    `Good morning ${input.firstName}. Your ${input.cadence} CONVEYi summary:`,
    `${live.length} live ${live.length === 1 ? 'case' : 'cases'}: ${count('critical')} Critical, ${count('blocked')} Blocked, ${count('delayed')} Delayed, ${count('attention')} need attention.`,
    `${period.charAt(0).toUpperCase()}${period.slice(1)}: ${completed} completed, ${opened} new ${opened === 1 ? 'instruction' : 'instructions'}.`,
  ];
  if (worst.length) lines.push(`Most at risk:\n${worst.map((r) => `• ${caseLabelOf(r.matterRef, r.propertyAddress)}: ${r.health.headline ?? r.health.band}`).join('\n')}`);
  else lines.push('Nothing is Critical, Blocked or Delayed.');
  lines.push(`${config.appUrl}/conveyi/matters`);
  return lines.join('\n\n');
}

/** Whether a cadence is due on this (UK) morning: daily on working days, weekly on Mondays. */
export function summaryDue(cadence: SummaryCadence, now: Date): boolean {
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/London' }).format(now);
  if (cadence === 'daily') return !['Sat', 'Sun'].includes(day);
  if (cadence === 'weekly') return day === 'Mon';
  return false;
}

/** Send one person their summary now (the morning run, or the demo phone's Send Summary Now). */
async function sendSummary(u: StaffRow, cadence: 'daily' | 'weekly', now: Date): Promise<void> {
  const wa = await whatsappFor(u.tenant_id);
  if (!wa) throw new Error('WhatsApp is not connected.');
  const { engine } = await import('../engine/adapters');
  const rows = (await runAsSystem(() => engine().eventStore.listQueue(u.tenant_id, { includeShadow: true, includeFinished: true, limit: 500 }))).filter((r) => !r.sandbox);
  const text = composeSummary({ firstName: firstName(u), cadence, rows, now });
  const phone = normaliseE164(u.whatsapp_phone!);
  if (await windowOpen(u.tenant_id, phone)) {
    const r = await wa.client.sendText(phone, text);
    await logStaff(u.tenant_id, phone, 'staff_summary', text, r.messageId, 'SENT');
  } else {
    await holdForReply(u.tenant_id, null, phone, text, SUMMARY_TEMPLATE.name);
    const r = await wa.client.sendTemplate(phone, SUMMARY_TEMPLATE.name, [firstName(u), cadence], SUMMARY_TEMPLATE.language);
    const said = SUMMARY_TEMPLATE.body.replace('{{1}}', firstName(u)).replace('{{2}}', cadence);
    await logStaff(u.tenant_id, phone, SUMMARY_TEMPLATE.name, said, r.messageId, 'SENT (the summary goes when they reply)');
  }
}

/** The morning run (cron): each person whose heads-up is due gets it, once a day. */
export async function sendDueSummaries(now: Date = new Date()): Promise<{ due: number; sent: number }> {
  const people = await runAsSystem(() => query<StaffRow>(
    `select id, tenant_id, display_name, email, role, whatsapp_phone, whatsapp_alerts, whatsapp_summary, whatsapp_confirmed_at, access_removed_at from app_user
      where whatsapp_summary in ('daily', 'weekly') and whatsapp_phone is not null and whatsapp_confirmed_at is not null and access_removed_at is null and role = 'ADMIN'`
  )).catch(() => []);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
  let due = 0, sent = 0;
  for (const u of people) {
    if (!summaryDue(u.whatsapp_summary, now)) continue;
    due++;
    try {
      if (!(await whatsappFor(u.tenant_id)) || !(await claim(u.tenant_id, u.id, `summary:${today}`))) continue;
      await sendSummary(u, u.whatsapp_summary as 'daily' | 'weekly', now);
      sent++;
    } catch (err) {
      console.warn('[staff-whatsapp] summary not sent', u.id, (err as Error).message);
    }
  }
  return { due, sent };
}

/** Send a person's summary now, whatever the day (the demo phone). Admins with a proved number only, as ever. */
export async function sendSummaryNow(tenantId: string, userId: string): Promise<void> {
  const u = await staff(tenantId, userId);
  if (!reachable(u) || u.role !== 'ADMIN') throw Object.assign(new Error('Only an admin with a confirmed number gets the summary.'), { status: 400 });
  await sendSummary(u, u.whatsapp_summary === 'daily' ? 'daily' : 'weekly', new Date());
}

/** Whether a number is one of the firm's own people's, proved and still with access (their replies open the window; never filed). */
export async function isStaffPhone(tenantId: string, phone: string): Promise<boolean> {
  const want = normaliseE164(phone);
  const rows = await runAsSystem(() => query<{ whatsapp_phone: string }>(
    `select whatsapp_phone from app_user where tenant_id = $1 and whatsapp_phone is not null and whatsapp_confirmed_at is not null and access_removed_at is null`, [tenantId]
  )).catch(() => []);
  return rows.some((r) => normaliseE164(r.whatsapp_phone) === want);
}

/** The code in "CONFIRM 123456" (any case, spacing), or null. */
export function confirmCodeIn(text: string | null | undefined): string | null {
  const m = (text ?? '').match(/\bconfirm\W*(\d{6})\b/i);
  return m ? m[1] : null;
}

/**
 * A person proving their number: CONFIRM <code> sent from that very phone to the firm's number. Only then does anything
 * go to it. True when this message confirmed someone (it is then theirs, not client correspondence).
 */
export async function confirmStaffPhone(tenantId: string, phone: string, text: string | null | undefined, wa: { sendText(to: string, body: string): Promise<{ messageId: string | null }> }): Promise<boolean> {
  const code = confirmCodeIn(text);
  if (!code) return false;
  const want = normaliseE164(phone);
  const pending = await runAsSystem(() => query<{ id: string; whatsapp_phone: string; whatsapp_confirm_code: string }>(
    `select id, whatsapp_phone, whatsapp_confirm_code from app_user where tenant_id = $1 and whatsapp_confirm_code is not null and whatsapp_confirmed_at is null and access_removed_at is null`, [tenantId]
  )).catch(() => []);
  const who = pending.find((u) => normaliseE164(u.whatsapp_phone) === want && u.whatsapp_confirm_code === code);
  if (!who) return false;
  await runAsSystem(() => query(`update app_user set whatsapp_confirmed_at = now(), whatsapp_confirm_code = null where id = $1`, [who.id]));
  await wa.sendText(want, 'Confirmed. CONVEYi will send your alerts and summaries to this number.').catch(() => {});
  return true;
}

/** Why a number cannot be someone's own: it is on a case, or already another person's. Null when it is free. */
async function numberTaken(tenantId: string, userId: string, digits: string): Promise<string | null> {
  const contacts = await query<{ phone: string }>(
    `select c.phone from matter_contact c join matter m on m.id = c.matter_id where c.tenant_id = $1 and c.phone is not null and coalesce(m.status, 'OPEN') not in ('MERGED', 'CLOSED')`, [tenantId]
  ).catch(() => []);
  if (contacts.some((c) => normaliseE164(c.phone) === digits)) return 'That number is on one of the firm\'s cases, so messages to it could reach a client. Use your own mobile.';
  const people = await query<{ id: string; whatsapp_phone: string }>(`select id, whatsapp_phone from app_user where tenant_id = $1 and whatsapp_phone is not null and id <> $2`, [tenantId, userId]).catch(() => []);
  if (people.some((p) => normaliseE164(p.whatsapp_phone) === digits)) return 'That number is already someone else\'s here.';
  return null;
}

/**
 * Save a person's own WhatsApp settings (Firm → My WhatsApp). A new number has to be proved before anything is sent to
 * it; the heads-up is for admins.
 */
export async function saveStaffWhatsApp(user: { tenantId: string; userId: string; role: string }, input: { phone: string | null; alerts: boolean; summary: SummaryCadence; drafts?: boolean; alertLevel?: AlertLevel; alertScope?: AlertScope; alertPeople?: string[] }): Promise<void> {
  let phone: string | null = null;
  if (input.phone?.trim()) {
    const digits = normaliseE164(input.phone);
    if (!/^\d{10,15}$/.test(digits) || (digits.startsWith('44') && !/^447\d{9}$/.test(digits))) throw Object.assign(new Error('Enter your mobile number, like 07700 900123.'), { status: 400 });
    phone = digits;
  }
  if ((input.alerts || input.summary !== 'off' || input.drafts) && !phone) throw Object.assign(new Error('Add your mobile number to get WhatsApp messages.'), { status: 400 });
  if (phone) {
    const why = await numberTaken(user.tenantId, user.userId, phone);
    if (why) throw Object.assign(new Error(why), { status: 400 });
  }
  const summary = user.role === 'ADMIN' ? input.summary : 'off';
  const was = await queryOne<{ whatsapp_phone: string | null }>(`select whatsapp_phone from app_user where id = $1 and tenant_id = $2`, [user.userId, user.tenantId]);
  const changed = (was?.whatsapp_phone ? normaliseE164(was.whatsapp_phone) : null) !== phone;
  if (changed) {
    // A new number starts unproved, with a fresh code to send from it.
    const code = phone ? String(crypto.randomInt(0, 1_000_000)).padStart(6, '0') : null;
    await query(`update app_user set whatsapp_phone = $3, whatsapp_alerts = $4, whatsapp_summary = $5, whatsapp_confirmed_at = null, whatsapp_confirm_code = $6 where id = $1 and tenant_id = $2`, [user.userId, user.tenantId, phone, input.alerts, summary, code]);
  } else {
    await query(`update app_user set whatsapp_alerts = $3, whatsapp_summary = $4 where id = $1 and tenant_id = $2`, [user.userId, user.tenantId, input.alerts, summary]);
  }
  // Which alerts, and whose cases (migration 152). Every case is for admins; the people chosen must be the firm's.
  if (input.alertLevel || input.alertScope || input.alertPeople) {
    const scope: AlertScope = input.alertScope === 'all' && user.role !== 'ADMIN' ? 'mine' : (input.alertScope ?? 'mine');
    const people = scope === 'people' && input.alertPeople?.length
      ? (await query<{ id: string }>(`select id from app_user where tenant_id = $1 and id = any($2::uuid[]) and id <> $3`, [user.tenantId, input.alertPeople, user.userId])).map((r) => r.id)
      : [];
    await query(`update app_user set whatsapp_alert_level = $3, whatsapp_alert_scope = $4, whatsapp_alert_people = $5::uuid[] where id = $1 and tenant_id = $2`, [user.userId, user.tenantId, input.alertLevel ?? 'critical', scope, people]).catch((e: Error) => {
      if ((input.alertLevel ?? 'critical') !== 'critical' || scope !== 'mine') throw Object.assign(new Error(`Alert choices are not ready yet (migration 152): ${e.message}`), { status: 500 });
    });
  }
  // Drafts To Approve (staff-approvals.ts, migration 151): its own statement, so the rest saves before 151 is run.
  if (input.drafts !== undefined) {
    await query(`update app_user set whatsapp_drafts = $3 where id = $1 and tenant_id = $2`, [user.userId, user.tenantId, input.drafts]).catch((e: Error) => {
      if (input.drafts) throw Object.assign(new Error(`Drafts To Approve is not ready yet (migration 151): ${e.message}`), { status: 500 });
    });
  }
}

export interface MyStaffWhatsApp { phone: string | null; alerts: boolean; summary: SummaryCadence; drafts: boolean; alertLevel: AlertLevel; alertScope: AlertScope; alertPeople: string[]; confirmed: boolean; confirmCode: string | null }

export async function staffWhatsApp(user: { tenantId: string; userId: string }): Promise<MyStaffWhatsApp | null> {
  const r = await queryOne<{ whatsapp_phone: string | null; whatsapp_alerts: boolean; whatsapp_summary: SummaryCadence; whatsapp_confirmed_at: Date | null; whatsapp_confirm_code: string | null }>(
    `select whatsapp_phone, whatsapp_alerts, whatsapp_summary, whatsapp_confirmed_at, whatsapp_confirm_code from app_user where id = $1 and tenant_id = $2`, [user.userId, user.tenantId]
  ).catch(() => null);
  const drafts = r ? !!(await queryOne<{ on: boolean }>(`select whatsapp_drafts as on from app_user where id = $1 and tenant_id = $2`, [user.userId, user.tenantId]).catch(() => null))?.on : false;
  const prefs = r ? await queryOne<{ level: AlertLevel; scope: AlertScope; people: string[] }>(`select whatsapp_alert_level as level, whatsapp_alert_scope as scope, whatsapp_alert_people as people from app_user where id = $1 and tenant_id = $2`, [user.userId, user.tenantId]).catch(() => null) : null;
  return r ? { phone: r.whatsapp_phone, alerts: r.whatsapp_alerts, summary: r.whatsapp_summary, drafts, alertLevel: prefs?.level ?? 'critical', alertScope: prefs?.scope ?? 'mine', alertPeople: prefs?.people ?? [], confirmed: !!r.whatsapp_confirmed_at, confirmCode: r.whatsapp_confirmed_at ? null : r.whatsapp_confirm_code } : null;
}
