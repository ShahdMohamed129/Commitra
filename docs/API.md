# Commitra - frontend/backend contract v1

The four core Forge resolvers are implemented. Person B can continue mocking this contract until frontend integration. Live deployment and installation testing are still required.

## How B calls the backend

```js
import { invoke } from '@forge/bridge';

const response = await invoke('getGrant', { issueKey: 'DEMO-1' });
if (response.ok) {
  // use response.data
} else {
  // display response.error.message
}
```

For every resolver, use an envelope:
- success: `{ ok: true, data: ... }`
- failure: `{ ok: false, error: { code: "INVALID_CSV", message: "...", line: 3 } }`
- line is optional. Other codes include INVALID_INPUT, ISSUE_NOT_FOUND, ACCESS_DENIED, STALE_REVISION, STALE_RUN, JIRA_WRITE_FAILED, JIRA_ERROR, BUSY, FOLLOW_UP_PENDING, INTERNAL_ERROR and NOT_AVAILABLE.

## Shared data

Rule:
```js
{
  id: "reach",
  clause: "4.1",
  quote: "The grantee must document at least 500 distinct participants by 15 December 2026.",
  kind: "unique_people", // or "workshops", "paired_assessments", "unsupported"
  minimum: 500,           // null for paired_assessments only = every participant
  due: "2026-12-15",      // null if no date
  confirmed: true
}
```

Finding returned by the evidence checker:
```js
{
  ruleId: "reach",
  clause: "4.1",
  quote: "The grantee must document at least 500 distinct participants by 15 December 2026.",
  observed: 437,
  required: 500,
  gap: 63,
  state: "gap", // "supported" | "gap" | "review"
  message: "The register supports 437 of 500 distinct participants. Gap: 63.",
  exampleRows: [
    { line: 12, participantId: "P0001", workshopId: "W01", pre: true, post: true },
    { line: 34, participantId: "P0001", workshopId: "W08", pre: false, post: false }
  ]
}
```

The line numbers above illustrate the shape only; display actual returned lines. For review, observed, required and gap may be null. Example rows are limited samples, not the full register.

## Required resolver functions

| Name | Payload | Success data |
|---|---|---|
| getGrant | { issueKey } | { issue, sourceText, rules, revision, latestRun, stale, followUps } |
| saveRules | { issueKey, sourceText, rules, revision? } | { revision, rules, stale } |
| runCheck | { issueKey, revision, csvText } | { runId, revision, checkedAt, counts, findings } |
| createFollowUp | { issueKey, runId, ruleId, confirmed } | { issueKey, url, reused } |

issue = { key, summary, status, assignee: string or null, url }. Follow-ups can be a mapping from rule ID to { issueKey, url }. On a new grant, latestRun and revision are null, sourceText is empty, rules is [] and followUps is {}.

- A checks Jira issue access before every saved-data operation.
- Manual source review works without AI. Save only the rules the user reviewed; unsupported or unconfirmed rules stay in review.
- Every successful rules change creates a new revision and marks a previous check stale.
- runCheck uses the entire CSV snapshot and the current confirmed revision. It replaces the earlier result only on success. Invalid CSV must preserve the prior valid result.
- createFollowUp requires explicit confirmation and a current run, and returns an actual Jira issue. Repeat requests reuse the recorded follow-up (one per rule), even if its Jira status changes. An uncertain creation is reconciled by its marker before any further action. Do not auto-close after a recheck.
- "Supported" means the supplied evidence register meets that check. It is not a certification of actual delivery.

## Optional later

- draftRules({ sourceText }): returns { rules, unresolved }. Use AI only if implemented and approved, plus manual review.
- explainGap({ issueKey }): Rovo read-only action uses the latest authorized run. It must not guess or expose inaccessible issue data.

## Real sample result for B to mock

Initial register counts:
```json
{
  "rows": 500,
  "uniqueParticipants": 437,
  "repeatRows": 63,
  "workshops": 25,
  "pairedAssessments": 391,
  "missingAssessmentPairs": 46
}
```

Initial findings: reach 437/500 (gap 63), workshops 25/25 (supported), assessments 391/437 (gap 46).
Reconciled: 563 rows, 500 unique people, 25 workshops, 500 complete pairs. All three counting checks supported.

