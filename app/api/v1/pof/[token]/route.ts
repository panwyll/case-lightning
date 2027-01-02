import { NextRequest, after } from 'next/server';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { devPofView, isDevPof } from '@/lib/server/dev-pof';
import { query, queryOne, runAsAutomation, runAsSystem } from '@/lib/server/db';
import { engine } from '@/lib/server/engine/adapters';
import { markSubmitted, openRequestByToken, readSubmission, type PofRequestRow } from '@/lib/server/engine/pof-store';
import { FUND_SOURCE_KINDS, type ProofOfFundsSubmission } from '@/lib/server/engine/proof-of-funds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * The client's side of proof of funds (docs/proof-of-funds.md). No login: the link's
 * token is the credential, stored hashed, single-use, expiring. GET returns what the
 * form needs to render (firm, property, first name, the balance hint); POST takes the
 * completed declaration, stores it verbatim, and hands it to the engine, which
 * produces the facts, the flags, the declaration document and the sign-off decision.
 */
const money = z.number().int().nonnegative().max(1_000_000_000_00);
const docId = z.string().uuid();
const submissionSchema = z.object({
  declarant: z.object({ fullName: z.string().min(2).max(140), email: z.string().email().max(200).nullish(), phone: z.string().max(40).nullish() }),
  coDeclarants: z.array(z.string().min(1).max(140)).max(4).optional(),
  purchasePricePennies: money.nullish(),
  mortgageAdvancePennies: money.nullish(),
  sources: z
    .array(
      z.object({
        kind: z.enum(FUND_SOURCE_KINDS),
        amountPennies: money,
        description: z.string().min(1).max(1000),
        accountHolder: z.string().max(140).nullish(),
        bankName: z.string().max(140).nullish(),
        evidenceDocumentIds: z.array(docId).max(12).default([]),
        gift: z.object({ donorName: z.string().min(2).max(140), donorRelationship: z.string().min(1).max(80), donorAddress: z.string().max(300).nullish(), donorEmail: z.string().email().max(200).nullish(), donorPhone: z.string().max(40).nullish(), jointDonorEmail: z.string().email().max(200).nullish(), repayable: z.boolean(), donorAbroad: z.boolean(), jointDonorName: z.string().max(140).nullish(), donorEvidenceDocumentIds: z.array(docId).max(12).default([]), donorCountry: z.string().max(80).nullish(), expectsShare: z.boolean().optional(), willLiveThere: z.boolean().optional(), via: z.string().max(140).nullish(), forBuyer: z.string().max(140).nullish() }).nullish(),
        jointHolderName: z.string().max(140).nullish(),
        jointHolderEmail: z.string().email().max(200).nullish(),
        overseas: z.object({ country: z.string().min(2).max(80), alreadyInUk: z.boolean() }).nullish(),
        owner: z.string().max(140).nullish(),
        notYetReceived: z.boolean().optional(),
      })
    )
    .max(20),
  declarations: z.object({ accurate: z.boolean(), noThirdPartyInterest: z.boolean(), noUndisclosedBorrowing: z.boolean() }),
  clientNote: z.string().max(2000).nullish(),
  answers: z.array(z.object({ queryId: z.string().min(1).max(20), answer: z.string().max(4000), evidenceDocumentIds: z.array(docId).max(12).default([]) })).max(50).optional(),
});

