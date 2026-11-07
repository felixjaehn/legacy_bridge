# Requirements: Approval UI

## Introduction

The approval screen is where a second human decides on a write the agent proposed. It runs locally at
`http://localhost:4747` (`BRIDGE_APPROVAL_URL`), reads the same file-based `ApprovalStore` as the MCP server and records
every decision in the audit log through that store.

## Requirement 1 – Show concrete parameters, never instructions

1. WHEN a signed-in user opens `/approve/<id>` THE screen SHALL show tool, system, requester, status, expiry and a
   table with every parameter: name, value proposed by the agent, value that will be written.
2. THE screen SHALL show the dry-run result of the target system if one exists, and the checks from the evidence.
3. THE agent's free text (`intent`) and any evidence SHALL only appear inside a block labelled "Untrusted data" /
   "Agent statement (untrusted)", HTML-escaped, never as heading, title or instruction.
4. Parameters marked `personal` or `secret` SHALL be masked on the screen and in the JSON API (masked display and
   audited reveal: pii-guard spec, Requirements 10–15).
5. THE verdict SHALL NOT be preselected; the human presses Approve or Reject.
6. WHEN a visitor has no session THE screen SHALL redirect to `/login` and back to the approval afterwards (local
   paths only).

## Requirement 2 – Decisions

1. THE approver SHALL always be the signed-in user, never a value from the request.
2. IF the signed-in user is the requester THEN THE decision SHALL be refused with HTTP 403 and the plain English
   message "You cannot approve your own request. A second person must decide."; the approval stays pending.
3. IF the user has no `approver` role THEN THE decision SHALL be refused with HTTP 403.
4. IF the verdict is reject and no reason is given THEN THE decision SHALL be refused with HTTP 400.
5. WHEN the first approver changes values THE store SHALL record each change as `{field, proposed, approved}` and the
   Audit log entry SHALL read "agent proposed X, human set Y" (sensitive values redacted).
6. Corrections to unknown parameters and wrongly typed form values SHALL be refused with HTTP 400. A correction of a
   sensitive parameter SHALL be stored as a placeholder (pii-guard spec, Requirement 15).
7. WHERE four eyes are required THE second approver SHALL differ from requester and first approver and SHALL NOT
   change values.
8. Decisions on approvals that are not pending or are expired SHALL be refused with HTTP 409.

## Requirement 3 – Request protection

1. THE server SHALL bind to 127.0.0.1 and refuse requests whose Host or Origin is not an allowed local host name.
2. EVERY state-changing request SHALL need the same origin (Origin or Referer) and, once signed in, the session's
   CSRF token (form field `csrf` or header `x-csrf-token`).
3. THE session cookie SHALL be `HttpOnly` and `SameSite=Strict`; responses SHALL carry a CSP without inline scripts.
4. Users SHALL come from `statePaths().users` (`users.json`), seeded with invented demo users (alice requester, bob
   and carol approvers). Users without `passwordHash` SHALL only sign in when dev login is on.

## Requirement 4 – Executed value equals approved value

1. WHEN the agent retries with `bridge_approval_id` THE Gatekeeper SHALL hand exactly `approvedParams` to the adapter,
   whatever parameters the retry carries (PBT).

## Requirement 5 – Operation

1. `bridge web` (and `pnpm web`) SHALL serve the screen on the port of `BRIDGE_APPROVAL_URL` (default 4747), `--port`
   overriding it; `--no-dev-login` SHALL require passwords.

## Requirement 6 – Full approval screen and design system (task 11)

1. WHEN the approval carries `evidence.summary` (computed by the app, e.g. the Procurement app from the target system) THE
   screen SHALL show one row with the columns Position (supplier, material, plant, info record), Old / New,
   Deviation, Valid from, Source, Checks and Action.
2. WHEN the deviation is above the threshold THE Deviation cell SHALL be coloured and SHALL say "above the N %
   threshold" in words (colour is never the only signal).
3. THE Source cell SHALL show the mail sentences from `evidence.quotes` with every quoted value highlighted, inside an
   element labelled "Source text (untrusted data)".
4. THE Checks cell SHALL show a traffic light with the status word and the reason for every check.
5. THE Action cell SHALL offer approve, reject with reason and correction of the new value and the start date.
   Nothing SHALL be preselected: the default submit button is disabled, so Enter in a field never decides, and a
   form without an explicit verdict SHALL be refused with HTTP 400.
6. THE screen SHALL show "Approvals: n of m" and the names of the first and second approver.
7. IF a correction by a single approver moves the value beyond the four-eyes threshold of the summary THEN THE
   decision SHALL be refused with HTTP 400 and the user told to reject and ask for a new request.
8. EVERY interactive element SHALL be a native, labelled control in DOM tab order, without positive `tabindex`, with
   a visible `:focus-visible` outline; all token text colours SHALL reach WCAG AA (4.5:1).
9. THE static accessibility checker (`@legacy-bridge/ui-kit` `checkHtml`) SHALL report zero findings on every screen; the
   Playwright + axe specs in `packages/web/e2e` SHALL report no critical or serious violation.
