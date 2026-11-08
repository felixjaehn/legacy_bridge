---
inclusion: fileMatch
fileMatchPattern: ['packages/adapter-*/**', 'mocks/sap-mock/**', 'apps/procurement/**', 'legacy/**']
---

# SAP-specific rules

- **Commit only after approval.** `BAPI_TRANSACTION_COMMIT` (RFC) or an OData write is only sent when the approval
  entry exists in the audit log. An automatic approval by a Cedar `autoApprove` policy counts only when the intent
  entry names that policy and the outcome entry records the passed TESTRUN. A tool without a TESTRUN is never
  auto-approved. Call the dry-run / `TESTRUN` variant first and show its result to the approver.
- **Price conditions:** the validity end of an existing price condition cannot be changed via the
  `API_INFORECORD_PROCESS_SRV` API. Legacy Bridge creates a _new validity_ instead of overwriting – price history
  stays intact.
- **CSRF:** OData writes fetch `x-csrf-token` with `GET` + `x-csrf-token: fetch` first, then send it with the write.
- **Sandbox limits:** the public SAP sandbox is read-only and services move. Keep service paths in configuration and
  keep recorded responses as a fallback (label them as recordings in the video).
- **Original artefacts:** never commit SAP-original `$metadata`, docs or the NW RFC SDK. Use
  `scripts/fetch-sap-metadata.ts` with your own API key; output goes to `legacy/sap-original/` (gitignored).
- **Principal propagation** is preferred; otherwise a technical user restricted via `S_RFC` to allowed modules.
- **Document numbers** returned by SAP are stored in the outcome entry so auditors can go from CDHDR/CDPOS back to the
  agent request.
- **Tool naming:** `<system>_<verb>_<object>` in snake_case, e.g. `inforecord_read_price_condition`,
  `inforecord_create_price_validity`. The Interface Analyst proposes readable names; a human confirms.
