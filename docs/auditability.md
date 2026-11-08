# Auditability

Every rule in `.kiro/steering/audit.md` is checked on every call path by one suite:
`packages/cli/test/auditability.test.ts` (harness: `packages/cli/test/audit-harness.ts`, spec:
`.kiro/specs/auditability/`). It uses an invented ledger system and no app code. Run it with:

```bash
pnpm vitest run packages/cli/test/auditability.test.ts
```

## Rule -> test

| Audit rule (`audit.md`)                                                                        | Test in `auditability.test.ts`                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No log entry, no action (fail-closed, never catch-and-ignore)                                  | A6 "a failed intent append blocks the call …", A6 PBT "for random call sequences with random book failures …", A6 "mutation check: a Gatekeeper that ignores …"                  |
| Two entries per action, shared `correlationId`                                                 | A1 (MCP in memory, MCP HTTP, runner), A2 (request -> approval -> commit under one id, rejected and replayed attempts linked), A6 "an approval request that cannot be recorded …" |
| Required fields per entry                                                                      | `assertAudited` in every case; A8 "intents carry timestamp, principal, agent, tool, system, description hash, params and decision; ok outcomes a response hash"                  |
| Hash chain, `bridge verify` reports the first broken entry                                     | A7 PBT "modify, modify and rehash, delete or swap a random entry -> verify names exactly the first broken line"                                                                  |
| Daily Ed25519 anchor detects replacement of the whole file                                     | A7 "the signed anchor detects a wholesale replacement …"; A7 PBT (re-hashed or deleted last entry)                                                                               |
| PII never in the chain; pseudonyms and fingerprints only                                       | `assertAudited` (chain file, also without whitespace) in every case; A4 adapter error message; A6 PBT                                                                            |
| Reveals are events written before the value is sent                                            | A5 "an allowed reveal records who, field and placeholder …", A5 "a refused reveal is recorded …; a reveal whose event cannot be written returns no value"                        |
| Field-semantics and classification confirmations: "agent proposed X, human set Y"              | A5 "classification and field-semantics confirmations record … no entry, no change"                                                                                               |
| Human corrections: "agent proposed X, human set Y"                                             | A2 "pending -> approved with a correction on the screen -> committed …"                                                                                                          |
| Decisions without execution are recorded (default deny, kill switch, rate limit, placeholders) | A1 denied read, A3 kill switch and rate limit, A4 unknown and foreign placeholder                                                                                                |

## What is deliberately not recorded

| Situation                                                               | Behaviour                                                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Bearer token for another audience (HTTP)                                | 401 before the MCP handler; no authenticated principal, so nothing is recorded or invoked (A1) |
| Known personal values could not be registered                           | The tool refuses before the Gatekeeper; nothing runs, nothing is written (A1)                  |
| Arguments that fail the tool's input schema                             | Rejected by the MCP SDK before the tool handler                                                |
| `bridge_whoami`, `bridge_approval_status`                               | Read local state only, never a legacy system                                                   |
| Refused decisions on the approval screen (own request, already decided) | Nothing changes (A2 self-approval); a refused reveal is recorded                               |

Every blocked or pending MCP result ends with `[audit <correlationId>]`, so a person can find the record. An auditor
opens it at `/audit/case/<correlationId>`: a timeline of the intent, approval, outcome and reveal entries, each with
a link to its raw chain line at `/audit/line/<n>`. The auditor home `/audit` prints the chain status as a word
("Chain intact" or "Chain broken at line n") and the newest anchor; see [docs/ui-redesign.md](ui-redesign.md).

## Automatic approvals in the chain

A write that a Cedar `autoApprove` permit let run without a human still has two entries under one correlation id.
The intent entry has the decision with the write permit and the auto-approving policy ids, an `approval` object
`{ id: "automatic", status: "approved", autoApprovedBy: [<policy ids>] }` with no approver, and `data.facts` (the
business facts the rule saw, pseudonymised like every parameter). The outcome entry records the result and document
number as for any write, plus `data.dryRun`: the pseudonymised dry-run (TESTRUN) result that let the write run. A
failed dry run ends in an `error` outcome that also holds `data.dryRun`, and nothing is executed. Only a recognised
success (`wouldSucceed: true`, `valid: true` or `ok: true`, with no `error` and no `false` in those fields) counts as
passed; a failed OData check (`ok: false`) or an unrecognised result counts as failed. A target without a
dry run is never auto-approved. There is no `approval`
entry, because no person decided. The auditor view shows "approved automatically by policy <id> (no human
approval)". Tests: `packages/gatekeeper/test/auto-approve.test.ts` (b), (f), (f3), `packages/web/test/audit.test.ts`.

## Gaps the suite found and fixed

- An approval request whose `approval` entry could not be written left its intent without outcome. The Gatekeeper now
  closes it with an `error` outcome.
- A commit with a rejected or already used approval got a fresh correlation id. It is now recorded under the
  approval's id (same principal and tool only), so the whole story of a write is one correlation.
