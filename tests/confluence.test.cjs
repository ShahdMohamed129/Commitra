'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createConfluenceAdapter, adfText } = require('../src/api/confluence.cjs');
const { createGrantService, envelope, CommitraError } = require('../src/api/grant-service.cjs');
const source = 'Document at least 500 distinct participants.';
const rule = { id:'reach', clause:'4.1', quote:source, kind:'unique_people', minimum:500, due:null, confirmed:true };
const csv = 'participant_id,workshop_id,pre,post\nP1,W1,yes,yes\n';

function setup() {
 const data=new Map();
 const docs=new Map([
  ['123',{pageId:'123',title:'Grant',url:'https://test.atlassian.net/wiki/pages/123',version:1,text:source}],
  ['456',{pageId:'456',title:'Report',url:'https://test.atlassian.net/wiki/pages/456',version:1,text:'Some evidence'}]
 ]);
 const denied=new Set(); const created=[];
 const jira={getIssue:async key=>({id:'1',key,url:'https://test.atlassian.net/browse/'+key}),getFollowUpType:async()=> '100',createFollowUp:async(i,t,f)=>{created.push(f);return {key:'CD-2',url:'https://test.atlassian.net/browse/CD-2'};}};
 const store={get:async k=>data.get(k),set:async(k,v)=>data.set(k,v),acquire:async()=>true,release:async()=>{}};
 const confluence={getPage:async(id,opts)=>{if(denied.has(id)||!docs.has(id))throw new CommitraError('CONFLUENCE_ACCESS','Denied');const {text,...meta}=docs.get(id);return opts.body?{...meta,text}:meta;}};
 const service=createGrantService({jira,store,confluence});
 const call=(name,p={})=>envelope(()=>service[name]({issueKey:'CD-1',...p}));
 const save=(version=1)=>call('saveRules',{sourceText:source,sourcePageId:'123',sourcePageVersion:version,rules:[rule]});
 return {call,save,docs,denied,created};
}
test('ADF extraction preserves adjacent text and separates paragraphs',()=>{
 assert.equal(adfText({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'hello '},{type:'text',text:'world'}]},{type:'heading',content:[{type:'text',text:'next'}]}]}),'hello world\nnext');
});
test('Confluence adapter uses current user, exact page ID and ADF request',async()=>{
 const calls=[];
 const api={asUser:()=>({requestConfluence:async(path,opts)=>{calls.push(path);return {ok:true,status:200,json:async()=>({id:'123',status:'current',version:{number:2},title:'Grant',_links:{base:'https://test.atlassian.net/wiki',webui:'/spaces/X/pages/123/Grant'},body:{atlas_doc_format:{value:JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:source}]}]})}}})};}})};
 const route=(s,...v)=>s.reduce((out,str,i)=>out+str+(v[i]??''),'');
 const a=createConfluenceAdapter({api,route});
 assert.equal((await a.getPage('123',{body:true})).text,source);
 assert.equal(calls[0],'/wiki/api/v2/pages/123?body-format=atlas_doc_format');
 await assert.rejects(a.getPage('https://foreign.example/123'),{code:'INVALID_INPUT'});
});
test('source import saves version and a changed source blocks stale runs and writes',async()=>{
 const x=setup();
 assert.equal((await x.call('getConfluencePage',{pageId:'123'})).data.text,source);
 const saved=(await x.save()).data;
 assert.equal(saved.sourceRef.version,1);
 const run=(await x.call('runCheck',{revision:saved.revision,csvText:csv})).data;
 assert.equal(run.findings[0].gap,499);
 x.docs.get('123').version=2;
 const changed=(await x.call('getGrant')).data;
 assert.equal(changed.sourceRef.needsReview,true);
 assert.equal(changed.stale,true);
 assert.equal((await x.call('runCheck',{revision:saved.revision,csvText:csv})).error.code,'SOURCE_CHANGED');
 assert.equal((await x.call('createFollowUp',{runId:run.runId,ruleId:'reach',confirmed:true})).error.code,'SOURCE_CHANGED');
 assert.equal((await x.save()).error.code,'SOURCE_CHANGED');
 assert.equal((await x.save(2)).ok,true);
});
test('permissions prevent revealing or overwriting a restricted stored grant',async()=>{
 const x=setup();const saved=(await x.save()).data;
 x.denied.add('123');
 for (const [name,p] of [['getGrant',{}],['saveRules',{sourceText:source,rules:[rule]}],['runCheck',{csvText:csv,revision:saved.revision}],['createFollowUp',{confirmed:true,ruleId:'reach'}]])
  assert.equal((await x.call(name,p)).error.code,'CONFLUENCE_ACCESS');
});
test('evidence links expose only accessible metadata and detect changed versions',async()=>{
 const x=setup();const saved=(await x.save()).data;
 const payload={revision:saved.revision,ruleId:'reach',pageId:'456',confirmed:true};
 assert.equal((await x.call('linkEvidence',payload)).ok,true);
 assert.equal((await x.call('linkEvidence',payload)).data.reused,true);
 x.docs.get('456').version=2;
 const linked=(await x.call('getGrant')).data.evidenceLinks.reach[0];
 assert.equal(linked.needsReview,true);assert.equal(linked.reviewedVersion,1);assert.equal(linked.text,undefined);
 x.denied.add('456');
 assert.deepEqual((await x.call('getGrant')).data.evidenceLinks,{});
});
test('linked source cannot be detached or changed to fake page text, and follow-up omits private clauses and counts',async()=>{
 const x=setup();const saved=(await x.save()).data;
 assert.equal((await x.call('saveRules',{sourceText:source,rules:[rule]})).error.code,'INVALID_INPUT');
 assert.equal((await x.call('saveRules',{sourceText:'fake',sourcePageId:'123',sourcePageVersion:1,rules:[rule]})).error.code,'SOURCE_CHANGED');
 const run=(await x.call('runCheck',{revision:saved.revision,csvText:csv})).data;
 assert.equal((await x.call('createFollowUp',{runId:run.runId,ruleId:'reach',confirmed:true})).ok,true);
 assert.ok(!JSON.stringify(x.created).includes('499'));
 assert.ok(!JSON.stringify(x.created).includes(source));
});
