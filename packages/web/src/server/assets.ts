/** Static assets of the approval screen. Served from our own origin so the CSP can forbid inline code. */
import { UI_CSS } from '@necro/ui-kit';

/** Shared design system (audit mode) plus the few styles that only these screens use. */
export const APP_CSS = `${UI_CSS}
ul.checks { list-style:none; padding:0; margin:0; }
.check { padding:.35rem .5rem; border-bottom:1px solid var(--color-line); }
.check-red { background:var(--color-error-bg); }
table.change td { min-width:8rem; }
table.change td[data-col="action"] { min-width:16rem; }
.deviation-above { color:var(--color-warn); font-weight:600; }
.deviation-above::before { content:"\\26A0  "; }
.deviation-within { color:var(--color-ok); }
.decision .ui-field { margin:.25rem 0 .5rem; }
.chain { padding:.6rem .8rem; border:1px solid var(--color-line); margin:1rem 0; }
.chain-red { background:var(--color-error-bg); border-color:var(--color-bad); }
.filters { display:grid; grid-template-columns:repeat(auto-fit, minmax(10rem, 1fr)); gap:.5rem 1rem; align-items:end; }
.filters .ui-field { margin:0; }
tr.after-break td, tr.after-break th { color:var(--color-bad); }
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
