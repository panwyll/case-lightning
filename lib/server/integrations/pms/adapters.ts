/**
 * Production wiring for Clio and Actionstep: the Postgres token, mirror and write-back stores, the firm's connection,
 * and the dependency bundle the routes and the cron use. Every query is keyed on (firm, system).
 */
import { linkToSameCase } from '../../case-candidates';
import { config } from '../../config';
import { decryptSecret, encryptSecret } from '../../crypto';
import { query, queryOne, runAsSystem } from '../../db';
import { putBlob } from '../../blob-store';
import { enrolIfUntracked } from '../../engine/enrol';
import type { EngineEvent } from '../../engine/types';
import { paths } from '../../../paths';
import type { PmsTokenStore } from './http';
import { TRACK, sideOf, transactionTypeOf } from './mapping';
import { syncPms, type PmsMirrorRef, type PmsMirrorStore, type PmsProgress, type PmsSyncDeps } from './sync';
import { PMS_LABEL, pmsApiWith } from './systems';
import { PmsError } from './types';
import type { PmsApi, PmsDocument, PmsMatter, PmsParty, PmsStaff, PmsSyncSummary, PmsSystemKey, PmsTokens } from './types';
import { writeBackToPms, type PmsWritebackOptions, type PmsWritebackStore } from './writeback';

const engineModule = () => import('../../engine/adapters');

// ───────────────────────────── tokens and the connection ─────────────────────────────

export class PgPmsTokenStore implements PmsTokenStore {
  async load(tenantId: string, system: PmsSystemKey): Promise<PmsTokens | null> {
    const r = await runAsSystem(() => queryOne<{ tokens_enc: string | null; api_base_url: string | null }>(`select tokens_enc, api_base_url from pms_connection where tenant_id = $1 and system = $2 and status <> 'DISCONNECTED'`, [tenantId, system]));
    if (!r?.tokens_enc) return null;
    const t = JSON.parse(decryptSecret(r.tokens_enc)) as PmsTokens;
    return { ...t, apiBaseUrl: t.apiBaseUrl ?? r.api_base_url };
  }
  async save(tenantId: string, system: PmsSystemKey, t: PmsTokens): Promise<void> {
    await runAsSystem(() => query(
      `insert into pms_connection (tenant_id, system, tokens_enc, api_base_url, status, status_detail, updated_at) values ($1,$2,$3,$4,'CONNECTED',null,now())
       on conflict (tenant_id, system) do update set tokens_enc = excluded.tokens_enc, api_base_url = coalesce(excluded.api_base_url, pms_connection.api_base_url), status = 'CONNECTED', status_detail = null, updated_at = now()`,
      [tenantId, system, encryptSecret(JSON.stringify(t)), t.apiBaseUrl ?? null]
    ));
  }
  async markDisconnected(tenantId: string, system: PmsSystemKey, reason: string): Promise<void> {
    await runAsSystem(() => query(`update pms_connection set status = 'ERROR', status_detail = $3, updated_at = now() where tenant_id = $1 and system = $2`, [tenantId, system, `Connect ${PMS_LABEL[system]} again: ${reason}`.slice(0, 500)]));
  }
}

export interface PmsConnectionRow {
  system: PmsSystemKey;
  status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  statusDetail: string | null;
  accountName: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastSyncDetail: PmsSyncSummary | null;
  practiceAreas: string[];
  writeback: PmsWritebackOptions;
  createCases: boolean;
}

export async function pmsConnection(tenantId: string, system: PmsSystemKey): Promise<PmsConnectionRow | null> {
  const r = await runAsSystem(() => queryOne<{ status: PmsConnectionRow['status']; status_detail: string | null; account_name: string | null; connected_at: Date | null; last_sync_at: Date | null; last_sync_detail: PmsSyncSummary | null; practice_areas: string[] | null; documents_writeback: boolean; notes_writeback: boolean; emails_writeback: boolean; tasks_writeback: boolean; create_cases: boolean }>(
    `select status, status_detail, account_name, connected_at, last_sync_at, last_sync_detail, practice_areas, documents_writeback, notes_writeback, emails_writeback, tasks_writeback, create_cases
       from pms_connection where tenant_id = $1 and system = $2`, [tenantId, system])).catch(() => null);
  if (!r) return null;
  return {
    system, status: r.status, statusDetail: r.status_detail, accountName: r.account_name,
    connectedAt: r.connected_at?.toISOString() ?? null, lastSyncAt: r.last_sync_at?.toISOString() ?? null, lastSyncDetail: r.last_sync_detail,
    practiceAreas: r.practice_areas ?? [],
    writeback: { documents: r.documents_writeback, notes: r.notes_writeback, emails: r.emails_writeback, tasks: r.tasks_writeback },
    createCases: r.create_cases,
  };
}

