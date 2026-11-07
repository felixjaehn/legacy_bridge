# Tasks: Auditor view

- [x] 1. Failing tests: access (auditor only, read-only), timeline kinds, filters, reverse search, CSV rows, PDF
      header and xref, tampering turns the light red and links to the broken line
  - _Requirements: 1–5_
- [x] 2. PBT: PDF writer offsets and stream lengths for arbitrary text and page counts
  - _Requirements: 5.3_
- [x] 3. `audit.ts` (tolerant reader, chain status, cases, filters, sources, CSV, report lines) and `pdf.ts`
  - _Requirements: 2–5_
- [x] 4. `audit-pages.tsx` and routes in `app.tsx`; `auditor` role and demo user `erin`
  - _Requirements: 1, 2, 3, 6_
- [x] 5. The Procurement app's `mailSource(mails)` resolver, wired into the demo and the test setup; end-to-end test
      document number → case → mail
  - _Requirements: 4_
- [x] 6. Playwright + axe spec `packages/web/e2e/audit.spec.ts`; threat model entry
  - _Requirements: 3, 6_
