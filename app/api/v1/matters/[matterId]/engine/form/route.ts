import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature, config } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { assertMatterAccess } from '@/lib/server/guard';
import { query, queryOne } from '@/lib/server/db';
import { documentBytesLoader, engine } from '@/lib/server/engine/adapters';
import { prepareForm, type PrepDoc } from '@/lib/server/engine/form-prep';
import { readPaper } from '@/lib/server/engine/paper-reading';
import { claudeLlm } from '@/lib/server/engine/llm';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** What a record form opens with. `read=1` reads the chosen document first when it has not been read (once: the reading stays with it). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ matterId: string }> }) {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const { matterId } = z.object({ matterId: z.string().uuid() }).parse(await params);
    await assertMatterAccess(user, matterId);
    const get = (k: string) => req.nextUrl.searchParams.get(k) || undefined;
    const q = z.object({ command: z.string().min(1).max(60), subject: z.string().max(120).optional(), documentId: z.string().uuid().optional(), read: z.literal('1').optional() }).parse({ command: get('command'), subject: get('subject'), documentId: get('documentId'), read: get('read') });
    const svc = engine();
    const load = () => query<{ id: string; doc_type: string | null; created_at: string | Date; extracted_facts: unknown }>(`select id, doc_type, created_at, extracted_facts from document where tenant_id = $1 and matter_id = $2 and superseded_at is null and coalesce(doc_type, '') not in ('PROPOSAL', 'SANDBOX_EMAIL', 'EMAIL', 'FILE_NOTE')`, [user.tenantId, matterId]);
    const [state, matter, contacts, rows] = await Promise.all([
      svc.getState(user.tenantId, matterId),
      queryOne<{ property_address: string | null; buyer_names: string[] | null; seller_names: string[] | null; lender: string | null; counterparty_solicitor: string | null; counterparty_agent: string | null }>(`select property_address, buyer_names, seller_names, lender, counterparty_solicitor, counterparty_agent from matter where id = $1 and tenant_id = $2`, [matterId, user.tenantId]),
      query<{ role: string; name: string | null }>(`select role, name from matter_contact where matter_id = $1 and tenant_id = $2 and role in ('OTHER_SIDE', 'AGENT') order by created_at`, [matterId, user.tenantId]),
      load(),
    ]);
    const named = (role: string) => contacts.find((c) => c.role === role && c.name)?.name ?? null;
    const ours = state.transactionType?.endsWith('sale') ? matter?.seller_names : matter?.buyer_names;
    const prep = (rs: typeof rows) => prepareForm(q.command, {
      state,
      matter: { address: matter?.property_address ?? null, clients: ours ?? [], sellers: matter?.seller_names ?? [], lender: matter?.lender ?? null },
      docs: rs.map((d): PrepDoc => ({ id: d.id, docType: d.doc_type, createdAt: new Date(d.created_at).toISOString(), facts: d.extracted_facts })),
      otherSolicitor: named('OTHER_SIDE') ?? matter?.counterparty_solicitor ?? null,
      agent: named('AGENT') ?? matter?.counterparty_agent ?? null,
      now: new Date(), subject: q.subject ?? null, documentId: q.documentId ?? null,
    });
    let form = prep(rows);
    if (q.read && form.reading === 'unread' && form.documentId && config.anthropicApiKey) {
      try {
        const ref = await svc.getDocument(user.tenantId, matterId, form.documentId);
        const input = ref ? await documentBytesLoader().load(ref) : null;
        if (input) {
          const reading = await readPaper(claudeLlm(), input, { tenantId: user.tenantId, matterId, userId: user.userId }, config.engineExtractModel);
          await query(`update document set extracted_facts = coalesce(extracted_facts, '{}'::jsonb) || jsonb_build_object('paper', $3::jsonb) where id = $1 and tenant_id = $2`, [form.documentId, user.tenantId, JSON.stringify(reading)]);
          form = prep(await load());
        }
      } catch (err) {
        console.warn('[form] the document could not be read', err); // The form opens blank and says Not Read.
      }
    }
    return ok({ form, canRead: !!config.anthropicApiKey });
  } catch (error) {
    return fail(error);
  }
}