export async function setPmsConnectionMeta(tenantId: string, system: PmsSystemKey, meta: { accountId?: string | null; accountName?: string | null; connectedBy?: string | null; practiceAreas?: string[]; writeback?: Partial<PmsWritebackOptions>; createCases?: boolean }): Promise<void> {
  const w = meta.writeback ?? {};
  await runAsSystem(() => query(
    `update pms_connection set account_id = coalesce($3, account_id), account_name = coalesce($4, account_name), connected_by = coalesce($5, connected_by),
            connected_at = case when $5::uuid is not null then now() else coalesce(connected_at, now()) end,
            practice_areas = coalesce($6::text[], practice_areas),
            documents_writeback = coalesce($7, documents_writeback), notes_writeback = coalesce($8, notes_writeback),
            emails_writeback = coalesce($9, emails_writeback), tasks_writeback = coalesce($10, tasks_writeback),
            create_cases = coalesce($11, create_cases), updated_at = now()
      where tenant_id = $1 and system = $2`,
    [tenantId, system, meta.accountId ?? null, meta.accountName ?? null, meta.connectedBy ?? null, meta.practiceAreas ?? null, w.documents ?? null, w.notes ?? null, w.emails ?? null, w.tasks ?? null, meta.createCases ?? null]
  ));
}

/** Forget the tokens. The cases already here stay, linked, and pick up where they left off if the firm connects again. */
export async function disconnectPms(tenantId: string, system: PmsSystemKey): Promise<void> {
  await runAsSystem(() => query(`update pms_connection set status = 'DISCONNECTED', status_detail = null, tokens_enc = null, syncing_until = null, updated_at = now() where tenant_id = $1 and system = $2`, [tenantId, system]));
}

/** Every connected firm, the longest since its last sync first, so that none is always left out when time is short. */
export async function connectedPmsFirms(): Promise<Array<{ tenantId: string; system: PmsSystemKey }>> {
  const rows = await runAsSystem(() => query<{ tenant_id: string; system: PmsSystemKey }>(`select tenant_id, system from pms_connection where status = 'CONNECTED' order by last_sync_at asc nulls first`)).catch(() => []);
  return rows.map((r) => ({ tenantId: r.tenant_id, system: r.system }));
}

/** The system this firm is connected to, if any (a firm keeps its cases in one). */
export async function connectedPmsFor(tenantId: string): Promise<PmsSystemKey | null> {
  const r = await runAsSystem(() => queryOne<{ system: PmsSystemKey }>(`select system from pms_connection where tenant_id = $1 and status = 'CONNECTED' order by connected_at desc nulls last limit 1`, [tenantId])).catch(() => null);
  return r?.system ?? null;
}

export function pmsApi(tenantId: string, system: PmsSystemKey): PmsApi {
  return pmsApiWith(system, tenantId, new PgPmsTokenStore());
}

// ───────────────────────────── the mirror ─────────────────────────────

const SOURCE: Record<PmsSystemKey, string> = { clio: 'CLIO', actionstep: 'ACTIONSTEP' };
const CONTACT_ROLE: Record<PmsParty['role'], string> = { client: 'CLIENT', other_side: 'OTHER_PARTY', other_side_solicitor: 'OTHER_SOLICITOR', agent: 'AGENT', lender: 'LENDER', broker: 'OTHER', other: 'OTHER' };

