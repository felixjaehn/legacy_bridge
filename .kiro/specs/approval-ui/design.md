# Design: Approval UI

## Deviation from the plan: no React + Vite

The plan named React + Vite for `packages/web`. The build environment is offline and React is not installed, so the
screen is server-rendered with `hono/jsx` (auto-escaping, per-file `@jsxImportSource hono/jsx` pragma so other packages
keep their JSX settings) plus one small progressive-enhancement script. The form works without JavaScript. Playwright and
axe are not installed either; accessibility is covered by semantic markup (labels, `scope`, `role="alert"`) and the HTML
assertions in `packages/web/test/`. A React front end can replace the pages later on top of the same JSON API.

## Components (`packages/web/src/server/`)

| File           | Purpose                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `app.tsx`      | `createApprovalApp({ env, devLogin, allowedHosts })` – Hono app: pages, JSON API, host/origin check, CSP                  |
| `pages.tsx`    | Login, pending list, approval page; the untrusted-data block is the only place for agent text                             |
| `decide.ts`    | `decideApproval(store, user, id, input)` – validation shared by form and API, then `ApprovalStore.decide`                 |
| `sensitive.ts` | masked display (`Masker`), audited reveal (`revealValue`, Cedar `revealSensitive`), sensitive corrections as placeholders |
| `view.ts`      | `approvalView()` (masking, labelled agent statement), form value parsing, correction checks                               |
| `users.ts`     | `UserDirectory` over `users.json`, seeded demo users, scrypt password hashes                                              |
| `sessions.ts`  | In-memory sessions with per-session CSRF token, same-origin check                                                         |
| `assets.ts`    | CSS and the enhancement script, served from `/assets/*` so the CSP can forbid inline code                                 |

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

Decisions go through `ApprovalStore.decide`, which appends the approval entry to the audit log before saving
(fail-closed; a failed append becomes HTTP 500 "Decision not recorded"). The store now redacts sensitive values in
corrections and dry-run results before they enter the chain and writes the readable message
`approved by bob; Price: agent proposed 13.1, human set 13.05`.

## Execution

The runtime retries with `bridge_approval_id`; `Gatekeeper.execute` uses `approval.approvedParams` (never the retry's
params) and consumes the approval once. The web PBT drives arbitrary proposals and corrections through the JSON API
and asserts that the recording target received exactly `approvedParams`.

## Task 11: full screen and design system

- `@legacy-bridge/ui-kit` holds the tokens (`TOKENS.audit`, `TOKENS.dark`) exported both as TypeScript and as CSS custom
  properties (`tokensCss()`), the base stylesheet `UI_CSS` and hono/jsx components. The approval screen and the
  auditor view use audit mode (`<html data-mode="audit">`).
- The business view is a convention, not Procurement app code in the web package: an app may put
  `evidence.summary = {position[], oldValue?, fields[{field,label,unit?,correctable?,kind?}],
comparison?{label,field,reference?,threshold?,per?}}` into the approval (domain-free, every label from the app; the
  Procurement app's price deviation is one such comparison). `approvalView` turns it into `SummaryView` using the
  _approved_ values, so a correction is visible at once. `decideApproval` uses the same `comparisonOf` to refuse a
  single-approver correction above the threshold; with a threshold but no reference it refuses any single-approver
  correction of the compared field or its `per` field (fail-closed).
- Playwright and axe cannot be installed offline. Instead the checker in `packages/ui-kit/src/a11y.ts` parses the
  rendered HTML and applies the statically decidable axe rules (`html-has-lang`, `document-title`, `label`,
  `select-name`, `button-name`, `link-name`, `image-alt`, `duplicate-id`, `aria-valid-attr(-value)`, `aria-roles`,
  `td-has-header`, `tabindex`, `list`, `meta-viewport`); colour contrast is checked on the tokens. Real Playwright +
  axe specs live in `packages/web/e2e` (excluded from tsconfig, ESLint and Vitest) and run against
  `e2e/serve.ts`, which adds seed and tamper routes that exist only in that test server.

## UI redesign: design system and `components/ui`

- The shared primitives live in `packages/ui-kit/src/components/ui/` (shadcn-style path, one file per component:
  `AppShell`, `Button` and `ButtonLink`, `Badge` and `StatusBadge`, `Table` and `DataTable`, `Card` and `StatCard`,
  `PageHeader`, `TabNav`, `EmptyState`, `Callout`, `KeyValue`, `CodeBlock`, `Field`, `CheckboxGroup`, `SearchField`
  and the landing blocks `SiteNav`, `Hero`, `FeatureGrid`, `Steps`). Icons are inline SVG with Lucide path data in
  `packages/ui-kit/src/icons.tsx`. Everything is imported from `@legacy-bridge/ui-kit`.
- `Layout` in `pages.tsx` renders the `AppShell` for every signed-in page (sidebar with Workspace and Oversight
  groups, one `aria-current` item from the request path via `ShellContext`). Signed-out visitors get the landing page
  in `landing.tsx` at `/`.
- The CSP is unchanged: no inline styles, no inline scripts, no remote fonts or images. All CSS is served from
  `/assets/app.css` (`UI_CSS` plus page CSS in `assets.ts`).
- The JSON API above is still the contract for a later React front end. Background, template mapping and setup
  commands for a shadcn and Tailwind stack: [docs/ui-redesign.md](../../../docs/ui-redesign.md).
