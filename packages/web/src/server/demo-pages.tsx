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
            <p class="demo-card-text">{ex.summary}</p>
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

function GeneratedView(props: { g: DemoGenerated }) {
  const { g } = props;
  const personal = g.tools.filter((t) => t.personalFields.length);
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
                  {t.personalFields.map((f) => f.replace(/^(input|output)\./, '')).join(', ')}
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
          <code>{g.clientConfig}</code>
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
            now.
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
      {props.generated ? <GeneratedView g={props.generated} /> : ''}
      <Pager
        back={{ href: `/demo/${ex.id}/input`, label: 'Back' }}
        next={{ href: `/demo/${ex.id}/guarded`, label: 'Next: see it guarded' }}
      />
    </DemoLayout>
  );
}

/** Output text with every PII Guard placeholder marked. */
function Marked(props: { text: string }) {
  const parts = props.text.split(/(\[\[[A-Z][A-Z0-9]{1,15}_[0-9a-f]{4,8}\]\])/);
  return <>{parts.map((p, i) => (i % 2 ? <mark class="demo-ph">{p}</mark> : p))}</>;
}

function TimelineStep(props: { s: DemoStep; n: number }) {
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
              <Marked text={s.output} />
            </code>
          </pre>
        ) : (
          ''
        )}
      </div>
    </li>
  );
}

function RunView(props: { run: DemoRun }) {
  const { run } = props;
  const caseRows = run.audit.filter((r) => r.correlationId === run.caseId);
  return (
    <>
      <section class="demo-section" aria-labelledby="timeline-title">
        <h2 class="demo-h2" id="timeline-title">
          What happened
        </h2>
        <ol class="demo-timeline">
          {run.steps.map((s, i) => (
            <TimelineStep s={s} n={i + 1} />
          ))}
        </ol>
      </section>
      <section class="demo-section" aria-labelledby="audit-title">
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
    </>
  );
}

export function DemoGuardedPage(props: {
  ex: DemoExample;
  csrf: string;
  run?: DemoRun;
  error?: string;
  notice?: string;
  publicDemo?: boolean;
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
      {props.run ? <RunView run={props.run} /> : ''}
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
// Demo mode: while Generate, Run or Reset is on its way, the button says so and cannot be pressed twice.
document.addEventListener('submit', function (e) {
  var form = e.target;
  if (!(form instanceof HTMLFormElement)) return;
  var button = form.querySelector('button[data-busy]');
  if (!button) return;
  form.setAttribute('aria-busy', 'true');
  setTimeout(function () { button.disabled = true; button.textContent = button.getAttribute('data-busy'); }, 0);
});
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

  app.get('/demo/:example/result', (c) => {
    const s = session(c);
    if (!s) return full(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const g = sessions.state(s, ex.id).generated;
    return page(c, <DemoResultPage ex={ex} csrf={s.csrf} {...(g ? { generated: g } : {})} {...noticeProps} />);
  });

  app.get('/demo/:example/guarded', (c) => {
    const s = session(c);
    if (!s) return full(c);
    const ex = example(c);
    if (!ex) return notFound(c, s);
    const run = sessions.state(s, ex.id).run;
    return page(c, <DemoGuardedPage ex={ex} csrf={s.csrf} {...(run ? { run } : {})} {...noticeProps} />);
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
        <DemoResultPage ex={ex} csrf={s.csrf} error={r.message} {...(g ? { generated: g } : {})} {...noticeProps} />,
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
        <DemoGuardedPage ex={ex} csrf={s.csrf} error={r.message} {...(run ? { run } : {})} {...noticeProps} />,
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
