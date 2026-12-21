# Commitra action-first workspace

The Jira global page uses the existing React and Forge bridge dependencies. The workspace is organized around grant managers' next actions, not backend operations or module names.

## Walkthrough

1. Start at the Dashboard. When no accessible saved grants exist, choose **Try a sample grant** for a fictional example or **Add your first grant** for a real agreement. The sample creates a real Jira work item only after you select a project and confirm creation; the fictional commitments arrive as an unsaved draft for human review. The persistent sidebar links to the Dashboard, All grants (searchable portfolio) and Needs attention (prioritized risks). Choose New grant or open an existing grant. The selected grant reveals its own overview, agreement, evidence, deadlines and connected-work navigation.
2. Create a grant by entering a name and choosing an accessible Jira project, or select existing Jira work. The app creates a standard Jira work item for a new grant. If the Jira project requires additional fields, create the work item in Jira and choose existing work instead.
3. Add the agreement by uploading a text-based PDF, importing a Confluence page URL, or pasting text. Review the extracted text, then continue to commitments.
4. Choose Extract with AI. The native Commitra Accountability Rovo agent validates the extracted commitments and stages its response into the app's temporary extraction session. If Rovo asks to approve its draft-delivery action, approve it; this delivers only unconfirmed draft data. Return to Commitra. The old draft is hidden while extraction is pending. The validated AI draft automatically replaces the editable cards when it arrives; review every commitment before approving. Extraction does not save the grant. If extraction is cancelled or fails, the previous unsaved draft is shown explicitly as not refreshed. If the handoff is unavailable, use the assistant-response fallback to paste the full response, without editing its JSON. Manual commitment entry is also available.
5. Approve each supported commitment after reviewing its exact source wording, target, and deadline. Literal, unambiguous minimum counts must match the quoted agreement in both manual saves and AI drafts. An invalid target blocks approval and saving. Complex wording still requires human interpretation. Unsupported requirements are retained for human review. Save and continue to evidence.
6. Upload the attendance CSV and check evidence. A template and fictional demo files are available under Try fictional evidence (expanded for the sample grant). For the Nile Skills example, the initial CSV supports 437 of 500 distinct participants, 25 workshops, and 391 of 437 assessment pairs. A repeated attendee is counted only once. The current gap summary leads with 63 missing participants and 46 missing assessment pairs, followed by target comparisons and the corrective-task action.
7. Return to the grant workspace. Open an individual commitment to inspect source text, evidence examples, supporting Confluence pages, and corrective Jira work. Confirm a corrective-task creation explicitly. Upload corrected evidence and check again; the existing corrective task is retained, not automatically closed.
8. Choose Deadlines & risk or Connected work from the sidebar when needed. Graph-discovered relationships are context, not evidence. Monitoring shows current risks separately from the last scheduled snapshot.
9. For an amended text agreement, open the existing grant's Agreement tab, choose **Edit agreement source**, edit the source text, then choose **Review updated commitments** or extract with AI. The change summary shows added, changed and removed commitments with previous and proposed targets, deadlines and source wording. Review all commitments, including updated targets and exact quotes, and choose **Save amendment & continue to evidence**. Confirm the save after checking the comparison. The Jira grant and matching commitment references are retained. The previous check is marked stale until you run a new evidence check against the revised targets. For a PDF agreement, upload the amended PDF rather than editing its extracted text.
10. Change the source Confluence page, then refresh the workspace. Commitra suppresses stale coverage and offers review of the latest agreement. Re-import, extract or edit commitments, and approve them before running another evidence check.

## Development and checks

    node --test tests/*.test.cjs
    cd static/commitra
    npm run build
    cd ../..
    forge lint
    forge deploy -e development

The automated workflow test uses jsdom and real grant-service, verification, draft-session, and onboarding logic with controlled external adapters. It exercises the main journey and the fallback assistant reply. The live PDF parser test uses the actual unpdf dependency. Automated tests do not contact Atlassian; after deployment, test native Rovo draft staging and Jira creation on the real site.

## Boundaries

- The draft session is user-bound and expires after 15 minutes. Automatic polling pauses after two minutes; users can check manually. Draft staging never confirms or saves obligations, creates Jira work, or changes evidence. Replaced agreement versions and revisions require a fresh extraction. A unique normalized clause and kind match preserves existing rule references; ambiguous matches are not guessed.
- Native Rovo availability, user action confirmation, and site permissions can affect the automatic handoff. The full assistant-response fallback is always available.
- New grant creation is permission-checked and reconciled by a request marker; an uncertain write is not blindly retried.
- Automated evidence checks cover three attendance-register kinds; other commitments stay in human review. PDFs need a readable text layer. Monitoring does not automatically ingest new CSVs, send notifications or certify legal/financial compliance.
- Only an authorized, current run contributes to current coverage. No fabricated evidence history or compliance verdict is shown.

## Visual intelligence and reporting

- Dashboard charts use the loaded portfolio response: evidence coverage, highest risk per grant, agreement source distribution, grant comparisons and earliest open deadlines. Paginated data is explicitly labeled partial. No historical trend data is invented.
- The grant overview shows current coverage, source provenance, current/reviewed Confluence versions or PDF page citations, monitoring severity, visible document references and corrective Jira work. Commitments has a direct sidebar entry.
- Evidence analysis charts compare attendance rows, distinct participant counts, repeat rows, paired assessments and per-clause observed/required values from the latest current verification. Stale results never contribute current counts. The existing examples and explicit corrective task actions remain available.
- Monitoring includes the reviewed obligation dates, current alerts, and scheduled scan state. The connected context map separates saved source/commitment references from the live Teamwork Graph query snapshot, including unavailable or empty results; no graph edge is invented.
- Reporting exports a printable HTML document from the current authorized grant snapshot, including exact quotes, page/version references, coverage, corrective work and current alerts. It escapes grant text and omits participant-level example rows. Open the downloaded HTML and use browser print to save as PDF. It is not a compliance certificate, evidence authenticity judgment or proof of timeliness. Download behavior inside Jira must be checked on the deployed site.
