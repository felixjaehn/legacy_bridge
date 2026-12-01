# Devpost submission: Legacy Bridge

## Name

Legacy Bridge

## Tagline

Any legacy interface. One command. Every call on the record.

## Inspiration

Enterprises run on legacy systems — SAP OData services, SOAP web services, RFC/BAPI function modules, COBOL batch
files — but those systems were never designed to be called by an AI agent. There is no audit trail, no approval
gate and no pseudonymisation of the personal data that flows through. Connecting an agent directly to a legacy
system today means flying blind: no record of what was asked, who approved it or what changed. That gap between
"the agent can call it" and "the organisation can trust it" is what Legacy Bridge is built to close.

## What it does

Legacy Bridge takes a legacy interface description — an OData `$metadata` file, a SOAP WSDL, an RFC/BAPI JSON
signature or a COBOL copybook — and generates a typed MCP server from it in one command (`bridge generate`). Every
tool call on that server goes through the same guarded path: a Cedar default-deny policy, a PII Guard that
replaces names, IBANs and salaries with session-bound placeholders before the agent ever sees them, an approval
screen for a second person on every write, and a hash-chained audit log that records who asked, on whose behalf,
what, why and with which result. Two example apps prove the template works across very different domains:
`apps/procurement` handles purchasing over SAP OData `$metadata` and RFC/BAPI signatures, while `apps/payroll`
handles payroll master changes over a COBOL copybook with a SOAP verification of payee. The interactive demo at
`/demo` on `bridge web` walks through both examples — generator, guarded read with placeholders, write that waits
for approval, the approval itself, the commit with its document number and the intact audit chain — without
needing a real SAP system or any sign-up.

## How we built it

We used Kiro CLI as the main tool throughout. Every component started as a Kiro spec in `.kiro/specs/<component>/`
(requirements in EARS form, design, tasks), and sub-agents ran each bounded task — planner, context-gatherer,
coder, semantic reviewer — until the reviewer approved. Six steering files in `.kiro/steering/` shaped every
generated file: the product and language rules, the tech-stack rules (MCP SDK v2 only, PBT mandatory for four
areas), the security rules (11 non-negotiable rules) and the audit rules. Six hooks automated the feedback loop:
`pre-commit-guard` (secrets and `.kiro/` checks), `legacy-generate` (generate + Interface Analyst + contract tests
on file drop), `auditor-review`, `cedar-policy-tests`, `audit-log-tests` and the `spec-consistency` prompt hook
(checks `tasks.md` and `status.md` whenever a spec's `requirements.md` changes). Three custom agents ran in the Kiro
CLI — `interface-analyst`, `auditor` and `bridge-operator` — with their guarantees encoded in their prompts and
tested. The runtime uses the MCP TypeScript SDK v2, Cedar via `@cedar-policy/cedar-wasm` for policies, Hono for the
web server, `fast-check` for 79 property-based assertions and Vitest for 1337 tests across 121 test files. We
wrote 21 specs covering every component from the Bridge IR to the submission package itself.

## Challenges

Building offline was the biggest constraint: React, Vite, Playwright, `mailparser`, any PDF library and the SAP
NW RFC SDK cannot be installed without an internet connection. Each gap meant writing the equivalent from scratch
(a server-rendered `hono/jsx` approval screen, a custom MIME parser, a hand-written PDF 1.4 writer, a COBOL
codec, an RFC transport mock) or documenting the deviation in the spec. The MCP SDK v2 `elicitInput` function
throws at runtime on the 2026-07-28 protocol, so we had to use `inputRequired` with URL elicitation throughout.
The Cedar WASM build has no TypeScript types in the package, requiring manual type assertions at every policy
call. The COBOL COMP-3 codec needed 500 property-based test runs to cover all digit counts, scales, signs and
encoding modes before it was trustworthy enough to ship.

## Accomplishments

The first measured time-to-MCP was 14.3 seconds from dropping a description into `legacy/` to the first audited
tool call, verified by `bridge stopwatch` from the audit log. The 1337 tests include 79 `fc.assert` calls across
38 property-based test files, and those properties caught real issues that unit tests did not: a price of
`Infinity` in the read-only property, a masking edge case with whitespace-only values, and a "bob approves bob"
counterexample in 101 ms when the four-eyes rule was removed on purpose. The full audit chain is intact across
both apps: every tool call produces an intent entry before the call and an outcome entry after it, the chain
verifies with `bridge verify`, and the PII Guard means the agent only ever sees placeholders in its answers. The
two apps, procurement and payroll, share the same 30212-line skeleton and each adds around 1200 lines of
app-specific configuration and rules — about 4% of the template they run on.

## What we learned

Spec-driven development with Kiro changes what "done" means. A requirement like "IF Cedar reports any evaluation
error THEN THE Gatekeeper SHALL deny the request" becomes a test before it becomes code, and `status.md` holds
evidence for every claim. That made the late rebuild of both apps on the app kit — deleting hand-written MCP
servers of over 900 lines each — straightforward, because the requirements and tests had not changed. Property-based
testing is the right tool for security invariants: the properties for four-eyes, no-PII-in-chain and no-write-without-approval
are short, general and find counterexamples in under 200 ms when the enforcement is broken. Kiro steering files
shape generated code more reliably than code review: when the steering rule said "unknown classification means
critical", every new adapter and every generated README followed it without a reminder.

## What's next

A real SAP connection would use the SAP NW RFC SDK or the SAP Cloud SDK; the RFC adapter interface is ready and
the mock covers all the cases the tests need, so plugging in the real transport is a one-file change. A public
registry of generated MCP servers — where teams can publish `bridge generate` output with their confirmed
classifications and Cedar policies — would let organisations share vetted tool definitions without sharing their
systems. More adapters (IDoc, SAP GUI scripting, AS/400 DDS, fixed-width EDI) would cover the long tail of legacy
integration patterns that OData, SOAP, RFC and COBOL copybooks do not reach.

## Category

Skeleton Crew

## Two apps

- `apps/procurement`: purchasing over SAP OData `$metadata` and RFC/BAPI signatures — compare prices, propose and
  apply price validities, create purchase orders with a TESTRUN dry run, approval and commit.
- `apps/payroll`: payroll master changes over a COBOL copybook with SOAP verification of payee — find employees,
  propose IBAN or salary changes (pseudonymised), verify the payee, approve and apply the batch input.

## Live demo URL

[Pending deployment to quiet-day-ventures domain — URL to be added before submission]

## Repository URL

<https://github.com/felixjaehn/legacy_bridge>

## Testing instructions for jurors

Requires Node.js 22 or newer and pnpm 10.

```bash
git clone https://github.com/felixjaehn/legacy_bridge.git
cd legacy_bridge
corepack enable && pnpm install
pnpm check          # typecheck, lint, 1337 tests, submission guard, security scan
pnpm bridge web --port 4747   # then open http://localhost:4747/demo
```

The interactive demo at `/demo` requires no MCP client and walks through both examples (procurement and payroll)
end to end. `pnpm demo:walkthrough` runs the same path headlessly and checks every link and form.
