/**
 * Stage-triggered task workflow — the DAG an admin builds in the UI (task_template + edges).
 * When a matter reaches a stage (checkpoint), that stage's templates are instantiated as
 * matter_task rows and assigned (by role → resolved to a person, or a specific user). A template
 * with an unfinished prerequisite lands BLOCKED and unblocks when its prerequisite task is DONE.
 *
 * Self-contained (no import of tasks.ts) so tasks.ts can call in from onStageAdvanced/updateTask
 * without an import cycle. Everything is best-effort/guarded so a deploy before migration 039
 * simply behaves as "no workflow configured".
 */
import { query, queryOne, transaction } from './db';
import { getPolicy } from './policy';
import { protectFiles, sendFilePassword } from './outbound-protect';
import { writeAudit } from './audit';
import { createDraftMessage, addAttachmentToMessage, uploadToMatterFolder } from './graph';
import { driveUserFor } from './matter-drive';
import { scheduleSend } from './scheduledSend';
import { buildMatterVars, generateTemplateForMatter } from './doc-templates';
import { isPremiumTenant } from './plan';
import { addDraftReady } from './worklist';
import { DEFAULT_TASKS, DEFAULT_DEPS } from './process-model';
import type { SessionUser } from './types';

const DOCX_CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Total generated-attachment ceiling for a workflow email — a safe Outlook/Graph message
// limit. Over this we don't silently drop: we flag it and hold an auto-send back as a draft.
const MAX_ATTACH_TOTAL = 25 * 1024 * 1024;

export interface TaskTemplate {
  id: string;
  stage: string;
  detail: string;
  type: string;
  node_kind: 'TASK' | 'EMAIL' | 'DOC';
  email_template_id: string | null;
  send_mode: 'DRAFT' | 'SEND' | null;
  doc_template_id: string | null;
  assignee_kind: 'ROLE' | 'USER';
  assignee_role: string | null;
  assignee_user_id: string | null;
  due_offset_days: number | null;
  pos_x: number;
  pos_y: number;
  sort_order: number;
  active: boolean;
}
export interface TaskEdge {
  from_template_id: string;
  to_template_id: string;
}

const TPL_BASE = 'id, stage, detail, type, assignee_kind, assignee_role, assignee_user_id, due_offset_days, pos_x, pos_y, sort_order, active';
const TPL_EMAIL = `${TPL_BASE}, node_kind, email_template_id, send_mode`;
const TPL_COLS = `${TPL_EMAIL}, doc_template_id`;
export interface EmailTemplateLite { id: string; name: string; subject_template: string | null; attach_doc_template_ids: string[] }
export interface DocTemplateLite { id: string; name: string }

// Read task_template rows, degrading gracefully if a migration hasn't run: doc column (052) →
// email columns (043) → base only. Pass the `where … order by …` suffix and its params.
async function selectTemplates(suffix: string, params: any[]): Promise<TaskTemplate[]> {
  const run = (cols: string) => query<TaskTemplate>(`select ${cols} from task_template ${suffix}`, params);
  try {
    return await run(TPL_COLS);
  } catch {
    try {
      return (await run(TPL_EMAIL)).map((t) => ({ ...t, doc_template_id: null }));
    } catch {
      return (await run(TPL_BASE)).map((t) => ({ ...t, node_kind: 'TASK' as const, email_template_id: null, send_mode: null, doc_template_id: null }));
    }
  }
}

// The default conveyancing task DAG (DEFAULT_TASKS / DEFAULT_DEPS) lives in the
// canonical process-model.ts, alongside the stage list and the email signals.

