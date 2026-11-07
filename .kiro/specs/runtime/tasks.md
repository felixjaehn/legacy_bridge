# Tasks: MCP runtime

- [x] 1. Failing tests: tool listing, read/write/blocked flows, both approval paths, architecture test, HTTP auth
  - _Requirements: 1.1–1.5, 2.1, 2.2, 3.1–3.4, 4.2_
- [x] 2. Adapter interface + echo adapter
- [x] 3. `createBridgeServerFactory` with Gatekeeper wiring and helper tools
  - _Requirements: 1.1–1.5, 2.1, 2.2, 3.4_
- [x] 4. URL elicitation with HMAC request state; text fallback
  - _Requirements: 3.1–3.3_
- [x] 5. `TokenRegistry`, HTTP fetch handler with host/origin/audience checks
  - _Requirements: 4.1–4.3_
- [x] 6. `bridge serve` (stdio + `--http`), `bridge token issue`
- [x] 7. Result masking (`readSensitive`), rate limiter, `getSecret` + secret scrubbing, threat tests + PBT
  - _Requirements: 5.1–5.4_