export class PgPmsWritebackStore implements PmsWritebackStore {
  async options(tenantId: string, system: PmsSystemKey): Promise<PmsWritebackOptions> {
    const c = await pmsConnection(tenantId, system);
    return c?.status === 'CONNECTED' ? c.writeback : { documents: false, notes: false, emails: false, tasks: false };
  }
  async outgoingDocuments(tenantId: string, matterId: string) {
    return runAsSystem(() => query<{ id: string; fileName: string; docType: string | null }>(
      `select id, file_name as "fileName", doc_type as "docType" from document
        where tenant_id = $1 and matter_id = $2 and pms_document_id is null and source_type not in ('CLIO', 'ACTIONSTEP') and superseded_at is null
        order by created_at limit 25`, [tenantId, matterId]));
  }
  async documentBytes(tenantId: string, documentId: string) {
    const { fileBytes } = await import('../../engine/file-finder');
    return runAsSystem(() => fileBytes(tenantId, documentId));
  }
  async documentSent(tenantId: string, system: PmsSystemKey, matterId: string, documentId: string, externalId: string): Promise<void> {
    // Stamped with the system's id, and marked seen: the next sync finds it already here and never mirrors it back.
    await runAsSystem(() => query(`update document set pms_document_id = $3 where id = $2 and tenant_id = $1 and pms_document_id is null`, [tenantId, documentId, externalId]));
    await this.mark(tenantId, system, matterId, 'document_out', documentId, externalId);
    await runAsSystem(() => query(`insert into pms_applied (tenant_id, system, matter_id, kind, external_id, detail) values ($1,$2,$3,'document',$4,'written by CONVEYi') on conflict do nothing`, [tenantId, system, matterId, externalId]));
  }
  async unnotedEvents(tenantId: string, system: PmsSystemKey, matterId: string, types: string[]): Promise<EngineEvent[]> {
    const rows = await runAsSystem(() => query<{ id: string; seq: string; type: string; actor: string; payload: Record<string, unknown>; created_at: Date }>(
      `select e.id, e.seq::text as seq, e.type, e.actor, e.payload, e.created_at from matter_event e
        where e.tenant_id = $1 and e.matter_id = $2 and e.type = any($3::text[])
          and not exists (select 1 from pms_applied a where a.tenant_id = $1 and a.system = $4 and a.kind = 'note_out' and a.external_id = e.id::text)
        order by e.seq limit 50`, [tenantId, matterId, types, system]));
    return rows.map((r) => ({ id: r.id, seq: Number(r.seq), type: r.type, actor: r.actor, payload: r.payload, createdAt: r.created_at.toISOString(), tenantId, matterId }) as unknown as EngineEvent);
  }
  async outgoingEmails(tenantId: string, system: PmsSystemKey, matterId: string) {
    const rows = await runAsSystem(() => query<{ id: string; at: Date; subject: string | null; body: string | null; address: string | null; from_email: string | null }>(
      `select c.id, c.created_at as at, c.subject, c.body, c.address, u.email as from_email
         from client_message c left join matter m on m.id = c.matter_id left join app_user u on u.id = m.assigned_to
        where c.tenant_id = $1 and c.matter_id = $2 and c.direction = 'OUT' and c.channel = 'email' and c.status = 'SENT'
          and not exists (select 1 from pms_applied a where a.tenant_id = $1 and a.system = $3 and a.kind = 'email_out' and a.external_id = c.id::text)
        order by c.created_at limit 25`, [tenantId, matterId, system]));
    return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), subject: r.subject ?? '', text: r.body ?? '', to: r.address, from: r.from_email }));
  }
  async decisionTasks(tenantId: string, system: PmsSystemKey, matterId: string) {
    const rows = await runAsSystem(() => query<{ event_id: string; task_id: string | null; done: boolean }>(
      `select a.external_id as event_id, a.detail as task_id,
              exists (select 1 from pms_applied d where d.tenant_id = a.tenant_id and d.system = a.system and d.kind = 'task_done' and d.external_id = a.external_id) as done
         from pms_applied a where a.tenant_id = $1 and a.system = $2 and a.matter_id = $3 and a.kind = 'task_out'`, [tenantId, system, matterId]));
    return rows.filter((r) => r.task_id).map((r) => ({ eventId: r.event_id, taskId: r.task_id!, done: r.done }));
  }
  async mark(tenantId: string, system: PmsSystemKey, matterId: string, kind: string, externalId: string, detail?: string | null): Promise<void> {
    await runAsSystem(() => query(`insert into pms_applied (tenant_id, system, matter_id, kind, external_id, detail) values ($1,$2,$3,$4,$5,$6) on conflict do nothing`, [tenantId, system, matterId, kind, externalId, detail ?? null]));
  }
  async assigneeFor(tenantId: string, system: PmsSystemKey, matterId: string): Promise<string | null> {
    const m = await runAsSystem(() => queryOne<{ email: string | null }>(`select u.email from matter m join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.id = $1 and m.tenant_id = $2`, [matterId, tenantId]));
    if (!m?.email) return null;
    const staff = await pmsApi(tenantId, system).staff().catch(() => [] as PmsStaff[]);
    return staff.find((s) => s.email?.toLowerCase() === m.email!.toLowerCase())?.id ?? null;
  }
  decisionLink(eventId: string): string {
    return `${config.appUrl}${paths.decision(eventId)}`;
  }
}

