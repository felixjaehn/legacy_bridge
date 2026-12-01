/**
 * Styles of the public pages outside the console: the landing page at "/" and the photo side of the sign-in page.
 * Very dark, full-bleed photos, large calm headlines in regular weight, hairlines and few words. No gradients, no glow,
 * no blur: text over a photo sits on one flat, semi-transparent scrim colour, and the test in
 * `packages/web/test/public-pages.test.ts` proves at least 4.5:1 for that text over any photo pixel, even pure white.
 */

/** Flat scrim laid over every photo that carries text (one colour, no gradient). */
export const SCRIM = { color: '#000000', alpha: 0.6 } as const;

/** The only text colours allowed on the scrim: headline and buttons, then body text. */
export const ON_SCRIM = '#ffffff';
export const ON_SCRIM_SOFT = '#ededed';

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** The colour a photo pixel turns into under the scrim (plain alpha compositing in sRGB, as browsers do). */
export function underScrim(pixel: string, scrim: { color: string; alpha: number } = SCRIM): string {
  const rgb = (c: string) => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));
  const top = rgb(scrim.color);
  return `#${rgb(pixel)
    .map((v, i) => hex(top[i]! * scrim.alpha + v * (1 - scrim.alpha)))
    .join('')}`;
}

const rgba = ({ color, alpha }: { color: string; alpha: number }) =>
  `rgba(${[1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)).join(', ')}, ${alpha})`;

