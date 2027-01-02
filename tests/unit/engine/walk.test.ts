/**
 * Every case again, in no order in particular. The plain drive (no-stall.test.ts) does the first thing on the list each time; here any open
 * task is done, outside parties answer early, late or after being chased, days pass with nothing done, things happen that nobody asked for
 * (the scenario register, a death, a price change), and an issue is given any outcome its kind allows. At every state the Tasks list must read
 * right, and everything it offers must work when it is pressed.
 *
 * WALK_SEEDS=n runs more orders; WALK_OUT=dir keeps every distinct screen met, with the events behind it, for the browser walk.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CASES, drive, type Case, type DriveOptions, type Policy } from './driver';
import { MATTER, USER } from './helpers';
import { matterWork } from '../../../lib/server/engine/work';
import { profileOf } from '../../../lib/server/engine/transactions';
import { SCENARIOS, SCENARIO_IDS, mayBeLease, scenarioProblem } from '../../../lib/server/engine/case-scenarios';
import type { EngineEvent, MatterState } from '../../../lib/server/engine/types';

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const POLICIES: Policy[] = ['approve', 'request_further', 'reject', 'escalate', 'refer_to_client', 'indemnity'];
const PARTY_EVENTS = ['died', 'capacity_lost', 'bankrupt', 'instructing_for_client', 'confidence', 'refuses_to_sign', 'capacity_doubt', 'cdd_refused', 'complaint', 'withhold_from_lender', 'gift_withdrawn', 'uncontactable', 'moving_firm', 'ceasing_to_act', 'donor_died', 'gift_donor_died', 'company_insolvent', 'sanctions_designated', 'contributions_changed', 'fee_dispute', 'third_party_payment', 'cash_paid_in'];
const DEAL_EVENTS = ['contract_race', 'lockout', 'reservation', 'renegotiated', 'sitting_tenant', 'nominee', 'buy_out', 'incentive', 'deposit_direct', 'separate_lender_solicitor'];

const used = new Set<string>();
/** What is not asked for: the register's entries that fit this case now (those not yet met first), or something about a person or the deal. */
const happening = (c: Case, rng: () => number, from: number): NonNullable<DriveOptions['happen']> => { const seen = new Set<string>(); return async (s, run) => {
  const side = profileOf(c.tt).side, pick = <T,>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
  const roll = rng();
  if (roll < 0.7) {
    const here = { side, type: c.tt, leasehold: mayBeLease(side, c.tt, (s.title.facts as { tenure?: string } | null)?.tenure), exchanged: !!s.exchange.exchangedAt, completed: !!s.completion.confirmedAt, hasExchange: profileOf(c.tt).hasExchange };
    const fit = SCENARIO_IDS.filter((id) => !scenarioProblem(SCENARIOS[id], here)), mine = (id: string) => (SCENARIO_IDS.indexOf(id as never) - from * 37 + SCENARIO_IDS.length * 9999) % SCENARIO_IDS.length;
    // Each order starts at its own place in the register, so together they get through it and each can be run again alone.
    const id = fit.filter((x) => !seen.has(x)).sort((a, b) => mine(a) - mine(b))[0];
    if (!id) return null;
    await run({ type: 'record_scenario', scenario: id, detail: 'As reported to us by phone.' });
    used.add(id); seen.add(id);
    return `happened: ${id}`;
  }
  if (roll < 0.85) { const event = pick(PARTY_EVENTS); await run({ type: 'record_party_event', event, party: s.partyNames?.[0] ?? 'Client', hasAttorney: rng() < 0.5, note: 'Told to us by phone.' }); return `happened: ${event}`; }
  if (roll < 0.93 && side !== 'owner') { const event = pick(DEAL_EVENTS); await run({ type: 'record_deal_event', event, detail: `As agreed by email (${Math.floor(rng() * 1e6)}).`, until: null, amountPennies: 500_000 }); return `happened: ${event}`; }
  if (side !== 'owner' && !s.exchange.exchangedAt) { await run({ type: 'record_price_change', toPennies: 29_500_000, reason: 'Agreed after the survey' }); return 'happened: price change'; }
  return null;
}; };

/** What makes one screen different from another: the kind of work, its words (names, figures and dates aside) and the side we are on. */
const screenOf = (i: ReturnType<typeof matterWork>['items'][number], s: MatterState, side: string): string => {
  const words = i.what.replace(/£[\d,.]+/g, '£').replace(/\b\d{1,2} \w{3,9}( \d{4})?\b/g, '#').replace(/\d+/g, '#');
  const iss = i.ref?.type === 'issue' ? s.issues[i.ref.id] : null;
  return [side, i.bucket, i.chip ?? '', iss ? `${iss.kind}:${iss.event ?? ''}:${Object.keys(iss.writtenTo ?? {}).sort().join('+')}:${iss.lenderReply?.answer ?? ''}:${iss.status}` : '', words].join('|');
};

const SEEDS = Number(process.env.WALK_SEEDS ?? 1), FROM = Number(process.env.WALK_FROM ?? 1), OUT = process.env.WALK_OUT;
const screens = new Map<string, { run: string; seq: number; to: number; item: string; bucket: string; what: string; chip: string | null; stage: string; tt: string; at: string; key: string }>();
const RUNS: Record<string, { c: Case; events: EngineEvent[] }> = {};

for (let n = 0; n < SEEDS; n++) CASES.forEach((c, k) => {
  const seed = (FROM + n) * 1000 + k, policy = POLICIES[(FROM + n + k) % POLICIES.length];
  test(`any order: a ${c.id} (order ${seed}, ${policy})`, async () => {
    const rng = mulberry(seed), name = `r${seed}`, side = profileOf(c.tt).side;
    let last: EngineEvent[] = [], kept = false;
    const r = await drive(c, policy, {
      rng, happen: happening(c, rng, (FROM + n) * CASES.length + k), pick: (all) => all[Math.floor(rng() * all.length)] as never,
      onState: (s, now, events) => {
        last = events;
        if (!OUT) return;
        for (const i of matterWork(s, now, { matterRef: 'TEST-001', propertyAddress: '1 Test Street, Testtown TE1 1ST' }).items) {
          const key = screenOf(i, s, side);
          const had = screens.get(key);
          if (had) { if (had.run === name) had.to = events.at(-1)?.seq ?? 0; continue; }
          screens.set(key, { run: name, seq: events.at(-1)?.seq ?? 0, to: events.at(-1)?.seq ?? 0, item: i.id, bucket: i.bucket, what: i.what, chip: i.chip ?? null, stage: s.stage, tt: c.tt, at: now.toISOString(), key });
          kept = true;
        }
      },
    });
    if (OUT && kept) RUNS[name] = { c, events: last };
    const res = r as { closed: boolean; stall?: string; lint?: string[]; refused?: Map<string, string>; log: string[] };
    const wrong = [...(res.lint ?? []).map((x) => `reads wrong: ${x}`), ...[...(res.refused ?? [])].map(([on, why]) => `offered but refused: ${on}: ${why}`), ...(res.closed ? [] : [`stalled: ${res.stall}: ${(r as { blockers?: string[] }).blockers?.join('; ')}`])];
    if (process.env.WALK_LOG) console.log(res.log.join('\n'));
    assert.deepEqual(wrong, [], `last: ${res.log.slice(-8).join(' | ')}`);
  });
});

test('the distinct screens are kept for the browser walk', () => {
  if (!OUT) return;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/w${FROM}.json`, JSON.stringify({ matter: MATTER, user: USER, screens: [...screens.values()], runs: RUNS, scenarios: [...used] }));
});
