# Tasks: Book of the Dead

- [x] 1. Failing tests: chain linkage, PBT tamper detection (byte change, delete, swap), open correlations
  - _Requirements: 1.1–1.4, 2.1, 2.2_
- [x] 2. `canonicalJson`, `BookOfTheDead.append` with fsync and lock, `verify`
  - _Requirements: 1.1–1.3, 3.1, 3.2_
- [x] 3. Ed25519 anchors + replacement test
  - _Requirements: 4.1–4.3_
- [x] 4. `PiiVault` with AES-256-GCM and crypto-shredding
  - _Requirements: 5.1–5.3_
- [x] 5. `redact()` with fingerprints
  - _Requirements: 6.1_
- [x] 6. CLI `necro verify` and `necro anchor`; hook runs chain tests on changes
  - _Requirements: 1.3, 4.1_
