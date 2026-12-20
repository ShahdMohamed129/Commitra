'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGraphAdapter,resolveCloudId,JIRA_QUERY,PAGE_QUERY,graphDiagnostics}=require('../src/api/graph.cjs');
const {createGrantService,envelope,CommitraError}=require('../src/api/grant-service.cjs');
const cloud='12345678-1234-1234-1234-123456789abc';
const otherCloud='87654321-4321-4321-4321-abcdef123456';
const item={id:'ari:cloud:jira:'+cloud+':issue/102',issueId:'102',key:'CD-2',summary:'Collect missing evidence',status:{name:'To Do'},webUrl:'https://example.atlassian.net/browse/CD-2'};
const page={id:'ari:cloud:confluence:'+cloud+':page/2523510',pageId:'2523510',title:'Progress Report',webUrl:'https://example.atlassian.net/wiki/pages/2523510'};
const conn=(nodes,hasNextPage=false)=>({edges:nodes.map(node=>({node})),pageInfo:{hasNextPage}});
function setupGraph(handler){
 const calls=[];
 const api={asUser:()=>({requestTeamworkGraph:async(query,variables)=>{calls.push({query,variables});return handler(query,variables)}}),
  asApp:()=>{throw Error('No privileged graph requests permitted')}};
 return {adapter:createGraphAdapter({api,cloudId:cloud,log:()=>{}}),calls};
}
test('only the two live-supported graph queries run, using ARIs and permission-filtered nodes',async()=>{
 const {adapter,calls}=setupGraph(async query=>({ok:true,json:async()=>query===JIRA_QUERY?
  {data:{related:conn([item,item,{...item,issueId:'101',key:'CD-1'},{...item,issueId:'103',key:'CD-3',webUrl:'javascript:alert(1)'}],true)}}:
  {data:{pages:conn([page])}}}));
 const work=await adapter.work('101');
 const pages=await adapter.pages('2588684');
 assert.equal(calls.length,2);
 assert.equal(calls[0].variables.id,'ari:cloud:jira:'+cloud+':issue/101');
 assert.equal(calls[1].variables.id,'ari:cloud:confluence:'+cloud+':page/2588684');
 assert.deepEqual(work.items.map(x=>x.key),['CD-2','CD-3']);
 assert.equal(work.items[1].url,null);
 assert.equal(work.hasMore,true);
 assert.equal(pages.items[0].pageId,'2523510');
 assert.equal(pages.status,'ok');
 assert.match(calls[0].query,/jiraWorkItemHierarchy/);
 assert.doesNotMatch(calls[0].query,/kinds:|jiraWorkItem\(/);
 assert.match(calls[1].query,/confluencePageLinkedConfluencePages/);
});
test('denied, malformed and failed graph results are never described as empty successes',async()=>{
 const partial=setupGraph(async()=>({ok:true,json:async()=>({data:{related:null},errors:[{path:['related'],message:'sensitive graph error'}]})}));
 const result=await partial.adapter.work('101');
 assert.equal(result.code,'GRAPH_QUERY_ERROR');
 assert.doesNotMatch(JSON.stringify(result),/sensitive graph error/);
 const denied=setupGraph(async()=>({ok:false,status:403}));
 assert.equal((await denied.adapter.pages('123')).code,'GRAPH_ACCESS');
 const malformed=setupGraph(async()=>({ok:true,json:async()=>null}));
 assert.equal((await malformed.adapter.pages('123')).code,'GRAPH_INVALID_RESPONSE');
 const empty=setupGraph(async()=>({ok:true,json:async()=>({data:{pages:conn([])}})}));
 assert.equal((await empty.adapter.pages('123')).status,'ok');
 const topError=setupGraph(async()=>({ok:true,json:async()=>({data:{related:conn([])},errors:[{path:[],message:'error'}]})}));
 assert.equal((await topError.adapter.work('101')).code,'GRAPH_QUERY_ERROR');
});
test('installation context fallback derives a site rather than guessing IDs',()=>{
 assert.equal(resolveCloudId({cloudId:cloud},[{cloudId:cloud}]),cloud);
 assert.equal(resolveCloudId({},[{cloudId:cloud},{cloudId:cloud}]),cloud);
 assert.equal(resolveCloudId({cloudId:otherCloud},[{cloudId:cloud},{cloudId:cloud}]),cloud);
 assert.equal(resolveCloudId({},[{cloudId:cloud},{cloudId:otherCloud}]),null);
 assert.equal(resolveCloudId({cloudId:'not-an-id'}),null);
});
test('a missing runtime cloud ID produces an explicit graph context error with no API call',async()=>{
 const adapter=createGraphAdapter({api:{asUser:()=>{throw Error('must not call')}},cloudId:null});
 assert.equal((await adapter.work('101')).code,'GRAPH_CONTEXT_MISSING');
});
function serviceSetup(){
 let allowJira=true,allowPage=true,allowLinks=true,calls=0,graphOK=true;
 const grant={revision:'r1',sourceRef:{pageId:'2588684',version:2},rules:[{id:'reach'}],followUps:{reach:{issueKey:'CD-2'},secret:{issueKey:'SECRET-1'}},evidenceLinks:{reach:[{pageId:'2523510'}],secret:[{pageId:'999'}]},stale:false};
 const service=createGrantService({
  jira:{getIssue:async()=>{if(!allowJira)throw new CommitraError('ACCESS_DENIED','Not allowed');return {id:'101',key:'CD-1',summary:'Grant',status:'To Do'};},
   getIssueLinks:async()=>{if(!allowLinks)throw new CommitraError('ACCESS_DENIED','Not allowed');return [{issueId:'102',key:'CD-2',label:'is blocked by'},{issueId:'103',key:'CD-3',label:'blocks'},{issueId:'999',key:'SECRET-1',label:'is blocked by'}];}},
  store:{get:async()=>grant},
  confluence:{getPage:async id=>{if(!allowPage)throw new CommitraError('CONFLUENCE_ACCESS','Not allowed');return {pageId:id,version:4};}},
  graph:{work:async()=>{calls++;return graphOK?{status:'ok',items:[{key:'CD-2',issueId:'102'},{key:'CD-3',issueId:'103'}],hasMore:false}:{status:'unavailable',code:'GRAPH_QUERY_ERROR',items:[],hasMore:null};},
   pages:async()=>({status:'ok',items:[{pageId:'2523510',title:'Report'}],hasMore:false})},
 });
 return {service,grant,calls:()=>calls,denyJira:()=>{allowJira=false;},denyPage:()=>{allowPage=false;},denyLinks:()=>{allowLinks=false;},failGraph:()=>{graphOK=false;}};
}
test('graph service discovers tasks, enriches Jira direction, and does not disclose unrelated Jira links',async()=>{
 const x=serviceSetup(), original=structuredClone(x.grant);
 const result=await x.service.getGraphContext({issueKey:'CD-1'});
 assert.equal(result.provider,'Atlassian Teamwork Graph');
 assert.equal(result.stale,true);
 assert.deepEqual(result.relatedWork.items.map(x=>x.key),['CD-2','CD-3']);
 assert.deepEqual(result.blockers.items.map(x=>x.key),['CD-2']);
 assert.deepEqual(result.blockers.items[0].trackedRuleIds,['reach']);
 assert.deepEqual(result.blockers.items[0].jiraLinkLabels,['is blocked by']);
 assert.equal(result.blockers.scope,'graph_results_only');
 assert.deepEqual(result.linkedPages.items[0].trackedRuleIds,['reach']);
 assert.equal(result.linkedPages.items[0].reviewRequired,true);
 assert.doesNotMatch(JSON.stringify(result),/SECRET-1|999/);
 assert.deepEqual(x.grant,original);
 x.denyPage();
 assert.equal((await envelope(()=>x.service.getGraphContext({issueKey:'CD-1'}))).error.code,'CONFLUENCE_ACCESS');
 assert.equal(x.calls(),1);
 x.denyJira();
 assert.equal((await envelope(()=>x.service.getGraphContext({issueKey:'CD-1'}))).error.code,'ACCESS_DENIED');
 assert.equal(x.calls(),1);
});
test('Jira enrichment failure preserves real graph links but does not invent blockers',async()=>{
 const x=serviceSetup();x.denyLinks();
 const result=await x.service.getGraphContext({issueKey:'CD-1'});
 assert.equal(result.relatedWork.items.length,2);
 assert.equal(result.relatedWork.items[0].jiraLinkLabels,null);
 assert.equal(result.blockers.code,'JIRA_LINKS_UNAVAILABLE');
 assert.deepEqual(result.blockers.items,[]);
 x.failGraph();
 const failed=await x.service.getGraphContext({issueKey:'CD-1'});
 assert.equal(failed.blockers.code,'GRAPH_QUERY_ERROR');
 assert.deepEqual(failed.relatedWork.items,[]);
});
test('non-Confluence grants query Jira graph without inventing source pages',async()=>{
 const x=serviceSetup();
 delete x.grant.sourceRef;
 const result=await x.service.getGraphContext({issueKey:'CD-1'});
 assert.equal(result.linkedPages.status,'not_applicable');
 assert.deepEqual(result.linkedPages.items,[]);
});
test('diagnostics retain static validation errors but not runtime contents or ARIs',()=>{
 const result=graphDiagnostics([{message:"Validation error (FieldUndefined): Field 'xyz' in type 'Query' is undefined",extensions:{classification:'ValidationError'}},{message:'PRIVATE DATA'},{message:'Cannot query field ari:cloud:jira:abc:issue/100'}]);
 assert.match(result[0].schemaError,/FieldUndefined/);
 assert.equal(result[1].schemaError,null);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE DATA|ari:cloud/);
});
