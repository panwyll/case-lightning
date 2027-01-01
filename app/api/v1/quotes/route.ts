import { NextRequest } from 'next/server';
import { z } from 'zod';
import { ok, fail } from '@/lib/server/http';
import { requireUser } from '@/lib/server/session';
import { clashes, listQuotes, previewQuote, quotesDue, saveQuote, sendQuote, suggestLines } from '@/lib/server/quotes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Input = z.object({
  clientName: z.string().max(200), clientEmail: z.string().max(200), clientPhone: z.string().max(40).nullable(), propertyAddress: z.string().max(300).nullable(),
  kind: z.enum(['purchase', 'sale', 'remortgage', 'transfer']), pricePennies: z.number().int().nonnegative().nullable(),
  facts: z.object({ leasehold: z.boolean(), mortgage: z.boolean(), people: z.number().int().min(1).max(10), wales: z.boolean(), firstTime: z.boolean(), additional: z.boolean(), nonResident: z.boolean(), company: z.boolean(), newBuild: z.boolean() }).partial(),
  lines: z.array(z.object({ label: z.string().max(120), pennies: z.number().int().nonnegative(), type: z.enum(['fee', 'cost']), vat: z.boolean() })).max(40),
});
const Body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('check'), quote: Input }), z.object({ do: z.literal('lines'), quote: Input }), z.object({ do: z.literal('preview'), quote: Input }),
  z.object({ do: z.literal('save'), quote: Input, id: z.string().uuid().nullish() }), z.object({ do: z.literal('send'), quote: Input, id: z.string().uuid().nullish() }),
]);

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    return ok({ quotes: req.nextUrl.searchParams.get('due') ? await quotesDue(user) : await listQuotes(user) });
  } catch (error) { return fail(error); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const b = Body.parse(await req.json());
    if (b.do === 'check') return ok({ clashes: await clashes(user, b.quote) });
    if (b.do === 'lines') return ok({ lines: await suggestLines(user, b.quote) });
    if (b.do === 'preview') return ok(await previewQuote(user, b.quote));
    const q = await saveQuote(user, b.quote, b.id);
    return ok({ quote: b.do === 'send' ? await sendQuote(user, q.id) : q });
  } catch (error) { return fail(error); }
}
