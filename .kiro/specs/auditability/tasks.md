# Tasks: Auditability suite

- [x] 1. Harness: temp `NECRO_HOME`, invented ledger IR and adapter, traced Book of the Dead with injectable failures,
      `assertAudited`
  - _Requirements: 1.1, 2.1, 2.2, 3.1_
- [x] 2. Call path cases A1–A5 (MCP in memory, MCP HTTP with audience token, runner, known-values failure, write
      approve/reject/self-approval/replay, kill switch, rate limit, adapter error, unknown and foreign placeholder,
      reveal allowed/denied/fail-closed, classification and field confirmations with fail-closed)
  - _Requirements: 1.1–1.3, 1.5, 3.2, 4.3, 5.1–5.3, 6.1–6.3_
- [x] 3. Failing tests first: blocked result without audit id, approval request failure leaving an open intent,
      refused commit not linked to its approval; then fixes in `runtime/src/server.ts` and `gatekeeper/src/gatekeeper.ts`
  - _Requirements: 1.3, 1.4, 1.5_
- [x] 4. Fail-closed PBT over random call sequences with random book failures, plus mutation check (A6)
  - _Requirements: 4.1–4.4_
- [x] 5. Tamper PBT on a real chain with exact first broken line, anchor replacement (A7)
  - _Requirements: 7.1, 7.2_
- [x] 6. Field completeness over a mixed session (A8)
  - _Requirements: 2.1, 2.2, 3.1_
- [x] 7. `docs/auditability.md` (rule -> test), link from `docs/skeleton.md`, threat model rows, KIRO_LOG row
