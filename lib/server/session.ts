/**
 * JWT cookie session, signed with `jose` (replaces the Fastify @fastify/jwt plugin).
 * The cookie holds only { userId }; the full SessionUser is loaded from the DB.
 */
import { SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { query, queryOne, bindDbUser, registerRequestUserResolver, runAsSystem } from './db';
import { config } from './config';
import type { SessionUser } from './types';

export const SESSION_COOKIE = 'cl_session';

// Small cache so the per-query user resolution (db.ts) does not re-verify the JWT each time.
const tokenUserCache = new Map<string, { userId: string; actorId: string | null } | null>();
async function sessionFromRequest(): Promise<{ userId: string; actorId: string | null } | null> {
  let token: string | undefined;
  try {
    token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) {
      const auth = (await headers()).get('authorization');
      if (auth?.startsWith('Bearer ')) token = auth.slice(7);
    }
  } catch {
    return null; // not inside a request (cron, scripts, build)
  }
  if (!token) return null;
  const hit = tokenUserCache.get(token);
  if (hit !== undefined) return hit;
  const v = await verifySession(token);
  const verified = v && !(await isRevoked(v.jti)) ? { userId: v.userId, actorId: v.actorId } : null;
  if (tokenUserCache.size > 500) tokenUserCache.clear();
  tokenUserCache.set(token, verified);
  return verified;
}
const userIdFromRequest = async (): Promise<string | null> => (await sessionFromRequest())?.userId ?? null;
/** The admin behind a view-as session on the current request, from the token alone (no database read). */
export const actingUserFromRequest = async (): Promise<string | null> => (await sessionFromRequest())?.actorId ?? null;
// Every query made while handling a request now carries the signed-in user for the
// database's ethical-wall check (migration 068) — no route has to remember to do it.
registerRequestUserResolver(userIdFromRequest);
export const OAUTH_STATE_COOKIE = 'cl_oauth_state';
// Which surface started the OAuth round trip. The add-in signs in inside an Office
// dialog and needs the /addin/auth-complete bridge to hand the token back to the task
// pane; a web signup has no dialog and should land straight in the app.
export const OAUTH_FLOW_COOKIE = 'cl_oauth_flow';
// Where the person was headed when the sign-in wall stopped them, so the round trip
// through Microsoft lands them there rather than on a generic screen.
export const OAUTH_NEXT_COOKIE = 'cl_oauth_next';

function secret(): Uint8Array {
  if (!config.sessionJwtSecret) throw new Error('SESSION_JWT_SECRET is not set');
  return new TextEncoder().encode(config.sessionJwtSecret);
}

/** `actorId`: an admin viewing the app as `userId`. The session acts as the target; the actor is remembered so they can return. */
export async function signSession(userId: string, actorId?: string | null): Promise<string> {
  return new SignJWT(actorId ? { userId, actorId } : { userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret());
}

export async function verifySession(token: string): Promise<{ userId: string; actorId: string | null; jti: string | null; exp: number | null } | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.userId !== 'string') return null;
    return { userId: payload.userId, actorId: typeof payload.actorId === 'string' ? payload.actorId : null, jti: typeof payload.jti === 'string' ? payload.jti : null, exp: typeof payload.exp === 'number' ? payload.exp : null };
  } catch {
    return null;
  }
}

/** Whether migration 147 has run. Until it has, sign-out only clears the cookie, as before, and no one is refused. */
let revocable: boolean | null = null;
async function canRevoke(): Promise<boolean> {
  if (revocable) return true;
  // As the system: a lookup made while working out who the request is must not ask who the request is.
  const r = await runAsSystem(() => queryOne<{ ok: boolean }>(`select to_regclass('revoked_session') is not null as ok`)).catch(() => null);
  revocable = !!r?.ok;
  return revocable;
}

