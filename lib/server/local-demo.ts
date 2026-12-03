/**
 * The local-only conveniences (dev sign-in, the stand-in mailbox, an access code shown instead of emailed) are on
 * when the database is on this machine AND either this is `next dev` or a local production build was started for a
 * demo with CONVEYI_LOCAL_DEMO=1 (quicker to click around than `next dev`). A deployed app has neither a local
 * database nor that flag, so both conditions keep them off there.
 */
import { config } from './config';

export function databaseIsLocal(url = config.databaseUrl ?? ''): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function localOnly(): boolean {
  return databaseIsLocal() && (process.env.NODE_ENV === 'development' || process.env.CONVEYI_LOCAL_DEMO === '1');
}
