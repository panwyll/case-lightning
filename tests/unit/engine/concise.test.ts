import { test } from 'node:test';
import assert from 'node:assert/strict';
import { concise, splitFinding } from '../../../lib/server/engine/concise';

const flag = (text: string, evidence: string[] = []) => ({ text, status: 'flag' as const, evidence: evidence.map((t) => ({ text: t, warn: true })) });

test('a warning is titled by what is wrong; the particulars go under it', () => {
  const [a] = concise([flag('The proof of address (Flat 2, 41 Cardigan Road, Leeds LS6 1DQ) is not the address given at instruction (9 Elmete Grove, Leeds LS8 2JN)')]);
  assert.equal(a.text, 'Address mismatch');
  assert.deepEqual(a.evidence.map((e) => e.text), ['Proof of address: Flat 2, 41 Cardigan Road, Leeds LS6 1DQ', 'Given at instruction: 9 Elmete Grove, Leeds LS8 2JN']);
  assert.equal(splitFinding('Possible PEP match: Olivia Bennett, born 1990, a councillor on Leeds City Council (2019 to 2023)')?.title, 'Possible PEP match');
  assert.equal(splitFinding('B3: RESTRICTION: No disposition by a sole proprietor of the registered estate (except a trust corporation) under which capital money arises is to be registered unless authorised by an order of the court.')?.title, 'Restriction on the title');
  assert.equal(splitFinding('It does not state the deposit (£38,500)')?.title, 'Deposit missing from the report');
  assert.equal(splitFinding('Completion date 2 February 2027 is after the mortgage offer runs out on 1 February 2027')?.title, 'Completion after the offer expires');
});

test('codes are dropped from every line; a short title is left alone', () => {
  const [a, b] = concise([flag('Charge to clear on completion', ['C1: Registered charge dated 12 May 2019 in favour of Pennine Bank plc']), flag('Possible PEP match')]);
  assert.equal(a.text, 'Charge to clear on completion');
  assert.equal(a.evidence[0].text, 'Registered charge dated 12 May 2019 in favour of Pennine Bank plc');
  assert.equal(b.text, 'Possible PEP match');
});
