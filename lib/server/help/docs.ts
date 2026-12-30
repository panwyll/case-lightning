/**
 * What the in-app helper (HelpChat) knows: the product's own docs, read from docs/ and sent to the model as one cached
 * block. Two sets:
 *
 *   customers  what a firm may read: how CONVEYi works, its rules, its integrations. Used on prod and on the hosted demo,
 *              which prospects see. Nothing internal: no security audits or open actions, no sales or marketing
 *              material, no launch checklists, no developer set-up.
 *   everything every doc, for the developer on their own machine (localhost against a local database).
 *
 * Adding a doc a customer may read: put it in docs/ and add its path below. Anything not listed stays internal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { databaseIsLocal } from '../local-demo';

const CUSTOMER_DOCS = [
  'spec/README.md', 'spec/tasks.md', 'spec/triggers.md', 'spec/waits.md', 'spec/issues.md', 'spec/decisions.md', 'spec/ui.md', 'spec/variants.md', 'spec/documents.md',
  'conveyancing-process-model.md', 'transaction-types.md', 'case-model.md', 'caseload-ux.md', 'conveyance-engine.md', 'engine-issues.md', 'engine-eventualities.md',
  'conditions-register.md', 'intake.md', 'email-filing.md', 'sign-in.md', 'proof-of-funds.md', 'whatsapp.md', 'whatsapp-setup.md',
  'intouch-integration.md', 'case-systems.md', 'leap-integration.md', 'infotrack-integration.md', 'two-way-sync-design.md',
  'epa.md', 'epa-categories.md',
  'document-rules/inbound.md', 'document-rules/outbound.md',
  'eventualities/README.md', 'eventualities/parties.md', 'eventualities/property.md', 'eventualities/money.md', 'eventualities/tax.md', 'eventualities/exchange.md', 'eventualities/completion.md',
  'engine-map.md',
];

export type HelpAudience = 'customers' | 'everything';

/** The developer's own machine: every doc. Anywhere else (prod, the hosted demo): the customers' set. */
export function helpAudience(): HelpAudience {
  return databaseIsLocal() && process.env.NODE_ENV === 'development' && !process.env.VERCEL ? 'everything' : 'customers';
}

function allDocs(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return allDocs(p, base);
    return e.name.endsWith('.md') ? [path.relative(base, p)] : [];
  });
}

const cache = new Map<HelpAudience, { text: string; files: string[] }>();

/** The docs as one block, in a fixed order (so the cached prefix never changes between questions). */
export function helpDocs(audience: HelpAudience): { text: string; files: string[] } {
  const hit = cache.get(audience);
  if (hit) return hit;
  const root = path.join(process.cwd(), 'docs');
  const files = (audience === 'everything' ? allDocs(root) : CUSTOMER_DOCS).slice().sort();
  const parts: string[] = [];
  const found: string[] = [];
  for (const f of files) {
    let body: string;
    try { body = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    found.push(f);
    parts.push(`<doc name="${f}">\n${body.trim()}\n</doc>`);
  }
  const out = { text: parts.join('\n\n'), files: found };
  cache.set(audience, out);
  return out;
}
