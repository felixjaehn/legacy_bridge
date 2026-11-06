# Requirements: Auditability of the skeleton

## Introduction

The audit rules in `.kiro/steering/audit.md` are only worth something if every call path keeps them. This spec turns
each rule into a requirement and names the test in `packages/cli/test/auditability.test.ts` that proves it (test ids
A1 to A8, see `docs/auditability.md`). The suite is generic: an invented ledger system, no app code.

Call paths in scope: MCP over an in-memory transport, MCP over HTTP with a bearer token, `createOperationRunner` (the
app path), approval decisions on the approval screen and in the `ApprovalStore`, reveals on the approval screen,
classification and field-semantics confirmations, kill switch, rate limit, adapter errors and placeholder failures.

## Requirement 1 – Two entries per action

**User story:** As an auditor, I want an intent before and an outcome after every tool call, linked by one id, so
that I can reconstruct what happened and see calls that crashed in between.

1. WHEN a tool call reaches the Gatekeeper on any call path THE system SHALL write an `intent` entry before the
   decision takes effect and an `outcome` entry afterwards, both with the same `correlationId`. _(A1, A2, A3, A4, A8)_
2. WHEN a write is requested, approved and committed THE system SHALL use one `correlationId` for the request, the
   approval lifecycle entries and the commit. _(A2)_
3. WHEN a commit is attempted with a rejected or already used approval of the same principal and tool THE system SHALL
   record the attempt under the approval's `correlationId`; an approval of another principal or tool SHALL NOT be
   linked. _(A2; `packages/gatekeeper/test/gatekeeper.test.ts`)_
4. IF an approval request cannot be recorded THEN THE system SHALL open no approval and SHALL close the intent with an
   `error` outcome. _(A6)_
5. WHEN a call is blocked THE MCP result SHALL name its audit record (`[audit <correlationId>]`). _(A1)_

## Requirement 2 – Required fields

1. THE system SHALL write every intent with a UTC timestamp, principal, agent (client), tool, system, description
   hash, recorded parameters and a decision that names its Cedar policies. _(A1, A8)_
2. THE system SHALL write every outcome with `result.status`, and every `ok` outcome with a `responseHash`; a commit
   outcome SHALL carry the document number. _(A2, A8)_

## Requirement 3 – No clear personal value in the chain

1. THE chain SHALL contain no clear personal value of the test data on any call path, also not with whitespace
   removed: parameters, intents, error messages, corrections and reveal events hold placeholders or fingerprints.
   _(every case through `assertAudited`, A6 PBT)_
2. WHEN a human corrects a sensitive value THE approval entry SHALL record "agent proposed X, human set Y" with
   placeholders or fingerprints only. _(A2)_

## Requirement 4 – Fail-closed

1. IF the intent entry cannot be written THEN THE adapter SHALL NOT be invoked. _(A6, PBT)_
2. IF the outcome entry cannot be written THEN THE client SHALL receive no data. _(A6, PBT)_
3. IF an approval decision, an approval consumption, a reveal event or a confirmation event cannot be written THEN THE
   state SHALL NOT change and no value SHALL be revealed. _(A5, A6 PBT)_
4. WHEN the Gatekeeper is mutated to ignore a failed append THE suite SHALL fail. _(A6 mutation check)_

## Requirement 5 – Decisions without execution are on the record

1. WHEN a call is denied by default deny, the kill switch (tool or global writes), the rate limit or the PII guard THE
   system SHALL record a denied or blocked pair with the deciding policy and SHALL NOT invoke the adapter. _(A1, A3,
   A4)_
2. WHEN an adapter throws THE system SHALL record an `error` outcome with a pseudonymised message. _(A4)_
3. WHEN a token for another audience is presented THE HTTP server SHALL refuse it with 401 before any entry or adapter
   call (no authenticated principal exists to record). _(A1)_

## Requirement 6 – Human decisions are events

1. WHEN a person reveals a value or is refused THE system SHALL write `pii-revealed` / `pii-reveal-denied` under the
   approval's `correlationId` before the value is sent. _(A5)_
2. WHEN a person confirms a classification or field semantics THE system SHALL write `classification-confirmed` /
   `field-semantics-confirmed` with "agent proposed X, human set Y" before changing `ir.json`. _(A5)_
3. WHEN a person tries to approve their own request THE system SHALL refuse it and SHALL change nothing. _(A2)_

## Requirement 7 – Tamper evidence

1. WHEN any entry of a chain produced by real calls is modified, modified and re-hashed, deleted or swapped THE
   `verify` result SHALL name exactly the first broken line, or the anchor when the chain alone cannot show it (last
   entry). _(A7 PBT)_
2. WHEN the whole file is replaced by another valid chain THE signed anchor SHALL detect it. _(A7)_
