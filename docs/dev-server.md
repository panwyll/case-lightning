# The hosted dev server

The demo firm, as on localhost (`npm run dev:db`), on Vercel and Supabase, for demos without a laptop's database.

- **Vercel:** project `conveyi-dev` (https://conveyi-dev.vercel.app), separate from prod's `case-lightning`. No crons.
- **Supabase:** project `conveyi-dev` in the Panwy organisation, Frankfurt, separate from prod. On the free plan it
  pauses after a week unused; restore it from the Supabase dashboard.
- **Database URL:** the app's `DATABASE_URL` on Vercel is Supabase's transaction pooler (port 6543). The session
  pooler (5432) caps clients on the free plan and Analytics' parallel queries hit `EMAXCONNSESSION`. Migrations and the
  seed scripts still use the session pooler (`DEV_SERVER_DATABASE_URL`).
- **Sign in:** only with the key: `DEV_SERVER_SIGN_IN` in `.env.dev-server.local` (gitignored). Without the key the
  sign-in route answers Not Found, as it does on prod.
- **Reseed:** the button in the top bar (Reseed, then Reset Every Case?) wipes every firm's data and builds the demo
  again, as `npm run dev:db` does, in the server, next to the database (`lib/server/demo-reset.ts`). About four minutes
  hosted, under a minute locally. The same button is on localhost.
- **The demo:** one purchase told ten times, "here's one I made earlier" (`scripts/dev-demo-ladder.ts`, a local file):
  Olivia Bennett buying 27 Ashgrove Road, CL-2501 (just instructed) to CL-2510 (completed). CL-2502 has the ID report
  read (refer: a possible PEP, the address, the name), CL-2506 the contract pack read (the register's fraud marks, the
  contract's terms, the title number a digit out), CL-2508 the report on title drafted, CL-2509 the completion
  statement. The Email inbox has four to file live: Northgate's offer for CL-2504 and Searchflow's environmental
  search for CL-2503 (each read on filing, raising its decision), the agent chasing CL-2507, and Olivia on CL-2501.
  CL-2509 has an acknowledgement on Tasks with nothing to do but close. The demo's PDFs are read from their stored
  facts on any demo server (`lib/server/demo-readings.ts`), so a demo reads the same with or without an AI key.
  Analytics: two years of finished cases (HIST-, closed, for the Cases tab) and eight weeks of timed work and email
  (`scripts/dev-demo-analytics.ts`, on the cases open each day) for the Time tab. `npm run dev:db -- --full` builds the
  old full book locally.

## How it is kept apart from prod

The demo conveniences (dev sign-in, the stand-in mailbox and WhatsApp, the access code on screen, Reseed) are on only
where `localOnly()` (`lib/server/local-demo.ts`) says so: a local database, or `CONVEYI_DEMO_ENV=1` **and** a database
whose Supabase ref is `CONVEYI_DEMO_DB_REF`. Prod has neither. Comms are the mocks (`ENGINE_COMMS=mock`); nothing is
sent to anyone. There are no AI keys, so the engine uses its templates, as on localhost.

## Commands

```bash
npm run dev:server:db -- --connect   # once: paste the Session pooler connection string (hidden)
npm run dev:server:deploy            # migrate the dev database, then deploy this working tree to conveyi-dev
```

The deploy ships the working tree as it is, uncommitted changes and the gitignored demo files included, from a copy
linked to `conveyi-dev` (`scripts/deploy-dev-server.sh`), so this repo's own Vercel link stays on prod.
