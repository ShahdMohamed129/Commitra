import Resolver from '@forge/resolver';
import api, { route, getAppContext } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import grantService from './api/grant-service.cjs';
import jiraAdapter from './api/jira.cjs';
import storageAdapter from './api/storage.cjs';
import rovoActions from './api/rovo.cjs';
import confluenceAdapter from './api/confluence.cjs';
import pdfModule from './api/pdf.cjs';
import monitorModule from './api/monitor.cjs';
import graphModule from './api/graph.cjs';
import draftModule from './api/draft-session.cjs';
import onboardingModule from './api/onboarding.cjs';

const resolver = new Resolver();
const { createGrantService, envelope } = grantService;

// Use the current request's Jira user. Forge KVS scopes storage to this installation.
function makeStore() { return storageAdapter.createStorageAdapter(kvs, WhereConditions); }
function makeMonitor(store = makeStore()) { return monitorModule.createMonitor({ store }); }
function serviceFor(request) {
    const store = makeStore();
    let installationContexts=[];
    try { installationContexts=getAppContext()?.installation?.contexts||[]; } catch { /* caller context may suffice */ }
    const cloudId=graphModule.resolveCloudId(request.context,installationContexts);
    return createGrantService({
        jira: jiraAdapter.createJiraAdapter({ api, route, siteUrl: request.context?.siteUrl }),
        store,
        monitor: makeMonitor(store),
        graph: graphModule.createGraphAdapter({api,cloudId}),
        confluence: confluenceAdapter.createConfluenceAdapter({ api, route, siteUrl: request.context?.siteUrl }),
        pdfImporter: pdfModule.createPdfImporter(),
    });
}

// Preserve the existing frontend while we test the backend.
resolver.define('getText', () => 'Hello world!');

for (const name of ['getGrant', 'saveRules', 'runCheck', 'createFollowUp', 'getConfluencePage', 'linkEvidence', 'importPdf', 'listPortfolio', 'getGraphContext']) {
    resolver.define(name, request =>
        envelope(() => serviceFor(request)[name](request.payload || {}))
    );
}

resolver.define('draftRules', () => ({
    ok: false,
    error: { code: 'NOT_AVAILABLE', message: 'AI extraction is not enabled. Review and enter the rules manually.' },
}));

function draftBroker(request) {
    return draftModule.createDraftBroker({service:serviceFor(request),store:makeStore()});
}
function onboarding(request) {
    return onboardingModule.createOnboarding({
        jira:jiraAdapter.createJiraAdapter({api,route,siteUrl:request.context?.siteUrl}),
        store:makeStore()
    });
}
resolver.define('startDraft', request => envelope(()=>draftBroker(request).start(request.context?.accountId,request.payload||{})));
resolver.define('readDraft', request => envelope(()=>draftBroker(request).status(request.context?.accountId,request.payload?.token)));
resolver.define('listGrantProjects', request => envelope(()=>onboarding(request).projects(request.payload||{})));
resolver.define('searchGrantIssues', request => envelope(()=>onboarding(request).issues(request.payload||{})));
resolver.define('createGrantAnchor', request => envelope(()=>onboarding(request).create(request.context?.accountId,request.payload||{})));
export const handler = resolver.getDefinitions();

export async function stageDraftAction(payload, context) {
    const accountId=payload?.context?.accountId||context?.principal?.accountId||context?.actorAccountId;
    return envelope(()=>draftBroker({context:payload?.context}).stage(accountId,{token:payload?.token,rulesJson:payload?.rulesJson}));
}

// Rovo calls these independently of the Custom UI resolver.
export async function explainGrantAction(payload) {
    return rovoActions.explainGrant(serviceFor({ context: payload?.context }), payload?.issueKey);
}

export async function validateDraftAction(payload) {
    return rovoActions.validateDraft(payload?.sourceText, payload?.rulesJson);
}

export async function readConfluenceAction(payload) {
    return envelope(() => serviceFor({ context: payload?.context }).getConfluencePage({ issueKey: payload?.issueKey, pageId: payload?.pageId }));
}

// Background triggers use installation-scoped storage, not privileged Jira/Confluence reads.
export async function monitorSchedule() {
    const result=await makeMonitor().scheduled();
    console.log('Commitra scheduled monitoring:', JSON.stringify(result));
    return result;
}
export async function monitorProductEvent(event) {
    await makeMonitor().recordEvent(event);
}

// Read-only Rovo portfolio action uses the same authorization and calculation as the UI.
export async function listPortfolioAction(payload) {
    return envelope(() => serviceFor({ context: payload?.context }).listPortfolio({
        search:payload?.search,source:payload?.source,risk:payload?.risk,state:payload?.state,cursor:payload?.cursor,
    }));
}

// Live connected context, independent from the saved evidence computation.
export async function graphContextAction(payload) {
    const result=await envelope(() => serviceFor({context:payload?.context}).getGraphContext({issueKey:payload?.issueKey}));
    if(result.ok){
        const count=section=>({status:section.status,count:section.items.length,hasMore:section.hasMore,code:section.code||null});
        console.log('Commitra Teamwork Graph:',JSON.stringify({blockers:count(result.data.blockers),relatedWork:count(result.data.relatedWork),linkedPages:count(result.data.linkedPages)}));
    } else {
        console.log('Commitra Teamwork Graph request failed:',result.error.code);
    }
    return result;
}