The fictional agreement, five synthetic CSVs and test expectations are in `fixtures/`. B can bundle the agreement and two example CSVs into the frontend. Do not hardcode the expected numbers in the application.

## Test the current implementation

```powershell
node --test tests/verification.test.cjs tests/grant-service.test.cjs tests/adapters.test.cjs
```

The pure checker produces evidence counts on arbitrary validated input. The service and adapters are covered by automated tests using mocked Jira and Forge storage. Raw CSV is not stored; reviewed agreement text, rules, compact findings, limited example rows and follow-up links are persisted. Do not claim live Jira integration has been verified until a real installation test succeeds. AI draftRules is currently NOT_AVAILABLE.


## Confluence integration (phase 1)

Jira remains required; Confluence is optional and must be connected on the same site. The app needs only read:page:confluence; all reads use the current user's permission. Existing manual grants still work without Confluence.

- getConfluencePage({ issueKey, pageId }) returns { pageId, title, url, version, text } for a published page. Enter the numeric page ID from the URL. ADF is converted to plain text; embedded files and macros are not expanded.
- saveRules accepts optional sourcePageId and sourcePageVersion alongside sourceText and reviewed rules. Pass all three directly from getConfluencePage; the backend re-fetches the page and rejects stale or altered source text. For an already-linked grant, keep the same page ID and pass the freshly imported version when saving.
- getGrant returns sourceRef (null for manual grants; otherwise pageId, title, url, version, reviewedVersion, needsReview) and evidenceLinks (map from rule IDs to visible page references with versions and needsReview).
- linkEvidence({ issueKey, revision, ruleId, pageId, confirmed: true }) records a reference, not proof of delivery. Returns { ruleId, page, reused }. Reconfirm the same link to accept the current version. Maximum ten references per grant.
- SOURCE_CHANGED means the source must be re-imported and manually reviewed. A changed agreement marks prior verification stale and blocks checks or follow-up writes until rules are saved again. Detecting changes happens on access, not in the background.
- CONFLUENCE_ACCESS / CONFLUENCE_UNAVAILABLE / CONFLUENCE_ERROR distinguish access, connectivity and API errors. The source page is authorized every time grant data is accessed. Restricted evidence links are omitted. For linked grants, Jira corrective tasks contain a generic action rather than confidential agreement details or quantitative findings; read them in Commitra.
- Rovo can extract from an explicitly requested Confluence page using its numeric ID and Jira issue key and can cite accessible source and evidence references. The read-only agent does not save or confirm rules.
- No document attachments, OCR, or automatic semantic validation of Confluence evidence pages in this phase.


## PDF ingestion (phase 2)

- Install the serverless text parser with npm install --save-exact unpdf. No external processing service, OCR or raw PDF storage is used.
- importPdf({ issueKey, pdfFileName, pdfBase64 }) accepts a base64-encoded text-based PDF (no data URL prefix) up to 240,000 bytes and 20 pages. Returns { sourceText, pdfRef: { fileName, sha256, pageCount, pages: [{ page, start, end, hasText }] }, warnings }. Offsets are JavaScript string indices. No grant is saved during import.
- The user reviews the extracted text and may paste it into Commitra Accountability (Rovo) to draft obligations. The original PDF pages remain the source of truth.
- On first saving or replacing a PDF, call saveRules with its existing payload and the same pdfFileName and pdfBase64. The backend re-extracts the bytes, compares the text, validates the quotes and calculates sourcePages for each rule. Existing saved PDF rules may be edited without re-upload if sourceText does not change. PDF and Confluence source types cannot be mixed on one issue. For a PDF grant, getGrant includes pdfRef and rules with sourcePages; verification findings also include sourcePages.
- Use PDF source page metadata to label the original quote location in the UI, not as proof of authenticity. For a clause spanning pages, select an exact quote from one page and review the entire clause manually.
- Errors: PDF_TOO_LARGE, INVALID_PDF, PDF_ENCRYPTED, PDF_NO_TEXT, PDF_PARTIAL_TEXT, PDF_SOURCE_MISMATCH. Blank/unreadable pages are rejected rather than silently losing obligations.
- The PDF file itself is not retained. A changed file must be re-uploaded and reviewed. Extraction supports straightforward text layouts; it does not provide OCR, table reconstruction or attachment extraction.
- Tests: node --test tests/pdf.test.cjs tests/pdf-live-parser.test.cjs (actual parser test requires unpdf installed).

