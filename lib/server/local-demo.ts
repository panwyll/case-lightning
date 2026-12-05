/**
 * The demo conveniences (dev sign-in, the stand-in mailbox and WhatsApp, an access code shown instead of emailed, the
 * Reseed button) are on in two places only:
 *
 *   • on this machine: the database is local AND either this is `next dev` or a local production build was started for
 *     a demo with CONVEYI_LOCAL_DEMO=1;
 *   • on the hosted dev server (docs/dev-server.md): CONVEYI_DEMO_ENV=1 AND the database is the demo's own Supabase
 *     project, named by its ref in CONVEYI_DEMO_DB_REF. Prod has neither, and its database is not that project.
 */
import { config } from './config';

export function databaseIsLocal(url = config.databaseUrl ?? ''): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** The database is the hosted demo's own project (its Supabase ref is in the connection string). */
export function databaseIsHostedDemo(url = config.databaseUrl ?? process.env.DATABASE_URL ?? ''): boolean {
  const ref = process.env.CONVEYI_DEMO_DB_REF?.trim() ?? '';
  return /^[a-z0-9]{16,}$/.test(ref) && url.includes(ref);
}

/** The hosted dev server: flagged as the demo, and pointed at the demo's own database. */
export function hostedDemo(): boolean {
  return process.env.CONVEYI_DEMO_ENV === '1' && databaseIsHostedDemo();
}

export function localOnly(): boolean {
  return (databaseIsLocal() && (process.env.NODE_ENV === 'development' || process.env.CONVEYI_LOCAL_DEMO === '1')) || hostedDemo();
}

/** For the seed scripts: a database they may wipe and fill, on this machine or the hosted demo's own. */
export function isDemoDatabase(url = process.env.DATABASE_URL ?? ''): boolean {
  return /localhost|127\.0\.0\.1/.test(url) || databaseIsHostedDemo(url);
}
