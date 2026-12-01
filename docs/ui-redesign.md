# UI redesign report

The dashboard design system and its reference research are documented in [design-system.md](design-system.md).

This report describes an earlier state of the public pages. The landing page and the sign-in page were later
redesigned as dark, photo-led pages without `SiteNav`, `Hero`, `FeatureGrid`, `Steps` or the product preview; see
"Public pages" in [design-system.md](design-system.md#sign-in-and-home-screens).

## 1. Summary

The web UI of Legacy Bridge was rebuilt on a new design system in `packages/ui-kit`, inspired by apollo.io and by two
pasted 21st.dev components (a dark SaaS landing hero and a shadcn billing history table). The templates could not be
installed as they are (no React, Tailwind or shadcn in this offline repository, and a strict Content Security Policy),
so their structure and behaviour were re-implemented as server-rendered hono/jsx components in a shadcn-style
`components/ui/` folder. Every signed-in page now uses one app shell with a sidebar, and the audit log views show
the chain status, cases and timelines in a clean form, while the security behaviour underneath is unchanged.

Work, in four steps on 2026-11-08 (the history was later squashed into one commit): the demo script without inline
style, the design system, the app shell with console, sign-in and approvals, then the audit log views, the
assistant and the landing page.

## 2. What the templates do

### `saa-s-template.tsx` (dark SaaS landing hero)

- A fixed top navigation bar with a blurred, semi-transparent background, the logo on the left, centred links and
  "Sign in" and "Sign up" buttons on the right.
- A mobile menu that opens and closes through React state (`useState`) and a hamburger button.
- An announcement pill above the headline ("New ... Read more").
- A large headline with a gradient text line, a short sub-text and a gradient call-to-action button. The port
  drops both gradients: the headline is flat with a muted second line and the call to action is the primary button.
- A dashboard preview made of two images loaded from a CDN (Unsplash style URLs).
- The Poppins font loaded from Google Fonts.
- Keyframe animations defined in an inline `<style>` element.

### `settings64.tsx` (shadcn billing history table)

- A card with a title, a description and a shadcn `Table` (`TableHeader`, `TableRow`, `TableCell`).
- One row per invoice: date, description, amount and a `Badge` for the status `paid`, `pending` or `failed`, each
  with a lucide-react icon.
- A per-row download button built from a shadcn `Button` with `asChild` around a Next.js `Link`.
- A "View all" link under the table and an empty state when there are no invoices.
- All labels come in as props, so the component can be translated.

### apollo.io (inspiration only)

apollo.io contributed the overall product feel rather than code: a left sidebar app shell with grouped navigation,
a light grey canvas with white cards, KPI cards at the top of a page, and quiet tables with horizontal lines only,
tinted status badges and one clear action per row.

## 3. Can this codebase use them as they are?

No. The table lists what the templates expect and what this repository has.

| Template requirement                                            | State in this repository                                                               | Reason                                                                                                                  |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| shadcn project structure (`components.json`, `@/components/ui`) | Not present before; now `packages/ui-kit/src/components/ui/` without `components.json` | The shadcn CLI needs network access; the folder layout was adopted by hand                                              |
| Tailwind CSS                                                    | Not installed                                                                          | The npm registry is unreachable from the build environment; styles are plain CSS in `packages/ui-kit/src/css.ts`        |
| TypeScript                                                      | Yes, strict, ESM                                                                       | Already the stack (`.kiro/steering/tech.md`)                                                                            |
| React                                                           | Not installed                                                                          | Pages are server-rendered with hono/jsx (`/** @jsxImportSource hono/jsx */`), see `.kiro/specs/approval-ui/design.md`   |
| Next.js (`Link`, routing)                                       | Not installed and not needed                                                           | Routing is done by Hono in `packages/web/src/server/app.tsx`                                                            |
| lucide-react                                                    | Not installed                                                                          | Icons are inline SVG with Lucide path data in `packages/ui-kit/src/icons.tsx` (ISC licence, `THIRD_PARTY_NOTICES.md`)   |
| class-variance-authority                                        | Not installed                                                                          | Variants are a small typed function, `buttonClass()` in `packages/ui-kit/src/components/ui/button.tsx`                  |
| `@radix-ui/react-slot` (`asChild`)                              | Not installed                                                                          | Replaced by a separate `ButtonLink` component that renders an `<a>` with button styles                                  |
| Remote fonts (Google Fonts, Poppins)                            | Not allowed                                                                            | CSP `style-src 'self'` and `default-src 'none'` in `packages/web/src/server/app.tsx`; the UI uses the system font stack |
| Remote images (CDN dashboard screenshots)                       | Not allowed                                                                            | CSP `img-src 'self'`; the preview is a server-rendered HTML mock-up instead                                             |
| Inline `<style>` keyframes and React state for the menu         | Not allowed / not available                                                            | CSP forbids inline styles; animations live in `/assets/app.css`, the mobile menu is a native `<details>` element        |

## 4. Where the components live

All shared UI primitives are in `packages/ui-kit/src/components/ui/`, one file per component:
`app-shell.tsx`, `badge.tsx`, `button.tsx`, `callout.tsx`, `card.tsx`, `code-block.tsx`, `empty-state.tsx`,
`field.tsx`, `key-value.tsx`, `marketing.tsx`, `page-header.tsx`, `table.tsx`, `tabs.tsx`, `traffic-light.tsx`, with
the barrel `index.ts`. Icons are in `packages/ui-kit/src/icons.tsx`, tokens in `packages/ui-kit/src/tokens.ts` and the
stylesheet in `packages/ui-kit/src/css.ts`. Everything is imported from one path, `@legacy-bridge/ui-kit`.

Why a `components/ui` folder matters:

- The shadcn CLI writes every component into the folder that `components.json` maps to the `ui` alias, by default
  `components/ui`. Keeping that path means a later shadcn setup finds the expected place.
- It separates primitives (button, badge, table) from pages (`packages/web/src/server/*.tsx`), so a page never
  defines its own button style.
- One import path for every page keeps the look consistent and makes a change in one component visible everywhere.

## 5. Mapping: template piece to Legacy Bridge component

| Template piece                                     | Legacy Bridge component (`@legacy-bridge/ui-kit`)                                                                                                                                                | Where it is used                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Fixed blurred navigation                           | `SiteNav` (`marketing.tsx`)                                                                                                                                                                      | Landing page `/` (`packages/web/src/server/landing.tsx`)                                                   |
| React-state mobile menu                            | `<details>` menu in `SiteNav` and `AppShell`                                                                                                                                                     | Landing page; every signed-in page below 64rem                                                             |
| Announcement pill, gradient headline, gradient CTA | `Hero` with an optional bordered announcement label (the landing page does not use it), a flat headline whose second line is muted (`ui-hero-accent`) and a `primary` CTA; no gradients, no glow | Landing page                                                                                               |
| CDN dashboard images                               | Server-rendered product preview (approval card, masked `[[IBAN_20c2]]`, three audit lines)                                                                                                       | Landing page                                                                                               |
| Feature list and steps                             | `FeatureGrid`, `Steps`                                                                                                                                                                           | Landing page sections "How it works" and "Security"                                                        |
| Settings64 card table                              | `DataTable` (`table.tsx`) with header, badge, actions, footer and empty state                                                                                                                    | Approvals list, projects, issued tokens, pending writes, data map, audit cases, reveals, generated systems |
| Status badges paid / pending / failed              | `StatusBadge` with words such as approved, pending, rejected, denied, failed, expired                                                                                                            | Approvals, approval page, audit cases, case timeline, chain line page                                      |
| Per-row download button                            | `ButtonLink` with the download icon for the CSV and PDF exports in the audit page header (`DownloadLink` exists in ui-kit, but no page has a per-row download)                                   | `/audit` (exports filter by person, system, tool, policy and document number)                              |
| `Button asChild` + Next `Link`                     | `ButtonLink`                                                                                                                                                                                     | Every "Review", "Open" and navigation button                                                               |
| lucide-react icons                                 | `Icon` with Lucide path data                                                                                                                                                                     | Sidebar, badges, buttons, callouts                                                                         |
| Empty state                                        | `EmptyState`                                                                                                                                                                                     | "Nothing is waiting for a decision.", "No entries yet", "No case matches these filters."                   |
| Labels as props                                    | Every component takes its text as props                                                                                                                                                          | All pages                                                                                                  |
| apollo.io sidebar shell and KPI cards              | `AppShell`, `StatGrid`, `StatCard`, `PageHeader`, `TabNav`                                                                                                                                       | Every signed-in page                                                                                       |

The approval screen and the auditor view stay in the light audit mode (`<html data-mode="audit">`). The dark look of
the SaaS template is used only on the public landing page, because `.kiro/steering/product.md` asks for a sober audit
UI that auditors trust.

## 6. If you want the real shadcn and Tailwind stack later

This needs network access, which the build environment of this repository does not have. Next.js is not needed: a
Vite React app can sit on top of the existing JSON API (`/api/session`, `/api/approvals`, `/api/approvals/:id`,
`/api/approvals/:id/decision`, `/api/approvals/:id/reveal`, `/api/audit/chain`, `/api/audit/cases`,
`/api/audit/search`, documented in `.kiro/specs/approval-ui/design.md`). Writes send the `x-csrf-token` header that
`/api/session` returns.

```sh
cd packages
pnpm create vite@latest web-react --template react-ts
cd web-react
pnpm add tailwindcss @tailwindcss/vite
# vite.config.ts: import tailwindcss from '@tailwindcss/vite' and add tailwindcss() to plugins
# src/index.css: @import "tailwindcss";
# tsconfig.json and tsconfig.app.json: "baseUrl": ".", "paths": { "@/*": ["./src/*"] }; vite.config.ts: alias '@' -> ./src
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add table badge button
pnpm add lucide-react
```

(npm users write `npm create vite@latest web-react -- --template react-ts`; pnpm passes the flag without `--`.)

Keep the CSP strict when you do this:

- Self-host fonts (put the font files next to the build output); do not link Google Fonts.
- No CDN or Unsplash images; ship images with the build or render the preview as HTML.
- Serve the production build (`pnpm build`) from the same origin; the Vite dev server injects inline styles.
- Do not relax `style-src 'self'`, `img-src 'self'` or `frame-ancestors 'none'` in `packages/web/src/server/app.tsx`.

## 7. What Legacy Bridge offers on top of a template

A template gives a look. Everything below is behaviour that the screens display but do not implement; each item
names the file or command that enforces it.

### Gatekeeper

Cedar policies decide every call, default deny: when no policy permits, the decision reason is
"no policy permits this (default deny)" (`packages/gatekeeper/src/policy.ts`, `isAuthorized` from
`@cedar-policy/cedar-wasm/nodejs`). Reads that a policy permits run at once; writes need a consumed approval or the
outcome is blocked with "write without approval" (`packages/gatekeeper/src/gatekeeper.ts`). Operations whose
classification nobody confirmed count as `critical` (`effectiveClassification` in `packages/ir/src/index.ts`).

### Four-eyes approval

The approval store refuses a decision when `approver === principal` ("You cannot approve your own request", in
`packages/gatekeeper/src/approvals.ts`) and also when the approver issued the token the request was made with. There
is no flag or code path that skips it. Corrections above a threshold need a second approver. The approval page shows
"A different person must decide." to the requester.

### PII Guard

Personal values reach the agent as session-bound placeholders such as `[[IBAN_20c2]]`, derived with HMAC-SHA-256
under a per-session key (`packages/pii-guard/src/placeholder.ts`, `packages/pii-guard/src/session.ts`). A placeholder
from another session or an unknown one blocks the call. Clear values only appear where a Cedar policy permits
`readSensitive`. On the approval screen a person can reveal one value behind the Cedar action `revealSensitive`
(`revealValue` in `packages/web/src/server/sensitive.ts`); every reveal, allowed or refused, is written to the Audit
log as `pii-revealed` or `pii-reveal-denied` before the value is sent, and reveals are rate-limited
(`DEFAULT_REVEAL_RATE_LIMIT`, burst 10 and 6 per minute, `packages/web/src/server/app.tsx`).

### Audit log

- Two entries per call, `intent` before and `outcome` after, sharing a `correlationId`
  (`packages/gatekeeper/src/gatekeeper.ts`). Intent entries hold the principal, agent, tool, system, description hash,
  the agent's intent (pseudonymised), parameters as placeholders or fingerprints, the policy decision and the
  approval; outcome entries hold the status, the document number and a SHA-256 response hash.
- Fail-closed: if the intent entry cannot be written, the call is refused ("no entry, no action",
  `packages/gatekeeper/src/gatekeeper.ts`). A filter from the PII Guard runs before hashing; if it throws, nothing is
  written (`packages/audit-log/src/log.ts`).
- Hash chain: SHA-256 over the canonical JSON of each entry without its hash, linked by `prevHash`
  (`packages/audit-log/src/log.ts`, `packages/audit-log/src/canonical.ts`). `bridge verify` recomputes the chain,
  checks the anchor signatures with the public key and prints the first broken entry
  (`packages/cli/src/index.ts`).
- Anchors: `bridge anchor` signs the current chain head with Ed25519 (`packages/audit-log/src/anchor.ts`), so a
  replacement of the whole file is detected.
- PII next to the chain: personal values are encrypted with AES-256-GCM and one key per data subject; GDPR erasure
  destroys the key (`shred`, crypto-shredding) and the chain stays verifiable (`packages/audit-log/src/vault.ts`).
- In the UI: `/audit` runs `AuditLog.verify()` on every page and prints "Chain intact" or "Chain broken at line n"
  as words, with the newest anchor and the head hash. The web view compares anchors with the chain; anchor
  signatures are checked by `bridge verify` only, because the web process does not load the public key. Cases show a
  timeline of intent, approval, outcome and reveal events with a link to each raw chain line. CSV and PDF exports
  (`/audit/export.csv`, `/audit/export.pdf`) use the same filters; CSV cells are protected against formula injection
  (`docs/threat-model.md`, auditor view). Only the `auditor` role can open these pages.
- A broken chain is described by the kind of break `verify()` found (`breakKind` in
  `packages/web/src/server/audit.ts`): a changed line, a gap in the sequence (removed, inserted or moved entry), a
  broken `prevHash` link, an unreadable line, or a file that no longer matches its signed daily anchor. In the anchor
  case every line of the file is shown as unverified, including the lines before the anchored entry, and no page
  links to a line that is not in the file.
- The console Host page lists issued tokens from the project's audit log (time, label, person, groups, issuer; never
  the token). Approvers and auditors see all of them; requesters see only their own.