/** Seed the default conveyancing workflow the first time (or on an explicit reload). */
export async function ensureDefaultWorkflow(tenantId: string, force = false): Promise<void> {
  try {
    if (!force) {
      const t = await queryOne<{ workflow_seeded: boolean }>(`select workflow_seeded from tenant where id = $1`, [tenantId]).catch(() => null);
      if (t?.workflow_seeded) return;
      const existing = await queryOne<{ n: number }>(`select count(*)::int as n from task_template where tenant_id = $1`, [tenantId]).catch(() => ({ n: 0 }));
      if ((existing?.n ?? 0) > 0) {
        await query(`update tenant set workflow_seeded = true where id = $1`, [tenantId]).catch(() => {});
        return;
      }
    }
    const idByKey: Record<string, string> = {};
    let order = 0;
    for (const t of DEFAULT_TASKS) {
      const row = await queryOne<{ id: string }>(
        `insert into task_template (tenant_id, stage, detail, assignee_kind, assignee_role, pos_x, pos_y, sort_order)
         values ($1,$2,$3,'ROLE','OWNER',$4,$5,$6) returning id`,
        [tenantId, t.stage, t.detail, 40 + t.col * 230, 40 + t.row * 96, order++]
      );
      if (row) idByKey[t.key] = row.id;
    }
    for (const [from, to] of DEFAULT_DEPS) {
      if (idByKey[from] && idByKey[to]) {
        await query(
          `insert into task_template_edge (tenant_id, from_template_id, to_template_id)
           values ($1,$2,$3) on conflict (from_template_id, to_template_id) do nothing`,
          [tenantId, idByKey[from], idByKey[to]]
        ).catch(() => {});
      }
    }
    await query(`update tenant set workflow_seeded = true where id = $1`, [tenantId]).catch(() => {});
  } catch {
    /* best-effort — the tab still works empty if seeding can't run */
  }
}

export async function getWorkflow(
  tenantId: string
): Promise<{ templates: TaskTemplate[]; edges: TaskEdge[]; emailTemplates: EmailTemplateLite[]; docTemplates: DocTemplateLite[] }> {
  // All four reads are independent — run them together. Serially these were four
  // round trips to the database on every open of the Case Flow tab.
  const [templates, edges, emailTemplates, docTemplates] = await Promise.all([
    selectTemplates('where tenant_id = $1 order by sort_order, created_at', [tenantId]).catch(() => [] as TaskTemplate[]),
    query<TaskEdge>(`select from_template_id, to_template_id from task_template_edge where tenant_id = $1`, [tenantId]).catch(() => [] as TaskEdge[]),
    query<EmailTemplateLite>(
      `select id, name, subject_template, attach_doc_template_ids from template where tenant_id = $1 and is_active = true order by name`,
      [tenantId]
    ).catch(async () =>
      // Pre-migration 055 — no attachments column; read without it.
      (await query<any>(`select id, name, subject_template from template where tenant_id = $1 and is_active = true order by name`, [tenantId]).catch(() => []))
        .map((e: any) => ({ ...e, attach_doc_template_ids: [] }))
    ),
    query<DocTemplateLite>(`select id, name from doc_template where tenant_id = $1 order by sort_order, created_at`, [tenantId]).catch(() => [] as DocTemplateLite[]),
  ]);
  return { templates, edges, emailTemplates, docTemplates };
}

async function fetchTemplate(tenantId: string, id: string): Promise<TaskTemplate> {
  return (await selectTemplates('where id=$1 and tenant_id=$2', [id, tenantId]))[0]!;
}