## Continuous monitoring (phase 3)
- getGrant returns monitoring { evaluatedAt, alerts, summary, lastScheduledAt, scheduledSummary, scheduleCurrent, lastJiraActivityAt }. Alerts have id, code, severity, ruleId, clause, message, firstSeen, and optional due, daysUntilDue, gap, or pageId.
- Dates are evaluated as calendar days in UTC. Within 7 days is approaching; a passed deadline without current supported evidence is overdue-unverified. A supported result after its deadline still requires timeliness review (the CSV has no delivery dates). An unsupported obligation stays in manual review.
- A five-minute Forge schedule scans at most 100 grants using up to five page or exact-key reads in installation storage per run. If the scan exceeds this budget, later invocations continue through narrower numeric grant-ID prefixes. Only prefixes are persisted; KVS pagination cursors are local to a single invocation. A full sweep can take multiple ticks, and a subdivided prefix may revisit grants. It computes risk from saved rules, latest run, and watched Confluence source page update events. It does not read Jira or Confluence as the app, send email, create new Jira tasks, or reprocess participant data. Repeated runs update a single per-grant snapshot and preserve firstSeen for ongoing risks within a revision.
- Jira issue update events and Confluence page update events record minimal metadata only for watched issues/pages. Existing sources and follow-ups are registered by the scheduled scan; new writes register watchers immediately. Cross-product event delivery is best-effort. Live reads always check Confluence versions and current Jira permissions, including permissions on each linked document and corrective task.
- scheduleCurrent means the stored scheduled snapshot matches the current rule revision, run ID and source-change state. Live alerts are calculated at request time with the caller's authorized document and task context; they can differ from the scheduled snapshot.
- Corrective issue status is now returned in getGrant.followUps. Jira changes prompt a review rather than falsely claiming that a Jira status or edited document verifies delivery. Rovo can summarize the actual monitoring object.
- Known demo limits: up to 100 evaluated grants per tick, multi-tick sweeps for larger installations, no outbound notifications and no automatic ingestion of newly changed CSV files. Keep the interval five minutes for the hackathon demonstration; reconsider the scan budget and interval for production distribution.

## Multi-grant portfolio (phase 4)

- Call `listPortfolio({ search?, source?, state?, risk?, cursor? })` through Forge bridge or use the Rovo action "Read grant portfolio". Empty or omitted filters mean all; search is case-insensitive (Jira key, summary, project, status, assignee or source title).
- Source filters: manual, pdf, confluence. State filters: stale, pending, gaps, review, supported. Risk filters: critical, warning, info, none (highest alert severity only).
- Saved grants are discovered using app storage, then Jira access is checked as the caller using the issue ID. Confluence agreement access is separately checked. Grants with inaccessible issues or source pages are omitted; no hidden grant counts, source text, participant IDs, or raw evidence are returned. If an unexpected service error occurs the request fails rather than reporting deceptively complete totals.
- Each item contains issue, source { type, label, needsReview }, state, stale, coverage { total, supported, gap, review, unchecked }, highestRisk, alerts (severity counts), deadlines { earliestOpenDue, overdueUnverified, approaching }, checkedAt, lastScheduledAt and scheduleCurrent. The portfolio reuses live monitoring; individual corrective-task activity is only evaluated in the detailed grant view.
- Changed agreements and out-of-date rule revisions cannot contribute previously supported findings to current coverage. Unsupported or unconfirmed requirements stay in review. No run means confirmed requirements are unchecked. Overdue/approaching refer to obligations without current supported evidence; timeliness of supported evidence is a separate monitoring concern.
- Response contains items (filtered, sorted within the batch by risk and open due date), summary (filtered totals), visibleSummary (unfiltered accessible totals in the same batch), filters, evaluatedAt, nextCursor, hasMore and note. Each batch scans at most 20 candidate records. Continue through all pages by passing the returned nextCursor with the same filters, including when an accessible batch is empty. Only then sum the per-page totals and globally sort if needed. These are moving live snapshots, not a transactional census.
- Summary includes grants, grantsAtRisk (critical or warning), coverage, alerts, overdueUnverified, approaching, bySource and byState. These counts describe accessible evidence coverage, not legal or financial compliance. No external APIs, new scopes, or additional dependencies are required.
- Run `node --test tests/portfolio.test.cjs` for aggregation, permissions, filters, pagination, and stale/pending evidence verification.

