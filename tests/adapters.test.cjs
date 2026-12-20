'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createJiraAdapter } = require('../src/api/jira.cjs');
const { createStorageAdapter } = require('../src/api/storage.cjs');

function setup(responses) {
  const calls = [];
  const api = { asUser: () => ({ requestJira: async (path, options) => {
    calls.push({ path, options });
    const result = responses.shift();
    if (result instanceof Error) throw result;
    return { ok: result.status < 300, status: result.status, json: async () => result.body };
  } }) };
  const route = (strings, ...values) => strings.reduce((out, str, i) => out + str + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
  return { adapter: createJiraAdapter({ api, route, siteUrl: 'https://example.atlassian.net' }), calls };
}

test('Jira adapter reads source issue and creates a standard task with safe ADF and reconciliation marker', async () => {
  const marker = 'commitra-' + 'a'.repeat(32);
  const { adapter, calls } = setup([
    { status: 200, body: { id: '100', key: 'DEMO-1', fields: { project: { id: '101', key: 'DEMO' }, summary: 'Grant', status: { name: 'In Progress' }, issuetype: { id: '12' } } } },
    { status: 200, body: { issueTypes: [{ id: '11', name: 'Subtask', subtask: true }, { id: '12', name: 'Story' }, { id: '13', name: 'Task' }] } },
    { status: 201, body: { key: 'DEMO-2' } },
    { status: 200, body: { issues: [{ key: 'DEMO-2' }] } },
  ]);
  const issue = await adapter.getIssue('DEMO-1');
  assert.equal(issue.url, 'https://example.atlassian.net/browse/DEMO-1');
  assert.equal(await adapter.getFollowUpType(issue), '13');
  const finding = { clause: '4.1', message: 'Gap: 63.', quote: 'private agreement', exampleRows: [{ participantId: 'secret' }] };
  assert.equal((await adapter.createFollowUp(issue, '13', finding, marker)).key, 'DEMO-2');
  const body = JSON.parse(calls[2].options.body);
  assert.equal(body.fields.description.type, 'doc');
  assert.deepEqual(body.fields.labels, [marker]);
  assert.equal(body.fields.project.id, '101');
  assert.equal(body.fields.issuetype.id, '13');
  assert.ok(!calls[2].options.body.includes('secret'));
  assert.ok(!calls[2].options.body.includes('private agreement'));
  assert.equal((await adapter.findFollowUp(issue, marker)).key, 'DEMO-2');
  assert.equal(calls[3].path, '/rest/api/3/search/jql');
});
test('Jira adapter distinguishes permission failures, rejected writes and uncertain writes', async () => {
  const { adapter } = setup([{ status: 403 }, { status: 400, body: { errors: { customfield_10000: 'sensitive' } } }, new Error('network')]);
  await assert.rejects(adapter.getIssue('DEMO-1'), { code: 'ACCESS_DENIED' });
  const issue = { key: 'DEMO-1', projectId: '101', url: '/browse/DEMO-1' };
  await assert.rejects(adapter.createFollowUp(issue, '13', { clause: '4', message: 'gap' }, 'marker'), err => err.code === 'JIRA_WRITE_FAILED' && err.definitiveRejection && !err.message.includes('sensitive'));
  await assert.rejects(adapter.createFollowUp(issue, '13', { clause: '4', message: 'gap' }, 'marker'), { code: 'FOLLOW_UP_PENDING' });
});
test('storage adapter acquires a conditional expiring lock and only releases its own token', async () => {
  const data = new Map();
  const kvs = {
    get: async key => data.get(key),
    set: async (key, value, options) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && data.has(key)) throw Error('exists');
      if (options) assert.deepEqual(options.ttl, { unit: 'MINUTES', value: 2 });
      data.set(key, value);
    },
    delete: async key => data.delete(key),
  };
  const store = createStorageAdapter(kvs);
  assert.equal(await store.acquire('lock', 'a'), true);
  assert.equal(await store.acquire('lock', 'b'), false);
  await store.release('lock', 'b');
  assert.equal(await store.acquire('lock', 'b'), false);
  await store.release('lock', 'a');
  assert.equal(await store.acquire('lock', 'b'), true);
});

test('Jira link labels preserve inward and outward semantics from the current issue', async () => {
 const type={name:'Blocks',inward:'is blocked by',outward:'blocks'};
 const {adapter,calls}=setup([{status:200,body:{id:'100',fields:{issuelinks:[{type,inwardIssue:{id:'101',key:'DEMO-2'}},{type,outwardIssue:{id:'102',key:'DEMO-3'}}]}}}]);
 const links=await adapter.getIssueLinks('100');
 assert.deepEqual(links,[{issueId:'101',key:'DEMO-2',label:'is blocked by',type:'Blocks'},{issueId:'102',key:'DEMO-3',label:'blocks',type:'Blocks'}]);
 assert.equal(calls[0].path,'/rest/api/3/issue/100?fields=issuelinks');
});
