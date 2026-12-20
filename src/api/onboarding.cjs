'use strict';
const {createHash,randomUUID} = require('node:crypto');
const {CommitraError} = require('./grant-service.cjs');
function fail(code,message){throw new CommitraError(code,message)}
function createOnboarding({jira,store,id=randomUUID}){
  async function projects(payload={}) {
    const startAt=Number(payload.startAt||0);
    if(!Number.isSafeInteger(startAt)||startAt<0||startAt>10000)fail('INVALID_INPUT','Invalid project page.');
    return jira.listProjects(startAt);
  }
  async function issues(payload={}) {
    if(!/^\d{1,24}$/.test(payload.projectId||''))fail('INVALID_INPUT','Choose a Jira project.');
    const search=String(payload.search||'').trim();
    if(search.length>80)fail('INVALID_INPUT','Search using at most 80 characters.');
    return jira.searchProjectIssues(payload.projectId,search);
  }
  async function create(accountId,payload={}){
    if(!accountId)fail('ACCESS_DENIED','Sign in to Jira before creating a grant.');
    if(payload.confirmed!==true)fail('INVALID_INPUT','Confirm creation of the Jira work item.');
    const projectId=String(payload.projectId||''), title=String(payload.title||'').trim(), requestId=String(payload.requestId||'');
    if(!/^\d{1,24}$/.test(projectId)||!title||title.length>200||!/^[-a-zA-Z0-9]{16,64}$/.test(requestId))fail('INVALID_INPUT','Choose a project and enter a grant name of at most 200 characters.');
    const marker='commitra-'+createHash('sha256').update(accountId+':'+requestId).digest('hex').slice(0,32);
    const key='grant-intent:'+marker, lock='lock:'+key, token=id();
    if(!(await store.acquire(lock,token)))fail('BUSY','This grant is already being created. Try again shortly.');
    try{
      const previous=await store.get(key);
      if(previous&&(previous.projectId!==projectId||previous.title!==title))fail('INVALID_INPUT','Retry with the original project and grant name.');
      if(previous?.issueKey)return {issue:await jira.getIssue(previous.issueKey),reused:true};
      const markerIssue={projectId,restUrl:null};
      if(previous){
        const existing=await jira.findFollowUp(markerIssue,marker);
        if(!existing)fail('GRANT_PENDING','Jira has not confirmed creation yet. Retry to locate the existing work item, or open it from Jira. A duplicate will not be created.');
        await store.set(key,{projectId,title,issueKey:existing.key});
        return {issue:await jira.getIssue(existing.key),reused:true};
      }
      const type=await jira.getFollowUpType({projectId});
      await store.set(key,{projectId,title,pending:true});
      let created;
      try{created=await jira.createGrantIssue(projectId,type,title,marker)}
      catch(e){if(e.definitiveRejection)await store.remove(key);throw e}
      await store.set(key,{projectId,title,issueKey:created.key});
      return {issue:await jira.getIssue(created.key),reused:false};
    }finally{await store.release(lock,token)}
  }
  return {projects,issues,create};
}
module.exports={createOnboarding};
