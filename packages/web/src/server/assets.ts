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

/* Build flow: a pipeline of stage cards. Status is always printed as text; the top border only repeats it. */
.flow-head { display:flex; flex-wrap:wrap; gap:.5rem 1.5rem; align-items:baseline; }
ol.flow { list-style:none; padding:0; margin:1rem 0; display:grid; gap:1.25rem;
  grid-template-columns:repeat(auto-fit, minmax(16rem, 1fr)); }
.flow-stage { position:relative; border:1px solid var(--color-line); border-top:4px solid var(--color-line);
  background:var(--color-panel); padding:.75rem .9rem; min-width:0; }
.flow-stage h2 { margin:0 0 .35rem; font-size:1rem; }
.flow-stage .flow-step { display:block; color:var(--color-muted); font-size:.8rem; font-weight:600; }
.flow-stage[data-status="done"] { border-top-color:var(--color-ok); }
.flow-stage[data-status="needs-human"] { border-top-color:var(--color-warn); }
.flow-stage[data-status="waiting"] { border-top-color:var(--color-accent); }
.flow-stage[data-status="not-started"] { border-style:dashed; }
.flow-stage .flow-status { margin:0 0 .4rem; }
.flow-stage .flow-did { margin:.25rem 0 .5rem; }
.flow-stage dl { display:grid; grid-template-columns:auto 1fr; gap:.15rem .6rem; margin:.5rem 0; font-size:.9rem; }
.flow-stage dt { color:var(--color-muted); }
.flow-stage dd { margin:0; overflow-wrap:anywhere; }
.flow-stage ul { margin:.25rem 0; padding-left:1.1rem; font-size:.9rem; }
.flow-stage:not(:last-child)::after { content:"\\2192"; position:absolute; right:-1.05rem; top:1.4rem;
  color:var(--color-muted); font-weight:600; }
@media (max-width: 48rem) {
  ol.flow { grid-template-columns:1fr; }
  .flow-stage:not(:last-child)::after { content:"\\2193"; right:auto; left:1rem; top:auto; bottom:-1.3rem; }
}
ol.flow.flow-animate .flow-stage { opacity:0; transform:translateY(.5rem);
  transition:opacity .3s ease-out, transform .3s ease-out; }
ol.flow.flow-animate .flow-stage.flow-shown { opacity:1; transform:none; }
@media (prefers-reduced-motion: reduce) {
  ol.flow.flow-animate .flow-stage { opacity:1; transform:none; transition:none; }
}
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
