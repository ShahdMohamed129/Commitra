'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { verifyEvidence, EvidenceError } = require('../checks/verification.cjs');
const portfolio = require('./portfolio.cjs');
const { evaluateRisk } = require('./monitor.cjs');
const { targetMismatch } = require('../../static/commitra/src/commitment-target.js');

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
    const expectedMinimum = targetMismatch(rule);
    if (expectedMinimum !== null) {
      fail('INVALID_INPUT', 'The target for clause ' + rule.clause + ' must match the explicit minimum in its current source quote (' + expectedMinimum + '). Correct the target or review the amended agreement.');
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
function createGrantService({ jira, store, confluence, pdfImporter, monitor, graph, now = () => new Date(), id = randomUUID }) {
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
    if (monitor) { try { await monitor.watchGrant(grant); } catch { console.warn('Commitra monitor watch registration failed.'); } }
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

  async function readPage(pageId, body = false) {
    if (!confluence) fail('CONFLUENCE_UNAVAILABLE', 'Connect Commitra to Confluence first.');
    return confluence.getPage(pageId, { body });
  }

  // Jira access alone must not unlock a restricted Confluence agreement.
  async function checkedSource(grant) {
    if (!grant.sourceRef) return null;
    const page = await readPage(grant.sourceRef.pageId);
    return { ...page, reviewedVersion: grant.sourceRef.version,
      needsReview: page.version !== grant.sourceRef.version };
  }

  async function getConfluencePage(payload) {
    await authorize(payload.issueKey);
    return readPage(payload.pageId, true);
  }

  async function evidenceReferences(grant) {
    const items = Object.entries(grant.evidenceLinks || {});
    const result = await Promise.all(items.map(async ([ruleId, links]) => {
      const visible = await Promise.all(links.map(async ref => {
        try {
          const page = await readPage(ref.pageId);
          return { ...page, reviewedVersion: ref.version, needsReview: page.version !== ref.version };
        } catch (error) {
          // Never expose metadata for pages the caller cannot read.
          if (error instanceof CommitraError) return null;
          throw error;
        }
      }));
      return [ruleId, visible.filter(Boolean)];
    }));
    return Object.fromEntries(result.filter(([, links]) => links.length));
  }

  async function linkEvidence(payload) {
    const issue = await authorize(payload.issueKey);
    if (payload.confirmed !== true) fail('INVALID_INPUT', 'Confirm the evidence page link.');
    return locked(issue, async () => {
      const grant = await load(issue);
      const source = await checkedSource(grant);
      if (source?.needsReview) fail('SOURCE_CHANGED', 'Review the changed Confluence agreement before linking evidence.');
      if (payload.revision !== grant.revision || !grant.revision) fail('STALE_REVISION', 'Reload the saved rules.');
      if (!grant.rules.some(rule => rule.id === payload.ruleId)) fail('INVALID_INPUT', 'Select an existing obligation.');
      const page = await readPage(payload.pageId);
      const links = grant.evidenceLinks || {};
      const previous = Object.hasOwn(links, payload.ruleId) ? links[payload.ruleId] : [];
      const existing = previous.some(ref => ref.pageId === page.pageId);
      if (!existing && Object.values(links).flat().length >= 10) fail('INVALID_INPUT', 'Link at most 10 evidence pages per grant.');
      const next = { ...links, [payload.ruleId]: [...previous.filter(ref => ref.pageId !== page.pageId), { pageId: page.pageId, version: page.version }] };
      await save(issue, { ...grant, evidenceLinks: next });
      return { ruleId: payload.ruleId, page, reused: existing };
    });
  }

  async function extractPdf(payload) {
    if (!pdfImporter) fail('NOT_AVAILABLE','PDF extraction is not enabled.');
    return pdfImporter.extract({fileName:payload.pdfFileName,pdfBase64:payload.pdfBase64});
  }

  async function importPdf(payload) {
    await authorize(payload.issueKey);
    return extractPdf(payload);
  }

  function pdfRuleReferences(text, rules, ref) {
    if (!ref) return rules;
    return rules.map(rule => {
      const quote = normalize(rule.quote);
      const sourcePages = ref.pages.filter(page => normalize(text.slice(page.start,page.end)).includes(quote)).map(page=>page.page);
      if (!sourcePages.length) fail('INVALID_INPUT','The quote for clause '+rule.clause+' must appear on one PDF page. Choose a shorter exact quote and review the full clause.');
      return {...rule,sourcePages};
    });
  }

  async function listPortfolio(payload = {}) {
    const filter = (value, allowed) => {
      if (value === undefined || value === null || value === '' || value === 'all') return 'all';
      if (typeof value !== 'string' || !allowed.includes(value)) fail('INVALID_INPUT','Invalid portfolio filter.');
      return value;
    };
    if (payload.search != null && (typeof payload.search !== 'string' || payload.search.length > 120))
      fail('INVALID_INPUT','Search text must be at most 120 characters.');
    if (payload.cursor != null && (typeof payload.cursor !== 'string' || payload.cursor.length > 8000))
      fail('INVALID_INPUT','Invalid portfolio cursor.');
    const filters={search:(payload.search||'').trim().toLowerCase(),source:filter(payload.source,portfolio.sources),
      state:filter(payload.state,portfolio.states),risk:filter(payload.risk,portfolio.risks)};
    // Query finds candidate IDs only; never trust their stored values for authorization.
    // Each ID is checked through Jira as the caller, then the current KVS record
    // is read and its Confluence source is authorized independently.
    const page = await store.listGrants(payload.cursor || undefined);
    const seen=new Set();
    const candidates=page.results.map(item=>typeof item.key==='string'?item.key.match(/^grant:(\d{1,24})$/)?.[1]:null)
        .filter(id=>id&&!seen.has(id)&&seen.add(id)).slice(0,20);
    const evaluatedAt=now();
    async function authorizedSummary(id){
      try {
        const issue=await jira.getIssue(id);
        if (!issue || String(issue.id)!==id) return null;
        const grant=await load(issue);
        if(!grant.revision)return null;
        const sourceRef=await checkedSource(grant);
        const evidenceLinks=await evidenceReferences(grant);
        const sourceChanged=Boolean(sourceRef?.needsReview);
        // Portfolio risk includes authorized evidence documents but leaves the
        // individual corrective-task activity to the issue detail page.
        const monitoring=monitor
          ? await monitor.current(id,grant,{sourceChanged,evidenceLinks})
          : evaluateRisk(grant,{now:evaluatedAt,sourceChanged,evidenceLinks});
        return portfolio.summarizeGrant({issue,grant,sourceRef,monitoring,now:evaluatedAt});
      }catch(error){
        if(error instanceof CommitraError&&['ACCESS_DENIED','ISSUE_NOT_FOUND','CONFLUENCE_ACCESS','CONFLUENCE_UNAVAILABLE'].includes(error.code))return null;
        throw error;
      }
    }
    const visible=[];
    // Bound concurrent Jira/Confluence requests. Never read asApp.
    for(let i=0;i<candidates.length;i+=4){
      const batch=await Promise.all(candidates.slice(i,i+4).map(authorizedSummary));
      visible.push(...batch.filter(Boolean));
    }
    const items=visible.filter(item=>portfolio.matches(item,filters)).sort(portfolio.sortGrants);
    return {evaluatedAt:evaluatedAt.toISOString(),items,summary:portfolio.summarizePortfolio(items),
      visibleSummary:portfolio.summarizePortfolio(visible),filters,
      nextCursor:page.nextCursor||null,hasMore:Boolean(page.nextCursor),
      note:'Counts cover this batch of accessible grants only. Continue through all pages for portfolio totals. Evidence coverage is not a compliance certification.'};
  }

  async function getGraphContext(payload) {
    const issue=await authorize(payload.issueKey);
    const grant=await load(issue);
    if(!grant.revision) fail('INVALID_INPUT','Save the reviewed grant obligations before exploring graph context.');
    const sourceRef=await checkedSource(grant);
    if(!graph) fail('GRAPH_UNAVAILABLE','Teamwork Graph is not configured.');
    const [work,pages]=await Promise.all([
      graph.work(issue.id),
      sourceRef ? graph.pages(sourceRef.pageId) : Promise.resolve({status:'not_applicable',items:[],hasMore:false}),
    ]);
    // Only the graph's discovered nodes can appear in the relationship list.
    // Use the live Jira source issue to identify the exact link labels for them.
    let links=null;
    if(work.status==='ok'&&work.items.length){
      try{links=await jira.getIssueLinks(issue.id);}
      catch(error){console.warn('Commitra Jira link enrichment unavailable:',error?.name||'Error');}
    }
    const relatedWork={...work,items:work.items.map(item=>({
      ...item,
      trackedRuleIds:Object.entries(grant.followUps||{}).filter(([,ref])=>ref.issueKey===item.key).map(([ruleId])=>ruleId),
      jiraLinkLabels:links===null?null:[...new Set(links.filter(link=>link.issueId===item.issueId&&link.key===item.key).map(link=>link.label))],
    }))};
    const blockers={status:work.status!=='ok'||(work.items.length&&links===null)?'unavailable':'ok',
      ...(work.status!=='ok'?{code:work.code}:work.items.length&&links===null?{code:'JIRA_LINKS_UNAVAILABLE'}:{}),
      source:'Teamwork Graph discovery + current Jira issue link labels',
      items:relatedWork.items.filter(item=>item.jiraLinkLabels?.some(label=>label.trim().toLowerCase()==='is blocked by')),
      hasMore:work.hasMore, scope:'graph_results_only',
    };
    const linkedPages={...pages,items:pages.items.map(item=>({
      ...item, trackedRuleIds:Object.entries(grant.evidenceLinks||{}).filter(([,refs])=>refs.some(ref=>ref.pageId===item.pageId)).map(([ruleId])=>ruleId),
      reviewRequired:true,
    }))};
    const stale=Boolean(grant.stale||sourceRef?.needsReview||(grant.latestRun&&grant.latestRun.revision!==grant.revision));
    return {provider:'Atlassian Teamwork Graph',issue:publicIssue(issue),sourceRef,
      stale,evaluatedAt:now().toISOString(),blockers,relatedWork,linkedPages,
      note:'Teamwork Graph discovers related work and pages. Jira link labels enrich graph-discovered tasks with their configured relationship; blockers are only the discovered tasks with an explicit is blocked by label. Empty results may reflect indexing or scope restrictions. Graph relationships are context, not verified evidence or proof of delivery. A matching rule ID indicates an existing Commitra reference, not approval.',
    };
  }

  async function getGrant(payload) {
    const issue = await authorize(payload.issueKey);
    const grant = await load(issue);
    const sourceRef = await checkedSource(grant);
    const evidenceLinks = await evidenceReferences(grant);
    const followUps = {};
    // The source issue and a follow-up can have different security levels.
    // Do not leak a stored issue key to a caller who cannot view that follow-up.
    for (const [ruleId, entry] of Object.entries(grant.followUps)) {
      if (entry.issueKey) {
        try {
          const linked = await jira.getIssue(entry.issueKey);
          followUps[ruleId] = { issueKey: linked.key, url: linked.url, status: linked.status };
        } catch (error) {
          if (!(error instanceof CommitraError) || !['ISSUE_NOT_FOUND', 'ACCESS_DENIED'].includes(error.code)) throw error;
        }
      }
    }
    const monitoring = monitor ? await monitor.current(issue.id, grant, {sourceChanged:Boolean(sourceRef?.needsReview),evidenceLinks,followUps}) : null;
    return {
      issue: publicIssue(issue), monitoring, sourceText: grant.sourceText, rules: grant.rules,
      revision: grant.revision, latestRun: grant.latestRun, stale: grant.stale || Boolean(sourceRef?.needsReview), followUps, sourceRef, evidenceLinks, pdfRef: grant.pdfRef || null,
    };
  }

  async function saveRules(payload) {
    const issue = await authorize(payload.issueKey);
    return locked(issue, async () => {
      const grant = await load(issue);
      await checkedSource(grant);
      let sourceText = payload.sourceText;
      let sourceRef = grant.sourceRef || null;
      let pdfRef = grant.pdfRef || null;
      const newPdf = payload.pdfBase64 !== undefined || payload.pdfFileName !== undefined;
      if ((sourceRef || payload.sourcePageId !== undefined) && (pdfRef || newPdf))
        fail('INVALID_INPUT','A grant has one source type. Create a new Jira grant issue to change between Confluence and PDF.');
      if (newPdf) {
        const imported=await extractPdf(payload);
        if (typeof sourceText !== 'string' || normalize(sourceText)!==normalize(imported.sourceText))
          fail('PDF_SOURCE_MISMATCH','The reviewed text does not match the uploaded PDF. Extract it again before saving.');
        sourceText=imported.sourceText;
        pdfRef=imported.pdfRef;
      } else if (pdfRef) {
        if (typeof sourceText !== 'string' || normalize(sourceText)!==normalize(grant.sourceText))
          fail('PDF_SOURCE_MISMATCH','Upload the revised PDF before editing its source text.');
        sourceText=grant.sourceText;
      }
      if (sourceRef || payload.sourcePageId !== undefined) {
        if (sourceRef && payload.sourcePageId !== sourceRef.pageId) fail('INVALID_INPUT', 'Keep the linked source page when editing this grant.');
        const page = await readPage(payload.sourcePageId, true);
        if (payload.sourcePageVersion !== page.version || typeof sourceText !== 'string' || normalize(sourceText) !== normalize(page.text))
          fail('SOURCE_CHANGED', 'Reload the latest Confluence agreement and review its obligations before saving.');
        sourceText = page.text;
        sourceRef = { pageId: page.pageId, version: page.version };
      }
      const rules = pdfRuleReferences(sourceText, validateRules(sourceText, payload.rules), pdfRef);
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
      const evidenceLinks = Object.fromEntries(Object.entries(grant.evidenceLinks || {}).filter(([ruleId]) =>
        rules.some(rule => rule.id === ruleId && grant.rules.some(old => old.id === rule.id && old.clause === rule.clause && old.kind === rule.kind))));
      const next = { ...grant, sourceText, sourceRef, pdfRef, rules, evidenceLinks, revision: id(), stale: Boolean(grant.latestRun) };
      await save(issue, next);
      return { revision: next.revision, rules, stale: next.stale, sourceRef, pdfRef };
    });
  }

  async function runCheck(payload) {
    const issue = await authorize(payload.issueKey);
    if (typeof payload.csvText !== 'string' || !payload.csvText.trim() || bytes(payload.csvText) > 200000) {
      fail('INVALID_INPUT', 'Upload a CSV register of at most 200 KB.');
    }
    return locked(issue, async () => {
      const grant = await load(issue);
      const sourceRef = await checkedSource(grant);
      if (sourceRef?.needsReview) fail('SOURCE_CHANGED', 'The Confluence agreement changed. Import and confirm the new version.');
      if (!grant.revision || payload.revision !== grant.revision) {
        fail('STALE_REVISION', 'Confirm or reload the latest saved rules before checking evidence.');
      }
      if (!grant.rules.some(rule => rule.confirmed && rule.kind !== 'unsupported')) {
        fail('INVALID_INPUT', 'Confirm at least one supported rule before running a check.');
      }
      const calculated = verifyEvidence(grant.rules, payload.csvText);
      if (grant.pdfRef) calculated.findings = calculated.findings.map(finding => ({ ...finding, sourcePages: grant.rules.find(rule => rule.id === finding.ruleId)?.sourcePages || [] }));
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
      const sourceRef = await checkedSource(grant);
      if (sourceRef?.needsReview) fail('SOURCE_CHANGED', 'The Confluence agreement changed. Review and rerun before taking action.');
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
        // A Jira project can be more widely visible than a restricted source page.
        const safeFinding = grant.sourceRef
          ? { clause: 'review in Commitra', message: 'Review the authorized grant evidence in Commitra.' }
          : finding;
        created = await jira.createFollowUp(issue, issueType, safeFinding, marker);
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

  return { getGrant, saveRules, runCheck, createFollowUp, getConfluencePage, linkEvidence, importPdf, listPortfolio, getGraphContext };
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
