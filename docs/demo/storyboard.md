# Demo video storyboard

**Story:** German companies find AI scary. Nobody understands what it does with their data. Legacy Bridge makes
their old systems usable for AI agents again, with the data protection they insist on.

**Target length: about 3 minutes.** Assumption: Devpost videos are usually limited to about 3 minutes, and judges
are not required to watch beyond that. The scene timings below add up to 3:00. Language: English. The German word
**DATENSCHUTZ** (German for data protection, said in capitals) is the one running gag; it always appears with its
English explanation the first time.

**Screenshots appear only after you run `pnpm demo:screens` locally, before you record.** The script starts the whole demo stack, walks
these scenes in headless Google Chrome and writes `docs/demo/screens/01-fear-sap-mock-ui.png` to
`docs/demo/screens/34-narrow-audit-home.png` plus `docs/demo/screens/report.md`. They are not committed yet: in the
build sandbox headless Chrome aborted before it opened (SIGABRT), so the scene code in `scripts/demo-screens.ts` has
not run end to end yet. Read `report.md` after the first local run and fix any scene it lists with a failed request
or a console error before recording. Set `CHROME_PATH` if Chrome is not at
`/Applications/Google Chrome.app`. If bob gets no reveal button in scene 2, every file after
`07-datenschutz-approval-masked-iban.png` is numbered one lower. Every scene therefore also names the page URL and
the user to sign in as, so you can record from the live app. Recording tips and a fallback shot list:
[recording-checklist.md](recording-checklist.md).

All names, IBANs, salaries, prices and suppliers are invented test data.

## Skeleton Crew: one skeleton, two apps

The video has to make the Skeleton Crew criterion visible: **one skeleton** (generator, Gatekeeper, PII Guard,
Audit log, approval screen, auditor view), **two distinct apps** built only on its public package APIs, and the
**generic console** that turns any description into a hosted endpoint.

| Part            | Legacy interface                                                    | Shown in scenes |
| --------------- | ------------------------------------------------------------------- | --------------- |
| Procurement app | SAP OData `$metadata` and RFC/BAPI signatures, against the SAP mock | 1               |
| Payroll app     | COBOL copybook (batch input) and SOAP verification of payee         | 1, 2, 3, 4      |
| Console         | Any description; the demo uploads `legacy/inforecord.edmx`          | 5, 6            |

## Before you record

```sh
pnpm install
pnpm demo:stack            # or DEMO_PORTS=0 pnpm demo:stack for free ports; then use the printed URLs
```

`pnpm demo:stack` starts everything on 127.0.0.1 in one process with a fresh state folder under `.bridge/tmp/`
(set `BRIDGE_HOME` to choose it). It prints every URL, a bearer token for alice for each app MCP server (shown once)
and the state folder (`State in ...`). Stop it with Ctrl+C. Default URLs:

| Surface                       | URL                                                        |
| ----------------------------- | ---------------------------------------------------------- |
| SAP mock, retro UI            | http://localhost:4710/ui                                   |
| Procurement approval screen   | http://localhost:4747/approvals                            |
| Procurement auditor view      | http://localhost:4747/audit                                |
| Procurement MCP               | http://localhost:4760/mcp                                  |
| Payee Check mock (WSDL)       | http://localhost:4730/payee-check/VerificationService?wsdl |
| Payroll approval screen       | http://localhost:4748/approvals                            |
| Payroll auditor view          | http://localhost:4748/audit                                |
| Payroll MCP                   | http://localhost:4761/mcp                                  |
| Console: projects, build flow | http://localhost:4749/projects                             |

Dev-login users (sign in by name, no password): **alice** requester (her tokens: group `procurement-buyers` and
`payroll-clerks`), **bob** and **carol** approvers, **erin** auditor. Kiro MCP configuration:
[recording-checklist.md](recording-checklist.md#kiro-mcp-configuration).

In the commands below, `STATE` is the folder printed after `State in`:

```sh
STATE="<folder printed by pnpm demo:stack after 'State in'>"
```

## Scene 0: cold open (0:00 to 0:10)

| Element    | Content                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | Black title card, white text, two lines appearing one after the other. Fade into the SAP mock retro UI (`01-fear-sap-mock-ui.png`). |
| Action     | None. Slow fade.                                                                                                                    |
| Voice-over | "German companies find AI scary. Nobody understands what it does with their data. And most of that data lives in old systems."      |
| Caption    | "German companies find AI scary." then "Nobody understands what it does with their data."                                           |

**Reproduce:** title card in your video editor. Live page: http://localhost:4710/ui, no sign-in.

Optional opening shot: the public landing page at http://localhost:4749/ in a signed-out browser profile (dark hero
"Any legacy interface. One command. Every call on the record." with a product preview). It is not part of
`demo:screens`, so record it live. The screens are described in [docs/ui-redesign.md](../ui-redesign.md).