export async function saveTemplate(
  user: SessionUser,
  input: {
    id?: string | null;
    stage: string;
    detail: string;
    type?: string;
    nodeKind?: 'TASK' | 'EMAIL' | 'DOC';
    emailTemplateId?: string | null;
    sendMode?: 'DRAFT' | 'SEND' | null;
    docTemplateId?: string | null;
    assigneeKind: 'ROLE' | 'USER';
    assigneeRole?: string | null;
    assigneeUserId?: string | null;
    dueOffsetDays?: number | null;
    posX?: number;
    posY?: number;
    sortOrder?: number;
    active?: boolean;
  }
): Promise<TaskTemplate> {
  const vals = [
    user.tenantId,
    input.stage,
    input.detail,
    input.type ?? 'TASK',
    input.assigneeKind,
    input.assigneeKind === 'ROLE' ? input.assigneeRole ?? null : null,
    input.assigneeKind === 'USER' ? input.assigneeUserId ?? null : null,
    input.dueOffsetDays ?? null,
    input.posX ?? 0,
    input.posY ?? 0,
    input.sortOrder ?? 0,
    input.active ?? true,
  ];
  let id: string;
  if (input.id) {
    await query(
      `update task_template set stage=$2, detail=$3, type=$4, assignee_kind=$5, assignee_role=$6,
              assignee_user_id=$7, due_offset_days=$8, pos_x=$9, pos_y=$10, sort_order=$11, active=$12,
              updated_at=now()
        where id=$13 and tenant_id=$1`,
      [...vals, input.id]
    );
    id = input.id;
  } else {
    const row = await queryOne<{ id: string }>(
      `insert into task_template (tenant_id, stage, detail, type, assignee_kind, assignee_role,
          assignee_user_id, due_offset_days, pos_x, pos_y, sort_order, active)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
      vals
    );
    id = row!.id;
  }
  // Email-node fields in a guarded statement so a deploy before migration 043 still saves tasks.
  if (input.nodeKind !== undefined || input.emailTemplateId !== undefined || input.sendMode !== undefined || input.docTemplateId !== undefined) {
    await query(
      `update task_template set node_kind=$2, email_template_id=$3, send_mode=$4 where id=$1 and tenant_id=$5`,
      [id, input.nodeKind ?? 'TASK', input.nodeKind === 'EMAIL' ? input.emailTemplateId ?? null : null, input.nodeKind === 'EMAIL' ? input.sendMode ?? 'DRAFT' : null, user.tenantId]
    ).catch(() => {});
    // Doc column (052) separately guarded so a pre-052 deploy still saves email/task nodes.
    // Only DOC nodes carry a doc template here (generate+file). Email attachments live on the
    // email template itself (template.attach_doc_template_id), not the node.
    await query(
      `update task_template set doc_template_id=$2 where id=$1 and tenant_id=$3`,
      [id, input.nodeKind === 'DOC' ? input.docTemplateId ?? null : null, user.tenantId]
    ).catch(() => {});
  }
  return fetchTemplate(user.tenantId, id);
}

export async function deleteTemplate(user: SessionUser, id: string): Promise<void> {
  await query(`delete from task_template where id = $1 and tenant_id = $2`, [id, user.tenantId]);
}

/** Add a DAG edge (prerequisite → dependent), rejecting anything that would form a cycle. */
export async function saveEdge(user: SessionUser, from: string, to: string): Promise<{ ok: boolean; reason?: string }> {
  if (from === to) return { ok: false, reason: 'A task cannot depend on itself.' };
  const edges = await query<TaskEdge>(
    `select from_template_id, to_template_id from task_template_edge where tenant_id = $1`,
    [user.tenantId]
  );
  // Adding from→to creates a cycle iff `from` is already reachable from `to`.
  const adj: Record<string, string[]> = {};
  for (const e of edges) (adj[e.from_template_id] ??= []).push(e.to_template_id);
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === from) return { ok: false, reason: 'That would create a cycle.' };
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(adj[n] ?? []));
  }
  await query(
    `insert into task_template_edge (tenant_id, from_template_id, to_template_id)
     values ($1,$2,$3) on conflict (from_template_id, to_template_id) do nothing`,
    [user.tenantId, from, to]
  );
  return { ok: true };
}

export async function deleteEdge(user: SessionUser, from: string, to: string): Promise<void> {
  await query(
    `delete from task_template_edge where tenant_id = $1 and from_template_id = $2 and to_template_id = $3`,
    [user.tenantId, from, to]
  );
}

export async function savePositions(user: SessionUser, positions: Array<{ id: string; x: number; y: number }>): Promise<void> {
  for (const p of positions) {
    await query(`update task_template set pos_x=$2, pos_y=$3, updated_at=now() where id=$1 and tenant_id=$4`, [
      p.id,
      p.x,
      p.y,
      user.tenantId,
    ]).catch(() => {});
  }
}

// ── Instantiation ─────────────────────────────────────────────────────────────────

async function resolveAssignee(
  tenantId: string,
  matterId: string,
  t: TaskTemplate
): Promise<{ assignee: string | null; assigneeUserId: string | null }> {
  const nameOf = async (userId: string) =>
    (await queryOne<{ name: string }>(`select coalesce(display_name, email) as name from app_user where id = $1`, [userId]))?.name ?? null;

  if (t.assignee_kind === 'USER' && t.assignee_user_id) {
    return { assignee: await nameOf(t.assignee_user_id), assigneeUserId: t.assignee_user_id };
  }
  // ROLE
  if (t.assignee_role === 'OWNER') {
    const m = await queryOne<{ assigned_to: string | null }>(`select assigned_to from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]);
    if (m?.assigned_to) return { assignee: await nameOf(m.assigned_to), assigneeUserId: m.assigned_to };
    return { assignee: null, assigneeUserId: null };
  }
  if (t.assignee_role) {
    const u = await queryOne<{ id: string; name: string }>(
      `select id, coalesce(display_name, email) as name from app_user where tenant_id = $1 and role = $2 order by created_at limit 1`,
      [tenantId, t.assignee_role]
    );
    if (u) return { assignee: u.name, assigneeUserId: u.id };
  }
  return { assignee: null, assigneeUserId: null };
}

