# MVP status

> Commands and names were renamed after this check (2026-11-07, see `KIRO_LOG.md`); the recorded smoke below is
> written with the new names. The measured results did not change.

Checked on 2026-11-07, at the time of the check on the code state after review fix round 2 of the privacy core, plus
the fixes of the same step (prettier drift, stable display PBT, `.gitignore` wording). The development history was
later squashed into one commit for publishing, so this check is named by date, not by commit. Everything ran locally with Node 22.18, offline, against the mocks in `mocks/`. There is no
real SAP system, no GnuCOBOL and no Docker in this environment.

## Baseline

| Check               | Result                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm typecheck`    | passes                                                                                                       |
| `pnpm lint`         | passes                                                                                                       |
| `pnpm test`         | 69 test files, 583 passed, 3 skipped                                                                         |
| `pnpm guard`        | passes                                                                                                       |
| `pnpm format:check` | failed on 11 files at the time of the check (docs, specs, two web files, tsconfig); fixed with `pnpm format` |

The suite needs Node 22 (`.nvmrc`). Under Node 20 about 47 tests fail because `Map.groupBy` is missing.

## Smoke outside Vitest

The smoke ran each step as a real process: `bridge generate`, the mock servers, `bridge web` on port 4747 and
`bridge serve` over stdio, driven by an MCP client (`@modelcontextprotocol/client` 2.x). State lived in
`BRIDGE_HOME=.bridge/tmp/mvp-check/home`. Per target:

1. `pnpm bridge generate <file> --system <id> --out .bridge/tmp/mvp-check/out --mock <mock>`, then compare with
   `generated/<id>/`.
2. `BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=<id>-writers pnpm bridge serve generated/<id>`: list tools, call one read tool,
   call one write tool.
3. Approve the pending request through `POST /api/approvals/<id>/decision` on the web app: first as `alice` (the
   requester), then as `bob`.
4. Call the write tool again with `bridge_approval_id`.
5. `pnpm bridge verify`.

| Adapter  | Description                   | Mock                                                              | Read                                                                                                    | Write with approval                                                                                                                                            | Result            |
| -------- | ----------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| OData    | `legacy/inforecord.edmx`      | SAP mock (`mocks/sap-mock/src/main.ts`, port 4711)                | `inforecord_list_pur_info_recd_prcg_cndn_validity`; creator shown as `[[PERSONID_…]]`                   | `inforecord_create_pur_info_recd_prcg_cndn_validity`: pending with dry run and approval link, alice refused (403), bob approved, document number 0000100005    | works end to end  |
| RFC/BAPI | `legacy/purchasing.rfc.json`  | in-process SAP mock RFC transport (`@legacy-bridge/sap-mock/rfc`) | `purchasing_list_info_records`; no personal fields in this result, so no placeholders                   | `purchasing_create_purchase_order`: `TESTRUN` dry run shown, alice refused, bob approved, commit returned PO 4500000002                                        | works end to end  |
| SOAP     | `legacy/parcel-tracking.wsdl` | Parcel Tracking (`mocks/parcel-tracking/src/main.ts`, port 4720)  | `parcel_tracking_list_shipments_by_customer`; recipient and address as `[[PERSON_…]]` / `[[ADDRESS_…]]` | `parcel_tracking_request_redelivery`: no dry run (the WSDL has none), alice refused, bob approved, confirmation RD000001                                       | works end to end  |
| Copybook | `legacy/customer.cpy`         | `mocks/cobol-batch/data/CUSTMAST.EBCDIC.DAT`                      | `customer_master_get_customer`; name, address, contact and bank fields as placeholders                  | none for `customer-master` (no batch input configured); `generated/payroll` has a batch-input write (dry run, append only after approval), see the Payroll app | works with limits |

`pnpm bridge verify` afterwards: `Audit log intact: 37 entries`, and the chain file does not contain the clear
seed creator `SEED`.

Notes on the smoke:

- Port 4710 was already taken by another SAP mock process on this machine. The smoke therefore started its own SAP
  mock on port 4711 and served the freshly generated `.bridge/tmp/mvp-check/out/inforecord` (generated with
  `--base-url http://localhost:4711`; its `ir.json` is identical to `generated/inforecord/ir.json`).
- Drift check: every `ir.json` is byte-identical to `generated/`. `README.md`, `mcp.json` and
  `tests/contract.test.ts` differ only in the output path and in formatting; after replacing the path and running
  prettier they are identical. The generator does not run prettier, so a regenerate into `generated/` needs
  `pnpm format` before `pnpm format:check` passes.
