# Design system

The Legacy Bridge design system lives in `packages/ui-kit` and is shown on the public, read-only page
[`/design-system`](../packages/web/src/server/design-system.tsx) of the web server (`?mode=dark` for the dark mode,
`?range=24h|7d|30d|all` for the example time range). This document records the reference research behind it, the
principles, the tokens with their measured contrast, the component catalogue and the constraints that shaped it.

## 1. Purpose and scope

One design system serves every screen: the console (projects, build flow, hosting), the approval screen, the auditor
view, the generator assistant, the landing page and the two apps (`apps/procurement`, `apps/payroll`). The dashboard
part added in FEAT-003 brings KPI cards, charts, bar lists, ranked tables, facet filters and an activity feed in the
manner of analytics products such as Profound.

The visual reference is Profound ([tryprofound.com](https://www.tryprofound.com)): near-black and white, monochrome,
flat, hairline borders, ink or white primary buttons, small medium-weight UI type, large tight-tracked numbers and
colour only inside data and status. We follow that look without copying anything from it (section 2.1).

There are no gradients in any mode: no linear, radial or conic gradient, no gradient text and no glow.
`flatSurfaceFindings()` in `packages/ui-kit/src/css-lint.ts` fails the tests if a stylesheet adds one.

Two modes exist:

- **audit** (light, the default): white cards with hairline borders on a `#fafafa` canvas, ink `#0a0a0a` text and
  ink primary buttons. Auditors must trust it, so it has no gradients, no decorative shadows, no decorative motion and
  every status is a printed word.
- **dark**: `#000000` canvas, `#0a0a0a` cards and pure grey panels without any tint, white primary buttons with ink
  text, for demo surfaces and wall displays. It has no gradients either, and the mode changes nothing about meaning.

The showcase page reads no audit log, approval store or session. Every number, name and event on it is invented, and
personal values appear only as placeholders such as `[[IBAN_20c2]]`. It opens with the principles (section 3), then
shows the example dashboard, every token group and every component; each section starts with an "On this page" list
of links, and each token group and component specimen has its own anchor (for example `#foundation-motion` or
`#component-button`).

## 2. Reference research

We studied the products below for patterns. No code, assets, logos, icons or fonts were copied from any of them. The
components are our own server-rendered implementations, the colours are our own tokens, and no font is downloaded
(the stack names Inter first, which is used only when it is installed locally, then the system fonts).

### 2.1 Profound

Links: [tryprofound.com](https://www.tryprofound.com) and the
[activity logs documentation](https://docs.tryprofound.com/platform-config/activity-logs/about).

Profound is the visual reference for the whole system. What it does: near-black, monochrome, flat surfaces with white
and grey type and hairline borders; no gradients and no decorative shadows; white or ink primary buttons; small
medium-weight UI type and large numbers with tight tracking; colour appears only in data. The "Command Center" preview shows big KPI numbers with a small label, a time-series line chart with compact y
ticks (300K, 200K, 100K, 0), first and last dates on the x axis, an "All time" range selector, a horizontal bar list
("Agent usage by category") on a 0 to 100 scale, a ranked "Power users" leaderboard and an "Active users" area chart.
Activity logs list action, user, IP, category and time, offer filters with live counts and export exactly what the
filters show.

What we adopted:

- Monochrome, flat chrome with colour only for data and status (`MetricCard`, `LineChart`, `BarList`): hairline
  borders instead of shadows, no gradients, neutral badges with a small status dot.
- Ink primary buttons in light mode and white primary buttons in dark mode (`accent` equals the ink colour).
- Large tabular KPI numbers in medium weight with tight tracking, a muted label and a coloured change
  (`MetricCard`, `DeltaBadge`); no icon tiles.
- Compact tick labels (`formatCompact`: 4.1K, 300K) and first/last x labels (`xLabelIndexes`).
- The range selector as a segmented control of links (`SegmentedControl`: 24h, 7d, 30d, All time).
- The bar list with the label on the bar and the value on the right (`BarList`), the leaderboard (`RankedTable`).
- Filters with live counts that are links, so the URL holds the filter (`FacetFilter`).
- The dark mode tuned to pure greys (canvas `#000000`, card `#0a0a0a`, panel `#141414`, line `#242424`).

What we did not adopt and why:

- The marketing vocabulary (visibility score, share of voice, sentiment): our metrics are tool calls, approvals,
  blocked calls and chain status.
- Showing IP addresses of people next to their names: the audit rules allow pseudonyms and placeholders only.
- The enterprise trust row (RBAC, SCIM, SOC 2, SSO badges): we do not claim certifications we do not have.
- Client-side interactive charts with hover tooltips: our CSP forbids inline scripts and we ship no chart library;
  every chart prints its numbers in a table instead.

### 2.2 Linear

Link: [How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui).

What it does: an inverted-L frame (sidebar plus header) controls the main view; less visual noise, icons and labels
aligned exactly, denser navigation; themes generated from three inputs (base colour, accent, contrast) in the LCH
colour space, which also yields a high-contrast theme; the accent is kept out of the neutrals; darker text in light
mode, lighter text in dark mode.

What we adopted:

- The inverted-L `AppShell`: sidebar with grouped navigation and a top bar with context and actions.
- One primary colour, kept out of the status colours; neutrals in dark mode carry no tint at all.
- Density: `DashboardGrid dense` and tight card paddings for overviews.
- High contrast for text: ink is `#0a0a0a` on white (19.80:1) and `#ededed` on near-black (16.91:1).

What we did not adopt and why:

- Runtime theme generation from three inputs: two fixed, tested modes are easier to audit, and every pair is checked
  by `contrastFindings()` and `dataVizFindings()` in the tests.
- Custom themes per person: the audit view must look the same for every reviewer.

### 2.3 Vercel Geist

Links: [Geist colours](https://vercel.com/geist/colors) and [Geist typography](https://vercel.com/geist/typography).

What it does: 10-step colour scales with one fixed meaning per step (backgrounds 100 to 300, borders 400 to 600,
high-contrast backgrounds 700 and 800, secondary text 900, primary text 1000); two page backgrounds; each border
drawn once; translucent shadows. Type tokens bundle size, line height, letter spacing and weight (heading-32 to
heading-14, label-14 to label-12 with a tabular variant, copy-14 and copy-13, mono labels).

What we adopted:

- One fixed meaning per neutral step (`NEUTRAL_STEPS`).
- Named text styles that bundle size, line height, weight and tracking (`TYPE_STYLE_NAMES`, `.ui-text-<name>`).
- Tabular numbers for every figure (`font-variant-numeric: tabular-nums` in metrics, tables and charts).
- Borders drawn once (hairline `line`). Geist's translucent shadows were dropped: one overlay shadow remains, for
  floating menus only (`shadow-overlay`).

What we did not adopt and why:

- The Geist font: we load no web fonts (CSP and offline install); Inter is used when installed locally, otherwise the
  system stack.
- The 10-step scale: we use the 12-step Radix layout, which adds steps for app backgrounds.

### 2.4 Radix Colors

Link: [Understanding the scale](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale).

What it does: 12-step scales: 1 and 2 app and subtle backgrounds, 3 to 5 component backgrounds (normal, hover,
pressed), 6 subtle borders, 7 interactive borders and focus rings, 8 hovered borders, 9 and 10 solid backgrounds, 11
low-contrast text, 12 high-contrast text.

What we adopted:

- The 12-step neutral scale and its step roles (section 4.1). Step 1 equals `bg`, step 11 `muted`, step 12 `ink`.

What we did not adopt and why:

- The Radix hue scales and their CSS files: our status colours are a small named set (`ok`, `warn`, `bad`, `info`)
  with tinted backgrounds, which is all the product needs.

### 2.5 Stripe

Link: [Designing accessible color systems](https://stripe.com/blog/accessible-color-systems).

What it does: colours are picked in a perceptual space (CIELAB) so every hue has the same lightness per step; text
colours pass 4.5:1 on white and on the lightest tint of any hue; steps far enough apart pass for small text, fewer
steps suffice for icons and large text; badges shift background and text by one level.

What we adopted:

- Measured contrast for every text and non-text pair (`TEXT_PAIRS`, `NON_TEXT_PAIRS`, `contrastFindings()`), with a
  test that fails when a pair drops below 4.5:1 or 3:1.
- Status text on its own tint (`ok` on `okBg` and so on) as a tested pair, used by badges and callouts.

What we did not adopt and why:

- A full perceptual palette generator: our palette is small and fixed, so measuring each pair is simpler and exact.

### 2.6 IBM Carbon data visualisation

Link: [Carbon colour palettes](https://www.carbondesignsystem.com/data-visualization/color-palettes/).

What it does: a categorical palette applied strictly in a fixed order chosen so neighbours contrast well; monochrome
sequential palettes for ordered data (darkest means largest in light themes, lightest in dark themes); alert colours;
never encode meaning with gradients.

What we adopted:

- The method, not the colours: a fixed series order, monochrome sequential ramps, and no gradient that carries meaning.
- A dash pattern per line series so lines stay apart without colour.

What we did not adopt and why:

- The Carbon hex values and their purple-first order: on a monochrome, Profound-style page a purple first series
  reads as decoration. Our own palette starts with the ink colour (section 4.2).
- Carbon components and the IBM Plex font.
- The alert palette as chart colours: status colours stay reserved for status, never for series.

### 2.7 Tremor

Link: [Tremor blocks](https://blocks.tremor.so/).

What it does: dashboard block families (KPI cards in many variants, bar charts, chart tooltips, chart compositions,
form layouts, banners), every block in light and dark mode from one theme.

What we adopted:

- Composition by blocks: `MetricGrid` of `MetricCard`s, chart cards in a 12-column `DashboardGrid`
  (`DashboardCell` spans 3, 4, 6, 8, 12), a `SectionHeader` with actions.
- Every block in both modes from one set of CSS variables.

What we did not adopt and why:

- React, Tailwind and Recharts, on which Tremor is built: they cannot be installed offline and would need inline
  styles and client scripts that our CSP forbids.
- Hover tooltips: replaced by a visible data table under every chart.

### 2.8 WorkOS audit logs

Link: [WorkOS audit logs](https://workos.com/docs/audit-logs).

What it does: an audit event has an action, `occurred_at`, an actor (type and id), targets (type and id) and a
context (location, user agent); export to CSV; retention is configurable.

What we adopted:

- The `ActivityEvent` shape of `ActivityFeed` (action, occurredAt, actor, targets, context, status).
- CSV export of the filtered auditor view and retention as configuration (already in `packages/web` and the audit
  rules).

What we did not adopt and why:

- Their hosted event store: our audit log is a local hash-chained JSONL file with signed daily anchors.
- Clear user names and locations in events: our events carry pseudonyms and placeholders only.

## 3. Principles

1. **No gradients anywhere.** No gradient fills, no gradient text and no glow, in light and dark mode alike. The
   stylesheet lint (`flatSurfaceFindings()`) rejects them.
2. **Flat surfaces: hairline borders, no decorative shadows; colour only for status and data.** Cards, buttons,
   inputs and badges are separated by a 1px `line` border. Only floating menus carry `shadow-overlay`. Series colours
   come from the chart palette, status colours only mean status.
3. **Monochrome chrome.** Sidebar, top bar, cards, tables and the selected navigation item use the neutral scale.
   Nothing is coloured for decoration and no icon sits in a tinted tile.
4. **Ink primary action.** `accent` equals the ink colour: ink buttons with white text in audit mode, white buttons
   with ink text in dark mode. Links and the current item use ink or a neutral background. Only the keyboard focus
   ring is blue.
5. **Density.** Small medium-weight labels, 2rem controls, tight cards, a 12-column grid; `DashboardGrid dense` for
   overviews and wall displays.
6. **Tabular numbers.** Every figure uses tabular digits and compact formatting (`formatCompact`, `formatNumber`,
   `formatPercent`, `formatDelta`), right-aligned in tables. KPI values are large, medium weight, tracked tight.
7. **Every chart has a text and a table alternative.** Charts render a one-sentence summary for screen readers
   (`describe*` helpers) and a data table with every value. The SVG is decorative.
8. **Status is always a word plus colour.** `StatusBadge`, `DeltaBadge` and `Meter` print the word or number; the
   colour dot only repeats it (WCAG 1.4.1).
9. **The audit view stays sober.** No gradients, no motion that carries meaning, the same look for every reviewer.

The showcase page shows a short version of these rules as a plain list with hairline dividers.

### Sign-in and home screens

- **Public pages (`/` and `/login`).** Dark mode, in the manner of documentary-photo sites such as helsing.ai: one
  full-bleed photo per section, large calm headlines in regular weight with tight tracking (display sizes only on
  `.public-hero-title`, `.public-statement` and `.public-title`), a small muted label above each title, 1px `line`
  hairlines, generous vertical space (8rem to 11rem per section) and one or two sentences per block. Monochrome: no
  accent colour, no icons, no cards, no gradients, no glow, no blur and no shadow. The styles live in
  `packages/web/src/server/public-style.ts` (`PUBLIC_CSS`, section 7 of `APP_CSS`).
- **Text on photos.** Text never sits on a bare photo and never on a gradient overlay. Every photo that carries text
  gets one flat scrim, `rgba(0, 0, 0, .6)` (`SCRIM`), drawn by `.public-photo::after`; text on it uses only
  `#ffffff` (`ON_SCRIM`) or `#ededed` (`ON_SCRIM_SOFT`), never `muted`. Under the scrim a pure white pixel becomes
  `#666666`, so the worst case is 5.74:1 for `#ffffff` and 4.90:1 for `#ededed`. A property-based test in
  `packages/web/test/public-pages.test.ts` checks 4.5:1 for both colours over any pixel colour. The three feature
  photos carry no text; their text sits next to them on the solid canvas.
- **Photos.** Optimised JPEGs in `packages/web/assets/homepage/` (a large and a small variant each, with `srcset` and
  `sizes`), served by `GET /assets/images/:name` from a fixed table in `images.ts` (no path from the URL reaches the
  file system), as `image/jpeg` with `cache-control: public, max-age=31536000, immutable` and a content hash in the
  URL (`?v=`). Every `<img>` has `width` and `height`, a meaningful `alt` (`alt=""` for the decorative sign-in photo)
  and `loading="lazy"` except the hero. The CSP stays `img-src 'self'`.
- **Landing page (`/`).** A full-viewport hero photo (mainframe aisle) with the promise as the only h1, one sentence
  and two buttons ("Sign in", "Build your own app"); one statement in display size; three photo-led sections that
  alternate sides (vault: Gatekeeper, archive: Audit log, review desk: PII Guard); "How it works" as three numbered
  steps under hairlines; the template message (one template, very different apps; the two example apps are described
  by what they do, so the core holds no app terms); a quiet footer with "not affiliated with SAP SE". The navigation
  scrolls with the page, so it needs no blurred backdrop.
- **Sign-in (`/login`).** The same dark language: the form column first on the solid `bg` (brand link, "Sign in" in
  regular weight, one muted line, one bordered person list, password, one full-width primary button), then the
  review-desk photo under the scrim with the promise, one lead line and what each role can do. The checked person has
  a neutral fill and a 2px ink edge. Form fields, `POST /login`, dev login and the error and password variants are
  unchanged.
- **Start page (`/projects`).** One page description (no second lead paragraph). Once projects exist, two stat cards
  without icons ("Running endpoints", "Open confirmations": label, large tabular value, muted hint) sit above the
  projects table; the table shows the project count, so there is no project-count card. Source and open confirmations are plain text;
  a 6px warn dot appears next to the counts only when something waits for a person. Without projects the page shows
  one flat empty state with a hairline border, a plain muted icon and one primary action instead of an empty table.

## 4. Tokens

All tokens live in `packages/ui-kit/src/tokens.ts` (`TOKENS.audit`, `TOKENS.dark`) and reach CSS as custom
properties (`--color-*`, `--neutral-*`, `--chart-*`, `--seq-*`, `--type-*`, `--font-size-*`, `--weight-*`,
`--space-*`, `--radius*`, `--shadow-*`, `--motion-*`, `--layer-*`). `:root` is audit mode; `data-mode="dark"` on any
element switches its subtree. Ratios below are measured with the WCAG 2.2 formula (`contrastRatio`) and are also
printed on the showcase page.

Both stylesheets (`UI_CSS` in `packages/ui-kit/src/css.ts` and `APP_CSS` in `packages/web/src/server/assets.ts`) are
checked by `cssTokenFindings()` (`packages/ui-kit/src/css-lint.ts`): every `var()` must be defined, and font sizes,
weights, radii, durations and z-index values must come from the tokens below, also inside the `font` shorthand. Only
the four display sizes of the landing headlines (2.25rem, 2.5rem, 3.5rem, 4.5rem) stay literal, and only on
`DISPLAY_SELECTORS`. Transitions and animations must sit inside
`@media (prefers-reduced-motion: no-preference)`.

### 4.1 Neutral scale

| Step | Meaning                                                     | Audit     | Ratio on step 1 | Dark      | Ratio on step 1 |
| ---- | ----------------------------------------------------------- | --------- | --------------- | --------- | --------------- |
| 1    | app background, card surface                                | `#ffffff` | -               | `#0a0a0a` | -               |
| 2    | subtle background: table headers, code blocks, striped rows | `#fafafa` | 1.04:1          | `#141414` | 1.07:1          |
| 3    | component background: chips, segmented control track        | `#f2f2f2` | 1.12:1          | `#1a1a1a` | 1.14:1          |
| 4    | hovered component background                                | `#efefef` | 1.15:1          | `#1f1f1f` | 1.20:1          |
| 5    | pressed or selected component background, hairline borders  | `#ebebeb` | 1.19:1          | `#242424` | 1.28:1          |
| 6    | subtle borders and separators, chart grid lines             | `#e0e0e0` | 1.32:1          | `#2e2e2e` | 1.46:1          |
| 7    | interactive borders                                         | `#c7c7c7` | 1.69:1          | `#3d3d3d` | 1.82:1          |
| 8    | hovered borders, chart axis lines                           | `#a3a3a3` | 2.52:1          | `#525252` | 2.53:1          |
| 9    | solid backgrounds, placeholder bars                         | `#8a8a8a` | 3.45:1          | `#737373` | 4.18:1          |
| 10   | hovered solid backgrounds                                   | `#7a7a7a` | 4.29:1          | `#878787` | 5.51:1          |
| 11   | secondary text and icons (4.5:1 on steps 1 and 2)           | `#666666` | 5.74:1          | `#a1a1a1` | 7.66:1          |
| 12   | primary text and icons                                      | `#0a0a0a` | 19.80:1         | `#ededed` | 16.91:1         |

### 4.2 Chart palette (categorical)

Applied strictly in this order. Series 1 is the ink colour, so a chart with one series stays monochrome, like the
rest of the page. Series 2 to 7 are muted, evenly bright hues (blue, teal, amber, rose, violet, green) picked so
neighbours differ in hue; series 8 is a mid grey for "other". The ratio is the lowest against `bg`, `panel` and
`canvas`; WCAG 1.4.11 needs 3:1, and `dataVizFindings()` fails the tests below that. No series uses a gradient fill.

| Token   | Audit     | Lowest ratio | Dark      | Lowest ratio |
| ------- | --------- | ------------ | --------- | ------------ |
| chart-1 | `#0a0a0a` | 18.97:1      | `#ededed` | 15.74:1      |
| chart-2 | `#2b6de0` | 4.61:1       | `#5b9bff` | 6.65:1       |
| chart-3 | `#0e8a7e` | 4.06:1       | `#2fc2b0` | 8.30:1       |
| chart-4 | `#b26b00` | 4.03:1       | `#e8a33d` | 8.54:1       |
| chart-5 | `#d1365d` | 4.58:1       | `#f2668b` | 6.18:1       |
| chart-6 | `#7347d6` | 5.59:1       | `#a68cf5` | 6.75:1       |
| chart-7 | `#2f8a3b` | 4.17:1       | `#5fc46a` | 8.41:1       |
| chart-8 | `#8a8a8a` | 3.31:1       | `#8f8f8f` | 5.70:1       |

Series 5 (rose) and series 7 (green) share hue families with the `bad` and `ok` status colours. A chart with five or
more series can therefore show a series that reads as "bad" or "good". Do not place such a chart next to status
colours without a legend, and keep charts that sit beside status badges or meters to four series or fewer.

### 4.3 Sequential palette

A pure grey ramp, smallest value first. Light mode: darker means more; dark mode: lighter means more. The low steps
do not reach 3:1, so a cell coloured with them always prints its value. Ratio on `bg`.

| Token | Audit     | Ratio   | Dark      | Ratio   |
| ----- | --------- | ------- | --------- | ------- |
| seq-1 | `#ebebeb` | 1.19:1  | `#262626` | 1.31:1  |
| seq-2 | `#c2c2c2` | 1.78:1  | `#4d4d4d` | 2.34:1  |
| seq-3 | `#8f8f8f` | 3.23:1  | `#7a7a7a` | 4.61:1  |
| seq-4 | `#5c5c5c` | 6.69:1  | `#ababab` | 8.62:1  |
| seq-5 | `#1f1f1f` | 16.48:1 | `#e0e0e0` | 15.00:1 |

### 4.4 Surfaces, text, accent and status

Ratio on `bg` (the card surface). Text tokens need 4.5:1, `control` and `focus` need 3:1. `accent` equals the ink
colour, so the primary button is ink on white in audit mode and white on ink in dark mode (`onAccent` on `accent`:
19.80:1 in both modes). The focus ring is the only blue in the chrome.

| Token   | Meaning                             | Audit     | Ratio   | Dark      | Ratio   |
| ------- | ----------------------------------- | --------- | ------- | --------- | ------- |
| canvas  | app background behind cards         | `#fafafa` | 1.04:1  | `#000000` | 1.06:1  |
| bg      | cards, tables, inputs               | `#ffffff` | -       | `#0a0a0a` | -       |
| panel   | table headers, code, hover          | `#fafafa` | 1.04:1  | `#141414` | 1.07:1  |
| line    | hairline borders, drawn once        | `#ebebeb` | 1.19:1  | `#242424` | 1.28:1  |
| control | form control borders                | `#8a8a8a` | 3.45:1  | `#737373` | 4.18:1  |
| muted   | secondary text                      | `#666666` | 5.74:1  | `#a1a1a1` | 7.66:1  |
| ink     | primary text                        | `#0a0a0a` | 19.80:1 | `#ededed` | 16.91:1 |
| accent  | primary action, links, current item | `#0a0a0a` | 19.80:1 | `#ffffff` | 19.80:1 |
| focus   | keyboard focus ring                 | `#0060df` | 5.62:1  | `#52a8ff` | 7.92:1  |
| ok      | success, approved, intact           | `#0f7b4b` | 5.31:1  | `#3fc98a` | 9.36:1  |
| warn    | pending, waiting, near a limit      | `#9a4a00` | 6.26:1  | `#f0b452` | 10.71:1 |
| bad     | blocked, rejected, broken chain     | `#c0283f` | 5.81:1  | `#ff6b7f` | 7.22:1  |
| info    | masked value, hint                  | `#2459c9` | 6.27:1  | `#6ea8ff` | 8.21:1  |

Each status colour also has a tint (`okBg`, `warnBg`, `badBg`, `infoBg`) on which its text passes 4.5:1 (audit: ok
4.97:1, warn 5.84:1, bad 5.27:1, info 5.73:1; dark: ok 8.13:1, warn 9.30:1, bad 6.57:1, info 7.22:1). Badges use the card background (`bg`) with a `line` border and ink text; only the dot carries the tone. An `accent` badge without an icon gets an ink dot, so it is distinct from a `neutral` badge (muted text, no dot). The plain `.ui-badge-dot` of `StatusBadge` has its own CSS rule, apart from the `:has()` selectors, so a browser without `:has()` still draws it.

Buttons: `default` and `secondary` keep the quiet `line` hairline (about 1.2:1, the label identifies the control),
`outline` has a `control` border (3.45:1 on `bg`) that turns ink on hover, so the two variants look different
without hovering. The current navigation item (sidebar) has the `neutralBg` fill, ink text and a
2px ink edge on its left; NON_TEXT_PAIRS checks ink against `neutralBg`, `sidebar` and `canvas` at 3:1.

The background of untrusted legacy text (`untrustedBg`) is `#fafafa` in audit mode and `#111111` in dark mode, a pure
grey like every other dark surface. A test in `packages/ui-kit/test/dashboard-tokens.test.ts` checks that every dark
surface token and every neutral step has equal red, green and blue values.

### 4.5 Type scale

Inter first when it is installed locally, then system fonts (`ui-sans-serif, system-ui, ...` and
`ui-monospace, ...`); nothing is downloaded. Sizes in rem, so they follow the browser
font size. Use the class `.ui-text-<name>` or the variables `--type-<name>-size|line|weight|tracking`.

| Style        | Size     | Line height | Weight | Tracking | Use                        |
| ------------ | -------- | ----------- | ------ | -------- | -------------------------- |
| `heading-32` | 2rem     | 2.5rem      | 600    | -0.035em | page title on wide screens |
| `heading-24` | 1.5rem   | 2rem        | 600    | -0.03em  | page title                 |
| `heading-20` | 1.25rem  | 1.625rem    | 600    | -0.02em  | section title              |
| `heading-16` | 1rem     | 1.5rem      | 500    | -0.01em  | card title                 |
| `heading-14` | .875rem  | 1.25rem     | 500    | -0.01em  | small card title           |
| `label-14`   | .875rem  | 1.25rem     | 400    | 0        | most UI text               |
| `label-13`   | .8125rem | 1rem        | 400    | 0        | table cells, filters       |
| `label-12`   | .75rem   | 1rem        | 400    | 0        | axis ticks, captions       |
| `copy-16`    | 1rem     | 1.5rem      | 400    | 0        | long text                  |
| `copy-14`    | .875rem  | 1.25rem     | 400    | 0        | most body text             |
| `copy-13`    | .8125rem | 1.125rem    | 400    | 0        | dense descriptions         |
| `mono-13`    | .8125rem | 1.25rem     | 400    | 0        | tool names, hashes (mono)  |
| `mono-12`    | .75rem   | 1rem        | 400    | 0        | swatch values, ids (mono)  |

### 4.6 Font sizes and weights

The text styles above are built from one font-size scale and four weights (`FONT_SIZE`, `WEIGHT` in `tokens.ts`), so
they cannot drift. Use `var(--font-size-<name>)` and `var(--weight-<name>)` in CSS; never a literal size or weight,
also not inside the `font` shorthand. The "Use" column comes from `FONT_SIZE_USE` and `WEIGHT_USE` in `tokens.ts`; a
test checks it against this table and against the selectors that use each step. Pixel values assume the default 16px
root size. The display sizes (2.25rem to 4.5rem) are allowed only on `.ui-hero-title`, `.ui-section-title`,
`.public-hero-title`, `.public-statement` and `.public-title` (`DISPLAY_SELECTORS`).

| Token           | Value           | Use                                                                              |
| --------------- | --------------- | -------------------------------------------------------------------------------- |
| font-size-3xs   | .6875rem (11px) | reserved for small print; no screen uses it                                      |
| font-size-2xs   | .75rem (12px)   | navigation counts, user roles, swatch values                                     |
| font-size-xs    | .8125rem (13px) | badges, table headers, navigation headings, stat labels, hints, meta text        |
| font-size-sm    | .875rem (14px)  | buttons, navigation, tabs, secondary text, descriptions                          |
| font-size-md    | .9375rem (15px) | inputs, table cells, large buttons                                               |
| font-size-base  | 1rem (16px)     | body text, card titles                                                           |
| font-size-lg    | 1.125rem (18px) | lead text, h2                                                                    |
| font-size-xl    | 1.25rem (20px)  | dashboard section titles, sign-in promise                                        |
| font-size-2xl   | 1.5rem (24px)   | h1 and page titles                                                               |
| font-size-3xl   | 1.75rem (28px)  | landing section titles, stat values                                              |
| font-size-4xl   | 2rem (32px)     | metric values                                                                    |
| weight-regular  | 400             | body text, table cells                                                           |
| weight-medium   | 500             | buttons, labels, navigation, badges, small headings, step numbers, metric values |
| weight-semibold | 600             | headings, card titles, display titles                                            |
| weight-bold     | 700             | avatar initials in the sidebar                                                   |

In-between weights such as 650 are not allowed: system fonts render them inconsistently.

### 4.7 Spacing, radius, shadow

| Token          | Value                                                     | Use                                     |
| -------------- | --------------------------------------------------------- | --------------------------------------- |
| space-xs       | .25rem                                                    | icon gaps                               |
| space-sm       | .5rem                                                     | inside controls                         |
| space-md       | 1rem                                                      | card padding, grid gap                  |
| space-lg       | 1.75rem                                                   | between sections                        |
| space-xl       | 2.5rem                                                    | page padding on wide screens            |
| radius-xs      | 2px                                                       | highlights, legend dots                 |
| radius-sm      | 4px                                                       | inline code chips, badges               |
| radius         | 6px                                                       | buttons, inputs, swatches               |
| radius-lg      | 10px                                                      | cards, tables, callouts                 |
| radius-xl      | 12px                                                      | large framed previews                   |
| radius-full    | 999px                                                     | dots, meters, avatars                   |
| shadow-overlay | audit `0 8px 24px -8px rgba(0, 0, 0, .12)` plus a 4% ring | floating menus only (mobile, site menu) |

There is one shadow. In dark mode it is `0 8px 24px -8px rgba(0, 0, 0, .8)` with a 6% white ring. Cards, buttons,
inputs, badges and the public pages have no shadow; a 1px `line` border separates them. `flatSurfaceFindings()`
allows only `none`, `var(--shadow-overlay)`, unblurred inset edges of at most 3px in a colour token and focus rings.
It rejects every gradient, `background-clip: text` and glow: wider or blurred inset shadows (which fill a box with
colour) and `filter: blur()` or `drop-shadow()` are findings, while `backdrop-filter: blur()` behind the fixed
navigation stays allowed. Circles use `50%`; no other radius literal is allowed.

### 4.8 Motion and layers

Motion is used only inside `@media (prefers-reduced-motion: no-preference)` and never carries meaning. Without that
preference nothing moves; `cssTokenFindings` reports any `transition` or `animation` outside such a block.

| Token           | Value                    | Use                                    |
| --------------- | ------------------------ | -------------------------------------- |
| motion-fast     | 120ms                    | hover and colour changes               |
| motion-base     | 180ms                    | menus and panels opening               |
| motion-slow     | 280ms                    | larger elements appearing (build flow) |
| motion-entrance | 600ms                    | one-time entrance of the landing hero  |
| motion-stagger  | 80ms                     | delay between staggered entrance items |
| motion-easing   | `cubic-bezier(.2,0,0,1)` | standard decelerating curve            |
| layer-sticky    | 30                       | sticky top bar of the app shell        |
| layer-overlay   | 50                       | fixed landing navigation and its menu  |
| layer-skip      | 100                      | skip link, above everything            |

### 4.9 Modes

`TOKENS.audit` and `TOKENS.dark` share type, font sizes, weights, spacing, radius, motion and layers and differ only
in colour and shadow. A page sets
`data-mode` on `<html>`; a nested element may set its own. The showcase validates `?mode=` against `audit` and `dark` and falls back to `audit`.

## 5. Component catalogue

Every component is a hono/jsx function rendered on the server. None renders a `style` attribute, an inline `<style>`
or a `<script>`; the tests run `checkHtml` (in-repo static accessibility checker) on each one. Import from
`@legacy-bridge/ui-kit`, for example:

```tsx
/** @jsxImportSource hono/jsx */
import { MetricCard, MetricGrid, formatCompact, formatDelta } from '@legacy-bridge/ui-kit';

<MetricGrid label="Key figures">
  <MetricCard label="Tool calls" value={formatCompact(4120)} delta={formatDelta(4120, 3600)} sparkline={[3, 5, 4, 7]} />
</MetricGrid>;
```

### 5.1 Dashboard and data visualisation

| Component                        | Purpose                                     | Main props                                                                                          | Accessibility                                                                                                                                  |
| -------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `MetricGrid`, `MetricCard`       | KPI cards: label, big number, change, trend | `label`, `value`, `unit`, `delta`, `positive` (up, down, none), `hint`, `sparkline`, `href`, `icon` | grid is a labelled group; the change is a sentence for screen readers; trend is decorative                                                     |
| `DeltaBadge`                     | change against the previous period          | `delta` (from `formatDelta`), `positive`                                                            | sign, arrow and text; tone never the only signal                                                                                               |
| `Sparkline`                      | small trend line                            | `values`, `label`, `series`                                                                         | `role="img"` with `aria-label` when labelled, hidden otherwise                                                                                 |
| `LineChart`                      | time series as lines or areas               | `title`, `labels`, `series`, `variant` (line, area), `xLabel`, `format`                             | summary sentence, legend, data table with every value; dash pattern per series; a shorter series uses the same x slots as the longest          |
| `BarChart`                       | grouped or stacked bars                     | `title`, `labels`, `series`, `stacked`, `format`                                                    | summary sentence, legend in stack order (first series at the bottom), data table                                                               |
| `DonutChart`                     | parts of a whole                            | `title`, `items`, `centerValue`, `centerLabel`, `xLabel`                                            | summary sentence, legend in clockwise order from the top, table with share per part                                                            |
| `BarList`                        | ranked horizontal bars (calls per tool)     | `label`, `items` (label, value, href), `max`, `format`                                              | a list; each item prints label and value as text                                                                                               |
| `Meter`                          | value against a limit                       | `label`, `value`, `max`, `warnAt`, `badAt`, `valueText`, `hint`                                     | `role="meter"` with value attributes and printed numbers                                                                                       |
| `SegmentedControl`               | time range or mode switch                   | `label`, `items` (label, href, current)                                                             | a labelled `<nav>` of links with `aria-current="page"`; works without JavaScript                                                               |
| `FacetFilter`                    | filters with live counts                    | `title`, `items` (label, value, count, href, selected), `variant` (links, checkboxes)               | links with `aria-current`, or a fieldset of checkboxes; counts have a hidden noun                                                              |
| `RankedTable`                    | leaderboard                                 | `caption`, `columns`, `rows` (name, href, values, delta), `nameLabel`, `deltaLabel`                 | real table with caption, row headers and right-aligned tabular numbers                                                                         |
| `ActivityFeed`                   | recent audit events (WorkOS shape)          | `label`, `events` (action, occurredAt, actor, targets, context, status), `empty`                    | an ordered list with `<time datetime>`; all event fields rendered as escaped text; `context.location` is a system or host, never a person's IP |
| `DashboardGrid`, `DashboardCell` | 12-column layout                            | `label`, `dense`; cell `span` 3, 4, 6, 8, 12                                                        | one column on phones, half or full width on tablets, the given span from 64rem                                                                 |
| `SectionHeader`                  | title row above a group of cards            | `title`, `id`, `level`, `description`, `actions`                                                    | a real heading at the chosen level                                                                                                             |

### 5.2 Core components

| Component                                                                                                | Purpose                             | Main props                                                                                     | Accessibility                                                      |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `AppShell`                                                                                               | sidebar, top bar and `main#content` | `brand`, `nav`, `user`, `context`, `search`, `actions`, `footer`                               | skip link, `aria-current`, a `<details>` menu below 64rem          |
| `PageHeader`, `Breadcrumb`                                                                               | the page's only h1 with actions     | `title`, `eyebrow`, `description`, `actions`, `breadcrumb`                                     | breadcrumb is a labelled nav                                       |
| `Button`, `ButtonLink`, `DownloadLink`                                                                   | actions                             | `variant` (primary, default, secondary, outline, ghost, link, approve, reject), `size`, `icon` | icon-only buttons need `label`                                     |
| `Badge`, `StatusBadge`                                                                                   | labels and status words             | `tone`, `icon`; `status`, `label`                                                              | the word is always printed                                         |
| `Callout`                                                                                                | messages                            | `tone` (info, ok, warn, bad), `title`                                                          | only `bad` uses `role="alert"`                                     |
| `Card`, `CardHeader`, `CardBody`, `CardFooter`                                                           | the surface of every block          | `as`, `labelledBy`; `title`, `level`, `description`, `badge`, `actions`                        | heading level is chosen by the page                                |
| `DataTable`, `Table`                                                                                     | captioned tables in a card          | `caption`, `columns`, `title`, `level`, `empty`, `footer`                                      | real `<table>` with `scope="col"`; hidden headers stay for readers |
| `TabNav`                                                                                                 | links between pages of one area     | `label`, `items` (label, href, current, count), `variant`                                      | a nav with `aria-current`, not an ARIA tablist                     |
| `EmptyState`                                                                                             | nothing to show yet                 | `title`, `text`, `icon`, `action`                                                              | says what is missing and what makes it appear                      |
| `StatGrid`, `StatCard`, `KeyValue`, `CodeBlock`, `Field`, `CheckboxGroup`, `SearchField`, `TrafficLight` | earlier console building blocks     | see `packages/ui-kit/src/components/ui/`                                                       | covered by `packages/ui-kit/test/ui.test.ts`                       |

Helpers: `formatCompact`, `formatNumber`, `formatPercent`, `formatDelta` (`src/format.ts`); `niceTicks`, `linePath`,
`areaPath`, `barGeometry`, `stackedBarGeometry`, `barListWidths`, `donutArcs`, `arcPath` and the `describe*`
summaries (`src/charts.ts`); `swatchClass` and `swatchClasses` for token swatches and `scaleSampleClasses` for the
font-size and weight specimens (`src/css.ts`).

## 6. Constraints and how they shaped the components

- **Strict CSP** (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'`): no `style` attributes,
  no inline `<style>` or `<script>`. So chart geometry uses SVG presentation attributes (`x`, `y`, `width`, `d`) in a
  fixed `viewBox` that CSS stretches, series colours come from classes (`.ui-series-n`), and swatch colours come from
  one generated class per token (`.ui-swatch-chart-1 { background:var(--chart-1); }`) instead of inline backgrounds.
- **No web fonts, no remote images.** The system font stack and inline SVG icons only; the stylesheet has no `url()`.
  The photos of the public pages are same-origin `<img>` elements from `/assets/images/`, never CSS backgrounds.
- **No React, Tailwind, shadcn or chart library** (no npm registry access). Components are hono/jsx functions with
  plain CSS in `packages/ui-kit/src/css.ts`; scales, paths and arcs are small pure functions with property-based
  tests.
- **No client scripts for charts.** Without tooltips, every chart prints a data table and a summary sentence, which is
  also what assistive technology needs.
- **Forced colours (Windows High Contrast).** Lines turn `CanvasText` and stay apart by their dash pattern. Bars,
  donut segments and legend dots keep their series colour (`forced-color-adjust:none`) with a `CanvasText` outline,
  because one system colour for every part would make the parts look identical. Their colours are not tuned by the
  high-contrast theme, so their contrast against the theme's background is not guaranteed; in a dark forced-colours
  theme a dark series colour can be hard to see. The fallback is the legend (in stack or clockwise order, with values
  for donuts) and the data table, which carry every value as text. Bars and donut
  segments have no pattern fill: a `<pattern>` needs an id per page, and duplicated ids across charts break the
  accessibility check. Verify this mode by hand, as static tests cannot render it.
- **Links instead of widgets.** Range selectors, mode switches and filters are links with validated query values, so
  they work without JavaScript and the URL can be shared.

## 7. Using it in an app without forking the core

Apps import only from the public entry point `@legacy-bridge/ui-kit`, never from files inside the package. Serve
`UI_CSS` (or the web server's `/assets/app.css`, which includes it) from your own origin, set `data-mode` on
`<html>`, and compose pages from the components. App-specific layout classes go into the app's own stylesheet with an
app prefix; do not add inline styles. If an app needs a new token or component, add it to `packages/ui-kit` with a
test (contrast for colours, `checkHtml` for markup) so every surface gets it. See `docs/skeleton.md` for the other
extension points.
