'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createDraftBroker,reconcileRules}=require('../src/api/draft-session.cjs');
const {createOnboarding}=require('../src/api/onboarding.cjs');
const {CommitraError}=require('../src/api/grant-service.cjs');

const text='The grantee must document 600 distinct participants.';
const old={id:'reach',clause:'4.1',quote:'The grantee must document 500 distinct participants.',minimum:500,kind:'unique_people',due:null,confirmed:true};
const current={id:'rule_4_1',clause:'Section 4.1',quote:text,minimum:600,kind:'unique_people',due:null,confirmed:true};
function memory(){
  const map=new Map(),locks=new Set();
  return {map,get:async k=>map.get(k),set:async(k,v)=>map.set(k,structuredClone(v)),setExpiring:async(k,v)=>map.set(k,structuredClone(v)),remove:async k=>map.delete(k),acquire:async k=>{if(locks.has(k))return false;locks.add(k);return true},release:async k=>locks.delete(k)};
}
function setup(){
  const store=memory();let revision='r1',version=5,clock=1000,accessible=true;
  const service={getGrant:async()=>{if(!accessible)throw new CommitraError('ACCESS_DENIED','Unavailable.');return {issue:{key:'CD-3'},revision,rules:[old],sourceRef:{pageId:'123',version}}},getConfluencePage:async()=>({pageId:'123',version,text})};
  return {store,broker:createDraftBroker({service,store,now:()=>clock}),revision:v=>revision=v,version:v=>version=v,clock:v=>clock=v,deny:()=>accessible=false};
}
const payload={issueKey:'CD-3',revision:'r1',sourceText:text,sourcePageId:'123',sourcePageVersion:5};
test('AI draft inbox validates quotes, preserves existing rule references, and never approves or writes a grant',async()=>{
  const {broker,store}=setup(),{token}=await broker.start('alice',payload);
  assert.equal((await broker.status('alice',token)).state,'waiting');
  const result=await broker.stage('alice',{token,rulesJson:JSON.stringify([current])});
  assert.equal(result.saved,false);
  const {rules}=await broker.status('alice',token);
  assert.equal(rules[0].id,'reach');assert.equal(rules[0].clause,'4.1');assert.equal(rules[0].minimum,600);assert.equal(rules[0].confirmed,false);
  assert.equal([...store.map.keys()].every(k=>k.startsWith('ai-draft:')),true);
});
test('AI session is private, expires, checks live permission and rejects changed versions',async()=>{
  const x=setup(),{token}=await x.broker.start('alice',payload);
  await assert.rejects(x.broker.status('bob',token),{code:'DRAFT_UNAVAILABLE'});
  await assert.rejects(x.broker.stage('bob',{token,rulesJson:JSON.stringify([current])}),{code:'DRAFT_UNAVAILABLE'});
  x.version(6);await assert.rejects(x.broker.status('alice',token),{code:'SOURCE_CHANGED'});
  x.version(5);x.revision('r2');await assert.rejects(x.broker.stage('alice',{token,rulesJson:JSON.stringify([current])}),{code:'STALE_REVISION'});
  x.revision('r1');x.deny();await assert.rejects(x.broker.status('alice',token),{code:'ACCESS_DENIED'});
  x.clock(16*60*1000);await assert.rejects(x.broker.status('alice',token),{code:'DRAFT_UNAVAILABLE'});
});
test('AI session rejects fabricated or stale input and leaves the prior draft unchanged',async()=>{
  const x=setup(),{token}=await x.broker.start('alice',payload);
  await assert.rejects(x.broker.stage('alice',{token,rulesJson:JSON.stringify([{...current,quote:'Invented agreement'}])}),{code:'INVALID_INPUT'});
  assert.equal((await x.broker.status('alice',token)).state,'waiting');
  await assert.rejects(x.broker.start('alice',{...payload,sourceText:'Wrong source'}),{code:'SOURCE_CHANGED'});
  const rules=reconcileRules([old],[{...current,id:'reach',clause:'7.1'}]);assert.notEqual(rules[0].id,'reach');
});
function onboardingSetup(){
  const store=memory();let writes=0,mode='success',found=null;
  const issue={key:'CD-9',id:'99',summary:'New grant'};
  const jira={listProjects:async()=>({projects:[{id:'123',name:'NGO',key:'CD'}],nextStart:null}),searchProjectIssues:async()=>({items:[issue]}),getIssue:async()=>issue,getFollowUpType:async()=> '10000',
    findFollowUp:async()=>found,createGrantIssue:async()=>{writes++;if(mode==='pending')throw new CommitraError('GRANT_PENDING','Unknown outcome.');if(mode==='reject'){const e=new CommitraError('JIRA_WRITE_FAILED','Rejected');e.definitiveRejection=true;throw e}return issue}};
  return {service:createOnboarding({jira,store}),writes:()=>writes,mode:v=>mode=v,found:()=>found=issue};
}
const intent={projectId:'123',title:'New grant',requestId:'test-unique-1234567',confirmed:true};
test('grant setup creates one real Jira anchor per confirmed request and reuses it',async()=>{
  const x=onboardingSetup();
  await assert.rejects(x.service.create('alice',{...intent,confirmed:false}),{code:'INVALID_INPUT'});
  assert.equal((await x.service.projects()).projects[0].name,'NGO');
  assert.equal((await x.service.issues({projectId:'123'})).items[0].key,'CD-9');
  assert.equal((await x.service.create('alice',intent)).issue.key,'CD-9');
  assert.equal((await x.service.create('alice',intent)).reused,true);
  assert.equal(x.writes(),1);
});
test('uncertain Jira creation never creates duplicate tasks; definitive rejection permits safe retry',async()=>{
  const x=onboardingSetup();x.mode('pending');await assert.rejects(x.service.create('alice',intent),{code:'GRANT_PENDING'});
  await assert.rejects(x.service.create('alice',intent),{code:'GRANT_PENDING'});assert.equal(x.writes(),1);
  x.found();assert.equal((await x.service.create('alice',intent)).reused,true);
  const y=onboardingSetup();y.mode('reject');await assert.rejects(y.service.create('alice',intent),{code:'JIRA_WRITE_FAILED'});y.mode('success');assert.equal((await y.service.create('alice',intent)).issue.key,'CD-9');assert.equal(y.writes(),2);
});
