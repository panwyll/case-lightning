import test from 'node:test';
import assert from 'node:assert/strict';
import { questionsIn } from '../../../lib/server/engine/enquiry-replies';
import { toEnquiryReplyFacts } from '../../../lib/server/engine/extraction';
import { routeClassification } from '../../../lib/server/engine/ingest';
import { evaluateEnquiryReply } from '../../../lib/server/engine/rules';
import { initialState } from '../../../lib/server/engine/types';

const letter = 'Arising from our survey:\n\n1. Please send the boiler service record.\n2. Please confirm who owns the left-hand fence.\n3. Please send the guarantee for the windows.';
const r = (question: number, status: string, replyText: string, ref = '9') => ({ enquiryReference: ref, question, status, replyText, issues: [], locator: { page: 1, section: '', quote: replyText }, confidence: 0.95 });
const out = (...replies: unknown[]) => ({ replies, pages: [], scanQuality: 'good', confidence: 0.95 }) as never;

test('the questions are the numbered lines we sent', () => {
  assert.deepEqual(questionsIn(letter).map((q) => q.n), [1, 2, 3]);
  assert.equal(questionsIn('Please confirm who owns the fence.').length, 1);
});

test('each question is set against its reply, whatever number the reply carries', () => {
  const f = toEnquiryReplyFacts(out(r(1, 'answered', 'Enclosed.', '14'), r(2, 'refused', 'The buyer must rely on inspection.', '15')), 'E1', questionsIn(letter))!;
  assert.deepEqual(f.answers!.map((a) => a.status), ['answered', 'refused', 'none']);
  const v = evaluateEnquiryReply(f);
  assert.equal(v.outcome, 'flag');
  assert.deepEqual((v as { flags: { code: string }[] }).flags.map((x) => x.code).filter((c) => /:/.test(c)), ['REPLY_QUESTION:2', 'REPLY_QUESTION:3']);
  const all = toEnquiryReplyFacts(out(r(1, 'answered', 'Enclosed.'), r(2, 'answered', 'The seller.'), r(3, 'answered', 'Enclosed.')), 'E1', questionsIn(letter))!;
  assert.equal(evaluateEnquiryReply(all).outcome, 'clear');
});

test('among several letters, one stray answer is not the reply to this one', () => {
  assert.equal(toEnquiryReplyFacts(out(r(1, 'answered', 'Enclosed.')), 'E1', questionsIn(letter), true), null);
  assert.ok(toEnquiryReplyFacts(out(r(1, 'answered', 'Enclosed.'), r(3, 'answered', 'Enclosed.')), 'E1', questionsIn(letter), true));
  assert.equal(toEnquiryReplyFacts(out(r(0, 'answered', 'Something else.', '1')), 'E1', questionsIn('Please confirm who owns the fence.'), true), null);
});

test('a numbered set of replies is read against every letter that is open', () => {
  const s = { ...initialState('t', 'm'), enrolled: true };
  s.enquiries = { E1: { enquiryId: 'E1', status: 'raised', subject: letter }, 'ISS-3-E1': { enquiryId: 'ISS-3-E1', status: 'raised', subject: 'Please send the plan.' } } as never;
  const go = (refs: string[]) => routeClassification(s, { role: 'enquiry_reply', confidence: 0.95, paper: null, searchType: null, enquiryReferences: refs, titleNumber: null, lender: null, reason: '' } as never) as { kind: string; among?: string[] };
  assert.deepEqual(go(['1', '2', '3']).among, ['E1', 'ISS-3-E1']);
  assert.deepEqual(go([]).among, ['E1', 'ISS-3-E1']);
});
