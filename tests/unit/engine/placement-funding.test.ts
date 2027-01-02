/**
 * A case taken on part-way through: on a purchase, the person confirming where it is also says whether it has a mortgage
 * (the firm's case system does not), and the mortgage step appears or goes with it (docs/spec/triggers.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, TENANT, MATTER, USER } from './helpers';

test('confirming a purchase as mortgaged adds the mortgage step; as cash leaves it off', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: [], placing: 'Taken on from InTouch part-way through' });
  await h.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: [], hasLender: true });
  const s = await h.svc.getState(TENANT, MATTER);
  assert.equal(s.hasLender, true);
  assert.equal(s.placement?.status, 'confirmed');

  const h2 = harness();
  await h2.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: [], placing: 'Taken on part-way through' });
  await h2.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: [], hasLender: false });
  assert.equal((await h2.svc.getState(TENANT, MATTER)).hasLender, false, 'already cash: nothing changes');
});

test('on a sale, the funding answer is ignored', async () => {
  const h = harness();
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, transactionType: 'freehold_sale', hasLender: false, requiredSearches: [], placing: 'Taken on part-way through' });
  await h.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: [], hasLender: true });
  assert.equal((await h.svc.getState(TENANT, MATTER)).hasLender, false);
});

test('confirming where a case is starts the checks not said to be done, and a mortgage it always had is not news', async () => {
  const h = harness();
  h.ports.autoStartOnEnrol = true;
  await h.store.setLevel(TENANT, 'client_update', 'propose');
  await h.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: [], placing: 'Taken on from InTouch part-way through' });
  const asked = async () => Object.values((await h.svc.getState(TENANT, MATTER)).proposals).filter((p) => p.detail.kind === 'id_check_request').length;
  assert.equal(await asked(), 0, 'nothing while it is being placed');
  await h.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: [], hasLender: true });
  assert.equal(await asked(), 1);
  assert.deepEqual(Object.values((await h.svc.getState(TENANT, MATTER)).issues), []);

  const done = harness();
  done.ports.autoStartOnEnrol = true;
  await done.store.setLevel(TENANT, 'client_update', 'propose');
  await done.svc.run(TENANT, MATTER, { type: 'enrol', actor: USER, hasLender: false, requiredSearches: [], placing: 'Taken on part-way through' });
  await done.svc.run(TENANT, MATTER, { type: 'confirm_placement', actor: USER, steps: ['id_check'], hasLender: false });
  assert.equal(Object.values((await done.svc.getState(TENANT, MATTER)).proposals).filter((p) => p.detail.kind === 'id_check_request').length, 0, 'said to be done: not asked for');
});
