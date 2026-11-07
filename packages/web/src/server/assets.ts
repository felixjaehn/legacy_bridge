/** Static assets of the approval screen. Served from our own origin so the CSP can forbid inline code. */
import { UI_CSS } from '@legacy-bridge/ui-kit';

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
code[data-revealed] { outline:2px solid var(--color-warn); outline-offset:1px; }
`;

/**
 * Progressive enhancement only: the forms work without it. Marks edited rows, requires a reason to reject, and
 * reveals one masked value in place (POST with the CSRF token; the server asks Cedar and records the reveal first).
 */
export const APPROVE_JS = `
document.addEventListener('DOMContentLoaded', function () {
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
