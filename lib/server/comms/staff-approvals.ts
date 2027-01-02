/**
 * Approving drafts on WhatsApp (docs/whatsapp.md "Drafts to approve", migration 151).
 *
 * A fee earner who turns on "Drafts To Approve" (Firm → My WhatsApp) gets each standard draft on their cases on their
 * phone as it is proposed: who it goes to, the words, and three buttons, Send, Don't Send and Later. A tap acts as
 * that person, exactly as the button on the Tasks list would (the same checks: they can open the case, an assistant only
 * what an assistant may send, the firm is entitled). Only what the Tasks list lets someone approve from the row
 * (quickApprovable): a draft a model wrote or one that reads a document opens to review on the Tasks list instead.
 *
 * Meta's 24 hours: buttons can only go inside them. Outside, the person gets the alert template once a day ("a draft is
 * waiting for you to approve"), and every draft still waiting goes with its buttons the moment they reply.
 */
import { currentDetail } from '../engine/waiting-message';
import { query, queryOne, runAsSystem } from '../db';
import { config } from '../config';
import { normaliseE164, type WhatsAppClient } from './whatsapp';
import { whatsappFor, windowOpen } from './whatsapp-firm';
import { STAFF_ALERT_TEMPLATE } from './staff-whatsapp';
import type { EngineEvent, MatterState } from '../engine/types';
import type { SessionUser } from '../types';

/** What the Tasks list approves from the row (app/shared/engine/types.ts quickApprovable): kept in step with it. */
const NEEDS_READING = new Set(['proposal:enquiry_draft', 'proposal:survey_advice']);
export const approvableOnWhatsApp = (kind: string | null | undefined): boolean => !!kind && kind.startsWith('proposal:') && !NEEDS_READING.has(kind);

export type DraftOp = 'ap' | 'rj' | 'lt';
/** The three buttons under a draft. Ids carry what to do and which decision: cv:<op>:<decision event id>. */
export const draftButtons = (eventId: string): Array<{ id: string; title: string }> => [
  { id: `cv:ap:${eventId}`, title: 'Send' },
  { id: `cv:rj:${eventId}`, title: "Don't Send" },
  { id: `cv:lt:${eventId}`, title: 'Later' },
];
export function parseDraftButton(id: string | null | undefined): { op: DraftOp; eventId: string } | null {
  const m = /^cv:(ap|rj|lt):([0-9a-f-]{36})$/i.exec(id ?? '');
  return m ? { op: m[1] as DraftOp, eventId: m[2] } : null;
}

export interface DraftPreview { kind: string; title?: string; lines?: string[]; to?: string; subject?: string; body?: string }

/**
 * The draft as a WhatsApp message (pure, for the tests): the case, who it goes to, the subject and the words, within
 * Meta's 1024 characters. Words that do not fit end with the link to read it all on the task.
 */
export function draftText(input: { caseLabel: string; preview: DraftPreview; link: string }): string {
  const p = input.preview;
  const head = p.kind === 'action'
    ? `${input.caseLabel}\n*${(p.title ?? 'A step to approve').replace(/\.$/, '')}*`
    : `${input.caseLabel}\n*Draft to ${(p.to ?? 'the client').replace(/^The /, 'the ')}*${p.subject ? `: ${p.subject}` : ''}`;
  const words = (p.kind === 'action' ? (p.lines ?? []).join('\n') : (p.body ?? '')).replace(/\n{3,}/g, '\n\n').trim();
  const room = 1024 - head.length - 4;
  if (words.length <= room) return `${head}\n\n${words}`.trim();
  const more = `…\n\nRead it all: ${input.link}`;
  const cut = words.slice(0, Math.max(0, room - more.length));
  return `${head}\n\n${cut.slice(0, Math.max(cut.lastIndexOf(' '), cut.length - 40)).trimEnd()}${more}`;
}

interface Approver { id: string; role: string; email: string; display_name: string | null; whatsapp_phone: string }

