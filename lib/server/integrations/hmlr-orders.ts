/**
 * Ordering from HM Land Registry for a case, and bringing the answer back (docs/land-registry.md).
 *
 * The order is stored with its message ID before it is sent, so a lost reply is asked for again and never paid for twice.
 * A result is filed on the case and its step comes up to check and record; a refusal brings the step to order back, with
 * the reason. Anything not answered at once (out of hours, or done by hand at Land Registry) is collected every ten minutes.
 */
import crypto from 'node:crypto';
import { query, queryOne, runAsSystem, runAsAutomation } from '../db';
import { encryptSecret, decryptSecret } from '../crypto';
import { getFirmProfile } from '../firm';
import { localOnly } from '../local-demo';
import { isSandboxMatter } from '../engine/sandbox';
import { engine } from '../engine/adapters';
import { decide } from '../engine/machine';
import { paper } from '../engine/paper-reading';
import { priorityForm, profileOf } from '../engine/transactions';
import type { MatterState, RegistryOrderKind } from '../engine/types';
import { expandZip, isZip } from '../zip-expand';
import { PgResultFiler, infotrackClientFor } from './infotrack-adapters';
import { InfoTrackRegistry } from './infotrack-registry';
import { HmlrClient, HmlrError, mutualTls, orderFee, orderProblems, plainRejection, proprietorForSearch, splitName, tidyTitle, type HmlrAccount, type RegistryContact, type RegistryGateway, type RegistryOrder, type RegistryReply } from './hmlr';
import { DemoRegistry } from './hmlr-demo';

const bad = (message: string, status = 409): Error => Object.assign(new Error(message), { status });
const SYSTEM = 'system';