export const PUBLIC_CSS = `
/* 7. Public pages: landing page and the photo side of the sign-in page (dark mode, photos under a flat scrim). ---- */
:root { --public-scrim:${rgba(SCRIM)}; --public-on-scrim:${ON_SCRIM}; --public-on-scrim-soft:${ON_SCRIM_SOFT};
  --public-on-scrim-line:rgba(255, 255, 255, .28); }
.public-body { margin:0; background:var(--color-canvas); color:var(--color-ink); }
.public-demo-banner { background:var(--color-warn-bg); border-bottom:1px solid var(--color-warn); color:var(--color-ink);
  font-size:var(--font-size-xs); font-weight:var(--weight-medium); line-height:1.45; text-align:center;
  padding:.5rem 1.25rem; }
.public-demo-banner p { margin:0 auto; max-width:80rem; }
.public-stage { position:relative; }
main.public { max-width:none; margin:0; padding:0; }
main.public:focus { outline:none; }
.public-photo { position:absolute; inset:0; margin:0; }
.public-photo img { display:block; width:100%; height:100%; object-fit:cover; }
.public-photo::after { content:""; position:absolute; inset:0; background:var(--public-scrim); }

.public-nav { position:absolute; top:0; left:0; right:0; z-index:var(--layer-sticky); }
.public-nav-inner { max-width:80rem; margin:0 auto; padding:1.5rem 1.25rem; display:flex; align-items:center;
  justify-content:space-between; gap:1rem; }
.public-brand { color:var(--public-on-scrim); text-decoration:none; font-size:var(--font-size-base);
  font-weight:var(--weight-medium); letter-spacing:-.02em; }
.public-brand:hover { color:var(--public-on-scrim); text-decoration:none; }
.public-nav-links { display:flex; align-items:center; gap:2rem; list-style:none; margin:0; padding:0; }
.public-nav-links a { color:var(--public-on-scrim-soft); text-decoration:none; font-size:var(--font-size-sm); }
.public-nav-links a:hover { color:var(--public-on-scrim); text-decoration:underline; text-underline-offset:.3em; }
.public-nav-links li:not(:last-child) { display:none; }

.public-hero { position:relative; display:flex; align-items:flex-end; min-height:100vh; min-height:100svh;
  overflow:hidden; background:var(--color-canvas); color:var(--public-on-scrim); }
.public-hero-inner { position:relative; width:100%; max-width:80rem; margin:0 auto; padding:9rem 1.25rem 4.5rem; }
.public-hero-title { margin:0; max-width:17ch; color:var(--public-on-scrim); font-size:2.5rem; line-height:1.05;
  font-weight:var(--weight-regular); letter-spacing:-.04em; }
.public-hero-text { margin:1.75rem 0 0; max-width:34rem; color:var(--public-on-scrim-soft); font-size:var(--font-size-lg);
  line-height:1.55; }
.public-actions { display:flex; flex-wrap:wrap; gap:.75rem; margin:2.5rem 0 0; }
.public-hero .ui-button-outline, .public-hero .ui-button-outline:hover { background:transparent;
  border-color:var(--public-on-scrim); color:var(--public-on-scrim); }

.public-statement-section { max-width:80rem; margin:0 auto; padding:8rem 1.25rem; }
.public-statement { margin:0; max-width:24ch; font-size:2.25rem; line-height:1.2; font-weight:var(--weight-regular);
  letter-spacing:-.03em; }

.public-feature { max-width:80rem; margin:0 auto; padding:0 1.25rem 8rem; display:grid; gap:2.5rem; align-items:end; }
.public-feature-photo { margin:0; background:var(--color-bg); }
.public-feature-photo img { display:block; width:100%; height:auto; }
.public-feature-body { padding-top:1.5rem; border-top:1px solid var(--color-line); }
.public-label { margin:0 0 1.25rem; color:var(--color-muted); font-size:var(--font-size-sm); }
.public-title { margin:0; max-width:18ch; font-size:2.25rem; line-height:1.12; font-weight:var(--weight-regular);
  letter-spacing:-.03em; }
.public-text { margin:1.25rem 0 0; max-width:30rem; color:var(--color-muted); font-size:var(--font-size-base); line-height:1.6; }
.public-text code, .public-step-text code { color:var(--color-ink); font-size:.9em; }

.public-section { max-width:80rem; margin:0 auto; padding:8rem 1.25rem; border-top:1px solid var(--color-line); }
.public-steps { list-style:none; margin:4rem 0 0; padding:0; display:grid; gap:0 2.5rem; }
.public-step { display:grid; gap:.75rem; align-content:start; padding:2rem 0 2.5rem; border-top:1px solid var(--color-line); }
.public-step-number { color:var(--color-muted); font-family:var(--font-mono); font-size:var(--font-size-sm);
  font-variant-numeric:tabular-nums; }
.public-step-title { margin:0; font-size:var(--font-size-xl); line-height:1.3; font-weight:var(--weight-regular);
  letter-spacing:-.02em; }
.public-step-text { margin:0; max-width:28rem; color:var(--color-muted); line-height:1.6; }
.public-apps { display:grid; gap:0; margin:4rem 0 0; }
.public-apps > div { display:grid; gap:.5rem 2.5rem; padding:1.5rem 0; border-top:1px solid var(--color-line); }
.public-apps dt { font-size:var(--font-size-lg); letter-spacing:-.01em; }
.public-apps dd { margin:0; max-width:36rem; color:var(--color-muted); line-height:1.6; }
.public-command { display:inline-block; margin:0; padding:.5rem .75rem; border:1px solid var(--color-line);
  border-radius:var(--radius); color:var(--color-ink); font-family:var(--font-mono); font-size:var(--font-size-sm); }
.public-section .public-actions { align-items:center; }

.public-footer { border-top:1px solid var(--color-line); color:var(--color-muted); font-size:var(--font-size-sm); }
.public-footer-inner { max-width:80rem; margin:0 auto; padding:3rem 1.25rem; display:flex; flex-wrap:wrap;
  align-items:baseline; justify-content:space-between; gap:1rem 2.5rem; }
.public-footer-inner p { margin:0; max-width:44rem; }
.public-footer a { color:var(--color-muted); }
.public-footer a:hover { color:var(--color-ink); }
.public-footer .public-brand { color:var(--color-ink); }

@media (min-width: 40rem) {
  .public-nav-inner, .public-hero-inner, .public-statement-section, .public-feature, .public-section,
  .public-footer-inner { padding-left:2.5rem; padding-right:2.5rem; }
  .public-nav-links li:not(:last-child) { display:list-item; }
  .public-hero-title { font-size:3.5rem; }
  .public-hero-inner { padding-bottom:6rem; }
  .public-apps > div { grid-template-columns:12rem minmax(0, 1fr); }
}
/* 8. Demo mode at /demo: same dark public style on plain canvas (no photo), hairlines, status always a word. ------ */
.demo-top { border-bottom:1px solid var(--color-line); }
.demo-top-inner { max-width:64rem; margin:0 auto; padding:1rem 1.25rem; display:flex; flex-wrap:wrap; align-items:center;
  justify-content:space-between; gap:.5rem 1.5rem; }
.demo-top .public-brand { color:var(--color-ink); }
.demo-session { margin:0; color:var(--color-muted); font-size:var(--font-size-sm); }
.demo-reset { margin:0; }
main.demo { max-width:64rem; margin:0 auto; padding:2rem 1.25rem 5rem; }
main.demo:focus { outline:none; }
.demo-stepper ol { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr));
  border-top:1px solid var(--color-line); }
.demo-stepper li { border-bottom:1px solid var(--color-line); }
.demo-stepper a, .demo-stepper span[aria-disabled] { display:flex; align-items:baseline; gap:.625rem; padding:.875rem .25rem;
  color:var(--color-muted); text-decoration:none; font-size:var(--font-size-sm); }
.demo-stepper span[aria-disabled] { cursor:default; }
.demo-stepper a:hover { color:var(--color-ink); }
.demo-stepper a[aria-current="step"] { margin-bottom:-1px; border-bottom:2px solid var(--color-ink); color:var(--color-ink);
  font-weight:var(--weight-medium); }
.demo-stepper-num { font-family:var(--font-mono); font-variant-numeric:tabular-nums; }
.demo-heading { padding:3.5rem 0 2rem; }
.demo-heading .public-text { max-width:40rem; }
.demo-muted { color:var(--color-muted); }
.demo-cards { list-style:none; margin:1rem 0 0; padding:0; display:grid; gap:1.25rem; }
.demo-card { display:grid; gap:.875rem; align-content:start; justify-items:start; padding:1.75rem;
  border:1px solid var(--color-line); border-radius:var(--radius-lg); background:var(--color-bg); }
.demo-card-title { margin:0; font-size:var(--font-size-2xl); font-weight:var(--weight-regular); letter-spacing:-.02em; }
.demo-card-text { margin:0; max-width:30rem; color:var(--color-muted); line-height:1.6; }
.demo-card-input { margin:0 0 .5rem; font-size:var(--font-size-sm); }
.demo-scenario { margin:0 0 2rem; padding:1.5rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-bg); display:grid; gap:1.25rem; }
.demo-scenario-item { display:grid; gap:.375rem; align-content:start; }
.demo-scenario-label { margin:0; font-size:var(--font-size-xs); font-weight:var(--weight-medium); color:var(--color-ink);
  font-family:var(--font-mono); }
.demo-scenario-text { margin:0; color:var(--color-muted); font-size:var(--font-size-sm); line-height:1.6; }
.demo-section { padding:2rem 0 0; margin-top:2rem; border-top:1px solid var(--color-line); }
.demo-h2 { margin:0; font-size:var(--font-size-xl); font-weight:var(--weight-regular); letter-spacing:-.02em; }
.demo-text { margin:.625rem 0 1rem; max-width:44rem; color:var(--color-muted); line-height:1.6; }
.demo-text code, .demo-heading code, .demo-file-caption code { color:var(--color-ink); font-size:.9em; }
.demo-file { margin:0; border:1px solid var(--color-line); border-radius:var(--radius-lg); overflow:hidden; }
.demo-file-caption { display:flex; flex-wrap:wrap; justify-content:space-between; gap:.25rem 1rem; padding:.625rem .875rem;
  border-bottom:1px solid var(--color-line); background:var(--color-bg); font-size:var(--font-size-sm); }
.demo-code { margin:0; padding:1rem; overflow:auto; max-height:32rem; background:var(--color-canvas); color:var(--color-ink);
  font-family:var(--font-mono); font-size:var(--font-size-xs); line-height:1.6; white-space:pre; }
.demo-section > .demo-code { border:1px solid var(--color-line); border-radius:var(--radius-lg); }
.demo-code:focus-visible, .demo-scroll:focus-visible { outline:2px solid var(--color-focus); outline-offset:2px; }
.demo-code-small { max-height:16rem; margin-top:.75rem; border:1px solid var(--color-line); border-radius:var(--radius);
  white-space:pre-wrap; overflow-wrap:anywhere; }
.demo-ph { padding:0 .125rem; border-radius:var(--radius-xs); background:var(--color-neutral-bg); color:var(--color-ink); }
.demo-inline-link { color:var(--color-ink); text-decoration:underline; text-underline-offset:.2em; }
.demo-inline-link:hover { color:var(--color-ok); }
.demo-action { margin:0 0 1rem; }
.demo-error { margin:0 0 1.5rem; padding:.875rem 1rem; border:1px solid var(--color-bad); border-radius:var(--radius);
  background:var(--color-bad-bg); color:var(--color-ink); }
.demo-scroll { overflow-x:auto; border:1px solid var(--color-line); border-radius:var(--radius-lg); }
.demo-table { width:100%; border-collapse:collapse; font-size:var(--font-size-sm); }
.demo-table th { padding:.625rem .875rem; border-bottom:1px solid var(--color-line); color:var(--color-muted);
  font-weight:var(--weight-regular); text-align:left; white-space:nowrap; }
.demo-table td { padding:.625rem .875rem; border-bottom:1px solid var(--color-line); vertical-align:top; }
.demo-table tr:last-child td { border-bottom:0; }
.demo-table code { font-size:var(--font-size-xs); }
.demo-num { font-variant-numeric:tabular-nums; color:var(--color-muted); }
.demo-cell-sub { display:block; margin-top:.125rem; color:var(--color-muted); font-size:var(--font-size-xs); }
.demo-class { display:inline-block; padding:0 .375rem; border:1px solid var(--color-line); border-radius:var(--radius-xs);
  font-family:var(--font-mono); font-size:var(--font-size-xs); }
.demo-class-read { color:var(--color-ink); }
.demo-class-write { color:var(--color-warn); border-color:var(--color-warn); }
.demo-class-critical { color:var(--color-bad); border-color:var(--color-bad); }
.demo-legend { list-style:none; margin:.875rem 0 0; padding:0; display:flex; flex-wrap:wrap; gap:.5rem 1.5rem;
  color:var(--color-muted); font-size:var(--font-size-sm); }
.demo-datamap { margin:0; display:grid; }
.demo-datamap > div { display:grid; gap:.25rem 1.5rem; padding:.75rem 0; border-top:1px solid var(--color-line); align-items:baseline; }
.demo-datamap dt { min-width:0; overflow-wrap:anywhere; }
.demo-datamap dt code { font-size:var(--font-size-xs); }
.demo-datamap dd { margin:0; min-width:0; color:var(--color-muted); overflow-wrap:anywhere; font-size:var(--font-size-sm); }
.demo-timeline { list-style:none; margin:1.25rem 0 0; padding:0; display:grid; }
.demo-event { position:relative; display:grid; grid-template-columns:2rem minmax(0, 1fr); gap:1rem; padding:0 0 1.5rem; }
.demo-event:not(:last-child)::before { content:""; position:absolute; left:1rem; top:2rem; bottom:0; width:1px;
  background:var(--color-line); }
.demo-event-num { position:relative; display:inline-flex; align-items:center; justify-content:center; width:2rem; height:2rem;
  border:1px solid var(--color-control); border-radius:var(--radius-full); background:var(--color-canvas);
  color:var(--color-ink); font-family:var(--font-mono); font-size:var(--font-size-xs); }
.demo-event[data-ok="false"] .demo-event-num { border-color:var(--color-bad); color:var(--color-bad); }
.demo-event-body { min-width:0; padding-top:.25rem; }
.demo-event-top { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:.25rem 1rem; }
.demo-event-title { margin:0; font-size:var(--font-size-base); font-weight:var(--weight-medium); overflow-wrap:anywhere; }
.demo-event-text { margin:.375rem 0 0; max-width:44rem; color:var(--color-muted); line-height:1.6; overflow-wrap:anywhere; }
.demo-outcome { font-size:var(--font-size-sm); font-weight:var(--weight-medium); white-space:nowrap; }
.demo-outcome-ok { color:var(--color-ok); }
.demo-outcome-bad { color:var(--color-bad); }
.demo-event[data-kind="early"] .demo-outcome-ok, .demo-event[data-kind="self"] .demo-outcome-ok,
.demo-event[data-kind="write"] .demo-outcome-ok { color:var(--color-warn); }
.demo-timeline-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.75rem 1.25rem; }
.demo-play-controls { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
.demo-play-status { color:var(--color-muted); font-family:var(--font-mono); font-size:var(--font-size-xs);
  font-variant-numeric:tabular-nums; }
.demo-gate-box { margin:1.25rem 0 1.5rem; padding:1.25rem 1.5rem; border:1px solid var(--color-control);
  border-radius:var(--radius-lg); background:var(--color-bg); }
.demo-gate-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:1rem 1.5rem; }
.demo-gate-title { margin:0; font-size:var(--font-size-base); font-weight:var(--weight-medium); }
.demo-gate-lead { margin:.375rem 0 0; color:var(--color-muted); font-size:var(--font-size-sm); line-height:1.5; max-width:42rem; }
.demo-gate-outcome { margin:.875rem 0 0; }
body.demo-dash-open { overflow:hidden; }
.demo-fs { position:fixed; inset:0; z-index:var(--layer-overlay); overflow-y:auto; background:var(--color-canvas);
  color:var(--color-ink); }
.demo-fs-bar { position:sticky; top:0; z-index:var(--layer-sticky); background:var(--color-canvas);
  border-bottom:1px solid var(--color-line); }
.demo-fs-bar-inner { max-width:74rem; margin:0 auto; padding:.875rem 1.25rem; display:flex; flex-wrap:wrap;
  align-items:center; justify-content:space-between; gap:.75rem 1.5rem; }
.demo-fs-brand { display:flex; flex-wrap:wrap; align-items:center; gap:.75rem; }
.demo-fs-sep { color:var(--color-line); }
.demo-fs-sub { color:var(--color-muted); font-size:var(--font-size-sm); }
.demo-fs-pill { display:inline-block; padding:.125rem .5rem; border:1px solid var(--color-warn);
  border-radius:var(--radius-full); background:var(--color-warn-bg); color:var(--color-warn);
  font-size:var(--font-size-xs); font-weight:var(--weight-medium); }
.demo-fs-pill[data-state="approved"] { border-color:var(--color-ok); background:var(--color-ok-bg); color:var(--color-ok); }
.demo-fs-pill[data-state="rejected"] { border-color:var(--color-bad); background:var(--color-bad-bg); color:var(--color-bad); }
.demo-fs-bar-right { display:flex; flex-wrap:wrap; align-items:center; gap:.75rem 1rem; }
.demo-fs-user { color:var(--color-muted); font-size:var(--font-size-xs); }
.demo-fs-main { max-width:74rem; margin:0 auto; padding:2.25rem 1.25rem 4rem; }
.demo-fs-kicker { margin:0 0 .5rem; color:var(--color-muted); font-family:var(--font-mono); font-size:var(--font-size-xs); }
.demo-fs-title { margin:0; font-size:var(--font-size-2xl); line-height:1.18; font-weight:var(--weight-regular);
  letter-spacing:-.025em; }
.demo-fs-lead { margin:.625rem 0 0; max-width:48rem; color:var(--color-muted); font-size:var(--font-size-base); line-height:1.55; }
.demo-fs-grid { margin-top:2rem; display:grid; gap:1.5rem; align-items:start; }
.demo-fs-col { display:grid; gap:1.25rem; min-width:0; }
.demo-fs-card { padding:1.5rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-bg); min-width:0; }
.demo-fs-card-title { margin:0 0 1rem; font-size:var(--font-size-base); font-weight:var(--weight-medium);
  letter-spacing:-.01em; }
.demo-fs-card-text { margin:0 0 .875rem; color:var(--color-muted); font-size:var(--font-size-sm); line-height:1.55; }
.demo-dash-facts { margin:0; display:grid; font-size:var(--font-size-sm); }
.demo-dash-facts > div { display:grid; gap:.25rem 1.25rem; padding:.625rem 0; border-top:1px solid var(--color-line); }
.demo-dash-facts > div:first-child { border-top:0; padding-top:0; }
.demo-dash-facts > div:last-child { padding-bottom:0; }
.demo-dash-facts dt { color:var(--color-muted); }
.demo-dash-facts dd { margin:0; color:var(--color-ink); overflow-wrap:anywhere; }
.demo-dash-facts code { font-size:var(--font-size-xs); }
.demo-fs-checks { list-style:none; margin:0; padding:0; display:grid; }
.demo-fs-checks li { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:.5rem 1rem;
  padding:.625rem 0; border-top:1px solid var(--color-line); font-size:var(--font-size-sm); }
.demo-fs-checks li:first-child { border-top:0; padding-top:0; }
.demo-fs-checks li:last-child { padding-bottom:0; }
.demo-fs-check-label { color:var(--color-ink); }
.demo-fs-check-row { display:grid; gap:.25rem; min-width:0; flex:1 1 16rem; }
.demo-fs-check-reason { color:var(--color-muted); font-size:var(--font-size-xs); line-height:1.5; overflow-wrap:anywhere; }
.demo-fs-change { width:100%; border-collapse:collapse; font-size:var(--font-size-sm); }
.demo-fs-change th { padding:.625rem .875rem; border-bottom:1px solid var(--color-line); color:var(--color-muted);
  font-weight:var(--weight-medium); text-align:left; font-size:var(--font-size-xs); white-space:nowrap; }
.demo-fs-change td { padding:.875rem .875rem; border-bottom:1px solid var(--color-line); vertical-align:top; line-height:1.5; }
.demo-fs-change tbody tr:last-child td { border-bottom:0; }
.demo-fs-change tfoot th, .demo-fs-change tfoot td { padding:.875rem .875rem; border-top:1px solid var(--color-control);
  background:var(--color-canvas); color:var(--color-ink); font-size:var(--font-size-sm); }
.demo-fs-change tfoot th { font-weight:var(--weight-medium); text-align:left; }
.demo-fs-change tfoot td { font-weight:var(--weight-medium); text-align:right; white-space:nowrap; }
.demo-fs-pos { display:grid; gap:.25rem; }
.demo-fs-pos-k { color:var(--color-muted); font-size:var(--font-size-xs); }
.demo-fs-pos-v { color:var(--color-ink); font-weight:var(--weight-medium); }
.demo-fs-old { color:var(--color-muted); }
.demo-fs-new { color:var(--color-ink); font-weight:var(--weight-medium); }
.demo-fs-badge { display:inline-block; padding:.0625rem .4375rem; border:1px solid var(--color-line);
  border-radius:var(--radius-full); font-size:var(--font-size-xs); font-weight:var(--weight-medium); white-space:nowrap; }
.demo-fs-badge-green { border-color:var(--color-ok); background:var(--color-ok-bg); color:var(--color-ok); }
.demo-fs-badge-amber { border-color:var(--color-warn); background:var(--color-warn-bg); color:var(--color-warn); }
.demo-fs-badge-red { border-color:var(--color-bad); background:var(--color-bad-bg); color:var(--color-bad); }
.demo-fs-quote { margin:0 0 1rem; padding:.75rem 1rem; border-left:2px solid var(--color-control);
  background:var(--color-canvas); color:var(--color-ink); font-size:var(--font-size-sm); line-height:1.5; }
.demo-fs-quote-label { display:block; margin-bottom:.25rem; color:var(--color-muted); font-size:var(--font-size-xs); }
.demo-fs-details { border:1px solid var(--color-line); border-radius:var(--radius-lg); background:var(--color-bg);
  padding:1rem 1.5rem; }
.demo-fs-details summary { cursor:pointer; font-size:var(--font-size-sm); font-weight:var(--weight-medium);
  color:var(--color-muted); list-style:none; }
.demo-fs-details summary:hover { color:var(--color-ink); }
.demo-fs-details[open] summary { margin-bottom:1rem; color:var(--color-ink); }
.demo-fs-details-body { display:grid; gap:1rem; }
.demo-fs-decision { display:grid; gap:1.125rem; }
.demo-dash-field { display:grid; gap:.5rem; }
.demo-dash-field label { font-size:var(--font-size-sm); color:var(--color-ink); font-weight:var(--weight-medium); }
.demo-dash-field textarea { width:100%; box-sizing:border-box; padding:.625rem .75rem; border:1px solid var(--color-control);
  border-radius:var(--radius); background:var(--color-canvas); color:var(--color-ink); font-family:inherit;
  font-size:var(--font-size-sm); line-height:1.5; resize:vertical; min-height:5.5rem; }
.demo-dash-field textarea:focus-visible { outline:2px solid var(--color-focus); outline-offset:2px; }
.demo-dash-actions { display:grid; grid-template-columns:1fr 1fr; gap:.625rem; }
.demo-dash-actions .ui-button { width:100%; }
.demo-dash-self { padding-top:1rem; border-top:1px solid var(--color-line); display:grid; gap:.625rem; }
.demo-dash-self-note { margin:0; color:var(--color-muted); font-size:var(--font-size-xs); line-height:1.5; }
.demo-dash-self .ui-button { width:100%; }
.demo-dash-feedback { margin:0; padding:.75rem 1rem; border:1px solid var(--color-line); border-radius:var(--radius);
  font-size:var(--font-size-sm); line-height:1.5; }
.demo-dash-feedback[data-tone="ok"] { border-color:var(--color-ok); background:var(--color-ok-bg); color:var(--color-ink); }
.demo-dash-feedback[data-tone="warn"] { border-color:var(--color-warn); background:var(--color-warn-bg); color:var(--color-ink); }
.demo-dash-feedback[data-tone="bad"] { border-color:var(--color-bad); background:var(--color-bad-bg); color:var(--color-ink); }
.demo-dash-return { width:100%; }
.demo-dash-comment { margin:.5rem 0 0; padding:.5rem .75rem; border-left:2px solid var(--color-ok);
  background:var(--color-bg); color:var(--color-ink); font-size:var(--font-size-sm); }
.demo-run-animated .demo-event-hidden, .demo-run-animated .demo-audit-hidden { display:none; }
.demo-run-animated .demo-event-active .demo-event-num { border-color:var(--color-ink); background:var(--color-ink);
  color:var(--color-canvas); font-weight:var(--weight-medium); }
.demo-pager { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:1rem; margin-top:3rem;
  padding-top:1.5rem; border-top:1px solid var(--color-line); }
.demo-start-over { color:var(--color-muted); font-size:var(--font-size-sm); }
.demo-start-over:hover { color:var(--color-ink); }

@media (prefers-reduced-motion: no-preference) {
  .demo-run-animated .demo-event-shown { animation:ui-fade-in var(--motion-entrance) var(--motion-easing) both; }
  .demo-fs:not([hidden]) { animation:ui-fade-in var(--motion-base) var(--motion-easing) both; }
  .demo-run-animated .demo-event-num { transition-property:background-color, border-color, color;
    transition-duration:var(--motion-base); transition-timing-function:var(--motion-easing); }
}

@media (min-width: 40rem) {
  .demo-top-inner, main.demo, .demo-fs-bar-inner, .demo-fs-main { padding-left:2.5rem; padding-right:2.5rem; }
  .demo-stepper ol { grid-template-columns:repeat(4, minmax(0, 1fr)); }
  .demo-cards { grid-template-columns:repeat(2, minmax(0, 1fr)); }
  .demo-datamap > div { grid-template-columns:minmax(0, 1.35fr) minmax(0, 1fr); }
  .demo-dash-facts > div { grid-template-columns:11rem minmax(0, 1fr); }
}
@media (min-width: 60rem) {
  .demo-fs-grid { grid-template-columns:minmax(0, 1.55fr) minmax(0, 1fr); gap:2rem; }
  .demo-fs-sticky { position:sticky; top:5rem; }
  .demo-scenario { grid-template-columns:repeat(3, minmax(0, 1fr)); gap:1.5rem; }
}
@media (min-width: 64rem) {
  .public-hero-title { font-size:4.5rem; }
  .public-statement-section { padding-top:11rem; padding-bottom:11rem; }
  .public-statement { font-size:2.5rem; }
  .public-feature { grid-template-columns:minmax(0, 7fr) minmax(0, 5fr); gap:5rem; padding-bottom:11rem; }
  .public-feature-flip { grid-template-columns:minmax(0, 5fr) minmax(0, 7fr); }
  .public-feature-flip .public-feature-photo { order:2; }
  .public-title { font-size:2.5rem; }
  .public-section { padding-top:11rem; padding-bottom:11rem; }
  .public-steps { grid-template-columns:repeat(3, minmax(0, 1fr)); }
}
`;
