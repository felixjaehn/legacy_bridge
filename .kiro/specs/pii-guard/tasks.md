# Tasks: PII Guard

- [x] 1. Failing tests: detectors (IBAN/Luhn checksums, phone, e-mail, ids, cued birth dates), placeholders, PBT (b) roundtrip, PBT (c) foreign session and fresh process
  - _Requirements: 2.1–2.4, 4.1–4.2, 5.2_
- [x] 2. `packages/pii-guard`: detectors, placeholders, `PseudonymSession`, `PiiGuard`, `MemoryMappingStore`, `VaultMappingStore`, `fingerprintPii`; workspace links and lockfile importer
  - _Requirements: 1, 2, 3, 4, 6_
- [x] 3. Book of the Dead `addFilter` (before hashing, fail-closed) and the guard's `bookFilter`
  - _Requirements: 7.1_
- [x] 4. Gatekeeper: resolve after consume and before dry run, pseudonymised results/dry runs/errors, `readSensitive` = clear values, outcome `pseudonymised` / `unmaskedBy`, approval `piiSession`; `mask.ts` removed
  - _Requirements: 1.1–1.3, 5.1–5.3, 7.2, 8.1–8.2, 9.1_
- [x] 5. Runtime: `env.piiGuard`, sessions per principal, categories, known values hooks, tool description note, approval status
  - _Requirements: 3.1, 8.2_
- [x] 6. PBT (a) with mutation check, PBT (d), PBT (e), shredding with `verify`, declared-public IBAN; updated old masking tests
  - _Requirements: 1, 5, 6, 7_
- [x] 7. README with credit, threat model, KIRO_LOG
