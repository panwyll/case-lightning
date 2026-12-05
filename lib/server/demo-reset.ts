/**
 * The Reseed button (demo conveniences only: lib/server/local-demo.ts): puts the demo firm back to its known state,
 * as `npm run dev:db` does on this machine, but inside the running app, so the hosted dev server can be reset from the
 * top bar. Every firm's data is wiped (the reference tables stay: prices, analytics parameters, the migrations
 * applied), then the same seed scripts run in the same order. Ids are fixed, so whoever pressed it stays signed in.
 */
import fs from 'node:fs';
import { pool } from './db';
import { localOnly } from './local-demo';
import { mailboxRoot } from './dev-mailbox';

/** What a reset keeps: data that is not a firm's. */
const KEEP = ['schema_migrations', 'analytics_param', 'model_price', 'plan_price'];

/**
 * scripts/dev-<step>.ts, in the order scripts/dev-db.sh runs them: the firm and its people, the ladder of ten cases (one
 * purchase at ten points, with the read documents), and WhatsApp. The demo-* files are local (gitignored) files.
 */
const STEPS: Array<{ file: string; opts?: unknown }> = [{ file: 'seed', opts: { lean: true } }, { file: 'demo-ladder' }, { file: 'demo-ladder-mail' }, { file: 'demo-whatsapp' }];

let running: Promise<{ seconds: number }> | null = null;

export function resetDemo(): Promise<{ seconds: number }> {
  if (!localOnly()) throw Object.assign(new Error('Not found.'), { status: 404 });
  // A second press while one runs waits for that one, rather than wiping it halfway.
  running ??= reset().finally(() => { running = null; });
  return running;
}

async function reset(): Promise<{ seconds: number }> {
  const t0 = Date.now();
  const client = await pool().connect();
  try {
    // One reset at a time across every server instance.
    const { rows: [lock] } = await client.query<{ ok: boolean }>(`select pg_try_advisory_lock(hashtext('conveyi-demo-reset')) as ok`);
    if (!lock.ok) throw Object.assign(new Error('A reset is already running. Try again in a minute.'), { status: 409 });
    try {
      const { rows } = await client.query<{ t: string }>(`select quote_ident(tablename) as t from pg_tables where schemaname = 'public' and not (tablename = any($1))`, [KEEP]);
      if (rows.length) await client.query(`truncate ${rows.map((r) => r.t).join(', ')} restart identity cascade`);
      for (const step of STEPS) {
        const mod = (await import(`../../scripts/dev-${step.file}.ts`)) as { run: (opts?: unknown) => Promise<void> };
        await mod.run(step.opts);
      }
    } finally {
      await client.query(`select pg_advisory_unlock(hashtext('conveyi-demo-reset'))`).catch(() => {});
    }
  } finally {
    client.release();
  }
  // The stand-in mailbox forgets drafts made before the reset (lib/server/dev-mailbox.ts).
  try { fs.mkdirSync(`${mailboxRoot()}/.dev-mailbox`, { recursive: true }); fs.writeFileSync(`${mailboxRoot()}/.dev-mailbox/reset-at`, String(Date.now())); } catch { /* read-only: drafts last until the instance restarts */ }
  return { seconds: Math.round((Date.now() - t0) / 1000) };
}