async function context(token: string) {
  const req = await openRequestByToken(token);
  if (!req) return null;
  const m = await queryOne<{ property_address: string; matter_ref: string; buyer_names: string[] | null; tenant_name: string; price: string | null }>(
    `select m.property_address, m.matter_ref, m.buyer_names, t.name as tenant_name, null::text as price from matter m join tenant t on t.id = m.tenant_id where m.id = $1`,
    [req.matter_id]
  );
  if (!m) return null;
  const state = await engine().getState(req.tenant_id, req.matter_id).catch(() => null);
  // A follow-up round starts from the previous declaration, attachments included (they stay on the matter; the client adds to them).
  const prev = req.follow_up_of ? await queryOne<PofRequestRow>(`select * from proof_of_funds_request where id = $1 and matter_id = $2`, [req.follow_up_of, req.matter_id]) : null;
  const prevIds = prev?.submission ? Array.from(new Set(prev.submission.sources.flatMap((s) => [...s.evidenceDocumentIds, ...(s.gift?.donorEvidenceDocumentIds ?? [])]))) : [];
  const prevNames = prevIds.length ? Object.fromEntries((await query<{ id: string; file_name: string | null }>(`select id, file_name from document where id = any($1::uuid[]) and matter_id = $2`, [prevIds, req.matter_id])).map((d) => [d.id, d.file_name ?? d.id])) : {};
  const named = (ids: string[]) => ids.filter((id) => prevNames[id]).map((id) => ({ id, fileName: prevNames[id] }));
  return {
    req,
    view: {
      status: req.status,
      firmName: m.tenant_name,
      propertyAddress: m.property_address,
      matterRef: m.matter_ref,
      firstName: (m.buyer_names?.[0] ?? '').split(/\s+/)[0] || null,
      fullName: m.buyer_names?.[0] ?? null,
      /** The other buyers: each confirms the declaration is theirs too, or gets a round of their own. */
      coBuyers: (state?.partyNames ?? m.buyer_names ?? []).slice(1),
      purchasePricePennies: state?.purchasePricePennies ?? null,
      hasLender: state?.hasLender ?? null,
      noteToClient: req.note_to_client,
      followUp: !!req.follow_up_of,
      expiresAt: new Date(req.expires_at).toISOString(),
      round: state?.proofOfFunds.rounds ?? 1,
      /** The conveyancer's questions sent with this round — the client answers each in the form. */
      queries: state && state.proofOfFunds.requestId === req.id ? Object.values(state.proofOfFunds.queries).filter((q) => q.status === 'sent').map((q) => ({ id: q.id, question: q.question, transaction: q.transaction ? { date: q.transaction.date, description: q.transaction.description, amountPennies: q.transaction.amountPennies } : null })) : [],
      /** What the client declared last time, so a follow-up round starts from it. */
      previous: prev?.submission ? { purchasePricePennies: prev.submission.purchasePricePennies, mortgageAdvancePennies: prev.submission.mortgageAdvancePennies, sources: prev.submission.sources.map((s) => ({ kind: s.kind, amountPennies: s.amountPennies, description: s.description, bankName: s.bankName ?? null, accountHolder: s.accountHolder ?? null, jointHolderName: s.jointHolderName ?? null, jointHolderEmail: s.jointHolderEmail ?? null, gift: s.gift ? { ...s.gift, files: named(s.gift.donorEvidenceDocumentIds) } : null, overseas: s.overseas ?? null, owner: s.owner ?? null, notYetReceived: !!s.notYetReceived, files: named(s.evidenceDocumentIds) })) } : null,
    },
  };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (isDevPof(token)) return ok(devPofView());
    const ctx = await runAsSystem(() => context(token));
    if (!ctx) return ok({ status: 'unknown' }, { status: 404 });
    return ok(ctx.view);
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const body = submissionSchema.parse(await req.json());
    const result = await runAsSystem(async () => {
      const ctx = await context(token);
      if (!ctx) throw Object.assign(new Error('This link is not valid.'), { status: 404 });
      if (ctx.req.status !== 'requested') throw Object.assign(new Error(ctx.req.status === 'submitted' ? 'This form has already been submitted. Thank you.' : 'This link has expired; please ask your conveyancer for a new one.'), { status: 410 });
      // Every attached document must be one uploaded against THIS request (the upload route tags it).
      const ids = Array.from(new Set([...body.sources.flatMap((s) => [...s.evidenceDocumentIds, ...(s.gift?.donorEvidenceDocumentIds ?? [])]), ...(body.answers ?? []).flatMap((a) => a.evidenceDocumentIds)]));
      // …uploaded against this request, or carried over from an earlier round on this matter.
      const docs = ids.length
        ? await query<{ id: string; file_name: string | null }>(`select id, file_name from document where id = any($1::uuid[]) and matter_id = $2 and storage_path like 'pof://%'`, [ids, ctx.req.matter_id])
        : [];
      if (docs.length !== ids.length) throw Object.assign(new Error('One of the attached documents does not belong to this form.'), { status: 400 });
      const submission: ProofOfFundsSubmission = { ...body, purchasePricePennies: body.purchasePricePennies ?? null, mortgageAdvancePennies: body.mortgageAdvancePennies ?? null, clientNote: body.clientNote ?? null, sources: body.sources.map((s) => ({ ...s, gift: s.gift ?? null, overseas: s.overseas ?? null })), answers: body.answers ?? [], round: ctx.view.round, submittedAt: new Date().toISOString() };
      // The client is answered the moment the submission is safely stored. Reading it (every statement through the reader,
      // the briefing, the decision) runs after the response, and the timer sweep picks it up if that does not finish.
      const stored = await markSubmitted(ctx.req.id, submission, null);
      if (!stored) throw Object.assign(new Error('This form has already been submitted. Thank you.'), { status: 409 });
      return { requestId: ctx.req.id, flagged: 0 };
    });
    after(() => readSubmission(result.requestId).catch((err) => console.error('[pof] read after response failed', err)));
    return ok({ ok: true, ...result });
  } catch (error) {
    return fail(error);
  }
}
