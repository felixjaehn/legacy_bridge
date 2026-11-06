import { tokensCss } from './tokens.ts';

/**
 * Base stylesheet: tokens, layout, the shared components and visible keyboard focus (`:focus-visible`).
 * Served as a file from the app's own origin, so a strict CSP can forbid inline styles.
 */
export const UI_CSS = `${tokensCss()}
* { box-sizing: border-box; }
body { margin:0; font:var(--font-size)/1.5 var(--font-body); color:var(--color-ink); background:var(--color-bg); }
header.site { display:flex; justify-content:space-between; align-items:center; gap:1rem; padding:.75rem 1.25rem;
  border-bottom:1px solid var(--color-line); background:var(--color-panel); }
header.site .brand { font-weight:600; }
header.site form { display:inline; }
header.site nav a { margin-right:1rem; }
main { max-width:1180px; margin:0 auto; padding:1.25rem; }
h1 { font-size:1.4rem; margin:.25rem 0 1rem; }
h2 { font-size:1.1rem; margin:var(--space-lg) 0 .5rem; }
h3 { font-size:1rem; margin:1rem 0 .25rem; }
a { color:var(--color-accent); }
code, pre, .mono { font-family:var(--font-mono); font-size:.9rem; }
pre { background:var(--color-panel); border:1px solid var(--color-line); padding:.75rem; overflow:auto; white-space:pre-wrap; }
.meta { color:var(--color-muted); }
.visually-hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }

/* Table */
table.ui-table { border-collapse:collapse; width:100%; }
.ui-table caption { text-align:left; font-weight:600; padding:.25rem 0 .5rem; }
.ui-table th, .ui-table td { border:1px solid var(--color-line); padding:.45rem .6rem; text-align:left; vertical-align:top; }
.ui-table thead th, .ui-table tbody th { background:var(--color-panel); font-weight:600; }
.ui-table tr.changed td { background:var(--color-changed-bg); }
.ui-table tr:target td, .ui-table tr:target th { outline:3px solid var(--color-focus); outline-offset:-3px; }

/* Field */
.ui-field { margin:.75rem 0; }
.ui-field label { display:block; font-weight:600; margin:0 0 .25rem; }
.ui-field .hint { display:block; color:var(--color-muted); font-size:.85rem; margin-top:.15rem; }
input[type=text], input[type=password], input[type=search], select, textarea { font:inherit; color:var(--color-ink);
  background:var(--color-bg); padding:.4rem .5rem; border:1px solid var(--color-control); border-radius:var(--radius); width:100%; }

/* Button */
.ui-button { font:inherit; padding:.5rem 1.1rem; border-radius:var(--radius); border:1px solid var(--color-control);
  background:var(--color-bg); color:var(--color-ink); cursor:pointer; text-decoration:none; display:inline-block; }
.ui-button-approve { background:var(--color-ok); border-color:var(--color-ok); color:var(--color-on-ok); }
.ui-button-reject { background:var(--color-bg); border-color:var(--color-bad); color:var(--color-bad); }
.ui-button-link { border:none; background:none; color:var(--color-accent); text-decoration:underline; padding:0; }
.ui-actions { display:flex; flex-wrap:wrap; gap:.75rem; margin-top:.75rem; }

/* Visible keyboard focus everywhere (WCAG 2.4.7). */
:focus-visible { outline:3px solid var(--color-focus); outline-offset:2px; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible,
summary:focus-visible { outline:3px solid var(--color-focus); outline-offset:2px; }

/* Badge */
.ui-badge { display:inline-block; padding:.05rem .5rem; border-radius:999px; border:1px solid currentColor; font-size:.85rem; }
.ui-badge-neutral { color:var(--color-muted); } .ui-badge-ok { color:var(--color-ok); }
.ui-badge-warn { color:var(--color-warn); } .ui-badge-bad { color:var(--color-bad); }

/* Traffic light: colour is never the only signal, the status word is always printed. */
.ui-light { display:inline-flex; align-items:baseline; gap:.4rem; }
.ui-light .dot { flex:none; width:.8rem; height:.8rem; border-radius:50%; border:1px solid var(--color-muted); align-self:center; }
.ui-light-green .dot { background:var(--color-ok); } .ui-light-amber .dot { background:var(--color-amber-dot); }
.ui-light-red .dot { background:var(--color-bad); }
.ui-light-green .word { color:var(--color-ok); } .ui-light-amber .word { color:var(--color-warn); }
.ui-light-red .word { color:var(--color-bad); }
.ui-light .word { font-weight:600; }

/* Messages */
.notice { border-left:4px solid var(--color-warn); background:var(--color-notice-bg); padding:.6rem .8rem; margin:1rem 0; }
.error { border-left:4px solid var(--color-bad); background:var(--color-error-bg); padding:.6rem .8rem; margin:1rem 0; }
.untrusted { border:2px dashed var(--color-control); padding:.75rem 1rem; margin-top:var(--space-lg); background:var(--color-untrusted-bg); }
.untrusted h2 { margin-top:0; }
blockquote[data-untrusted] { margin:.5rem 0 0; padding:.5rem .75rem; border-left:4px solid var(--color-control);
  background:var(--color-bg); white-space:pre-wrap; font-family:var(--font-mono); font-size:.9rem; }
mark { background:var(--color-mark-bg); color:inherit; font-weight:600; }
footer.site { max-width:1180px; margin:2rem auto; padding:0 1.25rem; color:var(--color-muted); font-size:.85rem; }
`;
