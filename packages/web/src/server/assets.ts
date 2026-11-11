/** Static assets of the approval screen. Served from our own origin so the CSP can forbid inline code. */
import { UI_CSS } from '@legacy-bridge/ui-kit';

/**
 * Shared design system (audit mode) plus the styles that only these screens use, in sections: 1 table cells and
 * small helpers, 2 sign-in, 3 approval review, 4 console pages, 5 build flow stepper, 6 auditor view, 7 landing page. No inline styles
 * anywhere: the CSP forbids them, so every class used by the pages is defined here or in UI_CSS.
 */
export const APP_CSS = `${UI_CSS}
/* 1. Table cells and small helpers ---------------------------------------------------------------------------- */
.cell-main { display:block; font-weight:var(--weight-medium); }
.cell-sub { display:block; margin-top:.125rem; color:var(--color-muted); font-size:var(--font-size-xs); font-weight:var(--weight-regular); }
.badge-row { display:inline-flex; flex-wrap:wrap; gap:.25rem; }
.meta-label { color:var(--color-muted); font-size:var(--font-size-sm); align-self:center; }
.cell-text { margin:.375rem 0 0; color:var(--color-muted); font-size:var(--font-size-xs); max-width:32rem; }
.nowrap { white-space:nowrap; }
.inline-check { display:inline-flex; align-items:center; gap:.375rem; font-size:var(--font-size-xs); min-height:2rem; }
.plain-list { list-style:none; margin:0; padding:0; display:grid; gap:.625rem; }
.split { display:grid; gap:1.25rem; align-items:start; }
.split > .ui-card, .split-side > .ui-card { margin:0; }
.split-side { display:grid; gap:1.25rem; }
.split-side .ui-callout { margin:0; }
.progress { display:block; width:6rem; height:.375rem; margin-top:.375rem; border-radius:var(--radius-full); overflow:hidden;
  background:var(--color-neutral-bg); }
.progress-bar { display:block; height:100%; width:0; background:var(--color-accent); }
.progress-1 { width:12.5%; } .progress-2 { width:25%; } .progress-3 { width:37.5%; } .progress-4 { width:50%; }
.progress-5 { width:62.5%; } .progress-6 { width:75%; } .progress-7 { width:87.5%; } .progress-8 { width:100%; }
@media (min-width: 64rem) { .split { grid-template-columns:minmax(0, 2fr) minmax(0, 1fr); } }

/* 2. Sign in: product promise on the left, sign-in card with person cards on the right ----------------------- */
main.auth { max-width:none; margin:0; min-height:calc(100vh - 3.5rem); display:flex; align-items:center;
  justify-content:center; padding:2rem 1rem; }
main.auth:focus { outline:none; }
.auth-grid { width:100%; max-width:68rem; display:grid; gap:2rem; align-items:center; }
.auth-brand { display:flex; align-items:center; gap:.625rem; margin:0 0 1.5rem; font-weight:var(--weight-semibold); }
.auth-promise { margin:0; max-width:22ch; font-size:var(--font-size-3xl); line-height:1.15; font-weight:var(--weight-bold); letter-spacing:-.025em; }
.auth-lead { margin:1rem 0 1.5rem; max-width:34rem; color:var(--color-muted); }
.auth-points { list-style:none; margin:0; padding:0; display:grid; gap:1rem; }
.auth-points li { display:flex; align-items:flex-start; gap:.875rem; }
.auth-point-icon { display:inline-flex; align-items:center; justify-content:center; width:2.25rem; height:2.25rem;
  flex:none; border-radius:var(--radius); background:var(--color-accent-bg); color:var(--color-accent); }
.auth-point-text { display:block; color:var(--color-muted); font-size:var(--font-size-md); }
.auth-card { margin:0; box-shadow:var(--shadow-lg); }
.auth-card > .ui-card-body:first-child { padding:1.75rem; }
.auth-title { margin:0 0 .25rem; font-size:var(--font-size-xl); }
.auth-people { margin:1.25rem 0 0; padding:0; border:0; }
.auth-people legend { margin:0 0 .5rem; padding:0; font-size:var(--font-size-md); font-weight:var(--weight-medium); }
.auth-people-list { display:grid; gap:.5rem; }
.auth-person { display:flex; align-items:flex-start; gap:.75rem; padding:.75rem .875rem; cursor:pointer;
  border:1px solid var(--color-line); border-radius:var(--radius-lg); background:var(--color-bg); }
.auth-person:hover { border-color:var(--color-control); background:var(--color-panel); }
.auth-person:has(input:checked) { border-color:var(--color-accent); background:var(--color-accent-bg);
  box-shadow:inset 0 0 0 1px var(--color-accent); }
.auth-person:has(input:focus-visible) { outline:3px solid var(--color-focus); outline-offset:2px; }
.auth-person input[type=radio] { flex:none; margin-top:.625rem; }
.auth-person-text { display:flex; flex-direction:column; gap:.125rem; min-width:0; }
.auth-person-name { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; font-weight:var(--weight-semibold); }
.auth-person-job { color:var(--color-muted); font-size:var(--font-size-xs); }
.auth-person-can { font-size:var(--font-size-sm); }
.auth-submit { width:100%; margin-top:.5rem; }
.auth-note { display:flex; align-items:flex-start; gap:.5rem; margin:1rem 0 0; color:var(--color-muted); font-size:var(--font-size-xs); }
.auth-footer { padding:1rem; border-top:1px solid var(--color-line); color:var(--color-muted); font-size:var(--font-size-xs);
  text-align:center; }
.auth-footer p { margin:0; }
@media (min-width: 64rem) {
  .auth-grid { grid-template-columns:minmax(0, 1.1fr) minmax(0, 1fr); gap:4rem; }
  .auth-promise { font-size:2.5rem; }
}

/* 3. Approval review: main column with the record, sticky decision column on wide screens -------------------- */
.review-grid { display:grid; gap:1.25rem; align-items:start; }
.review-main, .review-side { min-width:0; }
.review-side > .ui-callout { margin:0; }
.decision-card { margin:0 0 1rem; }
.decision-facts { margin:0 0 .75rem; }
.decision-facts .ui-kv-row { grid-template-columns:7rem minmax(0, 1fr); gap:.75rem; padding:.375rem 0; }
.decision-buttons { display:grid; grid-template-columns:1fr 1fr; gap:.5rem; margin-top:.75rem; }
.decision-buttons .ui-button { width:100%; }
.decision .ui-field { margin:.25rem 0 .75rem; }
.decision-why { margin:.75rem 0 0; padding:.625rem .75rem; border-radius:var(--radius); background:var(--color-neutral-bg);
  font-weight:var(--weight-medium); }
.decision-record h3 { margin:1rem 0 .25rem; font-size:var(--font-size-md); }
.decision-record ul { margin:0; padding-left:1.1rem; font-size:var(--font-size-md); }
.reveal-status { margin:0 0 1rem; padding:.625rem .875rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-bg); }
.reveal-status:empty { margin:0; padding:0; border:0; }
.reveal-button { margin-top:.375rem; }
.card-note { justify-content:flex-start; color:var(--color-muted); font-size:var(--font-size-xs); }
.status, .approval-progress { display:inline-flex; }
.untrusted h2 { display:flex; align-items:center; gap:.5rem; }
ul.checks { list-style:none; padding:0; margin:0; }
.check { padding:.35rem .5rem; border-bottom:1px solid var(--color-line); }
.check:last-child { border-bottom:0; }
.check-red { background:var(--color-error-bg); }
table.change td { min-width:8rem; }
.deviation-above { color:var(--color-warn); font-weight:var(--weight-semibold); }
.deviation-above::before { content:"\\26A0  "; }
.deviation-within { color:var(--color-ok); }
code[data-revealed] { outline:2px solid var(--color-warn); outline-offset:1px; }
@media (min-width: 80rem) {
  .review-grid { grid-template-columns:minmax(0, 1fr) 22rem; }
  .review-side { position:sticky; top:4.5rem; }
}

/* 4. Console pages: overview, new project, host -------------------------------------------------------------- */
.stopwatch-line p { margin:0 0 1.25rem; padding:.625rem .875rem; border:1px solid var(--color-line);
  border-radius:var(--radius-lg); background:var(--color-bg); color:var(--color-muted); font-size:var(--font-size-sm); }
.ir-card dl { display:grid; grid-template-columns:minmax(8rem, 12rem) minmax(0, 1fr); gap:.5rem 1rem; margin:0; }
.ir-card dt { color:var(--color-muted); font-size:var(--font-size-sm); font-weight:var(--weight-medium); }
.ir-card dd { margin:0; overflow-wrap:anywhere; }
.dropzone { position:relative; }
.dropzone input[type=file] { min-height:8rem; padding:3.5rem 1rem 1.25rem; cursor:pointer; text-align:center;
  border:2px dashed var(--color-control); background:var(--color-panel); box-shadow:none; }
.dropzone input[type=file]:hover { border-color:var(--color-accent); background:var(--color-accent-bg); }
.dropzone-icon { position:absolute; left:50%; top:3.25rem; transform:translateX(-50%); color:var(--color-muted);
  pointer-events:none; }
.inline-form { display:flex; flex-wrap:wrap; align-items:flex-end; gap:.5rem; margin:0; }
.inline-field { display:flex; flex-direction:column; gap:.25rem; font-size:var(--font-size-xs); }
.inline-field select { width:auto; min-width:9rem; min-height:2rem; padding:.25rem .5rem; }
.host-grid { display:grid; gap:1.25rem; margin:0 0 1.25rem; align-items:start; }
.host-grid > .ui-card { margin:0; }
.token-field { display:grid; gap:.375rem; }
.token-field label { font-weight:var(--weight-medium); }
.danger-zone { border-color:var(--color-bad); }
@media (min-width: 64rem) { .host-grid { grid-template-columns:repeat(2, minmax(0, 1fr)); } }

/* 5. Build flow: a vertical stepper. Status is always printed as text; circle and line only repeat it. --------- */
ol.flow { list-style:none; padding:0; margin:0 0 1.5rem; display:grid; }
.flow-stage { position:relative; display:grid; grid-template-columns:2.5rem minmax(0, 1fr); gap:1rem;
  padding:0 0 1.25rem; min-width:0; }
.flow-stage:not(:last-child)::before { content:""; position:absolute; left:1.25rem; top:2.5rem; bottom:0; width:2px;
  margin-left:-1px; background:var(--color-line); }
.flow-stage[data-status="done"]:not(:last-child)::before { background:var(--color-ok); }
.flow-num { position:relative; display:inline-flex; align-items:center; justify-content:center; width:2.5rem; height:2.5rem;
  border-radius:50%; border:2px solid var(--color-control); background:var(--color-bg); color:var(--color-muted);
  font-weight:var(--weight-semibold); font-variant-numeric:tabular-nums; }
.flow-stage[data-status="done"] .flow-num { border-color:var(--color-ok); background:var(--color-ok); color:var(--color-on-ok); }
.flow-stage[data-status="done"] .flow-num-text { display:none; }
.flow-stage[data-status="done"] .flow-num::after { content:"\\2713"; font-size:var(--font-size-lg); }
.flow-stage[data-status="needs-human"] .flow-num { border-color:var(--color-warn); background:var(--color-warn-bg);
  color:var(--color-warn); }
.flow-stage[data-status="waiting"] .flow-num { border-color:var(--color-accent); background:var(--color-accent-bg);
  color:var(--color-accent); }
.flow-stage[data-status="not-started"] .flow-num { border-style:dashed; }
.flow-body { min-width:0; padding:1rem 1.25rem; background:var(--color-bg); border:1px solid var(--color-line);
  border-radius:var(--radius-lg); box-shadow:var(--shadow-sm); }
.flow-stage[data-status="needs-human"] .flow-body { border-color:var(--color-warn); }
.flow-top { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:.5rem 1rem; }
.flow-stage h2 { margin:0; font-size:var(--font-size-base); }
.flow-step { display:block; color:var(--color-muted); font-size:var(--font-size-2xs); font-weight:var(--weight-semibold); letter-spacing:.04em;
  text-transform:uppercase; }
.flow-status { margin:0; }
.flow-did { margin:.5rem 0; color:var(--color-muted); }
.flow-stage dl { display:grid; grid-template-columns:minmax(7rem, 12rem) minmax(0, 1fr); gap:.25rem 1rem; margin:.5rem 0;
  font-size:var(--font-size-sm); }
.flow-stage dt { color:var(--color-muted); }
.flow-stage dd { margin:0; overflow-wrap:anywhere; }
.flow-stage ul { margin:.25rem 0; padding-left:1.1rem; font-size:var(--font-size-sm); }
.flow-link { margin:.5rem 0 0; }
.flow-link a { display:inline-flex; align-items:center; gap:.25rem; font-weight:var(--weight-medium); }
ol.flow.flow-animate .flow-stage { opacity:0; transform:translateY(.5rem);
  transition:opacity var(--motion-slow) var(--motion-easing), transform var(--motion-slow) var(--motion-easing); }
ol.flow.flow-animate .flow-stage.flow-shown { opacity:1; transform:none; }
@media (prefers-reduced-motion: reduce) {
  ol.flow.flow-animate .flow-stage { opacity:1; transform:none; transition:none; }
}

/* 6. Auditor view: sober audit mode. No gradients, no motion; every status is a printed word. ------------------- */
.chain-red { border-color:var(--color-bad); }
.chain-word { padding:.25rem .75rem; font-size:var(--font-size-md); font-weight:var(--weight-semibold); }
.chain-message { margin:0 0 .5rem; color:var(--color-muted); font-size:var(--font-size-sm); }
.chain-facts .ui-kv-row { padding:.5rem 0; }
.chain-alarm .ui-callout { border-width:2px; border-color:var(--color-bad); }
.chain-alarm .ui-callout-title { font-size:var(--font-size-lg); }
.chain-note { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; margin:0 0 1.25rem; color:var(--color-muted);
  font-size:var(--font-size-sm); }
.audit-toolbar .ui-card-body { padding:1rem 1.25rem; }
.audit-toolbar-grid { display:grid; gap:1.25rem; }
.audit-toolbar form { margin:0; }
.audit-toolbar .ui-field { margin:0 0 .5rem; }
.audit-toolbar .ui-actions { margin-top:.5rem; }
.audit-toolbar-title { margin:0 0 .5rem; font-size:var(--font-size-md); }
.audit-search { padding-top:1.25rem; border-top:1px solid var(--color-line); }
.filters { display:grid; grid-template-columns:repeat(auto-fit, minmax(10rem, 1fr)); gap:.5rem 1rem; align-items:end; }
.filters .ui-field { margin:0; }
@media (min-width: 64rem) {
  .audit-toolbar-grid { grid-template-columns:minmax(0, 2fr) minmax(0, 1fr); gap:1.5rem; }
  .audit-search { padding:0 0 0 1.5rem; border-top:0; border-left:1px solid var(--color-line); }
}
tr.after-break > td, tr.after-break > th { background:var(--color-bad-bg); }
tr.after-break > td:first-child { box-shadow:inset 3px 0 0 var(--color-bad); }
.case-meta { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem 1rem; }
.case-id { display:inline-flex; flex-wrap:wrap; align-items:center; gap:.375rem; }
.case-id code { overflow-wrap:anywhere; }
.case-facts .ui-kv-row, .split-side .ui-kv-row { grid-template-columns:1fr; gap:.125rem; padding:.5rem 0; }
.case-source + .case-source { margin-top:1rem; padding-top:1rem; border-top:1px solid var(--color-line); }
.case-source h3 { margin:.75rem 0 .25rem; }
.timeline { list-style:none; margin:0; padding:0; }
.timeline-item { position:relative; display:grid; grid-template-columns:2rem minmax(0, 1fr); gap:.875rem; padding:0 0 1.25rem; }
.timeline-item:not(:last-child)::before { content:""; position:absolute; left:1rem; top:2rem; bottom:0; width:2px;
  margin-left:-1px; background:var(--color-line); }
.timeline-marker { position:relative; display:inline-flex; align-items:center; justify-content:center; width:2rem; height:2rem;
  border-radius:50%; border:1px solid var(--color-line); background:var(--color-neutral-bg); color:var(--color-muted); }
.timeline-ok .timeline-marker { background:var(--color-ok-bg); color:var(--color-ok); }
.timeline-warn .timeline-marker { background:var(--color-warn-bg); color:var(--color-warn); }
.timeline-bad .timeline-marker { background:var(--color-bad-bg); color:var(--color-bad); }
.timeline-info .timeline-marker { background:var(--color-info-bg); color:var(--color-info); }
.timeline-body { min-width:0; padding:.75rem 1rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-bg); }
.timeline-item.after-break .timeline-body { border-color:var(--color-bad); background:var(--color-bad-bg); }
.timeline-head { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:.25rem 1rem; }
.timeline-title { margin:0; font-weight:var(--weight-semibold); }
.timeline-time { color:var(--color-muted); font-size:var(--font-size-xs); font-variant-numeric:tabular-nums; }
.timeline-facts { margin:.375rem 0 0; font-size:var(--font-size-sm); }
.timeline-facts .ui-kv-row { padding:.25rem 0; border-bottom:0; }
.timeline-foot { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; margin:.5rem 0 0; font-size:var(--font-size-xs); }
.timeline-foot a { color:var(--color-muted); }
.timeline-foot a:hover { color:var(--color-accent); }
.line-facts .ui-code { margin:0; }
.line-facts dd.mono { font-size:var(--font-size-xs); }
.back-link { margin:1.5rem 0 0; }
@media (min-width: 40rem) {
  .timeline-facts .ui-kv-row { grid-template-columns:7rem minmax(0, 1fr); gap:.75rem; }
  .case-facts .ui-kv-row, .split-side .ui-kv-row { grid-template-columns:1fr; }
}

/* 7. Public landing page (dark mode, the SaaS template port). The product preview inside it is audit mode. ------- */
.landing-body { background:var(--color-canvas); }
main.landing { max-width:none; margin:0; padding:0; }
main.landing:focus { outline:none; }
.landing code { color:var(--color-ink); }
.landing .ui-hero-text code { font-size:.9em; }
.ui-hero-preview-body .landing-preview { margin:0; }
.landing-preview { display:grid; grid-template-columns:1fr; gap:.75rem; padding:.75rem; border-radius:var(--radius-lg);
  background:var(--color-canvas); color:var(--color-ink); font-size:var(--font-size-xs); line-height:1.45; }
.lp-sidebar { display:none; }
.lp-brand { display:flex; align-items:center; gap:.5rem; margin:0 0 .75rem; font-weight:var(--weight-semibold); font-size:var(--font-size-sm); }
.lp-brand .ui-brand-mark { width:1.5rem; height:1.5rem; }
.lp-nav-heading { display:block; margin:.75rem 0 .25rem; color:var(--color-muted); font-size:var(--font-size-3xs); font-weight:var(--weight-semibold);
  letter-spacing:.06em; text-transform:uppercase; }
.lp-nav { display:flex; align-items:center; gap:.5rem; padding:.375rem .5rem; border-radius:var(--radius); color:var(--color-muted); }
.lp-nav-current { background:var(--color-accent-bg); color:var(--color-accent); font-weight:var(--weight-semibold); }
.lp-count { margin-left:auto; padding:0 .4rem; border-radius:var(--radius-full); background:var(--color-accent); color:var(--color-on-accent);
  font-size:var(--font-size-3xs); }
.lp-main { display:grid; gap:.75rem; min-width:0; }
.lp-card { min-width:0; padding:.875rem 1rem; border:1px solid var(--color-line); border-radius:var(--radius-lg);
  background:var(--color-bg); box-shadow:var(--shadow-sm); }
.lp-card-head { display:flex; flex-wrap:wrap; align-items:center; gap:.375rem .75rem; margin:0 0 .75rem; }
.lp-eyebrow { flex-basis:100%; color:var(--color-muted); font-size:var(--font-size-3xs); font-weight:var(--weight-semibold); letter-spacing:.06em;
  text-transform:uppercase; }
.lp-title { font-weight:var(--weight-semibold); font-size:var(--font-size-md); overflow-wrap:anywhere; }
.lp-rows { display:grid; grid-template-columns:minmax(6rem, 9rem) minmax(0, 1fr); border-top:1px solid var(--color-line); }
.lp-key, .lp-value { padding:.4rem 0; border-bottom:1px solid var(--color-line); }
.lp-key { color:var(--color-muted); }
.lp-value { display:flex; flex-wrap:wrap; align-items:center; gap:.375rem; }
.lp-decision { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.5rem; margin-top:.75rem; }
.lp-note { display:inline-flex; align-items:center; gap:.375rem; color:var(--color-muted); }
.lp-buttons { display:inline-flex; gap:.375rem; }
.lp-buttons .ui-button { cursor:default; }
.lp-log-head { justify-content:space-between; }
.lp-line { display:grid; grid-template-columns:2.25rem 4.5rem minmax(0, 1fr) auto; gap:.5rem; align-items:baseline;
  padding:.4rem 0; border-top:1px solid var(--color-line); font-variant-numeric:tabular-nums; }
.lp-seq, .lp-hash { color:var(--color-muted); }
.lp-kind { font-weight:var(--weight-semibold); }
.lp-what { display:none; }
@media (min-width: 40rem) {
  .lp-line { grid-template-columns:2.25rem 4.5rem minmax(0, 1fr) minmax(0, 1.4fr) auto; }
  .lp-what { display:block; color:var(--color-muted); }
}
@media (min-width: 64rem) {
  .landing-preview { grid-template-columns:11rem minmax(0, 1fr); padding:1rem; }
  .lp-sidebar { display:block; padding:.25rem .5rem; border-right:1px solid var(--color-line); }
  .lp-main { grid-template-columns:minmax(0, 1.15fr) minmax(0, 1fr); align-items:start; }
}
.landing-split { display:grid; gap:2rem; align-items:center; }
.landing-left { margin-left:0; text-align:left; }
h2.landing-left { margin-top:1rem; }
.landing-fields { display:grid; gap:0; margin:1.5rem 0 0; }
.landing-fields > div { display:grid; grid-template-columns:6rem minmax(0, 1fr); gap:1rem; padding:.625rem 0;
  border-bottom:1px solid var(--color-line); }
.landing-fields dt { font-weight:var(--weight-semibold); }
.landing-fields dd { margin:0; color:var(--color-muted); }
.landing-audit .ui-code { margin:0; }
.landing-audit .ui-code pre { font-size:var(--font-size-xs); }
.landing-cta { max-width:44rem; margin:0 auto; padding:3rem 1.5rem; text-align:center; border:1px solid var(--color-line);
  border-radius:var(--radius-lg); background:var(--color-bg); }
.landing-cta .ui-section-intro { margin-left:auto; margin-right:auto; }
.landing-footer { border-top:1px solid var(--color-line); color:var(--color-muted); font-size:var(--font-size-sm); }
.landing-footer-inner { max-width:72rem; margin:0 auto; padding:2rem 1rem; display:flex; flex-wrap:wrap; align-items:center;
  justify-content:space-between; gap:1rem; }
.landing-footer-inner p { margin:0; max-width:40rem; }
.landing-footer-link { color:var(--color-muted); }
.landing-footer-link:hover { color:var(--color-ink); }
@media (min-width: 64rem) { .landing-split { grid-template-columns:minmax(0, 1fr) minmax(0, 1.1fr); gap:3rem; } }
`;

