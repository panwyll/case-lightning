/**
 * The signing pack, for real: a letter from the fee earner's own mailbox with the wet-ink deeds
 * attached and the firm's postal address to return them to, and an envelope per electronic deed
 * with the firm's signing provider. Called by the engine through its signing port.
 */
import { query, queryOne } from './db';
import { realEmail } from '../contact-email';
import { getBlob } from './blob-store';
import { downloadDriveItem } from './graph';
import { placeHeld, statusOf } from './comms/outbound-hold';
import { getFirmProfile, postalAddress } from './firm';
import { getPolicy } from './policy';
import { driveUserFor } from './matter-drive';
import { config } from './config';
import { SIGNING_PROVIDERS, SigningNotConnectedError } from './integrations/signing/providers';
import { SIGNED_DOCUMENT_LABEL, signedLabel, type SignedDocument } from './engine/types';
import { deedJob } from './engine/deed-jobs';
import type { SigningPort } from './engine/ports';
import { messageProblem, render, templateFor } from './comms/templates';

/** Which file on the case is which deed: its type, or failing that its name. */
const FIND: Record<SignedDocument, { types: string[]; name: RegExp }> = {
  contract: { types: ['CONTRACT', 'DRAFT_CONTRACT'], name: /\bcontract\b/i },
  transfer: { types: ['TR1', 'TRANSFER_DEED', 'TP1', 'TR2'], name: /\b(tr1|tp1|transfer)\b/i },
  mortgage_deed: { types: ['MORTGAGE_DEED', 'CHARGE'], name: /mortgage\s*deed|legal charge|\bcharge\b/i },
  deed_of_trust: { types: ['DEED_OF_TRUST', 'DECLARATION_OF_TRUST'], name: /(deed|declaration) of trust/i },
};

/** Which file on the case is this deed (newest first), without its bytes. */
async function findDeed(tenantId: string, matterId: string, d: SignedDocument, job?: string | null): Promise<{ id: string; fileName: string; mime: string; graphItemId: string | null; createdBy: string | null } | null> {
  // A deed job's document is its own deed (the new lease, the assent), found by its own names.
  const own = d === 'transfer' ? deedJob(job) : null;
  const f = own ? { types: FIND[d].types, name: own.deedFile } : FIND[d];
  const rows = await query<{ id: string; file_name: string | null; doc_type: string | null; mime_type: string | null; graph_item_id: string | null; created_by: string | null }>(
    `select d.id, d.file_name, d.doc_type, d.mime_type, d.graph_item_id, d.created_by
       from document d where d.tenant_id = $1 and d.matter_id = $2 and d.superseded_at is null and coalesce(d.doc_type, '') <> 'SIGNED_DEED'
      order by d.created_at desc limit 200`,
    [tenantId, matterId]
  );
  // The deed filed for signing (the lender's own, or our declaration) is that one, whatever else on the case is called a charge.
  const filed = d === 'mortgage_deed' || d === 'deed_of_trust' ? (await queryOne<{ id: string | null }>(`select state->'signing'->'files'->$3->>'documentId' as id from matter_engine_state where tenant_id = $1 and matter_id = $2`, [tenantId, matterId, d]).catch(() => null))?.id : null;
  const hit = rows.find((r) => filed && r.id === filed) ?? rows.find((r) => f.types.includes((r.doc_type ?? '').toUpperCase())) ?? rows.find((r) => r.file_name && f.name.test(r.file_name) && !/signed/i.test(r.file_name));
  if (!hit) return null;
  return { id: hit.id, fileName: hit.file_name ?? `${signedLabel(d, job)}.pdf`, mime: hit.mime_type ?? 'application/pdf', graphItemId: hit.graph_item_id, createdBy: hit.created_by };
}

