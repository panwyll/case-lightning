/**
 * Clio and Actionstep as the firm's case system (lib/server/integrations/case-system.ts): a case a person opens in
 * CONVEYi is opened there too, as a matter (Clio) or action (Actionstep) of the practice area the firm chose, with the
 * client as its contact and the fee earner as responsible. On only when the firm turns it on and has picked the area.
 */
import { query, runAsSystem, queryOne } from '../../db';
import type { CaseSystem, NewCase } from '../case-system';
import { splitName } from '../clio/mapping';
import { PMS_LABEL } from './systems';
import type { PmsNewMatter, PmsSystemKey } from './types';

/** What the system is sent for a new case. */
export function newMatterOf(c: NewCase, practiceAreaId: string | null): PmsNewMatter {
  const side = c.side === 'sale' ? 'Sale' : c.side === 'remortgage' ? 'Remortgage' : 'Purchase';
  const client = splitName(c.clientNames[0] ?? '');
  return {
    reference: c.reference,
    description: c.propertyAddress ? `${side} of ${c.propertyAddress}` : `${side}: ${c.reference}`,
    practiceAreaId,
    clientFirstName: client.first,
    clientLastName: c.clientNames[0] ? client.last : 'Client',
    clientEmail: c.clientEmail,
    responsibleEmail: c.feeEarnerEmail,
  };
}

async function settingsOf(tenantId: string, system: PmsSystemKey): Promise<{ on: boolean; area: string | null } | null> {
  const r = await runAsSystem(() => queryOne<{ status: string; create_cases: boolean; practice_areas: string[] | null }>(`select status, create_cases, practice_areas from pms_connection where tenant_id = $1 and system = $2`, [tenantId, system])).catch(() => null);
  if (r?.status !== 'CONNECTED') return null;
  // New cases go in as the first area the firm marked as conveyancing.
  return { on: r.create_cases, area: r.practice_areas?.[0] ?? null };
}

function pmsCaseSystem(system: PmsSystemKey): CaseSystem {
  const label = PMS_LABEL[system];
  return {
    key: system,
    label,
    ready: async (tenantId) => { const s = await settingsOf(tenantId, system); return !!s?.on && !!s.area; },
    linked: async (tenantId, matterId) => !!(await runAsSystem(() => queryOne<{ pms_matter_id: string | null }>(`select pms_matter_id from matter where id = $1 and tenant_id = $2`, [matterId, tenantId])))?.pms_matter_id,
    create: async (tenantId, c) => {
      const s = await settingsOf(tenantId, system);
      if (!s?.on || !s.area) throw new Error(`creating cases in ${label} is not set up`);
      if (!c.clientNames.length) throw new Error('the case has no client name');
      const { pmsApi } = await import('./adapters');
      const r = await pmsApi(tenantId, system).createMatter(newMatterOf(c, s.area));
      await runAsSystem(() => query(`update matter set pms_system = $3, pms_matter_id = $4, pms_synced_at = now(), firm_ref = coalesce(firm_ref, $5) where id = $1 and tenant_id = $2 and pms_matter_id is null`, [c.matterId, tenantId, system, r.id, r.number]));
      return { externalId: r.id, link: r.link };
    },
  };
}

export const clioCaseSystem = pmsCaseSystem('clio');
export const actionstepCaseSystem = pmsCaseSystem('actionstep');
