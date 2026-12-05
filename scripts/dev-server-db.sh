#!/usr/bin/env bash
# The hosted dev server's database (docs/dev-server.md): its own Supabase project, never prod's.
#
#   npm run dev:server:db -- --connect   once: paste its Session pooler connection string (password filled in; typed
#                                        hidden). Saved to .env.dev-server.local (gitignored) and set on conveyi-dev.
#   npm run dev:server:db                apply new migrations (the deploy runs this too).
#
# The demo itself is filled by the Reseed button on the dev server, which runs next to the database.
set -euo pipefail
cd "$(dirname "$0")/.."
FILE=.env.dev-server.local
export VERCEL_ORG_ID=team_ckmzgk2OrjWSvlgU977DuO5R VERCEL_PROJECT_ID=prj_3dPxbUgBRyVM85KdqZsUmaNj7Atl

if [[ "${1:-}" == "--connect" ]]; then
  read -r -s -p "Session pooler connection string for conveyi-dev (password filled in): " URL; echo
  REF=$(printf '%s' "$URL" | sed -nE 's#^postgres(ql)?://postgres\.([a-z0-9]+):.*#\2#p')
  [[ -n "$REF" ]] || { echo "That does not look like a Supabase pooler string (postgresql://postgres.<ref>:<password>@...)."; exit 1; }
  # Refuse prod's project, whatever was pasted.
  if grep -q "$REF" .env.local 2>/dev/null; then echo "That is the prod project. Use conveyi-dev's."; exit 1; fi
  touch "$FILE"; grep -v '^DEV_SERVER_DATABASE_URL=\|^CONVEYI_DEMO_DB_REF=' "$FILE" > "$FILE.tmp" || true; mv "$FILE.tmp" "$FILE"
  printf 'DEV_SERVER_DATABASE_URL=%s\nCONVEYI_DEMO_DB_REF=%s\n' "$URL" "$REF" >> "$FILE"
  for target in production; do
    vercel env rm DATABASE_URL "$target" --yes >/dev/null 2>&1 || true
    vercel env rm CONVEYI_DEMO_DB_REF "$target" --yes >/dev/null 2>&1 || true
    printf '%s' "$URL" | vercel env add DATABASE_URL "$target" >/dev/null
    printf '%s' "$REF" | vercel env add CONVEYI_DEMO_DB_REF "$target" >/dev/null
  done
  echo "Connected conveyi-dev to Supabase project $REF."
fi

URL=$(sed -n 's/^DEV_SERVER_DATABASE_URL=//p' "$FILE" 2>/dev/null)
[[ -n "$URL" ]] || { echo "No dev server database yet. Run: npm run dev:server:db -- --connect"; exit 1; }
psql "$URL" -q -v ON_ERROR_STOP=1 -f db/local/000_outside_migrations.sql
DATABASE_URL="$URL" npx tsx scripts/migrate.ts | tail -1
psql "$URL" -q -v ON_ERROR_STOP=1 -f db/local/001_after_migrations.sql
