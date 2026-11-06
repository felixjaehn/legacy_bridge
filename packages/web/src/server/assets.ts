/** Static assets of the approval screen. Served from our own origin so the CSP can forbid inline code. */

export const APP_CSS = `
:root { color-scheme: light; --ink:#1b1f24; --muted:#57606a; --line:#d0d7de; --bg:#ffffff; --panel:#f6f8fa;
  --accent:#0b5cad; --ok:#1a7f37; --bad:#b42318; --warn:#9a6700; }
* { box-sizing: border-box; }
body { margin:0; font:16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color:var(--ink); background:var(--bg); }
header { display:flex; justify-content:space-between; align-items:center; gap:1rem; padding:.75rem 1.25rem;
  border-bottom:1px solid var(--line); background:var(--panel); }
header .brand { font-weight:600; }
header form { display:inline; }
main { max-width:960px; margin:0 auto; padding:1.25rem; }
h1 { font-size:1.4rem; margin:.25rem 0 1rem; }
h2 { font-size:1.1rem; margin:1.75rem 0 .5rem; }
table { border-collapse:collapse; width:100%; }
th, td { border:1px solid var(--line); padding:.45rem .6rem; text-align:left; vertical-align:top; }
th { background:var(--panel); font-weight:600; }
td code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:.9rem; }
pre { background:var(--panel); border:1px solid var(--line); padding:.75rem; overflow:auto; white-space:pre-wrap; }
input[type=text], input[type=password], select, textarea { font:inherit; padding:.4rem .5rem; border:1px solid #8c959f;
  border-radius:4px; width:100%; }
input:focus, select:focus, textarea:focus, button:focus { outline:3px solid #7aa7e0; outline-offset:1px; }
tr.changed td { background:#fff8c5; }
.status { display:inline-block; padding:.1rem .5rem; border-radius:999px; border:1px solid currentColor; font-size:.85rem; }
.status-pending { color:var(--warn); } .status-approved, .status-consumed { color:var(--ok); }
.status-rejected, .status-expired { color:var(--bad); }
.meta { color:var(--muted); }
.notice { border-left:4px solid var(--warn); background:#fff8e6; padding:.6rem .8rem; margin:1rem 0; }
.error { border-left:4px solid var(--bad); background:#fdecea; padding:.6rem .8rem; margin:1rem 0; }
.untrusted { border:2px dashed #8c959f; padding:.75rem 1rem; margin-top:1.75rem; background:#fbfbfc; }
.untrusted h2 { margin-top:0; }
.untrusted blockquote { margin:.5rem 0 0; padding:.5rem .75rem; border-left:4px solid #8c959f; background:#fff;
  white-space:pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:.9rem; }
.actions { display:flex; gap:.75rem; margin-top:1rem; }
ul.checks { list-style:none; padding:0; margin:0; }
.check { display:flex; gap:.5rem; align-items:baseline; padding:.35rem .5rem; border-bottom:1px solid var(--line); }
.check .light { flex:none; width:.8rem; height:.8rem; border-radius:50%; border:1px solid #57606a; }
.check-green .light { background:var(--ok); } .check-amber .light { background:#d4a72c; }
.check-red .light { background:var(--bad); } .check-red { background:#fdecea; }
.untrusted mark { background:#fff1a8; color:inherit; font-weight:600; }
button { font:inherit; padding:.5rem 1.1rem; border-radius:4px; border:1px solid #57606a; background:#fff; cursor:pointer; }
button.approve { background:var(--ok); border-color:var(--ok); color:#fff; }
button.reject { background:#fff; border-color:var(--bad); color:var(--bad); }
button.link { border:none; background:none; color:var(--accent); text-decoration:underline; padding:0; }
label { display:block; font-weight:600; margin:.75rem 0 .25rem; }
footer { max-width:960px; margin:2rem auto; padding:0 1.25rem; color:var(--muted); font-size:.85rem; }
`;

/** Progressive enhancement only: the form works without it. Marks edited rows and requires a reason to reject. */
export const APPROVE_JS = `
document.addEventListener('DOMContentLoaded', function () {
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
