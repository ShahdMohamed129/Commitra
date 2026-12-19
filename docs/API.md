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

