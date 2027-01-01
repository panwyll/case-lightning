/** Quotes: made, sent, followed up and turned into cases (docs/spec/quotes.md, migration 155). */
import { query, queryOne } from './db';
import { getPolicy } from './policy';
import { feeBreakdown } from './analytics/fees';
import { sendMail } from './graph';
import { addWorkingDays, EW_CALENDAR } from './engine/working-days';
import { followUpEmail, quoteEmail, quoteProblem, quoteTax, type Quote, type QuoteInput, type QuoteLine } from '../quotes';
import type { SessionUser } from './types';

const stop = (message: string, status = 409): never => { throw Object.assign(new Error(message), { status }); };
const day = (d: Date) => d.toISOString().slice(0, 10);
const VALID_DAYS = 30;

const COLS = `id, client_name as "clientName", client_email as "clientEmail", client_phone as "clientPhone", property_address as "propertyAddress", kind, price_pennies::float8 as "pricePennies", facts, lines, tax_pennies::float8 as "taxPennies", status, to_char(sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "sentAt", follow_ups as "followUps", follow_up_on::text as "followUpOn", valid_until::text as "validUntil", closed_reason as "closedReason", matter_id as "matterId", to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "createdAt", created_by as "createdBy"`;

export const listQuotes = (user: SessionUser) => query<Quote>(`select ${COLS} from quote where tenant_id = $1 order by (status in ('draft', 'sent')) desc, coalesce(sent_at, created_at) desc limit 500`, [user.tenantId]);

/** Quotes sent and not answered, whose day to follow up has come: on the Tasks page, and counted with the tasks. */
export const quotesDue = (user: SessionUser) => query<Quote>(`select ${COLS} from quote where tenant_id = $1 and status = 'sent' and follow_up_on <= $2::date order by follow_up_on limit 100`, [user.tenantId, day(new Date())]);

const get = async (user: SessionUser, id: string): Promise<Quote> => (await queryOne<Quote>(`select ${COLS} from quote where id = $1 and tenant_id = $2`, [id, user.tenantId])) ?? stop('No such quote.', 404);

const sender = async (user: SessionUser) => {
  const r = await queryOne<{ name: string | null; firm: string }>(`select u.display_name as name, t.name as firm from app_user u join tenant t on t.id = u.tenant_id where u.id = $1`, [user.userId]);
  return { name: r?.name ?? user.displayName ?? '', firm: r?.firm ?? '' };
};

/** The lines to start from: our fee from the firm's scale, and the costs on the last quote of this kind. */
export async function suggestLines(user: SessionUser, q: Pick<QuoteInput, 'kind' | 'pricePennies' | 'facts'>): Promise<QuoteLine[]> {
  const f = q.facts, people = Math.max(1, f.people ?? 1);
  const fee = feeBreakdown(await getPolicy(user.tenantId, 'feeScale'), { side: q.kind, price: q.pricePennies != null ? q.pricePennies / 100 : null, leasehold: !!f.leasehold, hasLender: !!f.mortgage || q.kind === 'remortgage', idChecks: people, gifts: 0, shapes: [...(f.newBuild ? ['new_build'] : []), ...(f.company ? ['company_buyer'] : [])] });
  const last = await queryOne<{ lines: QuoteLine[] }>(`select lines from quote where tenant_id = $1 and kind = $2 and status <> 'draft' order by sent_at desc nulls last limit 1`, [user.tenantId, q.kind]);
  return [...(fee?.lines.map((l) => ({ label: l.label, pennies: Math.round(l.amount * 100), type: 'fee' as const, vat: true })) ?? [{ label: 'Legal Fee', pennies: 0, type: 'fee' as const, vat: true }]), ...(last?.lines ?? []).filter((l) => l.type === 'cost')];
}

export interface Clash { matterId: string; matterRef: string | null; propertyAddress: string | null; why: 'other_side' | 'same_property' | 'client' }
/** Cases the firm has that this person or property is already on: a conflict to check before quoting, or a client coming back. */
export async function clashes(user: SessionUser, q: { clientName: string; propertyAddress: string | null }): Promise<Clash[]> {
  const name = q.clientName.trim().toLowerCase().replace(/\s+/g, ' ');
  const pc = q.propertyAddress?.toUpperCase().match(/[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}/)?.[0].replace(/\s+/g, '') ?? null;
  const number = q.propertyAddress?.trim().match(/^(?:flat\s+)?\w+/i)?.[0].toLowerCase() ?? null;
  const rows = await query<{ id: string; matter_ref: string | null; property_address: string | null; ours: string[] | null; theirs: string[] | null }>(
    `select id, matter_ref, property_address,
            case when transaction_type like '%\\_sale' or track = 'SALE' then seller_names else buyer_names end as ours,
            case when transaction_type like '%\\_sale' or track = 'SALE' then buyer_names else seller_names end as theirs
       from matter
      where tenant_id = $1 and coalesce(status, 'OPEN') <> 'MERGED'
        and (($2 <> '' and exists (select 1 from unnest(coalesce(buyer_names, '{}') || coalesce(seller_names, '{}')) n where lower(regexp_replace(btrim(n), '\\s+', ' ', 'g')) = $2))
          or ($3::text is not null and replace(upper(coalesce(property_address, '')), ' ', '') like '%' || $3 || '%'))
      limit 50`, [user.tenantId, name, pc]);
  const has = (l: string[] | null) => (l ?? []).some((n) => n.trim().toLowerCase().replace(/\s+/g, ' ') === name);
  return rows.flatMap((r): Clash[] => {
    const why = has(r.theirs) ? 'other_side' : pc && number && r.property_address?.toUpperCase().replace(/\s+/g, '').includes(pc) && r.property_address.trim().toLowerCase().startsWith(number) ? 'same_property' : has(r.ours) ? 'client' : null;
    return why ? [{ matterId: r.id, matterRef: r.matter_ref, propertyAddress: r.property_address, why }] : [];
  });
}

