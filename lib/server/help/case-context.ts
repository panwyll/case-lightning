/**
 * The case a helper question is about (HelpChat): found from the page the person is on, or the reference or address in
 * what they asked, and described in general terms so the helper can say why something is or is not happening: where
 * the case is, manual handling, how much is automated, what is on the Tasks list, what we are waiting on, what holds
 * the next step, what was sent recently and any tasks deleted from the list.
 *
 * Read only, and only cases the person can open (the same access check as opening the case). No document text, no
 * email bodies, no bank details: titles, dates, counts and states.
 */
import { query } from '../db';
import type { SessionUser } from '../types';
import { assertMatterAccess } from '../guard';
import { engine } from '../engine/adapters';
import { matterWork } from '../engine/work';
import { stageBlockers } from '../engine/machine';
import { nextActions, whyNot } from '../engine/graph';
import { actsUnasked, openWaits, type EngineAction, type MatterState, type TrustLevel } from '../engine/types';
import { profileOf } from '../engine/transactions';
import { listDismissed } from '../task-dismissal';

const MATTER_PATH = /\/conveyi\/(?:matters|engine)\/([0-9a-f-]{36})/i;
const STREET = /(\d+[a-z]?)\s*,?\s+((?:[a-z'’.-]+\s+){0,3}?(?:road|rd|street|st|lane|ln|avenue|ave|close|drive|dr|way|court|ct|place|pl|crescent|gardens|grove|terrace|hill|park|row|walk|square|mews|rise|green|view|vale|parade))\b/gi;
const REF = /\b([A-Z]{1,5}-?\d{2,6}(?:-\d+)?)\b/g;

const ACTION_WORDS: Record<string, string> = {
  acknowledgement: 'Acknowledgements', chase: 'Chasers', client_update: 'Client updates', search_order: 'Ordering searches',
  auto_clear: 'Clearing clean documents', enquiry_draft: 'Drafting enquiries', email_no_reply: 'Emails needing no reply', counterparty_update: 'Updates to the other side',
};
const LEVEL_WORDS: Record<TrustLevel, string> = { propose: 'Propose (drafted, waits for a person to approve)', assist: 'Assist', auto: 'Auto (done without asking)' } as Record<TrustLevel, string>;
const STAGE_WORDS: Record<string, string> = { instruction: 'Instruction', pre_contract: 'Pre-contract', contract_review: 'Contract review', pre_exchange: 'Pre-exchange', exchanged: 'Exchanged', pre_completion: 'Pre-completion', completed: 'Completed', post_completion: 'Post-completion' };

type Row = { id: string; matter_ref: string | null; property_address: string | null };

/** The cases a question is about: the one on screen, else any named by reference or address (at most two). */
export async function casesAsked(user: SessionUser, text: string, page: string | null): Promise<Row[]> {
  const found = new Map<string, Row>();
  const onPage = page ? MATTER_PATH.exec(page)?.[1] : null;
  if (onPage) for (const r of await query<Row>(`select id, matter_ref, property_address from matter where tenant_id = $1 and id = $2`, [user.tenantId, onPage]).catch(() => [])) found.set(r.id, r);
  const refs = [...text.matchAll(REF)].map((m) => m[1].toUpperCase()).slice(0, 4);
  if (refs.length) for (const r of await query<Row>(`select id, matter_ref, property_address from matter where tenant_id = $1 and upper(matter_ref) = any($2::text[]) limit 3`, [user.tenantId, refs]).catch(() => [])) found.set(r.id, r);
  for (const m of [...text.matchAll(STREET)].slice(0, 3)) {
    const phrase = `${m[1]} ${m[2]}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const rows = await query<Row>(
      `select id, matter_ref, property_address from matter where tenant_id = $1 and status <> 'CLOSED'
         and regexp_replace(lower(coalesce(property_address, '')), '[\\s,]+', ' ', 'g') like '%' || $2 || '%' order by coalesce(updated_at, created_at) desc limit 3`,
      [user.tenantId, phrase]
    ).catch(() => []);
    for (const r of rows) found.set(r.id, r);
  }
  const out: Row[] = [];
  for (const r of found.values()) {
    try { await assertMatterAccess(user, r.id); out.push(r); } catch { /* not theirs to see: never described */ }
    if (out.length >= 2) break;
  }
  return out;
}

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** One case, in general terms, as plain lines for the helper to read. */
export async function caseSnapshot(user: SessionUser, row: Row, now = new Date()): Promise<string> {
  const svc = engine();
  const s: MatterState = await svc.getState(user.tenantId, row.id);
  const lines: string[] = [`Case ${row.matter_ref ?? ''}, ${row.property_address ?? 'no address'}`];
  if (!s.enrolled) {
    lines.push('Status: not yet running in CONVEYi (not enrolled), so it has no tasks, waits or automatic emails yet.');
    return lines.join('\n');
  }
  const p = profileOf(s.transactionType);
  lines.push(`Transaction: ${p.label}. Stage: ${STAGE_WORDS[s.stage] ?? s.stage}.`);
  const flags: string[] = [];
  if (s.closedAt) flags.push(`file closed ${when(s.closedAt)}`);
  if (s.abandoned) flags.push('abandoned');
  if (s.completion.confirmedAt) flags.push(`completed ${when(s.completion.confirmedAt)}`);
  if (s.exchange.exchangedAt) flags.push(`exchanged ${when(s.exchange.exchangedAt)}`);
  if (s.manualHandling.required) flags.push(`MANUAL HANDLING ON${s.manualHandling.reason ? ` (${s.manualHandling.reason})` : ''}: automation is stopped on this case and nothing is sent by itself`);
  if (s.placement?.status === 'placing') flags.push('being placed (taken on part-way through): nothing is sent until someone confirms where the case is');
  const [meta] = await query<{ shadow_mode: boolean | null; handler: string | null; sandbox: boolean | null }>(
    `select m.shadow_mode, coalesce(u.display_name, u.email) as handler, m.sandbox from matter m left join app_user u on u.id = m.assigned_to where m.id = $1`, [row.id]
  ).catch(() => []);
  if (meta?.shadow_mode) flags.push('shadow mode: CONVEYi only watches, it sends nothing');
  if (meta?.sandbox) flags.push('sandbox case: nothing leaves CONVEYi');
  lines.push(`Handler: ${meta?.handler ?? 'nobody assigned'}.`);
  if (flags.length) lines.push(`Status: ${flags.join('; ')}.`);

  // How much is automated: the firm's levels, and what each means for sending.
  const levels = await svc.levels(user.tenantId).catch(() => ({} as Record<string, TrustLevel>));
  const lv = Object.entries(ACTION_WORDS).map(([k, label]) => {
    const level = (levels[k] ?? 'propose') as TrustLevel;
    return `${label}: ${LEVEL_WORDS[level] ?? level}${level === 'assist' ? (actsUnasked('assist', k as EngineAction) ? ', sent without asking' : ', drafted for approval') : ''}`;
  });
  lines.push(`Automation levels (the firm's Rules): ${lv.join('; ')}.`);

  // What the Tasks list shows for this case now.
  const work = matterWork(s, now, { matterRef: row.matter_ref, propertyAddress: row.property_address });
  const items = work.items.filter((i) => i.bucket !== 'waiting');
  lines.push(items.length ? `On the Tasks list now (${items.length}):` : 'On the Tasks list now: nothing for this case.');
  for (const i of items.slice(0, 25)) lines.push(`- ${i.chip ? `[${i.chip}] ` : ''}${i.what}`);

  const waits = openWaits(s);
  if (waits.length) {
    lines.push(`Waiting on others (${waits.length}), chased by CONVEYi:`);
    for (const w of waits.slice(0, 12)) lines.push(`- ${w.key.replace(/_/g, ' ')}${w.subject ? ` (${w.subject})` : ''}: since ${when(w.openedAt)}, chased ${w.chasesSentAt.length} time${w.chasesSentAt.length === 1 ? '' : 's'}${w.reported ? `, they say "${w.reported.claim}" so no chase before ${when(w.reported.until)}` : ''}`);
  }
  const issues = Object.values(s.issues).filter((i) => i.status !== 'resolved' && !i.resolvedAt);
  if (issues.length) {
    lines.push(`Open issues (${issues.length}):`);
    for (const i of issues.slice(0, 10)) lines.push(`- ${i.title.replace(/\s*\[[a-z-]+:[^\]]*\]/g, '')}, holding ${i.gate === 'none' ? 'nothing' : String(i.gate).replace(/_/g, ' ')}${i.resolveBy ? `, resolve by ${when(i.resolveBy)}` : ''}`);
  }
  const holding = stageBlockers(s).slice(0, 8);
  if (holding.length) lines.push(`Holding the next stage: ${holding.join('; ')}.`);
  const gateWhy = whyNot(s).slice(0, 6);
  if (gateWhy.length && !s.exchange.exchangedAt && p.hasExchange) lines.push(`Not yet ready to exchange: ${gateWhy.join('; ')}.`);
  const next = nextActions(s, now).slice(0, 6);
  if (next.length) lines.push(`Next, by who: ${next.map((n) => `${n.what} (${String(n.who).replace(/_/g, ' ')})`).join('; ')}.`);

  // What went out recently, and tasks someone deleted from the list (a common answer to "why don't I see…").
  const sent = await query<{ created_at: string; channel: string; status: string; subject: string | null; template: string | null }>(
    `select created_at, channel, status, subject, template from client_message where tenant_id = $1 and matter_id = $2 and direction = 'out' order by created_at desc limit 8`, [user.tenantId, row.id]
  ).catch(() => []);
  if (sent.length) {
    lines.push('Sent recently:');
    for (const m of sent) lines.push(`- ${when(m.created_at)} ${m.channel}${m.status && m.status !== 'SENT' ? ` (${m.status.toLowerCase()})` : ''}: ${m.subject ?? m.template ?? 'message'}`);
  } else lines.push('Sent recently: nothing recorded for this case.');
  const deleted = await listDismissed(user.tenantId, row.id).catch(() => []);
  if (deleted.length) {
    lines.push(`Deleted from the Tasks list (restorable from Deleted): ${deleted.slice(0, 8).map((d) => `${d.title ?? d.ref} (${when(d.dismissedAt)}${d.dismissedBy ? ` by ${d.dismissedBy}` : ''})`).join('; ')}.`);
  }
  return lines.join('\n');
}

/** The block that goes with a question: every case it is about, or nothing. */
export async function caseContextFor(user: SessionUser, text: string, page: string | null): Promise<string | null> {
  const rows = await casesAsked(user, text, page).catch(() => []);
  if (!rows.length) return null;
  const parts = await Promise.all(rows.map((r) => caseSnapshot(user, r).catch(() => `Case ${r.matter_ref ?? ''}, ${r.property_address ?? ''}: could not be read just now.`)));
  return parts.join('\n\n');
}
