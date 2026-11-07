# Tasks: WSDL / SOAP adapter

- [x] 1. Self-authored `legacy/parcel-tracking.wsdl`; failing golden IR, codec PBT and fault tests first
  - _Requirements: 1.1–1.8, 2.1–2.4, 3.3_
- [x] 2. `parseWsdl(text)` with namespace-aware XSD mapping, verb classification and sensitivity (`guessSensitivity`
      moved to `@legacy-bridge/ir` so all parsers share it)
  - _Requirements: 1.1–1.8_
- [x] 3. Codec (`encodeFields` / `decodeFields`) and SOAP 1.1 envelope build/parse with fault mapping
  - _Requirements: 2.1–2.4, 3.3_
- [x] 4. `SoapAdapter.invoke` / `dryRun`: constraints, own credentials via `getSecret`, endpoint override,
      document number for writes
  - _Requirements: 3.1–3.6_
- [x] 5. `mocks/parcel-tracking` (Hono) with invented shipments incl. customer 1000, faults, optional basic auth
  - _Requirements: 4.1, 4.2_
- [x] 6. Register in `packages/adapters` and the generator; `bridge generate` → `generated/parcel-tracking` with
      contract samples; runtime test (masking, approval, document number, fault outcome)
  - _Requirements: 3.5, 4.3_
