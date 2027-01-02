/** A firm's template is checked against the outbound rules before it is saved, and its sends honour the rules it switched off (outbound.md §0.3). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACKS, CHASES, CLIENT_UPDATES, PARTY_NOTICES } from '../../../lib/server/comms/templates';
import { ProductionClientComms, type CommsDeps, type MatterContactInfo } from '../../../lib/server/comms/client-comms';
import { LOCKED_RULES, ruleCanBeTurnedOff, ruleKindForTemplate, runOutboundRules } from '../../../lib/server/engine/outbound-rules';
import { gateTemplateSave, sampleDocVars, sampleState, scanDocText, scanEmailTemplate } from '../../../lib/server/engine/template-scan';
import { createMinimalDocx, EXAMPLE_TEMPLATES, DOC_USAGE, fillTemplate } from '../../../lib/server/doc-templates';
import { docxText } from '../../../lib/server/doc-generate';
import { initialState, type MatterState } from '../../../lib/server/engine/types';
import { TENANT, MATTER } from './helpers';

const scan = (name: string, body: string, subject?: string) => {
  const all = { ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS };
  return scanEmailTemplate({ category: 'Engine', name, subject: subject ?? all[name].subject, body });
};
const ids = (r: ReturnType<typeof scan>) => r.problems.map((p) => p.ruleId);

test('every template maps to its rule kind', () => {
  assert.equal(ruleKindForTemplate('Engine', 'exchanged__sale'), 'client_message');
  assert.equal(ruleKindForTemplate('Engine', 'chase_proof_of_funds'), 'client_message');
  assert.equal(ruleKindForTemplate('Engine', 'ack_client'), 'client_message');
  assert.equal(ruleKindForTemplate('Engine', 'chase_contract_pack'), 'counterparty_message');
  assert.equal(ruleKindForTemplate('Engine', 'exchanged_agent'), 'counterparty_message');
  assert.equal(ruleKindForTemplate('Engine', 'enquiries_to_seller_solicitor'), 'enquiries');
  assert.equal(ruleKindForTemplate('Engine', 'signing_pack'), 'signing_pack');
  assert.equal(ruleKindForTemplate('Engine', 'completion_statement__sale'), 'completion_statement');
  assert.equal(ruleKindForTemplate('Document', 'Report on title'), 'report_on_title');
  assert.equal(ruleKindForTemplate('Document', 'Completion statement (sale)'), 'completion_statement');
  assert.equal(ruleKindForTemplate('Document', 'Client care letter', 'Client'), 'client_message');
  assert.equal(ruleKindForTemplate('Document', 'Redemption statement request', 'Lender'), 'counterparty_message');
  assert.equal(ruleKindForTemplate('Document', 'Our own leaflet', null), null);
  assert.equal(ruleKindForTemplate('General', 'Welcome email'), null, "a firm's own email template is not sent by the engine");
  const all = { ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS };
  assert.deepEqual(Object.keys(all).filter((k) => !ruleKindForTemplate('Engine', k)), [], 'every engine message has a kind');
});

test('every built-in template passes its own scan, and every Doc Packs example does', async () => {
  const all = { ...CLIENT_UPDATES, ...CHASES, ...PARTY_NOTICES, ...ACKS };
  const bad = Object.entries(all).flatMap(([k, t]) => scanEmailTemplate({ category: 'Engine', name: k, subject: t.subject, body: t.body }).problems.map((p) => `${k}: ${p.ruleId} ${p.problem}`));
  assert.deepEqual(bad, []);
  const docBad: string[] = [];
  for (const ex of EXAMPLE_TEMPLATES) {
    const filled = await fillTemplate(createMinimalDocx(ex.paragraphs), { vars: sampleDocVars(), isPremium: false, userId: '', tenantId: TENANT });
    const fields = [...new Set(ex.paragraphs.join('\n').match(/\{\{(\w+)\}\}/g)?.map((m) => m.slice(2, -2)) ?? [])];
    const r = scanDocText({ name: ex.name, sentTo: DOC_USAGE[ex.name]?.to ?? null, text: docxText(filled), fields });
    docBad.push(...r.problems.map((p) => `${ex.name}: ${p.ruleId} ${p.problem}`));
  }
  assert.deepEqual(docBad, []);
});

test('the scan finds a raw date, a wrong-side word, a removed field and a wrong postcode, with the line that broke it', () => {
  const t = CLIENT_UPDATES.exchanged__sale;
  const raw = scan('exchanged__sale', t.body.replace('have been exchanged', 'on 2026-11-30 have been exchanged'));
  assert.deepEqual(ids(raw), ['no_raw_dates']);
  assert.match(raw.problems[0].line ?? '', /on 2026-11-30 have been/);
  assert.ok(raw.problems[0].why.length > 10);

  const side = scan('exchanged__sale', t.body.replace('have been exchanged', 'and your purchase have been exchanged'));
  assert.deepEqual(ids(side), ['right_side_wording']);
  assert.match(side.problems[0].line ?? '', /your purchase/);
  assert.equal(side.problems[0].locked, false);

  const removed = scan('chase_update', CLIENT_UPDATES.chase_update.body.replace('{{waitingOn}}', 'them'));
  assert.deepEqual(ids(removed), ['keeps_placeholders']);
  assert.equal(removed.problems[0].locked, true);

  const pc = scan('exchanged__sale', t.body.replace('have been exchanged', 'for LS6 2QF have been exchanged'));
  assert.deepEqual(ids(pc), ['details_match']);
  assert.match(pc.problems[0].problem, /LS6 2QF/);
  assert.equal(pc.problems[0].locked, true, 'the details check cannot be turned off');

  const link = scan('chase_proof_of_funds', CHASES.chase_proof_of_funds.body.replace('{{resend}}', ''));
  assert.deepEqual(ids(link), ['link_owed'], 'a chase that loses the form link');

  const counter = scan('chase_contract_pack', CHASES.chase_contract_pack.body.replace('{{resend}}', '{{resend}}\n\nOur client is relying on a gifted deposit.'));
  assert.deepEqual(ids(counter), ['no_confidential']);

  const clean = scan('exchanged__sale', t.body);
  assert.deepEqual(clean.problems, []);
  assert.ok(clean.passed.length >= 6, 'the passes are listed');
});

test('save gate: refused without rulesOff, accepted with them and a reason, locked rules always block', () => {
  const side = scan('exchanged__sale', CLIENT_UPDATES.exchanged__sale.body.replace('have been exchanged', 'and your purchase have been exchanged'));
  const refused = gateTemplateSave(side, undefined, []);
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.status, 409);
  const short = gateTemplateSave(side, [{ ruleId: 'right_side_wording', reason: 'ok' }], []);
  assert.equal(!short.ok && short.status, 400, 'a reason of at least 10 characters');
  const okay = gateTemplateSave(side, [{ ruleId: 'right_side_wording', reason: 'Our clients buy and sell in one chain' }], []);
  assert.ok(okay.ok);
  assert.deepEqual(okay.ok && okay.keepOff, [{ ruleId: 'right_side_wording', reason: 'Our clients buy and sell in one chain' }]);
  const extra = gateTemplateSave(side, [{ ruleId: 'right_side_wording', reason: 'Our clients buy and sell in one chain' }, { ruleId: 'no_raw_dates', reason: 'not failing at all here' }], []);
  assert.equal(!extra.ok && extra.status, 400, 'exactly the failing rules');
  // Already off and still failing: no need to list it again.
  assert.ok(gateTemplateSave(side, [], ['right_side_wording']).ok);

  const pc = scan('exchanged__sale', CLIENT_UPDATES.exchanged__sale.body.replace('have been exchanged', 'for LS6 2QF have been exchanged'));
  const locked = gateTemplateSave(pc, [{ ruleId: 'details_match', reason: 'We know this postcode is right' }], []);
  assert.equal(!locked.ok && locked.status, 400);
  assert.match(!locked.ok ? locked.error : '', /cannot be turned off/);
  assert.equal(!gateTemplateSave(pc, [], ['details_match']).ok, true, 'a stored row for a locked rule does not unlock it');
  for (const id of ['message_guard', 'death_stop', 'no_tipping_off', 'details_match', 'no_markers']) assert.ok(LOCKED_RULES.includes(id) && !ruleCanBeTurnedOff(id));

  // A rule switched off that passes now is switched back on.
  const clean = scan('exchanged__sale', CLIENT_UPDATES.exchanged__sale.body);
  const back = gateTemplateSave(clean, [], ['right_side_wording']);
  assert.ok(back.ok && back.turnedBackOn.includes('right_side_wording'));
});

test('a Doc Packs report template without {{report_body}}, or with a wrong postcode, is refused; a letter is judged on its words', () => {
  const vars = sampleDocVars();
  const head = `${vars.firm_name}\nREPORT ON TITLE\nProperty: ${vars.property_address}\n`;
  const ok = scanDocText({ name: 'Report on title', text: `${head}${vars.report_body}`, fields: ['firm_name', 'property_address', 'report_body'] });
  assert.deepEqual(ok.problems, []);
  const noBody = scanDocText({ name: 'Report on title', text: head, fields: ['firm_name', 'property_address'] });
  assert.ok(noBody.problems.some((p) => p.ruleId === 'keeps_placeholders' && p.locked));
  const letter = scanDocText({ name: 'Completion letter', sentTo: 'Client', text: `Dear ${vars.client_names},\n\nYour purchase of 14 Oak Street, Leeds LS6 2QF has completed today.\n\n${vars.assigned_to}`, fields: [] });
  assert.deepEqual(letter.problems.map((p) => p.ruleId), ['details_match']);
  assert.match(letter.problems[0].line ?? '', /LS6 2QF/);
});

// ───────────────────────────── the send honours it ─────────────────────────────

function deps(rulesOff: string[], body: string) {
  const sent: string[] = [];
  const s: MatterState = { ...sampleState('sale'), tenantId: TENANT, matterId: MATTER };
  const info: MatterContactInfo = { matterRef: 'SMI-OAK', propertyAddress: '14 Oak Street, Leeds LS1 2AB', firmName: 'Your Firm LLP', feeEarnerName: 'Alex Carter', feeEarnerUserId: 'u1', clientFirstName: 'Anna', clientEmail: 'anna@example.invalid', clientEmails: ['anna@example.invalid'], transaction: 'sale', clientPhone: null, clientWhatsAppOptIn: false, contacts: {}, completionDate: s.targetCompletionDate };
  const d: CommsDeps = {
    contactInfo: async () => info, whatsapp: null, email: null,
    mailbox: { send: async (_u, _to, subject, html) => { sent.push(`${subject}\n${html}`); return { messageId: 'm1' }; }, draft: async () => ({ messageId: 'd1' }) },
    log: async () => {}, routeToHuman: async () => {}, matterForAddress: async () => null, tenantForAddress: async () => null, chaseMode: 'send',
    templateOverride: async (_t, key) => (key === 'exchanged__sale' ? { subject: '', body, rulesOff } : null),
    outboundContext: async () => ({ state: s, record: { matterRef: 'SMI-OAK', propertyAddress: info.propertyAddress, purchasePricePennies: 30_000_000, buyerNames: [], sellerNames: ['Anna Smith', 'Ben Smith'] }, register: [], known: { titleNumbers: [] } }),
  };
  return { d, sent };
}

test('send: a rule switched off for the template is skipped for its sends; a locked one never is', async () => {
  const wrongSide = CLIENT_UPDATES.exchanged__sale.body.replace('have been exchanged', 'and your purchase have been exchanged');
  const off = deps(['right_side_wording'], wrongSide);
  await new ProductionClientComms(off.d).sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'exchanged', context: {} });
  assert.equal(off.sent.length, 1, 'sent: the firm turned the rule off for this template');

  const on = deps([], wrongSide);
  await assert.rejects(() => new ProductionClientComms(on.d).sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'exchanged', context: {} }), /purchase words on a sale/);
  assert.equal(on.sent.length, 0);

  const wrongPc = CLIENT_UPDATES.exchanged__sale.body.replace('have been exchanged', 'for LS6 2QF have been exchanged');
  const locked = deps(['details_match'], wrongPc);
  await assert.rejects(() => new ProductionClientComms(locked.d).sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'exchanged', context: {} }), /LS6 2QF/);

  // A person's edit is not the firm's template: the rule runs on it.
  const edited = deps(['right_side_wording'], CLIENT_UPDATES.exchanged__sale.body);
  await assert.rejects(() => new ProductionClientComms(edited.d).sendStatusUpdate({ tenantId: TENANT, matterId: MATTER, template: 'exchanged', context: {}, override: { body: wrongSide.replace('{{firstName}}', 'Anna').replace(/\{\{\w+\}\}/g, 'x') } }), /purchase words on a sale/);
});

test('runOutboundRules skips only switchable rules', () => {
  const s = { ...initialState(TENANT, MATTER), enrolled: true, transactionType: 'freehold_sale' as const };
  const ctx = { subject: 'x', text: 'Hello Anna, about your purchase on 2026-11-30 at LS6 2QF.', state: s, record: { propertyAddress: '14 Oak Street, Leeds LS1 2AB', purchasePricePennies: null, buyerNames: [], sellerNames: [] }, register: [] };
  const all = runOutboundRules('client_message', ctx).problems.map((p) => p.id);
  assert.ok(all.includes('right_side_wording') && all.includes('no_raw_dates') && all.includes('details_match'));
  const skipped = runOutboundRules('client_message', ctx, { skip: ['right_side_wording', 'no_raw_dates', 'details_match'] }).problems.map((p) => p.id);
  assert.deepEqual(skipped.filter((id) => ['right_side_wording', 'no_raw_dates'].includes(id)), []);
  assert.ok(skipped.includes('details_match'), 'a locked rule runs whatever the list says');
});