## Scene 1: fear (0:10 to 0:35)

| Element    | Content                                                                                                                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | The SAP mock UI (`01-fear-sap-mock-ui.png`), the fixed-length records of the COBOL payroll master (`02-fear-copybook-master.png`), the agent's price change request in Kiro (`03-fear-agent-request.png`), the resulting approval request on the Procurement approval screen as bob (`04-fear-procurement-approval.png`). |
| Action     | Show `$STATE/payroll/PAYMAST.DAT` in an editor. In Kiro, send the price prompt below to `bridge-procurement`. Open the approval link from the answer, signed in as bob.                                                                                                                                                   |
| Voice-over | "Here is an agent with two jobs. Change a purchasing price in SAP. Change bank details and salaries in a COBOL payroll file. Without guard rails, this is exactly what people are afraid of."                                                                                                                             |
| Caption    | "An agent wants to write to SAP and to a COBOL payroll file."                                                                                                                                                                                                                                                             |

**Reproduce**

- SAP mock: http://localhost:4710/ui (no sign-in). Payroll master: `$STATE/payroll/PAYMAST.DAT` (a copy; the
  committed file is never changed).
- Kiro prompt (server `bridge-procurement`): "Propose 12.90 EUR per 100 PC for info record 5300000123 in org 1010 /
  plant 1010 from 2026-12-01." The agent calls `procurement_propose_validity` and gets an approval link.
- Open the link on http://localhost:4747 signed in as **bob**. Do not approve yet; the scene only shows that the
  write is waiting.

## Scene 2: DATENSCHUTZ (0:35 to 1:05)

| Element    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | What the model sees: the employee search result with `[[PERSON_...]]`, `[[IBAN_...]]` and `[[SALARY_...]]` placeholders (`05-datenschutz-mcp-result-placeholders.png`). The bank change proposal with verification of payee MATCH and the approval link (`06-datenschutz-mcp-proposal.png`). The approval screen as bob with the IBAN masked (`07-datenschutz-approval-masked-iban.png`), then revealed by bob (`08-datenschutz-reveal-allowed-bob.png`). The same request as alice, no reveal button (`09-datenschutz-approval-as-alice.png`), and her refused reveal (`10-datenschutz-reveal-refused-alice.png`, HTTP 403). |
| Action     | Send the two payroll prompts below. Open the approval link as bob, click the reveal button next to the new IBAN. Open the same link as alice in a second browser profile.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Voice-over | "In Germany we have a word for this. DATENSCHUTZ. You say it in capitals. Legacy Bridge takes it literally. The model never sees a name, an IBAN or a salary from the system. It sees placeholders, bound to this one session. The approver sees a masked IBAN. Bob may reveal it, because a policy allows it, and the reveal is recorded. Alice may not. Her attempt is recorded too."                                                                                                                                                                                                                                       |
| Caption    | First: "DATENSCHUTZ (German for data protection, said in capitals)". Then: "The model sees placeholders, not people." and "Reveal only with permission. Every reveal is recorded."                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Reproduce**

- Kiro prompt (server `bridge-payroll`): "Find Jane Example in the payroll master." The agent calls
  `payroll_find_employee`.
- Kiro prompt: "Jane Example has a new account: IBAN XX41TBNK000020000001, BIC TBNKXXP1XXX, from 2026-12-01. Propose
  the change." The agent calls `payroll_propose_bank_change`: verification of payee MATCH, dry run of the change
  record, one approval link.
- Open the link on http://localhost:4748 as **bob** and click the reveal button next to the IBAN (Cedar
  `revealSensitive` for approvers, rate limited, recorded as `pii-revealed`).
- Open the same link as **alice** in a second browser profile: no reveal button. `demo:screens` also posts a reveal
  for her by hand and gets 403, recorded as `pii-reveal-denied`.
- Say only what is true: the IBAN the user types into the chat is visible to the model in that chat. The app never
  echoes it back and stores only placeholders or keyed fingerprints.

## Scene 3: control (1:05 to 1:35)