const STAGE_TASKS_ENABLED = false;

/** Insert one matter_task from a template. Own ref-lock; app-first (no To Do fan-out). */
async function createTemplateTask(
  tenantId: string,
  matterId: string,
  createdBy: string,
  t: TaskTemplate,
  assignee: string | null,
  assigneeUserId: string | null,
  status: 'OPEN' | 'BLOCKED' | 'DONE'
): Promise<void> {
  const due =
    t.due_offset_days != null ? new Date(Date.now() + t.due_offset_days * 86_400_000).toISOString().slice(0, 10) : '';
  await transaction(async (client) => {
    await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [matterId]);
    const last = (
      await client.query<{ ref: string }>(
        `select ref from matter_task where matter_id = $1 and ref ~ '^T-[0-9]+$' order by (substring(ref from 3))::int desc limit 1`,
        [matterId]
      )
    ).rows[0];
    const n = last ? parseInt(last.ref.slice(2), 10) + 1 : 1;
    const ref = `T-${String(n).padStart(4, '0')}`;
    await client.query(
      `insert into matter_task (tenant_id, matter_id, ref, type, detail, assignee, assignee_user_id, due, status, source, created_by, template_id)
       values ($1,$2,$3,$4,$5,$6,$7, nullif($8,'')::date, $9, 'WORKFLOW', $10, $11)`,
      [tenantId, matterId, ref, t.type || 'TASK', t.detail, assignee, assigneeUserId, due, status, createdBy, t.id]
    );
  });
}

const fillVars = (s: string, vars: Record<string, string>) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => vars[k] ?? '');

export async function matterEmailVars(tenantId: string, matterId: string): Promise<Record<string, string> | null> {
  const [m, ten, asg] = await Promise.all([
    queryOne<any>(`select * from matter where id=$1 and tenant_id=$2`, [matterId, tenantId]),
    queryOne<{ name: string }>(`select name from tenant where id=$1`, [tenantId]),
    queryOne<{ display_name: string | null; email: string }>(`select u.display_name, u.email from matter m join app_user u on u.id=m.assigned_to where m.id=$1 and m.tenant_id=$2`, [matterId, tenantId]).catch(() => null),
  ]);
  if (!m) return null;
  return buildMatterVars(m, ten?.name ?? 'Your firm', asg?.display_name ?? asg?.email ?? '');
}

