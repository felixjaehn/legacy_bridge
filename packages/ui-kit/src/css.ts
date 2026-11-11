import { FONT_SIZE_NAMES, TOKENS, TYPE_STYLE_NAMES, tokensCss, type ColorTokens } from './tokens.ts';

/**
 * Base stylesheet of the design system. Served as a file from the app's own origin (/assets/app.css), so a strict
 * CSP can forbid inline styles. No url() references, no web fonts, no remote images.
 *
 * Sections: 1 reset and typography, 2 app shell (sidebar, top bar, content), 3 page header and tabs, 4 cards and
 * KPI cards, 5 buttons, 6 badges and traffic lights, 7 tables, 8 forms, 9 callouts and messages, 10 code blocks,
 * key-value lists and empty states, 11 landing page, 12 legacy page frame (header.site, footer.site), 13 focus,
 * 14 motion (only with prefers-reduced-motion: no-preference), 15 forced colours, 16 dashboard and data
 * visualisation (type styles, metric cards, deltas, charts, bar lists, meters, segmented control, facet filters,
 * ranked tables, activity feed, dashboard grid, density; with its own motion and forced-colour rules), 17 token
 * specimens (colour swatches, type, font-size and weight steps, spacing, radius and shadow samples, the "On this
 * page" lists and the principles card of the design system page).
 * Breakpoints: 40rem (small tablets) and 64rem (desktop with sidebar).
 * Look: flat and monochrome (tryprofound.com is the reference). Hairline borders separate surfaces; there are no
 * gradients, no glows and no decorative shadows (only floating menus use var(--shadow-overlay)). Selected states are
 * neutral grey, colour is kept for status and data, and status is always a printed word.
 * Token discipline (enforced by cssTokenFindings in css-lint.ts): font sizes, weights, radii, durations and z-index
 * values come from tokens (--font-size-*, --weight-*, --radius*, --motion-*, --layer-*); only the hero display sizes
 * are literal.
 */
/** `.ui-text-<name>` utility classes for the Geist-style text styles in the tokens. */
const typeClasses = () =>
  TYPE_STYLE_NAMES.map(
    (n) =>
      `.ui-text-${n} { font-size:var(--type-${n}-size); line-height:var(--type-${n}-line); ` +
      `font-weight:var(--type-${n}-weight); letter-spacing:var(--type-${n}-tracking);` +
      `${TOKENS.audit.type[n].mono ? ' font-family:var(--font-mono);' : ''} }`,
  ).join('\n');

/** Line dash pattern per series, so lines stay distinguishable without colour (series 1 is solid). */
const DASHES = ['', '6 4', '2 3', '10 3 2 3', '1 3', '8 2', '4 2 1 2', '12 4'];
const seriesClasses = () =>
  DASHES.map(
    (dash, i) =>
      `.ui-series-${i + 1} { --series:var(--chart-${i + 1}); }` +
      (dash
        ? `\n.ui-chart-line.ui-series-${i + 1}, .ui-legend-line.ui-series-${i + 1} { stroke-dasharray:${dash}; }`
        : ''),
  ).join('\n');

export type SwatchGroup = 'neutral' | 'chart' | 'seq' | 'color';

const kebabKey = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Class list of a colour swatch chip: `swatchClass('chart', 1)` is `ui-swatch-chip ui-swatch-chart-1`. */
export function swatchClass(group: SwatchGroup, key: number | keyof ColorTokens): string {
  return `ui-swatch-chip ui-swatch-${group}-${typeof key === 'number' ? key : kebabKey(key)}`;
}

/**
 * One background rule per colour token (neutral steps, chart and sequential palettes, every named colour), generated
 * from the token objects, so a swatch never needs an inline style and the stylesheet stays the single source.
 */
export function swatchClasses(): string {
  const t = TOKENS.audit;
  return [
    ...t.neutral.map((_, i) => `.ui-swatch-neutral-${i + 1} { background:var(--neutral-${i + 1}); }`),
    ...t.chart.categorical.map((_, i) => `.ui-swatch-chart-${i + 1} { background:var(--chart-${i + 1}); }`),
    ...t.chart.sequential.map((_, i) => `.ui-swatch-seq-${i + 1} { background:var(--seq-${i + 1}); }`),
    ...Object.keys(t.color).map((k) => `.ui-swatch-color-${kebabKey(k)} { background:var(--color-${kebabKey(k)}); }`),
  ].join('\n');
}

/**
 * One rule per font-size step and per weight (`.ui-font-size-sample-<name>`, `.ui-weight-sample-<name>`), generated
 * from the token objects so the design system page can show each step at its real size without inline styles.
 */
export function scaleSampleClasses(): string {
  const t = TOKENS.audit;
  return [
    ...FONT_SIZE_NAMES.map((n) => `.ui-font-size-sample-${n} { font-size:var(--font-size-${n}); }`),
    ...Object.keys(t.weight).map((n) => `.ui-weight-sample-${n} { font-weight:var(--weight-${n}); }`),
  ].join('\n');
}

