import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireRole } from '@/lib/server/session';
import { queryOne } from '@/lib/server/db';
import { ok, fail } from '@/lib/server/http';
import { gate, rulesOffFor, saveRulesOff, scanDocFile, turnRuleBackOn } from '@/lib/server/template-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Check the document against the outbound rules (the stored file), with the rules switched off for it. With `rulesOff`
 * ([{ ruleId, reason }]): turn those failing rules off for the stored file, through the same gate as a Replace.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const { id } = z.object({ id: z.string().uuid() }).parse(await params);
    const body = z.object({ rulesOff: z.array(z.object({ ruleId: z.string().min(1).max(80), reason: z.string().max(1000) })).max(40).optional() }).parse(await req.json().catch(() => ({})));
    const t = await queryOne<{ name: string; file_content: Buffer }>(`select name, file_content from doc_template where id = $1 and tenant_id = $2`, [id, user.tenantId]);
    if (!t) throw Object.assign(new Error('Document not found.'), { status: 404 });
    const scan = await scanDocFile(user.tenantId, t.name, Buffer.from(t.file_content));
    if (body.rulesOff?.length) {
      const { stored, result } = await gate(user.tenantId, { docTemplateId: id }, scan, body.rulesOff);
      if (!result.ok) return NextResponse.json({ error: result.error, scan, rulesOff: stored }, { status: result.status });
      await saveRulesOff(user.tenantId, user.userId, { docTemplateId: id }, result.keepOff, result.turnedBackOn);
      return ok({ scan, turnedBackOn: result.turnedBackOn, rulesOff: await rulesOffFor(user.tenantId, { docTemplateId: id }) });
    }
    return ok({ scan, rulesOff: await rulesOffFor(user.tenantId, { docTemplateId: id }) });
  } catch (error) {
    return fail(error);
  }
}

/** Turn a rule back on for this document (?ruleId=). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    assertFeature('auth');
    const user = await requireRole(['ADMIN']);
    const { id } = z.object({ id: z.string().uuid() }).parse(await params);
    const ruleId = z.string().min(1).max(80).parse(req.nextUrl.searchParams.get('ruleId'));
    await turnRuleBackOn(user.tenantId, { docTemplateId: id }, ruleId);
    return ok({ rulesOff: await rulesOffFor(user.tenantId, { docTemplateId: id }) });
  } catch (error) {
    return fail(error);
  }
}
