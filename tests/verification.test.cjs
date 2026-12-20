'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyEvidence, readEvidence, EvidenceError } = require('../src/checks/verification.cjs');

const sample = name => fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8');
const rules = [
  { id: 'reach', clause: '4.1', quote: '500 distinct participants', kind: 'unique_people', minimum: 500, confirmed: true },
  { id: 'workshops', clause: '4.2', quote: '25 distinct workshops', kind: 'workshops', minimum: 25, confirmed: true },
  { id: 'assessments', clause: '4.3', quote: 'both a pre-assessment and a post-assessment', kind: 'paired_assessments', minimum: null, confirmed: true },
];
const expected = JSON.parse(sample('expected.json'));

for (const name of ['01-initial.csv', '02-reconciled.csv', '03-one-short.csv', '04-split-pair.csv']) {
  test(name + ' calculates the expected counts and gaps', () => {
    const { counts, findings } = verifyEvidence(rules, sample(name));
    const want = expected[name];
    assert.deepEqual(counts, {
      rows: want.rows,
      uniqueParticipants: want.distinct_participants,
      repeatRows: want.repeat_rows,
      workshops: want.distinct_workshops,
      pairedAssessments: want.paired,
      missingAssessmentPairs: want.missing_pairs,
    });
    assert.deepEqual(findings.map(f => f.gap), [want.reach_gap, want.workshop_gap, want.missing_pairs]);
    assert.deepEqual(findings.map(f => f.state), findings.map(f => f.gap ? 'gap' : 'supported'));
  });
}

test('invalid fixture returns the offending line', () => {
  assert.throws(() => verifyEvidence(rules, sample('05-invalid.csv')), e =>
    e instanceof EvidenceError && e.line === 3 && /participant_id/i.test(e.message)
  );
});

test('an edited reach target changes the result', () => {
  const updated = [{ ...rules[0], minimum: 450 }, ...rules.slice(1)];
  assert.equal(verifyEvidence(updated, sample('01-initial.csv')).findings[0].gap, 13);
});

test('CSV handles BOM, CRLF, and escaping; ID remains text', () => {
  const text = '\ufeffparticipant_id,workshop_id,pre,post\r\n"0001","W,1", Yes ,no\r\n"0001","W""2",no,yes\r\n';
  const rows = readEvidence(text);
  assert.equal(rows[0].participantId, '0001');
  assert.equal(rows[0].workshopId, 'W,1');
  assert.equal(rows[1].workshopId, 'W"2');
  assert.equal(verifyEvidence(rules, text).counts.pairedAssessments, 1);
});

test('malformed CSV never produces a successful check', () => {
  for (const text of ['','participant_id,workshop_id,pre,post','participant_id,workshop_id,pre,post\n1,1,maybe,yes','participant_id,workshop_id,pre,post\n1,1,yes,"unclosed']) {
    assert.throws(() => verifyEvidence(rules, text), EvidenceError);
  }
});

test('unconfirmed and unsupported rules need review', () => {
  const result = verifyEvidence([
    { ...rules[0], confirmed: false },
    { id: 'budget', kind: 'financial', confirmed: true },
  ], sample('01-initial.csv'));
  assert.deepEqual(result.findings.map(f => f.state), ['review', 'review']);
});

test('repeat and missing examples are deterministic and traceable', () => {
  const { findings } = verifyEvidence(rules, sample('01-initial.csv'));
  assert.ok(findings[0].exampleRows.some(row => row.participantId === 'P0001' && row.workshopId === 'W01'));
  assert.ok(findings[0].exampleRows.some(row => row.participantId === 'P0001' && row.workshopId === 'W08'));
  assert.ok(findings[2].exampleRows.some(row => row.participantId === 'P0392'));
});
