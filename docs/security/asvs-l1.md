# OWASP ASVS Level 1: self-review, 4 December 2026

We checked CONVEYi against the [OWASP Application Security Verification Standard 4.0.3](https://owasp.org/www-project-application-security-verification-standard/),
Level 1. Level 1 is the baseline for any web app that holds personal data. This was a self-review of the code and
configuration, not a penetration test. Each result below is one of these:

- **Pass:** the code already met the requirement.
- **Fixed:** the requirement was not met, and is met in this commit.
- **Action:** still open. The fix is outside the code, or is its own piece of work.

Not applicable: we hold no passwords, because people sign in with Microsoft or a one-time emailed link. So the
password rules in V2.1 and V2.4 do not apply.

## Summary

| | Count |
|---|---|
| Fixed in this review | 5 |
| Open actions | 6 |

**Fixed:**

1. Sign-out now ends the session on the server.
2. Files people send us can no longer run as a page on our domain.
3. Database errors no longer reach the browser.
4. The sign-in redirect refuses `/\host`.
5. Next.js is updated past a critical advisory.

**Open actions, most important first:**

1. A database role that cannot bypass row-level security.
2. A full Content Security Policy.
3. The Next 16 upgrade.
4. The zod 4 upgrade.
5. Dependabot.
6. A penetration test.

## V1 Architecture

| Req | Check | Result |
|---|---|---|
| 1.14.x | Production config separate from development | **Pass**: development-only routes (`/api/dev/*`, `/api/v1/dev/*`) answer 410 in production. |

## V2 Authentication

| Req | Check | Result |
|---|---|---|
| 2.2.1 | Anti-automation on sign-in | **Pass**: sign-in links are limited per address and per IP (`lib/server/sign-in-links.ts`). Portal codes are limited to a few per hour and a few wrong tries (`lib/server/access-code.ts`). |
| 2.2.x | Multi-factor | **Pass for Microsoft sign-in:** it inherits the firm's own Entra MFA and conditional access. **Note:** an emailed link is one factor, the mailbox. A per-firm "Microsoft sign-in only" setting is on the roadmap (`docs/security/cyber-essentials-audit.md`). |
| 2.5.x | Credential recovery | **Not applicable**: we hold no passwords. |
| 2.7.x | Out-of-band codes | **Pass**: sign-in links are random (256 bits), single use (an atomic claim) and short-lived. Portal codes are hashed and limited by tries and time. |
| 2.10.x | Service secrets | **Pass**: no secrets in the repository (checked with `git grep` for key patterns). Microsoft tokens and connected-system keys are encrypted with AES-256-GCM before storage (`lib/server/crypto.ts`). |

## V3 Session management

| Req | Check | Result |
|---|---|---|
| 3.1.1 | Session token never in the URL | **Pass**: the token is in a cookie. The Outlook add-in sends it as a bearer header, and it is handed over in the URL fragment, which never reaches a server. |
| 3.2.1 | New token on sign-in | **Pass**: a fresh signed token is made on every sign-in. |
| 3.2.2 to 3.2.3 | Token strength and storage | **Pass**: HS256 JWT signed with a server secret, in an `httpOnly`, `secure`, `SameSite=Lax` cookie. |
| 3.3.1 | Sign-out and expiry end the session | **Fixed**: sign-out only cleared the cookie, so a copied token kept working until it expired (7 days). Sessions now carry an id. Sign-out records that id in `revoked_session` (migration 147), and a revoked id is refused (`lib/server/session.ts`). Before migration 147 runs, sign-out works as it did before. |
| 3.3.x | Removed user loses access | **Pass**: a removed person's session is refused within 15 seconds (`access_removed_at`), and their tokens are deleted. |
| 3.4.1 to 3.4.3 | Cookie attributes | **Pass**: `Secure`, `HttpOnly` and `SameSite=Lax` are set on the session and OAuth cookies. |
| 3.5.x | OAuth state | **Pass**: Microsoft sign-in, admin consent and the prospect scan each set a random `state` in an `httpOnly` cookie and check it on return. |

## V4 Access control

| Req | Check | Result |
|---|---|---|
| 4.1.1 | Checked on the server | **Pass**: every `/api/v1` route was listed and checked. Routes without `requireUser` / `requireRole` each have their own gate. Webhooks check a signature or secret, compared in constant time where it is ours (signing providers, WhatsApp `X-Hub-Signature-256`). Microsoft Graph notifications check the per-subscription `clientState`. Portal and proof-of-funds routes need an unguessable token, and for the portal an emailed code too. Cron routes need `CRON_SECRET`. |
| 4.1.3 | Least privilege | **Pass in the app**: case and mailbox access are per person, and admin actions need the admin role. **Action (important):** the production database login has `BYPASSRLS`, so row-level security is not applied in production (the health check reports `wallEnforced: false`). Firms are kept apart by the app's own tenant scoping on every query. The read side of the ethical wall between two sides of an internal transaction is enforced only by row-level security today, so it is **not in force in production** until this is fixed. The rule that one person cannot handle both sides is a trigger and does apply. **Fix ready:** `db/supabase/app-role.sql` creates `conveyi_app` without `BYPASSRLS`, and migration 148 opens the tables locked down for the public API to it alone. Tested locally: as `conveyi_app` the app returns the same data on every page checked, the wall, human-gate and critical-change integration tests pass, and `/api/v1/health` reports `wallEnforced: true` and `appBlind: []`. What remains is to run it in production and switch `DATABASE_URL`. The security page no longer says the wall is enforced in the database. |
| 4.2.1 | IDOR | **Pass**: case, document and task lookups are scoped by `tenant_id` from the session, never from the request. |
| 4.2.2 | CSRF | **Pass**: the session cookie is `SameSite=Lax`, so other sites cannot send it with a POST. State-changing routes are POST, PATCH or DELETE. Sign-out also answers GET, which is harmless. |
| 4.3.1 | Admin interfaces | **Pass**: admin routes need `role = 'ADMIN'`. The platform owner's pages need the owner flag. |

## V5 Validation, sanitisation and encoding

| Req | Check | Result |
|---|---|---|
| 5.1.x | Input validation | **Pass**: API input is parsed with zod schemas. |
| 5.1.5 | Redirects | **Fixed**: the after-sign-in path refused `//host` but allowed `/\host`, which browsers read as another site. Every redirect already put our own address in front, so this was not exploitable. All four checks now use one helper, `safeNextPath` in `lib/paths.ts`. It refuses `//`, backslashes and control characters, and has a test. |
| 5.2.x | HTML from users | **Pass**: React escapes by default. Email bodies are shown in a sandboxed frame. |
| 5.3.4 | SQL injection | **Pass**: every query is parameterised. The few interpolated identifiers are constants in the code (table lists in `merge.ts`, column fallbacks). |
| 5.3.x | Header injection | **Fixed**: download file names are cleaned of quotes, backslashes and line breaks. Non-ASCII names go in `filename*` (`lib/server/file-headers.ts`). |

## V7 Errors and logging

| Req | Check | Result |
|---|---|---|
| 7.1.1 | No secrets in logs | **Pass**: logs were grepped for tokens, secrets and passwords, and none are logged. |
| 7.4.1 | Generic error to the user | **Fixed**: an unexpected 500 returned the raw error message, which for a database error could name tables and columns. Database (SQLSTATE) and programming errors now return a plain line. The full error goes to the owner's error log (`lib/server/http.ts`). Messages written for people are kept as they are. |
| 7.x | Audit trail | **Pass**: every action on a case is in an append-only event log, and admin actions are in `audit_log`. |

## V8 Data protection

| Req | Check | Result |
|---|---|---|
| 8.2.1 | No caching of sensitive responses | **Pass**: client files are `private, no-store`. Case documents are `private` for 60 seconds. |
| 8.3.1 | Sensitive data not in the URL | **Pass**: portal and proof-of-funds links carry a token, and those pages send no referrer (`Referrer-Policy: no-referrer`). |

## V9 Communications

| Req | Check | Result |
|---|---|---|
| 9.1.1 | TLS everywhere | **Pass**: HTTPS only, with HSTS. Outbound calls verify certificates. |

## V10 Malicious code

| Req | Check | Result |
|---|---|---|
| 10.3.2 | Dependencies | **Fixed**: `npm audit` found a critical Next.js advisory (remote code execution in image optimisation, with SVG). Updated 15.5.27 to 15.5.29, a patch release. **Action:** PostCSS inside Next (high) is fixed only by Next 16. It runs at build time and is not reachable from the live site. Zod 3 (high, memory use on oversized collections) is fixed only by zod 4. Request bodies are capped by the host at 4.5 MB, which limits it. Plan both upgrades as their own work. **Action:** turn on Dependabot alerts and secret scanning in GitHub. |

## V12 Files

| Req | Check | Result |
|---|---|---|
| 12.1.1 | Size limits | **Pass**: portal uploads are capped at 4 MB, proof-of-funds uploads at 15 MB, and a per-day count on each portal. |
| 12.5.x / 12.6 | Serving files people sent | **Fixed**: the case document viewer served a filed file inline with its own content type. An HTML or SVG file from a client or an email could therefore run as a page on our domain. Every file route now uses `lib/server/file-headers.ts`. Only PDF, common photo formats and plain text open in a tab. Other text, HTML included, is shown as plain text. Everything else, SVG included, is downloaded, with `nosniff`. The fix has tests. |
| 12.4.1 | Storage | **Pass**: files are in a private Supabase Storage bucket in London, and are read only through the app. |

## V13 API

| Req | Check | Result |
|---|---|---|
| 13.1.x | Same checks on every API | **Pass**: see 4.1.1. |
| 13.2.x | Content types | **Pass**: JSON routes parse with zod. Webhooks read the raw body to check the signature before parsing. |

## V14 Configuration

| Req | Check | Result |
|---|---|---|
| 14.4.x | Security headers | **Pass**: `nosniff`, `Referrer-Policy`, `Permissions-Policy` and HSTS on every page. Framing: `DENY` on client pages, and `SAMEORIGIN` on the app. **Action:** there is no full Content Security Policy (`script-src`) yet. Next.js needs a per-request nonce for one, which is its own piece of work. React's escaping and the file fixes above cover the main risks meanwhile. |
| 14.2.x | Dependencies kept up to date | See 10.3.2. |

## Open actions

1. **Database role without BYPASSRLS** (4.1.3): this turns the ethical wall on in production. Once `/api/v1/health` reports `wallEnforced: true`, the security page can say the wall is in the database again.
2. **Content Security Policy with nonces** (14.4).
3. **Next 16** (10.3.2, PostCSS).
4. **zod 4** (10.3.2).
5. **Dependabot alerts and secret scanning** in GitHub settings.
6. **Penetration test**, alongside Cyber Essentials Plus.

Also from the Cyber Essentials audit: MFA on every service account, and DMARC from `p=none` to `p=quarantine`.