## Teamwork Graph (phase 5)

- Call getGraphContext({issueKey}) through Forge bridge or the Rovo action "Explore connected grant context". The grant issue and any saved Confluence source are authorized before querying the graph.
- Calls api.asUser().requestTeamworkGraph with curated jiraWorkItemHierarchy (no kinds filter) and confluencePageLinkedConfluencePages. Hierarchy discovery returned CD-2 for CD-1 in the live development test and mapped it to the reach obligation. Confluence traversal completed successfully with zero returned rows at test time.
- Preview site limitations observed in live logs: jiraWorkItemHierarchy with kinds returned OperationNotSupported; jiraWorkItem direct lookup returned FieldUndefined. Those unsupported calls have been removed, not replaced with fabricated data.
- relatedWork contains graph-discovered work item metadata and matching trackedRuleIds. Current Jira issue link labels are fetched using the existing read:jira-work scope and matched only to graph-discovered issues by both numeric ID and key. blockers is a subset with an explicit "is blocked by" label, source "Teamwork Graph discovery + current Jira issue link labels", scope "graph_results_only". A custom label does not imply a blocker. Unavailable Jira enrichment does not invalidate successful graph retrieval.
- linkedPages contains accessible graph-discovered linked Confluence pages and trackedRuleIds. The saved sourceRef is not a graph result. Linked pages require review; neither a graph link nor a Jira status verifies funding compliance.
- Each section has status, items, hasMore and an error code if unavailable. At most 10 graph rows per traversal; empty rows may reflect graph indexing, permissions or missing links. No background graph reads, external APIs, or stored graph results.
- Scopes: read:graph:issue:jira and read:graph:page:confluence. Check Atlassian Administration > Connected Apps > Commitra > Permissions if rows are missing. The API is a preview feature.
- Logs show counts and sanitized validation diagnostics without raw graph objects or query parameters. Tests: node --test tests/graph.test.cjs tests/adapters.test.cjs.
- Documentation: https://developer.atlassian.com/platform/teamwork-graph/curated-queries/ and https://developer.atlassian.com/cloud/jira/platform/issue-linking-model/

## Guided onboarding and AI draft delivery

- `listGrantProjects({startAt?})` lists visible projects using current-user Jira permissions. `searchGrantIssues({projectId, search?})` searches recent accessible standard work items; results may be partial. Existing work can also be opened directly by issue key.
- `createGrantAnchor({projectId, title, requestId, confirmed:true})` creates a standard Jira issue. Request IDs are reused for uncertain results, and a deterministic Jira label supports reconciliation. The grant becomes a saved portfolio entry only after its agreement is saved. Existing work is the fallback for project-specific required fields.
- `startDraft({issueKey, revision, sourceText, sourcePageId?, sourcePageVersion?})` opens a 15-minute, current-user-bound session. Source text is limited to 40 KB. Linked Confluence source text/version and grant revision are verified on each subsequent access.
- `readDraft({token})` returns `state`, `rules`, and `expiresAt`. Rovo action `commitra-stage-draft` takes the exact session token and validated `rulesJson`; it reauthorizes the source, validates quotes/rules, preserves uniquely matched obligation IDs, and stores only unconfirmed temporary drafts. It does not save approved rules or change any evidence. `saveRules` remains the explicit human-confirmed write path. The manual full-response import is a fallback if native staging is unavailable.
- New flows use existing Jira/Confluence/storage scopes and do not add external dependencies. Test `tests/draft-onboarding.test.cjs` and `tests/frontend-workflow.test.cjs`; live Jira/Rovo interaction must also be tested after deploying the updated manifest.
