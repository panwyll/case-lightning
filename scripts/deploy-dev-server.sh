#!/usr/bin/env bash
# The hosted dev server (docs/dev-server.md): this working tree, the local demo files included, deployed to the
# conveyi-dev Vercel project. It deploys from a copy linked to conveyi-dev, so this repo's own link (prod) is never
# touched, and the copy has no crons: the demo runs nothing on a timer.
#
#   npm run dev:server:deploy
set -euo pipefail
cd "$(dirname "$0")/.."
# The database first: a deploy that needs a new migration must not go live before it.
bash scripts/dev-server-db.sh
OUT="${TMPDIR:-/tmp}/conveyi-dev-deploy"
mkdir -p "$OUT"
rsync -a --delete --delete-excluded \
  --exclude node_modules --exclude '.next*' --exclude .git --exclude .vercel --exclude '.env*' --exclude .gitignore \
  --exclude .dev-mailbox --exclude test-results --exclude tsconfig.tsbuildinfo --exclude .claude \
  ./ "$OUT/"
mkdir -p "$OUT/.vercel"
echo '{"projectId":"prj_3dPxbUgBRyVM85KdqZsUmaNj7Atl","orgId":"team_ckmzgk2OrjWSvlgU977DuO5R","projectName":"conveyi-dev"}' > "$OUT/.vercel/project.json"
node -e 'const f=process.argv[1],j=JSON.parse(require("fs").readFileSync(f,"utf8"));delete j.crons;require("fs").writeFileSync(f,JSON.stringify(j,null,2))' "$OUT/vercel.json"
printf 'node_modules\n.next*\n' > "$OUT/.vercelignore"
cd "$OUT"
vercel deploy --prod --yes
