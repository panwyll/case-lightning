import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { queryOne } from '@/lib/server/db';
import { ok, fail } from '@/lib/server/http';
import { rulesOffFor, scanEmail, turnRuleBackOn } from '@/lib/server/template-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ templateId: string }> };

/** Check the template against the outbound rules (the words as they stand in the editor, or as saved), with the rules switched off for it. Nothing is saved. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const { templateId } = z.object({ templateId: z.string().uuid() }).parse(await params);
    const body = z.object({ subject: z.string().max(2000).optional(), body: z.string().max(40_000).optional() }).parse(await req.json().catch(() => ({})));
    const t = await queryOne<{ name: string; category: string; subject_template: string | null; body_template: string }>(`select name, category, subject_template, body_template from template where id = $1 and tenant_id = $2`, [templateId, user.tenantId]);
    if (!t) throw Object.assign(new Error('Template not found.'), { status: 404 });
    const scan = await scanEmail(user.tenantId, { category: t.category, name: t.name, subject: body.subject ?? t.subject_template ?? '', body: body.body ?? t.body_template });
    return ok({ scan, rulesOff: await rulesOffFor(user.tenantId, { templateId }) });
  } catch (error) {
    return fail(error);
  }
}

/** Turn a rule back on for this template (?ruleId=). Its sends are held by it again if the words still break it. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const { templateId } = z.object({ templateId: z.string().uuid() }).parse(await params);
    const ruleId = z.string().min(1).max(80).parse(req.nextUrl.searchParams.get('ruleId'));
    await turnRuleBackOn(user.tenantId, { templateId }, ruleId);
    return ok({ rulesOff: await rulesOffFor(user.tenantId, { templateId }) });
  } catch (error) {
    return fail(error);
  }
}
