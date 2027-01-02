import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPLETION_CONTRACTS } from '@/lib/server/engine/completion';
import { userCommandSchema } from '@/lib/server/engine/http';

/** A record form whose command or field the route does not know loses what the person typed without a word. */
test('every record form is accepted by the route, with every field it asks for', () => {
  const options = (userCommandSchema as unknown as { options: Array<{ shape: Record<string, { value?: unknown; _def?: { value?: unknown } }> }> }).options;
  const lost: string[] = [];
  for (const [type, c] of Object.entries(COMPLETION_CONTRACTS)) {
    const o = options.find((x) => x.shape.type?.value === type);
    if (!o) { lost.push(`${type}: not accepted`); continue; }
    for (const f of c!.fields ?? []) if (!(f.key in o.shape)) lost.push(`${type}.${f.key}`);
  }
  assert.deepEqual(lost, []);
});
