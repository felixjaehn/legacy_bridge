# Requirements: Auditor view

## Introduction

Internal audit must be able to answer "who did what, on whose behalf, why, and with which result" from the Book of
the Dead without trusting the agent, the MCP server or the people who approved. The auditor view lives in
`packages/web` at `/audit`, next to the approval screen, and only reads.

## Requirement 1 – Access

1. THE auditor view SHALL only be available to signed-in users with the `auditor` role (demo user `erin`); other
   users SHALL get HTTP 403 with a plain English message, visitors without a session SHALL be sent to `/login`.
2. THE auditor view SHALL be read-only: it SHALL offer GET routes only and auditors SHALL NOT be able to decide
   approvals.

## Requirement 2 – Timeline per case

1. THE view SHALL group entries by `correlationId` into cases and show for each case a timeline of all its entries
   (intent, approval, outcome, event) with time, principal, agent, system, tool, policy decision, approval status,
   approvers, corrections ("agent proposed X, human set Y"), result, document number and hash.
2. THE agent's words (`intent`) SHALL only appear in a block labelled "Agent statements (untrusted)".

## Requirement 3 – Chain traffic light

1. WHEN a page loads THE view SHALL run `BookOfTheDead.verify()` and show a green light when the chain is intact, amber
   when it is intact but actions have an intent without outcome, and red when it is broken.
2. WHEN the chain is broken THE view SHALL link to the first broken entry (`/audit/line/<n>`), show its raw line and
   the reason, and mark every entry from there on as unverified.
3. A line that is not valid JSON SHALL still be shown raw and SHALL NOT hide the rest of the chain.

## Requirement 4 – Reverse search

1. WHEN an auditor enters a document number THE view SHALL find the case whose outcome carries it and open its
   source section (document number → case → source).
2. WHERE an app provides a source resolver (Price Ghost: stored supplier mail) THE source section SHALL show the
   source metadata, whether its hash matches the one in the approval, and its text as labelled untrusted data. The
   text SHALL never be read from the Book of the Dead (no PII in the chain).
3. IF no case has the document number THEN THE view SHALL answer HTTP 404 and say so.

## Requirement 5 – Filters and exports

1. THE view SHALL filter cases by person (principal, approver, second approver), system, tool and policy.
2. THE CSV export SHALL contain one row per entry of exactly the filtered cases, with every cell quoted and
   spreadsheet formulas defused.
3. THE PDF export SHALL be a valid PDF 1.4 file (correct cross-reference offsets) with the chain status, filters and
   the timelines of the filtered cases.

## Requirement 6 – Accessibility

1. EVERY audit screen SHALL pass the static accessibility checker with zero findings and use the audit mode tokens.