export const UI_CSS = `${tokensCss()}

/* 1. Reset and typography ------------------------------------------------------------------------------------- */
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust:100%; text-size-adjust:100%; }
body { margin:0; font:var(--font-size)/1.5 var(--font-body); color:var(--color-ink); background:var(--color-canvas);
  -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility; }
[hidden] { display:none !important; }
main { max-width:1180px; margin:0 auto; padding:1.25rem; }
h1 { font-size:var(--font-size-2xl); line-height:1.2; font-weight:var(--weight-semibold); letter-spacing:-.025em; margin:.25rem 0 1rem; }
h2 { font-size:var(--font-size-lg); line-height:1.3; font-weight:var(--weight-semibold); letter-spacing:-.015em; margin:var(--space-lg) 0 .5rem; }
h3 { font-size:var(--font-size-base); line-height:1.4; font-weight:var(--weight-semibold); margin:1rem 0 .25rem; }
p { margin:.5rem 0; }
a { color:var(--color-accent); text-underline-offset:.18em; }
a:hover { text-decoration-thickness:2px; }
img { max-width:100%; height:auto; }
code, pre, kbd, .mono { font-family:var(--font-mono); font-size:.875em; }
pre { background:var(--color-panel); border:1px solid var(--color-line); border-radius:var(--radius); padding:.75rem .875rem;
  overflow:auto; white-space:pre-wrap; line-height:1.55; }
hr { border:0; border-top:1px solid var(--color-line); margin:1.5rem 0; }
::selection { background:var(--color-neutral-bg); color:var(--color-ink); }
.meta { color:var(--color-muted); }
.lead { font-size:var(--font-size-lg); color:var(--color-muted); max-width:48rem; }
.visually-hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
.ui-icon { flex:none; display:inline-block; vertical-align:-.125em; }
.ui-align-end { text-align:right; }

/* 2. App shell: skip link, sidebar, top bar, content ----------------------------------------------------------- */
.ui-app { min-height:100vh; }
.ui-skip { position:absolute; left:.75rem; top:-4rem; z-index:var(--layer-skip); padding:.5rem .875rem; border-radius:var(--radius);
  background:var(--color-bg); color:var(--color-accent); border:2px solid var(--color-focus); font-weight:var(--weight-semibold); }
.ui-skip:focus { top:.75rem; }

.ui-sidebar { display:none; }
.ui-brand { display:inline-flex; align-items:center; gap:.625rem; padding:.25rem .5rem; color:var(--color-ink);
  text-decoration:none; font-weight:var(--weight-semibold); letter-spacing:-.01em; border-radius:var(--radius); }
.ui-brand-mark { display:inline-flex; align-items:center; justify-content:center; width:1.75rem; height:1.75rem; flex:none;
  border-radius:var(--radius); color:var(--color-on-accent); background:var(--color-accent); }
.ui-brand-text { display:flex; flex-direction:column; line-height:1.2; }
.ui-brand-name { font-size:var(--font-size-md); }
.ui-brand-tagline { font-size:var(--font-size-2xs); font-weight:var(--weight-regular); color:var(--color-muted); }

.ui-nav-section + .ui-nav-section { margin-top:1rem; }
.ui-nav-heading { margin:0 .625rem .25rem; font-size:var(--font-size-xs); font-weight:var(--weight-medium); color:var(--color-muted); }
.ui-nav-list { list-style:none; margin:0; padding:0; display:grid; gap:.125rem; }
.ui-nav-link { position:relative; display:flex; align-items:center; gap:.625rem; min-height:2rem; padding:.375rem .625rem;
  border-radius:var(--radius); color:var(--color-muted); text-decoration:none; font-size:var(--font-size-sm); font-weight:var(--weight-medium); }
.ui-nav-link:hover { background:color-mix(in srgb, var(--color-neutral-bg) 60%, transparent); color:var(--color-ink); text-decoration:none; }
/* Current page: neutral fill, ink text and a 2px ink edge (3:1 on the fill and the sidebar), so it reads without colour. */
.ui-nav-link[aria-current="page"] { background:var(--color-neutral-bg); color:var(--color-ink); font-weight:var(--weight-medium); }
.ui-nav-link[aria-current="page"]::before { content:""; position:absolute; left:0; top:.375rem; bottom:.375rem; width:2px;
  border-radius:var(--radius-full); background:var(--color-ink); }
.ui-nav-link .ui-icon { color:var(--color-muted); }
.ui-nav-link[aria-current="page"] .ui-icon { color:var(--color-ink); }
.ui-nav-label { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ui-nav-badge { margin-left:auto; min-width:1.25rem; padding:0 .375rem; border-radius:var(--radius-sm); text-align:center;
  border:1px solid var(--color-line); background:var(--color-bg); color:var(--color-muted); font-size:var(--font-size-2xs); font-weight:var(--weight-medium); line-height:1.125rem;
  font-variant-numeric:tabular-nums; }

.ui-user { display:flex; flex-wrap:wrap; align-items:center; gap:.625rem; margin-top:auto; padding:.75rem;
  border:1px solid var(--color-line); border-radius:var(--radius-lg); background:var(--color-bg); }
.ui-avatar { display:inline-flex; align-items:center; justify-content:center; width:2rem; height:2rem; flex:none;
  border-radius:50%; border:1px solid var(--color-line); background:var(--color-neutral-bg); color:var(--color-ink); font-size:var(--font-size-xs); font-weight:var(--weight-bold); }
.ui-user-text { display:flex; flex-direction:column; min-width:0; flex:1; line-height:1.3; }
.ui-user-name { font-size:var(--font-size-sm); font-weight:var(--weight-medium); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ui-user-role { font-size:var(--font-size-2xs); color:var(--color-muted); }
.ui-user-action { flex-basis:100%; }
.ui-user-action form { margin:0; }
.ui-user-action .ui-button { width:100%; justify-content:flex-start; }

.ui-main-col { min-width:0; display:flex; flex-direction:column; min-height:100vh; }
.ui-topbar { position:sticky; top:0; z-index:var(--layer-sticky); display:flex; align-items:center; gap:.75rem; min-height:3.5rem;
  padding:.5rem 1rem; border-bottom:1px solid var(--color-line); background:var(--color-bg);
  background:color-mix(in srgb, var(--color-bg) 88%, transparent); -webkit-backdrop-filter:blur(10px); backdrop-filter:blur(10px); }
.ui-topbar-brand .ui-brand-tagline { display:none; }
.ui-topbar-context { display:none; min-width:0; font-size:var(--font-size-sm); font-weight:var(--weight-medium); overflow:hidden; text-overflow:ellipsis;
  white-space:nowrap; }
.ui-topbar-end { margin-left:auto; display:flex; align-items:center; gap:.5rem; min-width:0; }
.ui-topbar-search { flex:0 1 20rem; min-width:0; }
.ui-topbar-actions { display:flex; align-items:center; gap:.5rem; }

.ui-mobile-menu > summary, .ui-sitenav-mobile > summary { list-style:none; }
.ui-mobile-menu > summary::-webkit-details-marker, .ui-sitenav-mobile > summary::-webkit-details-marker { display:none; }
.ui-mobile-menu[open] .ui-icon-closed, .ui-sitenav-mobile[open] .ui-icon-closed { display:none; }
.ui-mobile-menu:not([open]) .ui-icon-open, .ui-sitenav-mobile:not([open]) .ui-icon-open { display:none; }
.ui-mobile-panel { position:absolute; left:0; right:0; top:100%; max-height:calc(100vh - 3.5rem); overflow-y:auto;
  padding:1rem; background:var(--color-bg); border-bottom:1px solid var(--color-line); box-shadow:var(--shadow-overlay); }
.ui-mobile-panel .ui-user { margin-top:1rem; }

main.ui-content { flex:1; width:100%; max-width:80rem; margin:0; padding:1.5rem 1rem 3rem; }
main.ui-content:focus { outline:none; }
.ui-footer { padding:1.25rem 1rem 2rem; border-top:1px solid var(--color-line); color:var(--color-muted); font-size:var(--font-size-xs); }

@media (min-width: 40rem) {
  .ui-topbar { padding:.5rem 1.5rem; }
  .ui-topbar-context { display:block; }
  main.ui-content { padding:2rem 1.5rem 3.5rem; }
  .ui-footer { padding:1.25rem 1.5rem 2rem; }
}
@media (min-width: 64rem) {
  .ui-app { display:grid; grid-template-columns:16rem minmax(0, 1fr); }
  .ui-sidebar { position:sticky; top:0; height:100vh; overflow-y:auto; display:flex; flex-direction:column; gap:1.25rem;
    padding:1rem .75rem; background:var(--color-sidebar); border-right:1px solid var(--color-line); }
  .ui-nav { flex:1; }
  .ui-mobile-menu, .ui-topbar-brand { display:none; }
  .ui-topbar { padding:.5rem 2.5rem; }
  main.ui-content { padding:2rem 2.5rem 4rem; }
  .ui-footer { padding:1.25rem 2.5rem 2rem; }
}

/* 3. Page header, breadcrumb, tabs ---------------------------------------------------------------------------- */
.ui-page-header { margin:0 0 1.5rem; }
.ui-page-header-row { display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:1rem 1.5rem; }
.ui-page-heading { min-width:0; flex:1 1 24rem; }
.ui-page-eyebrow { margin:0 0 .625rem; }
.ui-page-title { margin:0; font-size:var(--font-size-2xl); line-height:1.2; font-weight:var(--weight-semibold); letter-spacing:-.03em; }
.ui-page-description { margin:.375rem 0 0; max-width:48rem; color:var(--color-muted); }
.ui-page-meta { display:flex; flex-wrap:wrap; gap:.5rem; margin-top:.75rem; }
.ui-page-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
.ui-breadcrumb { margin:0 0 .75rem; font-size:var(--font-size-sm); }
.ui-breadcrumb ol { list-style:none; margin:0; padding:0; display:flex; flex-wrap:wrap; gap:.375rem; }
.ui-breadcrumb li { display:inline-flex; align-items:center; gap:.375rem; color:var(--color-muted); }
.ui-breadcrumb li + li::before { content:"/"; color:var(--color-muted); }
.ui-breadcrumb a { color:var(--color-muted); text-decoration:none; }
.ui-breadcrumb a:hover { color:var(--color-ink); text-decoration:underline; }
.ui-breadcrumb [aria-current="page"] { color:var(--color-ink); font-weight:var(--weight-medium); }
@media (min-width: 40rem) { .ui-page-title { font-size:var(--font-size-3xl); } }

.ui-tabs { margin:0 0 1.5rem; overflow-x:auto; }
.ui-tabs ul { list-style:none; margin:0; padding:0; display:flex; gap:.25rem; }
.ui-tab { display:inline-flex; align-items:center; gap:.4rem; min-height:2.5rem; padding:.5rem .75rem; white-space:nowrap;
  color:var(--color-muted); text-decoration:none; font-size:var(--font-size-sm); font-weight:var(--weight-medium); }
.ui-tab:hover { color:var(--color-ink); text-decoration:none; }
.ui-tab:focus-visible { outline-offset:-3px; }
.ui-tab-count { min-width:1.25rem; padding:0 .375rem; border-radius:var(--radius-sm); background:var(--color-neutral-bg);
  color:var(--color-muted); font-size:var(--font-size-2xs); font-weight:var(--weight-medium); line-height:1.25rem; text-align:center;
  font-variant-numeric:tabular-nums; }
.ui-tabs-underline { border-bottom:1px solid var(--color-line); }
.ui-tabs-underline .ui-tab { border-bottom:2px solid transparent; margin-bottom:-1px; }
.ui-tabs-underline .ui-tab:hover { border-bottom-color:var(--color-control); }
.ui-tabs-underline .ui-tab[aria-current="page"] { color:var(--color-ink); border-bottom-color:var(--color-ink); }
.ui-tabs-pill ul { display:inline-flex; padding:.25rem; border-radius:var(--radius-lg); background:var(--color-neutral-bg); }
.ui-tabs-pill .ui-tab { min-height:2.25rem; border-radius:var(--radius); color:var(--color-muted); }
.ui-tabs-pill .ui-tab[aria-current="page"] { background:var(--color-bg); color:var(--color-ink);
  box-shadow:inset 0 0 0 1px var(--color-line); }

/* 4. Cards and KPI cards -------------------------------------------------------------------------------------- */
.ui-card { margin:0 0 1.25rem; background:var(--color-bg); border:1px solid var(--color-line); border-radius:var(--radius-lg);
  min-width:0; }
.ui-card-header { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:.75rem 1rem;
  padding:1.125rem 1.25rem 1rem; }
.ui-card-heading { min-width:0; flex:1 1 16rem; }
.ui-card-eyebrow { margin:0 0 .5rem; }
.ui-card-title { margin:0; font-size:var(--font-size-base); line-height:1.4; font-weight:var(--weight-semibold); letter-spacing:-.01em; }
.ui-card-description { margin:.25rem 0 0; color:var(--color-muted); font-size:var(--font-size-sm); }
.ui-card-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
.ui-card-body { padding:0 1.25rem 1.25rem; }
.ui-card > .ui-card-body:first-child { padding-top:1.25rem; }
.ui-card-body > :first-child { margin-top:0; }
.ui-card-body > :last-child { margin-bottom:0; }
.ui-card-footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:.5rem; padding:.75rem 1.25rem;
  border-top:1px solid var(--color-line); }

.ui-stat-grid { display:grid; gap:1rem; grid-template-columns:repeat(auto-fit, minmax(13rem, 1fr)); margin:0 0 1.5rem; }
.ui-stat { padding:1rem 1.25rem; background:var(--color-bg); border:1px solid var(--color-line); border-radius:var(--radius-lg);
  min-width:0; }
.ui-stat-head { display:flex; align-items:center; justify-content:space-between; gap:.75rem; }
.ui-stat-label { color:var(--color-muted); font-size:var(--font-size-xs); font-weight:var(--weight-medium); text-decoration:none; }
a.ui-stat-label:hover { color:var(--color-ink); text-decoration:underline; }
.ui-stat-icon { display:inline-flex; flex:none; color:var(--color-muted); }
.ui-stat-icon .ui-icon { width:1rem; height:1rem; }
.ui-stat-ok .ui-stat-icon { color:var(--color-ok); }
.ui-stat-warn .ui-stat-icon { color:var(--color-warn); }
.ui-stat-bad .ui-stat-icon { color:var(--color-bad); }
.ui-stat-info .ui-stat-icon { color:var(--color-info); }
.ui-stat-neutral .ui-stat-icon, .ui-stat-accent .ui-stat-icon { color:var(--color-muted); }
.ui-stat-value { margin:.5rem 0 0; font-size:var(--font-size-3xl); line-height:1.15; font-weight:var(--weight-medium); letter-spacing:-.03em;
  font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.ui-stat-hint { margin:.25rem 0 0; color:var(--color-muted); font-size:var(--font-size-xs); }

/* 5. Buttons -------------------------------------------------------------------------------------------------- */
.ui-button { display:inline-flex; align-items:center; justify-content:center; gap:.375rem; min-height:2rem; padding:.3125rem .75rem;
  font:inherit; font-size:var(--font-size-sm); font-weight:var(--weight-medium); line-height:1.25; white-space:nowrap; text-decoration:none; cursor:pointer;
  border-radius:var(--radius); border:1px solid var(--color-line); background:var(--color-bg); color:var(--color-ink); box-shadow:none; }
.ui-button:hover { text-decoration:none; }
.ui-button-default:hover, .ui-button-outline:hover, .ui-button-secondary:hover, .ui-button-reject:hover { background:var(--color-panel);
  border-color:var(--color-control); }
.ui-button-primary { background:var(--color-accent); border-color:var(--color-accent); color:var(--color-on-accent); }
.ui-button-primary:hover { background:color-mix(in srgb, var(--color-accent) 84%, var(--color-bg));
  border-color:color-mix(in srgb, var(--color-accent) 84%, var(--color-bg)); }
.ui-button-secondary { background:var(--color-panel); border-color:var(--color-line); color:var(--color-ink); }
.ui-button-outline { background:transparent; border-color:var(--color-control); }
.ui-button-outline:hover { border-color:var(--color-ink); }
.ui-button-ghost { background:transparent; border-color:transparent; box-shadow:none; color:var(--color-ink); }
.ui-button-ghost:hover { background:var(--color-neutral-bg); }
.ui-button-approve { background:var(--color-ok); border-color:var(--color-ok); color:var(--color-on-ok); }
.ui-button-approve:hover { background:color-mix(in srgb, var(--color-ok) 86%, var(--color-ink)); border-color:color-mix(in srgb, var(--color-ok) 86%, var(--color-ink)); }
.ui-button-reject { background:var(--color-bg); border-color:var(--color-bad); color:var(--color-bad); }
.ui-button-link { min-height:0; padding:0; border:none; background:none; box-shadow:none; color:var(--color-accent);
  text-decoration:underline; text-underline-offset:.18em; }
.ui-button-link:hover { text-decoration:underline; text-decoration-thickness:2px; }
.ui-button-sm { min-height:1.75rem; padding:.1875rem .625rem; font-size:var(--font-size-sm); gap:.3125rem; }
.ui-button-lg { min-height:2.5rem; padding:.5rem 1.125rem; font-size:var(--font-size-md); }
.ui-button-icon { width:2rem; padding:0; }
.ui-button-sm.ui-button-icon { width:1.75rem; }
.ui-button:disabled, .ui-button[aria-disabled="true"] { opacity:.55; cursor:not-allowed; box-shadow:none; }
.ui-actions { display:flex; flex-wrap:wrap; gap:.75rem; margin-top:.75rem; }

/* 6. Badges, status badges, traffic lights -------------------------------------------------------------------- */
/* A badge is a neutral label: ink word on the page colour, hairline border, small radius. The tone is a 6px dot
   (StatusBadge renders it as a decorative span; other toned badges get it from ::before, accent as an ink dot) or a
   tinted icon. The plain dot keeps its own rule so a browser without :has() still draws it. */
.ui-badge { display:inline-flex; align-items:center; gap:.375rem; padding:.0625rem .4375rem; border-radius:var(--radius-sm);
  border:1px solid var(--color-line); background:var(--color-bg); color:var(--color-ink);
  font-size:var(--font-size-xs); font-weight:var(--weight-medium); line-height:1.4; white-space:nowrap; vertical-align:middle;
  font-variant-numeric:tabular-nums; }
.ui-badge-neutral { color:var(--color-muted); }
.ui-badge-dot { flex:none; width:6px; height:6px; border-radius:var(--radius-full); background:var(--color-muted); }
.ui-badge-ok:not(:has(svg, .ui-badge-dot))::before, .ui-badge-warn:not(:has(svg, .ui-badge-dot))::before,
.ui-badge-bad:not(:has(svg, .ui-badge-dot))::before, .ui-badge-info:not(:has(svg, .ui-badge-dot))::before,
.ui-badge-accent:not(:has(svg, .ui-badge-dot))::before {
  content:""; flex:none; width:6px; height:6px; border-radius:var(--radius-full); background:var(--color-muted); }
.ui-badge-ok .ui-badge-dot, .ui-badge-ok::before { background:var(--color-ok); }
.ui-badge-warn .ui-badge-dot, .ui-badge-warn::before { background:var(--color-amber-dot); }
.ui-badge-bad .ui-badge-dot, .ui-badge-bad::before { background:var(--color-bad); }
.ui-badge-info .ui-badge-dot, .ui-badge-info::before { background:var(--color-info); }
.ui-badge-accent .ui-badge-dot, .ui-badge-accent::before { background:var(--color-ink); }
.ui-badge-ok > svg { color:var(--color-ok); } .ui-badge-warn > svg { color:var(--color-warn); }
.ui-badge-bad > svg { color:var(--color-bad); } .ui-badge-info > svg { color:var(--color-info); }
.ui-badge-neutral > svg, .ui-badge-accent > svg { color:var(--color-muted); }
.ui-status { text-transform:none; }

/* Traffic light: colour is never the only signal, the status word is always printed. */
.ui-light { display:inline-flex; align-items:baseline; gap:.4rem; }
.ui-light .dot { flex:none; width:.5rem; height:.5rem; border-radius:50%; align-self:center; }
.ui-light-green .dot { background:var(--color-ok); } .ui-light-amber .dot { background:var(--color-amber-dot); }
.ui-light-red .dot { background:var(--color-bad); }
.ui-light-green .word { color:var(--color-ok); } .ui-light-amber .word { color:var(--color-warn); }
.ui-light-red .word { color:var(--color-bad); }
.ui-light .word { font-weight:var(--weight-medium); }

/* 7. Tables --------------------------------------------------------------------------------------------------- */
table.ui-table { width:100%; border-collapse:separate; border-spacing:0; background:var(--color-bg); font-size:var(--font-size-md);
  font-variant-numeric:tabular-nums; border:1px solid var(--color-line); border-radius:var(--radius-lg); }
.ui-table caption { caption-side:top; text-align:left; font-weight:var(--weight-medium); padding:.25rem 0 .5rem; }
.ui-table th, .ui-table td { padding:.625rem 1rem; text-align:left; vertical-align:top; border-bottom:1px solid var(--color-line); }
.ui-table th.ui-align-end, .ui-table td.ui-align-end { text-align:right; }
.ui-table thead th { padding-top:.5rem; padding-bottom:.5rem; background:var(--color-panel); color:var(--color-muted);
  font-size:var(--font-size-xs); font-weight:var(--weight-medium); white-space:nowrap; }
.ui-table thead th:first-child { border-top-left-radius:var(--radius-lg); }
.ui-table thead th:last-child { border-top-right-radius:var(--radius-lg); }
.ui-table tbody th { font-weight:var(--weight-medium); }
.ui-table tbody tr:last-child > td, .ui-table tbody tr:last-child > th { border-bottom:0; }
.ui-table tbody tr:hover > td, .ui-table tbody tr:hover > th { background:var(--color-panel); }
.ui-table tbody tr.changed > td, .ui-table tr.changed td { background:var(--color-changed-bg); }
.ui-table tr:target td, .ui-table tr:target th { outline:3px solid var(--color-focus); outline-offset:-3px; }
.ui-table-card { overflow:hidden; }
.ui-table-scroll { overflow-x:auto; }
.ui-table-card table.ui-table { border:0; border-radius:0; }
.ui-table-card .ui-table thead th { border-top:1px solid var(--color-line); border-radius:0; }
.ui-table-card .ui-card-header + .ui-card-body { padding-top:0; }

/* 8. Forms ---------------------------------------------------------------------------------------------------- */
.ui-field { margin:.875rem 0; }
.ui-field label { display:block; font-size:var(--font-size-md); font-weight:var(--weight-medium); margin:0 0 .375rem; }
.ui-field .hint, .ui-chips .hint { display:block; color:var(--color-muted); font-size:var(--font-size-xs); margin-top:.25rem; }
input[type=text], input[type=password], input[type=search], input[type=email], input[type=number], input[type=url],
input[type=file], select, textarea { font:inherit; font-size:var(--font-size-md); color:var(--color-ink); background:var(--color-bg);
  min-height:2rem; padding:.3125rem .625rem; border:1px solid var(--color-control); border-radius:var(--radius); width:100%;
  box-shadow:none; }
textarea { min-height:5rem; line-height:1.5; }
input[type=file] { padding:.375rem .5rem; }
input::placeholder, textarea::placeholder { color:var(--color-muted); opacity:1; }
input:focus, select:focus, textarea:focus { border-color:var(--color-focus); }
input[type=checkbox], input[type=radio] { width:1rem; height:1rem; margin:0; accent-color:var(--color-accent); }
fieldset { margin:1rem 0; padding:.75rem 1rem 1rem; border:1px solid var(--color-line); border-radius:var(--radius-lg); min-width:0; }
legend { padding:0 .25rem; font-weight:var(--weight-medium); }
.ui-chips { border:0; padding:0; margin:.875rem 0; }
.ui-chips legend { padding:0; margin:0 0 .5rem; font-size:var(--font-size-md); font-weight:var(--weight-medium); }
.ui-chips-list { display:flex; flex-wrap:wrap; gap:.5rem; }
.ui-chip { display:inline-flex; align-items:center; gap:.5rem; min-height:2rem; padding:.25rem .75rem; cursor:pointer;
  border:1px solid var(--color-line); border-radius:var(--radius); background:var(--color-bg); font-size:var(--font-size-sm); }
.ui-chip:hover { background:var(--color-panel); border-color:var(--color-control); }
.ui-chip:has(input:checked) { background:var(--color-neutral-bg); border-color:var(--color-ink); font-weight:var(--weight-medium); }
.ui-search { position:relative; display:flex; align-items:center; margin:0; }
.ui-search .ui-icon { position:absolute; left:.75rem; color:var(--color-muted); pointer-events:none; }
.ui-search input[type=search] { min-height:2rem; padding-left:2.25rem; background:var(--color-panel); box-shadow:none; }

/* 9. Callouts and messages ------------------------------------------------------------------------------------ */
.ui-callout { display:flex; gap:.75rem; margin:0 0 1rem; padding:.875rem 1rem; border:1px solid var(--color-line);
  border-radius:var(--radius-lg); background:var(--color-bg); }
.ui-callout-icon { display:inline-flex; padding-top:.125rem; }
.ui-callout-content { min-width:0; }
.ui-callout-title { margin:0; font-weight:var(--weight-medium); }
.ui-callout-body { margin-top:.125rem; }
.ui-callout-body > :first-child { margin-top:0; }
.ui-callout-body > :last-child { margin-bottom:0; }
/* Callouts stay neutral (hairline border, page colour) with a coloured icon; only an error keeps a light tint. */
.ui-callout-info .ui-callout-icon { color:var(--color-info); }
.ui-callout-ok .ui-callout-icon { color:var(--color-ok); }
.ui-callout-warn .ui-callout-icon { color:var(--color-warn); }
.ui-callout-bad { background:var(--color-bad-bg); border-color:color-mix(in srgb, var(--color-bad) 35%, transparent); }
.ui-callout-bad .ui-callout-icon { color:var(--color-bad); }

.notice { border:1px solid var(--color-line); border-left:4px solid var(--color-warn); border-radius:var(--radius);
  background:var(--color-notice-bg); padding:.625rem .875rem; margin:1rem 0; }
.error { border:1px solid var(--color-line); border-left:4px solid var(--color-bad); border-radius:var(--radius);
  background:var(--color-error-bg); padding:.625rem .875rem; margin:1rem 0; }
.untrusted { border:2px dashed var(--color-control); border-radius:var(--radius-lg); padding:.75rem 1rem;
  margin-top:var(--space-lg); background:var(--color-untrusted-bg); }
.untrusted h2 { margin-top:0; }
blockquote[data-untrusted] { margin:.5rem 0 0; padding:.5rem .75rem; border-left:4px solid var(--color-control);
  background:var(--color-bg); white-space:pre-wrap; font-family:var(--font-mono); font-size:var(--font-size-sm); }
mark { background:var(--color-mark-bg); color:inherit; font-weight:var(--weight-medium); border-radius:var(--radius-xs); padding:0 .125rem; }

/* 10. Code blocks, key-value lists, empty states -------------------------------------------------------------- */
.ui-code { position:relative; margin:0 0 1rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-panel); overflow:hidden; }
.ui-code-label { padding:.5rem .875rem; border-bottom:1px solid var(--color-line); background:var(--color-bg);
  color:var(--color-muted); font-size:var(--font-size-xs); font-weight:var(--weight-medium); }
.ui-code pre { margin:0; border:0; border-radius:0; background:transparent; padding:.875rem; }
.ui-code-copy { position:absolute; top:.25rem; right:.375rem; }
.ui-code-plain .ui-code-copy { top:.375rem; }

.ui-kv { margin:0; }
.ui-kv-row { display:grid; grid-template-columns:1fr; gap:.125rem; padding:.625rem 0; border-bottom:1px solid var(--color-line); }
.ui-kv-row:last-child { border-bottom:0; }
.ui-kv dt { color:var(--color-muted); font-size:var(--font-size-sm); font-weight:var(--weight-medium); }
.ui-kv dd { margin:0; min-width:0; overflow-wrap:anywhere; }
.ui-kv dd.mono { font-size:var(--font-size-sm); }
@media (min-width: 40rem) { .ui-kv-row { grid-template-columns:minmax(8rem, 14rem) 1fr; gap:1rem; } }

.ui-empty { display:flex; flex-direction:column; align-items:center; gap:.375rem; padding:2.5rem 1rem; text-align:center;
  border:1px dashed var(--color-line); border-radius:var(--radius-lg); }
.ui-empty-icon { display:inline-flex; margin-bottom:.375rem; color:var(--color-muted); }
.ui-empty-icon .ui-icon { width:1.25rem; height:1.25rem; }
.ui-empty-title { margin:0; font-weight:var(--weight-medium); }
.ui-empty-text { margin:0; max-width:28rem; color:var(--color-muted); font-size:var(--font-size-sm); }
.ui-empty-action { margin-top:.75rem; }

/* 11. Landing page: fixed blurred nav, hero, feature grid, steps ---------------------------------------------- */
.ui-sitenav { position:fixed; top:0; left:0; right:0; z-index:var(--layer-overlay); border-bottom:1px solid var(--color-line);
  background:var(--color-canvas); background:color-mix(in srgb, var(--color-canvas) 72%, transparent);
  -webkit-backdrop-filter:blur(12px); backdrop-filter:blur(12px); }
.ui-sitenav-inner { position:relative; max-width:72rem; margin:0 auto; min-height:4rem; padding:.75rem 1rem;
  display:flex; align-items:center; justify-content:space-between; gap:1rem; }
.ui-sitenav-links, .ui-sitenav-actions { display:none; }
.ui-sitenav-list { list-style:none; margin:0; padding:0; display:flex; gap:2rem; }
.ui-sitenav-list a { color:var(--color-muted); text-decoration:none; font-size:var(--font-size-sm); font-weight:var(--weight-medium); }
.ui-sitenav-list a:hover { color:var(--color-ink); }
.ui-sitenav-actions { align-items:center; gap:.5rem; }
.ui-sitenav-panel { position:absolute; left:0; right:0; top:100%; padding:1rem; background:var(--color-canvas);
  border-bottom:1px solid var(--color-line); box-shadow:var(--shadow-overlay); }
.ui-sitenav-panel .ui-sitenav-list { flex-direction:column; gap:0; }
.ui-sitenav-panel .ui-sitenav-list a { display:block; padding:.75rem .25rem; border-bottom:1px solid var(--color-line); }
.ui-sitenav-panel-actions { display:grid; gap:.5rem; margin-top:1rem; }
@media (min-width: 40rem) { .ui-sitenav-actions { display:flex; } .ui-sitenav-panel-actions { display:none; } }
@media (min-width: 64rem) {
  .ui-sitenav-inner { display:grid; grid-template-columns:1fr auto 1fr; }
  .ui-sitenav-links { display:block; }
  .ui-sitenav-actions { justify-self:end; }
  .ui-sitenav-mobile { display:none; }
}

/* Left-aligned hero on the same 72rem column as every section (Profound): headline, muted second line, two buttons. */
.ui-hero { position:relative; overflow:hidden; padding:8rem 1rem 4rem; text-align:left; }
.ui-hero-inner { position:relative; max-width:72rem; margin:0 auto; }
.ui-hero-announce { margin:0; }
.ui-pill { display:inline-flex; align-items:center; gap:.5rem; padding:.25rem .625rem; border-radius:var(--radius);
  border:1px solid var(--color-line); background:transparent; color:var(--color-muted); font-size:var(--font-size-sm);
  text-decoration:none; }
.ui-pill:hover { color:var(--color-ink); border-color:var(--color-control); text-decoration:none; }
.ui-pill-link { display:inline-flex; align-items:center; gap:.25rem; padding-left:.5rem; border-left:1px solid var(--color-line);
  color:var(--color-ink); font-weight:var(--weight-medium); }
.ui-hero-title { margin:1.5rem 0 0; max-width:18ch; font-size:2.5rem; line-height:1.05; font-weight:var(--weight-semibold);
  letter-spacing:-.04em; }
.ui-hero-line, .ui-hero-accent { display:block; }
.ui-hero-accent { color:var(--color-muted); }
.ui-hero-text { margin:1.25rem 0 0; max-width:36rem; color:var(--color-muted); font-size:var(--font-size-lg); }
.ui-hero-actions { display:flex; flex-wrap:wrap; justify-content:flex-start; gap:.75rem; margin-top:2rem; }
.ui-hero-preview { margin:4rem 0 0; text-align:left; background:var(--color-bg);
  border:1px solid var(--color-line); border-radius:var(--radius-xl); overflow:hidden; }
.ui-hero-preview-body { padding:1rem; }
@media (min-width: 40rem) { .ui-hero { padding:9rem 1.5rem 5rem; } .ui-hero-title { font-size:3.5rem; } }
@media (min-width: 64rem) { .ui-hero-title { font-size:4.5rem; } }

/* Sections share the 72rem column; heads are left-aligned. Steps and features are hairline-divided, never cards. */
.ui-section { max-width:72rem; margin:0 auto; padding:4rem 1rem; }
.ui-section-head { max-width:40rem; margin:0 0 2.5rem; text-align:left; }
.ui-section-title { margin:0; font-size:var(--font-size-3xl); line-height:1.15; font-weight:var(--weight-semibold); letter-spacing:-.035em; }
.ui-section-intro { margin:.75rem 0 0; color:var(--color-muted); font-size:var(--font-size-lg); }
.ui-features, .ui-steps { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:1fr; }
/* Feature hairlines sit on the items (right and bottom) plus the grid's top and left edge, so a last row that is not
   full leaves blank canvas, never a grey block. */
.ui-features { border-top:1px solid var(--color-line); border-left:1px solid var(--color-line); }
.ui-feature { padding:1.75rem 1.5rem; border-right:1px solid var(--color-line); border-bottom:1px solid var(--color-line); }
.ui-feature-icon { display:flex; margin:0 0 1rem; color:var(--color-muted); }
.ui-feature-icon .ui-icon { width:1.125rem; height:1.125rem; }
.ui-steps { border-top:1px solid var(--color-line); }
.ui-step { padding:1.5rem 0; }
.ui-step + .ui-step { border-top:1px solid var(--color-line); }
.ui-feature-title { margin:0 0 .375rem; font-size:var(--font-size-base); font-weight:var(--weight-medium);
  letter-spacing:-.01em; }
.ui-step-title { margin:1rem 0 .375rem; font-size:var(--font-size-base); font-weight:var(--weight-medium);
  letter-spacing:-.01em; }
.ui-feature-text, .ui-step-text { margin:0; color:var(--color-muted); font-size:var(--font-size-md); }
.ui-step-number { display:block; color:var(--color-muted); font-family:var(--font-mono); font-size:var(--font-size-xs);
  font-weight:var(--weight-medium); font-variant-numeric:tabular-nums; }
.ui-step-meta { margin:1rem 0 0; color:var(--color-muted); font-family:var(--font-mono); font-size:var(--font-size-xs); }
@media (min-width: 40rem) {
  .ui-section { padding:5rem 1.5rem; }
  .ui-features { grid-template-columns:repeat(2, minmax(0, 1fr)); }
  .ui-section-title { font-size:2.25rem; }
}
@media (min-width: 64rem) {
  .ui-section { padding:6rem 1.5rem; }
  .ui-features, .ui-steps { grid-template-columns:repeat(3, minmax(0, 1fr)); }
  .ui-step { padding:1.75rem 1.5rem; }
  .ui-step:nth-child(3n+1) { padding-left:0; }
  .ui-step + .ui-step { border-top:0; }
  .ui-step:not(:nth-child(3n+1)) { border-left:1px solid var(--color-line); }
  .ui-step:nth-child(n+4) { border-top:1px solid var(--color-line); }
}

/* 12. Legacy page frame (header.site, footer.site), kept until every page uses the app shell -------------------- */
header.site { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem 1rem;
  padding:.75rem 1.25rem; border-bottom:1px solid var(--color-line); background:var(--color-bg); }
header.site .brand { font-weight:var(--weight-semibold); }
header.site form { display:inline; }
header.site nav a { margin-right:1rem; }
footer.site { max-width:1180px; margin:2rem auto; padding:0 1.25rem; color:var(--color-muted); font-size:var(--font-size-sm); }

/* 13. Visible keyboard focus everywhere (WCAG 2.4.7). */
:focus-visible { outline:3px solid var(--color-focus); outline-offset:2px; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible,
summary:focus-visible { outline:3px solid var(--color-focus); outline-offset:2px; }
.ui-chip:has(input:focus-visible) { outline:3px solid var(--color-focus); outline-offset:2px; }

/* 14. Motion, only for people who did not ask for reduced motion (keyframes from the landing template). */
@keyframes ui-fade-in { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:none; } }
@keyframes ui-slide-down { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:none; } }
@media (prefers-reduced-motion: no-preference) {
  html { scroll-behavior:smooth; }
  .ui-button, .ui-nav-link, .ui-tab, .ui-chip, .ui-pill, .ui-sitenav-list a {
    transition-property:background-color, border-color, color, box-shadow; transition-duration:var(--motion-fast);
    transition-timing-function:var(--motion-easing); }
  .ui-button:active:not(:disabled) { transform:translateY(1px); }
  .ui-mobile-menu[open] .ui-mobile-panel, .ui-sitenav-mobile[open] .ui-sitenav-panel {
    animation:ui-slide-down var(--motion-base) var(--motion-easing); }
  .ui-hero-inner > * { animation:ui-fade-in var(--motion-entrance) var(--motion-easing) both; }
  .ui-hero-inner > :nth-child(2) { animation-delay:var(--motion-stagger); }
  .ui-hero-inner > :nth-child(3) { animation-delay:calc(var(--motion-stagger) * 2); }
  .ui-hero-inner > :nth-child(4) { animation-delay:calc(var(--motion-stagger) * 3); }
  .ui-hero-inner > :nth-child(5) { animation-delay:calc(var(--motion-stagger) * 4); }
}

/* 15. Forced colours (Windows high contrast): drop decorative fills, keep the state visible. */
@media (forced-colors: active) {
  .ui-nav-link[aria-current="page"], .ui-tab[aria-current="page"] { outline:2px solid CanvasText; }
  .ui-badge, .ui-button { border:1px solid CanvasText; }
  .ui-badge-dot, .ui-badge::before { forced-color-adjust:none; border:1px solid CanvasText; }
}

/* 16. Dashboard and data visualisation (Profound, Linear, Geist, Tremor, Carbon) ----------------------------- */
/* Colour is for data only: surfaces stay neutral, series colours come from --chart-1..8 via .ui-series-n. */
${typeClasses()}
${seriesClasses()}
.ui-num, .ui-metric-value, .ui-chart-y, .ui-chart-x, .ui-bar-list-value, .ui-facet-count, .ui-rank, .ui-meter-value,
.ui-legend-value, .ui-donut-value, .ui-chart-data td { font-variant-numeric:tabular-nums; }

.ui-metric-grid { display:grid; gap:1rem; grid-template-columns:repeat(auto-fit, minmax(14rem, 1fr)); margin:0 0 1.5rem; }
.ui-metric { display:flex; flex-direction:column; gap:.25rem; min-width:0; padding:1rem 1.25rem; background:var(--color-bg);
  border:1px solid var(--color-line); border-radius:var(--radius-lg); }
.ui-metric-head { display:flex; align-items:center; justify-content:space-between; gap:.75rem; }
.ui-metric-label { color:var(--color-muted); font-size:var(--type-label-13-size); line-height:var(--type-label-13-line);
  font-weight:var(--weight-medium); text-decoration:none; }
a.ui-metric-label:hover { color:var(--color-ink); text-decoration:underline; }
.ui-metric-icon { display:inline-flex; color:var(--color-muted); }
.ui-metric-value { margin:.375rem 0 0; font-size:var(--type-heading-32-size); line-height:var(--type-heading-32-line);
  font-weight:var(--weight-medium); letter-spacing:-.03em; overflow-wrap:anywhere; }
.ui-metric-unit { color:var(--color-muted); font-size:var(--type-heading-16-size); font-weight:var(--weight-medium); letter-spacing:0; }
.ui-metric-foot { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; margin:0; font-size:var(--type-label-13-size);
  line-height:var(--type-label-13-line); }
.ui-metric-hint { color:var(--color-muted); }
.ui-metric-spark { margin-top:.5rem; }

.ui-delta { display:inline-flex; align-items:center; gap:.125rem; font-size:var(--type-label-12-size); line-height:var(--type-label-12-line);
  font-weight:var(--weight-medium); white-space:nowrap; font-variant-numeric:tabular-nums; }
.ui-delta-good { color:var(--color-ok); }
.ui-delta-bad { color:var(--color-bad); }
.ui-delta-neutral { color:var(--color-muted); }

.ui-sparkline { display:block; width:100%; height:2rem; overflow:visible; }
.ui-sparkline-line { fill:none; stroke:var(--series); stroke-width:1.5; stroke-linejoin:round; stroke-linecap:round; }
.ui-sparkline-area { fill:var(--series); fill-opacity:.1; stroke:none; }

/* Chart frame: HTML y labels beside a stretched SVG plot, HTML x labels below (text never stretches). */
.ui-chart { --chart-height:12rem; min-width:0; }
.ui-chart-frame { display:grid; grid-template-columns:auto minmax(0, 1fr); column-gap:.75rem; }
.ui-chart-y { display:flex; flex-direction:column; justify-content:space-between; height:var(--chart-height); margin:0; padding:0;
  list-style:none; color:var(--color-muted); font-size:var(--type-label-12-size); line-height:var(--type-label-12-line); }
.ui-chart-y li { display:flex; align-items:center; justify-content:flex-end; height:0; }
.ui-chart-plot { min-width:0; }
.ui-chart-svg { display:block; width:100%; height:var(--chart-height); overflow:visible; }
.ui-chart-grid { pointer-events:none; }
.ui-chart-gridline { stroke:var(--color-line); stroke-width:1; }
.ui-chart-line { fill:none; stroke:var(--series); stroke-width:2; stroke-linejoin:round; stroke-linecap:round; }
.ui-chart-area { fill:var(--series); fill-opacity:.12; stroke:none; }
.ui-chart-bar { fill:var(--series); stroke:var(--color-bg); stroke-width:1; }
.ui-chart-x { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0, 1fr); margin:.5rem 0 0; padding:0; list-style:none;
  color:var(--color-muted); font-size:var(--type-label-12-size); line-height:var(--type-label-12-line); white-space:nowrap; }
.ui-chart-x li { justify-self:center; }
.ui-chart-x li:first-child { justify-self:start; }
.ui-chart-x li:last-child { justify-self:end; }
.ui-chart-x li:only-child, .ui-chart-x-slots li, .ui-chart-x-slots li:first-child, .ui-chart-x-slots li:last-child {
  justify-self:center; }
.ui-chart-x-slots li { max-width:100%; overflow:hidden; text-overflow:ellipsis; }
.ui-chart-legend { display:flex; flex-wrap:wrap; gap:.375rem 1rem; margin:0 0 .75rem; padding:0; list-style:none;
  color:var(--color-muted); font-size:var(--type-label-13-size); line-height:var(--type-label-13-line); }
.ui-legend-item { display:inline-flex; align-items:center; gap:.4rem; min-width:0; }
.ui-legend-swatch { flex:none; overflow:visible; }
.ui-legend-line { stroke:var(--series); stroke-width:2.5; }
.ui-legend-dot { flex:none; width:.625rem; height:.625rem; border-radius:var(--radius-xs); background:var(--series); }
.ui-legend-label { color:var(--color-ink); min-width:0; overflow:hidden; text-overflow:ellipsis; }
.ui-legend-value { margin-left:auto; padding-left:.75rem; color:var(--color-muted); }
.ui-chart-data { margin-top:.75rem; font-size:var(--type-label-13-size); }
.ui-chart-data > summary { width:fit-content; cursor:pointer; color:var(--color-muted); }
.ui-chart-data > summary:hover { color:var(--color-ink); }
.ui-chart-data .ui-table-scroll { margin-top:.5rem; }
.ui-chart-data .ui-table { font-size:var(--type-label-13-size); }
.ui-chart-data .ui-table th, .ui-chart-data .ui-table td { padding:.4rem .75rem; }
.ui-chart-empty .ui-empty { min-height:var(--chart-height); justify-content:center; }

.ui-line-chart .ui-chart-svg, .ui-area-chart .ui-chart-svg { overflow:visible; }
.ui-bar-chart .ui-chart-svg { overflow:hidden; }
.ui-bar-chart-stacked .ui-chart-legend { margin-bottom:.75rem; }

.ui-donut-chart { display:grid; gap:1rem; align-items:center; }
.ui-donut { display:grid; place-items:center; width:10rem; max-width:100%; margin:0 auto; }
.ui-donut > * { grid-area:1 / 1; }
.ui-donut-svg { display:block; width:100%; height:auto; }
.ui-donut-track { fill:none; stroke:var(--color-neutral-bg); stroke-width:14; }
.ui-donut-segment { fill:var(--series); stroke:var(--color-bg); stroke-width:1; }
.ui-donut-center { display:flex; flex-direction:column; align-items:center; margin:0; text-align:center; }
.ui-donut-value { font-size:var(--type-heading-24-size); line-height:var(--type-heading-24-line);
  font-weight:var(--type-heading-24-weight); letter-spacing:var(--type-heading-24-tracking); }
.ui-donut-label { color:var(--color-muted); font-size:var(--type-label-12-size); line-height:var(--type-label-12-line); }
.ui-donut-chart .ui-chart-legend { flex-direction:column; flex-wrap:nowrap; gap:.375rem; margin:0; }
.ui-donut-chart .ui-legend-item { display:flex; }

/* Bar list: label on a tinted bar, value on the right. */
.ui-bar-list { display:grid; gap:.375rem; margin:0; padding:0; list-style:none; }
.ui-bar-list-item { display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:center; gap:.75rem; }
.ui-bar-list-track { position:relative; display:flex; align-items:center; min-width:0; min-height:2rem; }
.ui-bar-list-svg { position:absolute; inset:0; width:100%; height:100%; border-radius:var(--radius); overflow:hidden; }
.ui-bar-list-bar { fill:var(--series); fill-opacity:.16; }
.ui-bar-list-label { position:relative; min-width:0; padding:0 .625rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  color:var(--color-ink); font-size:var(--type-label-14-size); line-height:var(--type-label-14-line); }
.ui-bar-list-label a { color:inherit; text-decoration:none; }
.ui-bar-list-label a:hover { text-decoration:underline; }
.ui-bar-list-value { color:var(--color-ink); font-size:var(--type-label-14-size); font-weight:var(--weight-medium); }

.ui-meter { margin:0 0 1rem; }
.ui-meter:last-child { margin-bottom:0; }
.ui-meter-head { display:flex; flex-wrap:wrap; justify-content:space-between; gap:.25rem .75rem; margin:0 0 .375rem;
  font-size:var(--type-label-13-size); line-height:var(--type-label-13-line); }
.ui-meter-label { font-weight:var(--weight-medium); }
.ui-meter-value { color:var(--color-muted); }
.ui-meter-svg { display:block; width:100%; height:.5rem; border-radius:var(--radius-full); overflow:hidden; }
.ui-meter-track { fill:var(--color-neutral-bg); }
.ui-meter-fill, .ui-meter-ok .ui-meter-fill { fill:var(--chart-1); }
.ui-meter-warn .ui-meter-fill { fill:var(--color-warn); }
.ui-meter-bad .ui-meter-fill { fill:var(--color-bad); }
.ui-meter-warn .ui-meter-value { color:var(--color-warn); font-weight:var(--weight-medium); }
.ui-meter-bad .ui-meter-value { color:var(--color-bad); font-weight:var(--weight-medium); }
.ui-meter-hint { margin:.375rem 0 0; color:var(--color-muted); font-size:var(--type-label-12-size); }

.ui-segmented { display:inline-flex; max-width:100%; overflow-x:auto; }
.ui-segmented-list { display:inline-flex; gap:.125rem; margin:0; padding:.1875rem; list-style:none; background:var(--color-panel);
  border:1px solid var(--color-line); border-radius:var(--radius-lg); }
.ui-segment { display:inline-flex; align-items:center; min-height:1.75rem; padding:.25rem .75rem; border-radius:var(--radius);
  color:var(--color-muted); font-size:var(--type-label-13-size); font-weight:var(--weight-medium); text-decoration:none; white-space:nowrap; }
.ui-segment:hover { color:var(--color-ink); background:var(--color-neutral-bg); text-decoration:none; }
.ui-segment[aria-current="page"] { background:var(--color-bg); color:var(--color-ink);
  box-shadow:inset 0 0 0 1px var(--color-line); }

.ui-facet { min-width:0; margin:0 0 1rem; padding:0; border:0; }
.ui-facet-title { margin:0 0 .375rem; padding:0; color:var(--color-muted); font-size:var(--type-label-12-size); font-weight:var(--weight-medium); }
.ui-facet-list { display:grid; gap:.125rem; margin:0; padding:0; list-style:none; }
.ui-facet-option { display:flex; align-items:center; gap:.5rem; min-height:2rem; padding:.25rem .5rem; border-radius:var(--radius);
  color:var(--color-ink); font-size:var(--type-label-14-size); text-decoration:none; cursor:pointer; }
.ui-facet-option:hover { background:var(--color-panel); text-decoration:none; }
.ui-facet-option[aria-current="true"] { background:var(--color-neutral-bg); color:var(--color-ink); font-weight:var(--weight-medium); }
.ui-facet-option:has(input:focus-visible) { outline:3px solid var(--color-focus); outline-offset:2px; }
.ui-facet-label { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ui-facet-count { margin-left:auto; color:var(--color-muted); font-size:var(--type-label-12-size); }
.ui-facet-option[aria-current="true"] .ui-facet-count { color:var(--color-ink); }

.ui-ranked-table .ui-rank, .ui-ranked-table .ui-rank-head { width:3.5rem; color:var(--color-muted); }
.ui-ranked-table tbody th a { color:var(--color-ink); text-decoration:none; }
.ui-ranked-table tbody th a:hover { text-decoration:underline; }

.ui-activity { margin:0; padding:0; list-style:none; }
.ui-activity-item { display:grid; grid-template-columns:auto minmax(0, 1fr) auto; align-items:start; gap:.75rem; padding:.75rem 0;
  border-bottom:1px solid var(--color-line); }
.ui-activity-item:last-child { border-bottom:0; }
.ui-activity-marker { width:.5rem; height:.5rem; margin-top:.4rem; border-radius:50%; background:var(--color-control); }
.ui-activity-body { min-width:0; }
.ui-activity-line { margin:0; font-size:var(--type-label-14-size); line-height:var(--type-label-14-line); overflow-wrap:anywhere; }
.ui-activity-actor { font-weight:var(--weight-medium); }
.ui-activity-action { padding:.0625rem .3rem; border-radius:var(--radius-sm); background:var(--color-neutral-bg); font-size:var(--type-mono-12-size); }
.ui-activity-targets { color:var(--color-ink); }
.ui-activity-target { font-family:var(--font-mono); font-size:var(--type-mono-13-size); }
.ui-activity-meta { display:flex; flex-wrap:wrap; gap:.25rem .75rem; margin:.125rem 0 0; color:var(--color-muted);
  font-size:var(--type-label-12-size); line-height:var(--type-label-12-line); }

.ui-dash-section { display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:.5rem 1rem; margin:2rem 0 1rem; }
.ui-dash-section-heading { min-width:0; flex:1 1 16rem; }
.ui-dash-section-title { margin:0; font-size:var(--type-heading-20-size); line-height:var(--type-heading-20-line);
  font-weight:var(--type-heading-20-weight); letter-spacing:var(--type-heading-20-tracking); }
.ui-dash-section-description { margin:.25rem 0 0; color:var(--color-muted); font-size:var(--type-copy-14-size); }
.ui-dash-section-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }

.ui-dash-grid { display:grid; grid-template-columns:minmax(0, 1fr); gap:1rem; margin:0 0 1.5rem; }
.ui-dash-cell { display:flex; flex-direction:column; min-width:0; }
.ui-dash-cell > .ui-card { flex:1; margin:0; }
@media (min-width: 40rem) {
  .ui-dash-grid { grid-template-columns:repeat(12, minmax(0, 1fr)); }
  .ui-span-3, .ui-span-4 { grid-column:span 6; }
  .ui-span-6, .ui-span-8, .ui-span-12 { grid-column:span 12; }
}
@media (min-width: 64rem) {
  .ui-span-3 { grid-column:span 3; } .ui-span-4 { grid-column:span 4; } .ui-span-6 { grid-column:span 6; }
  .ui-span-8 { grid-column:span 8; } .ui-span-12 { grid-column:span 12; }
}

/* Density: tighter cards for wall displays and dense audit overviews. */
.ui-dense { gap:.75rem; }
.ui-dense .ui-card-header { padding:.875rem 1rem .75rem; }
.ui-dense .ui-card-body { padding:0 1rem 1rem; }
.ui-dense .ui-metric { padding:.75rem 1rem; }
.ui-dense .ui-chart { --chart-height:9rem; }
.ui-dense .ui-bar-list-track { min-height:1.75rem; }

@media (prefers-reduced-motion: no-preference) {
  .ui-segment, .ui-facet-option { transition-property:background-color, color, box-shadow;
    transition-duration:var(--motion-fast); transition-timing-function:var(--motion-easing); }
}

/* Forced colours: lines become CanvasText and stay apart by their dash pattern. Bar, donut and legend-dot parts keep
   their series colour (forced-color-adjust:none) with a CanvasText outline, because a single system colour would make
   every part look the same; the legend (in stack and clockwise order) and the data table carry the same values. */
@media (forced-colors: active) {
  .ui-chart-line, .ui-legend-line, .ui-sparkline-line { stroke:CanvasText; }
  .ui-chart-area, .ui-sparkline-area { fill:none; }
  .ui-chart-bar, .ui-donut-segment { forced-color-adjust:none; stroke:CanvasText; }
  .ui-chart-gridline { stroke:GrayText; }
  .ui-legend-dot { forced-color-adjust:none; border:1px solid CanvasText; }
  .ui-bar-list-bar, .ui-meter-fill { fill:Highlight; fill-opacity:1; }
  .ui-bar-list-label { color:CanvasText; }
  .ui-bar-list-svg { opacity:.35; }
  .ui-meter-track { fill:Canvas; stroke:CanvasText; }
  .ui-segment[aria-current="page"], .ui-facet-option[aria-current="true"] { outline:2px solid CanvasText; }
  .ui-delta { border:1px solid CanvasText; }
}

/* 17. Token specimens: swatches, type, font sizes, weights, spacing, radius, shadow, page lists ------------- */
.ui-swatch-grid { list-style:none; margin:0; padding:0; display:grid; gap:.75rem;
  grid-template-columns:repeat(auto-fill, minmax(10.5rem, 1fr)); }
.ui-swatch { display:grid; gap:.375rem; align-content:start; min-width:0; }
.ui-swatch-chip { display:block; height:3rem; border-radius:var(--radius); border:1px solid var(--color-line); }
.ui-swatch-name { font-size:var(--font-size-xs); font-weight:var(--weight-medium); }
.ui-swatch-value, .ui-swatch-ratio { font-family:var(--font-mono); font-size:var(--font-size-2xs); color:var(--color-muted);
  font-variant-numeric:tabular-nums; }
.ui-swatch-note { font-size:var(--font-size-2xs); color:var(--color-muted); line-height:1.35; }
${swatchClasses()}
.ui-specimen-list { list-style:none; margin:0; padding:0; display:grid; }
.ui-specimen { display:grid; gap:.25rem; padding:.75rem 0; border-bottom:1px solid var(--color-line); min-width:0; }
.ui-specimen:last-child { border-bottom:0; }
.ui-specimen-meta { font-family:var(--font-mono); font-size:var(--font-size-2xs); color:var(--color-muted); }
.ui-specimen-sample { overflow-wrap:anywhere; }
.ui-space-sample { display:block; height:.75rem; border-radius:var(--radius-xs); background:var(--chart-1); }
.ui-space-sample-xs { width:var(--space-xs); } .ui-space-sample-sm { width:var(--space-sm); }
.ui-space-sample-md { width:var(--space-md); } .ui-space-sample-lg { width:var(--space-lg); }
.ui-space-sample-xl { width:var(--space-xl); }
.ui-shape-grid { display:grid; gap:1rem; grid-template-columns:repeat(auto-fill, minmax(8rem, 1fr)); }
.ui-shape-sample { display:grid; place-items:center; min-height:5rem; padding:.5rem; text-align:center;
  border:1px solid var(--color-line); background:var(--color-bg); font-family:var(--font-mono); font-size:var(--font-size-2xs);
  color:var(--color-muted); }
.ui-radius-sample { border-radius:var(--radius); } .ui-radius-sample-lg { border-radius:var(--radius-lg); }
.ui-radius-sample-xs { border-radius:var(--radius-xs); } .ui-radius-sample-sm { border-radius:var(--radius-sm); }
.ui-radius-sample-xl { border-radius:var(--radius-xl); } .ui-radius-sample-full { border-radius:var(--radius-full); }
${scaleSampleClasses()}
.ui-specimen-row { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:.25rem 1rem; }
.ui-specimen-note { font-size:var(--font-size-2xs); color:var(--color-muted); }
.ui-toc { margin:0 0 var(--space-md); }
.ui-toc-list { list-style:none; margin:0; padding:0; display:flex; flex-wrap:wrap; gap:.375rem; }
.ui-toc-list a { display:inline-block; padding:.25rem .625rem; border:1px solid var(--color-line); border-radius:var(--radius);
  background:var(--color-bg); color:var(--color-ink); font-size:var(--font-size-xs); text-decoration:none; }
.ui-toc-list a:hover { border-color:var(--color-control); }
.ui-anchor-target { scroll-margin-top:4.5rem; }
.ui-principles { list-style:none; margin:0 0 var(--space-lg); padding:0; border-bottom:1px solid var(--color-line); }
.ui-principles-item { padding:.75rem 0; border-top:1px solid var(--color-line); font-size:var(--font-size-sm); }
.ui-principles strong { font-weight:var(--weight-medium); }
.ui-principles-detail { color:var(--color-muted); }
.ui-shadow-sample-overlay { box-shadow:var(--shadow-overlay); border-radius:var(--radius); }
@media (forced-colors: active) { .ui-swatch-chip { forced-color-adjust:none; } }
`;
