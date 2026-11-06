# Design: Gatekeeper

## Components

- `policies/base.cedar` + `policies/schema.cedarschema` – shipped with the package, always loaded.
- `PolicyEngine` – loads base + app policies, keys each policy by its `@id`, validates against the schema,
  `decide(request) → Decision`. Any Cedar error ⇒ deny.
- `ApprovalStore` – one JSON file per approval in `.necro/approvals/` (shared by MCP server and approval UI).
  `create`, `get`, `list`, `decide(id, approver, verdict)`, `consume(id)`. Every state change is first written to the
  Book of the Dead.
- `KillSwitch` – `.necro/kill-switch.json` `{ writesKilled: boolean, tools: string[] }`, read on every call.
- `Gatekeeper.execute(call, adapter)` – the only path to `adapter.invoke`.

## Cedar context

```
{ approval: { status, approver, secondApprover }, requiresSecondApproval, toolKilled, writesKilled }
```

All fields are always present (empty strings when missing) so a forbid policy can never error and be skipped.

## execute()

```
kill switch → decide() → append intent (throws ⇒ stop)
  allow                          → invoke(approvedParams) → append outcome ok/error → consume approval
  deny & write & requestable     → dryRun → store.create(pending) → append approval + outcome pending
  deny                           → append outcome blocked
```

*Requestable* = the same request would be allowed with a hypothetical approval by another person (and second
approver if required). This keeps the logic in Cedar instead of duplicating it in code.

## Testing

- PBT over principals, groups, classifications, approval states, second-approver variants and kill flags with a
  permit-everything app policy: allow(write) ⇒ approved ∧ approver ∉ {principal, ""} ∧ (second required ⇒ distinct
  second approver) ∧ ¬killed.
- PBT on `execute`: adapter.invoke is only called after approval, and with exactly the approved parameters.
- Book failure ⇒ invoke never called.