### Data map

`bridge data map` (`packages/cli/src/data-map.ts`) and the console page `/projects/<id>/data-map` list, per tool, the
data categories, the sensitive and unconfirmed fields and the Cedar policies that permit the call or clear values.

### Kill switch

`bridge block <tool>` refuses every call of one tool, `bridge block --writes` blocks all writes while reads keep
working, `bridge release` lifts it (`packages/cli/src/gate.ts`, state in `packages/gatekeeper/src/kill-switch.ts`). The
console host page has the same switch in a danger zone (`POST /projects/:id/kill-switch`, approvers only).

### Hosted MCP endpoint and no token passthrough

`bridge serve --http` and the console host page accept only bearer tokens issued for their own audience
(`bridge:<system>` or `bridge:project:<id>`); tokens for another audience are rejected (`packages/runtime/src/http.ts`).
Tokens are shown once and stored as SHA-256 hashes (`packages/runtime/src/host.ts`, `bridge token issue` in
`packages/cli/src/serve.ts`). Adapters get only a pseudonymous principal and use their own credentials; the agent's
token never reaches a legacy system (`packages/runtime/src/adapter.ts`).

### Security headers

`packages/web/src/server/app.tsx` sends `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` and `x-content-type-options: nosniff`.
Every form carries a CSRF token and is checked for same origin (`csrfOk`). The redesign kept this policy unchanged:
the UI uses no inline styles, no inline scripts and no remote assets, and `packages/web/test/click-through.test.ts`
asserts that for every page it crawls.