/** Fire an EMAIL node: render the template, then draft into the ready-to-send queue (DRAFT) or
 *  actually send it (SEND, only when a recipient is known — otherwise it falls back to a draft). */
async function fireEmailNode(userId: string, tenantId: string, matterId: string, t: TaskTemplate): Promise<void> {
  if (!t.email_template_id) return;
  const tpl = await queryOne<{ name: string; subject_template: string | null; body_template: string; attach_doc_template_ids?: string[] | null }>(
    `select * from template where id=$1 and tenant_id=$2`,
    [t.email_template_id, tenantId]
  ).catch(() => null);
  if (!tpl) return;
  const vars = await matterEmailVars(tenantId, matterId);
  if (!vars) return;
  const subject = fillVars(tpl.subject_template || tpl.name, vars);
  const filled = fillVars(tpl.body_template, vars);
  const body = filled.includes('<') ? filled : `<p>${filled.replace(/\n/g, '<br>')}</p>`;
  let recipient: string | null = null;
  try {
    recipient = (await queryOne<{ email: string }>(
      `select email from matter_contact where matter_id=$1 and tenant_id=$2 and email is not null and email not like '%.invalid' order by (role='CLIENT') desc, last_seen_at desc limit 1`,
      [matterId, tenantId]
    ))?.email ?? null;
  } catch { /* no contacts table / rows */ }
  const wantsSend = t.send_mode === 'SEND' && !!recipient;
  const draft = await createDraftMessage(userId, subject, body, wantsSend && recipient ? [recipient] : []).catch(() => null);
  if (!draft?.id) return;
  // The killer combo: generate and attach every document the TEMPLATE carries (a "Client care
  // letter" template always sends the letter). Never fail silently — if a document can't be
  // generated/attached, or the total is over the size ceiling, flag it and (below) hold any
  // auto-send back as a draft for a human.
  let attachWarning: string | null = null;
  let filePasswordNote = '';
  const attachIds = (tpl.attach_doc_template_ids ?? []).filter(Boolean);
  if (attachIds.length) {
    try {
      const isPremium = await isPremiumTenant(tenantId).catch(() => false);
      const files: Array<{ fileName: string; buffer: Buffer }> = [];
      for (const dtid of attachIds) files.push(await generateTemplateForMatter({ userId, tenantId } as SessionUser, matterId, dtid, isPremium));
      const total = files.reduce((n, f) => n + f.buffer.length, 0);
      if (total > MAX_ATTACH_TOTAL) {
        attachWarning = `attachments too large (${(total / 1048576).toFixed(1)} MB, limit ${Math.round(MAX_ATTACH_TOTAL / 1048576)} MB) — email held without them`;
      } else if (await getPolicy(tenantId, 'protectOutgoingFiles')) {
        // Firm policy: the files travel inside a password-protected zip; the password goes to the client on its own channel first.
        const bundle = await protectFiles(files, `${(vars.matterRef ?? 'documents').replace(/[^A-Za-z0-9-]+/g, '-')}-documents.zip`);
        await addAttachmentToMessage(userId, draft.id, bundle.fileName, bundle.buffer, bundle.contentType);
        if (wantsSend) {
          try { await sendFilePassword(tenantId, matterId, bundle); }
          catch (err) { attachWarning = `the file password could not be sent to the client (${err instanceof Error ? err.message : String(err)}) — email held; the password is ${bundle.password}`; }
        } else {
          attachWarning = null;
          filePasswordNote = ` · zip password (tell the client separately): ${bundle.password}`;
        }
      } else {
        for (const f of files) await addAttachmentToMessage(userId, draft.id, f.fileName, f.buffer, DOCX_CT);
      }
    } catch {
      attachWarning = 'one or more documents could not be attached — email held for review';
    }
  }
  // An auto-send that was meant to carry documents but couldn't must NOT leave silently:
  // downgrade it to a flagged draft so a human sees the problem.
  const send = wantsSend && !attachWarning;
  const flag = attachWarning ? ` · ⚠ ${attachWarning}` : '';
  if (send) {
    // Don't fire instantly — park it on the deferred-send queue (~20 min) so a human
    // can catch/cancel the auto-update before it leaves. The worker sends it when due.
    await scheduleSend({ tenantId, userId, matterId, graphMessageId: draft.id, subject, recipient, source: 'WORKFLOW' }).catch(() => {});
    await addDraftReady({ tenantId, matterId, dedupKey: `wfemail:${t.id}`, title: `Update email scheduled — ${tpl.name}`, detail: subject, graphMessageId: draft.id }).catch(() => {});
  } else {
    await addDraftReady({ tenantId, matterId, dedupKey: `wfemail:${t.id}`, title: attachWarning ? `Email needs attention — ${tpl.name}` : `Email drafted — ${tpl.name}`, detail: subject + flag + filePasswordNote, graphMessageId: draft.id }).catch(() => {});
  }
}

