/**
 * The firm's own people asking on WhatsApp (docs/whatsapp.md "The firm's people"). Management (admins) ask about the
 * firm: today's summary, workload by person, what is at risk, what completes soon. Anyone else asks about their own
 * cases. Answered in fixed words from what Case View and Analytics already show (the caseload queue): no model, nothing
 * a person could not see on those pages, and nothing about a case beyond its reference, street, band and headline.
 */
import { query, runAsSystem } from '../db';
import { config } from '../config';
import { normaliseE164, type WhatsAppClient } from './whatsapp';
import type { QueueRow } from '../engine/store';
import type { HealthBand } from '../engine/health';

export type StaffIntent = 'summary' | 'workload' | 'at_risk' | 'completions' | 'person' | 'mine';

const SUMMARY = /\b(summary|overview|how are we (doing|looking)|kpis?|numbers|stats|statistics|dashboard|today)\b/i;
const WORKLOAD = /\b(workload|work load|caseload|case load|busiest|busy|capacity|who('?s| is| has) (got )?(the most|free|spare|space|room)|how many cases|per (person|fee earner)|each (person|fee earner)|team)\b/i;
const AT_RISK = /\b(risk|critical|blocked|delayed|worst|problems?|issues?|in trouble|behind|late)\b/i;
const COMPLETIONS = /\b(complet\w*|exchang\w*|pipeline|this week|this month|next week|coming up|due)\b/i;
const MINE = /\b(my (cases|work|list|tasks|caseload|day)|what('?s| is) on (my|for me)|what do i (have|need)|my files)\b/i;

/** What a person is asking, or null for something the line does not answer (then it says what it can do). */
export function staffIntent(text: string, people: string[]): { intent: StaffIntent; person?: string } | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 300) return null;
  // A colleague named ("how is Sarah doing", "Sarah's workload"): that person's work.
  const named = people.find((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t));
  if (named) return { intent: 'person', person: named };
  if (MINE.test(t)) return { intent: 'mine' };
  if (WORKLOAD.test(t)) return { intent: 'workload' };
  if (AT_RISK.test(t)) return { intent: 'at_risk' };
  if (COMPLETIONS.test(t)) return { intent: 'completions' };
  if (SUMMARY.test(t)) return { intent: 'summary' };
  return null;
}

type Row = Pick<QueueRow, 'matterRef' | 'propertyAddress' | 'health' | 'completedAt' | 'openedAt' | 'targetCompletionDate' | 'targetExchangeDate' | 'assignedTo' | 'pendingCount'> & { endedAt?: string | null };
export interface Person { id: string; name: string }

const RISKY: HealthBand[] = ['critical', 'blocked', 'delayed'];
const ORDER: HealthBand[] = ['critical', 'blocked', 'delayed', 'attention', 'normal'];
const LONG = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
const label = (r: Row) => [r.matterRef, r.propertyAddress?.split(',')[0]].filter(Boolean).join(', ') || 'A case';
const live = (rows: Row[]) => rows.filter((r) => !r.completedAt && !r.endedAt);
const first = (name: string) => name.trim().split(/\s+/)[0];
const SQUARE: Record<HealthBand, string> = { critical: '🟥', blocked: '🟧', delayed: '🟧', attention: '🟨', normal: '🟩' };
const KEY = '🟥 Critical  🟧 Blocked or Delayed  🟨 Needs Attention  🟩 On Track';
type Colour = '🟥' | '🟧' | '🟨' | '🟩';
const COLOURS: Colour[] = ['🟥', '🟧', '🟨', '🟩'];

/** Ten squares in proportion (largest remainder; every band present keeps a square), then each colour's count. */
export function barOf(bands: HealthBand[], width = 10): string {
  if (!bands.length) return '';
  const n = new Map<Colour, number>(COLOURS.map((c) => [c, 0]));
  for (const b of bands) n.set(SQUARE[b] as Colour, n.get(SQUARE[b] as Colour)! + 1);
  const total = bands.length;
  const present = COLOURS.filter((c) => n.get(c)! > 0);
  const share = new Map<Colour, number>(present.map((c) => [c, Math.max(1, Math.floor((n.get(c)! / total) * width))]));
  let used = [...share.values()].reduce((a, b) => a + b, 0);
  // Fill to the width by the largest remainders; trim the biggest share if the minimums overshot.
  const rem = present.map((c) => [c, (n.get(c)! / total) * width - Math.floor((n.get(c)! / total) * width)] as const).sort((a, b) => b[1] - a[1]);
  for (let i = 0; used < width; i = (i + 1) % rem.length) { share.set(rem[i][0], share.get(rem[i][0])! + 1); used++; }
  while (used > width) { const big = [...share.entries()].sort((a, b) => b[1] - a[1])[0][0]; share.set(big, share.get(big)! - 1); used--; }
  const squares = present.map((c) => c.repeat(share.get(c)!)).join('');
  return `${squares}\n${present.map((c) => `${c} ${n.get(c)}`).join(' · ')}`;
}

/** What the line can be asked, for whoever is asking. */
export function staffHelp(admin: boolean): string {
  return admin
    ? 'I can tell you: today\'s summary, workload by person ("workload", or "how is Sarah doing"), what is at risk, and what completes soon.'
    : 'I can tell you: what is on your list ("my cases"), which of your cases are at risk, and what completes soon.';
}

/** The answer (pure, for the tests). Admins see the firm; anyone else only their own cases. */
export function staffAnswer(input: { intent: StaffIntent; person?: string; admin: boolean; me: Person; people: Person[]; rows: Row[]; now: Date }): string {
  const { admin, me, now } = input;
  const scope = admin ? input.rows : input.rows.filter((r) => r.assignedTo === me.id);
  const open = live(scope);
  const link = `${config.appUrl}/conveyi/matters`;
  const risky = (rs: Row[]) => rs.filter((r) => RISKY.includes(r.health.band)).sort((a, b) => ORDER.indexOf(a.health.band) - ORDER.indexOf(b.health.band));
  // Ten squares, each a tenth of the cases, coloured by band (worst first), then the counts: reads the same at 5 cases
  // or 500. A band with any case gets at least one square, so a single Critical never rounds away.
  const bar = (rs: Row[]) => barOf(rs.map((r) => r.health.band));
  const caseLines = (rs: Row[], n = 6) => rs.slice(0, n).map((r) => `${SQUARE[r.health.band]} ${label(r)}${r.health.headline ? ` — ${r.health.headline.replace(/\.$/, '')}` : ''}`).join('\n');
  const tasksOf = (rs: Row[]) => rs.reduce((n, r) => n + (r.pendingCount ?? 0), 0);
  const personBlock = (p: Person) => {
    const theirs = live(input.rows.filter((r) => r.assignedTo === p.id));
    if (!theirs.length) return `*${p.name}* · no live cases`;
    const t = tasksOf(theirs);
    return `*${p.name}* · ${theirs.length} ${theirs.length === 1 ? 'case' : 'cases'} · ${t} ${t === 1 ? 'task' : 'tasks'}\n${bar(theirs)}`;
  };

  switch (input.intent) {
    case 'summary': {
      if (!admin) return staffAnswer({ ...input, intent: 'mine' });
      const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
      const done = input.rows.filter((r) => r.completedAt && r.completedAt >= weekAgo).length;
      const opened = input.rows.filter((r) => r.openedAt && r.openedAt >= weekAgo).length;
      const bad = risky(open);
      return [
        `📊 *Where the firm stands* · ${open.length} live ${open.length === 1 ? 'case' : 'cases'}`,
        `${bar(open)}\n${KEY}`,
        `✅ ${done} completed · 📥 ${opened} new in the last 7 days · 📋 ${tasksOf(open)} tasks waiting`,
        bad.length ? `⚠️ *Most at risk*\n${caseLines(bad, 5)}` : '🟩 Nothing is Critical, Blocked or Delayed.',
        link,
      ].join('\n\n');
    }
    case 'workload': {
      if (!admin) return staffAnswer({ ...input, intent: 'mine' });
      const ranked = [...input.people].sort((a, b) => live(input.rows.filter((r) => r.assignedTo === b.id)).length - live(input.rows.filter((r) => r.assignedTo === a.id)).length);
      const unassigned = open.filter((r) => !r.assignedTo);
      return [`📊 *Workload* · live cases by person`, KEY, ranked.map(personBlock).join('\n\n'), unassigned.length ? `*No one assigned* · ${unassigned.length}\n${bar(unassigned)}` : '', `${config.appUrl}/conveyi/analytics`].filter(Boolean).join('\n\n');
    }
    case 'person': {
      const p = input.people.find((x) => first(x.name).toLowerCase() === input.person?.toLowerCase() || x.name.toLowerCase() === input.person?.toLowerCase());
      if (!p || (!admin && p.id !== me.id)) return staffHelp(admin);
      const bad = risky(live(input.rows.filter((r) => r.assignedTo === p.id)));
      return [personBlock(p), bad.length ? `⚠️ *At risk*\n${caseLines(bad)}` : '🟩 None of their cases is Critical, Blocked or Delayed.', link].join('\n\n');
    }
    case 'mine': {
      const bad = risky(open);
      const t = tasksOf(open);
      return [`📋 *Your cases* · ${open.length} live · ${t} ${t === 1 ? 'task' : 'tasks'} waiting`, open.length ? `${bar(open)}\n${KEY}` : '', bad.length ? `⚠️ *At risk*\n${caseLines(bad)}` : '🟩 None of your cases is Critical, Blocked or Delayed.', `${config.appUrl}/conveyi/admin?tab=mywork`].filter(Boolean).join('\n\n');
    }
    case 'at_risk': {
      const bad = risky(open);
      return bad.length ? [`⚠️ *${bad.length} ${bad.length === 1 ? 'case' : 'cases'} at risk*`, caseLines(bad, 8), link].join('\n\n') : '🟩 Nothing is Critical, Blocked or Delayed.';
    }
    case 'completions': {
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      const today = iso(now), in14 = iso(new Date(now.getTime() + 14 * 86_400_000)), weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString(), monthAgo = new Date(now.getTime() - 30 * 86_400_000).toISOString();
      const soon = open.filter((r) => r.targetCompletionDate && r.targetCompletionDate >= today && r.targetCompletionDate <= in14).sort((a, b) => (a.targetCompletionDate! < b.targetCompletionDate! ? -1 : 1));
      const done7 = scope.filter((r) => r.completedAt && r.completedAt >= weekAgo).length;
      const done30 = scope.filter((r) => r.completedAt && r.completedAt >= monthAgo).length;
      return [
        `✅ *Completed* · ${done7} in the last 7 days · ${done30} in the last 30`,
        soon.length ? `📅 *Completing in the next two weeks*\n${soon.slice(0, 8).map((r) => `${SQUARE[r.health.band]} ${LONG.format(new Date(`${r.targetCompletionDate}T12:00:00Z`))} · ${label(r)}`).join('\n')}` : '📅 Nothing is set to complete in the next two weeks.',
      ].join('\n\n');
    }
  }
}

/**
 * One of the firm's people wrote to the firm's number: answer what they asked, or say what the line can do. Quiet for a
 * plain "thanks" or "ok" (a reply that opened their 24 hours for something held). Never throws.
 */
export async function answerStaff(tenantId: string, phone: string, text: string, client: WhatsAppClient): Promise<boolean> {
  try {
    const t = text.trim();
    if (!t || /^(ok|okay|k|thanks|thank you|ta|cheers|great|perfect|done|on it|will do|👍|yes|no)[.! ]*$/i.test(t) || /^CONFIRM\s+\d{6}$/i.test(t)) return false;
    const to = normaliseE164(phone);
    const me = (await runAsSystem(() => query<{ id: string; role: string; display_name: string | null; email: string }>(
      `select id, role, display_name, email from app_user where tenant_id = $1 and whatsapp_phone = $2 and whatsapp_confirmed_at is not null and access_removed_at is null`, [tenantId, to]
    )))[0];
    if (!me) return false;
    const admin = me.role === 'ADMIN';
    const people = (await runAsSystem(() => query<{ id: string; display_name: string | null; email: string }>(
      `select id, display_name, email from app_user where tenant_id = $1 and access_removed_at is null and role in ('ADMIN', 'CONVEYANCER', 'ASSISTANT') order by display_name`, [tenantId]
    ))).map((p) => ({ id: p.id, name: p.display_name?.trim() || p.email.split('@')[0] }));
    const asked = staffIntent(t, people.flatMap((p) => [p.name, first(p.name)]).filter((n) => n.length > 2));
    let reply: string;
    if (!asked) reply = staffHelp(admin);
    else {
      const { engine } = await import('../engine/adapters');
      const rows = (await runAsSystem(() => engine().eventStore.listQueue(tenantId, { includeShadow: true, includeFinished: true, limit: 1000 }))).filter((r) => !r.sandbox);
      reply = staffAnswer({ ...asked, admin, me: { id: me.id, name: me.display_name?.trim() || me.email.split('@')[0] }, people, rows, now: new Date() });
    }
    const r = await client.sendText(to, reply);
    await runAsSystem(() => query(
      `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,null,'OUT','whatsapp',$2,$3,null,$4,$5,'SENT')`,
      [tenantId, to, `staff_answer:${asked?.intent ?? 'help'}`, reply, r.messageId]
    )).catch(() => {});
    return true;
  } catch (err) {
    console.warn('[staff-answers] not answered', (err as Error).message);
    return false;
  }
}
