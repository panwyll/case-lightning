import { withoutDeleted } from '@/lib/deleted-tasks';
import { assertFeature, missingFor } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { workItems } from '@/lib/server/engine/my-work';
import { dismissedRefs } from '@/lib/server/task-dismissal';
import { assistantMay } from '@/lib/server/engine/http';
import { actionable } from '@/lib/server/engine/work';
import { toFileCount } from '@/lib/server/mail/filing-queue';
import { quotesDue } from '@/lib/server/quotes';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The two numbers on the sidebar: decisions that need this person, and email to file.
 * The email number is exactly the "to file" count on the Email page — same queue, same
 * page size, bulk mail set apart — so the badge and the page never disagree. Each fails
 * soft to zero — a badge is never worth an error.
 */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const [tasks, email, quotes] = await Promise.all([
      // The badge counts the person's own tasks: cases assigned to them (an assistant, who is on no case, counts what they may do anywhere). Dismissed tasks are out.
      Promise.all([workItems(user, { all: user.role === 'ASSISTANT', who: user.userId }), dismissedRefs(user.tenantId)])
        .then(([{ items }, gone]) => actionable(withoutDeleted(items, gone)).filter((i) => (user.role !== 'ASSISTANT' || assistantMay(i.kind))).length)
        .catch(() => 0),
      missingFor('graph').length === 0
        ? toFileCount(user).catch((e) => {
            // Fail soft to zero, but say why in the log: a missing email_queue table (migration
            // 081 not applied) looks exactly like an empty queue from the sidebar.
            console.warn('[nav counts] email count failed:', (e as Error).message);
            return 0;
          })
        : Promise.resolve(0),
      // Quotes to follow up are on the Tasks page, so they are in its number.
      quotesDue(user).then((q) => q.length).catch(() => 0),
    ]);
    return ok({ tasks: tasks + quotes, email });
  } catch (error) {
    return fail(error);
  }
}