/** Fire a DOC node: fill the configured doc template into a real .docx and file it in the
 *  matter's Case files, then surface it on the worklist so the fee-earner sees it landed. */
async function fireDocNode(userId: string, tenantId: string, matterId: string, t: TaskTemplate): Promise<void> {
  if (!t.doc_template_id) return;
  const matter = await queryOne<{ folder_path: string | null }>(`select folder_path from matter where id=$1 and tenant_id=$2`, [matterId, tenantId]).catch(() => null);
  if (!matter?.folder_path) return;
  try {
    const isPremium = await isPremiumTenant(tenantId).catch(() => false);
    const { buffer, fileName } = await generateTemplateForMatter({ userId, tenantId } as SessionUser, matterId, t.doc_template_id, isPremium);
    // Into the matter's own drive — a generated document belongs with the case,
    // not in the drive of whoever happened to trigger the stage change.
    await uploadToMatterFolder(await driveUserFor(tenantId, matterId, userId), matter.folder_path, fileName, buffer);
    await addDraftReady({ tenantId, matterId, dedupKey: `wfdoc:${t.id}`, title: `Document generated — ${t.detail}`, detail: fileName }).catch(() => {});
  } catch { /* best-effort — a failed generation never breaks the stage change */ }
}

/** A matter reached `stage` — create its (not-yet-created) templates, blocking any with an
 *  unfinished prerequisite. Called from onStageAdvanced. */
export async function instantiateStageTemplates(user: SessionUser, matterId: string, stage: string): Promise<number> {
  // Stage steps are read from the templates by the matter page; they are not tasks for a
  // person. The task list holds only what a conveyancer has to do.
  if (!STAGE_TASKS_ENABLED) return 0;
  try {
    const templates = await selectTemplates('where tenant_id = $1 and stage = $2 and active = true order by sort_order', [user.tenantId, stage]);
    if (!templates.length) return 0;

    const existing = new Set(
      (await query<{ template_id: string }>(`select template_id from matter_task where matter_id = $1 and template_id is not null`, [matterId])).map((r) => r.template_id)
    );
    const doneIds = new Set(
      (await query<{ template_id: string }>(`select template_id from matter_task where matter_id = $1 and template_id is not null and status = 'DONE'`, [matterId])).map((r) => r.template_id)
    );
    const edges = await query<TaskEdge>(`select from_template_id, to_template_id from task_template_edge where tenant_id = $1`, [user.tenantId]);
    const prereqs: Record<string, string[]> = {};
    for (const e of edges) (prereqs[e.to_template_id] ??= []).push(e.from_template_id);

    let created = 0;
    for (const t of templates) {
      if (existing.has(t.id)) continue;
      const blocked = (prereqs[t.id] ?? []).some((d) => !doneIds.has(d));
      if (t.node_kind === 'EMAIL') {
        // Fire now if unblocked; track state via a hidden EMAIL row (DONE = fired, BLOCKED = waiting).
        if (!blocked) await fireEmailNode(user.userId, user.tenantId, matterId, t);
        await createTemplateTask(user.tenantId, matterId, user.userId, { ...t, type: 'EMAIL' }, null, null, blocked ? 'BLOCKED' : 'DONE');
      } else if (t.node_kind === 'DOC') {
        // Generate now if unblocked; a hidden DOC row records fired (DONE) / waiting (BLOCKED).
        if (!blocked) await fireDocNode(user.userId, user.tenantId, matterId, t);
        await createTemplateTask(user.tenantId, matterId, user.userId, { ...t, type: 'DOC' }, null, null, blocked ? 'BLOCKED' : 'DONE');
      } else {
        const { assignee, assigneeUserId } = await resolveAssignee(user.tenantId, matterId, t);
        await createTemplateTask(user.tenantId, matterId, user.userId, t, assignee, assigneeUserId, blocked ? 'BLOCKED' : 'OPEN');
      }
      created += 1;
    }
    // One audit row per stage move, not per task: four tasks appearing because a matter
    // reached Searches is a single thing that happened, and N rows would be noise.
    if (created) {
      await writeAudit({
        tenantId: user.tenantId,
        matterId,
        actorUserId: user.userId,
        actionType: 'WORKFLOW_TASKS_CREATED',
        actionStatus: 'SUCCESS',
        payload: { stage, count: created },
      }).catch(() => {});
    }
    return created;
  } catch {
    return 0; // no workflow / not migrated — never break a stage change
  }
}

