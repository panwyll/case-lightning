import fs from 'node:fs';
import path from 'node:path';
import { assertFeature } from '@/lib/server/config';
import { requireUser } from '@/lib/server/session';
import { ok, fail } from '@/lib/server/http';
import { outboundRuleCatalogue } from '@/lib/server/engine/outbound-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The document rulebook (docs/document-rules/*.md) as sections, one per file type, for Tools → Document Rules. The
 * markdown is the source: the page shows exactly what the repo says, with its code references.
 */
type Section = { id: string; direction: 'inbound' | 'outbound'; title: string; body: string };

const SMALL = new Set(['a', 'an', 'and', 'or', 'of', 'to', 'the', 'in', 'on', 'for', 'by', 'at', 'from', 'with', 'as']);
/** Headings in Title Case, as the app writes them; codes and acronyms (LLC1, TA6, HMLR) stay as they are. */
const titleCase = (s: string) => s.split(' ').map((w, i) => (/[A-Z0-9]{2,}/.test(w) || (i > 0 && SMALL.has(w.toLowerCase())) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

function sections(direction: Section['direction']): { intro: string; sections: Section[] } {
  const text = fs.readFileSync(path.join(process.cwd(), 'docs', 'document-rules', `${direction}.md`), 'utf8');
  const parts = text.split(/\n(?=## )/);
  const intro = parts[0].replace(/^# .*\n/, '').trim();
  return {
    intro,
    sections: parts.slice(1).map((p) => {
      const [head, ...rest] = p.split('\n');
      const raw = head.replace(/^##\s+/, '').replace(/^\d+\.\s*/, '').replace(/\s*\([^)]*`[^)]*\)/g, '').replace(/`/g, '').trim();
      const title = titleCase(raw);
      return { id: `${direction}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`, direction, title, body: rest.join('\n').replace(/\n---\s*$/, '').trim() };
    }).filter((s) => !/reserved/i.test(s.title)),
  };
}

export async function GET() {
  try {
    assertFeature('auth');
    await requireUser();
    const inbound = sections('inbound');
    const outbound = sections('outbound');
    // Files out, one section per kind of file, from the rule catalogue the send path runs (outbound-rules.ts).
    const ENFORCE: Record<string, string> = { hold: 'Holds the send', warn: 'Warning to answer', manual: 'A person checks' };
    const byKind = new Map<string, { label: string; rows: ReturnType<typeof outboundRuleCatalogue> }>();
    for (const r of outboundRuleCatalogue()) { const k = byKind.get(r.kind) ?? { label: r.kindLabel, rows: [] }; k.rows.push(r); byKind.set(r.kind, k); }
    const cell = (t: string | null) => (t ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const ruleSections: Section[] = [...byKind.entries()].map(([kind, k]) => ({
      id: `outbound-rules-${kind}`,
      direction: 'outbound',
      title: titleCase(k.label),
      body: [
        [[k.rows.filter((r) => r.enforce === 'hold').length, 'holds the send', 'hold the send'], [k.rows.filter((r) => r.enforce === 'warn').length, 'is a warning a person answers before Approve', 'are warnings a person answers before Approve'], [k.rows.filter((r) => r.enforce === 'manual').length, 'is checked by a person', 'are checked by a person']].filter(([n]) => (n as number) > 0).map(([n, one, many]) => `${n} ${n === 1 ? `rule ${one}` : `rules ${many}`}`).join('; ') + '.',
        '',
        '| Rule | What It Checks | When It Fails | Where |',
        '|---|---|---|---|',
        ...k.rows.map((r) => `| **${cell(r.title)}** \`${r.id}\` | ${cell(r.why)} | ${ENFORCE[r.enforce] ?? r.enforce} | ${cell(r.where)} |`),
      ].join('\n'),
    }));
    return ok({ inbound, outbound: { ...outbound, sections: outbound.sections.filter((x) => !/^rules per outbound kind/i.test(x.title)) }, outboundRules: ruleSections });
  } catch (error) {
    return fail(error);
  }
}
