'use strict';

// Curated Teamwork Graph queries: no raw Cypher, no app impersonation.
// Queries follow the official GraphQL Relay connection pattern.
const JIRA_QUERY = `query Commitra_grantWork($id: ID!) {
  related: jiraWorkItemHierarchy(id: $id, first: 10) {
    edges { node { ... on JiraWorkItem { id issueId key summary status { name } webUrl } } }
    pageInfo { hasNextPage }
  }
}`;
const PAGE_QUERY = `query Commitra_agreementPages($id: ID!) {
  pages: confluencePageLinkedConfluencePages(id: $id, first: 10) {
    edges { node { ... on ConfluencePage { id pageId title webUrl } } }
    pageInfo { hasNextPage }
  }
}`;

const validCloud = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const numeric = value => typeof value === 'string' && /^\d{1,24}$/.test(value);
const text = value => typeof value === 'string' ? value.slice(0,500) : '';
const httpsUrl = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null; }
  catch { return null; }
};
function resolveCloudId(context, installationContexts = []) {
  const ids = [...new Set(installationContexts.map(x => x?.cloudId).filter(validCloud))];
  if (validCloud(context?.cloudId) && (!ids.length || ids.includes(context.cloudId))) return context.cloudId;
  return ids.length === 1 ? ids[0] : null;
}
function jiraNode(node) {
  if (!numeric(String(node?.issueId ?? '')) || typeof node?.key !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}-\d{1,16}$/i.test(node.key)) return null;
  return {issueId:String(node.issueId),key:node.key,summary:text(node.summary),status:text(node.status?.name)||null,url:httpsUrl(node.webUrl)};
}
function pageNode(node) {
  if (!numeric(String(node?.pageId ?? ''))) return null;
  return {pageId:String(node.pageId),title:text(node.title),url:httpsUrl(node.webUrl)};
}
function unavailable(code) { return {status:'unavailable',code,items:[],hasMore:null}; }
function connection(payload,field,parse,exclude) {
  const errors=Array.isArray(payload?.errors)?payload.errors:[];
  if(errors.some(e=>!Array.isArray(e?.path)||e.path.length===0||e.path[0]===field)) return unavailable('GRAPH_QUERY_ERROR');
  const value=payload?.data?.[field];
  if(!Array.isArray(value?.edges)||typeof value?.pageInfo?.hasNextPage!=='boolean')return unavailable('GRAPH_INVALID_RESPONSE');
  const map=new Map();
  for(const edge of value.edges.slice(0,10)){
    const node=parse(edge?.node);
    if(!node)continue;
    const id=node.issueId||node.pageId;
    if(id!==exclude)map.set(id,node);
  }
  return {status:'ok',items:[...map.values()],hasMore:value.pageInfo.hasNextPage||value.edges.length>10};
}

// Log only schema-validation messages or structured codes. Never log variables,
 // raw data, runtime error messages or sensitive object contents.
function graphDiagnostics(errors){
 return (Array.isArray(errors)?errors:[]).slice(0,4).map(error=>{
   const message=typeof error?.message==='string'?error.message:'';
   const isValidation=/^Validation error|^Cannot query field|^Unknown (?:argument|type)|^Value .* does not exist|^Field .* is undefined/i.test(message);
   const code=error?.extensions?.classification||error?.extensions?.code||error?.errorType||null;
   return {code:typeof code==='string'&&/^[A-Za-z0-9_ -]{1,80}$/.test(code)?code:null,
     path:Array.isArray(error?.path)?error.path.filter(x=>['related','blockers','workItem','pages'].includes(x)):[],
     schemaError:isValidation?message.replace(/ari:[^\s"']+|https?:\/\/[^\s"']+|[0-9a-f]{8}-[0-9a-f-]{27,}/gi,'[redacted]').slice(0,300):null};
 });
}
function createGraphAdapter({api,cloudId,log=console.warn}) {
  async function query(document,variables){
    if(!validCloud(cloudId))return {failure:'GRAPH_CONTEXT_MISSING'};
    try{
      const response=await api.asUser().requestTeamworkGraph(document,variables);
      if(!response.ok)return {failure:response.status===429?'GRAPH_RATE_LIMIT':response.status===401||response.status===403?'GRAPH_ACCESS':'GRAPH_HTTP_ERROR'};
      const data=await response.json();
      if(data?.errors?.length)log('Commitra Graph diagnostics:',JSON.stringify({query:document===JIRA_QUERY?'related':'pages',errors:graphDiagnostics(data.errors)}));
      return data;
    }catch(error){
      return {failure:error?.name==='NEEDS_AUTHENTICATION_ERR'?'GRAPH_ACCESS':'GRAPH_UNAVAILABLE'};
    }
  }
  async function work(issueId){
    if(!numeric(issueId))return unavailable('GRAPH_CONTEXT_MISSING');
    const payload=await query(JIRA_QUERY,{id:'ari:cloud:jira:'+cloudId+':issue/'+issueId});
    return payload?.failure?unavailable(payload.failure):connection(payload,'related',jiraNode,issueId);
  }
  async function pages(pageId){
    if(!numeric(pageId))return unavailable('GRAPH_CONTEXT_MISSING');
    const payload=await query(PAGE_QUERY,{id:'ari:cloud:confluence:'+cloudId+':page/'+pageId});
    return payload?.failure?unavailable(payload.failure):connection(payload,'pages',pageNode,pageId);
  }
  return {work,pages};
}

module.exports={createGraphAdapter,resolveCloudId,JIRA_QUERY,PAGE_QUERY,graphDiagnostics};
