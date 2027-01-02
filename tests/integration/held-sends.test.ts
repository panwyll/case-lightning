/**
 * Migration 158: a message waits, goes once, and can be taken back only while it waits.
 *   DATABASE_URL=postgres://localhost/conveyi_review node --import tsx --test tests/integration/held-sends.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const url = process.env.DATABASE_URL;

test('hold, release once, undo only before it goes', { skip: !url ? 'DATABASE_URL not set' : false }, async () => {
  const { query, queryOne, pool, transaction } = await import('../../lib/server/db');
  const { holdOutgoing, sendNow, heldId, releaseDue, cancelHeld } = await import('../../lib/server/comms/outbound-hold');
  const { personAction } = await import('../../lib/server/engine/person-action');
  const x = crypto.randomUUID().slice(0, 8);
  const t = (await queryOne<{ id: string }>(`insert into tenant (name) values ($1) returning id`, [`Held Firm ${x}`]))!.id;
  const u = (await queryOne<{ id: string }>(`insert into app_user (tenant_id, entra_object_id, email, role, display_name) values ($1,$2,$3,'CONVEYANCER','Alice') returning id`, [t, `oid-${x}`, `a-${x}@firm.example`]))!.id;
  const m = (await queryOne<{ id: string }>(`insert into matter (tenant_id, matter_ref, property_address, created_by, assigned_to) values ($1,$2,'9 Arthur Road',$3,$3) returning id`, [t, `HELD-${x}`, u]))!.id;
  const msg = { kind: 'mailbox' as const, tenantId: t, matterId: m, fromUser: u, to: ['c@client.example'], subject: 'Hello', payload: { html: '<p>Hi</p>' }, attachments: [{ name: 'a.pdf', contentType: 'application/pdf', bytes: Buffer.from('PDF') }] };
  const act = async (fn: () => Promise<unknown>) => {
    const later: Array<() => Promise<void>> = [];
    await personAction({ tenantId: t, matterId: m, userId: u, title: 'Send' }, (w) => { later.push(w); }, fn as () => Promise<void>);
    while (later.length) await later.shift()!();
    return (await queryOne<{ id: string }>(`select id from person_action where matter_id = $1 order by created_at desc limit 1`, [m]))?.id ?? '';
  };
  const sent: string[] = [];
  let bytes = '';
  const deps = { deliver: async (r: { id: string; attachment_bytes: Buffer[] }) => { await new Promise((ok) => setTimeout(ok, 20)); sent.push(r.id); bytes = String(r.attachment_bytes[0]); return { messageId: `<real-${r.id}>` }; }, failed: async () => {} };
  const due = (id: string) => query(`update outbound_hold set release_at = now() - interval '1 second' where id = $1`, [id]);
  const status = async (id: string) => (await queryOne<{ status: string }>(`select status from outbound_hold where id = $1`, [id]))!.status;

  assert.equal(await sendNow(() => holdOutgoing(msg)), null, 'a message someone is waiting for goes at once');

  // Not before its time; then once, however many look at the same moment.
  let a = '', ref: string | null = null;
  a = await act(async () => { ref = await holdOutgoing(msg); });
  const one = heldId(ref)!;
  await releaseDue(deps, { tenantId: t });
  assert.deepEqual(sent, []);
  await due(one);
  await Promise.all([1, 2, 3, 4].map(() => releaseDue(deps, { tenantId: t })));
  await releaseDue(deps, { tenantId: t });
  assert.deepEqual(sent, [one]);
  assert.equal(bytes, 'PDF', 'its file went with it');
  const row = (await queryOne<{ status: string; provider_ref: string; attachment_bytes: Buffer[] }>(`select status, provider_ref, attachment_bytes from outbound_hold where id = $1`, [one]))!;
  assert.deepEqual([row.status, row.provider_ref, row.attachment_bytes.length], ['sent', `<real-${one}>`, 0]);
  assert.equal(await transaction((c) => cancelHeld(c, a)), false, 'gone: it cannot be taken back');

  // Taken back while it waits: never sent.
  a = await act(async () => { ref = await holdOutgoing(msg); });
  const two = heldId(ref)!;
  assert.equal(await transaction((c) => cancelHeld(c, a)), true);
  await due(two);
  await releaseDue(deps, { tenantId: t });
  assert.deepEqual([sent.length, await status(two)], [1, 'cancelled']);

  // A send that fails is recorded once and left for a person.
  await act(async () => { ref = await holdOutgoing(msg); });
  const three = heldId(ref)!;
  await due(three);
  let told = 0;
  const bad = { deliver: async () => { throw new Error('Mailbox full'); }, failed: async () => { told += 1; } };
  await releaseDue(bad as never, { tenantId: t });
  await releaseDue(bad as never, { tenantId: t });
  assert.deepEqual([told, await status(three)], [1, 'failed']);

  // An action that recorded and sent nothing is not kept.
  const n = async () => Number((await queryOne<{ n: string }>(`select count(*)::text n from person_action where matter_id = $1`, [m]))!.n);
  const before = await n();
  await act(async () => {});
  assert.equal(await n(), before);
  await pool().end();
});
