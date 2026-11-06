# @necro/web

Server-rendered (hono/jsx) screens of Necro-Bridge, served on `127.0.0.1` only:

- `/approvals`, `/approve/:id`: the approval screen. A second person approves, rejects (with a reason) or corrects a
  write the agent proposed. With `evidence.summary` the change is shown as one row: Position, Old / New, Deviation,
  Valid from, Source, Checks, Action.
- `/audit`: the auditor view (read-only, users with the `auditor` role).

Start it with `pnpm web` (or `necro web`, port from `NECRO_APPROVAL_URL`, default 4747). The Price Ghost demo
(`pnpm demo:price-ghost`) starts it together with Ghost SAP and the MCP server.

Styles and components come from [`@necro/ui-kit`](../ui-kit) in audit mode.

## Tests

`pnpm test` runs the Vitest suites in `test/`: they drive the Hono app through `app.request()` for every flow and run
the static accessibility checker of `@necro/ui-kit` on every screen.

### Playwright + axe (run them yourself)

Real browser specs live in `e2e/*.spec.ts` with `playwright.config.ts`. They are excluded from `tsconfig.json`, ESLint
and Vitest because `@playwright/test` and `@axe-core/playwright` are not dependencies of the repository. To run them:

```sh
pnpm add -D -w @playwright/test @axe-core/playwright
pnpm exec playwright install chromium
pnpm exec playwright test -c packages/web     # or: pnpm test:e2e
```

Playwright starts `e2e/serve.ts` on port 4799 (`E2E_PORT`) with a temporary `NECRO_HOME`. That test server adds
`POST /__e2e/seed`, `POST /__e2e/apply/:id` and `POST /__e2e/tamper`; these routes do not exist in the product.
Do not commit the added dev dependencies unless the team decides to keep them.
