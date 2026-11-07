# @legacy-bridge/web

Server-rendered (hono/jsx) screens of Legacy Bridge, served on `127.0.0.1` only:

- `/approvals`, `/approve/:id`: the approval screen. A second person approves, rejects (with a reason) or corrects a
  write the agent proposed. With `evidence.summary` the change is shown as one row: Position, Old / New, Deviation,
  Valid from, Source, Checks, Action.
- `/audit`: the auditor view (read-only, users with the `auditor` role). The case page lists every reveal of a
  sensitive value.
- `/projects` (with `console: { root }`, CLI `bridge web --console <dir>`): upload a description, review and
  confirm, data map, start/stop a hosted MCP endpoint at `/mcp/<project>`, tokens, kill switch, project approvals
  and audit. See [docs/hosted-console.md](../../docs/hosted-console.md).
- `/assistant` (with `assistant: { root }`): the generator assistant for the repository's own `legacy/` folder.

Sensitive values (placeholders like `[[IBAN_20c2]]` and parameters marked `personal`/`secret`) are shown masked,
e.g. `DE89 **** **** **** 3000 (IBAN, masked)`; the clear value is never in the page or the JSON API. A person may
press **Reveal** for one value only if a Cedar policy permits the action `revealSensitive` (default deny; on this
screen a person's roles are their Cedar groups), for example:

```cedar
@id("approvers-reveal") permit (principal in Group::"approver", action == Action::"revealSensitive", resource in System::"inforecord");
```

Every reveal, allowed or refused, is recorded in the audit log (`pii-revealed` / `pii-reveal-denied`: who,
approval, field, category, placeholder or fingerprint, policy, never the value) before the value is sent; reveals are
rate-limited per person (`revealRateLimit`, default burst 10, 6 per minute). Load the permit with
`bridge web --policies reveal.cedar`. A new value for a sensitive field is stored as a placeholder, so the chain reads
"agent proposed [[IBAN_a]], human set [[IBAN_b]]". JSON: `POST /api/approvals/:id/reveal` with `{"ref": "…"}` and the
`x-csrf-token` header.

Start it with `pnpm web` (or `bridge web`, port from `BRIDGE_APPROVAL_URL`, default 4747). Apps mount it with
`createApprovalApp({ env, sources })`; see [docs/skeleton.md](../../docs/skeleton.md) for the extension points.

Styles and components come from [`@legacy-bridge/ui-kit`](../ui-kit) in audit mode.

## Tests

`pnpm test` runs the Vitest suites in `test/`: they drive the Hono app through `app.request()` for every flow and run
the static accessibility checker of `@legacy-bridge/ui-kit` on every screen.

### Playwright + axe (run them yourself)

Real browser specs live in `e2e/*.spec.ts` with `playwright.config.ts`. They are excluded from `tsconfig.json`, ESLint
and Vitest because `@playwright/test` and `@axe-core/playwright` are not dependencies of the repository. To run them:

```sh
pnpm add -D -w @playwright/test @axe-core/playwright
pnpm exec playwright install chromium
pnpm exec playwright test -c packages/web     # or: pnpm test:e2e
```

Playwright starts `e2e/serve.ts` on port 4799 (`E2E_PORT`) with a temporary `BRIDGE_HOME`. That test server adds
`POST /__e2e/seed`, `POST /__e2e/seed-sensitive`, `POST /__e2e/apply/:id` and `POST /__e2e/tamper`; these routes do
not exist in the product.
Do not commit the added dev dependencies unless the team decides to keep them.