async function deedFile(tenantId: string, matterId: string, d: SignedDocument, job?: string | null): Promise<{ id: string; fileName: string; bytes: Buffer; mime: string } | null> {
  const hit = await findDeed(tenantId, matterId, d, job);
  if (!hit) return null;
  let bytes = (await queryOne<{ bytes: Buffer }>(`select bytes from document_blob where document_id = $1`, [hit.id]).catch(() => null))?.bytes ?? (await getBlob(tenantId, hit.id).catch(() => null));
  if (!bytes && hit.graphItemId) bytes = await downloadDriveItem(await driveUserFor(tenantId, matterId, hit.createdBy ?? ''), hit.graphItemId).catch(() => null);
  if (!bytes) return null;
  return { id: hit.id, fileName: hit.fileName, bytes, mime: hit.mime };
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The signing letter: what to sign, how (ink: attached, witnessed, posted to the firm; electronic: the provider's email), from whom. */
function packLetter(a: { transactionType: string | null; job?: string | null; firstName: string; property: string; inInk: SignedDocument[]; envelopes: SignedDocument[]; withProvider: SignedDocument[]; providerLabel: string | null; address: string[] | null; feeEarner: string; firmName: string; reminder: boolean }) {
  const { inInk, envelopes, withProvider, address } = a;
  const labels = (ds: SignedDocument[]) => list(ds.map((d) => (d === 'transfer' && deedJob(a.job)?.deed) || SIGNED_DOCUMENT_LABEL[d].replace('Transfer (TR1)', 'the transfer (TR1)').replace(/^Mortgage deed$/, 'the mortgage deed').replace(/^Declaration of trust$/, 'the declaration of trust').replace(/^Contract$/, 'the contract')));
  const t = templateFor('signing_pack');
  if (!t) throw new Error('Signing letter template missing.');
  const r = render(t, {
    firstName: a.firstName,
    property: a.property,
    dealOf: deedJob(a.job) ? `${deedJob(a.job)!.word} at` : a.transactionType === 'transfer_of_equity' ? 'transfer of equity in' : `${/_sale$/.test(a.transactionType ?? '') ? 'sale' : a.transactionType === 'remortgage' ? 'remortgage' : 'purchase'} of`,
    signingIntro: a.reminder
      ? `We have not yet received ${labels([...inInk, ...envelopes, ...withProvider])} signed by you. We cannot complete without ${inInk.length + envelopes.length + withProvider.length === 1 ? 'it' : 'them'}${[...inInk, ...envelopes, ...withProvider].includes('mortgage_deed') ? ', and your lender will not release the mortgage money until we hold the signed mortgage deed' : ''}.`
      : `Please sign ${labels([...inInk, ...envelopes])} as set out below.`,
    wetBlock: inInk.length ? `To sign in ink (${labels(inInk)}, attached):\n• Print ${inInk.length === 1 ? 'it' : 'them'} single-sided and sign where marked.\n${inInk.some((d) => d !== 'contract') ? '• Sign each deed in the presence of an independent adult witness, who must then sign and add their name and address. A relative, partner or anyone with an interest in the property cannot act as witness.\n' : ''}${inInk.includes('contract') ? '• The contract does not need a witness.\n' : ''}• Post the signed originals to:\n${(address ?? []).join('\n')}\n\n` : '',
    electronicBlock: (withProvider.length ? `To sign electronically (${labels(withProvider)}): use the link in the email ${a.providerLabel ?? 'our signing provider'} sent you. If you cannot find it, check your junk folder or reply to this email.\n\n` : '') + (envelopes.length ? `To sign electronically (${labels(envelopes)}): you will receive an email from ${a.providerLabel ?? 'our signing provider'} with a link. Your witness must be physically present when you sign and will receive their own link.\n\n` : ''),
    feeEarner: a.feeEarner,
    firmName: a.firmName,
  });
  if (a.reminder) r.subject = `Reminder: ${r.subject}`;
  return r;
}

/**
 * The signing pack as sendPack would send it, without sending: the letter, who it goes to, and the file on the case
 * for each deed (null where none is filed yet, which would stop the send). Each deed's method as the engine would pick it.
 */
export async function previewSigningPack(input: { tenantId: string; matterId: string; deeds: SignedDocument[]; methods: Partial<Record<SignedDocument, 'wet' | 'electronic'>>; lender: string | null }): Promise<{ to: string; address: string | null; channel: 'email' | 'none'; subject: string; body: string; files: Array<{ deed: SignedDocument; id: string | null; fileName: string | null; electronic: boolean }>; /** Signed originals have to come back to an address the firm has not given. */ noAddress: boolean }> {
  const { tenantId, matterId } = input;
  const m = await queryOne<{ property_address: string; fee_name: string | null; client_emails: string[] | null; client_name: string | null; buyer_names: string[] | null; transaction_type: string | null; deed_job: string | null }>(
    `select m.property_address, coalesce(u.display_name, u.email) as fee_name,
            (select array_agg(distinct lower(c.email)) from matter_contact c where c.matter_id = m.id and c.tenant_id = m.tenant_id and c.role = 'CLIENT' and c.email is not null) as client_emails,
            (select c.name from matter_contact c where c.matter_id = m.id and c.tenant_id = m.tenant_id and c.role = 'CLIENT' order by c.last_seen_at desc limit 1) as client_name,
            m.buyer_names, m.transaction_type, (select es.state->>'deedJob' from matter_engine_state es where es.matter_id = m.id) as deed_job
       from matter m left join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.id = $1 and m.tenant_id = $2`,
    [matterId, tenantId]
  );
  if (!m) throw Object.assign(new Error('Case not found.'), { status: 404 });
  m.client_emails = (m.client_emails ?? []).filter((e) => realEmail(e));
  const firm = await getFirmProfile(tenantId);
  const def = await productionSigning.defaults(tenantId, input.lender);
  const adapter = SIGNING_PROVIDERS[def.provider] ?? null;
  const files = await Promise.all(input.deeds.map(async (deed) => {
    const f = await findDeed(tenantId, matterId, deed, m.deed_job).catch(() => null);
    const method = input.methods[deed] ?? (def.provider !== 'none' && (deed !== 'mortgage_deed' || def.lenderAcceptsDigital === true) ? 'electronic' : 'wet');
    // As sendPack: an electronic deed the provider cannot take (none connected, or no file) is signed in ink.
    return { deed, id: f?.id ?? null, fileName: f?.fileName ?? null, electronic: method === 'electronic' && !!adapter && !!f };
  }));
  const r = packLetter({ transactionType: m.transaction_type, job: m.deed_job, firstName: (m.client_name ?? m.buyer_names?.[0] ?? '').split(/\s+/)[0] || 'there', property: m.property_address, inInk: files.filter((f) => !f.electronic).map((f) => f.deed), envelopes: files.filter((f) => f.electronic).map((f) => f.deed), withProvider: [], providerLabel: adapter?.label ?? null, address: postalAddress(firm), feeEarner: m.fee_name ?? firm.name, firmName: firm.name, reminder: false });
  const to = m.client_emails ?? [];
  return { to: `${m.client_name ? `${m.client_name.split(/\s+/)[0]} (the client)` : 'the client'}${to.length ? ` · ${to.join(', ')}` : ' · no address on the case'}`, address: to.join(', ') || null, channel: to.length ? 'email' : 'none', subject: r.subject, body: r.body, files, noAddress: files.some((f) => !f.electronic) && !postalAddress(firm) };
}

export const productionSigning: SigningPort = {
  name: 'signing:mailbox+provider',
  async defaults(tenantId, lender) {
    const provider = await getPolicy(tenantId, 'signingProvider').catch(() => 'none' as const);
    let lenderAcceptsDigital: boolean | null = null;
    if (lender) {
      const row = await queryOne<{ accepts_digital_deed: boolean | null }>(`select accepts_digital_deed from lender_profile where tenant_id = $1 and lower(lender_name) = lower($2)`, [tenantId, lender]).catch(() => null);
      lenderAcceptsDigital = row?.accepts_digital_deed ?? null;
    }
    return { provider, lenderAcceptsDigital };
  },
  async sendPack({ tenantId, matterId, wet, electronic, signers, reminder, override }) {
    const m = await queryOne<{ matter_ref: string; property_address: string; assigned_to: string | null; created_by: string; fee_name: string | null; client_email: string | null; client_emails: string[] | null; client_name: string | null; buyer_names: string[] | null; transaction_type: string | null; deed_job: string | null }>(
      `select m.matter_ref, m.property_address, m.assigned_to, m.created_by, coalesce(u.display_name, u.email) as fee_name,
              (select c.email from matter_contact c where c.matter_id = m.id and c.tenant_id = m.tenant_id and c.role = 'CLIENT' order by c.last_seen_at desc limit 1) as client_email,
              (select array_agg(distinct lower(c.email)) from matter_contact c where c.matter_id = m.id and c.tenant_id = m.tenant_id and c.role = 'CLIENT' and c.email is not null) as client_emails,
              (select c.name from matter_contact c where c.matter_id = m.id and c.tenant_id = m.tenant_id and c.role = 'CLIENT' order by c.last_seen_at desc limit 1) as client_name,
              m.buyer_names, m.transaction_type, (select es.state->>'deedJob' from matter_engine_state es where es.matter_id = m.id) as deed_job
         from matter m left join app_user u on u.id = coalesce(m.assigned_to, m.created_by) where m.id = $1 and m.tenant_id = $2`,
      [matterId, tenantId]
    );
    if (!m) throw new Error('Case not found.');
    m.client_emails = (m.client_emails ?? []).filter((e) => realEmail(e));
    m.client_email = realEmail(m.client_email) ?? m.client_emails[0] ?? null;
    if (!m.client_email) throw new Error('No email address for the client on this case; add it to the case contacts, then try again.');
    const sender = m.assigned_to ?? m.created_by;
    const firm = await getFirmProfile(tenantId);

    // Electronic first: a deed the provider cannot take (not connected) is signed in ink instead.
    const provider = await getPolicy(tenantId, 'signingProvider').catch(() => 'none' as const);
    const adapter = SIGNING_PROVIDERS[provider] ?? null;
    const envelopes: Array<{ document: SignedDocument; provider: string; envelopeId: string }> = [];
    const fellBackToWet: SignedDocument[] = [];
    const withProvider = new Set(reminder?.alreadyWithProvider ?? []);
    for (const d of electronic) {
      // A reminder does not open a second envelope for a deed the provider already has.
      if (withProvider.has(d)) continue;
      const file = await deedFile(tenantId, matterId, d, m.deed_job);
      if (!adapter || !file) { fellBackToWet.push(d); continue; }
      try {
        const r = await adapter.createEnvelope({ tenantId, matterId, document: d, fileName: file.fileName, bytes: file.bytes, signers, witnessRequired: true, callbackUrl: `${config.appUrl}/api/v1/integrations/${adapter.id}/signing` });
        envelopes.push({ document: d, provider: adapter.id, envelopeId: r.envelopeId });
      } catch (e) {
        if (e instanceof SigningNotConnectedError) fellBackToWet.push(d); else throw e;
      }
    }
    const inInk = [...wet, ...fellBackToWet];

    // Wet ink: the documents themselves, and where to post them. Neither missing is allowed out.
    const address = postalAddress(firm);
    if (inInk.length && !address) throw new Error("The firm's postal address is not set (Team page, Firm Details), so the client would not know where to send the signed originals.");
    const files: Array<{ d: SignedDocument; f: NonNullable<Awaited<ReturnType<typeof deedFile>>> }> = [];
    const missing: SignedDocument[] = [];
    for (const d of inInk) { const f = await deedFile(tenantId, matterId, d, m.deed_job); if (f) files.push({ d, f }); else missing.push(d); }
    if (missing.length) throw Object.assign(new Error(`The ${list(missing.map((d) => signedLabel(d, m.deed_job).toLowerCase()))} ${missing.length === 1 ? 'is' : 'are'} not on the case yet. Add ${missing.length === 1 ? 'it' : 'them'} to the case (Documents), then send the pack again.`), { status: 409 });

    const r = packLetter({ transactionType: m.transaction_type, job: m.deed_job, firstName: (m.client_name ?? m.buyer_names?.[0] ?? '').split(/\s+/)[0] || 'there', property: m.property_address, inInk, envelopes: envelopes.map((e) => e.document), withProvider: [...withProvider], providerLabel: adapter?.label ?? null, address, feeEarner: m.fee_name ?? firm.name, firmName: firm.name, reminder: !!reminder });
    if (override?.subject?.trim()) r.subject = override.subject.trim();
    if (override?.body?.trim()) r.body = override.body.trim();
    const held = messageProblem(r);
    if (held) throw new Error(`Not sent: the message looks wrong (${held}).`);
    // The signing pack's own rules (engine/outbound-rules.ts): the deeds on file, the borrowers, the contract against the register, the witness and dating instructions, the death stop, the details.
    {
      const [{ outboundContext }, { outboundHoldReason }] = await Promise.all([import('./comms/adapters'), import('./engine/outbound-rules')]);
      const base = await outboundContext(tenantId, matterId).catch(() => null);
      const why = outboundHoldReason('signing_pack', {
        subject: r.subject, text: r.body, state: base?.state ?? null, register: base?.register ?? [],
        record: base?.record ?? { matterRef: m.matter_ref, propertyAddress: m.property_address, purchasePricePennies: null, buyerNames: m.buyer_names ?? [], sellerNames: [] },
        known: { ...(base?.known ?? {}), others: [...(base?.known?.others ?? []), firm.name, m.fee_name ?? '', m.client_name ?? '', adapter?.label ?? ''].filter(Boolean) },
        deeds: { wet: inInk, electronic: [...envelopes.map((e) => e.document), ...withProvider], missingFiles: [] },
        recipients: [{ role: 'client', addresses: m.client_emails?.length ? m.client_emails : [m.client_email] }],
        edited: !!(override?.subject?.trim() || override?.body?.trim()),
      });
      if (why) throw new Error(`Not sent: the message looks wrong (${why}).`);
    }
    const { signatureFor, signedHtml, signedText } = await import('./signature');
    const sig = await signatureFor(tenantId, sender).catch(() => null);
    const body = signedText(r.body, sig);
    const html = signedHtml(r.body, sig);
    // Every client signs, so every client gets the pack.
    const { sendFromMailbox } = await import('./comms/adapters');
    const sent = await sendFromMailbox(sender, m.client_emails?.length ? m.client_emails : [m.client_email], r.subject, html, files.map(({ f }) => ({ name: f.fileName, bytes: f.bytes, contentType: f.mime })));
    await query(
      `insert into client_message (tenant_id, matter_id, direction, channel, address, template, subject, body, provider_ref, status) values ($1,$2,'OUT','email',$3,$7,$4,$5,$6,$8)`,
      [tenantId, matterId, (m.client_emails?.length ? m.client_emails : [m.client_email]).join(', '), r.subject, body, sent.messageId, reminder ? 'chase_signed_documents' : 'signing_pack', statusOf(sent.messageId, 'SENT')]
    ).catch(() => {});
    await placeHeld(sent.messageId, matterId);
    return { channel: 'email', messageId: sent.messageId, attached: files.map(({ f }) => f.fileName), envelopes, fellBackToWet };
  },
};
