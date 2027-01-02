import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { noEmDash, plainWords } from '../../../lib/server/text';

/** No em dash in anything a person can read: every string, template and piece of page text in the app, the site and the emails. */
const DASH = /—|\\u2014|&mdash;|&#8212;|&#x2014;/i;
/** What another system sends us, and the code that takes dashes out. */
const ALLOWED = new Set(['lib/server/text.ts', 'lib/server/integrations/leap/mock.ts']);
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

test('no em dash in any words we show or send', () => {
  const found: string[] = [];
  for (const f of ['app', 'lib', 'components'].filter((d) => fs.existsSync(d)).flatMap(walk)) {
    if (ALLOWED.has(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    if (!DASH.test(text)) continue;
    const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node): void => {
      if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail) {
        if (DASH.test(text.slice(n.pos, n.end).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))) found.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(found, [], 'write a full stop, a comma, a colon or brackets instead');
});

test("a firm's template or a model's draft loses its dashes on the way out; ranges and quotations stay", () => {
  assert.equal(noEmDash('Your purchase of 1 High Street — searches back', ': '), 'Your purchase of 1 High Street: searches back');
  assert.equal(noEmDash('Thank you — we have it.\n— one\nThanks —\nJo'), 'Thank you, we have it.\n- one\nThanks,\nJo');
  assert.equal(noEmDash('<p>Good news &mdash; it is done</p>'), '<p>Good news, it is done</p>');
  assert.equal(noEmDash('10–12 weeks, 2 – 4 people, well-known'), '10–12 weeks, 2 – 4 people, well-known');
  assert.deepEqual(plainWords({ body: 'Yes — soon', quote: 'the Land — edged red' }), { body: 'Yes, soon', quote: 'the Land — edged red' });
});
