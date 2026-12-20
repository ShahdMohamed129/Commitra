'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGrantService,envelope,CommitraError}=require('../src/api/grant-service.cjs');
const {createMonitor}=require('../src/api/monitor.cjs');
const fixed=new Date('2026-12-20T15:15:00Z');

function makeGrant(states,opts={}){
 const {due=null,...extra}=opts;
 const rules=states.map((state,i)=>({id:'r'+i,clause:String(i+1),kind:state==='review'?'unsupported':'unique_people',confirmed:state!=='review',due,quote:'PRIVATE SOURCE',minimum:100}));
 return {sourceText:'PRIVATE SOURCE',rules,revision:'r1',stale:false,latestRun:{revision:'r1',runId:'run1',checkedAt:'2026-12-19T15:15:00Z',findings:states.map((state,i)=>({ruleId:'r'+i,state,gap:state==='gap'?46:0,exampleRows:[{participantId:'SECRET-PERSON'}]}))},...extra};
}
function setup(){
 const map=new Map([
  ['grant:101',makeGrant(['supported','supported','supported'],{due:'2026-12-15'})],
  ['grant:103',makeGrant(['gap','supported','gap'],{due:'2026-12-15',sourceRef:{pageId:'700',version:2}})],
  ['grant:104',makeGrant(['supported','supported','gap','review'],{pdfRef:{fileName:'research.pdf'}})],
  ['grant:105',makeGrant(['supported'])],
  ['grant:106',makeGrant(['supported'],{sourceRef:{pageId:'701',version:1}})],
 ]);
 const queries=[];
 const names={'101':'Community grant','103':'Confluence grant','104':'Research grant','105':'PRIVATE ISSUE','106':'PRIVATE CONFLUENCE'};
 let failure=false;
 const store={get:async key=>map.get(key),listGrants:async cursor=>{
    queries.push(cursor);
    if(cursor==='next')return {results:[]};
    return {results:[...map].filter(([key])=>key.startsWith('grant:')).map(([key])=>({key,value:{revision:'poisoned'}})).concat([{key:'grant:wrong'},{key:'grant:101'}]),nextCursor:cursor==='partial'?'next':undefined};
 }};
 const jira={getIssue:async id=>{
   if(id==='105')throw new CommitraError('ACCESS_DENIED','Private issue');
   if(failure&&id==='104')throw new CommitraError('BUSY','Temporary error');
   return {id,key:'CD-'+(Number(id)-100),summary:names[id],status:'To Do',assignee:'Mariam',projectKey:'CD',url:'https://example.atlassian.net/browse/CD-'+(Number(id)-100)};
 }};
 const confluence={getPage:async id=>{
    if(id==='701')throw new CommitraError('CONFLUENCE_ACCESS','Private page');
    return {pageId:id,title:'Agreement',version:4};
 }};
 return {service:createGrantService({store,jira,confluence,monitor:createMonitor({store,now:()=>fixed}),now:()=>fixed}),map,queries,fail:()=>{failure=true;}};
}
test('portfolio computes coverage and live risk without exposing stale findings or private grants',async()=>{
 const {service}=setup();
 const result=await service.listPortfolio();
 assert.deepEqual(result.items.map(x=>x.issue.key),['CD-3','CD-4','CD-1']);
 assert.equal(result.summary.grants,3);
 assert.equal(result.summary.grantsAtRisk,2);
 assert.deepEqual(result.summary.coverage,{total:10,supported:5,gap:1,review:1,unchecked:3});
 assert.deepEqual(result.summary.bySource,{manual:1,pdf:1,confluence:1});
 assert.equal(result.summary.overdueUnverified,3);
 assert.equal(result.items[0].stale,true);
 assert.equal(result.items[0].highestRisk,'critical');
 assert.equal(result.items[0].alerts.critical,4);
 assert.deepEqual(result.items[0].coverage,{total:3,supported:0,gap:0,review:0,unchecked:3});
 assert.equal(result.items[2].highestRisk,'info');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|SECRET-PERSON|poisoned/);
});
test('search and filters are applied after authorization; unfiltered batch totals remain distinct',async()=>{
 const {service}=setup();
 for(const [input,keys] of [[{source:'pdf'},['CD-4']],[{risk:'critical'},['CD-3']],[{state:'supported'},['CD-1']],[{search:'  RESEARCH '},['CD-4']],[{search:'PRIVATE'},[]],[{source:'pdf',risk:'critical'},[]]]){
  const result=await service.listPortfolio(input);
  assert.deepEqual(result.items.map(x=>x.issue.key),keys);
  assert.equal(result.summary.grants,keys.length);
  assert.equal(result.visibleSummary.grants,3);
 }
});
test('portfolio pagination is explicit and validates inputs',async()=>{
 const {service,queries}=setup();
 const result=await service.listPortfolio({cursor:'partial'});
 assert.equal(result.hasMore,true);
 assert.equal(result.nextCursor,'next');
 const next=await service.listPortfolio({cursor:result.nextCursor});
 assert.equal(next.hasMore,false);
 assert.equal(next.summary.grants,0);
 assert.deepEqual(queries,['partial','next']);
 for(const input of [{state:'compliant'},{source:'password'},{risk:'danger'}, {search:'x'.repeat(121)}, {cursor:5}]){
   assert.equal((await envelope(()=>service.listPortfolio(input))).error.code,'INVALID_INPUT');
 }
});
test('transient errors fail instead of returning deceptively complete totals',async()=>{
 const {service,fail}=setup();fail();
 assert.equal((await envelope(()=>service.listPortfolio())).error.code,'BUSY');
});
test('pending, approaching and stale revision counts never imply verified coverage',async()=>{
 const {service,map}=setup();
 map.set('grant:101',makeGrant(['supported','review'],{due:'2026-12-26',latestRun:null}));
 map.set('grant:104',makeGrant(['supported'],{revision:'r2',pdfRef:{fileName:'research.pdf'}}));
 const result=await service.listPortfolio();
 const pending=result.items.find(i=>i.issue.key==='CD-1');
 assert.equal(pending.state,'pending');
 assert.equal(pending.deadlines.approaching,2);
 assert.deepEqual(pending.coverage,{total:2,supported:0,gap:0,review:1,unchecked:1});
 const stale=result.items.find(i=>i.issue.key==='CD-4');
 assert.equal(stale.stale,true);
 assert.equal(stale.coverage.unchecked,1);
});
