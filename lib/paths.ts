/**
 * Every in-app URL, in one place.
 *
 * The conveyancer's app lives under /conveyi, alongside the product's own marketing
 * pages — CONVEYi is the product, so its screens carry its name. These used to sit at
 * the root (/cases, /decisions/…); next.config.ts permanently redirects the old paths,
 * and nothing should hardcode either shape again. Import from here instead — it is a
 * plain module with no server dependencies, so middleware, server code and client
 * components can all use it.
 */
export const APP_BASE = '/conveyi';

export const paths = {
  // ── the conveyancer's app (behind sign-in) ──
  /** The caseload board and the list under it: one page. */
  cases: `${APP_BASE}/matters`,
  /** The one work list: tasks, drafts, chases, decisions. */
  tasks: `${APP_BASE}/admin?tab=mywork`,
  integrations: `${APP_BASE}/integrations`,
  analytics: `${APP_BASE}/analytics`,
  /** The workload baseline: where the week goes, from the conveyancer's own mailbox (docs/workload-baseline.md). */
  baseline: `${APP_BASE}/baseline`,
  /** The onboarding measurement: two months of inbox and InTouch as a typical week (docs/epa-categories.md). */
  measure: `${APP_BASE}/integrations/measure`,
  email: `${APP_BASE}/email`,
  /** What people have done, with Undo (docs/spec/undo.md). */
  activity: `${APP_BASE}/activity`,
  decision: (eventId: string) => `${APP_BASE}/decisions/${eventId}`,
  /** Every open case as a list, to pick one from. */
  matters: `${APP_BASE}/matters`,
  /** The matter, as a person reads it: stages, steps, then the case data. */
  matter: (matterId: string) => `${APP_BASE}/matters/${matterId}`,
  /** The engine's own view of the matter: workstreams, decisions, timeline, diagnostics. */
  engineMatter: (matterId: string) => `${APP_BASE}/engine/${matterId}`,
  matterShadow: (matterId: string) => `${APP_BASE}/engine/${matterId}/shadow`,
  machineMap: `${APP_BASE}/engine/map`,
  /** Every check on every file in and out, from docs/document-rules (Tools). */
  documentRules: `${APP_BASE}/engine/documents`,
  /** The scenario library: sandbox cases driven through the real engine (admins). */
  scenarios: `${APP_BASE}/engine/scenarios`,
  /** The firm's lender directory: Part 2 requirements the engine applies when an offer names the lender (admins). */
  lenders: `${APP_BASE}/engine/lenders`,
  /** The firm's rules: sign-offs, timers, messages, document rules (admins). */
  rules: `${APP_BASE}/engine/rules`,
  shadowQueue: `${APP_BASE}/engine/rules`,
  account: `${APP_BASE}/account`,
  admin: `${APP_BASE}/admin`,
  leap: `${APP_BASE}/integrations/leap`,
  whatsapp: `${APP_BASE}/integrations/whatsapp`,

  // ── getting in ──
  signIn: `${APP_BASE}/sign-in`,
  /** Where an unauthenticated visitor is sent, remembering where they were headed. */
  signInTo: (next?: string | null) => (next && next.startsWith('/') ? `${APP_BASE}/sign-in?next=${encodeURIComponent(next)}` : `${APP_BASE}/sign-in`),
  /**
   * Where a person lands once signed in: their caseload — every open matter the firm has,
   * whether or not the engine is following it yet. Not Today, which only knows tracked ones.
   */
  afterSignIn: `${APP_BASE}/matters`,
  /** Where a new firm's first admin lands: where it keeps its cases, then connecting them, then its email. */
  setup: `${APP_BASE}/setup`,

  // ── public: marketing, signup, and the client-facing form ──
  home: '/',
  product: APP_BASE,
  getStarted: '/get-started',
  support: `${APP_BASE}/support`,
  proofOfFunds: (token: string) => `/pof/${token}`,
} as const;

/**
 * The paths middleware guards. Everything under /conveyi is public marketing EXCEPT
 * these — so the list is explicit rather than a prefix match, and a new marketing page
 * can never accidentally end up behind the sign-in wall.
 */
export const PROTECTED_SEGMENTS = ['cases', 'email', 'activity', 'matters', 'decisions', 'engine', 'account', 'admin', 'integrations'] as const;

export function isProtectedPath(pathname: string): boolean {
  if (!pathname.startsWith(`${APP_BASE}/`)) return false;
  const seg = pathname.slice(APP_BASE.length + 1).split('/')[0];
  return (PROTECTED_SEGMENTS as readonly string[]).includes(seg);
}

/**
 * A page to go back to after sign-in, only ever a path on this site. "//host" and "/\host" are read by browsers as
 * another site, so both are refused, as is anything carrying a control character.
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  return next;
}