/**
 * Build flow page, progressive enhancement only: without it every stage is visible and "Refresh" reloads.
 * After an upload (`data-animate="yes"`) the stages appear one after another, unless the person prefers reduced
 * motion. While stages are open it polls the flow.json route (statuses and counts only) and updates them in place.
 */
export const FLOW_JS = `
document.addEventListener('DOMContentLoaded', function () {
  var flow = document.getElementById('flow');
  if (!flow) return;
  var stages = flow.querySelectorAll('.flow-stage');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (flow.getAttribute('data-animate') === 'yes' && !reduce) {
    flow.classList.add('flow-animate');
    stages.forEach(function (li, i) {
      setTimeout(function () { li.classList.add('flow-shown'); }, 60 + i * 300);
    });
  }
  var api = flow.getAttribute('data-api');
  if (!api || !window.fetch || flow.getAttribute('data-poll') !== 'yes') return;
  var live = document.getElementById('flow-live');
  var TONE = { done: 'ok', 'needs-human': 'warn', waiting: 'neutral', 'not-started': 'neutral' };
  var left = 600;
  var timer = setInterval(poll, 3000);
  function stop(message) {
    clearInterval(timer);
    if (message && live) live.textContent = message;
  }
  function poll() {
    if (--left < 0) return stop('Automatic refresh stopped after 30 minutes. Reload the page.');
    fetch(api, { credentials: 'same-origin', headers: { accept: 'application/json' } }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    }).then(function (b) {
      var changed = [];
      b.stages.forEach(function (s) {
        var li = document.getElementById('stage-' + s.id);
        if (!li || li.getAttribute('data-status') === s.status) return;
        li.setAttribute('data-status', s.status);
        var badge = li.querySelector('[data-flow-status]');
        if (badge) {
          badge.textContent = s.text;
          badge.className = 'ui-badge ui-badge-' + (TONE[s.status] || 'neutral');
        }
        changed.push(li.getAttribute('data-title') + ': ' + s.text);
      });
      var done = document.getElementById('flow-done');
      if (done) done.textContent = b.done + ' of ' + b.total + ' stages done';
      var seconds = document.getElementById('flow-seconds');
      if (seconds && b.timeToMcpSeconds !== null)
        seconds.textContent = 'First audited call after ' + b.timeToMcpSeconds.toFixed(1) +
          ' s. Reload the page to see its intent and outcome entries.';
      if (changed.length && live) live.textContent = 'Updated: ' + changed.join('; ') + '.';
      if (b.done === b.total) stop();
    }).catch(function () {
      stop('Automatic refresh stopped: the server could not be reached. Reload the page.');
    });
  }
});
`;

