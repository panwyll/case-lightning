/**
 * No case stops by itself. A firm that works only from the Tasks list — doing what is on it and
 * nothing else — and outside parties who answer what they are asked must carry every kind of
 * case from instruction to a closed file. At every point the case has something moving it: a
 * task on the list (a decision, a due step, an issue of ours) or someone it is waiting on who is
 * being chased. A point where there is neither, and the file is not closed, is a stall: a step
 * that only moves when someone goes looking for a button in the flowchart.
 *
 * The conveyancer here never opens the case: every action it takes is one the Tasks list offers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASES, DUE_KEYS, drive, type Policy } from './driver';

for (const c of CASES) for (const policy of ['approve', 'request_further', 'reject', 'escalate', 'refer_to_client', 'indemnity'] as Policy[]) {
  test(`no stall: a ${c.id}${policy === 'approve' ? '' : ` (each decision first answered ${policy.replace(/_/g, ' ')})`} runs from instruction to a closed file on the Tasks list alone`, async () => {
    const r = await drive(c, policy);
    if (!r.closed && process.env.STALL_LOG) console.log(r.log.join('\n'));
    assert.ok(r.closed, `${c.id} stalled ${r.stall}\n  blockers: ${(r.blockers ?? []).join('; ') || '(none)'}\n  last: ${r.log.slice(-6).join(' | ')}`);
    if (process.env.LINT_OUT) (await import('node:fs')).appendFileSync(process.env.LINT_OUT, ((r as { lint?: string[] }).lint ?? []).map((l) => `${c.id} [${policy}] ${l}\n`).join(''));
    assert.deepEqual((r as { lint?: string[] }).lint ?? [], [], `the Tasks list reads wrong on a ${c.id}`);
  });
}

test('every step the drives meet has its action on the Tasks list (an upload, a one-click step, or a form in the task), never "Open Case"', async () => {
  const fs = await import('node:fs');
  const { STEP_UPLOADS, directStep } = await import('../../../app/shared/engine/stepUploads');
  const src = fs.readFileSync(new URL('../../../app/shared/engine/WorkPanel.tsx', import.meta.url), 'utf8');
  const start = src.indexOf('const dueAction = (key: string)');
  const body = src.slice(start, src.indexOf('\n  };\n', start));
  const cases = new Set([...body.matchAll(/case '([a-z0-9_:]+)'/g)].map((m) => m[1]));
  const exact = new Set([...body.matchAll(/key === '([a-z0-9_:]+)'/g)].map((m) => m[1]));
  const prefixes = [...body.matchAll(/startsWith\('([a-z_:]+)'\)/g)].map((m) => m[1]);
  const missing = [...DUE_KEYS].filter(([k]) => !STEP_UPLOADS[k] && !STEP_UPLOADS[k.split(':')[0]] && !directStep(k) && !cases.has(k) && !cases.has(k.split(':')[0]) && !exact.has(k) && !exact.has(k.split(':')[0]) && !prefixes.some((p) => k.startsWith(p)));
  assert.ok(DUE_KEYS.size > 20, `the drives met ${DUE_KEYS.size} step kinds`);
  assert.deepEqual(missing.map(([k, c]) => `${k} (on a ${c})`), []);
});

