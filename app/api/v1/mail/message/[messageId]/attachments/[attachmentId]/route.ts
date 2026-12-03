import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { getMessageAttachment } from '@/lib/server/graph';
import { fail } from '@/lib/server/http';
import { resolveMailbox } from '@/lib/server/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Types a browser shows in a tab; anything else is downloaded, never rendered (an HTML attachment never runs here). */
const VIEWABLE = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/i;

/**
 * One attachment of an email on the Email page, from the signed-in person's own mailbox (or one they have been granted),
 * opened in a new tab: a PDF or image is shown, anything else downloads. Read-only.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ messageId: string; attachmentId: string }> }) {
  try {
    assertFeature('auth');
    assertFeature('graph');
    const user = await requireUser();
    const { messageId, attachmentId } = z.object({ messageId: z.string().min(8).max(400), attachmentId: z.string().min(1).max(1000) }).parse(await params);
    const owner = await resolveMailbox(user, req.nextUrl.searchParams.get('mailbox'));
    const a = await getMessageAttachment(owner.userId, messageId, attachmentId);
    if (!a?.contentBytes) throw Object.assign(new Error('That attachment could not be read from the mailbox.'), { status: 404 });
    const type = String(a.contentType || 'application/octet-stream');
    const name = String(a.name || 'attachment').replace(/["\r\n]/g, '');
    return new NextResponse(new Uint8Array(Buffer.from(a.contentBytes, 'base64')), {
      headers: {
        'Content-Type': VIEWABLE.test(type) ? type : 'application/octet-stream',
        'Content-Disposition': `${VIEWABLE.test(type) ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return fail(error);
  }
}