/**
 * Progressive enhancement only: the forms work without it. Shows the Copy buttons of code blocks, marks edited rows,
 * requires a reason to reject, and reveals one masked value in place (POST with the CSRF token; the server asks Cedar and records the reveal first).
 */
export const APPROVE_JS = `
document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('button[data-copy]').forEach(function (btn) {
    var source = document.getElementById(btn.getAttribute('data-copy'));
    if (!source || !navigator.clipboard) return;
    btn.hidden = false;
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(source.textContent || '').then(function () {
        var label = btn.lastChild;
        label.nodeValue = 'Copied';
        setTimeout(function () { label.nodeValue = 'Copy'; }, 2000);
      });
    });
  });
  var revealForm = document.getElementById('reveal-form');
  var status = document.getElementById('reveal-status');
  if (revealForm && window.fetch) {
    document.querySelectorAll('button[data-reveal]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        var ref = btn.value;
        btn.disabled = true;
        fetch(revealForm.getAttribute('data-api'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-csrf-token': revealForm.querySelector('input[name=csrf]').value },
          body: JSON.stringify({ ref: ref })
        }).then(function (res) {
          return res.json().then(function (body) { return { ok: res.ok, body: body }; });
        }).then(function (r) {
          if (!r.ok) { btn.disabled = false; status.textContent = r.body.error || 'Not revealed.'; return; }
          var first = null;
          document.querySelectorAll('[data-masked-ref]').forEach(function (el) {
            if (el.getAttribute('data-masked-ref') !== ref) return;
            el.textContent = r.body.value;
            el.setAttribute('data-revealed', '');
            first = first || el;
          });
          btn.hidden = true;
          status.textContent = r.body.notice;
          if (first) { first.setAttribute('tabindex', '-1'); first.focus(); }
        }).catch(function () {
          btn.disabled = false;
          status.textContent = 'Not revealed: the server could not be reached. Try again.';
        });
      });
    });
  }
  var form = document.querySelector('form[data-approval]');
  if (!form) return;
  form.querySelectorAll('input[data-proposed]').forEach(function (input) {
    var row = input.closest('tr');
    var mark = function () { row.classList.toggle('changed', input.value !== input.getAttribute('data-proposed')); };
    input.addEventListener('input', mark);
    mark();
  });
  form.addEventListener('submit', function (ev) {
    var reason = form.querySelector('textarea[name=reason]');
    if (ev.submitter && ev.submitter.value === 'reject' && reason && !reason.value.trim()) {
      ev.preventDefault();
      reason.setCustomValidity('A reason is required to reject.');
      reason.reportValidity();
      reason.addEventListener('input', function () { reason.setCustomValidity(''); }, { once: true });
    }
  });
});
`;
