# CONVEYi and the NCSC Cloud Security Principles

**Status:** statement, December 2026.
**Prepared by:** AIFTRC LTD (company no. 17313284), which runs CONVEYi.

The [NCSC Cloud Security Principles](https://www.ncsc.gov.uk/collection/cloud/the-cloud-security-principles) are the
fourteen things the UK's National Cyber Security Centre asks a buyer to check about a cloud service. Below is how
CONVEYi meets each one, and where it does not yet. This is our own statement, not a certification. The code-level
detail is in our OWASP ASVS Level 1 review (`docs/security/asvs-l1.md`).

**Who runs what.** CONVEYi is a web app and an Outlook add-in, and the work is split across a few providers:

- **Vercel** hosts the app.
- **Supabase** holds the database and file storage, in London.
- **Your own Microsoft 365** keeps your email and case folders.

Each provider runs its own infrastructure under its own security certifications. We are responsible for the
application, its configuration, and who can reach the data.

## 1. Data in transit protection

Every connection uses TLS:

- browser to app
- app to database and storage
- app to Microsoft Graph and to every connected system

HTTPS is enforced with HSTS, and outbound calls verify certificates. Browser connections use TLS 1.3 with hybrid post-quantum key exchange (X25519MLKEM768) where the browser supports it, provided by our host, Vercel. Stored data and stored secrets use AES-256, which is considered quantum-resistant. Webhooks from outside services are signed, and
the signature is checked before anything in them is read.

## 2. Asset protection and resilience

- **Location:** case records and files are stored in London (Supabase, UK region). Email and case folders stay in
  your own Microsoft 365 tenant. AI providers process content in the USA under their data processing terms. They are
  listed on the security page with what each receives.
- **Encryption at rest:** the database and storage are encrypted by the provider. Microsoft sign-in tokens and the
  keys for connected systems are encrypted again by us with AES-256-GCM before storage.
- **Deletion:** when a firm closes its account, we delete its cases, documents, extracted facts, search index and
  audit log.
- **Resilience:** the app runs on Vercel's managed platform, and the database on Supabase's managed Postgres with
  its backups. **Action:** confirm the backup schedule and point-in-time recovery on the production plan, and write
  down a restore test.

## 3. Separation between customers

Every record carries the firm it belongs to, and every query is scoped to the signed-in person's firm, taken from
their session and never from the request. AI requests are built from one firm's case at a time.

**Action:** the database's own row-level security is a second layer behind the app's scoping, but it is not in
force in production. The app's database login bypasses it. The fix is a dedicated app role (ASVS review, 4.1.3).

## 4. Governance framework

The company has one director, who is accountable for security and data protection. We hold these:

- an ICO registration (in progress at the time of writing)
- the OWASP ASVS Level 1 self-review
- a Cyber Essentials plan (`docs/security/cyber-essentials.md`) with its audit

Security questions from customers are answered by someone who has read the code.

## 5. Operational security

- **Changes:** every change is in version control, typechecked and tested before it goes live. The test suite
  includes a check that no case can stall in the engine.
- **Vulnerabilities:** we run `npm audit`, fix high and critical issues within 14 days, and plan major upgrades.
  **Action:** turn on Dependabot alerts and secret scanning.
- **Monitoring:** server errors go to an error log the owner reviews. The `/api/v1/health` route reports
  configuration, including whether the database enforces row-level security.
- **Incidents:** we tell an affected firm without undue delay, with what happened and what we are doing, so it can
  meet its own duties under UK GDPR.

## 6. Personnel security

One person has production access today: the director. Read-only support access uses a separate database login
that can only read. **Action:** before the first hire, write down the joiner and leaver process (what to grant,
what to revoke) and the vetting for anyone given production access.

## 7. Secure development

The code is reviewed against OWASP ASVS Level 1. Input is validated with schemas, queries are parameterised, and
React escapes output. Files people send us are never served as a page on our domain. Secrets are kept out of the
repository. **Action:** a penetration test by an outside firm, planned alongside Cyber Essentials Plus.

## 8. Supply chain security

The sub-processors are listed on the security page: what each does, what it receives, and where. They are mainly:

- Anthropic
- Groq
- Voyage AI or OpenAI
- Microsoft
- Supabase
- Vercel
- Stripe
- Resend

Some are used only when a firm turns them on: Meta for WhatsApp, the open banking providers, and InfoTrack. Each
is bound by its own data processing terms.
Software dependencies are pinned in a lockfile and audited.

## 9. Secure user management

- **Sign-in:** people sign in with their firm's Microsoft 365 account, so the firm's own MFA and conditional
  access apply. Or they use a one-time link emailed to them: random, single use, short-lived, and rate-limited.
- **Admins:** admins decide who else is an admin.
- **Removing access:** removing a person ends their access within seconds and deletes their tokens.
- **Sign-out:** signing out ends the session on the server.
- **Clients:** clients reach their portal with an unguessable link and a code sent to their email, limited by
  tries and time.

## 10. Identity and authentication

Staff identity comes from Microsoft Entra ID, through a verified publisher app that asks only for the permissions it
needs (listed on the security page). Sessions are signed tokens in `httpOnly`, `secure`, `SameSite` cookies, and
expire after 7 days. Connected systems use keys the firm creates and can withdraw at any time.

## 11. External interface protection

The internet-facing parts are:

- the app
- its API
- the client portal
- the webhooks from Microsoft, Meta and the signing and case systems

Every API route checks who is asking: a signed-in person, a portal token and code, a webhook signature, or the
scheduler's secret. Development-only routes are switched off in production. Security headers are set on every page.
**Action:** add a full Content Security Policy.

## 12. Secure service administration

Production is administered through the Vercel, Supabase and GitHub consoles. **Action:** confirm MFA with an
authenticator app on every one of these, and on Microsoft 365, the domain registrar and DNS. The administering
device has disk encryption, automatic updates and a screen lock. Its firewall and a standard (non-admin) daily
account are actions in the Cyber Essentials audit.

## 13. Audit information for users

Every action on a case is kept in an append-only event log: who did it, when, and what changed. Admin actions are
in an audit log. A firm can see the history of any case in the app and ask us for an export.

## 14. Secure use of the service

The security page tells a firm's IT team what to set up and how to remove CONVEYi:

- grant admin consent in Microsoft Entra
- keep MFA on for staff
- create and withdraw case system keys
- remove the app under Enterprise applications

By default nothing is sent to a client or the other side without a person approving it. An admin can let specific
kinds of message go by themselves, and switch them back.

## Open actions

1. A database app role without `BYPASSRLS` (principle 3).
2. Backups and restore test confirmed and written down (2).
3. MFA confirmed on every admin console (12).
4. Dependabot alerts and secret scanning (5).
5. A Content Security Policy (11).
6. Joiner and leaver process (6).
7. Penetration test (7).
