'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGrantService, envelope, CommitraError } = require('../src/api/grant-service.cjs');
const { createStorageAdapter } = require('../src/api/storage.cjs');

const sample = name => fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8');
const sourceText = sample('grant.txt');
const rules = [
  { id: 'reach', clause: '4.1', quote: 'The grantee must document at least 500 distinct participants by 15 December 2026.', kind: 'unique_people', minimum: 500, due: '2026-12-15', confirmed: true },
  { id: 'workshops', clause: '4.2', quote: 'The grantee must document at least 25 distinct workshops by 15 December 2026.', kind: 'workshops', minimum: 25, due: '2026-12-15', confirmed: true },
  { id: 'assessments', clause: '4.3', quote: 'For every distinct participant in the register, evidence of both a pre-assessment and a post-assessment must be recorded by 15 December 2026.', kind: 'paired_assessments', minimum: null, due: '2026-12-15', confirmed: true },
];
const key = 'DEMO-1';

function setup() {
  const data = new Map();
  const calls = { created: 0, reads: 0, stored: 0 };
  const fakeKvs = {
    async get(k) { return data.has(k) ? structuredClone(data.get(k)) : undefined; },
    async set(k, v, options) {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(k)) throw new Error('Conflict');
      calls.stored++;
      data.set(k, structuredClone(v));
    },
    async delete(k) { data.delete(k); },
  };
  const store = createStorageAdapter(fakeKvs);
  const issues = new Map([
    [key, { id: '10001', key, status: 'Done', summary: 'Training workshops', projectId: '1000', projectKey: 'DEMO', issueTypeId: '10002', assignee: 'Demo Owner', url: 'https://test.atlassian.net/browse/' + key }],
    ['DEMO-2', { id: '10002', key: 'DEMO-2', status: 'To Do', summary: 'Different project work', projectId: '1000', projectKey: 'DEMO', issueTypeId: '10002', assignee: null, url: 'https://test.atlassian.net/browse/DEMO-2' }],
  ]);
  const labels = new Map();
  let permitted = true;
  let failMode = null;
  const jira = {
    async getIssue(k) {
      calls.reads++;
      if (!permitted || !issues.has(k)) throw new CommitraError('ACCESS_DENIED', 'Not allowed.');
      return structuredClone(issues.get(k));
    },
    async getFollowUpType() { return '10002'; },
    async createFollowUp(issue, type, finding, marker) {
      calls.created++;
      if (failMode === 'reject') {
        const error = new CommitraError('JIRA_WRITE_FAILED', 'Required field missing.');
        error.definitiveRejection = true;
        throw error;
      }
      if (failMode === 'unconfirmed') throw new CommitraError('FOLLOW_UP_PENDING', 'No response.');
      const newKey = 'DEMO-' + (100 + calls.created);
      const created = { ...issue, id: String(1000 + calls.created), key: newKey, summary: finding.message, status: 'To Do', url: 'https://test.atlassian.net/browse/' + newKey };
      issues.set(newKey, created);
      labels.set(marker, created);
      if (failMode === 'timeout-after-create') throw new CommitraError('FOLLOW_UP_PENDING', 'Timeout.');
      return created;
    },
    async findFollowUp(issue, marker) { return labels.get(marker) || null; },
  };
  let seq = 0;
  const service = createGrantService({ jira, store, id: () => 'test-' + ++seq, now: () => new Date('2026-12-19T18:00:00Z') });
  const call = (method, payload) => envelope(() => service[method](payload));
  async function save(next = rules, text = sourceText, revision) {
    const result = await call('saveRules', { issueKey: key, sourceText: text, rules: next, revision });
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.data;
  }
  async function run(revision, name = '01-initial.csv') {
    return call('runCheck', { issueKey: key, revision, csvText: sample(name) });
  }
  return { service, call, save, run, store, data, issues, calls, setPermission: value => { permitted = value; }, setFailMode: value => { failMode = value; } };
}

test('fresh grant reads actual Jira issue; save, verify, reload, recheck', async () => {
  const x = setup();
  const empty = await x.call('getGrant', { issueKey: key });
  assert.equal(empty.data.issue.status, 'Done');
  assert.equal(empty.data.revision, null);

  const saved = await x.save();
  const result = await x.run(saved.revision);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.data.counts.uniqueParticipants, 437);
  assert.deepEqual(result.data.findings.map(f => f.gap), [63, 0, 46]);
  const reload = await x.call('getGrant', { issueKey: key });
  assert.equal(reload.data.latestRun.runId, result.data.runId);
  const corrected = await x.run(saved.revision, '02-reconciled.csv');
  assert.deepEqual(corrected.data.findings.map(f => f.gap), [0, 0, 0]);
  assert.notEqual(corrected.data.runId, result.data.runId);
  const different = await x.call('getGrant', { issueKey: 'DEMO-2' });
  assert.equal(different.data.revision, null);
});

