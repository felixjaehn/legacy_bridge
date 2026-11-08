# Console: generate and host a guarded MCP endpoint from the browser

The console puts the skeleton behind a web page: upload a legacy description, review what the generator
understood, confirm what needs a human, and start a hosted MCP endpoint with one click. The endpoint is the same
runtime as `bridge serve`: Gatekeeper (Cedar, default deny, every write waits for a second person), PII guard
(placeholders instead of personal data) and Audit log (intent and outcome per call). None of them can be
switched off.

This version runs **locally on 127.0.0.1 only**. Nothing is deployed or published. Spec:
[.kiro/specs/hosted-console](../.kiro/specs/hosted-console/requirements.md).

## Run it

```bash
pnpm web --console .bridge/console        # or: node --import tsx packages/cli/src/bin.ts web --console .bridge/console
```

Open [the console](http://localhost:4747/projects) and sign in as a demo user (dev login): `bob` and `carol` are
approvers, `alice` is a requester, `erin` is an auditor. The sign-in page shows one card per demo person.

Every console page uses the same app shell: a sidebar (Projects, Approvals with the pending count, Assistant, and
Audit log for auditors), a breadcrumb in the top bar and, inside a project, the tabs Overview, Build flow, Data map,
Host and Audit (auditors). Lists are card tables with status badges; KPI cards sit at the top of the projects list,
the overview, the data map and the build flow. Signed-out visitors see a landing page at `/`. Details:
[docs/ui-redesign.md](ui-redesign.md).

## Flow

1. **New project** (`/projects/new`, requester or approver): upload e.g. `legacy/inforecord.edmx`. Optional fields:
   project id (`inforecord`), target base URL (`http://localhost:4710`, the SAP mock via
   `node --import tsx mocks/sap-mock/src/main.ts`) and service path (`/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV`).
   The upload is recorded (`description-uploaded`) and generated in process; the time-to-MCP stopwatch starts. The
   console then opens the **build flow** of the project (see below).
2. **Overview** (`/projects/<id>`): IR summary, each operation with its effective class, and every field that needs a
   human. Approvers confirm classifications and field meanings; each confirmation is an Audit log event ("agent
   proposed X, human set Y").
3. **Data map** (`/projects/<id>/data-map`): data categories, sensitive and unconfirmed fields per tool, and which
   Cedar policies permit the call or clear values.
4. **Host** (`/projects/<id>/host`, approvers operate): start or stop the endpoint at `/mcp/<id>`, get your own token
   (shown once; requesters and approvers, never on behalf of someone else), copy the MCP client configuration, block
   all writes (kill switch), see writes waiting for a second person. The stopwatch shows the time from upload to the
   first audited call.
5. **Approvals**: a write over the endpoint returns a link to `/projects/<id>/approve/<approval>`; an approver who is
   not the requester decides there, then the agent repeats the call with `bridge_approval_id`.
6. **Audit** (`/projects/<id>/audit`, auditors): a compact chain status card and the case table of the project's own
   book, each case with a status badge.

## Build flow

`/projects/<id>/flow` (every signed-in console user) shows in one screen how the uploaded file became a guarded,
audited MCP endpoint. Eight stages in a vertical stepper, one card per stage, with KPI cards above it:

1. **Interface description**: file name, kind (OData $metadata, WSDL, RFC signature, COBOL copybook), size,
   uploaded by and at.
2. **Parsed into Bridge IR**: entity, operation and field counts, SHA-256 of `ir.json`.
3. **Operations classified**: read / write / critical counts, how many a person confirmed, unconfirmed operations
   (critical until confirmed).
4. **Data understood**: data categories, sensitive fields, fields still waiting for a person.
5. **Guarded by policy**: Cedar policy files (default deny), who may read, who may request writes, that an approver
   who is not the requester decides, who gets clear values and who may reveal on the approval screen.
6. **MCP tools generated**: every tool with its class.
7. **Hosted endpoint**: `/mcp/<id>` running or stopped, number of tokens issued, kill switch state.
8. **First audited call**: the time-to-MCP value, the intent and outcome entries of that call (correlation id,
   policy) and the chain status.

Each card prints its status as text (done, needs a human, waiting, not started), one sentence of what Legacy Bridge
did there (for example "Every write waits for a second person") and a link to the page where it is handled. All of
it is read from the project folder and its Audit log; nothing is simulated.

After an upload the page opens with `?from=upload` and the cards appear one after another (300 ms each), unless the
browser prefers reduced motion. Without JavaScript all cards are visible and "Refresh" reloads. While a stage is
open the page polls `/projects/<id>/flow.json` every 3 seconds (statuses and counts only, same session), so during
the demo the last card turns done the moment the first audited call lands. `/projects` shows `n of 8 stages done`
per project.

The build flow is scene 5 of the demo video; the click path (upload as bob, confirm fields, start the endpoint,
alice's token, first call) is in [docs/demo/storyboard.md](demo/storyboard.md#scene-5-old-systems-new-life-the-build-flow-200-to-240).

Client configuration (Kiro: `.kiro/settings/mcp.json`; set `BRIDGE_TOKEN_INFORECORD` in your environment):

```json
{
  "mcpServers": {
    "bridge-inforecord": {
      "url": "http://localhost:4747/mcp/inforecord",
      "headers": { "Authorization": "Bearer ${BRIDGE_TOKEN_INFORECORD}" }
    }
  }
}
```

## Where things live

```
<console root>/projects/<id>/
  project.json          who uploaded what, when
  legacy/<file>         the uploaded description
  generated/<id>/       generate output (ir.json, bridge.config.json, policies/<id>.cedar, README, tests)
  home/                 the project's BRIDGE_HOME: audit-log/, approvals/, pii/, keys/, tokens.json, kill-switch.json
```

Users and sessions of the console stay in the console's own BRIDGE_HOME. Project state never leaves its folder.

## Security model

| Concern                     | Control                                                                                                                                                                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network exposure            | One listener on 127.0.0.1; `bridge web` has no option to bind elsewhere                                                                                                                                                                                                                                              |
| DNS rebinding               | Host and Origin checked on every request, including `/mcp/<id>`                                                                                                                                                                                                                                                      |
| Cross-site requests         | Every POST needs a session, the same origin and the session's CSRF token; cookies are `SameSite=Strict`                                                                                                                                                                                                              |
| Malicious upload            | Plain file names only, allowed extensions, size cap (body capped before parsing), UTF-8 text only, parsed in a staging folder, content treated as data, never run                                                                                                                                                    |
| Server-side request forgery | Target base URL limited to allowed hosts (default localhost), no credentials in URLs                                                                                                                                                                                                                                 |
| Token theft / passthrough   | Tokens per project audience `bridge:project:<id>`, shown once, stored as SHA-256 hash, never forwarded; the adapter uses its own credentials                                                                                                                                                                         |
| Project enumeration         | Unknown and stopped projects get the same 404 answer                                                                                                                                                                                                                                                                 |
| Self-service privileges     | Only approvers start/stop endpoints and use the kill switch; tokens are personal (issued for the signed-in requester or approver only, the issuer is stored and can never approve requests made with the token); token groups are limited to `<id>-readers` / `<id>-writers`; every write still needs another person |
| Missing audit trail         | Upload, start, stop, token issue, kill switch, confirmations and every call are Audit log entries; start and token issue are fail-closed                                                                                                                                                                             |
| Personal data to the model  | PII guard is part of every endpoint; results carry placeholders unless a Cedar policy permits `readSensitive`                                                                                                                                                                                                        |

Tests: `packages/web/test/console.test.ts` (end to end with the MCP SDK v2 client over HTTP against the in-process
SAP mock, upload validation, tokens, roles, CSRF/origin, kill switch, approvals, accessibility) and
`packages/runtime/test/host.test.ts` (routing, audiences, host/origin, stop, fail-closed events).

## Hosted service (roadmap)

The idea behind the console: we offer the open-source skeleton as a hosted service. A customer uploads an interface
description and gets a guarded, audited MCP endpoint for it, which we operate; the build flow is the screen that
shows what happened to their file. **Today this runs locally on 127.0.0.1 only.** There is no hosted service, no
public endpoint and no tenant separation beyond one folder per project.

The open-source core is everything in this repository: generator, runtime, Gatekeeper, PII guard, Audit log
and this console for one machine. A hosted offering would run the same project model per tenant and add what a
public service needs (details in the [design](../.kiro/specs/hosted-console/design.md#local-now-hosted-later)):

- TLS and a public host name, SSO for console users, an OAuth 2.1 / OIDC issuer for agent tokens (audience per
  project, still no token passthrough).
- Per-tenant keys in a KMS (PII guard, vault, anchor), so crypto-shredding is a key deletion.
- One process or container per tenant, separate storage, egress allow lists, quotas.
- An outbound connector for on-premises systems, off-site anchoring of the daily Ed25519 anchor, retention per
  contract.

These are roadmap items; this repository does not deploy anything. The demo video states the offer in its last scene
and says on the end card that nothing is deployed yet ([storyboard](demo/storyboard.md#scene-6-the-pitch-and-end-card-240-to-300)).
