# Design: Auditability suite

## Where it lives

`packages/cli/test/auditability.test.ts` with the harness `packages/cli/test/audit-harness.ts`. The CLI package
already depends on every package the suite needs (runtime, gatekeeper, generator, web, MCP client), so no new links
are needed. Existing package tests stay the place for unit behaviour; this suite is the one place that walks every
call path against the audit rules.

## Harness

- `harness()` opens a `NecroEnvironment` under a temp `NECRO_HOME` with an invented ledger IR (one read, one failing
  read, one write with dry run) and `LedgerAdapter`. It wraps `env.book.append` (shared with the `ApprovalStore`):
  every attempt goes into an ordered `trace`, `failAppend(n, entry)` makes one throw a `BookOfTheDeadError`, and
  `swallow` turns a failure into a silent no-op (the mutation).
- The adapter pushes `{ type: 'invoke', correlationId }` into the same trace, so "entry before action" is a check on
  the order of one list.
- `assertAudited(env, correlationId, expectation)` checks pairs (intent first, alternating), required fields,
  decisions and policies, outcome statuses, response hashes, approval lifecycle, no clear value in the chain file
  (also with whitespace removed), `verify().ok` and that the id is not open.

## Fail-closed property

Random sequences of `read`, `denied-read`, `broken`, `request`, `approve`, `commit` run through
`createOperationRunner` while up to four random append attempts fail. `failClosedViolations` checks the trace:

1. every adapter invocation is preceded by a written intent for its id (writes also by a written approval
   consumption);
2. every non-error result has a written outcome with the same status before it was returned;
3. every written intent is followed by an outcome attempt;
4. a failed approval decision did not change the stored status;
5. the chain verifies.

The mutation check runs the same property with `swallow = true` and every intent append failing; `fc.check` must
report a failure.

## Tamper property

A chain from real calls (read, request, approval, commit, denied read, adapter error) is anchored, then one entry is
modified, modified and re-hashed, deleted or swapped with its successor. Expected first break: modified -> its line;
re-hashed -> the next line (or the anchor for the last entry); deleted -> its line (or the anchor); swapped -> its
line. A second valid chain from another environment replaces the file wholesale and must fail on the anchor.

## Production changes found by the suite

- `Gatekeeper.execute`: when `ApprovalStore.create` throws (its approval entry could not be written) the intent is now
  closed with an `error` outcome instead of leaving an open correlation.
- `Gatekeeper.execute`: an attempt with a rejected or consumed approval of the same principal and tool is recorded
  under the approval's `correlationId` (before: a fresh id, unlinked from the story).
- Runtime MCP results for blocked and pending calls now end with `[audit <correlationId>]`.

## Documented non-entries

- A token for another audience: 401 before the MCP handler, nothing recorded (no authenticated principal).
- Known values that cannot be registered: the tool refuses before the Gatekeeper; nothing runs, nothing is recorded.
- Malformed arguments are rejected by the MCP SDK schema check before the tool handler.
- `necro_whoami` and `necro_approval_status` read local state only (no legacy system) and are not recorded.
- Refused decisions on the approval screen (self-approval, not an approver, already decided) change nothing and are
  not recorded; a refused reveal is recorded (`pii-reveal-denied`).
