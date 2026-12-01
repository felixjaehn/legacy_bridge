/** @jsxImportSource hono/jsx */
/**
 * Demo mode at /demo: a guided, self-contained walk through two reference examples in four steps
 * (1 Example · 2 Input · 3 Result · 4 Guarded call). No sign-up: the first visit opens a demo session (its own cookie,
 * its own CSRF token, its own temporary folder). The demo session is not a sign-in to the approval screen, the
 * auditor view or the console; it only drives the scripted demo person of the example. Dark public-page style,
 * server-rendered, one small script from /assets (no inline code, CSP unchanged).
 */
import { Button, ButtonLink } from '@legacy-bridge/ui-kit';
import type { Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { html } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { JSX } from 'hono/jsx/jsx-runtime';
import {
  DEMO_ID_RE,
  DemoSessions,
  excerptOf,
  type DemoExample,
  type DemoGenerated,
  type DemoRun,
  type DemoSession,
  type DemoStep,
} from './demo.ts';
import { sameOrigin, tokensEqual } from './sessions.ts';

export const DEMO_COOKIE = 'bridge_demo_session';

/** Demo cookie name per port, like the sign-in cookie: two local servers do not share a demo session. */
export function demoCookieName(url: string): string {
  const port = new URL(url).port;
  return port ? `${DEMO_COOKIE}_${port}` : DEMO_COOKIE;
}

type Step = 1 | 2 | 3 | 4;
const STEP_LABELS: Record<Step, string> = { 1: 'Example', 2: 'Input', 3: 'Result', 4: 'Guarded call' };
const STEP_PATH: Record<Exclude<Step, 1>, string> = { 2: 'input', 3: 'result', 4: 'guarded' };
const stepHref = (step: Step, ex?: DemoExample) =>
  step === 1 ? '/demo' : ex ? `/demo/${ex.id}/${STEP_PATH[step]}` : undefined;

function Stepper(props: { step: Step; ex?: DemoExample }) {
  return (
    <nav class="demo-stepper" aria-label="Demo steps">
      <ol>
        {([1, 2, 3, 4] as Step[]).map((n) => {
          const href = stepHref(n, props.ex);
          const label = (
            <>
              <span class="demo-stepper-num">{n}</span>
              <span class="demo-stepper-label">{STEP_LABELS[n]}</span>
            </>
          );
          return (
            <li data-state={n === props.step ? 'current' : n < props.step ? 'done' : 'next'}>
              {href ? (
                <a href={href} {...(n === props.step ? { 'aria-current': 'step' } : {})}>
                  {label}
                </a>
              ) : (
                <span aria-disabled="true">{label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Pager(props: { back?: { href: string; label: string }; next?: { href: string; label: string } }) {
  return (
    <nav class="demo-pager" aria-label="Back and next">
      {props.back ? (
        <ButtonLink href={props.back.href} variant="outline">
          {props.back.label}
        </ButtonLink>
      ) : (
        <span />
      )}
      <a class="demo-start-over" href="/demo">
        Start over
      </a>
      {props.next ? (
        <ButtonLink href={props.next.href} variant="primary">
          {props.next.label}
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}

function DemoLayout(props: {
  title: string;
  step: Step;
  ex?: DemoExample;
  csrf: string;
  persona?: string;
  notice?: string;
  publicDemo?: boolean;
  children?: Child;
}) {
  return (
    <html lang="en" data-mode="dark">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${props.title} · Demo · Legacy Bridge`}</title>
        <link rel="stylesheet" href="/assets/app.css" />
        <script src="/assets/demo.js" defer />
      </head>
      <body class="public-body demo-body">
        <a class="ui-skip" href="#content">
          Skip to content
        </a>
        {props.notice ? (
          <div class="public-demo-banner" role="note">
            <p>{props.notice}</p>
          </div>
        ) : (
          ''
        )}
        <header class="demo-top">
          <div class="demo-top-inner">
            <a class="public-brand" href="/">
              Legacy Bridge
            </a>
            <p class="demo-session">
              Demo mode{props.persona ? ` · acting as ${props.persona}` : ''} · invented test data
            </p>
            <form method="post" action="/demo/reset" class="demo-reset">
              <input type="hidden" name="csrf" value={props.csrf} />
              <Button variant="ghost" size="sm" data={{ busy: 'Resetting…' }}>
                Reset demo
              </Button>
            </form>
          </div>
        </header>
        <main id="content" class="demo" tabindex={-1}>
          <Stepper step={props.step} {...(props.ex ? { ex: props.ex } : {})} />
          {props.children}
        </main>
        <footer class="public-footer">
          <div class="public-footer-inner">
            <p>
              Every name, IBAN, price and number in the demo is invented. Works with SAP systems; not affiliated with
              SAP SE.
              {props.publicDemo ? (
                <>
                  {' '}
                  <a href="https://quietdayventures.com/" rel="noopener noreferrer">
                    Imprint
                  </a>
                  {' · '}
                  <a href="https://quietdayventures.com/privacy/" rel="noopener noreferrer">
                    Privacy
                  </a>
                </>
              ) : (
                ''
              )}
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}

function Heading(props: { step: Step; title: string; lead: Child }) {
  return (
    <div class="demo-heading">
      <p class="public-label">Step {props.step} of 4</p>
      <h1 class="public-title">{props.title}</h1>
      <p class="public-text">{props.lead}</p>
    </div>
  );
}

function ErrorNote(props: { message?: string }) {
  return (
    <>
      {props.message ? (
        <p class="demo-error" role="alert">
          {props.message}
        </p>
      ) : (
        ''
      )}
    </>
  );
}

export function DemoChoosePage(props: {
  examples: DemoExample[];
  csrf: string;
  notice?: string;
  publicDemo?: boolean;
}) {
  return (
    <DemoLayout
      title="Choose an example"
      step={1}
      csrf={props.csrf}
      {...(props.notice ? { notice: props.notice } : {})}
      {...(props.publicDemo ? { publicDemo: true } : {})}
    >
      <Heading
        step={1}
        title="Choose an example"
        lead="Two reference examples, each behind one of the example apps. Pick one: you will see the description it starts from, what the generator makes of it and a guarded call."
      />
      <ul class="demo-cards">
        {props.examples.map((ex) => (
          <li class="demo-card">
            <h2 class="demo-card-title" id={`ex-${ex.id}`}>
              {ex.title}
            </h2>
            <p class="demo-card-text">{ex.scenario ? ex.scenario.agentTask : ex.summary}</p>
            <p class="demo-card-input">
              <span class="demo-muted">Input:</span> {ex.inputLabel}
            </p>
            <ButtonLink href={`/demo/${ex.id}/input`} variant="primary" id={`use-${ex.id}`}>
              {`Start with ${ex.title}`}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </DemoLayout>
  );
}

export function DemoInputPage(props: { ex: DemoExample; csrf: string; notice?: string; publicDemo?: boolean }) {
  const { ex } = props;
  return (
    <DemoLayout
      title={`${ex.title}: what you start with`}
      step={2}
      ex={ex}
      csrf={props.csrf}
      persona={ex.requester.name}
      {...(props.notice ? { notice: props.notice } : {})}
      {...(props.publicDemo ? { publicDemo: true } : {})}
    >
      <Heading
        step={2}
        title="What you start with"
        lead={`${ex.title} starts from ${ex.descriptions.length === 1 ? 'one interface description' : `${ex.descriptions.length} interface descriptions`}, as they come out of the legacy system. Nothing else is needed.`}
      />
      {ex.scenario ? (
        <section class="demo-scenario" aria-label="Demo scenario overview">
          <div class="demo-scenario-item">
            <h2 class="demo-scenario-label">1 · The agent&apos;s task</h2>
            <p class="demo-scenario-text">{ex.scenario.agentTask}</p>
          </div>
          <div class="demo-scenario-item">
            <h2 class="demo-scenario-label">2 · Why Legacy Bridge is needed</h2>
            <p class="demo-scenario-text">
              <Marked text={ex.scenario.whyGuard} />
            </p>
          </div>
          <div class="demo-scenario-item">
            <h2 class="demo-scenario-label">3 · What this demo does</h2>
            <p class="demo-scenario-text">{ex.scenario.demoFlow}</p>
          </div>
        </section>
      ) : (
        ''
      )}
      {ex.descriptions.map((d, i) => {
        const x = excerptOf(d);
        return (
          <section class="demo-section" aria-labelledby={`input-${i}`}>
            <h2 class="demo-h2" id={`input-${i}`}>
              {d.format}
            </h2>
            <p class="demo-text">{d.about}</p>
            <figure class="demo-file">
              <figcaption class="demo-file-caption">
                <code>{d.shownAs}</code>
                <span class="demo-muted">
                  lines {x.from}–{x.to} of {x.total}
                </span>
              </figcaption>
              <pre class="demo-code" tabindex={0} aria-label={`Excerpt of ${d.shownAs}`}>
                <code>{x.text}</code>
              </pre>
            </figure>
          </section>
        );
      })}
      <Pager
        back={{ href: '/demo', label: 'Back' }}
        next={{ href: `/demo/${ex.id}/result`, label: 'Next: generate' }}
      />
    </DemoLayout>
  );
}

const CLASS_TEXT = {
  read: 'passes when a policy permits it',
  write: 'waits for a second person',
  critical: 'denied until a person confirms it',
} as const;
const SOURCE_TEXT = { inferred: 'from the description', confirmed: 'confirmed by a person', unknown: 'unconfirmed' };

function GeneratedView(props: { g: DemoGenerated; origin?: string }) {
  const { g } = props;
  const personal = g.tools.filter((t) => t.personalFields.length);
  const cleanOrigin = props.origin ? props.origin.replace(/\/+$/, '') : undefined;
  const clientConfig = cleanOrigin
    ? g.clientConfig.replaceAll('"http://localhost:4747"', JSON.stringify(cleanOrigin))
    : g.clientConfig;
  return (
    <>
      <section class="demo-section" aria-labelledby="tools-title">
        <h2 class="demo-h2" id="tools-title">
          {g.tools.length} MCP tools in {g.systems.length} generated server{g.systems.length === 1 ? '' : 's'}
        </h2>
        <p class="demo-text">
          Every tool goes through the Gatekeeper and the Audit log. The class decides what happens on a call.
        </p>
        <div class="demo-scroll" tabindex={0} role="region" aria-label="Generated tools">
          <table class="demo-table">
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th scope="col">Class</th>
                <th scope="col">Classified</th>
                <th scope="col">Dry run</th>
              </tr>
            </thead>
            <tbody>
              {g.tools.map((t) => (
                <tr data-class={t.classification}>
                  <td>
                    <code>{t.tool}</code>
                    <span class="demo-cell-sub">{t.title}</span>
                  </td>
                  <td>
                    <span class={`demo-class demo-class-${t.classification}`}>{t.classification}</span>
                  </td>
                  <td class="demo-muted">{SOURCE_TEXT[t.source]}</td>
                  <td class="demo-muted">{t.dryRun ? 'yes' : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul class="demo-legend">
          {(['read', 'write', 'critical'] as const).map((c) => (
            <li>
              <span class={`demo-class demo-class-${c}`}>{c}</span> {CLASS_TEXT[c]}
            </li>
          ))}
        </ul>
      </section>
      <section class="demo-section" aria-labelledby="personal-title">
        <h2 class="demo-h2" id="personal-title">
          Personal fields (data map)
        </h2>
        <p class="demo-text">
          {personal.length
            ? 'These fields reach the model only as placeholders like [[IBAN_20c2]], unless a Cedar policy permits readSensitive.'
            : 'No tool of this example touches personal fields.'}
        </p>
        {personal.length ? (
          <dl class="demo-datamap">
            {personal.map((t) => (
              <div>
                <dt>
                  <code>{t.tool}</code>
                </dt>
                <dd>
                  {[...new Set(t.personalFields.map((f) => f.replace(/^(input|output)\./, '')))].join(', ')}
                  {t.unconfirmedFields.length ? (
                    <span class="demo-cell-sub">
                      {t.unconfirmedFields.length} inferred, waiting for a person to confirm
                    </span>
                  ) : (
                    ''
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          ''
        )}
      </section>
      <section class="demo-section" aria-labelledby="config-title">
        <h2 class="demo-h2" id="config-title">
          Client config
        </h2>
        <p class="demo-text">
          Add this to any MCP client (for Kiro: <code>.kiro/settings/mcp.json</code>). In your repository the servers
          live in <code>generated/</code>; the demo wrote them to a temporary folder of your demo session.
        </p>
        <pre class="demo-code" tabindex={0} aria-label="mcp.json">
          <code>{clientConfig}</code>
        </pre>
      </section>
    </>
  );
}

export function DemoResultPage(props: {
  ex: DemoExample;
  csrf: string;
  generated?: DemoGenerated;
  error?: string;
  notice?: string;
  publicDemo?: boolean;
  origin?: string;
}) {
  const { ex } = props;
  return (
    <DemoLayout
      title={`${ex.title}: what you get`}
      step={3}
      ex={ex}
      csrf={props.csrf}
      persona={ex.requester.name}
      {...(props.notice ? { notice: props.notice } : {})}
      {...(props.publicDemo ? { publicDemo: true } : {})}
    >
      <Heading
        step={3}
        title="What you get"
        lead={
          <>
            Generate runs the real generator (<code>bridge generate</code>) on the descriptions from step 2, here and
            now. It turns the legacy schemas into typed MCP tools, classifies every operation as read, write or
            critical, flags personal fields for the PII Guard and creates a ready-to-use client config in an isolated
            temporary folder.
          </>
        }
      />
      {props.error ? <ErrorNote message={props.error} /> : ''}
      <form method="post" action={`/demo/${ex.id}/generate`} class="demo-action">
        <input type="hidden" name="csrf" value={props.csrf} />
        <Button variant={props.generated ? 'outline' : 'primary'} size="lg" data={{ busy: 'Generating…' }}>
          {props.generated ? 'Generate again' : 'Generate'}
        </Button>
      </form>
      {props.generated ? <GeneratedView g={props.generated} {...(props.origin ? { origin: props.origin } : {})} /> : ''}
      <Pager
        back={{ href: `/demo/${ex.id}/input`, label: 'Back' }}
        next={{ href: `/demo/${ex.id}/guarded`, label: 'Next: see it guarded' }}
      />
    </DemoLayout>
  );
}

/** Output text with every PII Guard placeholder marked and approval screen URLs turned into live dashboard links. */
function Marked(props: { text: string; approvalLink?: string }) {
  const parts = props.text.split(
    /(\[\[[A-Z][A-Z0-9]{1,15}_[0-9a-f]{4,8}\]\]|https?:\/\/[^\s"'<>]+\/approve\/[0-9a-f-]{36})/g,
  );
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.startsWith('[[')) return <mark class="demo-ph">{p}</mark>;
        if (props.approvalLink)
          return (
            <a href="#demo-dashboard" class="demo-inline-link" data-demo-open-dash-link>
              {props.approvalLink}
            </a>
          );
        return p;
      })}
    </>
  );
}

function TimelineStep(props: { s: DemoStep; n: number; approvalLink?: string }) {
  const { s } = props;
  return (
    <li class="demo-event" data-kind={s.kind} data-ok={s.ok ? 'true' : 'false'}>
      <span class="demo-event-num" aria-hidden="true">
        {props.n}
      </span>
      <div class="demo-event-body">
        <div class="demo-event-top">
          <h3 class="demo-event-title">{s.title}</h3>
          <span class={`demo-outcome ${s.ok ? 'demo-outcome-ok' : 'demo-outcome-bad'}`}>{s.outcome}</span>
        </div>
        <p class="demo-event-text">{s.explain}</p>
        {s.placeholders?.length ? (
          <p class="demo-event-text">
            <span class="demo-muted">Placeholders the model saw instead of personal values:</span>{' '}
            {s.placeholders.join(' ')}
          </p>
        ) : (
          ''
        )}
        {s.output ? (
          <pre class="demo-code demo-code-small" tabindex={0} aria-label={`Output of step ${props.n}`}>
            <code>
              <Marked text={s.output} {...(props.approvalLink ? { approvalLink: props.approvalLink } : {})} />
            </code>
          </pre>
        ) : (
          ''
        )}
      </div>
    </li>
  );
}

function parseCheck(raw: unknown): { label: string; status: 'green' | 'amber' | 'red'; reason: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === 'string' ? r.label : typeof r.id === 'string' ? r.id : '';
  const reason = typeof r.reason === 'string' ? r.reason : '';
  const status = r.status === 'green' || r.status === 'amber' || r.status === 'red' ? r.status : 'green';
  return label || reason ? { label: label || 'Check', status, reason } : undefined;
}

const CHECK_WORD: Record<'green' | 'amber' | 'red', string> = {
  green: 'Passed',
  amber: 'Review',
  red: 'Failed',
};

function RunView(props: { run: DemoRun; ex: DemoExample; origin?: string }) {
  const { run, ex } = props;
  const caseRows = run.audit.filter((r) => r.correlationId === run.caseId);
  const readStep = run.steps.find((s) => s.kind === 'read');
  const writeStep = run.steps.find((s) => s.kind === 'write');
  const allPlaceholders = [...new Set(run.steps.flatMap((s) => s.placeholders ?? []))];
  const approval = run.approval;
  const checks = (approval?.checks ?? []).map(parseCheck).filter((c): c is NonNullable<typeof c> => !!c);
  const approvalLink = `${props.origin ? props.origin.replace(/\/+$/, '') : ''}/demo/${ex.id}/guarded#demo-dashboard`;
  return (
    <div class="demo-run-wrap" data-demo-run="1" data-demo-approver={ex.approver.name}>
      <section class="demo-section" aria-labelledby="timeline-title">
        <div class="demo-timeline-head">
          <h2 class="demo-h2" id="timeline-title">
            What happened
          </h2>
          <div class="demo-play-controls" data-demo-controls hidden>
            <span class="demo-play-status" data-demo-status aria-live="polite">
              Step 1 of {run.steps.length}
            </span>
            <button type="button" class="ui-button ui-button-outline ui-button-sm" data-demo-open-dash-top hidden>
              Demo Dashboard
            </button>
            <button type="button" class="ui-button ui-button-outline ui-button-sm" data-demo-replay>
              Replay
            </button>
            <button type="button" class="ui-button ui-button-ghost ui-button-sm" data-demo-showall>
              Show all
            </button>
          </div>
        </div>
        <ol class="demo-timeline" data-demo-timeline>
          {run.steps.map((s, i) => (
            <TimelineStep s={s} n={i + 1} approvalLink={approvalLink} />
          ))}
        </ol>
        <div class="demo-gate-box" data-demo-gate hidden>
          <div class="demo-gate-head">
            <div>
              <h3 class="demo-gate-title" data-demo-gate-title>
                Waiting for a human decision
              </h3>
              <p class="demo-gate-lead" data-demo-gate-lead>
                {ex.requester.name} proposed a write and was blocked from self-approving. Open the full approval
                dashboard to inspect the request and approve or disallow it with your own comment.
              </p>
            </div>
            <button type="button" class="ui-button ui-button-primary" data-demo-open-dash>
              Open Demo Dashboard
            </button>
          </div>
          <p
            class="demo-dash-feedback demo-gate-outcome"
            data-demo-gate-feedback
            hidden
            role="status"
            aria-live="polite"
          />
        </div>
      </section>
      <div
        id="demo-dashboard"
        class="demo-fs"
        data-demo-dash
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-fs-title"
        hidden
      >
        <header class="demo-fs-bar">
          <div class="demo-fs-bar-inner">
            <div class="demo-fs-brand">
              <span class="public-brand">Legacy Bridge</span>
              <span class="demo-fs-sep" aria-hidden="true">
                /
              </span>
              <span class="demo-fs-sub">Approval Dashboard</span>
              <span class="demo-fs-pill" data-demo-pill data-state="pending">
                Waiting for approval
              </span>
            </div>
            <div class="demo-fs-bar-right">
              <span class="demo-fs-user">Viewing as {ex.approver.name} · Approver</span>
              <button type="button" class="ui-button ui-button-outline ui-button-sm" data-demo-close-dash>
                Back to timeline
              </button>
            </div>
          </div>
        </header>
        <div class="demo-fs-main">
          <p class="demo-fs-kicker">
            Demo approval · {ex.title} · case {run.caseId}
          </p>
          <h2 class="demo-fs-title" id="demo-fs-title">
            {writeStep ? writeStep.title : ex.script.write.tool}
          </h2>
          <p class="demo-fs-lead">{writeStep ? writeStep.explain : ex.script.write.says}</p>

          <div class="demo-fs-grid">
            <div class="demo-fs-col">
              {approval?.rows ? (
                <section class="demo-fs-card" aria-labelledby="demo-fs-change-title">
                  <h3 class="demo-fs-card-title" id="demo-fs-change-title">
                    {approval.rows.title ?? 'Change to approve'}
                  </h3>
                  <p class="demo-fs-card-text">
                    Server-computed breakdown from the target system (never taken from the AI agent).
                    {allPlaceholders.length ? ' Personal values are shown as session-bound placeholders.' : ''}
                  </p>
                  <div class="demo-scroll" tabindex={0} role="region" aria-label="Structured change breakdown">
                    <table class="demo-fs-change">
                      <thead>
                        <tr>
                          <th scope="col">Position</th>
                          <th scope="col">Before / Base</th>
                          <th scope="col">Proposed</th>
                          <th scope="col">Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {approval.rows.rows.map((row) => (
                          <tr>
                            <td>
                              <div class="demo-fs-pos">
                                {row.position.map((p) => (
                                  <div>
                                    <span class="demo-fs-pos-k">{p.label}:</span>{' '}
                                    <span class="demo-fs-pos-v">
                                      <Marked text={p.value} />
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td class="demo-fs-old">
                              <Marked text={row.oldValue ?? '(none)'} />
                            </td>
                            <td class="demo-fs-new">
                              <Marked text={row.newValue} />
                            </td>
                            <td>
                              {row.status ? (
                                <>
                                  <span class={`demo-fs-badge demo-fs-badge-${row.status}`}>
                                    {CHECK_WORD[row.status]}
                                  </span>{' '}
                                </>
                              ) : (
                                ''
                              )}
                              <Marked text={row.change ?? ''} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {approval.rows.total ? (
                        <tfoot>
                          <tr>
                            <th scope="row" colspan={3}>
                              {approval.rows.total.label}
                            </th>
                            <td>
                              <Marked text={approval.rows.total.value} />
                            </td>
                          </tr>
                        </tfoot>
                      ) : (
                        ''
                      )}
                    </table>
                  </div>
                </section>
              ) : (
                ''
              )}

              {checks.length ? (
                <section class="demo-fs-card" aria-labelledby="demo-fs-appchecks-title">
                  <h3 class="demo-fs-card-title" id="demo-fs-appchecks-title">
                    Automated policy &amp; dry-run checks
                  </h3>
                  <ul class="demo-fs-checks">
                    {checks.map((c) => (
                      <li>
                        <div class="demo-fs-check-row">
                          <span class="demo-fs-check-label">{c.label}</span>
                          {c.reason ? (
                            <span class="demo-fs-check-reason">
                              <Marked text={c.reason} />
                            </span>
                          ) : (
                            ''
                          )}
                        </div>
                        <span class={`demo-fs-badge demo-fs-badge-${c.status}`}>{CHECK_WORD[c.status]}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                ''
              )}

              <section class="demo-fs-card" aria-labelledby="demo-fs-facts-title">
                <h3 class="demo-fs-card-title" id="demo-fs-facts-title">
                  Request details
                </h3>
                {approval?.agentStatement ? (
                  <blockquote class="demo-fs-quote">
                    <span class="demo-fs-quote-label">{approval.agentStatement.label}</span>
                    <Marked text={approval.agentStatement.text} />
                  </blockquote>
                ) : (
                  ''
                )}
                <dl class="demo-dash-facts">
                  <div>
                    <dt>System &amp; protocol</dt>
                    <dd>
                      {ex.title} ({ex.inputLabel})
                    </dd>
                  </div>
                  <div>
                    <dt>Requested by</dt>
                    <dd>
                      {ex.requester.name} (<code>{ex.requester.groups.join(', ')}</code>)
                    </dd>
                  </div>
                  <div>
                    <dt>Approver</dt>
                    <dd>{ex.approver.name} (second person — four-eyes policy)</dd>
                  </div>
                  <div>
                    <dt>Commit tool</dt>
                    <dd>
                      <code>{ex.script.commit.tool}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Case ID</dt>
                    <dd>
                      <code>{run.caseId}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Guardrails</dt>
                    <dd>Intent logged · early commit refused · self-approval by {ex.requester.name} refused</dd>
                  </div>
                </dl>
              </section>

              {writeStep?.output || readStep?.output ? (
                <details class="demo-fs-details">
                  <summary>Technical details: raw dry-run &amp; agent read output</summary>
                  <div class="demo-fs-details-body">
                    {writeStep?.output ? (
                      <div>
                        <p class="demo-fs-card-text">Raw Gatekeeper dry-run output:</p>
                        <pre class="demo-code demo-code-small" tabindex={0} aria-label="Dry-run output">
                          <code>
                            <Marked text={writeStep.output} approvalLink={approvalLink} />
                          </code>
                        </pre>
                      </div>
                    ) : (
                      ''
                    )}
                    {readStep?.output ? (
                      <div>
                        <p class="demo-fs-card-text">
                          {allPlaceholders.length
                            ? `What the AI agent saw (${allPlaceholders.length} session-bound placeholders, zero clear PII):`
                            : 'Prior read tool output:'}
                        </p>
                        <pre class="demo-code demo-code-small" tabindex={0} aria-label="Agent read output">
                          <code>
                            <Marked text={readStep.output} />
                          </code>
                        </pre>
                      </div>
                    ) : (
                      ''
                    )}
                  </div>
                </details>
              ) : (
                ''
              )}
            </div>

            <aside class="demo-fs-col demo-fs-sticky" aria-label="Approval decision">
              <section class="demo-fs-card demo-fs-decision" aria-labelledby="demo-fs-decide-title">
                <div>
                  <h3 class="demo-fs-card-title" id="demo-fs-decide-title">
                    Your decision
                  </h3>
                  <p class="demo-fs-card-text">
                    Decide as {ex.approver.name}. Your verdict and comment are written to the hash-chained audit log
                    before the commit tool may run.
                  </p>
                </div>
                <div class="demo-dash-field">
                  <label for="demo-decision-reason">Decision comment</label>
                  <textarea
                    id="demo-decision-reason"
                    rows={3}
                    maxlength={240}
                    placeholder="Add a short reason (required to disallow, optional to approve)…"
                    data-demo-reason
                  />
                </div>
                <div class="demo-dash-actions">
                  <button type="button" class="ui-button ui-button-approve" data-demo-decide="approve">
                    Approve as {ex.approver.name}
                  </button>
                  <button type="button" class="ui-button ui-button-reject" data-demo-decide="reject">
                    Disallow as {ex.approver.name}
                  </button>
                </div>
                <p class="demo-dash-feedback" data-demo-feedback hidden role="status" aria-live="polite" />
                <button type="button" class="ui-button ui-button-primary demo-dash-return" data-demo-return hidden>
                  Return to timeline
                </button>
                <div class="demo-dash-self">
                  <p class="demo-dash-self-note">
                    Test four-eyes enforcement: try approving as the original requester ({ex.requester.name}).
                  </p>
                  <button type="button" class="ui-button ui-button-outline" data-demo-decide="self">
                    Try approving as {ex.requester.name}
                  </button>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </div>
      <section class="demo-section" aria-labelledby="audit-title" data-demo-audit>
        <h2 class="demo-h2" id="audit-title">
          Audit log entries of the approved write
        </h2>
        <p class="demo-text">
          <span class={`demo-outcome ${run.chain.ok ? 'demo-outcome-ok' : 'demo-outcome-bad'}`}>
            {run.chain.ok ? 'Intact' : 'Broken'}
          </span>{' '}
          {run.chain.message} Parameters are stored as placeholders or keyed fingerprints and are left out here.
        </p>
        <div class="demo-scroll" tabindex={0} role="region" aria-label="Audit log entries">
          <table class="demo-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Kind</th>
                <th scope="col">Tool</th>
                <th scope="col">Principal</th>
                <th scope="col">Decision</th>
                <th scope="col">Result</th>
                <th scope="col">Hash</th>
              </tr>
            </thead>
            <tbody>
              {(caseRows.length ? caseRows : run.audit).map((r) => (
                <tr>
                  <td class="demo-num">{r.seq}</td>
                  <td>{r.kind}</td>
                  <td>
                    <code>{r.tool}</code>
                  </td>
                  <td>{r.principal}</td>
                  <td>{r.decision}</td>
                  <td>{r.result}</td>
                  <td>
                    <code>{r.hash}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="demo-text demo-muted">
          {run.audit.length} entries in this run's audit log in total, including the reads before the write.
        </p>
      </section>
    </div>
  );
}

export function DemoGuardedPage(props: {
  ex: DemoExample;
  csrf: string;
  run?: DemoRun;
  error?: string;
  notice?: string;
  publicDemo?: boolean;
  origin?: string;
}) {
  const { ex } = props;
  return (
    <DemoLayout
      title={`${ex.title}: see it guarded`}
      step={4}
      ex={ex}
      csrf={props.csrf}
      persona={ex.requester.name}
      {...(props.notice ? { notice: props.notice } : {})}
      {...(props.publicDemo ? { publicDemo: true } : {})}
    >
      <Heading
        step={4}
        title="See it guarded"
        lead={`A scripted agent works for ${ex.requester.name} against the mocks, through the real Gatekeeper, PII Guard and Audit log: one read, one write that waits, a refused self-approval, the approval by ${ex.approver.name}, the commit and the chain check.`}
      />
      {props.error ? <ErrorNote message={props.error} /> : ''}
      <form method="post" action={`/demo/${ex.id}/run`} class="demo-action">
        <input type="hidden" name="csrf" value={props.csrf} />
        <Button variant={props.run ? 'outline' : 'primary'} size="lg" data={{ busy: 'Running…' }}>
          {props.run ? 'Run again' : 'Run the guarded call'}
        </Button>
      </form>
      {props.run ? <RunView run={props.run} ex={ex} {...(props.origin ? { origin: props.origin } : {})} /> : ''}
      <Pager back={{ href: `/demo/${ex.id}/result`, label: 'Back' }} />
    </DemoLayout>
  );
}

export function DemoMessagePage(props: {
  title: string;
  message: string;
  csrf: string;
  notice?: string;
  publicDemo?: boolean;
}) {
  return (
    <DemoLayout
      title={props.title}
      step={1}
      csrf={props.csrf}
      {...(props.notice ? { notice: props.notice } : {})}
      {...(props.publicDemo ? { publicDemo: true } : {})}
    >
      <div class="demo-heading">
        <h1 class="public-title">{props.title}</h1>
        <p class="public-text">{props.message}</p>
      </div>
      <Pager next={{ href: '/demo', label: 'Back to the demo' }} />
    </DemoLayout>
  );
}

export const DEMO_JS = `
// Demo mode: disable submit buttons while an action runs, and animate step 4 with an interactive approval dashboard.
document.addEventListener('submit', function (e) {
  var form = e.target;
  if (!(form instanceof HTMLFormElement)) return;
  var button = form.querySelector('button[data-busy]');
  if (!button) return;
  form.setAttribute('aria-busy', 'true');
  setTimeout(function () { button.disabled = true; button.textContent = button.getAttribute('data-busy'); }, 0);
});

(function () {
  var wrap = document.querySelector('[data-demo-run]');
  if (!wrap) return;
  var timeline = wrap.querySelector('[data-demo-timeline]');
  var steps = timeline ? Array.prototype.slice.call(timeline.querySelectorAll('.demo-event')) : [];
  var audit = wrap.querySelector('[data-demo-audit]');
  var controls = wrap.querySelector('[data-demo-controls]');
  var statusEl = wrap.querySelector('[data-demo-status]');
  var replayBtn = wrap.querySelector('[data-demo-replay]');
  var showAllBtn = wrap.querySelector('[data-demo-showall]');
  var gate = wrap.querySelector('[data-demo-gate]');
  var gateTitle = wrap.querySelector('[data-demo-gate-title]');
  var gateFeedback = wrap.querySelector('[data-demo-gate-feedback]');
  var openDashBtn = wrap.querySelector('[data-demo-open-dash]');
  var openDashTopBtn = wrap.querySelector('[data-demo-open-dash-top]');
  var closeDashBtn = wrap.querySelector('[data-demo-close-dash]');
  var returnBtn = wrap.querySelector('[data-demo-return]');
  var dash = wrap.querySelector('[data-demo-dash]');
  var pill = wrap.querySelector('[data-demo-pill]');
  var reasonInput = wrap.querySelector('[data-demo-reason]');
  var feedback = wrap.querySelector('[data-demo-feedback]');
  if (!steps.length || !gate || !dash) return;

  var approveIdx = steps.findIndex(function (s) { return s.getAttribute('data-kind') === 'approve'; });
  if (approveIdx < 1) approveIdx = Math.min(4, steps.length);
  var timers = [];
  var closeTimer = null;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var stepDelay = reduced ? 0 : 620;

  function clearTimers() {
    while (timers.length) clearTimeout(timers.pop());
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  }

  function removeComment() {
    var old = timeline.querySelector('[data-demo-comment-note]');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function setStatus(n) {
    if (statusEl) statusEl.textContent = 'Step ' + n + ' of ' + steps.length;
  }

  function setPill(state, label) {
    if (!pill) return;
    pill.setAttribute('data-state', state);
    pill.textContent = label;
  }

  function openDash() {
    dash.hidden = false;
    document.body.classList.add('demo-dash-open');
    dash.scrollTop = 0;
    if (reasonInput) reasonInput.focus();
  }

  function closeDash() {
    dash.hidden = true;
    document.body.classList.remove('demo-dash-open');
    if (openDashBtn && !gate.hidden) openDashBtn.focus();
  }

  function markActive(idx) {
    steps.forEach(function (el, i) {
      el.classList.toggle('demo-event-active', i === idx);
    });
  }

  function scrollToEl(el) {
    if (!el || typeof el.scrollIntoView !== 'function') return;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  }

  function revealRange(fromIdx, toIdx, onDone) {
    clearTimers();
    for (var i = fromIdx; i < toIdx; i++) {
      (function (idx, offset) {
        var t = setTimeout(function () {
          steps[idx].classList.remove('demo-event-hidden');
          steps[idx].classList.add('demo-event-shown');
          markActive(idx);
          setStatus(idx + 1);
          scrollToEl(steps[idx]);
          if (idx === toIdx - 1 && onDone) onDone();
        }, offset * stepDelay);
        timers.push(t);
      })(i, i - fromIdx);
    }
    if (fromIdx >= toIdx && onDone) onDone();
  }

  function startPlayback() {
    clearTimers();
    removeComment();
    closeDash();
    wrap.classList.add('demo-run-animated');
    if (controls) controls.hidden = false;
    steps.forEach(function (el) {
      el.classList.add('demo-event-hidden');
      el.classList.remove('demo-event-shown', 'demo-event-active');
    });
    if (audit) audit.classList.add('demo-audit-hidden');
    gate.hidden = true;
    if (gateTitle) gateTitle.textContent = 'Waiting for a human decision';
    if (openDashTopBtn) openDashTopBtn.hidden = true;
    if (gateFeedback) { gateFeedback.hidden = true; gateFeedback.textContent = ''; gateFeedback.removeAttribute('data-tone'); }
    if (feedback) { feedback.hidden = true; feedback.textContent = ''; feedback.removeAttribute('data-tone'); }
    if (returnBtn) returnBtn.hidden = true;
    setPill('pending', 'Waiting for approval');
    revealRange(0, approveIdx, function () {
      gate.hidden = false;
      if (statusEl) statusEl.textContent = 'Step ' + approveIdx + ' of ' + steps.length + ' · awaiting decision';
      setTimeout(function () { scrollToEl(gate); }, reduced ? 0 : 220);
    });
  }

  function showAll() {
    clearTimers();
    closeDash();
    steps.forEach(function (el) {
      el.classList.remove('demo-event-hidden');
      el.classList.add('demo-event-shown');
    });
    markActive(steps.length - 1);
    setStatus(steps.length);
    gate.hidden = true;
    if (openDashTopBtn) openDashTopBtn.hidden = false;
    if (audit) audit.classList.remove('demo-audit-hidden');
  }

  if (openDashBtn) openDashBtn.addEventListener('click', openDash);
  if (openDashTopBtn) openDashTopBtn.addEventListener('click', openDash);
  wrap.querySelectorAll('[data-demo-open-dash-link]').forEach(function (link) {
    link.addEventListener('click', function (ev) {
      ev.preventDefault();
      openDash();
    });
  });
  if (closeDashBtn) closeDashBtn.addEventListener('click', closeDash);
  if (returnBtn) returnBtn.addEventListener('click', closeDash);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !dash.hidden) closeDash();
  });

  if (replayBtn) replayBtn.addEventListener('click', startPlayback);
  if (showAllBtn) showAllBtn.addEventListener('click', showAll);

  wrap.querySelectorAll('[data-demo-decide]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var action = btn.getAttribute('data-demo-decide');
      var comment = reasonInput ? reasonInput.value.trim() : '';
      if (action === 'self') {
        feedback.hidden = false;
        feedback.setAttribute('data-tone', 'warn');
        feedback.textContent =
          'Refused by Gatekeeper: the requester cannot approve their own write (Cedar four-eyes policy). Choose Approve or Disallow as the second person.';
        return;
      }
      if (action === 'reject') {
        if (!comment) {
          feedback.hidden = false;
          feedback.setAttribute('data-tone', 'warn');
          feedback.textContent =
            'Enter a comment above before disallowing — the audit log always records why a write was rejected.';
          if (reasonInput) reasonInput.focus();
          return;
        }
        clearTimers();
        removeComment();
        for (var j = approveIdx; j < steps.length; j++) {
          steps[j].classList.add('demo-event-hidden');
          steps[j].classList.remove('demo-event-shown', 'demo-event-active');
        }
        if (audit) audit.classList.add('demo-audit-hidden');
        setPill('rejected', 'Disallowed');
        var msg =
          'Disallowed · Comment recorded: "' +
          comment +
          '". The write was blocked — nothing changed in the legacy system.';
        feedback.hidden = false;
        feedback.setAttribute('data-tone', 'bad');
        feedback.textContent = msg;
        if (returnBtn) returnBtn.hidden = false;
        if (gateTitle) gateTitle.textContent = 'Write disallowed — nothing changed';
        gate.hidden = false;
        if (openDashTopBtn) openDashTopBtn.hidden = true;
        if (gateFeedback) {
          gateFeedback.hidden = false;
          gateFeedback.setAttribute('data-tone', 'bad');
          gateFeedback.textContent = msg + ' Open Demo Dashboard again to try approving instead.';
        }
        if (statusEl) statusEl.textContent = 'Disallowed · write blocked';
        return;
      }
      if (action === 'approve') {
        var approverName = wrap.getAttribute('data-demo-approver') || 'Approver';
        var noteText = comment || 'Approved after reviewing dry run and parameters.';
        setPill('approved', 'Approved by ' + approverName);
        feedback.hidden = false;
        feedback.setAttribute('data-tone', 'ok');
        feedback.textContent =
          'Approved by ' +
          approverName +
          ' · Comment recorded: "' +
          noteText +
          '". Returning to timeline to run commit & verify audit chain…';
        if (returnBtn) returnBtn.hidden = false;
        removeComment();
        var approveStep = steps[approveIdx];
        if (approveStep) {
          var body = approveStep.querySelector('.demo-event-body');
          if (body) {
            var p = document.createElement('p');
            p.className = 'demo-dash-comment';
            p.setAttribute('data-demo-comment-note', '1');
            p.textContent = 'Approved by ' + approverName + ' · Comment: "' + noteText + '"';
            body.appendChild(p);
          }
        }
        gate.hidden = true;
        if (openDashTopBtn) openDashTopBtn.hidden = false;
        closeTimer = setTimeout(function () {
          closeDash();
          revealRange(approveIdx, steps.length, function () {
            if (audit) audit.classList.remove('demo-audit-hidden');
          });
        }, reduced ? 0 : 850);
      }
    });
  });

  startPlayback();
})();
`;

/** Mounts /demo on the approval app. */
export function mountDemo(
  app: Hono,
  sessions: DemoSessions,
  options?: { notice?: string; publicDemo?: boolean },
): void {
  const noticeProps = {
    ...(options?.notice ? { notice: options.notice } : {}),
    ...(options?.publicDemo ? { publicDemo: true } : {}),
  };
  const page = (c: Context, el: JSX.Element, status: 200 | 400 | 403 | 404 | 409 | 429 | 500 | 503 = 200) =>
    c.html(html`<!doctype html>${el}`, status);

  /** The visitor's demo session; opens one on the first visit (no sign-up). */
  const session = (c: Context): DemoSession | undefined => {
    const name = demoCookieName(c.req.url);
    const found = sessions.get(getCookie(c, name));
    if (found) return found;
    const created = sessions.create();
    if (!created) return undefined;
    setCookie(c, name, created.token, {
      httpOnly: true,
      sameSite: 'Strict',
      path: '/demo',
      maxAge: Math.floor(sessions.ttlMs / 1000),
    });
    return created.session;
  };
  const existing = (c: Context) => sessions.get(getCookie(c, demoCookieName(c.req.url)));

  const full = (c: Context) =>
    page(
      c,
      <DemoMessagePage
        title="The demo is full"
        message={`${sessions.maxSessions} visitors are using the demo right now. Try again in a few minutes.`}
        csrf=""
        {...noticeProps}
      />,
      503,
    );
  const example = (c: Context) => {
    const id = c.req.param('example') ?? '';
    return DEMO_ID_RE.test(id) ? sessions.example(id) : undefined;
  };
  const notFound = (c: Context, s: DemoSession) =>
    page(
      c,
      <DemoMessagePage
        title="No such example"
        message="Pick one of the two examples on the first step."
        csrf={s.csrf}
        {...noticeProps}
      />,
      404,
    );
  const csrfOk = async (c: Context, s: DemoSession) => {
    const form = await c.req.parseBody();
    return sameOrigin(c.req.raw) && tokensEqual(typeof form.csrf === 'string' ? form.csrf : undefined, s.csrf);
  };
  const refused = (c: Context) =>
    c.text('Demo action refused: reload the demo page and try again (same-origin form with its token required).', 403);

  app.get('/assets/demo.js', (c) => c.body(DEMO_JS, 200, { 'content-type': 'text/javascript; charset=utf-8' }));

  app.get('/demo', (c) => {
    const s = session(c);
    if (!s) return full(c);
    return page(c, <DemoChoosePage examples={sessions.examples} csrf={s.csrf} {...noticeProps} />);
  });

  app.get('/demo/:example/input', (c) => {
    const s = session(c);
    if (!s) return full(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    return page(c, <DemoInputPage ex={ex} csrf={s.csrf} {...noticeProps} />);
  });

  const publicOrigin = (c: Context): string => {
    const u = new URL(c.req.url);
    const proto = (c.req.header('x-forwarded-proto') ?? u.protocol.replace(/:$/, '')).split(',')[0]!.trim();
    const host = (c.req.header('x-forwarded-host') ?? c.req.header('host') ?? u.host).split(',')[0]!.trim();
    return `${proto}://${host}`;
  };

  app.get('/demo/:example/result', (c) => {
    const s = session(c);
    if (!s) return full(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const g = sessions.state(s, ex.id).generated;
    return page(
      c,
      <DemoResultPage
        ex={ex}
        csrf={s.csrf}
        origin={publicOrigin(c)}
        {...(g ? { generated: g } : {})}
        {...noticeProps}
      />,
    );
  });

  app.get('/demo/:example/guarded', (c) => {
    const s = session(c);
    if (!s) return full(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const run = sessions.state(s, ex.id).run;
    return page(
      c,
      <DemoGuardedPage ex={ex} csrf={s.csrf} origin={publicOrigin(c)} {...(run ? { run } : {})} {...noticeProps} />,
    );
  });

  app.post('/demo/:example/generate', async (c) => {
    const s = existing(c);
    if (!s || !(await csrfOk(c, s))) return refused(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const r = await sessions.generate(s, ex);
    if (!r.ok) {
      const g = sessions.state(s, ex.id).generated;
      return page(
        c,
        <DemoResultPage
          ex={ex}
          csrf={s.csrf}
          origin={publicOrigin(c)}
          error={r.message}
          {...(g ? { generated: g } : {})}
          {...noticeProps}
        />,
        r.status,
      );
    }
    return c.redirect(`/demo/${ex.id}/result#tools-title`, 303);
  });

  app.post('/demo/:example/run', async (c) => {
    const s = existing(c);
    if (!s || !(await csrfOk(c, s))) return refused(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const r = await sessions.run(s, ex);
    if (!r.ok) {
      const run = sessions.state(s, ex.id).run;
      return page(
        c,
        <DemoGuardedPage
          ex={ex}
          csrf={s.csrf}
          origin={publicOrigin(c)}
          error={r.message}
          {...(run ? { run } : {})}
          {...noticeProps}
        />,
        r.status,
      );
    }
    return c.redirect(`/demo/${ex.id}/guarded#timeline-title`, 303);
  });

  app.post('/demo/reset', async (c) => {
    const s = existing(c);
    if (!s || !(await csrfOk(c, s))) return refused(c);
    const r = sessions.reset(s);
    if (!r.ok)
      return page(
        c,
        <DemoMessagePage title="Not reset yet" message={r.message} csrf={s.csrf} {...noticeProps} />,
        r.status,
      );
    return c.redirect('/demo', 303);
  });
}