/** A workflow task was completed — open (or, for email nodes, fire) any dependents whose
 *  prerequisites are now all DONE. */
export async function unblockDependents(user: { userId: string; tenantId: string }, matterId: string, completedTemplateId: string | null): Promise<void> {
  if (!completedTemplateId) return;
  const tenantId = user.tenantId;
  try {
    const deps = await query<{ to_template_id: string }>(
      `select to_template_id from task_template_edge where tenant_id = $1 and from_template_id = $2`,
      [tenantId, completedTemplateId]
    );
    if (!deps.length) return;
    const doneIds = new Set(
      (await query<{ template_id: string }>(`select template_id from matter_task where matter_id = $1 and template_id is not null and status = 'DONE'`, [matterId])).map((r) => r.template_id)
    );
    const edges = await query<TaskEdge>(`select from_template_id, to_template_id from task_template_edge where tenant_id = $1`, [tenantId]);
    const prereqs: Record<string, string[]> = {};
    for (const e of edges) (prereqs[e.to_template_id] ??= []).push(e.from_template_id);
    // Look up node kind for the dependents (fallback to TASK pre-migration 043).
    const depIds = deps.map((d) => d.to_template_id);
    let byId: Record<string, TaskTemplate> = {};
    try {
      const rows = await selectTemplates('where tenant_id = $1 and id = any($2::uuid[])', [tenantId, depIds]);
      byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    } catch { /* email cols absent — treat all as TASK */ }
    for (const d of deps) {
      const allDone = (prereqs[d.to_template_id] ?? []).every((p) => doneIds.has(p));
      if (!allDone) continue;
      const t = byId[d.to_template_id];
      if (t?.node_kind === 'EMAIL') {
        await fireEmailNode(user.userId, tenantId, matterId, t);
        await query(`update matter_task set status = 'DONE', updated_at = now() where matter_id = $1 and template_id = $2 and status = 'BLOCKED'`, [matterId, d.to_template_id]);
      } else if (t?.node_kind === 'DOC') {
        await fireDocNode(user.userId, tenantId, matterId, t);
        await query(`update matter_task set status = 'DONE', updated_at = now() where matter_id = $1 and template_id = $2 and status = 'BLOCKED'`, [matterId, d.to_template_id]);
      } else {
        await query(`update matter_task set status = 'OPEN', updated_at = now() where matter_id = $1 and template_id = $2 and status = 'BLOCKED'`, [matterId, d.to_template_id]);
      }
    }
  } catch {
    /* best-effort */
  }
}