### Accessibility

- WCAG AA contrast for 38 text colour pairs and 3:1 for 9 non-text pairs in both modes
  (`packages/ui-kit/test/tokens.test.ts`).
- A static checker (`checkHtml()` in `packages/ui-kit/src/a11y.ts`) runs on the rendered pages in the web tests:
  labels, table headers, landmarks, unique ids, link and button names.
- Visible keyboard focus, a "Skip to content" link, `aria-current` on the current sidebar item and tab.
- Status is never colour-only: every badge prints its word ("approved", "denied", "Chain intact").
- Pages are server-rendered HTML and every form posts without JavaScript, including reveal and decision. Two scripts
  add progressive enhancement. `/assets/approve.js` shows the Copy buttons of code blocks, marks edited rows on the
  approval page, asks for a reason before a reject is sent, and reveals one masked value in place with a `fetch` POST
  that carries the CSRF token (the server asks Cedar and writes the reveal event first, exactly as for the form
  post). `/assets/flow.js` reveals the build flow stages one after another and polls `flow.json` (statuses and counts
  only) while stages are open.
- Motion only under `prefers-reduced-motion: no-preference` (asserted in `packages/ui-kit/test/ui.test.ts`).

## 8. Page by page

Screenshots in `docs/demo/screens/` still show the old UI until you rerun `pnpm demo:screens` (see section 9). The
file names stay the same.