// ── the firm's account ──
export interface RegistryConnection { status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR'; statusDetail: string | null; username: string | null; connectedAt: string | null }
type Row = { credentials_enc: string | null; username: string | null; status: RegistryConnection['status']; status_detail: string | null; connected_at: Date | null };
const row = (tenantId: string): Promise<Row | null> =>
  // Before migration 159 the table does not exist: every firm reads as not connected.
  runAsSystem(() => queryOne<Row>(`select credentials_enc, username, status, status_detail, connected_at from land_registry_connection where tenant_id = $1`, [tenantId])).catch((err) => { if ((err as { code?: string }).code === '42P01') return null; throw err; });

const pem = (v: string | undefined): string | null => (v ? (v.includes('-----BEGIN') ? v.replace(/\\n/g, '\n') : Buffer.from(v, 'base64').toString('utf8')) : null);
/** The certificate HM Land Registry issued to CONVEYi; without it no firm can connect. */
export function registryCertificate() {
  const cert = pem(process.env.HMLR_CLIENT_CERT), key = pem(process.env.HMLR_CLIENT_KEY);
  return cert && key ? { cert, key, ca: pem(process.env.HMLR_CA_CERT), passphrase: process.env.HMLR_CLIENT_KEY_PASSPHRASE || null } : null;
}
const environment = (): 'live' | 'test' => (process.env.HMLR_ENVIRONMENT === 'live' ? 'live' : 'test');
export function registryClient(account: HmlrAccount): RegistryGateway {
  const cert = registryCertificate();
  if (!cert) throw bad('CONVEYi does not have its HM Land Registry certificate yet.', 503);
  return new HmlrClient(environment(), account, mutualTls(cert));
}
export async function registryConnection(tenantId: string): Promise<RegistryConnection | null> {
  const r = await row(tenantId);
  return r ? { status: r.status, statusDetail: r.status_detail, username: r.username, connectedAt: r.connected_at?.toISOString() ?? null } : null;
}
export async function registryAccount(tenantId: string): Promise<HmlrAccount | null> {
  const r = await row(tenantId);
  if (!r?.credentials_enc) return null;
  try { return JSON.parse(decryptSecret(r.credentials_enc)) as HmlrAccount; } catch { return null; }
}
export async function saveRegistryAccount(tenantId: string, a: HmlrAccount): Promise<void> {
  await runAsSystem(() => query(
    `insert into land_registry_connection (tenant_id, credentials_enc, username, updated_at) values ($1,$2,$3,now())
     on conflict (tenant_id) do update set credentials_enc = excluded.credentials_enc, username = excluded.username, updated_at = now()`,
    [tenantId, encryptSecret(JSON.stringify(a)), a.username]));
}
export async function markRegistry(tenantId: string, status: RegistryConnection['status'], detail: string | null, by: string | null = null): Promise<void> {
  await runAsSystem(() => query(
    `update land_registry_connection set status = $2, status_detail = $3, connected_by = coalesce($4, connected_by),
            connected_at = case when $2 = 'CONNECTED' then now() else connected_at end, updated_at = now() where tenant_id = $1`,
    [tenantId, status, detail, by]));
}

/** A demo server and a sandbox case order from a stand-in whose papers say so; nothing of theirs reaches HM Land Registry. */
export type RegistryProvider = 'infotrack' | 'hmlr';
/** InfoTrack first, as most firms order everything there; the firm's own HM Land Registry sign-in where it has no InfoTrack. */
async function gatewayFor(tenantId: string, matterId: string, from: RegistryProvider | null = null): Promise<{ provider: RegistryProvider; gateway: RegistryGateway } | null> {
  if (localOnly() || (await isSandboxMatter(tenantId, matterId))) return { provider: 'infotrack', gateway: new DemoRegistry() };
  if (from !== 'hmlr') {
    const c = await infotrackClientFor(tenantId);
    if (c) return { provider: 'infotrack', gateway: new InfoTrackRegistry(c) };
    if (from) return null;
  }
  const forResult = !!from, r = await row(tenantId);
  // An order already placed is still collected after a firm disconnects: it is paid for.
  if (!r || (r.status !== 'CONNECTED' && !forResult)) return null;
  const account = await registryAccount(tenantId);
  return account && registryCertificate() ? { provider: 'hmlr', gateway: registryClient(account) } : null;
}
export const registryProvider = async (tenantId: string, matterId: string): Promise<RegistryProvider | null> => (await gatewayFor(tenantId, matterId).catch(() => null))?.provider ?? null;

// ── an order, as the case fills it in ──
export interface RegistryDraft {
  kind: RegistryOrderKind; /** Who takes the order; null when neither is connected. */ provider: RegistryProvider | null; order: RegistryOrder; feePennies: number; contact: RegistryContact;
  refused: string | null; completion: string | null; /** Why this cannot be ordered here at all. */ cannot: string | null;
}
export async function draftRegistryOrder(tenantId: string, matterId: string, kind: RegistryOrderKind, user: { displayName: string | null; email: string }): Promise<RegistryDraft> {
  const [s, m, firm, provider] = await Promise.all([
    engine().getState(tenantId, matterId),
    queryOne<{ property_address: string | null; lender: string | null; buyer_names: string[] | null; seller_names: string[] | null }>(`select property_address, lender, buyer_names, seller_names from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]),
    getFirmProfile(tenantId),
    registryProvider(tenantId, matterId),
  ]);
  const t = s.title.facts, clients = s.partyNames.length ? s.partyNames : (profileOf(s.transactionType).side === 'seller' ? m?.seller_names : m?.buyer_names) ?? [];
  const lender = s.mortgage.facts?.lender ?? m?.lender ?? null, property = m?.property_address ?? '';
  const titleNumber = t?.titleNumber && t.titleNumber !== 'unknown' ? t.titleNumber : '';
  const order: RegistryOrder = kind === 'k16' ? { kind, names: clients.map(splitName) }
    : kind === 'official_copies' ? { kind, titleNumber, property, plan: true }
    : { kind: 'os1', titleNumber, property, searchFrom: t?.copyDate ?? '', proprietor: proprietorForSearch(t?.proprietors?.length ? t.proprietors : m?.seller_names ?? []),
        // With a mortgage the lender applies, and its search protects the transfer to our client as well.
        applicant: s.hasLender && lender ? lender : clients.join(' and '), priority: s.hasLender ? 'Charge' : 'Purchase' };
  return { kind, provider, order, feePennies: orderFee(order), contact: { name: user.displayName ?? firm.name, phone: firm.phone ?? '' }, refused: s.registry?.[kind]?.status === 'refused' ? s.registry[kind]!.reason ?? null : null,
    completion: s.exchange.completionDate ?? s.targetCompletionDate ?? null, cannot: cannotOrder(s, kind) };
}
function cannotOrder(s: MatterState, kind: RegistryOrderKind): string | null {
  if (kind !== 'os1') return null;
  return s.title.facts?.unregistered ? 'Unregistered land takes a land charges search (K15).' : priorityForm(s) !== 'OS1' ? 'A search of part (OS2) needs the estate plan.' : null;
}

// ── placing it ──
type Stored = { /** Ours, whatever reference the provider gives it. */ messageId?: string; order: RegistryOrder; contact: RegistryContact; matterRef: string };
type OrderRow = { tenant_id: string; matter_id: string; provider: RegistryProvider; kind: RegistryOrderKind; provider_ref: string; request: Stored; result: { unsure?: boolean } | null };

export async function placeRegistryOrder(tenantId: string, matterId: string, order: RegistryOrder, contact: RegistryContact, userId: string) {
  const svc = engine(), via = await gatewayFor(tenantId, matterId);
  if (!via) throw bad('Connect InfoTrack in Tools to order from here.');
  const { gateway, provider } = via;
  const problems = orderProblems(order, contact, new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }));
  if (problems.length) throw bad(`Still needed: ${problems.join('; ')}.`, 400);
  const messageId = crypto.randomUUID(), feePennies = orderFee(order);
  const names = order.kind === 'k16' ? order.names.map((n) => `${n.forenames.trim()} ${n.surname.trim()}`) : null;
  const command = (reference: string | null) => ({ type: 'registry_order' as const, actor: userId, kind: order.kind, messageId, reference, feePennies, names });
  const state = await svc.getState(tenantId, matterId);
  const why = cannotOrder(state, order.kind);
  if (why) throw bad(why);
  decide(state, command(null), { now: new Date(), levels: await svc.levels(tenantId) }); // refused before anything is paid for
  const m = await queryOne<{ matter_ref: string }>(`select matter_ref from matter where id = $1 and tenant_id = $2`, [matterId, tenantId]);
  const stored: Stored = { messageId, order, contact, matterRef: m?.matter_ref ?? 'CONVEYi' };
  const subject = order.kind === 'k16' ? names!.join(', ') : tidyTitle(order.titleNumber);
  await query(`insert into integration_order (tenant_id, matter_id, provider, kind, subject, provider_ref, status, request, result) values ($1,$2,$7,$3,$4,$5,'ORDERED',$6::jsonb,'{"unsure":true}'::jsonb)`,
    [tenantId, matterId, order.kind, subject, messageId, JSON.stringify(stored), provider])
    .catch((err) => { if ((err as { code?: string }).code === '23505') throw bad('Already ordered. The result is awaited.'); throw err; });
  let reply: RegistryReply;
  try { reply = await gateway.submit(order, messageId, stored.matterRef, contact); }
  catch (err) {
    const e = err as HmlrError;
    // It may have arrived: kept open and asked for again under the same message ID. Anything else was never placed.
    // InfoTrack gives an order its number, so one that may have arrived cannot be asked for again: a person looks there first.
    if (provider === 'infotrack') { await setOrder(messageId, 'FAILED', { reason: e.message }); throw bad(`InfoTrack did not confirm the order. Check InfoTrack before ordering again. ${e.message}`, 502); }
    if (!(e instanceof HmlrError) || !e.sent) { await setOrder(messageId, 'FAILED', { reason: e.message }); throw bad(`Not ordered. ${e.message}`, 502); }
    reply = { status: 'pending', reference: null, expectedAt: null, note: null };
    const r = await svc.run(tenantId, matterId, command(null));
    return { ...r, outcome: 'unsure' as const };
  }
  // Refused outright: nothing was ordered or charged, so nothing goes on the case.
  if (reply.status === 'rejected') { const reason = plainRejection(reply.code, reply.reason); await setOrder(messageId, 'FAILED', { reason }); throw bad(`Not ordered. ${reason}`); }
  const ref = provider === 'infotrack' && reply.reference && !localOnly() ? reply.reference : messageId;
  if (ref !== messageId) await query(`update integration_order set provider_ref = $2 where provider = $3 and provider_ref = $1`, [messageId, ref, provider]);
  await setOrder(ref, 'ORDERED', { reference: reply.reference, expectedAt: reply.status === 'pending' ? reply.expectedAt : null });
  const placed = await svc.run(tenantId, matterId, command(reply.reference));
  if (reply.status === 'pending') return { ...placed, outcome: 'pending' as const };
  // The order is on the case whatever happens next: a result that cannot be filed now is collected again.
  const after = await settle({ tenant_id: tenantId, matter_id: matterId, provider, kind: order.kind, provider_ref: ref, request: stored, result: null }, reply).catch((err) => { console.warn('[land registry] result not filed yet', (err as Error).message); return null; });
  return { ...placed, state: after ?? placed.state, outcome: after ? ('returned' as const) : ('pending' as const) };
}
const setOrder = (messageId: string, status: 'ORDERED' | 'RETURNED' | 'FAILED', result: unknown) =>
  query(`update integration_order set status = $2, result = $3::jsonb, updated_at = now() where provider in ('infotrack', 'hmlr') and provider_ref = $1`, [messageId, status, JSON.stringify(result)]);

const DOC: Record<RegistryOrderKind, { type: string; name: (o: Stored) => string }> = {
  os1: { type: 'OS1', name: (o) => `OS1 Priority Search - ${o.order.kind === 'os1' ? tidyTitle(o.order.titleNumber) : ''}.pdf` },
  k16: { type: 'K16', name: (o) => `K16 Bankruptcy Search - ${o.order.kind === 'k16' ? o.order.names.map((n) => n.surname).join(', ') : ''}.pdf` },
  official_copies: { type: 'TITLE_REGISTER', name: (o) => `Official Copies - ${o.order.kind === 'official_copies' ? tidyTitle(o.order.titleNumber) : ''}.pdf` },
};
async function settle(o: OrderRow, reply: RegistryReply): Promise<MatterState | null> {
  if (reply.status === 'pending') return null;
  const svc = engine(), base = { type: 'registry_result' as const, actor: SYSTEM, kind: o.kind, messageId: o.request.messageId ?? o.provider_ref };
  if (reply.status === 'rejected') {
    const reason = plainRejection(reply.code, reply.reason);
    const r = await svc.run(o.tenant_id, o.matter_id, { ...base, refused: reason });
    await setOrder(o.provider_ref, 'FAILED', { reason });
    return r.state;
  }
  const files = (await Promise.all(reply.files.map(async (f) => (isZip(f.name, null, f.bytes) ? (await expandZip(f.bytes)).entries.map((e) => ({ name: e.name, bytes: e.bytes })) : [f])))).flat().filter((f) => f.bytes.subarray(0, 5).toString() === '%PDF-');
  if (!files.length) throw new HmlrError('The result held no document that could be read.');
  const doc = DOC[o.kind], filer = new PgResultFiler();
  const ids: string[] = [];
  for (const [i, f] of files.entries()) ids.push(await filer.file({ tenantId: o.tenant_id, matterId: o.matter_id, fileName: files.length > 1 ? `${doc.name(o.request).replace(/\.pdf$/, '')} (${i + 1}).pdf` : doc.name(o.request), mimeType: 'application/pdf', bytes: f.bytes, docType: doc.type, providerRef: o.provider_ref, source: 'LAND_REGISTRY' }));
  // The OS1 comes back as data too: that is its reading, from HM Land Registry itself.
  const d = reply.os1;
  const facts = d ? { paper: paper({ titleNumber: d.titleNumber, priorityEnds: d.priorityEnds, searchedNames: d.applicants ? [d.applicants] : [], entries: d.entries, proprietors: d.proprietors, legible: true }) } : reply.facts ?? null;
  if (facts) await query(`update document set extracted_facts = $3::jsonb where id = $1 and tenant_id = $2`, [ids[0], o.tenant_id, JSON.stringify(facts)]);
  let state = (await svc.run(o.tenant_id, o.matter_id, { ...base, documentId: ids[0] })).state;
  // Official copies are read at once, as if they had been uploaded: the register, and the plan beside it.
  if (o.kind === 'official_copies') for (const id of ids) state = (await svc.titleReceived(o.tenant_id, o.matter_id, id)).state;
  await setOrder(o.provider_ref, 'RETURNED', { documentId: ids[0] });
  return state;
}

/** What HM Land Registry had not answered: asked for again, oldest first. Service hours are 6.30am to 11pm. */
export async function collectRegistryResults(opts: { limit?: number; now?: Date } = {}): Promise<{ asked: number; settled: number; failed: number }> {
  const out = { asked: 0, settled: 0, failed: 0 }, now = opts.now ?? new Date();
  const clock = now.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  if (!localOnly() && (clock < '06:30' || clock >= '23:00')) return out;
  const due = await runAsSystem(() => query<OrderRow>(
    `select tenant_id, matter_id, provider, kind, provider_ref, request, result from integration_order
      where provider in ('infotrack', 'hmlr') and kind in ('os1', 'k16', 'official_copies') and request ? 'messageId' and status = 'ORDERED' and updated_at < now() - interval '2 minutes' and coalesce((result->>'expectedAt')::timestamptz, now()) <= now()
      order by updated_at limit $1`, [opts.limit ?? 30]));
  for (let i = 0; i < due.length; i += 4) await Promise.all(due.slice(i, i + 4).map((o) => runAsAutomation(async () => {
    out.asked += 1;
    try { if (await collectOne(o)) out.settled += 1; }
    catch (err) {
      out.failed += 1;
      console.warn('[land registry] not collected', o.provider_ref, (err as Error).message);
      await query(`update integration_order set updated_at = now() where provider = $2 and provider_ref = $1`, [o.provider_ref, o.provider]).catch(() => {});
    }
  })));
  return out;
}

async function collectOne(o: OrderRow): Promise<boolean> {
  const via = await gatewayFor(o.tenant_id, o.matter_id, o.provider);
  if (!via) return false;
  const reply = o.result?.unsure && o.provider === 'hmlr' ? await via.gateway.submit(o.request.order, o.provider_ref, o.request.matterRef, o.request.contact) : await via.gateway.collect(o.kind, o.provider_ref);
  if (reply.status === 'pending') { await setOrder(o.provider_ref, 'ORDERED', { reference: reply.reference, expectedAt: reply.expectedAt }); return false; }
  await settle(o, reply);
  return true;
}
/** InfoTrack says an order is done (its webhook): collected now rather than at the next round. */
export async function collectRegistryOrder(providerRef: string): Promise<boolean> {
  const o = await queryOne<OrderRow>(`select tenant_id, matter_id, provider, kind, provider_ref, request, result from integration_order where provider = 'infotrack' and provider_ref = $1 and status = 'ORDERED'`, [providerRef]);
  return o ? collectOne(o) : false;
}
