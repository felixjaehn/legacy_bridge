# Requirements: Gatekeeper

## Introduction

The Gatekeeper is the single choke point between an MCP tool call and a legacy system. It evaluates Cedar policies
(default deny), runs the approval workflow for writes, enforces the kill switch and makes sure every decision is in
the Book of the Dead before anything happens.

## Requirement 1 – Default deny with Cedar

1. WHEN a tool is called THE Gatekeeper SHALL evaluate Cedar with principal `User::"<id>"` (parents = groups), action
   `Action::"read" | "write" | "critical"` (effective classification) and resource `Tool::"<system>/<tool>"` (parent
   `System::"<system>"`).
2. IF no policy permits the request THEN THE Gatekeeper SHALL deny it.
3. IF Cedar reports any evaluation error THEN THE Gatekeeper SHALL deny the request (fail-closed).
4. THE decision SHALL name the determining policy ids.

## Requirement 2 – Writes need a different human

1. THE base policies SHALL be loaded for every system and SHALL NOT be removable by app policies.
2. WHEN a `write` or `critical` tool is called without an approved approval THE Gatekeeper SHALL NOT execute it.
3. WHEN a write is denied only because of the missing approval THE Gatekeeper SHALL run the dry run (if supported),
   create a pending approval with the exact parameters, and return `pending` with the approval id and a URL.
4. IF the approver is the principal THEN THE approval SHALL be rejected.
5. WHERE a policy rule or app requires a second approval (four-eyes threshold) THE write SHALL only execute after a
   second, different approver.
6. WHEN an approved write executes THE Gatekeeper SHALL use the approved parameters (including human corrections),
   never parameters sent with the retry.
7. AN approval SHALL be usable exactly once and SHALL expire after a configurable time (default 24 h).

## Requirement 3 – Book of the Dead first (fail-closed)

1. THE Gatekeeper SHALL append an `intent` entry with the decision before executing.
2. IF the intent entry cannot be written THEN THE Gatekeeper SHALL NOT execute and SHALL return an error.
3. WHEN a write tool is called without approval THE Gatekeeper SHALL deny it and write an outcome entry with status
   `blocked` or `pending`.
4. THE outcome entry SHALL contain status, document number (if any) and SHA-256 of the response.

## Requirement 4 – Kill switch

1. WHEN a tool is exorcised THE Gatekeeper SHALL deny every call of that tool immediately.
2. WHEN the global write switch is on THE Gatekeeper SHALL deny every write/critical call; reads continue.
3. THE kill switch SHALL be read on every call (no restart needed).