| Element    | Content                                                                                                                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | The salary change approval with one row per employee, values masked. Alice's own approval refused (`11-control-self-approval-refused.png`, HTTP 403). Bob approves (`12-control-approved-by-bob.png`). The agent applies it and the document number comes back (`13-control-document-number.png`). |
| Action     | Send the salary prompt. Open the link as alice: there is no Approve button, the screen says a different person must decide, and an approve request she sends anyway is refused. Open it as bob, click Approve. Ask the agent to apply the change.                                                  |
| Voice-over | "Now the agent proposes a raise for three employees. One request, one approval, one row per person. Alice asked for it, so alice cannot approve it. Bob can. Only then does the agent write the change records. A document number comes back for the audit trail."                                 |
| Caption    | "No write without a second person." Stamp on the salary rows: "DATENSCHUTZ: salaries masked".                                                                                                                                                                                                      |

**Reproduce**

- Kiro prompt (server `bridge-payroll`): "Annual review: raise the salaries of everyone in cost center CC2000 and of
  Jane Example by 3 % from 2027-01-01." The agent calls `payroll_propose_salary_changes`: three employees (two
  active in CC2000 plus Jane Example), one approval request, within the limits, so one approver is enough.
- Open the link on http://localhost:4748 as **alice**, click Approve: 403, a requester cannot approve her own
  request. Then as **bob**, click Approve.
- Kiro prompt: "Apply the approved salary change." The agent calls `payroll_apply_change`; the answer carries a
  document number `PAYCHG-<timestamp>/<first>-<last>`, and the records are appended to `$STATE/payroll/PAYCHG.DAT`.
- Optional, if time allows: the same prompt with 12 % for one employee needs two different approvers (bob, then
  carol).
- The screenshots 11 to 13 show the same control on the bank change from scene 2 (`demo:screens` approves that
  one). Use them as the fallback for this scene.

## Scene 4: traceability (1:35 to 2:00)

| Element    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | The auditor view as erin: the chain integrity card printing "Chain intact", the KPI cards and the case list with a status badge per case (`14-traceability-audit-home.png`); one case as a timeline of intent, policy decision, approval and outcome, each step linked to its chain line (`15-traceability-audit-case.png`). A terminal: one line of a copy of the chain is changed. The auditor view of the copy, with an alert at the top naming the first broken line (`16-traceability-tampered-copy-audit.png`, `17-traceability-tampered-line.png`) and `bridge verify` naming the first broken entry (`18-traceability-bridge-verify.png`). |
| Action     | Sign in as erin, open a case. Run the commands below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Voice-over | "Every call leaves two entries: what the agent intended, and what happened. They form a hash chain. Change one line, and bridge verify names the first broken entry. Personal data is not in the chain at all."                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Caption    | "Change one line. The chain names it." Stamp: "DATENSCHUTZ: no personal data in the chain".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

**Reproduce**

- http://localhost:4748/audit as **erin**, then click a case.
- Terminal, from the repository root (run after scenes 2 and 3, so the chain has entries):

```sh
BRIDGE_HOME="$STATE/payroll" node --import tsx packages/cli/src/bin.ts verify
# ✔ Audit log intact: ... entries

COPY="$STATE/payroll-tampered-copy"
cp -R "$STATE/payroll" "$COPY"
find "$COPY/audit-log" -name '*.lock' -delete
node -e 'const fs=require("fs"),f=process.argv[1],l=fs.readFileSync(f,"utf8").split("\n"),i=l.findIndex((x,n)=>n>0&&x.includes("\"principal\":\"alice\""));l[i]=l[i].replace("\"principal\":\"alice\"","\"principal\":\"mallory\"");fs.writeFileSync(f,l.join("\n"));console.log("changed line "+(i+1))' "$COPY/audit-log/chain.jsonl"
BRIDGE_HOME="$COPY" node --import tsx packages/cli/src/bin.ts verify
# ✖ Audit log BROKEN at entry 2 (line 2): hash does not match entry content (modified)
```

- The tamper command replaces the first `"principal":"alice"` after line 1 with `mallory`, the same change
  `demo:screens` makes. The entry number depends on the calls you made; in our run it was entry 2.
- Auditor view of the copy, then open http://localhost:4750/audit as **erin**. Only ever tamper with the copy.

```sh
BRIDGE_APPROVAL_URL=http://localhost:4750 BRIDGE_HOME="$COPY" node --import tsx packages/cli/src/bin.ts web
```

## Scene 5: old systems, new life: the build flow (2:00 to 2:40)

This is the startup scene: how a guarded MCP server is built from an interface description, as one visual flow.

