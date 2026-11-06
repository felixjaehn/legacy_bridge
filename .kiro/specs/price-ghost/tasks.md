# Tasks: Price Ghost

- [x] 1. Failing tests for the MIME parser (headers, encoded words, multipart, QP, base64, charsets) and PBT roundtrips
  - _Requirements: 1.1, 1.2_
- [x] 2. Failing tests for sender checks (trusted Authentication-Results, lookalike domain), quotes, dates, deviation
  - _Requirements: 1.3, 1.4, 3.2–3.6_
- [x] 3. `createOperationRunner` + `clientOf` exports in `packages/runtime` (architecture test stays green)
  - _Requirements: 4.2_
- [x] 4. `apps/price-ghost`: config, Cedar policies, supplier master, mail store, MCP tools
  - _Requirements: 1–4_
- [x] 5. Sample mails: legit, injection, spoofed domain (invented data)
  - _Requirements: 1, 2_
- [x] 6. End-to-end test (mail → proposal → bob → posted, verify ok), injection test with an obedient agent, PBT over
      mail bodies and tool sequences, spoofed/quote/date/currency/threshold tests
  - _Requirements: 2–4_
- [x] 7. Approval screen: traffic-light checks and highlighted quotes
  - _Requirements: 2.2, 4.1_
- [x] 8. Demo script (`pnpm demo:price-ghost`) + test over real HTTP on free ports; README; threat model
  - _Requirements: 5.1_
