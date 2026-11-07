# Design: Hosted console

## Overview

```
browser ──▶ bridge web --console <root>   (one Hono app, 127.0.0.1 only)
             ├─ /projects, /projects/new, /projects/:id, /:id/flow(.json), /:id/data-map, /:id/host, /:id/audit, /:id/approve/:a
             │     packages/web/src/server/console.tsx (pages + routes), projects.ts (project folders), upload.ts
             └─ /mcp/:id  ──▶ HostRegistry (packages/runtime/src/host.ts)
                               └─ createHttpFetch(host/origin ▶ bearer for bridge:project:<id> ▶ MCP handler)
                                    └─ createBridgeServerFactory(ir, adapter, env of projects/<id>/home)
                                         └─ Gatekeeper ▶ PII guard ▶ adapter ▶ Audit log (per project)
```

The console reuses the generator assistant (`assistant.tsx`): `Message`, `StopwatchView`, `IrSummary`,
`OperationRow` and `stopwatchFor` are exported from there and used by both screens; the upload check lives in
`upload.ts` and is used by both. The assistant stays as the single-repo mode (`legacy/` + `generated/` of the
checkout); the console is the multi-project mode.

## Project layout

```
<console root>/projects/<id>/
  project.json            id, name, kind, sourceFile, createdBy/At, updatedBy/At (no secrets)
  legacy/<file>           the uploaded description (exact bytes)
  generated/<id>/         generate output: ir.json, bridge.config.json, policies/<id>.cedar, README, tests, mcp.json
  home/                   BRIDGE_HOME of the project: audit-log/, approvals/, pii/, keys/, tokens.json, kill-switch.json
<console root>/.staging/<uuid>/   upload is parsed here first to learn the system id, then removed
```

The project id equals the system id. A second upload of the same system updates the project (confirmations survive
because `generate` re-applies `enrichment.confirmed.json`; `bridge.config.json` and policies are kept). The console's
own state (users, sessions) stays in the console's BRIDGE_HOME; project state never leaves the project folder. A
hosted SaaS later maps one tenant to one console root and one project to one folder: a configuration change.

## Upload validation (trust boundary)

`validateUpload(file, {maxBytes})` in `upload.ts` (pure, tested):