/** The case's fee earner when they can be sent drafts: proved number, access, Drafts To Approve on. Before 151: no one. */
async function approverFor(tenantId: string, userId: string): Promise<Approver | null> {
  return runAsSystem(() => queryOne<Approver>(
    `select id, role, email, display_name, whatsapp_phone from app_user
      where id = $1 and tenant_id = $2 and access_removed_at is null and whatsapp_phone is not null and whatsapp_confirmed_at is not null and whatsapp_drafts`,
    [userId, tenantId]
  )).catch(() => null);
}

/** Claim a key for a person: true the first time only (staff_whatsapp_sent, 147). */
async function claim(tenantId: string, userId: string, key: string): Promise<boolean> {
  return !!(await runAsSystem(() => queryOne<{ key: string }>(
    `insert into staff_whatsapp_sent (tenant_id, user_id, key) values ($1,$2,$3) on conflict do nothing returning key`, [tenantId, userId, key]
  )).catch(() => null));
}
async function claimed(tenantId: string, userId: string, key: string): Promise<boolean> {
  return !!(await runAsSystem(() => queryOne<{ key: string }>(`select key from staff_whatsapp_sent where tenant_id = $1 and user_id = $2 and key = $3`, [tenantId, userId, key])).catch(() => null));
}

async function log(tenantId: string, matterId: string | null, phone: string, template: string, body: string, providerRef: string | null, status: string): Promise<void> {
  await runAsSystem(() => query(
    `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,$2,'OUT','whatsapp',$3,$4,null,$5,$6,$7)`,
    [tenantId, matterId, phone, template, body, providerRef, status]
  )).catch(() => {});
}

const caseLabelOf = (ref: string | null, address: string | null) => [ref, address?.split(',')[0]].filter(Boolean).join(', ') || 'A case';
const taskLink = (eventId: string) => `${config.appUrl}/conveyi/decisions/${eventId}`;