const validFrom = (now: Date) => day(new Date(now.getTime() + VALID_DAYS * 86_400_000));

export async function previewQuote(user: SessionUser, q: QuoteInput) {
  return { ...quoteEmail(q, await sender(user), validFrom(new Date())), problem: quoteProblem(q) };
}

export async function saveQuote(user: SessionUser, q: QuoteInput, id?: string | null): Promise<Quote> {
  const values = [user.tenantId, q.clientName.trim(), q.clientEmail.trim().toLowerCase(), q.clientPhone?.trim() || null, q.propertyAddress?.trim() || null, q.kind, q.pricePennies, JSON.stringify(q.facts), JSON.stringify(q.lines), quoteTax(q.kind, q.pricePennies, q.facts)];
  const row = id
    ? await queryOne<{ id: string }>(`update quote set client_name = $2, client_email = $3, client_phone = $4, property_address = $5, kind = $6, price_pennies = $7, facts = $8::jsonb, lines = $9::jsonb, tax_pennies = $10, updated_at = now() where tenant_id = $1 and id = $11 and status in ('draft', 'sent') returning id`, [...values, id])
    : await queryOne<{ id: string }>(`insert into quote (tenant_id, client_name, client_email, client_phone, property_address, kind, price_pennies, facts, lines, tax_pennies, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11) returning id`, [...values, user.userId]);
  return get(user, row?.id ?? stop('That quote is closed.'));
}

/** Sent from the person's own mailbox; only a send that went marks it sent. */
export async function sendQuote(user: SessionUser, id: string): Promise<Quote> {
  const q = await get(user, id);
  if (q.status !== 'draft' && q.status !== 'sent') stop('That quote is closed.');
  const problem = quoteProblem(q);
  if (problem) stop(problem, 400);
  const now = new Date(), valid = validFrom(now);
  const m = quoteEmail(q, await sender(user), valid);
  await sendMail(user.userId, q.clientEmail, m.subject, m.html);
  await query(`update quote set status = 'sent', sent_at = now(), follow_ups = 0, follow_up_on = $3, valid_until = $4, updated_at = now() where id = $1 and tenant_id = $2`, [id, user.tenantId, day(addWorkingDays(now, 3, EW_CALENDAR)), valid]);
  return get(user, id);
}

export async function followUpQuote(user: SessionUser, id: string): Promise<Quote> {
  const q = await get(user, id);
  if (q.status !== 'sent') stop('Only a quote that is waiting for an answer is followed up.');
  const now = new Date();
  if (q.validUntil && q.validUntil < day(now)) stop('The quote has run out. Send it again, or close it.');
  const m = followUpEmail(q, await sender(user));
  await sendMail(user.userId, q.clientEmail, m.subject, m.html);
  // Once more after a week, then when the quote runs out.
  const next = q.followUps === 0 ? day(addWorkingDays(now, 5, EW_CALENDAR)) : day(new Date(Date.parse(q.validUntil ?? day(now)) + 86_400_000));
  await query(`update quote set follow_ups = follow_ups + 1, follow_up_on = $3, updated_at = now() where id = $1 and tenant_id = $2`, [id, user.tenantId, next]);
  return get(user, id);
}

export const previewFollowUp = async (user: SessionUser, id: string) => followUpEmail(await get(user, id), await sender(user));

/** Not going ahead (with why), or a case now: the case it became is kept on the quote. */
export async function closeQuote(user: SessionUser, id: string, to: { matterId: string } | { reason: string }): Promise<Quote> {
  const q = await get(user, id);
  if (q.status === 'accepted' || q.status === 'declined') stop('That quote is already closed.');
  if ('matterId' in to && !(await queryOne(`select 1 from matter where id = $1 and tenant_id = $2`, [to.matterId, user.tenantId]))) stop('No such case.', 404);
  await query(`update quote set status = $3, matter_id = $4, closed_reason = $5, closed_at = now(), follow_up_on = null, updated_at = now() where id = $1 and tenant_id = $2`, [id, user.tenantId, 'matterId' in to ? 'accepted' : 'declined', 'matterId' in to ? to.matterId : null, 'reason' in to ? to.reason : null]);
  return get(user, id);
}
