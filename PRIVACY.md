# Commitra Privacy Notice

**Last updated: 21 December 2026**

Commitra is a Codegeist 2026 hackathon prototype built on Atlassian Forge. It helps teams review grant commitments, check evidence registers and create corrective Jira work. This notice describes how Commitra processes information in the current prototype.

## Information processed

- Jira grant and corrective-work identifiers, project and issue metadata, access context, and user-entered grant names.
- Grant agreement text supplied by a user or imported from Confluence or a text-based PDF, reviewed commitments, deadlines, document references and source citations.
- Attendance-register participant and workshop identifiers and assessment flags. The app processes CSV rows to calculate counts, gaps and limited evidence examples. Users should use pseudonymous identifiers and avoid entering unnecessary personal or sensitive information.
- Atlassian account identifiers for temporary, user-bound AI extraction sessions and request identification.

## Use and storage

Information is used to extract and review commitments, verify evidence counts, track changes and risks, display findings, and create Jira work only when a user confirms the action. Commitra uses Atlassian Forge installation-scoped storage. The app persists reviewed source text, rules, source references, compact findings (including limited example rows), corrective-work references, and monitoring metadata. Raw CSV files and PDF bytes are not retained by Commitra. AI draft sessions are configured to expire after 15 minutes. Reviewed grant records and related metadata may remain in app storage until replaced or removed; the prototype does not provide an automatic deletion schedule for all saved records.

Commitra uses Atlassian Jira, optional Confluence, native Rovo and Teamwork Graph capabilities. Agreement text is provided to Rovo when a user chooses AI extraction. The implementation has no custom external server or third-party AI provider. Atlassian's own processing is governed by its applicable [Privacy Policy](https://www.atlassian.com/legal/privacy-policy).

## Access and sharing

Commitra checks Jira access as the current user and separately checks access to linked Confluence sources. Report exports and Rovo explanations omit participant-level evidence examples. Users can create Jira work and link documents; those items are subject to the permissions of the underlying Atlassian products. The current prototype does not sell personal data or use it for advertising.

## Your data and support

Use fictional sample data when evaluating the hackathon prototype. Do not upload real participant names, sensitive personal details, or confidential agreements unless your organization has authorized that use. If you need assistance with correction, access, or deletion of stored information, contact the Commitra team through the [project support page](https://github.com/ShahdMohamed129/Commitra/issues). The Issues page is public: do not post personal information, private agreements, credentials, or evidence registers there. Ask for a private contact channel for data-related requests.

Commitra provides evidence coverage checks, not legal or financial compliance certification.