/** One draft with its buttons, once per person. */
async function sendDraft(tenantId: string, matterId: string, eventId: string, u: Approver, client: WhatsAppClient): Promise<boolean> {
  if (!(await claim(tenantId, u.id, `draft:${eventId}`))) return false;
  const { engine } = await import('../engine/adapters');
  const state = await runAsSystem(() => engine().getState(tenantId, matterId));
  const pr = state.proposals[eventId];
  if (!pr || state.decisions[eventId]?.status !== 'pending') return false;
  const m = await runAsSystem(() => queryOne<{ matter_ref: string | null; property_address: string | null }>(`select matter_ref, property_address from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]));
  const { previewProposal } = await import('./preview');
  const preview = await runAsSystem(() => previewProposal(tenantId, matterId, pr.action, currentDetail(state, new Date(), pr))).catch(() => null);
  const text = draftText({ caseLabel: caseLabelOf(m?.matter_ref ?? null, m?.property_address ?? null), preview: (preview ?? { kind: 'action', title: 'A draft to approve' }) as DraftPreview, link: taskLink(eventId) });
  const phone = normaliseE164(u.whatsapp_phone);
  try {
    const r = await client.sendButtons(phone, text, draftButtons(eventId));
    await log(tenantId, matterId, phone, `staff_draft:${eventId}`, text, r.messageId, 'SENT');
    return true;
  } catch (err) {
    await log(tenantId, matterId, phone, `staff_draft:${eventId}`, text, null, `FAILED: ${(err as Error).message}`);
    return false;
  }
}

/**
 * After a case changes (the engine's follow-on work): each new standard draft goes to the case's fee earner on WhatsApp,
 * if they asked for drafts there. Outside Meta's 24 hours, the alert template instead (once a day), and the drafts wait
 * for their reply. Never throws.
 */
export async function offerDraftsOnCaseChange(input: { tenantId: string; matterId: string; events: EngineEvent[]; state: MatterState }): Promise<void> {
  try {
    const fresh = input.events.filter((e) => e.type === 'action_proposed' && input.state.decisions[e.id]?.status === 'pending');
    if (!fresh.length) return;
    const m = await runAsSystem(() => queryOne<{ matter_ref: string | null; property_address: string | null; handler: string | null; sandbox: boolean | null }>(
      `select matter_ref, property_address, coalesce(assigned_to, created_by) as handler, sandbox from matter where id = $1 and tenant_id = $2`, [input.matterId, input.tenantId]
    ));
    if (!m?.handler || m.sandbox) return;
    const u = await approverFor(input.tenantId, m.handler);
    if (!u) return;
    const { decisionTask } = await import('../engine/work');
    const mine = fresh.filter((e) => approvableOnWhatsApp(decisionTask(input.state, input.state.decisions[e.id]).kind));
    if (!mine.length) return;
    const wa = await whatsappFor(input.tenantId);
    if (!wa) return;
    const phone = normaliseE164(u.whatsapp_phone);
    if (await windowOpen(input.tenantId, phone)) {
      for (const e of mine) await sendDraft(input.tenantId, input.matterId, e.id, u, wa.client);
      return;
    }
    for (const e of mine) await claim(input.tenantId, u.id, `draft-held:${input.matterId}:${e.id}`);
    if (!(await claim(input.tenantId, u.id, `draft-nudge:${new Date().toISOString().slice(0, 10)}`))) return;
    const caseLabel = caseLabelOf(m.matter_ref, m.property_address);
    const headline = 'a draft is waiting for you to approve. Reply here to see it, with buttons to send it';
    const r = await wa.client.sendTemplate(phone, STAFF_ALERT_TEMPLATE.name, [caseLabel.slice(0, 200), headline], STAFF_ALERT_TEMPLATE.language).catch((err: Error) => ({ messageId: null, error: err.message }));
    await log(input.tenantId, input.matterId, phone, STAFF_ALERT_TEMPLATE.name, `CONVEYi alert on ${caseLabel}: ${headline}.`, r.messageId, 'error' in r ? `FAILED: ${r.error}` : 'SENT');
  } catch (err) {
    console.warn('[staff-approvals] offer failed', (err as Error).message);
  }
}

/** Demo servers (/dev/whatsapp): every standard draft already waiting on a case, to its fee earner, each once. */
export async function offerWaitingDrafts(tenantId: string, matterId: string, userId: string): Promise<number> {
  const u = await approverFor(tenantId, userId);
  const wa = await whatsappFor(tenantId);
  if (!u || !wa) return 0;
  const { engine } = await import('../engine/adapters');
  const { decisionTask } = await import('../engine/work');
  const state = await runAsSystem(() => engine().getState(tenantId, matterId));
  let n = 0;
  for (const d of Object.values(state.decisions)) {
    if (d.status !== 'pending' || d.kind !== 'proposal' || !approvableOnWhatsApp(decisionTask(state, d).kind)) continue;
    if (await sendDraft(tenantId, matterId, d.eventId, u, wa.client).catch(() => false)) n += 1;
  }
  return n;
}

/** One of the firm's people wrote to the firm's number: the drafts held for them while their 24 hours were closed go now. */
export async function offerHeldDrafts(tenantId: string, phone: string, client: WhatsAppClient): Promise<number> {
  const u = await runAsSystem(() => queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and whatsapp_phone = $2 and whatsapp_confirmed_at is not null and access_removed_at is null`, [tenantId, normaliseE164(phone)])).catch(() => null);
  const approver = u ? await approverFor(tenantId, u.id) : null;
  if (!approver) return 0;
  const held = await runAsSystem(() => query<{ key: string }>(
    `select key from staff_whatsapp_sent where tenant_id = $1 and user_id = $2 and key like 'draft-held:%' and sent_at > now() - interval '7 days' order by sent_at`, [tenantId, approver.id]
  )).catch(() => []);
  let n = 0;
  for (const h of held) {
    const [, matterId, eventId] = h.key.split(':');
    if (!matterId || !eventId || (await claimed(tenantId, approver.id, `draft:${eventId}`))) continue;
    if (await sendDraft(tenantId, matterId, eventId, approver, client).catch(() => false)) n += 1;
  }
  return n;
}

