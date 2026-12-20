'use strict';

const { CommitraError } = require('./grant-service.cjs');

function failure(code, message, definitiveRejection = false) {
  const error = new CommitraError(code, message);
  error.definitiveRejection = definitiveRejection;
  return error;
}

function createJiraAdapter({ api, route, siteUrl }) {
  // All Jira requests use the current authenticated user.
  const request = (path, options = {}) => api.asUser().requestJira(path, {
    ...options,
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  });

  async function read(response, operation) {
    if (response.status === 401 || response.status === 403) {
      throw failure('ACCESS_DENIED', 'You do not have permission to ' + operation + '.');
    }
    if (response.status === 404) throw failure('ISSUE_NOT_FOUND', 'The issue or project does not exist or is not accessible.');
    if (response.status === 429) throw failure('BUSY', 'Jira is rate limiting requests. Try again shortly.');
    if (!response.ok) throw failure('JIRA_ERROR', 'Jira could not ' + operation + ' (HTTP ' + response.status + ').');
    return response.json();
  }

  function browseUrl(key, restUrl) {
    // Use the trusted Forge context or Jira response to build the link.
    try {
      const url = new URL(siteUrl || restUrl);
      if (url.protocol === 'https:' && url.hostname !== 'api.atlassian.com') {
        return new URL('/browse/' + encodeURIComponent(key), url).toString();
      }
    } catch { /* fall back to relative link */ }
    return '/browse/' + encodeURIComponent(key);
  }

  async function getIssue(key) {
    const result = await read(await request(route`/rest/api/3/issue/${key}?fields=summary,status,assignee,project,issuetype`), 'read this issue');
    const fields = result.fields || {};
    if (!result.id || !result.key || !fields.project?.id) {
      throw failure('JIRA_ERROR', 'Jira returned incomplete issue details.');
    }
    return {
      id: String(result.id), key: result.key,
      summary: fields.summary || '', status: fields.status?.name || 'Unknown',
      assignee: fields.assignee?.displayName || null,
      projectId: String(fields.project.id), projectKey: fields.project.key,
      issueTypeId: fields.issuetype?.id ? String(fields.issuetype.id) : null,
      url: browseUrl(result.key, result.self),
      restUrl: result.self,
    };
  }

  // Use Jira's current issue-link labels to enrich graph-discovered work.
  // The graph decides which nodes to show; Jira supplies the relationship label.
  async function getIssueLinks(issueId) {
    const result=await read(await request(route`/rest/api/3/issue/${issueId}?fields=issuelinks`), 'read issue relationships');
    if(String(result.id)!==String(issueId)||!Array.isArray(result.fields?.issuelinks))
      throw failure('JIRA_ERROR','Jira did not return current issue link details.');
    const links=[];
    for(const link of result.fields.issuelinks){
      for(const direction of ['inward','outward']){
        const other=link[direction+'Issue'];
        if(other?.id&&other.key&&typeof link.type?.[direction]==='string')
          links.push({issueId:String(other.id),key:other.key,label:link.type[direction].slice(0,120),type:String(link.type.name||'').slice(0,120)});
      }
    }
    return links;
  }

  async function getFollowUpType(issue) {
    const result = await read(await request(route`/rest/api/3/issue/createmeta/${issue.projectId}/issuetypes?maxResults=50`), 'list creatable issue types');
    const items = (result.issueTypes || result.values || []).filter(item => !item.subtask && item.hierarchyLevel !== 1);
    const chosen = items.find(item => item.name?.toLowerCase() === 'task') ||
      items.find(item => String(item.id) === issue.issueTypeId && !/epic/i.test(item.name)) ||
      items.find(item => !/epic/i.test(item.name));
    if (!chosen?.id) throw failure('JIRA_WRITE_FAILED', 'No suitable standard issue type is available. Check Create Issues permission and project issue types.');
    return String(chosen.id);
  }

  async function createFollowUp(issue, issueTypeId, finding, marker) {
    const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const description = {
      type: 'doc', version: 1, content: [
        paragraph('Commitra evidence review. Source issue: ' + issue.key + '. Clause: ' + finding.clause + '.'),
        paragraph(finding.message),
        paragraph('Review the supporting records, locate missing evidence, and rerun the check in Commitra. Do not close this task until the evidence has been reviewed.'),
        { type: 'paragraph', content: [{
          type: 'text', text: 'Open source issue ' + issue.key,
          ...(issue.url.startsWith('https://') ? { marks: [{ type: 'link', attrs: { href: issue.url } }] } : {}),
        }] },
      ],
    };
    // Avoid copying participant records or full agreements to new issues.
    const body = {
      fields: {
        project: { id: issue.projectId },
        issuetype: { id: issueTypeId },
        summary: ('Commitra: review evidence gap for ' + issue.key + ' clause ' + finding.clause).slice(0, 255),
        description,
        labels: [marker],
      },
    };

    let response;
    try {
      response = await request(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify(body) });
    } catch {
      throw failure('FOLLOW_UP_PENDING', 'Jira did not confirm creation. Retry the action to search for the existing task, rather than creating a duplicate.');
    }
    if (!response.ok) {
      const rejected = [400, 401, 403, 404, 422].includes(response.status);
      let details = '';
      if (response.status === 400) {
        try {
          const result = await response.json();
          const fields = Object.keys(result.errors || {}).filter(name => /^[a-zA-Z0-9_.-]+$/.test(name));
          if (fields.length) details = ' Check the project create screen fields: ' + fields.slice(0, 8).join(', ') + '.';
        } catch { /* status is enough */ }
      }
      throw failure(
        rejected ? (response.status === 401 || response.status === 403 ? 'ACCESS_DENIED' : 'JIRA_WRITE_FAILED') : 'FOLLOW_UP_PENDING',
        rejected ? 'Jira rejected task creation (HTTP ' + response.status + ').' + details :
          'Jira did not confirm task creation. Retry to reconcile the pending task.',
        rejected
      );
    }
    let result;
    try { result = await response.json(); } catch { /* uncertain outcome */ }
    if (!result?.key) throw failure('FOLLOW_UP_PENDING', 'Jira did not return an issue key. Retry to reconcile the pending task.');
    return { key: result.key, url: browseUrl(result.key, issue.restUrl) };
  }

  async function findFollowUp(issue, marker) {
    if (!/^\d+$/.test(issue.projectId) || !/^commitra-[0-9a-f]{32}$/.test(marker)) {
      throw failure('INVALID_INPUT', 'Invalid follow-up marker.');
    }
    const jql = 'project = ' + issue.projectId + ' AND labels = "' + marker + '"';
    const result = await read(await request(route`/rest/api/3/search/jql`, {
      method: 'POST', body: JSON.stringify({ jql, fields: ['summary'], maxResults: 2 }),
    }), 'search for an existing follow-up');
    if ((result.issues || []).length > 1) {
      throw failure('FOLLOW_UP_PENDING', 'More than one follow-up has this marker. Review them in Jira.');
    }
    const item = result.issues?.[0];
    return item?.key ? { key: item.key, url: browseUrl(item.key, issue.restUrl) } : null;
  }

  async function listProjects(startAt=0){
    const result=await read(await request(route`/rest/api/3/project/search?startAt=${startAt}&maxResults=50`),'list Jira projects');
    return {projects:(result.values||[]).map(p=>({id:String(p.id),key:p.key,name:p.name})),nextStart:result.isLast===true||!result.values?.length||startAt+result.values.length>=result.total?null:startAt+result.values.length};
  }
  async function searchProjectIssues(projectId,search){
    if(!/^\d{1,24}$/.test(projectId))throw failure('INVALID_INPUT','Choose a project.');
    // Browse recently updated accessible work items; safe local search avoids arbitrary JQL.
    const jql='project = '+projectId+' AND issuetype in standardIssueTypes() ORDER BY updated DESC';
    const result=await read(await request(route`/rest/api/3/search/jql`,{method:'POST',body:JSON.stringify({jql,fields:['summary','status'],maxResults:100})}),'find work items');
    const q=search.toLowerCase();
    const items=(result.issues||[]).filter(i=>!q||(i.key+' '+i.fields?.summary).toLowerCase().includes(q)).map(i=>({key:i.key,summary:i.fields?.summary||i.key,status:i.fields?.status?.name||'Unknown'}));
    return {items,partial:Boolean(result.nextPageToken||result.isLast===false)};
  }
  async function createGrantIssue(projectId,issueTypeId,title,marker){
    const body={fields:{project:{id:projectId},issuetype:{id:issueTypeId},summary:title,labels:[marker,'commitra-grant']}};
    let response;
    try{response=await request(route`/rest/api/3/issue`,{method:'POST',body:JSON.stringify(body)})}
    catch{throw failure('GRANT_PENDING','Jira did not confirm creation. Retry to locate the same item.')}
    if(!response.ok){
      const rejected=[400,401,403,404,422].includes(response.status);
      throw failure(rejected?'JIRA_WRITE_FAILED':'GRANT_PENDING',rejected?'Jira rejected creation. Review this project\'s required fields or select an existing work item.':'Jira did not confirm creation. Retry to locate the same item.',rejected);
    }
    let result;
    try{result=await response.json()}catch{}
    if(!result?.key)throw failure('GRANT_PENDING','Jira did not return a work item key. Retry to locate the existing item.');
    return {key:result.key};
  }
  return { getIssue, getIssueLinks, getFollowUpType, createFollowUp, findFollowUp, listProjects, searchProjectIssues, createGrantIssue };
}

module.exports = { createJiraAdapter };
