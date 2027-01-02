import { query } from '@/lib/server/db';
import { MESSAGE_PARTIES, type MatterState, type MessageParty } from './types';
import { PARTY_LABEL } from './recipients';

export interface IssueLetter { to: string; subject: string; body: string | null; at: string }
/** The letters that went about an issue, newest first, as they went: what a reply is read against. */
export async function issueLetters(tenantId: string, s: MatterState, issueId: string): Promise<IssueLetter[]> {
  const i = s.issues[issueId];
  if (!i) return [];
  const out: IssueLetter[] = [];
  const name = (r: string) => PARTY_LABEL[r as MessageParty] ?? 'The Other Side';
  for (const p of Object.values(s.proposals)) {
    const d = p.detail as { issueId?: string; recipientRole?: string; subject?: string; body?: string; edited?: { subject?: string; body?: string } } | null;
    if (p.status !== 'approved' || d?.issueId !== issueId || !d.recipientRole || !i.writtenTo?.[d.recipientRole]) continue;
    out.push({ to: name(d.recipientRole), subject: d.edited?.subject ?? d.subject ?? '', body: d.edited?.body ?? d.body ?? null, at: i.writtenTo[d.recipientRole] });
  }
  for (const h of i.history) {
    const m = /Emailed (.+?): (.+?)(?: \(\d+ files? attached\))?$/.exec(h.what);
    if (!m) continue;
    const role = MESSAGE_PARTIES.find((r) => PARTY_LABEL[r].toLowerCase() === m[1].toLowerCase());
    out.push({ to: role ? name(role) : m[1], subject: m[2], body: null, at: h.at });
  }
  const open = out.filter((l) => l.subject);
  if (open.length) {
    const rows = await query<{ subject: string | null; body: string; created_at: Date }>(`select subject, body, created_at from client_message where tenant_id = $1 and matter_id = $2 and upper(direction) like 'OUT%' and subject = any($3::text[]) order by created_at desc limit 50`, [tenantId, s.matterId, open.map((l) => l.subject)]).catch(() => []);
    const near = (l: IssueLetter) => rows.filter((r) => r.subject === l.subject).sort((a, b) => Math.abs(a.created_at.getTime() - Date.parse(l.at)) - Math.abs(b.created_at.getTime() - Date.parse(l.at)))[0];
    // As it went: what the message itself says, over the draft it began as.
    for (const l of open) l.body = near(l)?.body ?? l.body;
  }
  return open.sort((a, b) => b.at.localeCompare(a.at));
}