/**
 * A tap on a draft's button, from a person's proved number: Send approves it and Don't Send rejects it, as that person,
 * with the same checks as the Tasks list; Later leaves it there. The answer goes back on WhatsApp. True when the message
 * was a draft's button (handled, whatever the outcome).
 */
export async function answerDraftButton(tenantId: string, phone: string, buttonId: string | null | undefined, client: WhatsAppClient): Promise<boolean> {
  const b = parseDraftButton(buttonId);
  if (!b) return false;
  const to = normaliseE164(phone);
  const say = async (text: string, matterId: string | null) => {
    const r = await client.sendText(to, text).catch(() => ({ messageId: null }));
    await log(tenantId, matterId, to, 'staff_draft_answer', text, r.messageId, r.messageId ? 'SENT' : 'FAILED');
  };
  const u = await runAsSystem(() => queryOne<{ id: string; role: string; email: string; display_name: string | null }>(
    `select id, role, email, display_name from app_user where tenant_id = $1 and whatsapp_phone = $2 and whatsapp_confirmed_at is not null and access_removed_at is null`, [tenantId, to]
  )).catch(() => null);
  if (!u) return true;
  const { engine } = await import('../engine/adapters');
  const svc = engine();
  const d = await runAsSystem(() => svc.eventStore.findDecision(tenantId, b.eventId)).catch(() => null);
  if (!d) { await say('That draft is no longer on the case.', null); return true; }
  const user: SessionUser = { userId: u.id, tenantId, role: u.role as SessionUser['role'], email: u.email, displayName: u.display_name };
  const { canAccessMatter } = await import('../access');
  if (!(await runAsSystem(() => canAccessMatter(user, d.matterId)).catch(() => false))) { await say('You cannot open that case any more.', d.matterId); return true; }
  if (b.op === 'lt') { await say(`It stays on your Tasks: ${taskLink(b.eventId)}`, d.matterId); return true; }
  try {
    const state = await runAsSystem(() => svc.getState(tenantId, d.matterId));
    const dec = state.decisions[b.eventId];
    if (!dec || dec.status !== 'pending') { await say('Already dealt with.', d.matterId); return true; }
    const { decisionTask } = await import('../engine/work');
    const kind = decisionTask(state, dec).kind;
    if (!approvableOnWhatsApp(kind)) { await say(`This one needs reading first: ${taskLink(b.eventId)}`, d.matterId); return true; }
    const { requireDeciderFor } = await import('../engine/http');
    requireDeciderFor(user, kind);
    const { assertEntitled } = await import('../plan');
    await assertEntitled(tenantId);
    const option = b.op === 'ap' ? 'approve' : 'reject';
    const note = b.op === 'rj' ? 'Not sent: decided on WhatsApp.' : null;
    const [{ personAction }, { taskTitle }] = await Promise.all([import('../engine/person-action'), import('../engine/action-title')]);
    // Run to the end here: a webhook answers once, and what follows must have happened.
    const rest: Array<() => Promise<void>> = [];
    await runAsSystem(async () => {
      await personAction({ tenantId, matterId: d.matterId, userId: u.id, title: `${taskTitle(state, b.eventId)}: ${b.op === 'ap' ? 'Approved' : 'Rejected'}` }, (work) => { rest.push(work); }, () => svc.resolveDecision(tenantId, d.matterId, b.eventId, u.id, option, note, null, { scrolledSource: false, dwellMs: 0 }));
      while (rest.length) await rest.shift()!();
    });
    const { writeAudit } = await import('../audit');
    await writeAudit({ tenantId, matterId: d.matterId, actorUserId: u.id, actionType: 'ENGINE_DECISION_RESOLVED', actionStatus: 'SUCCESS', payload: { decisionEventId: b.eventId, kind: d.kind, option, via: 'whatsapp' } }).catch(() => {});
    await say(b.op === 'ap' ? 'Sent.' : "Not sent. If the case still needs it, it is on your Tasks as Send It.", d.matterId);
  } catch (err) {
    const e = err as Error & { status?: number };
    await say(e.status === 409 ? 'Already dealt with.' : `Not done: ${e.message}`, d.matterId);
  }
  return true;
}
