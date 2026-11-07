# Tasks: Bridge IR

- [x] 1. Write failing tests: PBT roundtrip, unknown → critical, schema conversion, semantic validation
  - _Requirements: 1.4, 2.1, 2.2, 3.1–3.3, 4.3_
- [x] 2. Implement `BridgeIRSchema`, types and `effectiveClassification`
  - _Requirements: 1.1–1.3, 2.1–2.3_
- [x] 3. Implement `toZodInput`, `toToolInputSchema`, `irJsonSchema`
  - _Requirements: 3.1–3.3_
- [x] 4. Implement `validateIR` with path-prefixed problems and semantic checks
  - _Requirements: 4.2, 4.3_
- [x] 5. CLI `bridge ir validate <file>` with summary output
  - _Requirements: 4.1, 4.2_
