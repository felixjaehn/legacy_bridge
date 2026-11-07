# Tasks: RFC/BAPI adapter

- [x] 1. Self-authored `legacy/purchasing.rfc.json`; failing golden IR, codec PBT, commit-gate PBT, TESTRUN and
      RETURN tests first
  - _Requirements: 1.1–1.4, 2.2, 3.1–3.4_
- [x] 2. `abap.ts`: ABAP types, codec and IR mapping; `signature.ts`: Zod schema, verb classification, tool names
  - _Requirements: 1.1–1.4, 2.2_
- [x] 3. `transport.ts` and `RfcAdapter`: sessions, RETURN handling, TESTRUN dry run with rollback, commit gate on
      `ctx.approval`, document number
  - _Requirements: 2.1, 2.3, 3.1–3.4, 4.1_
- [x] 4. Gatekeeper passes `{ correlationId, approval }` to the target only after consuming a write approval;
      runtime forwards it as `ctx.approval`
  - _Requirements: 3.2_
- [x] 5. SAP mock over RFC (`@legacy-bridge/sap-mock/rfc`) with invented BAPIs, BAPIRET2 and per-session buffering
  - _Requirements: 4.2_
- [x] 6. Register in `packages/adapters` and the generator; `bridge generate` → `generated/purchasing` with
      `transportModule` and contract samples; runtime test (pending until bob approves, document number in outcome)
  - _Requirements: 3.2, 3.3, 4.1, 4.3_