- name: `/^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.(edmx|xml|wsdl|xsd|json|cpy|cbl|cob)$/`, at most 80
  characters, `.json` only as `.rfc.json`. No `/`, `\`, `..` or leading dot can pass.
- size: `0 < size <= maxBytes` (default 2 MiB). The multipart body is parsed by Hono; the size is checked before
  the content is read into a string.
- content: decoded with a fatal UTF-8 decoder; binary input is refused.
- the file is written only to `.staging/<uuid>/<name>` and `projects/<id>/legacy/<name>`, paths built from the
  validated name and the validated system id.

Target settings (`baseUrl`, `servicePath`) are optional form fields. `baseUrl` must parse as `http:`/`https:` with
a host in `allowedTargetHosts` (default localhost only), which limits server-side request forgery to what the
operator allowed. They are written only into a new `bridge.config.json`.

## Hosting

`HostRegistry` (runtime, generic, no web dependency):

- `prepareTarget(dir, {home, approvalBaseUrl, adapter?})`: `loadTarget` + `BridgeEnvironment.open` + `createAdapter`
  - `createBridgeServerFactory`. `prepareServe` in the CLI now delegates to it (one wiring for stdio, HTTP and
    console).
- `start(id, prepared, {by})`: appends `endpoint-started` to the project book (fail-closed), then mounts
  `createHttpFetch({factory, tokens: TokenRegistry(home/tokens.json), audience: bridge:project:<id>})`.
- `stop(id, {by})`: unmounts first (the safe direction), closes the MCP handler, appends `endpoint-stopped`.
- `fetch(req)`: host/origin check, then `/mcp/<id>` routing; unknown and stopped projects get the same 404 JSON
  answer.
- `issueProjectToken(env, id, {principal, groups, label, by})`: appends `token-issued` (fail-closed), then
  `TokenRegistry.issue` (hash only).

**One listener, path per project** was chosen over one port per project: one origin to validate, no port
allocation, nothing new to bind, and the same layout a hosted gateway would use. The MCP route is registered before
the web middleware so the MCP response is passed through unchanged; it does its own host/origin validation and has
no cookies (bearer only), so CSRF does not apply to it.

Each start re-reads ir.json and the policies, so human confirmations made before a start take effect. While an
endpoint runs, the console uses the hosted environment for its pages, so kill switch and approvals are the same
objects the endpoint uses.

## Roles

| Action                                          | Role                                      |
| ----------------------------------------------- | ----------------------------------------- |
| list, view project, data map, host page         | any signed-in user                        |
| upload                                          | requester or approver                     |
| confirm operation / field                       | approver                                  |
| start / stop endpoint, issue token, kill switch | approver                                  |
| decide a hosted write                           | approver who is not the requester (store) |
| project audit page                              | auditor                                   |

## Errors

Plain English with the next step, e.g. "The file is larger than 2048 KiB. Upload a smaller description.",
"A bearer token for audience bridge:project:inforecord is required.", "The MCP endpoint for this project is not
running. Start it on the project's Host page.".

## Build flow view

`/projects/:id/flow` (`FlowPage` in `console.tsx`, model in `flow.ts`) answers "what did Legacy Bridge do with my
file?" in one screen. `readFlow(store, project, {running, startedAt, path})` reads only existing state: the stored
description (`legacy/<file>`), `ir.json` (counts, SHA-256 of the file as IR hash), the data map (`buildDataMap` with
the Cedar probe), the policy files and permits (`probePermits` for read, write/critical, `revealSensitive`), the
host registry, the kill switch file and the project's Audit log (read-only: `token-issued` count, `time-to-mcp`,
intent/outcome pair of the first successful call, chain status). It never creates state, so auditors can open it.

`flowStages(state)` (pure) derives the status per stage:

| Stage                 | done when                         | otherwise                                        |
| --------------------- | --------------------------------- | ------------------------------------------------ |
| Interface description | the project exists                | -                                                |
| Parsed into Bridge IR | the IR has operations             | needs a human                                    |
| Operations classified | no operation is `unknown`         | needs a human (unknown counts as critical)       |
| Data understood       | no inferred field awaits a person | needs a human (treated as at least personal)     |
| Guarded by policy     | at least one Cedar policy file    | needs a human (default deny: every call refused) |
| MCP tools generated   | at least one tool                 | needs a human                                    |
| Hosted endpoint       | running and a token was issued    | needs a human (running, no token) / not started  |
| First audited call    | `time-to-mcp` recorded            | waiting (endpoint running) / not started         |

Rendering: an `<ol id="flow">` of stage cards in a CSS grid (`auto-fit, minmax(16rem, 1fr)`: four per row on a
wide screen, one column below 48rem, arrows between cards are decorative pseudo-elements). The status is a text
badge; the coloured top border only repeats it. The cards use ui-kit tokens only, so both modes keep their
contrast.

Script (`/assets/flow.js`, served from our origin, CSP unchanged): with `data-animate="yes"` (set by `?from=upload`)
and no `prefers-reduced-motion`, the script adds `flow-animate` and reveals one card every 300 ms; the hiding CSS
only applies under `flow-animate`, so without the script nothing is hidden, and a reduced-motion media query
cancels it. With `data-poll="yes"` (some stage not done) it fetches `flow.json` every 3 s, updates `data-status`
and the badge, announces changes in a polite live region, and stops when all stages are done, after 30 minutes or
on the first error. A visible "Refresh" link works without JavaScript.

`flowStatusJson(state)`: `{project, done, total, stages:[{id, status, text}], counts:{operations,
unconfirmedOperations, unconfirmedFields, tokens}, running, writesKilled, timeToMcpSeconds}`. Same session check and
404 as the page; no personal values, principals, tool or field names.

## Local now, hosted later

Local now (implemented): everything above, one process, bound to 127.0.0.1, demo users from `users.json`, keys in
files under each project's `home/keys` (0600), tokens as SHA-256 hashes, no TLS (loopback only).

A real hosted offering would add, without changing the project model:

- TLS termination and a public host name in `allowedHosts`; HSTS.
- An OAuth 2.1 / OIDC issuer instead of console-issued tokens: the MCP endpoint validates audience
  `bridge:project:<id>` with `jose` against the issuer's JWKS (resource indicators, RFC 8707). Still no token
  passthrough: target credentials stay per tenant in a vault.
- Per-tenant keys (PII guard key, vault keys, anchor key) in a KMS/HSM instead of files; crypto-shredding becomes a
  KMS key deletion.
- Isolation: one process or container per tenant (or per project), separate storage volumes, egress allow lists
  per project (the `allowedTargetHosts` check becomes network policy), quotas and rate limits per tenant.
- Connectivity to on-premises systems through an outbound agent (no inbound firewall holes), since legacy systems
  rarely live on the internet.
- Off-site anchoring of the daily Ed25519 anchor (e.g. a transparency log) and retention per tenant contract.
- SSO for console users, SCIM for groups instead of the starter groups.

None of this is deployed or published by this repository.