test('invalid CSV preserves previous valid run', async () => {
  const x = setup();
  const saved = await x.save();
  const original = await x.run(saved.revision);
  const invalid = await x.run(saved.revision, '05-invalid.csv');
  assert.equal(invalid.error.code, 'INVALID_CSV');
  assert.equal(invalid.error.line, 3);
  assert.equal((await x.call('getGrant', { issueKey: key })).data.latestRun.runId, original.data.runId);
});

test('every save rejects targets contradicting the exact source minimum and preserves saved evidence', async () => {
  const x=setup();
  const saved=await x.save();
  const original=await x.run(saved.revision,'02-reconciled.csv');
  const revisedText=sourceText.replace('500 distinct participants','520 distinct participants');
  const amended={...rules[0],quote:rules[0].quote.replace('500 distinct participants','520 distinct participants'),minimum:550};
  for(const confirmed of [true,false]){
    const result=await x.call('saveRules',{issueKey:key,revision:saved.revision,sourceText:revisedText,rules:[{...amended,confirmed},...rules.slice(1)]});
    assert.equal(result.error.code,'INVALID_INPUT');
    assert.match(result.error.message,/520/);
  }
  const unchanged=(await x.call('getGrant',{issueKey:key})).data;
  assert.equal(unchanged.revision,saved.revision);
  assert.equal(unchanged.latestRun.runId,original.data.runId);
  assert.equal(unchanged.stale,false);
  const updated=await x.save([{...amended,minimum:520},...rules.slice(1)],revisedText,saved.revision);
  assert.equal(updated.stale,true);
  assert.equal((await x.run(updated.revision,'02-reconciled.csv')).data.findings[0].gap,20);
});

test('literal minimum checks cover comma-separated counts, workshops and assessment pairs',()=>{
  const {validateRules}=require('../src/api/grant-service.cjs');
  const {targetMismatch}=require('../static/commitra/src/commitment-target.js');
  for(const [kind,quote,minimum] of [
    ['unique_people','Reach no fewer than 1,200 unique people.',1200],
    ['workshops','Deliver a minimum of 25 separate workshops.',25],
    ['paired_assessments','Record at least 100 assessment pairs.',100],
    ['unique_people','At least 0 participants.',0],
  ]){
    const rule={...rules[0],kind,quote,minimum};
    assert.equal(targetMismatch(rule),null);
    assert.equal(validateRules(quote,[rule])[0].minimum,minimum);
    assert.equal(targetMismatch({...rule,minimum:minimum+1}),minimum);
    assert.throws(()=>validateRules(quote,[{...rule,minimum:minimum+1}]),{code:'INVALID_INPUT'});
  }
  const every={...rules[2],minimum:null};
  assert.equal(validateRules(every.quote,[every])[0].minimum,null);
  const complex={...rules[0],quote:'At least 500 participants in year one and at least 600 participants in year two.'};
  assert.equal(targetMismatch(complex),null);
});

test('edited source invalidates stale revision and stale run', async () => {
  const x = setup();
  const first = await x.save();
  const original = await x.run(first.revision);
  const updatedText = sourceText.replace('500 distinct participants', '450 distinct participants');
  const changed = await x.save([{ ...rules[0], quote: rules[0].quote.replace('500 distinct participants', '450 distinct participants'), minimum: 450 }, ...rules.slice(1)], updatedText, first.revision);
  assert.equal(changed.stale, true);
  assert.equal((await x.run(first.revision)).error.code, 'STALE_REVISION');
  assert.equal((await x.call('createFollowUp', { issueKey: key, runId: original.data.runId, ruleId: 'reach', confirmed: true })).error.code, 'STALE_RUN');
  const current = await x.run(changed.revision);
  assert.equal(current.data.findings[0].gap, 13);
});

test('a manual amendment preserves the Jira grant and supersedes its evidence check', async () => {
  const x = setup();
  const saved = await x.save();
  const original = await x.run(saved.revision, '02-reconciled.csv');
  const amendedRules = [{ ...rules[0], quote: rules[0].quote.replace('500 distinct participants', '550 distinct participants'), minimum: 550 }, ...rules.slice(1)];
  // Changing a quote without the actual agreement amendment is still rejected.
  const rejected = await x.call('saveRules', { issueKey: key, sourceText, rules: amendedRules, revision: saved.revision });
  assert.equal(rejected.error.code, 'INVALID_INPUT');
  assert.equal((await x.call('getGrant', { issueKey: key })).data.revision, saved.revision);
  const amended = await x.save(amendedRules, sourceText.replace('500 distinct participants', '550 distinct participants'), saved.revision);
  const stale = (await x.call('getGrant', { issueKey: key })).data;
  assert.equal(stale.issue.key, key);
  assert.equal(stale.stale, true);
  assert.equal(stale.latestRun.runId, original.data.runId);
  assert.equal(stale.rules[0].id, rules[0].id);
  assert.notEqual(amended.revision, saved.revision);
  const current = await x.run(amended.revision, '02-reconciled.csv');
  assert.equal(current.ok, true);
  const { required, observed, gap } = current.data.findings[0];
  assert.deepEqual({ required, observed, gap }, { required: 550, observed: 500, gap: 50 });
  assert.equal((await x.call('getGrant', { issueKey: key })).data.stale, false);
});

