'use strict';
const { validateRules, envelope, CommitraError } = require('./grant-service.cjs');

// The service checks the current Jira user's permission before reading data.
async function explainGrant(service, issueKey) {
  return envelope(async () => {
    const grant = await service.getGrant({ issueKey });
    const latest = grant.latestRun;
    return {
      issue: grant.issue,
      revision: grant.revision,
      stale: grant.stale,
      rules: grant.rules.map(({ id, clause, quote, kind, minimum, due, confirmed, sourcePages }) =>
        ({ id, clause, quote, kind, minimum, due, confirmed, ...(sourcePages ? { sourcePages } : {}) })),
      latestRun: latest ? {
        checkedAt: latest.checkedAt,
        runId: latest.runId,
        ...(grant.stale ? {} : {
          counts: latest.counts,
          findings: latest.findings.map(({ ruleId, clause, quote, observed, required, gap, state, message, exampleRows }) =>
            ({ ruleId, clause, quote, observed, required, gap, state, message,
              exampleLines: exampleRows.map(row => row.line) })),
        }),
      } : null,
      followUps: grant.followUps,
      sourceRef: grant.sourceRef || null,
      pdfRef: grant.pdfRef ? { fileName:grant.pdfRef.fileName, pageCount:grant.pdfRef.pageCount, sha256:grant.pdfRef.sha256 } : null,
      evidenceLinks: grant.evidenceLinks || {},
      monitoring: grant.monitoring || null,
      note: 'Evidence coverage only; not a legal compliance determination. If stale or no latest run, request a new verification.',
    };
  });
}

// Rovo proposes rules; this validates the source quotes and shape without writing
// anything. Humans must manually approve and save the draft via the app.
async function validateDraft(sourceText, rulesJson) {
  return envelope(async () => {
    if (typeof rulesJson !== 'string' || Buffer.byteLength(rulesJson, 'utf8') > 60000)
      throw new CommitraError('INVALID_INPUT', 'Provide a JSON rules array of at most 60 KB.');
    let proposed;
    try { proposed = JSON.parse(rulesJson); }
    catch { throw new CommitraError('INVALID_INPUT', 'Rules must be a valid JSON array.'); }
    if (!Array.isArray(proposed))
      throw new CommitraError('INVALID_INPUT', 'Rules must be a valid JSON array.');
    const rules = validateRules(sourceText, proposed.map(rule => ({ ...rule, confirmed: false })));
    return { rules, saved: false, note: 'Draft only. Verify every target, date, interpretation and quotation before approving and saving in Commitra.' };
  });
}
module.exports = { explainGrant, validateDraft };
