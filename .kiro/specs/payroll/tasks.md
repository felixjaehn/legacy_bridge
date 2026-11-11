# Tasks: Payroll app

- [x] 1. Specs (this folder)
- [x] 2. Generic batch input in `packages/adapter-copybook`: exclusive lock and directory flush for appends,
      concurrent-process test; batch-input flags for the first `bridge generate` (data file, change copybook, batch
      file, stamp fields); generator and CLI tests; copybook spec and `docs/skeleton.md` updated
  - _Requirements: 2.1, 2.2_
- [x] 3. `legacy/payroll.cpy`, `legacy/payroll-change.cpy`; invented employees, `data/PAYMAST.DAT`, copybook copies
      and `cobol/PAYUPD.cbl` in `mocks/cobol-batch` with drift test
  - _Requirements: 1.1, 1.2_
- [x] 4. `mocks/payee-check` and `legacy/payee-check.wsdl`: four results, plain-English faults, tests incl. the SOAP
      adapter end to end
  - _Requirements: 1.3_
- [x] 5. `generated/payroll`, `generated/payee-check`; confirmations by carol; `bridge data map` lists bank, name and
      salary fields as sensitive
  - _Requirements: 1.4_
- [x] 6. `apps/payroll`: config, `src/checks.ts`, composite tools in `src/server.ts`, policies
  - _Requirements: 3, 4, 5_
- [x] 7. End-to-end tests through an MCP client and PBTs (no clear master value in agent output or the chain)
  - _Requirements: 3, 4, 5_
- [x] 8. `src/demo.ts`, `pnpm demo:payroll`, demo test on free ports
  - _Requirements: 6_
- [x] 9. Docs: app README, threat model, skeleton, README, KIRO_LOG
- [x] 10. Rebuild on the template: `app.json` (targets, settings, tools) and `src/rules.ts` (with the pure helpers in
      `src/checks.ts`); `src/server.ts`, `src/config.ts` and `bridge.config.json` removed; `src/index.ts` and
      `test/package.test.ts` rendered by `bridge new app --update payroll` and checked by `--check`
