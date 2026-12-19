'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { verifyEvidence, EvidenceError } = require('../checks/verification.cjs');

class CommitraError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CommitraError';
    this.code = code;
  }
}

const fail = (code, message) => { throw new CommitraError(code, message); };
const normalize = value => value.replace(/\s+/g, ' ').trim();
const bytes = value => Buffer.byteLength(value, 'utf8');
const validId = /^[A-Za-z0-9_-]{1,64}$/;
const ruleKinds = new Set(['unique_people', 'workshops', 'paired_assessments', 'unsupported']);

function validatedIssueKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}-\d{1,16}$/.test(value.trim())) {
    fail('INVALID_INPUT', 'Enter a Jira issue key such as DEMO-1.');
  }
  return value.trim().toUpperCase();
}

function validateRules(sourceText, rules) {
  if (typeof sourceText !== 'string' || !sourceText.trim() || bytes(sourceText) > 40000) {
    fail('INVALID_INPUT', 'Enter agreement text of at most 40 KB.');
  }
  if (!Array.isArray(rules) || !rules.length || rules.length > 30) {
    fail('INVALID_INPUT', 'Enter between one and 30 rules.');
  }
  const seen = new Set();
  const source = normalize(sourceText);
  return rules.map(rule => {
    if (!rule || typeof rule !== 'object' || typeof rule.id !== 'string' || !validId.test(rule.id) || ['__proto__', 'prototype', 'constructor'].includes(rule.id) || seen.has(rule.id)) {
      fail('INVALID_INPUT', 'Every rule needs a unique valid ID.');
    }
    seen.add(rule.id);
    if (typeof rule.clause !== 'string' || !rule.clause.trim() || rule.clause.length > 100) {
      fail('INVALID_INPUT', 'Every rule needs a clause reference (max 100 characters).');
    }
    if (typeof rule.quote !== 'string' || !rule.quote.trim() || bytes(rule.quote) > 1000 ||
        !source.includes(normalize(rule.quote))) {
      fail('INVALID_INPUT', 'The quote for clause ' + rule.clause + ' must appear in the source agreement.');
    }
    if (!ruleKinds.has(rule.kind) || typeof rule.confirmed !== 'boolean') {
      fail('INVALID_INPUT', 'Choose a supported rule kind and confirmation status.');
    }
    if (rule.kind === 'unsupported' && rule.confirmed) {
      fail('INVALID_INPUT', 'Unsupported clauses must remain in manual review.');
    }
    const minimum = rule.minimum;
    if (rule.kind === 'unsupported') {
      if (minimum !== null) fail('INVALID_INPUT', 'An unsupported rule must have a null target.');
    } else if (rule.kind === 'paired_assessments' && minimum === null) {
      // Null means the number of distinct people in the current register.
    } else if (!Number.isSafeInteger(minimum) || minimum < 0) {
      fail('INVALID_INPUT', 'Enter a non-negative whole-number target for clause ' + rule.clause + '.');
    }
    const due = rule.due ?? null;
    if (due !== null && (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
        Number.isNaN(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due)) {
      fail('INVALID_INPUT', 'Enter a valid date (YYYY-MM-DD) or leave it blank.');
    }
    return {
      id: rule.id, clause: rule.clause.trim(), quote: rule.quote.trim(),
      kind: rule.kind, minimum, due, confirmed: rule.confirmed,
    };
  });
}

function newGrant() {
  return { sourceText: '', rules: [], revision: null, latestRun: null, stale: false, followUps: {} };
}

function publicIssue(issue) {
  return { key: issue.key, summary: issue.summary, status: issue.status, assignee: issue.assignee, url: issue.url };
}

function markerFor(issueId, ruleId) {
  return 'commitra-' + createHash('sha256').update(issueId + ':' + ruleId).digest('hex').slice(0, 32);
}

// The adapters are injected so the same code can run in tests without Jira,
// Atlassian credentials, or Forge storage. All production Jira calls use asUser.
function createGrantService({ jira, store, now = () => new Date(), id = randomUUID }) {
  async function authorize(issueKey) {
    const issue = await jira.getIssue(validatedIssueKey(issueKey));
    if (!issue || !issue.id) fail('ISSUE_NOT_FOUND', 'The issue was not found or is not accessible.');
    return issue;
  }

  const keyFor = issue => 'grant:' + issue.id;
  async function load(issue) { return (await store.get(keyFor(issue))) || newGrant(); }

  async function save(issue, grant) {
    // Protect KVS object size and avoid retaining raw evidence files.
    if (bytes(JSON.stringify(grant)) > 180000) {
      fail('INVALID_INPUT', 'This grant is too large for the demo. Shorten the agreement or evidence examples.');
    }
    await store.set(keyFor(issue), grant);
  }

  async function locked(issue, operation) {
    const key = 'lock:' + keyFor(issue);
    const token = id();
    if (!(await store.acquire(key, token))) {
      fail('BUSY', 'Another change is running for this grant. Try again shortly.');
    }
    try {
      return await operation();
    } finally {
      // If release fails, the lease expires. Do not disguise the operation result.
      try { await store.release(key, token); } catch { console.warn('Commitra lock release failed.'); }
    }
  }

  async function getGrant(payload) {
    const issue = await authorize(payload.issueKey);
    const grant = await load(issue);
    const followUps = {};
    // The source issue and a follow-up can have different security levels.
    // Do not leak a stored issue key to a caller who cannot view that follow-up.
    for (const [ruleId, entry] of Object.entries(grant.followUps)) {
      if (entry.issueKey) {
        try {
          const linked = await jira.getIssue(entry.issueKey);
          followUps[ruleId] = { issueKey: linked.key, url: linked.url };
        } catch (error) {
          if (!(error instanceof CommitraError) || !['ISSUE_NOT_FOUND', 'ACCESS_DENIED'].includes(error.code)) throw error;
        }
      }
    }
    return {
      issue: publicIssue(issue), sourceText: grant.sourceText, rules: grant.rules,
      revision: grant.revision, latestRun: grant.latestRun, stale: grant.stale, followUps,
    };
  }

  async function saveRules(payload) {
    const issue = await authorize(payload.issueKey);
    const rules = validateRules(payload.sourceText, payload.rules);
    return locked(issue, async () => {
      const grant = await load(issue);
      // Optional revision prevents an old editor from overwriting newer changes.
      if (payload.revision !== undefined && payload.revision !== grant.revision) {
        fail('STALE_REVISION', 'The agreement changed. Reload it before saving.');
      }
      for (const rule of rules) {
        // Do not reuse the same rule ID for a different clause or kind.
        const previous = grant.rules.find(item => item.id === rule.id);
        if (previous && (previous.kind !== rule.kind || previous.clause !== rule.clause) && Object.hasOwn(grant.followUps, rule.id)) {
          fail('INVALID_INPUT', 'Use a new rule ID when changing the kind or clause of a tracked obligation.');
        }
      }
      const next = { ...grant, sourceText: payload.sourceText, rules, revision: id(), stale: Boolean(grant.latestRun) };
      await save(issue, next);
      return { revision: next.revision, rules, stale: next.stale };
    });
  }

  async function runCheck(payload) {
    const issue = await authorize(payload.issueKey);
    if (typeof payload.csvText !== 'string' || !payload.csvText.trim() || bytes(payload.csvText) > 200000) {
      fail('INVALID_INPUT', 'Upload a CSV register of at most 200 KB.');
    }
    return locked(issue, async () => {
      const grant = await load(issue);
      if (!grant.revision || payload.revision !== grant.revision) {
        fail('STALE_REVISION', 'Confirm or reload the latest saved rules before checking evidence.');
      }
      if (!grant.rules.some(rule => rule.confirmed && rule.kind !== 'unsupported')) {
        fail('INVALID_INPUT', 'Confirm at least one supported rule before running a check.');
      }
      const calculated = verifyEvidence(grant.rules, payload.csvText);
      const run = { runId: id(), revision: grant.revision, checkedAt: now().toISOString(), ...calculated };
      await save(issue, { ...grant, latestRun: run, stale: false });
      return run;
    });
  }

  async function createFollowUp(payload) {
    const issue = await authorize(payload.issueKey);
    if (payload.confirmed !== true || typeof payload.ruleId !== 'string' || !validId.test(payload.ruleId) || ['__proto__', 'prototype', 'constructor'].includes(payload.ruleId)) {
      fail('INVALID_INPUT', 'Confirm the proposed action before creating a Jira issue.');
    }
    return locked(issue, async () => {
      const grant = await load(issue);
      const run = grant.latestRun;
      if (!run || grant.stale || run.revision !== grant.revision || run.runId !== payload.runId) {
        fail('STALE_RUN', 'Reload the latest evidence check before creating a follow-up.');
      }
      const finding = run.findings.find(item => item.ruleId === payload.ruleId);
      if (!finding || finding.state !== 'gap' || !(finding.gap > 0)) {
        fail('INVALID_INPUT', 'Choose a current evidence gap.');
      }

      const persistFollowUp = async entry => {
        await save(issue, { ...grant, followUps: { ...grant.followUps, [payload.ruleId]: entry } });
      };

      const existing = Object.hasOwn(grant.followUps, payload.ruleId) ? grant.followUps[payload.ruleId] : undefined;
      if (existing?.issueKey) {
        const linked = await jira.getIssue(existing.issueKey);
        return { issueKey: linked.key, url: linked.url, reused: true };
      }

      const marker = markerFor(issue.id, payload.ruleId);
      if (existing?.pending) {
        // A timeout could mean Jira created the task but its response was lost.
        // Never retry the write blindly; look for the deterministic marker.
        const found = await jira.findFollowUp(issue, marker);
        if (!found) fail('FOLLOW_UP_PENDING', 'A previous creation may have succeeded. Search Jira for label ' + marker + ' and review before retrying.');
        await persistFollowUp({ issueKey: found.key, marker, pending: false });
        return { issueKey: found.key, url: found.url, reused: true };
      }

      const issueType = await jira.getFollowUpType(issue);
      // Persist intent before any external write. If Forge stops after Jira
      // creates the task but before storage updates, reconciliation stays safe.
      await persistFollowUp({ marker, pending: true });
      let created;
      try {
        created = await jira.createFollowUp(issue, issueType, finding, marker);
      } catch (error) {
        if (error instanceof CommitraError && error.definitiveRejection) {
          await persistFollowUp({ marker, pending: false });
        }
        throw error;
      }

      await persistFollowUp({ issueKey: created.key, marker, pending: false });
      return { issueKey: created.key, url: created.url, reused: false };
    });
  }

  return { getGrant, saveRules, runCheck, createFollowUp };
}

async function envelope(operation) {
  try {
    return { ok: true, data: await operation() };
  } catch (error) {
    if (error instanceof CommitraError || error instanceof EvidenceError) {
      const result = { code: error.code, message: error.message };
      if (error instanceof EvidenceError) result.line = error.line;
      return { ok: false, error: result };
    }
    // No raw CSV, contract text, account IDs or credentials in logs.
    console.error('Commitra request failed:', error?.name || 'Error');
    return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'The request failed. Please try again or ask your administrator.' } };
  }
}

module.exports = { createGrantService, envelope, CommitraError, validateRules };


