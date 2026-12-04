#!/usr/bin/env bash
# Local development only: the local Postgres database for `next dev` (.env.development.local).
#
#   npm run dev:db             rebuild it to the known demo state: dropped, every migration, the demo firm
#                              (scripts/dev-seed.ts) and its cases: the local demo files where they exist, else
#                              the committed book (scripts/dev-book.ts).
#                              Whatever was filed, approved or sent since is gone. Ids are fixed and dates are relative
#                              to today, so it reads the same every time and a signed-in browser stays signed in.
#   npm run dev:db -- --keep   keep the data: only apply new migrations.
#
# A running dev server can stay up: it reconnects, and the stand-in mailbox forgets its drafts. Refresh the page.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=conveyi_dev
URL="postgres://localhost/$DB"
if [[ "${1:-}" == "--keep" ]]; then
  createdb -h localhost "$DB" 2>/dev/null || true
  psql -h localhost -d "$DB" -q -f db/local/000_outside_migrations.sql
  DATABASE_URL="$URL" npx tsx scripts/migrate.ts | tail -1
  exit 0
fi
t0=$SECONDS
dropdb -h localhost --if-exists --force "$DB"
createdb -h localhost "$DB"
psql -h localhost -d "$DB" -q -f db/local/000_outside_migrations.sql
DATABASE_URL="$URL" npx tsx scripts/migrate.ts | tail -1
DATABASE_URL="$URL" npx tsx scripts/dev-seed.ts
# The curated demo (its cases, email and analytics) is local files only (gitignored): run when present. Without them,
# the committed book of made-up live cases at every point, staged through the engine with nothing sent (scripts/dev-book.ts).
if [[ -f scripts/dev-demo-cases.ts ]]; then
  for f in scripts/dev-demo-cases.ts scripts/dev-demo-emails.ts scripts/dev-demo-analytics.ts; do
    if [[ -f "$f" ]]; then DATABASE_URL="$URL" npx tsx "$f"; fi
  done
else
  DATABASE_URL="$URL" npx tsx scripts/dev-book.ts
fi
# The two cases for showing what the reading catches: a contract pack and an ID check (scripts/dev-showcase.ts).
DATABASE_URL="$URL" npx tsx scripts/dev-showcase.ts
# Tells a running dev server's stand-in mailbox (lib/server/dev-mailbox.ts) to forget drafts made before the reset.
mkdir -p .dev-mailbox && touch .dev-mailbox/reset-at
echo "Demo state rebuilt in $((SECONDS - t0))s. Refresh the page (sign in: http://localhost:3000/api/v1/dev/sign-in)."
