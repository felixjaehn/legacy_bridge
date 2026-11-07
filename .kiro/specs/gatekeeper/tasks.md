# Tasks: Gatekeeper

- [x] 1. Failing tests: PBT decision property, execute property, fail-closed, kill switch, single-use approvals
  - _Requirements: 1.1–1.4, 2.1–2.7, 3.1–3.4, 4.1–4.3_
- [x] 2. Base policies + Cedar schema, `PolicyEngine` with `@id` keys and error ⇒ deny
  - _Requirements: 1.1–1.4, 2.1_
- [x] 3. `ApprovalStore` (file based, shared across processes), expiry, self-approval rejection, second approver
  - _Requirements: 2.3–2.5, 2.7_
- [x] 4. `KillSwitch`
  - _Requirements: 4.1–4.3_
- [x] 5. `Gatekeeper.execute` orchestration
  - _Requirements: 2.2, 2.3, 2.6, 3.1–3.4_
- [x] 6. Hook: `*.cedar` change runs policy tests; CLI simulation `bridge gate simulate`