| Element    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| On screen  | The console upload form as bob (`19-hosted-upload-form.png`). The build flow at `/projects/inforecord/flow?from=upload`: eight stage cards appear one after another, 300 ms each (`20-flow-animating-1.png` to `23-flow-animating-4.png`): interface description, parsed into Bridge IR, operations classified, data understood, guarded by policy, MCP tools generated, hosted endpoint, first audited call. A fresh upload shows 5 of 8 done. The Host page: endpoint started (`24-hosted-endpoint-started.png`), alice's token issued, blurred (`25-hosted-token-issued.png`). The flow waiting for the first call (`26-flow-waiting-for-first-call.png`), the first call's result in Kiro (`27-hosted-first-call-result.png`), card 8 turning done with the time-to-MCP value (`28-flow-first-call-done.png`). |
| Action     | Upload, watch the cards. Confirm fields on the Overview. Start the endpoint. Issue alice's token. Make the first MCP call. Switch back to the build flow and wait up to 3 seconds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Voice-over | "Old systems, new life. This is what we offer. Bob drops in the OData description of a purchasing service. Watch it become a guarded MCP server. Parsed. Classified. Data understood. Guarded by policy. Tools generated. Bob starts the hosted endpoint. Alice gets her own token. Her first call lands in the Audit log, and the stopwatch stops. Time to MCP: a few minutes."                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Caption    | "From interface description to a guarded MCP endpoint." On the data card: "DATENSCHUTZ built in". At the end: "time-to-MCP: from upload to the first audited call".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Reproduce** (two browser profiles: bob and alice)

1. http://localhost:4749/projects/new as **bob**. File `legacy/inforecord.edmx`, project id `inforecord`, target
   base URL `http://localhost:4710`, service path `/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV`. Click **Upload and
   generate**. The console redirects to http://localhost:4749/projects/inforecord/flow?from=upload and the cards
   animate (not with reduced motion). The time-to-MCP stopwatch starts at the upload.
2. Card 4 "Data understood" says it needs a human. Open the Overview, http://localhost:4749/projects/inforecord, and
   click **Confirm** on the fields waiting for a person. Each confirmation is recorded ("agent proposed X, human set
   Y"). Skip this if time is short; the card then stays at "needs a human" and the flow ends at 7 of 8.
3. http://localhost:4749/projects/inforecord/host as **bob**: click **Start endpoint** (`/mcp/inforecord`).
4. The same page as **alice** (second profile): click **Issue token**, copy it into `BRIDGE_TOKEN_INFORECORD` (see
   the [Kiro MCP configuration](recording-checklist.md#kiro-mcp-configuration)). Blur the token in the edit.
5. Kiro prompt (server `bridge-inforecord`): "List three current price conditions." The agent calls
   `inforecord_list_pur_info_recd_prcg_cndn_validity`.
6. Back in bob's tab on http://localhost:4749/projects/inforecord/flow: the page polls every 3 seconds and card 8
   turns done, showing `time-to-MCP: <n> s from upload to the first audited call.`

## Scene 6: the pitch and end card (2:40 to 3:00)

| Element    | Content                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | The console project list with "n of 8 stages done" (`29-hosted-projects.png`), then a sober end card: white background, plain type, no logos.                          |
| Action     | None.                                                                                                                                                                  |
| Voice-over | "Open source skeleton. Two apps on it: Procurement and Payroll. We host it for you so your old interfaces become safe tools for any MCP client. DATENSCHUTZ included." |
| Caption    | "Open source skeleton. Two apps: Procurement and Payroll. One console for any legacy interface." Then the end card.                                                    |

**End card text**

```
Legacy Bridge
Any legacy interface. One command. Every call on the record.

Open source: <repository URL>      License: Apache-2.0
Hosted service: planned. Today everything runs locally on 127.0.0.1.
Not affiliated with SAP SE.
```

- No SAP logos or other third-party logos. Write "for SAP systems" if a system needs naming.
- The hosted service is a roadmap item ([docs/hosted-console.md](../hosted-console.md#hosted-service-roadmap)).
  The voice-over states the offer; the end card says that nothing is deployed yet.
- **Reproduce:** http://localhost:4749/projects as **bob**.

## Timing summary

| Scene | Time         | Length | Main surface                                 |
| ----- | ------------ | ------ | -------------------------------------------- |
| 0     | 0:00 to 0:10 | 10 s   | Title card, SAP mock UI                      |
| 1     | 0:10 to 0:35 | 25 s   | SAP mock, payroll master, Kiro, approval     |
| 2     | 0:35 to 1:05 | 30 s   | Kiro, Payroll approval screen (bob, alice)   |
| 3     | 1:05 to 1:35 | 30 s   | Kiro, Payroll approval screen (alice, bob)   |
| 4     | 1:35 to 2:00 | 25 s   | Auditor view (erin), terminal                |
| 5     | 2:00 to 2:40 | 40 s   | Console: upload, build flow, Host page, Kiro |
| 6     | 2:40 to 3:00 | 20 s   | Console project list, end card               |
