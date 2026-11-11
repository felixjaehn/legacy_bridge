# Tasks: Procurement app (direct MCP)

- [x] 1. SAP mock: second purchasing organization and plants, quantity scale table and entity set, deep insert in
      the mock, `legacy/inforecord.edmx` scale entity; tests `mocks/sap-mock/test/scales.test.ts`
  - _Requirements: 1.1, 1.2_
- [x] 2. SAP mock RFC: plant/organization check, validity on the document date, scale price, BAPIRET2 in TESTRUN and
      real run; `legacy/purchasing.rfc.json` item fields; regenerate `generated/inforecord` and `generated/purchasing`;
      tests `mocks/sap-mock/test/rfc.test.ts`
  - _Requirements: 1.3_
- [x] 3. Failing tests and PBTs for `pricing.ts` and `checks.ts` (scale selection, monotonicity, per-unit invariance)
  - _Requirements: 2, 3.3_
- [x] 4. Remove the mail path (mime, mails, audit resolver, samples, supplier master, mail tools and tests)
  - _Requirements: Changes from the mail-based version_
- [x] 5. Tools in `server.ts`: compare, propose/apply validity, propose/commit purchase order, read purchase order;
      end-to-end tests through an MCP client (`test/procurement.test.ts`)
  - _Requirements: 2–5_
- [x] 6. Policies `policies/procurement.cedar` (buyers, readers, default deny)
  - _Requirements: 5.1_
- [x] 7. Demo with SAP mock OData + RFC, configurable ports, example prompts; demo test on free ports
  - _Requirements: 6_
- [x] 8. Docs: app README, threat model, skeleton, KIRO_LOG
- [x] 9. Rebuild on the template: `app.json` (targets, settings, tools as steps, checks and actions) and
      `src/rules.ts`; `src/server.ts`, `src/config.ts` and `bridge.config.json` removed; `src/index.ts` and
      `test/package.test.ts` rendered by `bridge new app --update procurement`; the end-to-end tests unchanged
  - _Requirements: 2–6_