| Route                              | What changed                                                                                                       | Screenshot                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `/`                                | New dark landing page for visitors who are not signed in; signed-in people are redirected as before                | None (not part of `demo:screens`)                                                |
| `/login`                           | Split layout with the product promise and one radio card per demo person                                           | None                                                                             |
| `/approvals`                       | Card table with status badges, pending count in the sidebar, empty state                                           | None                                                                             |
| `/approve/:id`                     | Two columns: change summary, parameters, dry run, untrusted data; sticky decision card with the four-eyes sentence | `04`, `07` to `12`, `31-dark-payroll-approval`, `33-narrow-procurement-approval` |
| `/audit`                           | Chain integrity card, KPI cards, filter and search toolbar, case table with status and Open link, CSV/PDF export   | `14-traceability-audit-home`, `34-narrow-audit-home`                             |
| `/audit` on a tampered copy        | Alert at the top naming the first broken line, what it means and the next step                                     | `16-traceability-tampered-copy-audit`                                            |
| `/audit/case/:id`                  | Timeline of intent, approval, outcome and reveals, summary and source cards, approved parameters, reveals table    | `15-traceability-audit-case`                                                     |
| `/audit/line/:n`                   | Every recorded field, previous hash and hash, callout for broken or later lines, raw line                          | `17-traceability-tampered-line`                                                  |
| `/projects`                        | KPI cards and a projects table                                                                                     | `29-hosted-projects`                                                             |
| `/projects/new`                    | Upload card with a drop field and a target system fieldset                                                         | `19-hosted-upload-form`                                                          |
| `/projects/:id`                    | Project tabs (fixes the run-together links), KPI cards, IR card, operations and fields tables                      | None                                                                             |
| `/projects/:id/flow`               | Vertical stepper of the eight stages                                                                               | `20` to `23`, `26`, `28`, `30-dark-flow`, `32-narrow-flow`                       |
| `/projects/:id/data-map`           | KPI cards and a data map table with category and policy badges                                                     | None                                                                             |
| `/projects/:id/host`               | Endpoint card, client configuration with copy button, tokens, issued tokens, pending writes, kill switch           | `24-hosted-endpoint-started`, `25-hosted-token-issued`                           |
| `/projects/:id/audit`              | Compact chain card and case table of the project's own Audit log                                                   | None                                                                             |
| `/assistant`, `/assistant/:system` | Page header, upload card, generated systems table, KPI cards, operations table                                     | None                                                                             |

Screenshots `01`, `02`, `03`, `05`, `06`, `13`, `18` and `27` show the SAP mock, files, MCP results or the terminal,
not the web UI, so they do not change.

## 9. How to see it

```sh
pnpm install
pnpm demo:stack        # prints every URL; console at http://localhost:4749/projects
```

Open http://localhost:4749/ signed out to see the landing page. Sign in with the dev login as **alice** (requester),
**bob** or **carol** (approvers) or **erin** (auditor); erin sees the Audit log in the sidebar.

To refresh the screenshots, run `pnpm demo:screens` on your Mac with Google Chrome installed (`CHROME_PATH`
overrides the binary). The build sandbox cannot run headless Chrome, so the screenshots in `docs/demo/screens/` were
not regenerated and still show the old UI.

## 10. Known limitations

- Screenshots were not regenerated (headless Chrome aborts in the sandbox); run `pnpm demo:screens` locally.
- No Playwright or axe run: both cannot be installed offline. Accessibility is covered by the static checker and the
  contrast tests only.
- No React, Tailwind or shadcn port was done; section 6 describes how to do it later.
- No per-case export: exports filter by person, system, tool, policy and document number, not by case.
- The landing page, the sign-in page and the assistant are not part of `demo:screens`.
