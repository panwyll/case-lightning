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
- **The demo:** one purchase told as a chain, "here's one I made earlier" (`scripts/dev-demo-ladder.ts`, a local
  file): Olivia Bennett buying on Ashgrove Road, CL-2501 (just instructed) to CL-2514 (registered). Each case stops the
  moment something arrives from outside (the ID result, the client's form, the searches, the offer, the official
  copies, the seller's forms, the replies, the draft contract, the signed contract and deposit, the money, completion, registration), so
  its Tasks are exactly the fee earner's next work; the next case is that work done and the next thing arrived. Doing
  each case's tasks in turn is the whole transaction's fee-earner work. The Email inbox has four to file live, each
  arriving on the case just before its stop: Northgate's offer for CL-2505, Searchflow's environmental search for
  CL-2504 (each read on filing), the agent chasing CL-2509, and Olivia on CL-2501. CL-2512 has an acknowledgement on
  Tasks with nothing to do but close. The demo's PDFs are read from their stored
  facts on any demo server (`lib/server/demo-readings.ts`), so a demo reads the same with or without an AI key.
  Analytics: two years of finished cases (HIST-, closed, for the Cases tab) and eight weeks of timed work and email
  (`scripts/dev-demo-analytics.ts`, on the cases open each day) for the Time tab. `npm run dev:db -- --full` builds the
  old full book locally.

## How it is kept apart from prod

The demo conveniences (dev sign-in, the stand-in mailbox and WhatsApp, the access code on screen, Reseed) are on only
where `localOnly()` (`lib/server/local-demo.ts`) says so: a local database, or `CONVEYI_DEMO_ENV=1` **and** a database
whose Supabase ref is `CONVEYI_DEMO_DB_REF`. Prod has neither. Email goes into the stand-in mailbox
(`lib/server/dev-mailbox.ts`) and WhatsApp to the stand-in for Meta (`lib/server/dev-whatsapp.ts`); nothing is sent to
anyone, whatever `ENGINE_COMMS` says. There are no AI keys, so the engine uses its templates, as on localhost.

## Commands

```bash
npm run dev:server:db -- --connect   # once: paste the Session pooler connection string (hidden)
npm run dev:server:deploy            # migrate the dev database, then deploy this working tree to conveyi-dev
```

The deploy ships the working tree as it is, uncommitted changes and the gitignored demo files included, from a copy
linked to `conveyi-dev` (`scripts/deploy-dev-server.sh`), so this repo's own Vercel link stays on prod.

## Showing email and WhatsApp

- **Emails sidebar:** the tab on the right edge of every page. Each case's emails as one group conversation: what
  CONVEYi sent (kept in `dev_mail`, migration 150) and every email filed to the case, the firm on the right. It follows
  the page: open a case or one of its tasks and its conversation shows (`app/shared/DevEmailSidebar.tsx`).
- **WhatsApp phone:** WhatsApp Phone in the top bar, or `/dev/whatsapp`. View as the case's client, its fee earner or
  management, and pick the case. That person is made ready as they would be live (a demo number from Ofcom's drama
  range, the client's agreement to updates, a fee earner's proved number with alerts on, management's daily heads-up).
  A client's message is answered from their portal or given to the fee earner; the buttons send an urgent alert on the
  case and the morning heads-up.
