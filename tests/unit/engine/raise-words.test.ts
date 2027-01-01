import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RAISE_WORDS, hasWords, searchWords } from '@/lib/raise-words';
import { ISSUE_KIND_SPEC } from '@/lib/server/engine/issues';
import { scenarioOf } from '@/lib/server/engine/case-scenarios';
import { SHAPE_SPEC } from '@/lib/server/engine/shapes';

test('every entry is something the Raise Issue list offers', () => {
  const src = readFileSync('app/shared/engine/CaseQuickActions.tsx', 'utf8');
  for (const k of Object.keys(RAISE_WORDS)) {
    if (k.startsWith('kind:__')) assert.ok(src.includes(`'${k}'`), k);
    else if (k.startsWith('kind:')) assert.ok(k.slice(5) in ISSUE_KIND_SPEC, k);
    else if (k.startsWith('shape:')) assert.ok(k.slice(6) in SHAPE_SPEC, k);
    else if (k.startsWith('sc:')) assert.ok(scenarioOf(k.slice(3)) && !scenarioOf(k.slice(3))!.retired, k);
    else assert.ok(src.includes(`opt('${k}'`), k);
  }
});
test('typed as people type it: other forms of a word, any order, no match inside a word', () => {
  assert.ok(hasWords(RAISE_WORDS['shape:separating_owners'], searchWords('divorcing')));
  assert.ok(hasWords(RAISE_WORDS['kind:search_adverse_entry'], searchWords('chancel')));
  assert.ok(hasWords('Japanese Knotweed', searchWords('knotweed japanese')));
  assert.ok(!hasWords('current account', searchWords('rent')));
});
