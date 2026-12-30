/**
 * The firm's open cases as case-match.ts reads them: the address, the clients' names and the firm's references. Which
 * side a case came from is told by its link: `linked` cases came from (or were linked to) the firm's case system,
 * `unlinked` ones were found in the mailbox or opened here.
 */
import { query } from './db';
import { findSameCase, sameCase, type CaseFacts } from './case-match';

export interface OpenCase extends CaseFacts { id: string; matterRef: string; linked: boolean }

/** A case that came from (or was linked to) the firm's case system. */
export const LINKED = 'm.intouch_case_id is not null or m.leap_matter_id is not null or m.pms_matter_id is not null';
const LINKED_BEFORE_154 = 'm.intouch_case_id is not null or m.leap_matter_id is not null';

export async function openCases(tenantId: string, which: 'linked' | 'unlinked' | 'all' = 'all'): Promise<OpenCase[]> {
  type Row = { id: string; matter_ref: string; firm_ref: string | null; property_address: string | null; buyer_names: string[] | null; seller_names: string[] | null; clients: string[] | null; linked: boolean };
  // Linked: from InTouch, LEAP, or (migration 154) Clio or Actionstep. Before 154 there is no pms_matter_id column.
  const sql = (linked: string) =>
    `select m.id, m.matter_ref, m.firm_ref, m.property_address, m.buyer_names, m.seller_names,
            (select array_agg(c.name) from matter_contact c where c.matter_id = m.id and c.role = 'CLIENT' and c.name is not null) as clients,
            (${linked}) as linked
       from matter m
      where m.tenant_id = $1 and m.status not in ('MERGED', 'CLOSED')
        and ($2 = 'all' or ($2 = 'linked') = (${linked}))
      order by m.created_at desc limit 2000`;
  const rows = await query<Row>(sql(LINKED), [tenantId, which]).catch((err: { code?: string }) => {
    if (err?.code !== '42703') throw err;
    return query<Row>(sql(LINKED_BEFORE_154), [tenantId, which]);
  });
  return rows.map((r) => ({
    id: r.id,
    matterRef: r.matter_ref,
    linked: r.linked,
    address: r.property_address,
    names: [...(r.buyer_names ?? []), ...(r.seller_names ?? []), ...(r.clients ?? [])],
    refs: [r.matter_ref, r.firm_ref].filter((x): x is string => !!x),
  }));
}

/**
 * A case arriving from the firm's case system that is already here (found in the mailbox, or opened in CONVEYi before the
 * system was connected) is linked to it, so the firm never has the case twice. Only when sure (case-match.ts): a maybe
 * becomes a new case and is put to a person as "Same case?" (sameCasePairs). Returns the case linked, or null.
 */
export async function linkToSameCase(
  tenantId: string,
  facts: CaseFacts,
  link: { column: 'intouch_case_id' | 'leap_matter_id' | 'pms_matter_id'; id: string; system: string; firmRef: string | null; /** With pms_matter_id: clio | actionstep. */ pmsSystem?: string }
): Promise<string | null> {
  const { same } = findSameCase(facts, await openCases(tenantId, 'unlinked'));
  if (!same) return null;
  const col = link.column === 'intouch_case_id' ? 'intouch_case_id' : link.column === 'pms_matter_id' ? 'pms_matter_id' : 'leap_matter_id';
  const synced = link.column === 'intouch_case_id' ? 'intouch_synced_at' : link.column === 'pms_matter_id' ? 'pms_synced_at' : 'leap_synced_at';
  const extra = link.column === 'pms_matter_id' ? ', pms_system = $5' : '';
  const r = await query<{ id: string }>(
    `update matter set ${col} = $3, ${synced} = now(), firm_ref = coalesce(firm_ref, $4)${extra}, updated_at = now()
      where id = $1 and tenant_id = $2 and ${col} is null returning id`,
    [same.id, tenantId, link.id, link.firmRef, ...(link.column === 'pms_matter_id' ? [link.pmsSystem ?? null] : [])]
  );
  if (!r.length) return null;
  await query(
    `insert into matter_timeline_event (tenant_id, matter_id, event_at, event_type, title, details, source_ref)
     values ($1, $2, now(), 'CASE_SYSTEM_LINKED', $3, $4, $5::jsonb)`,
    [tenantId, same.id, `Linked to ${link.system}`, `This case was found in the mailbox first. It is the same case as ${link.firmRef ?? link.id} in ${link.system}, so the two are one.`, JSON.stringify({ system: link.system, externalId: link.id })]
  ).catch(() => {});
  return same.id;
}

export interface SameCasePair { keep: OpenCase; other: OpenCase }

/**
 * Cases from the firm's case system and cases found here that might be one case (the same postcode or street and nothing
 * else to go on), for a person to merge or keep apart. Pairs a person has kept apart are left out.
 */
export async function sameCasePairs(tenantId: string): Promise<SameCasePair[]> {
  const all = await openCases(tenantId, 'all');
  const linked = all.filter((c) => c.linked), unlinked = all.filter((c) => !c.linked);
  if (!linked.length || !unlinked.length) return [];
  const apart = new Set(
    (await query<{ external_id: string }>(`select external_id from intouch_applied where tenant_id = $1 and kind = 'not_same_case'`, [tenantId]).catch(() => []))
      .map((r) => r.external_id)
  );
  const out: SameCasePair[] = [];
  for (const other of unlinked) {
    for (const keep of linked) {
      if (apart.has(`${keep.id}:${other.id}`)) continue;
      if (sameCase(keep, other) !== 'different') out.push({ keep, other });
    }
  }
  return out.slice(0, 50);
}

/** A person says two cases are not the same: they are not asked again. */
export async function keepApart(tenantId: string, keepId: string, otherId: string): Promise<void> {
  await query(
    `insert into intouch_applied (tenant_id, matter_id, kind, external_id) values ($1, $2, 'not_same_case', $3) on conflict do nothing`,
    [tenantId, otherId, `${keepId}:${otherId}`]
  );
}
