# Tasks: COBOL copybook adapter

- [x] 1. Self-authored `legacy/customer.cpy` and a free-format REDEFINES/OCCURS fixture; failing golden IR/layout,
      codec PBT and error tests first
  - _Requirements: 1.1–1.6, 2.1–2.5_
- [x] 2. cp037 table and strict ASCII (`charset.ts`), PICTURE parser (`picture.ts`)
  - _Requirements: 1.1, 2.2, 2.3_
- [x] 3. `parseCopybook(text)`: source format, entries, layout (offsets, sizes, REDEFINES, OCCURS), IR fields with
      sensitivity inheritance, list/get operations
  - _Requirements: 1.1–1.6_
- [x] 4. Record codec (`encodeRecord` / `decodeRecord`) on `bigint`, REDEFINES views, plain-English errors
  - _Requirements: 2.1–2.5_
- [x] 5. `CopybookFileAdapter`: data file, encoding, separators, offset paging, get by key
  - _Requirements: 3.1–3.5_
- [x] 6. `mocks/cobol-batch`: invented customers incl. 1000, codec-built sample files, rendered `CUSTMAST.cbl`,
      Dockerfile and regenerate script (Docker path not run here: no daemon), drift test
  - _Requirements: 4.1, 4.2_
- [x] 7. Register in `packages/adapters` and the generator; contract template accepts `{ adapter }` mocks;
      `bridge generate` → `generated/customer-master`; runtime test (masking of bank and contact data, default deny)
  - _Requirements: 3.5, 4.3_
- [x] 8. Batch input: change-record copybook → append operations (critical until confirmed), dry run with preview,
      append only with a consumed approval, stamps, document number; PBT roundtrip and append-never-corrupts
  - _Requirements: 5.1–5.5_
- [x] 9. Exclusive lock and directory flush for appends (concurrent-process test); `bridge generate` with
      `--data-file`, `--batch-input`, `--batch-file` and plain-English errors for missing or unappliable settings
  - _Requirements: 5.4, 5.6_
