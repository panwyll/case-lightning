import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unanswered, noteWithAnswers, warningsApply } from '../../../lib/server/engine/warnings';

const list = [
  { text: 'The check on Olivia Bennett was referred', status: 'flag' },
  { text: 'Names on the ID match', status: 'flag' },
  { text: 'In date', status: 'ok' },
  { text: 'Seen against the original', status: 'open' },
];

test('needs an answer of a few words for every flagged line, and only those', () => {
    assert.deepEqual(unanswered(list, null), ['The check on Olivia Bennett was referred', 'Names on the ID match']);
    assert.equal(unanswered(list, [{ text: 'Names on the ID match', answer: 'ok' }]).length, 2);
    assert.deepEqual(unanswered(list, [{ text: 'The check on Olivia Bennett was referred', answer: 'Certified passport seen in the office' }, { text: 'Names on the ID match', answer: 'Middle name only; same person' }]), []);
});

test('keeps the person’s note and adds each warning with its answer', () => {
    const note = noteWithAnswers('Spoke to Olivia', list, [{ text: 'Names on the ID match', answer: 'Middle name only' }]);
    assert.equal(note, 'Spoke to Olivia\n\nWarnings dealt with:\n- Names on the ID match: Middle name only');
    assert.equal(noteWithAnswers(null, list, null), null);
});

test('a note is decided line by line; a proposal answers its outbound rules\' warnings like any review', () => {
    assert.equal(warningsApply('proposal'), true);
    assert.equal(warningsApply('note_actions'), false);
    assert.equal(warningsApply('id_check'), true);
});