export class PgPmsMirrorStore implements PmsMirrorStore {
  readonly writeback = new PgPmsWritebackStore();

  async upsertMatter(tenantId: string, system: PmsSystemKey, m: PmsMatter, extras: { assignedTo: string | null; createdBy: string | null; clientNames: string[]; label: string }): Promise<{ matterId: string; created: boolean; linked: boolean }> {
    const side = sideOf(m) ?? 'purchase';
    const res = await runAsSystem(async () => {
      let existing = await queryOne<{ id: string }>(`select id from matter where tenant_id = $1 and pms_system = $2 and pms_matter_id = $3`, [tenantId, system, m.id]);
      let linked = false;
      // Already here from the mailbox (or opened before the system was connected)? The same case: link it, make no second.
      if (!existing) {
        const same = await linkToSameCase(tenantId, { address: m.propertyAddress, postcode: m.postcode, names: extras.clientNames, refs: [m.number].filter(Boolean) }, { column: 'pms_matter_id', id: m.id, system: extras.label, firmRef: m.number, pmsSystem: system }).catch(() => null);
        if (same) { existing = { id: same }; linked = true; }
      }
      if (existing) {
        await query(
          `update matter set property_address = coalesce($3, property_address), assigned_to = coalesce($4, assigned_to), firm_ref = coalesce(firm_ref, $5),
                  pms_synced_at = now(), updated_at = now(), status = case when status = 'CLOSED' then 'OPEN' else status end
            where id = $1 and tenant_id = $2`,
          [existing.id, tenantId, m.propertyAddress, extras.assignedTo, m.number]
        );
        return { matterId: existing.id, created: false, linked };
      }
      // created_by is NOT NULL: the firm's first admin when the fee earner has no account here.
      const creator = extras.createdBy ?? (await queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 order by (role = 'ADMIN') desc, created_at asc limit 1`, [tenantId]))?.id;
      if (!creator) throw new Error('No user in this firm to own the mirrored case.');
      const buyers = side === 'purchase' ? extras.clientNames : [];
      const sellers = side === 'sale' ? extras.clientNames : [];
      const r = await queryOne<{ id: string }>(
        `insert into matter (tenant_id, matter_ref, property_address, buyer_names, seller_names, status, stage, track, created_by, assigned_to, firm_ref, pms_system, pms_matter_id, pms_synced_at, notes)
         values ($1,$2,$3,$4,$5,'OPEN','INSTRUCTION',$6,$7,$8,$9,$10,$11,now(),$12)
         on conflict (tenant_id, matter_ref) do update set pms_system = excluded.pms_system, pms_matter_id = excluded.pms_matter_id, pms_synced_at = now()
         returning id`,
        [tenantId, m.number, m.propertyAddress ?? m.description ?? m.number, buyers, sellers, TRACK[side], creator, extras.assignedTo, m.number, system, m.id, `Mirrored from ${extras.label}: ${m.description}`.slice(0, 500)]
      );
      return { matterId: r!.id, created: true, linked: false };
    });
    if (res.created) {
      // A matter the firm has had for more than a couple of days is under way: placed from its files before anything is sent.
      const underWay = !!m.createdAt && Date.now() - Date.parse(m.createdAt) > 2 * 86_400_000;
      await enrolIfUntracked(tenantId, res.matterId, extras.createdBy ?? 'system', { placing: underWay ? `Taken on from ${extras.label} part-way through` : null, transactionType: transactionTypeOf(m) }).catch(() => {});
    }
    return res;
  }

  async matterByExternalId(tenantId: string, system: PmsSystemKey, externalId: string): Promise<PmsMirrorRef | null> {
    const r = await runAsSystem(() => queryOne<{ id: string }>(`select id from matter where tenant_id = $1 and pms_system = $2 and pms_matter_id = $3`, [tenantId, system, externalId]));
    return r ? { matterId: r.id, externalId } : null;
  }

  async upsertContacts(tenantId: string, system: PmsSystemKey, matterId: string, parties: PmsParty[]): Promise<void> {
    const source = SOURCE[system];
    await runAsSystem(async () => {
      for (const p of parties) {
        // matter_contact is keyed on email; a party without one keeps a stable placeholder rather than being dropped.
        const email = p.email ?? `${p.id}@${system}.party`;
        await query(
          `insert into matter_contact (tenant_id, matter_id, email, name, role, source, phone, pms_contact_id, last_seen_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,now())
           on conflict (matter_id, email) do update set name = coalesce(excluded.name, matter_contact.name),
                 role = case when matter_contact.role = 'UNKNOWN' or matter_contact.source = $6 then excluded.role else matter_contact.role end,
                 phone = case when matter_contact.phone is null or matter_contact.source = $6 then coalesce(excluded.phone, matter_contact.phone) else matter_contact.phone end,
                 source = case when matter_contact.source is null or matter_contact.source like 'EMAIL%' then $6 else matter_contact.source end,
                 pms_contact_id = excluded.pms_contact_id, last_seen_at = now()`,
          [tenantId, matterId, email, p.name || null, CONTACT_ROLE[p.role] ?? 'OTHER', source, p.phone, p.id]
        );
      }
    });
  }

  async upsertDocument(tenantId: string, system: PmsSystemKey, matterId: string, d: PmsDocument, fetchBytes: () => Promise<{ bytes: Buffer; mimeType: string | null; fileName: string | null }>): Promise<{ documentId: string; created: boolean }> {
    return runAsSystem(async () => {
      const existing = await queryOne<{ id: string }>(`select id from document where tenant_id = $1 and pms_document_id = $2`, [tenantId, d.id]);
      if (existing) return { documentId: existing.id, created: false };
      // The bytes first: a busy moment there means trying again at the next sync, not a row that never gets its file.
      let file: { bytes: Buffer; mimeType: string | null } | null = null;
      try { file = await fetchBytes(); } catch (err) { if (err instanceof PmsError && err.retryable) throw err; }
      const docType = (d.folder ?? 'CASE_FILE').toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 60);
      const r = await queryOne<{ id: string }>(
        `insert into document (tenant_id, matter_id, source_type, storage_path, file_name, mime_type, size_bytes, doc_type, pms_document_id, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10::timestamptz, now())) returning id`,
        [tenantId, matterId, SOURCE[system], `${system}://${d.matterId}/${d.id}`, d.name, d.mimeType, d.sizeBytes, docType, d.id, d.createdAt]
      );
      // Keep the bytes: a decision has to show the document it cites, whatever happens to it there later.
      try {
        if (file) await putBlob(tenantId, r!.id, file.bytes, { mime: file.mimeType ?? d.mimeType });
      } catch { /* the row stands; the panel says the file could not be fetched */ }
      return { documentId: r!.id, created: true };
    });
  }

  async staffToUser(tenantId: string, staff: PmsStaff | null): Promise<string | null> {
    if (staff?.email) {
      const r = await runAsSystem(() => queryOne<{ id: string }>(`select id from app_user where tenant_id = $1 and lower(email) = lower($2) and access_removed_at is null`, [tenantId, staff.email!])).catch(() => null);
      if (r) return r.id;
    }
    const name = staff?.name?.trim().replace(/\s+/g, ' ');
    if (!name) return null;
    const rows = await runAsSystem(() => query<{ id: string }>(`select id from app_user where tenant_id = $1 and lower(regexp_replace(trim(display_name), '\\s+', ' ', 'g')) = lower($2) limit 2`, [tenantId, name])).catch(() => []);
    return rows.length === 1 ? rows[0].id : null;
  }

  async seen(tenantId: string, system: PmsSystemKey, kind: string, externalId: string): Promise<boolean> {
    return !!(await runAsSystem(() => queryOne(`select 1 from pms_applied where tenant_id = $1 and system = $2 and kind = $3 and external_id = $4`, [tenantId, system, kind, externalId])));
  }
  async markSeen(tenantId: string, system: PmsSystemKey, matterId: string | null, kind: string, externalId: string, detail?: string | null): Promise<void> {
    await runAsSystem(() => query(`insert into pms_applied (tenant_id, system, matter_id, kind, external_id, detail) values ($1,$2,$3,$4,$5,$6) on conflict do nothing`, [tenantId, system, matterId, kind, externalId, detail ?? null]));
  }
  async mattersWatermark(tenantId: string, system: PmsSystemKey): Promise<string | null> {
    const r = await runAsSystem(() => queryOne<{ matters_since: Date | null }>(`select matters_since from pms_connection where tenant_id = $1 and system = $2`, [tenantId, system]));
    return r?.matters_since?.toISOString() ?? null;
  }
  async setMattersWatermark(tenantId: string, system: PmsSystemKey, iso: string): Promise<void> {
    await runAsSystem(() => query(`update pms_connection set matters_since = $3, updated_at = now() where tenant_id = $1 and system = $2`, [tenantId, system, iso]));
  }
  async mirrors(tenantId: string, system: PmsSystemKey): Promise<PmsMirrorRef[]> {
    const rows = await runAsSystem(() => query<{ id: string; pms_matter_id: string }>(`select id, pms_matter_id from matter where tenant_id = $1 and pms_system = $2 and pms_matter_id is not null and status not in ('CLOSED', 'MERGED')`, [tenantId, system]));
    return rows.map((r) => ({ matterId: r.id, externalId: r.pms_matter_id }));
  }
  async progress(tenantId: string, system: PmsSystemKey): Promise<PmsProgress> {
    const r = await runAsSystem(() => queryOne<{ matters_cursor: string | null; matters_cursor_from: Date | null; documents_since: Date | null }>(`select matters_cursor, matters_cursor_from, documents_since from pms_connection where tenant_id = $1 and system = $2`, [tenantId, system]));
    return { mattersCursor: r?.matters_cursor ?? null, mattersCursorFrom: r?.matters_cursor_from?.toISOString() ?? null, documentsSince: r?.documents_since?.toISOString() ?? null };
  }
  async saveProgress(tenantId: string, system: PmsSystemKey, p: Partial<PmsProgress>): Promise<void> {
    await runAsSystem(() => query(
      `update pms_connection set matters_cursor = case when $3 then $4 else matters_cursor end, matters_cursor_from = case when $3 then $5::timestamptz else matters_cursor_from end,
              documents_since = coalesce($6::timestamptz, documents_since), updated_at = now()
        where tenant_id = $1 and system = $2`,
      [tenantId, system, p.mattersCursor !== undefined, p.mattersCursor ?? null, p.mattersCursorFrom ?? null, p.documentsSince ?? null]
    ));
  }
  async filesListed(tenantId: string, system: PmsSystemKey): Promise<Set<string>> {
    // A case closed here is not read, so if it opens again its files are listed in full once more.
    await runAsSystem(() => query(`delete from pms_applied a using matter m where a.tenant_id = $1 and a.system = $2 and a.kind = 'files_listed' and m.id = a.matter_id and m.status in ('CLOSED', 'MERGED')`, [tenantId, system]));
    const rows = await runAsSystem(() => query<{ external_id: string }>(`select external_id from pms_applied where tenant_id = $1 and system = $2 and kind = 'files_listed'`, [tenantId, system]));
    return new Set(rows.map((r) => r.external_id));
  }
  async markFilesListed(tenantId: string, system: PmsSystemKey, matterId: string, externalId: string): Promise<void> {
    await this.markSeen(tenantId, system, matterId, 'files_listed', externalId);
  }
  async practiceAreas(tenantId: string, system: PmsSystemKey): Promise<string[]> {
    return (await pmsConnection(tenantId, system))?.practiceAreas ?? [];
  }
  async recordSync(tenantId: string, system: PmsSystemKey, s: PmsSyncSummary): Promise<void> {
    await runAsSystem(() => query(`update pms_connection set last_sync_at = now(), last_sync_detail = $3::jsonb, updated_at = now() where tenant_id = $1 and system = $2`, [tenantId, system, JSON.stringify(s)]));
  }
}

