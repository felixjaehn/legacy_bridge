# MVP status

Checked on 2026-11-07 at commit 5bf24d4 plus the fixes of the same commit (prettier drift, stable display PBT,
`.gitignore` wording). Everything ran locally with Node 22.18, offline, against the mocks in `mocks/`. There is no
real SAP system, no GnuCOBOL and no Docker in this environment.

## Baseline

| Check               | Result                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm typecheck`    | passes                                                                                         |
| `pnpm lint`         | passes                                                                                         |
| `pnpm test`         | 69 test files, 583 passed, 3 skipped                                                           |
| `pnpm guard`        | passes                                                                                         |
| `pnpm format:check` | failed on 11 files at 5bf24d4 (docs, specs, two web files, tsconfig); fixed with `pnpm format` |

The suite needs Node 22 (`.nvmrc`). Under Node 20 about 47 tests fail because `Map.groupBy` is missing.

## Smoke outside Vitest

The smoke ran each step as a real process: `necro summon`, the mock servers, `necro web` on port 4747 and
`necro haunt` over stdio, driven by an MCP client (`@modelcontextprotocol/client` 2.x). State lived in
`NECRO_HOME=.necro/tmp/mvp-check/home`. Per target:

1. `pnpm necro summon <file> --system <id> --out .necro/tmp/mvp-check/out --mock <mock>`, then compare with
   `generated/<id>/`.
2. `NECRO_PRINCIPAL=alice NECRO_GROUPS=<id>-writers pnpm necro haunt generated/<id>`: list tools, call one read tool,
   call one write tool.
3. Approve the pending request through `POST /api/approvals/<id>/decision` on the web app: first as `alice` (the
   requester), then as `bob`.
4. Call the write tool again with `necro_approval_id`.
5. `pnpm necro verify`.

| Adapter  | Description                  | Mock                                                        | Read                                                                                                 | Write with approval                                                                                                                                         | Result            |
| -------- | ---------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| OData    | `legacy/inforecord.edmx`     | Ghost SAP (`mocks/ghost-sap/src/main.ts`, port 4711)        | `inforecord_list_pur_info_recd_prcg_cndn_validity`; creator shown as `[[PERSONID_…]]`                | `inforecord_create_pur_info_recd_prcg_cndn_validity`: pending with dry run and approval link, alice refused (403), bob approved, document number 0000100005 | works end to end  |
| RFC/BAPI | `legacy/purchasing.rfc.json` | in-process Ghost SAP RFC transport (`@necro/ghost-sap/rfc`) | `purchasing_list_info_records`; no personal fields in this result, so no placeholders                | `purchasing_create_purchase_order`: `TESTRUN` dry run shown, alice refused, bob approved, commit returned PO 4500000002                                     | works end to end  |
| SOAP     | `legacy/haunted-post.wsdl`   | Haunted Post (`mocks/haunted-post/src/main.ts`, port 4720)  | `haunted_post_list_shipments_by_customer`; recipient and address as `[[PERSON_…]]` / `[[ADDRESS_…]]` | `haunted_post_request_redelivery`: no dry run (the WSDL has none), alice refused, bob approved, confirmation RD000001                                       | works end to end  |
| Copybook | `legacy/customer.cpy`        | `mocks/cobol-batch/data/CUSTMAST.EBCDIC.DAT`                | `customer_master_get_customer`; name, address, contact and bank fields as placeholders               | none: the copybook adapter is read-only                                                                                                                     | works with limits |

`pnpm necro verify` afterwards: `Book of the Dead intact: 37 entries`, and the chain file does not contain the clear
seed creator `SEED`.

Notes on the smoke:

- Port 4710 was already taken by another Ghost SAP process on this machine. The smoke therefore started its own Ghost
  SAP on port 4711 and haunted the fresh summon `.necro/tmp/mvp-check/out/inforecord` (summoned with
  `--base-url http://localhost:4711`; its `ir.json` is identical to `generated/inforecord/ir.json`).
- Drift check: every `ir.json` is byte-identical to `generated/`. `README.md`, `mcp.json` and
  `tests/contract.test.ts` differ only in the output path and in formatting; after replacing the path and running
  prettier they are identical. The generator does not run prettier, so a re-summon into `generated/` needs
  `pnpm format` before `pnpm format:check` passes.
- In this sandbox the `tsx` CLI cannot open its IPC pipe (`listen EPERM`), so the `pnpm necro …` scripts were run
  as `node --import tsx packages/cli/src/bin.ts …`. The commands are otherwise identical.

## Per building block

| Building block              | Status            | Evidence and limits                                                                                                                                                              |
| --------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generator (`necro summon`)  | works end to end  | All four descriptions summon; output matches `generated/` (see drift note).                                                                                                      |
| Gatekeeper                  | works end to end  | Reads pass for the writer group, every write waits for a second person, self-approval refused with 403. Default deny is covered by `packages/cli/test/summon-haunt.e2e.test.ts`. |
| Book of the Dead            | works end to end  | `pnpm necro verify` reports the chain intact after the smoke. No anchors were signed during the smoke (`0 anchor(s)`).                                                           |
| PII Guard                   | works end to end  | Placeholders for personal fields in OData, SOAP and copybook results; clear seed value absent from the chain. Pseudonymisation only, not anonymisation.                          |
| Data map (`necro data map`) | works end to end  | `pnpm necro data map generated/customer-master` lists categories, sensitive and unconfirmed fields and the permitting policies.                                                  |
| Web approval screen         | works end to end  | Dev login, `/api/session`, decision API used by the smoke. The HTML pages and reveal flow are covered by Vitest only (Playwright and axe cannot be installed offline).           |
| Auditor view and console    | works with limits | Covered by `packages/web/test` and `packages/cli/test/auditability.test.ts`; not clicked through in a browser.                                                                   |
| OData adapter               | works end to end  | Against Ghost SAP only. No real SAP system.                                                                                                                                      |
| SOAP adapter                | works end to end  | Against Haunted Post only.                                                                                                                                                       |
| RFC adapter                 | works with limits | Against the in-repo mock transport only; the SAP NW RFC SDK is not available.                                                                                                    |
| Copybook adapter            | works with limits | Read-only. Data comes from the TypeScript codec sample (`mocks/cobol-batch/src/write-sample.ts`); the GnuCOBOL batch path was not run (no `cobc`).                               |

## Apps

| App             | Status            | Evidence                                                                                                                                                                                                                                 |
| --------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Price Ghost     | works with limits | `startDemo({ ports: { sap: 4712, web: 4748, mcp: 4761 } })` came up: Ghost SAP UI 200, approval screen 200, MCP endpoint 401 without a token. `pnpm demo:price-ghost` on the default ports failed here only because port 4710 was taken. |
| Payroll Phantom | gap               | Placeholder package (README, package.json, smoke test). No tools yet.                                                                                                                                                                    |
