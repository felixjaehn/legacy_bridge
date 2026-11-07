# Console: summon and host a guarded MCP endpoint from the browser

The console puts the skeleton behind a web page: upload a legacy description, review what the generator
understood, confirm what needs a human, and start a hosted MCP endpoint with one click. The endpoint is the same
runtime as `necro haunt`: Gatekeeper (Cedar, default deny, every write waits for a second person), PII guard
(placeholders instead of personal data) and Book of the Dead (intent and outcome per call). None of them can be
switched off.

This version runs **locally on 127.0.0.1 only**. Nothing is deployed or published. Spec:
[.kiro/specs/hosted-console](../.kiro/specs/hosted-console/requirements.md).

## Run it

```bash
pnpm web --console .necro/console        # or: node --import tsx packages/cli/src/bin.ts web --console .necro/console
```

Open [the console](http://localhost:4747/projects) and sign in as a demo user (dev login): `bob` and `carol` are
approvers, `alice` is a requester, `erin` is an auditor.

## Flow

1. **New project** (`/projects/new`, requester or approver): upload e.g. `legacy/inforecord.edmx`. Optional fields:
   project id (`inforecord`), target base URL (`http://localhost:4710`, Ghost SAP via
   `node --import tsx mocks/ghost-sap/src/main.ts`) and service path (`/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV`).
   The upload is recorded (`description-uploaded`) and summoned in process; the time-to-MCP stopwatch starts.
2. **Overview** (`/projects/<id>`): IR summary, each operation with its effective class, and every field that needs a
   human. Approvers confirm classifications and field meanings; each confirmation is a Book of the Dead event ("agent
   proposed X, human set Y").
3. **Data map** (`/projects/<id>/data-map`): data categories, sensitive and unconfirmed fields per tool, and which
   Cedar policies permit the call or clear values.
4. **Host** (`/projects/<id>/host`, approvers operate): start or stop the endpoint at `/mcp/<id>`, get your own token
   (shown once; requesters and approvers, never on behalf of someone else), copy the MCP client configuration, block
   all writes (kill switch), see writes waiting for a second person. The stopwatch shows the time from upload to the
   first audited call.
5. **Approvals**: a write over the endpoint returns a link to `/projects/<id>/approve/<approval>`; an approver who is
   not the requester decides there, then the agent repeats the call with `necro_approval_id`.
6. **Audit** (`/projects/<id>/audit`, auditors): chain status and cases of the project's own book.

Client configuration (Kiro: `.kiro/settings/mcp.json`; set `NECRO_TOKEN_INFORECORD` in your environment):

```json
{
  "mcpServers": {
    "necro-inforecord": {
      "url": "http://localhost:4747/mcp/inforecord",
      "headers": { "Authorization": "Bearer ${NECRO_TOKEN_INFORECORD}" }
    }
  }
}
```

## Where things live

```
<console root>/projects/<id>/
  project.json          who uploaded what, when
  legacy/<file>         the uploaded description
  generated/<id>/       summon output (ir.json, necro.config.json, policies/<id>.cedar, README, tests)
  home/                 the project's NECRO_HOME: book-of-the-dead/, approvals/, pii/, keys/, tokens.json, kill-switch.json
```

Users and sessions of the console stay in the console's own NECRO_HOME. Project state never leaves its folder.

## Security model

| Concern                     | Control                                                                                                                                                                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network exposure            | One listener on 127.0.0.1; `necro web` has no option to bind elsewhere                                                                                                                                                                                                                                               |
| DNS rebinding               | Host and Origin checked on every request, including `/mcp/<id>`                                                                                                                                                                                                                                                      |
| Cross-site requests         | Every POST needs a session, the same origin and the session's CSRF token; cookies are `SameSite=Strict`                                                                                                                                                                                                              |
| Malicious upload            | Plain file names only, allowed extensions, size cap (body capped before parsing), UTF-8 text only, parsed in a staging folder, content treated as data, never run                                                                                                                                                    |
| Server-side request forgery | Target base URL limited to allowed hosts (default localhost), no credentials in URLs                                                                                                                                                                                                                                 |
| Token theft / passthrough   | Tokens per project audience `necro:project:<id>`, shown once, stored as SHA-256 hash, never forwarded; the adapter uses its own credentials                                                                                                                                                                          |
| Project enumeration         | Unknown and stopped projects get the same 404 answer                                                                                                                                                                                                                                                                 |
| Self-service privileges     | Only approvers start/stop endpoints and use the kill switch; tokens are personal (issued for the signed-in requester or approver only, the issuer is stored and can never approve requests made with the token); token groups are limited to `<id>-readers` / `<id>-writers`; every write still needs another person |
| Missing audit trail         | Upload, start, stop, token issue, kill switch, confirmations and every call are Book of the Dead entries; start and token issue are fail-closed                                                                                                                                                                      |
| Personal data to the model  | PII guard is part of every endpoint; results carry placeholders unless a Cedar policy permits `readSensitive`                                                                                                                                                                                                        |

Tests: `packages/web/test/console.test.ts` (end to end with the MCP SDK v2 client over HTTP against the in-process
Ghost SAP mock, upload validation, tokens, roles, CSRF/origin, kill switch, approvals, accessibility) and
`packages/runtime/test/host.test.ts` (routing, audiences, host/origin, stop, fail-closed events).

## Open source now, hosted offering later

The open-source core is everything in this repository: generator, runtime, Gatekeeper, PII guard, Book of the Dead
and this console for one machine. A hosted offering would run the same project model per tenant and add what a
public service needs (details in the [design](../.kiro/specs/hosted-console/design.md#local-now-hosted-later)):

- TLS and a public host name, SSO for console users, an OAuth 2.1 / OIDC issuer for agent tokens (audience per
  project, still no token passthrough).
- Per-tenant keys in a KMS (PII guard, vault, anchor), so crypto-shredding is a key deletion.
- One process or container per tenant, separate storage, egress allow lists, quotas.
- An outbound connector for on-premises systems, off-site anchoring of the daily Ed25519 anchor, retention per
  contract.

These are roadmap items; this repository does not deploy anything.
