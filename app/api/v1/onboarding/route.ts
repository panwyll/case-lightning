import { NextRequest } from 'next/server';
import { LINKED } from '@/lib/server/case-candidates';
import { z } from 'zod';
import { assertFeature, config } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { query, queryOne } from '@/lib/server/db';
import { getTenantBilling, EntitlementError } from '@/lib/server/plan';
import { getActiveJob, getLatestJob, sinceForLookback, type OnboardingJob } from '@/lib/server/onboarding';
import { writeAudit } from '@/lib/server/audit';
import { captureVoiceProfile } from '@/lib/server/voice';
import { ok, fail } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FREE_LOOKBACK_MONTHS = 3;

/** Start a backlog scan. Trial tenants are clamped to the free lookback; paying firms may go back further. */
export async function POST(req: NextRequest) {
  try {
    assertFeature('auth');
    assertFeature('graph');
    assertFeature('ai');
    const user = await requireUser();
    // lookbackMonths: omitted → free default; null → unlimited (paying firms only).
    const body = z
      .object({ lookbackMonths: z.number().int().positive().nullable().optional() })
      .parse(await req.json().catch(() => ({})));

    if (await getActiveJob(user.userId)) {
      return fail(new Error('An onboarding scan is already in progress.'));
    }

    const billing = await getTenantBilling(user.tenantId);
    if (!billing.entitled) throw new EntitlementError();

    // A full backlog scan is heavy — cap it per calendar month (failed/cancelled runs
    // don't count).
    const cap = config.onboardingMonthlyCap;
    const ran = await queryOne<{ n: number }>(
      `select count(*)::int as n from onboarding_job
       where tenant_id = $1 and created_at >= date_trunc('month', now())
         and status not in ('FAILED', 'CANCELLED')`,
      [user.tenantId]
    );
    if ((ran?.n ?? 0) >= cap) {
      const msg = `You've used all ${cap} backlog scans this month. The limit resets on the 1st.`;
      return fail(Object.assign(new Error(msg), { status: 429 }));
    }
    // Under per-case billing every paying firm has unlimited lookback; a trial is held
    // to the free window (its scan is also date-clamped by trialLookbackDays below).
    const premium = !billing.trialing;
    let months: number | null = body.lookbackMonths === undefined ? FREE_LOOKBACK_MONTHS : body.lookbackMonths;
    if (!premium && (months === null || months > FREE_LOOKBACK_MONTHS)) months = FREE_LOOKBACK_MONTHS;

    let since = sinceForLookback(months);
    // Trial: clamp the backlog to a short window (a taste, not a full backfill) —
    // regardless of the tier being trialled.
    if (billing.trialing) {
      since = new Date(Date.now() - config.trialLookbackDays * 86_400_000).toISOString();
    }
    const job = await queryOne<OnboardingJob>(
      `insert into onboarding_job (tenant_id, user_id, status, lookback_months, since, started_at)
       values ($1,$2,'SCANNING',$3,$4, now())
       returning id, tenant_id, user_id, status, lookback_months, since, scan_cursor, messages_scanned, threads_found, cases_proposed, cases_onboarded, error`,
      [user.tenantId, user.userId, months, since]
    );

    // Learn the user's writing voice from their sent mail while we're scanning, so
    // their first drafts already sound like them. Fire-and-forget — never blocks or
    // fails the scan; refreshes silently on a later scan if this one comes up thin.
    void captureVoiceProfile(user).catch(() => {});

    await writeAudit({
      tenantId: user.tenantId,
      actorUserId: user.userId,
      actionType: 'ONBOARDING_STARTED',
      actionStatus: 'SUCCESS',
      payload: { lookbackMonths: months, premium },
    });

    return ok({ job });
  } catch (error) {
    return fail(error);
  }
}

/** Current job status + counters, plus proposed cases once a review is pending. */
export async function GET() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const job = await getLatestJob(user.userId);
    if (!job) return ok({ job: null, cases: [] });

    let cases: unknown[] = [];
    if (['AWAITING_REVIEW', 'PROVISIONING', 'COMPLETED'].includes(job.status)) {
      const sql = (matched: boolean, linked = LINKED) =>
        `select oc.id, oc.cluster_key, oc.proposed_matter_ref, oc.property_address, oc.buyer_names, oc.seller_names,
                oc.counterparty_solicitor, oc.counterparty_agent, oc.confidence, oc.rationale, oc.error, oc.thread_count, oc.message_count, oc.status, oc.matter_id
                ${matched ? `, oc.matched_matter_id, mm.matter_ref as matched_ref, (${linked.replace(/\bm\./g, 'mm.')}) as matched_linked` : ''}
         from onboarding_case oc ${matched ? 'left join matter mm on mm.id = oc.matched_matter_id' : ''}
         where oc.job_id = $1 and oc.status in ('PROPOSED','APPROVED','ONBOARDED','FAILED','REJECTED')
         order by oc.confidence desc nulls last, oc.message_count desc`;
      // Before migration 145 there is no match to show; the scan still works.
      // Before migration 154, no Clio or Actionstep column to count as linked.
      cases = await query(sql(true), [job.id])
        .catch(() => query(sql(true, 'm.intouch_case_id is not null or m.leap_matter_id is not null'), [job.id]))
        .catch(() => query(sql(false), [job.id]));
    }
    // Where the firm keeps its cases, and how many have come across from there: the review is then a matching of its
    // email to those cases, and anything else is shown apart, unticked.
    const firmSql = (linked: string) =>
      `select t.case_system, (select count(*)::int from matter m where m.tenant_id = t.id and (${linked}) and m.status <> 'MERGED') as linked
         from tenant t where t.id = $1`;
    // Clio and Actionstep cases from migration 154; before it, InTouch and LEAP alone.
    const firm = await queryOne<{ case_system: string | null; linked: number }>(firmSql(LINKED), [user.tenantId])
      .catch(() => queryOne<{ case_system: string | null; linked: number }>(firmSql('m.intouch_case_id is not null or m.leap_matter_id is not null'), [user.tenantId]))
      .catch(() => null);
    return ok({ job, cases, caseSystem: firm?.case_system ?? null, linkedCases: firm?.linked ?? 0 });
  } catch (error) {
    return fail(error);
  }
}

/** Cancel the active job. */
export async function DELETE() {
  try {
    assertFeature('auth');
    const user = await requireUser();
    const job = await getActiveJob(user.userId);
    if (job) {
      await query(
        `update onboarding_job set status = 'CANCELLED', completed_at = now(), updated_at = now() where id = $1`,
        [job.id]
      );
      await writeAudit({
        tenantId: user.tenantId,
        actorUserId: user.userId,
        actionType: 'ONBOARDING_CANCELLED',
        actionStatus: 'SUCCESS',
        payload: { jobId: job.id },
      });
    }
    return ok({ cancelled: Boolean(job) });
  } catch (error) {
    return fail(error);
  }
}
