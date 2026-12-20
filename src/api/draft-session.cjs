'use strict';
const { randomUUID } = require('node:crypto');
const { CommitraError, validateRules } = require('./grant-service.cjs');
const { validateDraft } = require('./rovo.cjs');
const fail = (code, message) => { throw new CommitraError(code, message); };
const ttl = 15 * 60 * 1000;
const normalize = text => String(text).replace(/\s+/g, ' ').trim();
const clauseKey = clause => normalize(clause).replace(/^(?:section|clause)\s+/i, '').replace(/[.:]$/, '').toLowerCase();

// Preserve existing references on a unique clause + verification-kind match.
// Ambiguous matches get fresh IDs; never attach unrelated evidence by guessing.
function reconcileRules(previous, proposed) {
  const key = r => clauseKey(r.clause) + '|' + r.kind;
  const used = new Set(previous.map(r => r.id));
  const assigned = new Set();
  return proposed.map(rule => {
    const candidates = previous.filter(r => key(r) === key(rule));
    const matches = proposed.filter(r => key(r) === key(rule));
    if (candidates.length === 1 && matches.length === 1 && !assigned.has(candidates[0].id)) {
      const match = candidates[0];
      assigned.add(match.id);
      return { ...rule, id: match.id, clause: match.clause, confirmed: false };
    }
    let id = rule.id, suffix = 0;
    while (used.has(id) || assigned.has(id)) id = 'draft-' + (++suffix) + '-' + rule.id.slice(0, 45);
    assigned.add(id);
    return { ...rule, id, confirmed: false };
  });
}
function createDraftBroker({ service, store, now = Date.now, id = randomUUID }) {
  const sessionKey = token => {
    if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/i.test(token)) fail('INVALID_INPUT','Invalid extraction session.');
    return 'ai-draft:' + token;
  };
  function owner(accountId) {
    if (typeof accountId !== 'string' || !accountId) fail('ACCESS_DENIED','Sign in to use AI extraction.');
    return accountId;
  }
  async function checkSource(grant, record) {
    if (grant.revision !== record.revision) fail('STALE_REVISION','The grant changed. Reload the current agreement and start extraction again.');
    if (grant.sourceRef && grant.sourceRef.pageId !== record.pageId) fail('SOURCE_CHANGED','Keep the linked agreement page.');
    if (record.pageId) {
      const page = await service.getConfluencePage({issueKey:record.issueKey, pageId:record.pageId});
      if (page.version !== record.pageVersion || normalize(page.text) !== normalize(record.sourceText)) {
        fail('SOURCE_CHANGED','The agreement has changed. Import the latest version and start extraction again.');
      }
    }
  }
  async function start(accountId, payload) {
    const account = owner(accountId);
    if (typeof payload.sourceText !== 'string' || !payload.sourceText.trim() || Buffer.byteLength(payload.sourceText,'utf8') > 40000) fail('INVALID_INPUT','Provide agreement text of at most 40 KB.');
    const grant = await service.getGrant({issueKey:payload.issueKey});
    const token = id(), expiresAt = now() + ttl;
    const record = { owner:account, issueKey:grant.issue.key, revision:payload.revision??null,
      sourceText:payload.sourceText, pageId:payload.sourcePageId??null, pageVersion:payload.sourcePageVersion??null, expiresAt, rules:null };
    await checkSource(grant,record);
    await store.setExpiring(sessionKey(token),record,15);
    return {token,expiresAt};
  }
  async function read(accountId, token) {
    const account = owner(accountId);
    const key = sessionKey(token);
    const record = await store.get(key);
    if (!record || record.expiresAt <= now() || record.owner !== account) fail('DRAFT_UNAVAILABLE','This extraction session is unavailable or expired. Start a new extraction.');
    const grant = await service.getGrant({issueKey:record.issueKey});
    await checkSource(grant,record);
    return { key, record, grant };
  }
  async function status(accountId, token) {
    const {record} = await read(accountId,token);
    return {state:record.rules?'ready':'waiting',rules:record.rules||[],expiresAt:record.expiresAt};
  }
  async function stage(accountId, {token,rulesJson}) {
    const {key,record,grant} = await read(accountId,token);
    const result = await validateDraft(record.sourceText,rulesJson);
    if (!result.ok) fail(result.error.code,result.error.message);
    const rules = validateRules(record.sourceText,reconcileRules(grant.rules,result.data.rules));
    // A staged AI result never changes current confirmed rules, evidence or grants.
    await store.setExpiring(key,{...record,rules},Math.max(1,Math.ceil((record.expiresAt-now())/60000)));
    return {state:'ready',count:rules.length,saved:false,note:'Draft delivered to Commitra. Ask the user to return to the app to review the commitments. No obligation is confirmed or saved.'};
  }
  return {start,status,stage};
}
module.exports = {createDraftBroker, reconcileRules};
