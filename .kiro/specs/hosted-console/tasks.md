# Tasks: Hosted console

- [x] 1. Failing tests: `packages/runtime/test/host.test.ts` (start, token per audience, stop, unknown project,
      host/origin, events fail-closed), `packages/web/test/console.test.ts` (upload validation, generate, review,
      confirmations, host, end-to-end MCP call with the issued token, CSRF/origin on every POST, a11y)
  - _Requirements: 2, 3, 4, 5, 6, 7_
- [x] 2. `prepareTarget`, `HostRegistry`, `issueProjectToken`, `projectAudience` in `packages/runtime/src/host.ts`;
      `prepareServe` delegates to `prepareTarget`
  - _Requirements: 4.1–4.6, 5.1_
- [x] 3. `upload.ts` (`validateUpload`, `validateTargetSettings`), assistant uses it; shared assistant components
      exported
  - _Requirements: 2.1–2.4_
- [x] 4. `projects.ts` (project folders, staging, generate with upload event) and `console.tsx` (pages and routes),
      `/mcp/:id` route before the web middleware, `ApprovalPage` with a base path for project approvals
  - _Requirements: 1, 2.5, 2.6, 3, 5.2, 5.3, 6_
- [x] 5. `bridge web --console <root>` (127.0.0.1 only)
  - _Requirements: 7.2_
- [x] 6. Docs: `docs/hosted-console.md`, README section, threat model rows, KIRO_LOG row
  - _Requirements: all_
- [x] 7. Build flow view: failing tests first (`packages/web/test/flow.test.ts` statuses and polling answer,
      `console.test.ts` redirect, eight stages from real state before confirmations, after start, after the first
      audited call, `flow.json` session and no personal values, 404, accessibility), then `flow.ts`, `FlowPage`,
      routes `/projects/:id/flow` and `/projects/:id/flow.json`, `/assets/flow.js`, progress column on `/projects`,
      docs
  - _Requirements: 8_
