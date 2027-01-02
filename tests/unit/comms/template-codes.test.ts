import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageInfo } from '../../../lib/server/engine/messages';
import { DOC_USAGE } from '../../../lib/server/doc-templates';
import { EMAIL_TEMPLATE_CODES, DOC_TEMPLATE_CODES, emailTemplateFor, templateCode } from '../../../lib/template-codes';

test('every built-in email template has a code', () => {
  const missing = Object.keys(messageInfo()).filter((k) => !EMAIL_TEMPLATE_CODES[k]);
  assert.deepEqual(missing, [], `give these the next free code in their group in lib/template-codes.ts: ${missing.join(', ')}`);
});

test('every built-in document template has a code', () => {
  const missing = Object.keys(DOC_USAGE).filter((n) => !DOC_TEMPLATE_CODES[n]);
  assert.deepEqual(missing, [], `give these the next free DOC code in lib/template-codes.ts: ${missing.join(', ')}`);
});

test('no two templates share a code, and every code has the house shape', () => {
  const codes = [...Object.values(EMAIL_TEMPLATE_CODES), ...Object.values(DOC_TEMPLATE_CODES)];
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, /^(UPD|CHS|ACK|NTC|DOC)-\d{2}(-(SAL|REM|TOE|DED|PTY|CLI|LEN))?$/);
});

test('a version for another kind of case shares its base number', () => {
  for (const [k, c] of Object.entries(EMAIL_TEMPLATE_CODES)) {
    if (!k.includes('__')) continue;
    assert.ok(c.startsWith(`${EMAIL_TEMPLATE_CODES[k.split('__')[0]]}-`), `${k} is ${c}`);
  }
});

test('a case is pointed at the version it actually sends', () => {
  assert.equal(emailTemplateFor('completed', 'freehold_sale'), 'completed__sale');
  assert.equal(emailTemplateFor('completed', 'leasehold_sale'), 'completed__sale');
  assert.equal(emailTemplateFor('completed', 'freehold_purchase'), 'completed');
  assert.equal(emailTemplateFor('progress_update', 'freehold_sale'), 'progress_update');
  assert.equal(emailTemplateFor('completed', 'transfer_of_equity'), 'completed__transfer');
  assert.equal(templateCode('completed__sale'), 'UPD-05-SAL');
  assert.equal(templateCode('Report on title'), 'DOC-11');
});

test('a case is pointed at the document it actually uses', async () => {
  const { docTemplateFor } = await import('../../../lib/template-codes');
  assert.equal(docTemplateFor('Completion letter', 'freehold_sale'), 'Completion letter (sale)');
  assert.equal(docTemplateFor('Completion letter', 'transfer_of_equity'), 'Completion letter (transfer of equity)');
  assert.equal(docTemplateFor('Client care letter', 'freehold_sale'), 'Client care letter');
});