/** The dependency bundle the sync, the routes and the cron use. */
export async function pmsSyncDeps(tenantId: string, system: PmsSystemKey): Promise<PmsSyncDeps> {
  const { engine } = await engineModule();
  return {
    api: pmsApi(tenantId, system),
    store: new PgPmsMirrorStore(),
    engine: engine(),
    label: PMS_LABEL[system],
    systemUserId: null,
    log: (msg, detail) => console.warn(`[${system}] ${msg}`, detail instanceof Error ? detail.message : detail ?? ''),
    ingest: async (t, m, d) => (await import('../../engine/ingest-hook')).ingestFiledDocument(t, m, d),
  };
}

/** How long one sync of one firm may run: long enough for a page of matters at the system's peak rate limit. */
export const PMS_SYNC_BUDGET_MS = 120_000;

/**
 * One sync of a firm, within `budgetMs`, and never two at once: null when one is already running. The claim lapses by
 * itself, so a run cut off part-way never blocks the firm for long.
 */
export async function runPmsSync(tenantId: string, system: PmsSystemKey, opts: { full?: boolean; mattersOnly?: boolean; budgetMs?: number } = {}): Promise<PmsSyncSummary | null> {
  const budget = opts.budgetMs ?? PMS_SYNC_BUDGET_MS;
  const claimed = await runAsSystem(() => queryOne(
    `update pms_connection set syncing_until = now() + make_interval(secs => $3) where tenant_id = $1 and system = $2 and status = 'CONNECTED' and (syncing_until is null or syncing_until < now()) returning 1 as ok`,
    [tenantId, system, Math.ceil(budget / 1000) + 90]
  ));
  if (!claimed) return null;
  try {
    return await syncPms(await pmsSyncDeps(tenantId, system), tenantId, { full: opts.full, mattersOnly: opts.mattersOnly, deadline: Date.now() + budget });
  } finally {
    await runAsSystem(() => query(`update pms_connection set syncing_until = null where tenant_id = $1 and system = $2`, [tenantId, system])).catch(() => {});
  }
}

/**
 * Write-back as it happens: after the engine records something on a case mirrored from Clio or Actionstep, what the
 * firm has turned on goes at once, not at the next sync (which still catches up anything this misses). Never throws.
 */
export async function pmsWriteBackNow(tenantId: string, matterId: string): Promise<void> {
  const m = await runAsSystem(() => queryOne<{ pms_system: PmsSystemKey | null; pms_matter_id: string | null }>(`select pms_system, pms_matter_id from matter where id = $1 and tenant_id = $2`, [matterId, tenantId])).catch(() => null);
  if (!m?.pms_system || !m.pms_matter_id) return;
  const store = new PgPmsWritebackStore();
  const o = await store.options(tenantId, m.pms_system);
  if (!o.documents && !o.notes && !o.emails && !o.tasks) return;
  const { engine } = await engineModule();
  const state = await engine().getState(tenantId, matterId).catch(() => null);
  await writeBackToPms(pmsApi(tenantId, m.pms_system), store, tenantId, { matterId, externalId: m.pms_matter_id }, state, (msg, d) => console.warn(`[${m.pms_system}] ${msg}`, d instanceof Error ? d.message : d ?? ''));
}
