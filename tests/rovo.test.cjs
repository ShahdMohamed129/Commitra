'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { explainGrant, validateDraft } = require('../src/api/rovo.cjs');
const { CommitraError } = require('../src/api/grant-service.cjs');
const source = 'The grantee must document 500 participants.';
const rule = { id:'reach', clause:'4.1', quote:source, kind:'unique_people', minimum:500, due:null, confirmed:true };
test('Rovo draft validation never confirms or saves AI suggestions', async () => {
 const result = await validateDraft(source, JSON.stringify([rule]));
 assert.equal(result.ok,true);
 assert.equal(result.data.saved,false);
 assert.equal(result.data.rules[0].confirmed,false);
});
test('Rovo draft validation rejects invented quote and malformed JSON', async () => {
 assert.equal((await validateDraft(source,'{')).error.code,'INVALID_INPUT');
 assert.equal((await validateDraft(source,JSON.stringify([{...rule, quote:'invented'}]))).error.code,'INVALID_INPUT');
});
test('Rovo refuses a stale numeric target even with a current explicit minimum quote', async () => {
 const changed='The grantee must document at least 520 distinct participants.';
 const stale={...rule,quote:changed,minimum:550};
 const rejected=await validateDraft(changed,JSON.stringify([stale]));
 assert.equal(rejected.ok,false);
 assert.match(rejected.error.message,/520/);
 const accepted=await validateDraft(changed,JSON.stringify([{...stale,minimum:520}]));
 assert.equal(accepted.ok,true);
 assert.equal(accepted.data.rules[0].minimum,520);
 assert.equal(accepted.data.rules[0].confirmed,false);
});
test('Rovo explanation returns live findings without participant IDs or full document',async () => {
 const grant = { issue:{key:'CD-1'}, revision:'r1', stale:false, rules:[rule], sourceText:'private source', followUps:{},
   latestRun:{runId:'check',checkedAt:'today',counts:{uniqueParticipants:437},findings:[{ruleId:'reach',clause:'4.1',quote:source,observed:437,required:500,gap:63,state:'gap',message:'63 missing',exampleRows:[{line:2,participantId:'private-id'}]}]} };
 const service = {getGrant:async p=>{ assert.equal(p.issueKey,'CD-1');return grant; }};
 const result = await explainGrant(service,'CD-1');
 assert.equal(result.data.latestRun.findings[0].gap,63);
 assert.deepEqual(result.data.latestRun.findings[0].exampleLines,[2]);
 assert.ok(!JSON.stringify(result).includes('private-id'));
 assert.ok(!JSON.stringify(result).includes('private source'));
 grant.stale=true;
 const stale = await explainGrant(service,'CD-1');
 assert.equal(stale.data.latestRun.findings,undefined);
 assert.equal(stale.data.latestRun.counts,undefined);
});
test('Rovo explanation fails closed when Jira user cannot read the issue',async () => {
 const result = await explainGrant({getGrant:async()=>{throw new CommitraError('ACCESS_DENIED','Not allowed');}},'CD-1');
 assert.equal(result.ok,false);
 assert.equal(result.error.code,'ACCESS_DENIED');
});