- In this sandbox the `tsx` CLI cannot open its IPC pipe (`listen EPERM`), so the `pnpm bridge …` scripts were run
  as `node --import tsx packages/cli/src/bin.ts …`. The commands are otherwise identical.

## Per building block

| Building block                | Status            | Evidence and limits                                                                                                                                                                                                                      |
| ----------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generator (`bridge generate`) | works end to end  | All four descriptions generate; output matches `generated/` (see drift note).                                                                                                                                                            |
| Gatekeeper                    | works end to end  | Reads pass for the writer group, every write waits for a second person, self-approval refused with 403. Default deny is covered by `packages/cli/test/generate-serve.e2e.test.ts`.                                                       |
| Audit log                     | works end to end  | `pnpm bridge verify` reports the chain intact after the smoke. No anchors were signed during the smoke (`0 anchor(s)`).                                                                                                                  |
| PII Guard                     | works end to end  | Placeholders for personal fields in OData, SOAP and copybook results; clear seed value absent from the chain. Pseudonymisation only, not anonymisation.                                                                                  |
| Data map (`bridge data map`)  | works end to end  | `pnpm bridge data map generated/customer-master` lists categories, sensitive and unconfirmed fields and the permitting policies.                                                                                                         |
| Web approval screen           | works end to end  | Dev login, `/api/session`, decision API used by the smoke. The HTML pages and reveal flow are covered by Vitest only (Playwright and axe cannot be installed offline).                                                                   |
| Auditor view and console      | works with limits | Covered by `packages/web/test` and `packages/cli/test/auditability.test.ts`; not clicked through in a browser.                                                                                                                           |
| OData adapter                 | works end to end  | Against the SAP mock only. No real SAP system.                                                                                                                                                                                           |
| SOAP adapter                  | works end to end  | Against the Parcel Tracking mock only.                                                                                                                                                                                                   |
| RFC adapter                   | works with limits | Against the in-repo mock transport only; the SAP NW RFC SDK is not available.                                                                                                                                                            |
| Copybook adapter              | works with limits | Master files read-only; changes as batch-input records (dry run, approval, locked atomic append). Data comes from the TypeScript codec sample (`mocks/cobol-batch/src/write-sample.ts`); the GnuCOBOL programs were not run (no `cobc`). |

## Apps

| App             | Status            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Procurement app | works with limits | `startDemo({ ports: { sap: 4712, web: 4748, mcp: 4761 } })` came up: SAP mock UI 200, approval screen 200, MCP endpoint 401 without a token. `pnpm demo:procurement` on the default ports failed here only because port 4710 was taken.                                                                                                                                                                                                                   |
| Payroll app     | works with limits | `apps/payroll`: find, bank change with verification of payee, salary changes for several employees as one approval, apply as batch-input records; 28 tests (e2e through an MCP client, PBTs: no clear name, IBAN or salary in agent output or the chain, foreign placeholders blocked, audited reveal); `startDemo` on free ports in `demo.test.ts`. Limits in [apps/payroll/README.md](../apps/payroll/README.md#limits); the GnuCOBOL batch is not run. |

## Demo video

The storyboard is [docs/demo/storyboard.md](demo/storyboard.md) (2:55, scenes 0 to 8), with a
[recording checklist](demo/recording-checklist.md). It now follows demo mode (`/demo`), which
`pnpm demo:walkthrough` checks end to end. The table below lists the scenes of the earlier, live cut with an MCP
client; they are kept as optional live scenes in the recording checklist.

| Shown in the video                                                                                | Status                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Procurement price change waiting for approval (scene 1)                                           | runs in `pnpm demo:stack`                                                                                                                                                   |
| Payroll placeholders, masked IBAN, audited reveal for bob, refused for alice (scene 2)            | runs in `pnpm demo:stack`                                                                                                                                                   |
| Salary change for three employees, self-approval refused, bob approves, document number (scene 3) | runs in `pnpm demo:stack`                                                                                                                                                   |
| Auditor view, tampered copy, `bridge verify` names the first broken entry (scene 4)               | runs; the reproduce commands were run against a stack with free ports (`BROKEN at entry 2 (line 2)`)                                                                        |
| Build flow from upload to first audited call with time-to-MCP (scene 5)                           | runs in the console of `pnpm demo:stack`                                                                                                                                    |
| "We host it for you" (scene 6)                                                                    | **roadmap only**: no hosted service, no public endpoint, everything runs on 127.0.0.1 ([hosted-console.md](hosted-console.md#hosted-service-roadmap)); the end card says so |
| Screenshots `docs/demo/screens/01-...png` to `34-...png`                                          | **not committed yet**: headless Chrome aborts in the build sandbox; `pnpm demo:screens` creates them locally                                                                |
