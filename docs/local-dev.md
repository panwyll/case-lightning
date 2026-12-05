# Running the whole app locally

`next dev` uses a local Postgres database with a demo firm, so every signed-in page works on localhost.

```bash
npm run dev:db              # rebuild conveyi_dev to the known demo state: every migration, the demo firm, its cases and email
npm run dev:db -- --keep    # keep the data, only apply new migrations
```

Then sign in at `http://localhost:3000/api/v1/dev/sign-in`. Add `?as=email` to sign in as someone else, and `&next=/conveyi/...` to choose where you land.

**What is in the demo firm:**
- Anwyll & Co (Demo), with Peter (admin and platform admin), Asha, Ben and Chloe.
- Four live cases run by the real engine: a purchase, a sale, a leasehold purchase and a remortgage.
- Where the local-only seed files exist (`scripts/dev-demo-*.ts`, gitignored, never committed): 22 more live cases, CL-2401 to CL-2422: scenarios from the library run through the real engine to different points, from just instructed to completed, some flagged so a decision waits on Tasks, plus sales, leaseholds, remortgages, a transfer of equity and a chain.
  and email: 13 in Peter's Email page queue (case mail with PDF attachments, one that fits two cases, a possible fraud attempt, bulk) and four sent emails on case timelines.
- About 800 finished cases over two years, for Analytics.
- Fees, targets and client feedback.
- A client portal for DEMO-001. The seed prints its link, and the code appears on the page in development.

**Setup files:**
- `.env.development.local` (gitignored) holds the local settings. It is read only by `next dev`, never by builds, the smoke test or production.
- Microsoft sign-in does not work locally; the Azure values in that file are placeholders.
- Anyone with no mailbox connected gets a stand-in mailbox (`lib/server/dev-mailbox.ts`), so the Email page, File Here and sending can be clicked through: emails come from the seeded tables, attachments from `.dev-mailbox/attachments/<message id>/` (gitignored), drafts, files and sends are kept in memory, and a send is logged, never delivered. It exists only under `next dev` against a local database.
- WhatsApp talks to a stand-in for Meta (`lib/server/dev-whatsapp.ts`): sends are accepted and kept on the case's message history, templates read Approved, nothing leaves the machine. `/dev/whatsapp` is a phone for demos: be any client or any of the firm's people, message the firm's number, and see what CONVEYi does with it (answers from the case, passes it to the fee earner, alerts, the summary). With the local seed files, clients have 07700 900xxx numbers (Ofcom's drama range) and staff confirmed numbers.
- `db/local/000_outside_migrations.sql` creates what prod has that the migrations do not (the `leads` table and Supabase's roles).

The sign-in route refuses to exist in production, or against any database that is not on this machine.
