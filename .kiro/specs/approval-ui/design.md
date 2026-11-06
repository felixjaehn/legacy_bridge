# Design: Approval UI

## Deviation from the plan: no React + Vite

The plan named React + Vite for `packages/web`. The build environment is offline and React is not installed, so the
screen is server-rendered with `hono/jsx` (auto-escaping, per-file `@jsxImportSource hono/jsx` pragma so other packages
keep their JSX settings) plus one small progressive-enhancement script. The form works without JavaScript. Playwright and
axe are not installed either; accessibility is covered by semantic markup (labels, `scope`, `role="alert"`) and the HTML
assertions in `packages/web/test/`. A React front end can replace the pages later on top of the same JSON API.

## Components (`packages/web/src/server/`)

| File          | Purpose                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `app.tsx`     | `createApprovalApp({ env, devLogin, allowedHosts })` – Hono app: pages, JSON API, host/origin check, CSP  |
| `pages.tsx`   | Login, pending list, approval page; the untrusted-data block is the only place for agent text             |
| `decide.ts`   | `decideApproval(store, user, id, input)` – validation shared by form and API, then `ApprovalStore.decide` |
| `view.ts`     | `approvalView()` (masking, labelled agent statement), form value parsing, correction checks               |
| `users.ts`    | `UserDirectory` over `users.json`, seeded demo users, scrypt password hashes                              |
| `sessions.ts` | In-memory sessions with per-session CSRF token, same-origin check                                         |
| `assets.ts`   | CSS and the enhancement script, served from `/assets/*` so the CSP can forbid inline code                 |

## Routes

```
GET  /login, POST /login, POST /logout
GET  /approvals                     pending list (no agent text)
GET  /approve/:id                   approval page
POST /approve/:id                   form decision (csrf, verdict, reason, approved.<field>)
GET  /api/session                   { user, csrfToken }
GET  /api/approvals                 pending approvals (views)
GET  /api/approvals/:id             one view
POST /api/approvals/:id/decision    { verdict, corrections, reason } + x-csrf-token
```

## Audit

Decisions go through `ApprovalStore.decide`, which appends the approval entry to the Book of the Dead before saving
(fail-closed; a failed append becomes HTTP 500 "Decision not recorded"). The store now redacts sensitive values in
corrections and dry-run results before they enter the chain and writes the readable message
`approved by bob; Price: agent proposed 13.1, human set 13.05`.

## Execution

The runtime retries with `necro_approval_id`; `Gatekeeper.execute` uses `approval.approvedParams` (never the retry's
params) and consumes the approval once. The web PBT drives arbitrary proposals and corrections through the JSON API
and asserts that the recording target received exactly `approvedParams`.
