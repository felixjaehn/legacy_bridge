# Requirements: Hosted console

The skeleton becomes usable from a browser: a signed-in person uploads a legacy description, reviews what the
generator understood (operations, data categories, unconfirmed fields), confirms what needs a human, and starts a
hosted MCP endpoint with one click. The endpoint is the same guarded runtime as `bridge serve` (Gatekeeper, Audit
log, PII guard always on). This version runs locally on 127.0.0.1 only; nothing is deployed or published. A
hosted SaaS offering is a roadmap item (see `design.md`, "Local now, hosted later").

## Requirement 1 – Projects

1. THE console SHALL keep one project per generated system under `<console root>/projects/<id>/`, where `<id>` is the
   system id of the IR (`/^[a-z][a-z0-9_-]{0,63}$/`).
2. EACH project SHALL have its own state directory (`projects/<id>/home`, used as BRIDGE_HOME): Audit log,
   approvals, PII vault, tokens and kill switch are never shared between projects.
3. THE console SHALL list projects at `/projects` with kind, number of operations, unconfirmed operations and
   fields, endpoint status and time-to-MCP.

## Requirement 2 – Upload at the trust boundary

1. WHEN a file is uploaded THE console SHALL accept only plain file names (letters, digits, `.`, `_`, `-`, no path
   separators, no leading dot) ending in `.edmx`, `.xml`, `.wsdl`, `.xsd`, `.rfc.json`, `.cpy`, `.cbl` or `.cob`.
2. WHEN a file is larger than the configured cap (default 2 MiB), empty, or not valid UTF-8 THE console SHALL refuse
   it with a plain-English message and write nothing.
3. THE uploaded content SHALL be treated as data: it is only parsed by the description parsers, never executed,
   never used as a path, and agent or description text is shown as untrusted text.
4. WHEN a target base URL is given THE console SHALL accept only `http`/`https` URLs whose host is in the allow list
   (default `localhost`, `127.0.0.1`, `[::1]`) and store it in `bridge.config.json`; secrets are never accepted in the
   form.
5. WHEN an upload replaces the description of a project whose endpoint is running THE console SHALL refuse it and
   ask to stop the endpoint first.
6. EVERY accepted upload SHALL be recorded in the project's Audit log (`description-uploaded`: who, file
   name, size, SHA-256) before the generator writes anything.

## Requirement 3 – Generate and review

1. THE console SHALL generate in process through the generator API (`generate`) into `projects/<id>/generated/<id>/`
   and record the `generate` event in the project's book (starts the time-to-MCP stopwatch).
2. THE project page SHALL show the IR summary, each operation with its effective classification, and every field
   that needs a human (inferred and sensitive or uncertain) with its category and sensitivity.
3. WHEN an approver confirms an operation or a field THE console SHALL use `confirmOperation` / `confirmField`
   (audited, "agent proposed X, human set Y"); requesters and auditors SHALL be refused.
4. THE data map page SHALL show `buildDataMap` for the project with the permits found by probing the project's Cedar
   policies.

## Requirement 4 – Hosted endpoint

1. WHEN an approver starts the endpoint THE console SHALL serve the project at `/mcp/<id>` on the console's own
   listener (bound to 127.0.0.1) using `createBridgeServerFactory` with the project's IR, policies, adapter settings
   and state directory. Gatekeeper, Audit log and PII guard SHALL always be on; there is no option to turn
   them off.
2. THE endpoint SHALL accept only bearer tokens issued for its own audience `bridge:project:<id>` from the project's
   token registry; every other token (other project, `bridge serve --http` audience, missing) SHALL be refused with
   401 and a plain-English description. Tokens SHALL never be forwarded to the target system.
3. THE endpoint SHALL validate Host and Origin (DNS-rebinding protection) before any other check.
4. WHEN the endpoint is stopped THE console SHALL refuse further calls with a plain-English message and the same
   answer as for an unknown project (no project enumeration).
5. Start and stop SHALL be recorded in the project's book (`endpoint-started` / `endpoint-stopped`, who); IF the
   start event cannot be written THEN the endpoint SHALL NOT start.
6. EVERY hosted tool call SHALL write intent and outcome with one correlation id to the project's book, and results
   SHALL reach the client pseudonymised.

## Requirement 5 – Tokens and client configuration

1. WHEN a requester or approver asks for a token THE console SHALL issue it for the signed-in person only, show it
   once, store only its SHA-256 hash and its issuer in the project's registry and record `token-issued` (who, for
   whom, groups, label, never the token) before the token is stored.
2. THE groups of a token SHALL be limited to the project's starter groups (`<id>-readers`, `<id>-writers`).
3. IF a token request names a principal other than the signed-in person THEN THE console SHALL refuse it with 403
   and issue and record nothing.
4. WHEN a request is made with a token issued by someone other than its principal THE approval SHALL record the
   issuer, and THE ApprovalStore SHALL refuse any decision by that issuer.
5. THE host page SHALL show an MCP client configuration snippet with the URL and a token placeholder, and the
   time-to-MCP from upload to the first audited call.

## Requirement 6 – Kill switch and approvals per project

1. WHEN an approver blocks writes for a project THE project's kill switch SHALL refuse every write while reads keep
   working; releasing it SHALL be possible from the same page.
2. Writes over the hosted endpoint SHALL wait for a different person: the approval link points to
   `/projects/<id>/approve/<approval>` where an approver who is not the requester decides (same rules as the
   approval screen; reveals of masked values stay on the main approval screen).
3. THE project audit page (auditors) SHALL show the chain status of the project's book and its cases.

## Requirement 7 – Web security

1. EVERY POST SHALL require a signed-in session, the same origin and the session's CSRF token.
2. THE console SHALL listen on 127.0.0.1 only; `bridge web` SHALL not offer an option to bind other addresses.
3. EVERY new page SHALL pass the static accessibility checker (`checkHtml`) without findings.

## Requirement 8 – Build flow view

The build flow shows, for the demo and for the hosted-service pitch, how a guarded MCP endpoint is built from an
uploaded interface description, stage by stage, from real project state.

1. THE console SHALL offer `/projects/<id>/flow` to every signed-in console user who may view the project, with the
   same 404 answer as the other project pages for unknown projects.
2. THE page SHALL show eight stages in an ordered list (`<ol>`), each with its status as text (done, needs a human,
   waiting, not started), the real artifact, one plain-English sentence of what Legacy Bridge did there and a link
   to the page where the stage is handled: (1) interface description, (2) parsed into Bridge IR, (3) operations
   classified, (4) data understood, (5) guarded by policy, (6) MCP tools generated, (7) hosted endpoint, (8) first
   audited call.
3. EVERY status SHALL be derived from the project folder and its Audit log; THE page SHALL NOT show simulated
   progress.
4. WHEN an upload succeeds THE console SHALL redirect to `/projects/<id>/flow?from=upload`; WHEN the page is opened
   with `from=upload` AND the browser does not prefer reduced motion THE stages SHALL appear one after another
   (about 300 ms each). Without JavaScript or with reduced motion all stages SHALL be visible at once.
5. WHILE a stage is not done THE page SHALL poll `/projects/<id>/flow.json` every few seconds and update the
   statuses in place, so the last stage turns done after the first audited call without a reload. `flow.json`
   SHALL need a signed-in session and SHALL carry statuses and counts only (no names, field paths, principals,
   tool names or values from the legacy system).
6. THE project list SHALL show the number of stages done per project (`n of 8 stages done`).
7. THE page SHALL pass the static accessibility checker; status is never shown by colour alone.