test('invented quote, invalid date and duplicate rule ID are rejected', async () => {
  const x = setup();
  for (const invalid of [
    [{ ...rules[0], quote: 'invented quote' }],
    [{ ...rules[0], due: '2026-02-30' }],
    [rules[0], rules[0]],
    [{ ...rules[0], id: '__proto__' }],
    [{ ...rules[0], id: 123 }],
  ]) {
    const response = await x.call('saveRules', { issueKey: key, sourceText, rules: invalid });
    assert.equal(response.error.code, 'INVALID_INPUT');
  }
});

test('all operations check current Jira permissions', async () => {
  const x = setup();
  const saved = await x.save();
  const run = await x.run(saved.revision);
  x.setPermission(false);
  for (const [method, payload] of [
    ['getGrant', { issueKey: key }],
    ['saveRules', { issueKey: key, sourceText, rules }],
    ['runCheck', { issueKey: key, revision: saved.revision, csvText: sample('01-initial.csv') }],
    ['createFollowUp', { issueKey: key, runId: run.data.runId, ruleId: 'reach', confirmed: true }],
  ]) {
    assert.equal((await x.call(method, payload)).error.code, 'ACCESS_DENIED');
  }
  assert.equal(x.calls.created, 0);
});

test('follow-up needs explicit confirmation and a gap; reuse after repeated requests', async () => {
  const x = setup();
  const saved = await x.save();
  const run = await x.run(saved.revision);
  const payload = { issueKey: key, runId: run.data.runId, ruleId: 'reach', confirmed: true };
  assert.equal((await x.call('createFollowUp', { ...payload, confirmed: false })).error.code, 'INVALID_INPUT');
  assert.equal((await x.call('createFollowUp', { ...payload, ruleId: 'workshops' })).error.code, 'INVALID_INPUT');
  const first = await x.call('createFollowUp', payload);
  const repeat = await x.call('createFollowUp', payload);
  assert.equal(first.ok, true);
  assert.equal(first.data.reused, false);
  assert.equal(repeat.data.issueKey, first.data.issueKey);
  assert.equal(repeat.data.reused, true);
  assert.equal(x.calls.created, 1);
  const fixed = await x.run(saved.revision, '02-reconciled.csv');
  assert.deepEqual(fixed.data.findings.map(f => f.gap), [0, 0, 0]);
  assert.equal(x.issues.get(first.data.issueKey).status, 'To Do');
  const reload = await x.call('getGrant', { issueKey: key });
  assert.equal(reload.data.followUps.reach.issueKey, first.data.issueKey);
  x.issues.delete(first.data.issueKey);
  assert.equal(Object.hasOwn((await x.call('getGrant', { issueKey: key })).data.followUps, 'reach'), false);
});

test('simultaneous requests do not create duplicate issues', async () => {
  const x = setup();
  const saved = await x.save();
  const run = await x.run(saved.revision);
  const payload = { issueKey: key, runId: run.data.runId, ruleId: 'reach', confirmed: true };
  const results = await Promise.all([x.call('createFollowUp', payload), x.call('createFollowUp', payload)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(results.find(r => !r.ok).error.code, 'BUSY');
  assert.equal(x.calls.created, 1);
});

test('timeout after create reconciles by deterministic label', async () => {
  const x = setup();
  const saved = await x.save();
  const run = await x.run(saved.revision);
  const payload = { issueKey: key, runId: run.data.runId, ruleId: 'reach', confirmed: true };
  x.setFailMode('timeout-after-create');
  assert.equal((await x.call('createFollowUp', payload)).error.code, 'FOLLOW_UP_PENDING');
  x.setFailMode(null);
  const retry = await x.call('createFollowUp', payload);
  assert.equal(retry.ok, true);
  assert.equal(retry.data.reused, true);
  assert.equal(x.calls.created, 1);
});

test('uncertain outcome is never blindly retried; definite rejection permits retry', async () => {
  const x = setup();
  const saved = await x.save();
  const run = await x.run(saved.revision);
  const payload = { issueKey: key, runId: run.data.runId, ruleId: 'reach', confirmed: true };
  x.setFailMode('unconfirmed');
  assert.equal((await x.call('createFollowUp', payload)).error.code, 'FOLLOW_UP_PENDING');
  x.setFailMode(null);
  assert.equal((await x.call('createFollowUp', payload)).error.code, 'FOLLOW_UP_PENDING');
  assert.equal(x.calls.created, 1);
  x.setFailMode('reject');
  const other = { ...payload, ruleId: 'assessments' };
  assert.equal((await x.call('createFollowUp', other)).error.code, 'JIRA_WRITE_FAILED');
  x.setFailMode(null);
  assert.equal((await x.call('createFollowUp', other)).ok, true);
  assert.equal(x.calls.created, 3);
});

