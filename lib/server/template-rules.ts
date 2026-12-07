/**
 * The outbound rules on a firm's templates, against the database: the rules switched off per template (template_rule_off,
 * migration 149), the scan of a Doc Packs .docx, and the save gate both editors share (engine/template-scan.ts decides).
 */
import PizZip from 'pizzip';
import { query, queryOne } from './db';
import { docTx, gateTemplateSave, sampleDocVars, scanDocText, scanEmailTemplate, type RuleOff, type ScanResult } from './engine/template-scan';
import { outboundRuleInfo } from './engine/outbound-rules';

export type Which = { templateId: string } | { docTemplateId: string };
export interface StoredRuleOff { ruleId: string; title: string; reason: string; by: string | null; at: string }

const col = (w: Which) => ('templateId' in w ? { c: 'template_id', id: w.templateId } : { c: 'doc_template_id', id: w.docTemplateId });

/** The rules switched off for a template, with who and when. Empty before migration 149. */
export async function rulesOffFor(tenantId: string, w: Which): Promise<StoredRuleOff[]> {
  const { c, id } = col(w);
  const rows = await query<{ rule_id: string; reason: string; by_name: string | null; at: string }>(
    `select o.rule_id, o.reason, coalesce(u.display_name, u.email) as by_name, o.at::text as at from template_rule_off o left join app_user u on u.id = o.by_user where o.tenant_id = $1 and o.${c} = $2 order by o.at`,
    [tenantId, id]
  ).catch(() => []);
  return rows.map((r) => ({ ruleId: r.rule_id, title: outboundRuleInfo(r.rule_id)?.title ?? r.rule_id, reason: r.reason, by: r.by_name, at: r.at }));
}

/** Store the gate's outcome: the new rules switched off (who, when, why), the ones that pass again switched back on. */
export async function saveRulesOff(tenantId: string, userId: string, w: Which, keepOff: RuleOff[], turnedBackOn: string[]): Promise<void> {
  const { c, id } = col(w);
  for (const r of keepOff.filter((x) => x.reason)) {
    await query(`insert into template_rule_off (tenant_id, ${c}, rule_id, reason, by_user) values ($1, $2, $3, $4, $5) on conflict (${c}, rule_id) where ${c} is not null do update set reason = excluded.reason, by_user = excluded.by_user, at = now()`, [tenantId, id, r.ruleId, r.reason, userId]);
  }
  if (turnedBackOn.length) await query(`delete from template_rule_off where tenant_id = $1 and ${c} = $2 and rule_id = any($3::text[])`, [tenantId, id, turnedBackOn]);
}

/** Turn one rule back on for a template. */
export async function turnRuleBackOn(tenantId: string, w: Which, ruleId: string): Promise<void> {
  const { c, id } = col(w);
  await query(`delete from template_rule_off where tenant_id = $1 and ${c} = $2 and rule_id = $3`, [tenantId, id, ruleId]);
}

const firmNameOf = async (tenantId: string) => (await queryOne<{ name: string }>(`select name from tenant where id = $1`, [tenantId]).catch(() => null))?.name ?? null;

/** An Email Templates row's words, scanned for the sample case. */
export async function scanEmail(tenantId: string, t: { category: string; name: string; subject: string; body: string }): Promise<ScanResult> {
  return scanEmailTemplate({ ...t, firmName: await firmNameOf(tenantId) });
}

/** A Doc Packs .docx, filled for the sample case ([[AI sections]] left empty) and scanned. */
export async function scanDocFile(tenantId: string, name: string, bytes: Buffer): Promise<ScanResult> {
  const { fillTemplate, DOC_USAGE } = await import('./doc-templates');
  const { docxText } = await import('./doc-generate');
  const firmName = await firmNameOf(tenantId);
  const xml = new PizZip(bytes).file('word/document.xml')?.asText() ?? '';
  const fields = [...new Set([...xml.replace(/<[^>]+>/g, '').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];
  const filled = await fillTemplate(bytes, { vars: sampleDocVars(docTx(name), firmName ?? undefined), isPremium: false, userId: '', tenantId });
  return scanDocText({ name, sentTo: DOC_USAGE[name]?.to ?? null, text: docxText(filled), fields, firmName });
}

/** The gate both editors share: the scan, what is stored, and the rules the request switches off. */
export async function gate(tenantId: string, w: Which, scan: ScanResult, rulesOff: RuleOff[] | null | undefined) {
  const stored = await rulesOffFor(tenantId, w);
  return { stored, result: gateTemplateSave(scan, rulesOff, stored.map((s) => s.ruleId)) };
}