/** Revoked for good; live checked again after a few seconds, as the user row is (SESSION_USER_TTL_MS). */
const revokedCache = new Map<string, number>();
const liveCache = new Map<string, number>();
async function isRevoked(jti: string | null): Promise<boolean> {
  if (!jti) return false;
  if (revokedCache.has(jti)) return true;
  const live = liveCache.get(jti);
  if (live && Date.now() - live < 15_000) return false;
  if (!(await canRevoke())) return false;
  const hit = await runAsSystem(() => queryOne<{ jti: string }>(`select jti from revoked_session where jti = $1`, [jti])).catch(() => null);
  if (hit) { if (revokedCache.size > 2000) revokedCache.clear(); revokedCache.set(jti, Date.now()); }
  else { if (liveCache.size > 2000) liveCache.clear(); liveCache.set(jti, Date.now()); }
  return !!hit;
}

/** Sign-out: the session's token is refused from now until it would have expired. Old rows are cleared as it goes. */
export async function revokeSession(token: string | null | undefined): Promise<void> {
  if (!token) return;
  const v = await verifySession(token);
  if (!v?.jti) return;
  revokedCache.set(v.jti, Date.now());
  liveCache.delete(v.jti);
  tokenUserCache.delete(token);
  if (!(await canRevoke())) return;
  const expires = new Date((v.exp ?? Math.floor(Date.now() / 1000) + 7 * 86400) * 1000).toISOString();
  await runAsSystem(async () => {
    await query(`insert into revoked_session (jti, user_id, expires_at) values ($1, $2, $3) on conflict (jti) do nothing`, [v.jti, v.userId, expires]);
    await query(`delete from revoked_session where expires_at < now()`).catch(() => {});
  });
}

/** Reads the session cookie and loads the current user, or null if unauthenticated. */
/** The user row, for a few seconds per session: a page open fires several requests at once and each paid for the same lookup. A role change or removal takes effect within this window. */
const SESSION_USER_TTL_MS = 15_000;
const sessionUserCache = new Map<string, { at: number; user: SessionUser }>();

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  // Cookie works in Outlook on the web; on desktop the dialog and taskpane have
  // separate cookie jars, so we also accept the session as a bearer token.
  let token = store.get(SESSION_COOKIE)?.value;
  if (!token) {
    const auth = (await headers()).get('authorization');
    if (auth?.startsWith('Bearer ')) token = auth.slice(7);
  }
  if (!token) return null;

  const verified = await verifySession(token);
  if (!verified) return null;
  if (await isRevoked(verified.jti)) return null;

  const cacheKey = `${verified.userId}:${verified.actorId ?? ''}`;
  const cached = sessionUserCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SESSION_USER_TTL_MS) {
    const user = structuredClone(cached.user);
    bindDbUser(user.userId, user.actor?.userId ?? null);
    return user;
  }
  const user = await queryOne<SessionUser>(
    // An account whose access was removed (135) has no session, wherever the token came from.
    `select id as "userId", tenant_id as "tenantId", role, email, display_name as "displayName", case_access as "caseAccess", mailbox_access as "mailboxAccess", is_developer as "isDeveloper"
     from app_user where id = $1 and access_removed_at is null`,
    [verified.userId]
  );
  if (!user) return null;
  // View-as: the session is the target's, but only while the actor is still an admin of
  // the same firm. A demoted or removed admin's view-as session dies with their role.
  if (verified.actorId) {
    const actor = await queryOne<{ id: string; email: string; display_name: string | null }>(
      `select id, email, display_name from app_user where id = $1 and tenant_id = $2 and role = 'ADMIN' and access_removed_at is null`,
      [verified.actorId, user.tenantId]
    );
    if (!actor) return null;
    user.actor = { userId: actor.id, email: actor.email, displayName: actor.display_name };
  }
  if (sessionUserCache.size > 500) sessionUserCache.clear();
  sessionUserCache.set(cacheKey, { at: Date.now(), user: structuredClone(user) });
  // Every query from here on carries this user for the database's ethical-wall check.
  bindDbUser(user.userId, user.actor?.userId ?? null);
  return user;
}

export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthenticated');
    this.name = 'UnauthorizedError';
  }
}

/** Loads the session user or throws UnauthorizedError (→ 401 in the route handler). */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export class ForbiddenError extends Error {
  constructor() {
    super('Forbidden');
    this.name = 'ForbiddenError';
  }
}

/** Loads the session user and asserts one of the given roles (→ 403 otherwise). */
export async function requireRole(roles: SessionUser['role'][]): Promise<SessionUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) throw new ForbiddenError();
  return user;
}
