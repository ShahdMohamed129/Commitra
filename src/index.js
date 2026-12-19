import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import grantService from './api/grant-service.cjs';
import jiraAdapter from './api/jira.cjs';
import storageAdapter from './api/storage.cjs';
import rovoActions from './api/rovo.cjs';

const resolver = new Resolver();
const { createGrantService, envelope } = grantService;

// Use the current request's Jira user. Forge KVS scopes storage to this installation.
function serviceFor(request) {
    return createGrantService({
        jira: jiraAdapter.createJiraAdapter({ api, route, siteUrl: request.context?.siteUrl }),
        store: storageAdapter.createStorageAdapter(kvs),
    });
}

// Preserve the existing frontend while we test the backend.
resolver.define('getText', () => 'Hello world!');

for (const name of ['getGrant', 'saveRules', 'runCheck', 'createFollowUp']) {
    resolver.define(name, request =>
        envelope(() => serviceFor(request)[name](request.payload || {}))
    );
}

resolver.define('draftRules', () => ({
    ok: false,
    error: { code: 'NOT_AVAILABLE', message: 'AI extraction is not enabled. Review and enter the rules manually.' },
}));

export const handler = resolver.getDefinitions();

// Rovo calls these independently of the Custom UI resolver.
export async function explainGrantAction(payload) {
    return rovoActions.explainGrant(serviceFor({ context: payload?.context }), payload?.issueKey);
}

export async function validateDraftAction(payload) {
    return rovoActions.validateDraft(payload?.sourceText, payload?.rulesJson);
}
