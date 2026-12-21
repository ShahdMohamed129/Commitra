'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {evaluateRisk,createMonitor}=require('../src/api/monitor.cjs');
const now=new Date('2026-12-20T12:00:00Z');
const baseRule={id:'reach',clause:'4.1',confirmed:true,kind:'unique_people',minimum:500,due:'2026-12-15'};
function grant(rule=baseRule,finding={state:'gap',gap:63}){
 return {revision:'r1',rules:[rule],latestRun:{revision:'r1',runId:'run1',checkedAt:'2026-12-19T10:00:00Z',findings:[{ruleId:rule.id,...finding}]},stale:false,sourceRef:{pageId:'123',version:2},evidenceLinks:{reach:[{pageId:'456',version:1}]},followUps:{reach:{issueKey:'CD-2'}}};
}
const codes=result=>result.alerts.map(a=>a.code);
test('overdue missing evidence is critical, supported late coverage raises timeliness review only',()=>{
 const pending=evaluateRisk(grant(),{now});
 assert.ok(codes(pending).includes('OVERDUE_UNVERIFIED'));
 assert.ok(codes(pending).includes('EVIDENCE_GAP'));
 const supported=evaluateRisk(grant(baseRule,{state:'supported',gap:0}),{now});
 assert.deepEqual(codes(supported),['TIMELINESS_REVIEW']);
 assert.equal(supported.summary.critical,0);
});
test('today and next week alerts use UTC calendar dates; unknown due never creates an overdue alert',()=>{
 for(const due of ['2026-12-20','2026-12-27'])assert.ok(codes(evaluateRisk(grant({...baseRule,due}),{now})).includes('DEADLINE_APPROACHING'));
 for(const due of ['2026-12-28',null])assert.ok(!codes(evaluateRisk(grant({...baseRule,due}),{now})).includes('DEADLINE_APPROACHING'));
});
test('stale source suppresses old gap and supported claims; manual review and evidence age are distinct',()=>{
 const stale=evaluateRisk(grant(),{now,sourceChanged:true});
 assert.ok(codes(stale).includes('SOURCE_CHANGED'));
 assert.ok(!codes(stale).includes('EVIDENCE_GAP'));
 const manual=evaluateRisk(grant({...baseRule,confirmed:false,kind:'unsupported'},{state:'review'}),{now});
 assert.ok(codes(manual).includes('MANUAL_REVIEW'));
 const old=grant();old.latestRun.checkedAt='2026-12-01T00:00:00Z';
 assert.ok(codes(evaluateRisk(old,{now})).includes('EVIDENCE_AGE'));
});
test('only explicitly accessible linked evidence and follow-up changes appear in live alerts',()=>{
 const result=evaluateRisk(grant(),{now,evidenceLinks:{reach:[{pageId:'456',needsReview:true}]},followUpActivity:{reach:'2026-12-20T10:00:00Z'},activityAt:'2026-12-20T11:00:00Z'});
 assert.ok(codes(result).includes('EVIDENCE_DOCUMENT_CHANGED'));
 assert.ok(codes(result).includes('FOLLOW_UP_CHANGED'));
 assert.ok(codes(result).includes('JIRA_ACTIVITY'));
});
function setup(){
 const map=new Map([['grant:100',grant()]]);
 let current=now;
 const store={get:async key=>map.get(key),set:async(key,value)=>map.set(key,structuredClone(value)),listGrants:async()=>({results:[...map].filter(([key])=>key.startsWith('grant:')).map(([key,value])=>({key,value}))})};
 return {map,monitor:createMonitor({store,now:()=>current}),advance:()=>{current=new Date(current.getTime()+600000);}};
}
test('scheduled risk checks persist one deduplicated snapshot and stable firstSeen across repeated runs',async()=>{
 const x=setup();
 assert.deepEqual(await x.monitor.scheduled(),{processed:1,failed:0,truncated:false});
 const first=x.map.get('monitor:100');
 x.advance();await x.monitor.scheduled();
 const second=x.map.get('monitor:100');
 assert.notEqual(first.lastScheduledAt,second.lastScheduledAt);
 assert.deepEqual(first.alerts.map(a=>[a.id,a.firstSeen]),second.alerts.map(a=>[a.id,a.firstSeen]));
 assert.equal((await x.monitor.current('100',grant())).scheduleCurrent,true);
});
test('product events ignore unknown entities and record only watched identifiers, versions and activity',async()=>{
 const x=setup();await x.monitor.scheduled();
 assert.equal(await x.monitor.recordEvent({eventType:'avi:jira:updated:issue',issue:{id:'999',key:'XX-1'}}),false);
 assert.equal(await x.monitor.recordEvent({eventType:'avi:jira:updated:issue',issue:{id:'100',key:'CD-1'},selfGenerated:true}),false);
 assert.equal(await x.monitor.recordEvent({eventType:'avi:jira:updated:issue',issue:{id:'100',key:'CD-1',fields:{description:'do not store'}}}),true);
 assert.deepEqual(x.map.get('activity:grant:100'),{at:now.toISOString()});
 assert.equal(await x.monitor.recordEvent({eventType:'avi:confluence:updated:page',content:{id:'123',version:{number:3}}}),true);
 await x.monitor.recordEvent({eventType:'avi:confluence:updated:page',content:{id:'123',version:{number:1}}});
 assert.equal(x.map.get('activity:page:123').version,3);
 await x.monitor.scheduled();
 assert.ok(codes(x.map.get('monitor:100')).includes('SOURCE_CHANGED'));
 await x.monitor.recordEvent({eventType:'avi:jira:updated:issue',issue:{id:'200',key:'CD-2'}});
 assert.ok(!codes(await x.monitor.current('100',grant())).includes('FOLLOW_UP_CHANGED'));
 assert.ok(codes(await x.monitor.current('100',grant(),{followUps:{reach:{issueKey:'CD-2'}}})).includes('FOLLOW_UP_CHANGED'));
});
test('background scan is bounded and stores prefixes instead of cursors',async()=>{
 let calls=0;
 const monitor=createMonitor({store:{get:async()=>null,set:async()=>{},listGrants:async()=>{calls++;return {results:[],nextCursor:'next'};}},now:()=>now});
 const result=await monitor.scheduled();
 assert.equal(calls,5);
 assert.equal(result.truncated,true);
});
test('successive scheduled invocations cover grants beyond the first 100, including exact prefix keys',async()=>{
 const ids=['1','12','123',...Array.from({length:171},(_,i)=>String(12300+i)),'90001'];
 const map=new Map(ids.map(id=>['grant:'+id,grant()]));
 let activeInvocation=0,queries=0,clock=now;
 const store={get:async key=>map.get(key),set:async(key,value)=>map.set(key,structuredClone(value)),
  listGrants:async(cursor,prefix='')=>{
   queries++;
   // Simulate an opaque cursor valid only in the invocation that issued it.
   const offset=cursor?Number(cursor.split(':')[1]):0;
   if(cursor)assert.equal(Number(cursor.split(':')[0]),activeInvocation);
   const rows=[...map].filter(([k])=>k.startsWith('grant:'+prefix)).sort(([a],[b])=>a.localeCompare(b));
   return {results:rows.slice(offset,offset+20).map(([key,value])=>({key,value})),nextCursor:offset+20<rows.length?activeInvocation+':'+(offset+20):undefined};
  }};
 let result;
 do{
   activeInvocation++;queries=0;
   clock=new Date(clock.getTime()+300000);
   result=await createMonitor({store,now:()=>clock}).scheduled();
   assert.ok(queries<=5);
   assert.ok(result.processed+result.failed<=100);
   if(activeInvocation===1){assert.equal(result.truncated,true);assert.equal(result.processed,100);}
   assert.ok(activeInvocation<80,'sweep failed to complete');
 }while(result.truncated);
 assert.ok(activeInvocation>1);
 for(const id of ids)assert.ok(map.has('monitor:'+id),'Missed grant '+id);
 assert.deepEqual(map.get('monitor:scan-progress'),{pending:[]});
});
test('grant service exposes monitoring only after Jira and Confluence source authorization',async()=>{
 const {createGrantService,envelope,CommitraError}=require('../src/api/grant-service.cjs');
 const stored=grant();let allow=true,monitors=0;
 const service=createGrantService({
  jira:{getIssue:async()=>({id:'100',key:'CD-1',url:'https://example.atlassian.net/browse/CD-1'})},
  store:{get:async()=>stored},
  confluence:{getPage:async(id)=>{if(!allow&&id==='123')throw new CommitraError('CONFLUENCE_ACCESS','Denied');return {pageId:id,version:id==='123'?3:1};}},
  monitor:{current:async(id,g,options)=>{monitors++;assert.equal(id,'100');assert.equal(options.sourceChanged,true);return {alerts:[{code:'SOURCE_CHANGED'}]};}}
 });
 assert.equal((await envelope(()=>service.getGrant({issueKey:'CD-1'}))).data.monitoring.alerts[0].code,'SOURCE_CHANGED');
 allow=false;
 assert.equal((await envelope(()=>service.getGrant({issueKey:'CD-1'}))).error.code,'CONFLUENCE_ACCESS');
 assert.equal(monitors,1);
});
test('KVS scanning filters only grant records and uses cursor for the current invocation',async()=>{
 const {createStorageAdapter}=require('../src/api/storage.cjs');
 const calls=[];
 const query={where:(key,condition)=>{calls.push([key,condition]);return query;},limit:n=>{calls.push(n);return query;},cursor:c=>{calls.push(c);return query;},getMany:async()=>({results:[]})};
 const store=createStorageAdapter({query:()=>query},{beginsWith:s=>({prefix:s})});
 await store.listGrants('cursor1');
 assert.deepEqual(calls,[['key',{prefix:'grant:'}],20,'cursor1']);
 calls.length=0;
 await store.listGrants(undefined,'123');
 assert.deepEqual(calls,[['key',{prefix:'grant:123'}],20]);
});
