# Demo video storyboard

**Target length: 2:55 (under 3:00).** Devpost videos are usually limited to about 3 minutes, and judges are not
required to watch beyond that. Language: English. All names, IBANs, salaries, prices and suppliers are invented
test data.

**Story:** Companies want AI agents on their old systems, but nobody trusts an agent with SAP purchasing or a COBOL
payroll file. Legacy Bridge is a template that turns any legacy interface description into a guarded, audited MCP
server, and two very different apps are built on it. The German word **DATENSCHUTZ** (German for data protection,
said in capitals) appears once, with its English explanation, as the one running gag.

**The video follows demo mode** (`/demo`): no sign-up, no MCP client, everything through the real generator,
Gatekeeper, PII Guard and Audit log against in-process mocks. `pnpm demo:walkthrough` walks exactly these clicks
without a browser and checks every page, link and asset on the way; run it before recording (see
[recording-checklist.md](recording-checklist.md#before-you-record)).

## Setup

```sh
pnpm install
pnpm bridge web --port 4747      # or: node --import tsx packages/cli/src/bin.ts web --port 4747
```

Open <http://localhost:4747/> in a signed-out browser window at 1440x900. Have a terminal and Kiro (or an editor)
with the repository open for scenes 6 and 7.

What the walkthrough saw on these pages (2026-11-11), so you know what to expect on screen:

| Example    | Generate                                    | Guarded call ends with                                                |
| ---------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Pay data   | 4 MCP tools in 2 servers: 3 read, 1 write   | `Committed · document PAYCHG-<timestamp>/000001-000001`, chain intact |
| Purchasing | 13 MCP tools in 2 servers: 11 read, 2 write | `Committed · document 4500000002`, chain intact                       |

## Scenes

### Scene 0: title (0:00 to 0:08)

| Element    | Content                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------- |
| On screen  | The landing page <http://localhost:4747/>: "Any legacy interface. One command. Every call on the record."       |
| Action     | None. Hold, then slow scroll by one screen.                                                                     |
| Voice-over | "Every company has old systems. SAP, SOAP services, COBOL files. AI agents want to use them. Nobody lets them." |
| Caption    | "Legacy Bridge: a template for guarded AI access to legacy systems."                                            |

### Scene 1: the demo, two examples (0:08 to 0:20)

| Element    | Content                                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | Step 1 of 4, "Choose an example": two cards, **Purchasing** (SAP OData `$metadata` + RFC/BAPI signature) and **Pay data** (COBOL copybook + SOAP WSDL).    |
| Action     | Click **Try the demo** in the hero. Point at both cards.                                                                                                   |
| Voice-over | "Legacy Bridge is one skeleton with two apps on top. A purchasing app over SAP OData and BAPIs, and a payroll app over a COBOL copybook and a SOAP check." |
| Caption    | "One skeleton. Two apps."                                                                                                                                  |

### Scene 2: what you start with (0:20 to 0:32)

| Element    | Content                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | Step 2 of 4, "What you start with": the excerpts "COBOL copybook (fixed-length record layout)" and "SOAP WSDL 1.1 with XSD".             |
| Action     | Click **Start with Pay data**. Scroll once through both excerpts.                                                                        |
| Voice-over | "You start from the description the old system already has. Here: the record layout of a payroll master, and the WSDL of a payee check." |
| Caption    | "Input: the interface description. Nothing else."                                                                                        |

### Scene 3: generate (0:32 to 0:52)

| Element    | Content                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| On screen  | Step 3 of 4, "What you get": "4 MCP tools in 2 generated servers" with the class per tool (read, write), "Personal fields (data map)", "Client config".                                                                        |
| Action     | Click **Next: generate**, then **Generate**. The page jumps to the tools table. Hover the `write` badge, then the personal fields.                                                                                             |
| Voice-over | "One click runs the real generator. Every tool gets a class. Reads pass when a policy allows them, writes wait for a second person, and anything nobody confirmed counts as critical. The data map lists the personal fields." |
| Caption    | "bridge generate: typed MCP tools, classified, with a data map."                                                                                                                                                               |

### Scene 4: the guarded call, DATENSCHUTZ (0:52 to 1:30)

| Element    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | Step 4 of 4, "See it guarded", section "What happened": 1 Read `payroll_find_employee` Allowed, with placeholders such as `[[PERSON_…]]` and `[[SALARY_…]]`; 2 Write `payroll_propose_bank_change` Waiting for approval; 3 Commit too early Refused; 4 Alice (demo) tries to approve the request Refused; 5 Approved by Bob (demo); 6 Commit Committed · document `PAYCHG-…`; 7 Audit log checked Intact. Then "Audit log entries of the approved write".                                |
| Action     | Click **Next: see it guarded**, then **Run the guarded call**. Scroll slowly from step 1 to the audit table. Zoom in on one placeholder and on "Intact".                                                                                                                                                                                                                                                                                                                                 |
| Voice-over | "Now a scripted agent works for Alice. In Germany we have a word for this: DATENSCHUTZ, data protection, said in capitals. The model never sees a name, an IBAN or a salary, only placeholders bound to this session. The bank change waits. The agent tries to commit too early: refused. Alice tries to approve her own request: refused. Bob approves. Only then is the change written, with a document number. Every step is in a hash-chained audit log, and the chain checks out." |
| Caption    | "DATENSCHUTZ (German for data protection)". Then "No write without a second person." and "Every call on the record."                                                                                                                                                                                                                                                                                                                                                                     |

### Scene 5: the second app (1:30 to 1:48)

| Element    | Content                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| On screen  | Purchasing: "13 MCP tools in 2 generated servers", then the timeline ending in "Committed · document 4500000002" and "Intact".                               |
| Action     | Click **Start over**, **Start with Purchasing**, **Next: generate**, **Generate**, **Next: see it guarded**, **Run the guarded call**. Cut the waiting time. |
| Voice-over | "Same skeleton, different world: SAP price conditions and a purchase order through a BAPI test run. Same rules: the order waits for Bob, then commits once." |
| Caption    | "Same template. SAP OData and RFC/BAPI."                                                                                                                     |

### Scene 6: the template and a third app (1:48 to 2:10)

| Element    | Content                                                                                                                                                                                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | The file tree: `packages/` (the template), `apps/procurement/` and `apps/payroll/` as separate folders, each with `app.json`, `policies/` and `src/rules.ts`. The README table "How much code an app needs" (1221 and 1167 hand-written lines against 30048 lines of template). A terminal running `bridge new app`. |
| Action     | Open `apps/payroll/app.json` for two seconds. Show the README table. In the terminal run the two commands below.                                                                                                                                                                                                     |
| Voice-over | "Each app is a declarative app.json, a rules file and Cedar policies, about four percent of the template it runs on. A third app is one command from a spec, and the check keeps the template-owned files untouched."                                                                                                |
| Caption    | "An app = app.json + rules + policies."                                                                                                                                                                                                                                                                              |

```sh
SCRATCH="$(mktemp -d)"
pnpm bridge new app parcel-desk --spec .kiro/specs/app-template/app.json --root "$SCRATCH"
pnpm bridge new app --check parcel-desk --root "$SCRATCH"
```

`--root` writes the new app into a scratch folder, so the repository stays unchanged.

### Scene 7: built with Kiro (2:10 to 2:42)

| Element    | Content                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On screen  | In Kiro or an editor, 3 to 4 seconds each: `.kiro/specs/` (one folder per feature, e.g. `gatekeeper/requirements.md` in EARS), `.kiro/steering/security.md` rule 10 "Unknown means critical", `.kiro/hooks/legacy-generate.json`, `.kiro/agents/auditor.json`, `power/legacy-bridge/` and `crew/legacy-bridge-crew/`. Then the terminal with the end of `pnpm demo:walkthrough` ("✔ walkthrough passed"). |
| Action     | Click through the files. Run `pnpm demo:walkthrough` beforehand and show only its last lines.                                                                                                                                                                                                                                                                                                             |
| Voice-over | "We built it with Kiro. Specs for every feature, steering rules like 'unknown means critical' that the generated code follows, hooks that regenerate a server when a description lands in legacy, custom agents that propose and review but never confirm, and a Kiro Power and a Crew app that package it for others."                                                                                   |
| Caption    | "Specs, steering, hooks, agents, a Power and a Crew app."                                                                                                                                                                                                                                                                                                                                                 |

### Scene 8: end card (2:42 to 2:55)

| Element    | Content                                                                           |
| ---------- | --------------------------------------------------------------------------------- |
| On screen  | Sober end card: plain type on a plain background, no logos, no music with lyrics. |
| Voice-over | "Legacy Bridge. Any legacy interface. One command. Every call on the record."     |

```
Legacy Bridge
Any legacy interface. One command. Every call on the record.

Open source, Apache-2.0: https://github.com/felixjaehn/legacy_bridge
Runs locally on 127.0.0.1 with invented test data. A hosted service is planned, not deployed.
Works with SAP systems. Not affiliated with SAP SE.
```

## Timing summary

| Scene | Time         | Length | Surface                                            |
| ----- | ------------ | ------ | -------------------------------------------------- |
| 0     | 0:00 to 0:08 | 8 s    | Landing page                                       |
| 1     | 0:08 to 0:20 | 12 s   | `/demo` step 1                                     |
| 2     | 0:20 to 0:32 | 12 s   | Pay data step 2                                    |
| 3     | 0:32 to 0:52 | 20 s   | Pay data step 3, Generate                          |
| 4     | 0:52 to 1:30 | 38 s   | Pay data step 4, Run                               |
| 5     | 1:30 to 1:48 | 18 s   | Purchasing steps 2 to 4                            |
| 6     | 1:48 to 2:10 | 22 s   | File tree, README table, `bridge new app` terminal |
| 7     | 2:10 to 2:42 | 32 s   | `.kiro/`, `power/`, `crew/`, walkthrough output    |
| 8     | 2:42 to 2:55 | 13 s   | End card                                           |
|       |              | 175 s  | 2:55 in total                                      |

## Rules for the video

- No SAP logos or other third-party logos. Write "for SAP systems" if a system needs naming, and keep "Not affiliated
  with SAP SE" on the end card.
- No copyrighted music. Use silence or music you have the rights to.
- Say only what the screen shows. The hosted service is a roadmap item
  ([docs/hosted-console.md](../hosted-console.md#hosted-service-roadmap)); everything shown runs locally.
- The demo session is per visitor and temporary: **Reset demo** (top right) clears it before each take.

## Optional longer material (not in the 3-minute cut)

The live flow with an MCP client, the approval screen with two browser profiles, the auditor view and a tampered
copy of the chain is still available: `pnpm demo:stack` starts both apps, their mocks and the console, and
[recording-checklist.md](recording-checklist.md#optional-live-scenes-with-an-mcp-client) has the Kiro MCP
configuration and the tamper commands. `pnpm demo:screens` takes screenshots of those surfaces with headless Chrome
on a Mac; it has not run end to end in the build sandbox (headless Chrome aborts there), so check its `report.md`
before you use the images.
