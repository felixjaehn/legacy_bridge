# Design: Auditor view

## Overview

```
chain.jsonl ──readChain (tolerant)──▶ lines ──buildCases──▶ cases (by correlationId)
     │                                   │                    │ filter (person/system/tool/policy/doc)
     └──BookOfTheDead.verify()──▶ ChainStatus (green/amber/red, brokenLine)
                                                              ▼
            /audit · /audit/case/:id · /audit/line/:n · /audit/search · export.csv · export.pdf · /api/audit/*
                                                              │ approval ids in the case
                                    ApprovalStore.get(id) ──▶ SourceResolver (app) or evidence.mail reference
```

## Components (`packages/web/src/server/`)

| File              | Purpose                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `audit.ts`        | Pure functions: tolerant chain reader, chain status, cases, filters, sources, CSV, report lines |
| `audit-pages.tsx` | hono/jsx pages: home (light, search, filters, cases), case timeline, raw chain line             |
| `pdf.ts`          | Minimal PDF 1.4 writer: A4, Helvetica (WinAnsi), wrapped text lines, byte-exact xref            |
| `app.tsx`         | Routes behind `auditor()`: session + `auditor` role, GET only                                   |

## Decisions

- **Fresh snapshot per request.** The MCP server appends from another process; the view reads the file each time
  and opens the book read-only. Chains in demos are small; paging can come later.
- **Tolerant reader.** `BookOfTheDead.entries()` throws on a broken line, which would blind the auditor exactly when
  it matters. `readChain` keeps raw text and parsed entries side by side; `verify()` stays the only judge.
- **Untrusted after the break.** Entries at or after the first broken line are shown but marked "unverified"
  (`after-break`), in HTML, CSV (`untrusted` column) and PDF.
- **Sources through a resolver.** The web package knows nothing about mails. `createApprovalApp({ sources })` takes a
  `SourceResolver(approval)`; the mail-based Price Ghost passed `mailSource(mails)`, which returned the stored mail, its
  checks and whether its SHA-256 still matched the hash in the approval evidence (removed with the direct-MCP rework). Without a resolver the reference in
  `evidence.mail` is shown without text.
- **No PDF library offline.** `renderPdf` writes objects (catalog, pages, font, info, page + content per page),
  computes byte offsets in latin1 and escapes `\`, `(`, `)`; characters outside WinAnsi become `?`. A PBT checks the
  offsets and stream lengths for arbitrary input.
- **CSV injection.** Cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading `'`; all cells are quoted.
- **Playwright + axe** specs in `packages/web/e2e/audit.spec.ts` run against `e2e/serve.ts` (seed, apply and tamper
  routes exist only there). The same flows are covered by Vitest through `app.request()`.
