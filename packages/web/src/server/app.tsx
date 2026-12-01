/** @jsxImportSource hono/jsx */
import { AuditLog } from '@legacy-bridge/audit-log';
import { RateLimiter, type Approval, type RateLimitOptions } from '@legacy-bridge/gatekeeper';
import { HostRegistry, hostProblem, type BridgeEnvironment } from '@legacy-bridge/runtime';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { html } from 'hono/html';
import type { JSX } from 'hono/jsx/jsx-runtime';
import { APP_CSS, APPROVE_JS, FLOW_JS } from './assets.ts';
import { mountAssistant, type AssistantOptions } from './assistant.tsx';
import { mountConsole, type ConsoleOptions } from './console.tsx';
import { DemoSessions, type DemoOptions } from './demo.ts';
import { mountDemo } from './demo-pages.tsx';
import { AuditCasePage, AuditHomePage, AuditLinePage } from './audit-pages.tsx';
import {
  buildCases,
  caseSources,
  chainStatus,
  lastAnchor,
  matches,
  parseFilter,
  readChain,
  reportLines,
  toCsv,
  type SourceResolver,
} from './audit.ts';
import { correctionsFromForm, decideApproval, type DecisionResult } from './decide.ts';
import { ApprovalPage, ListPage, LoginPage, NotFoundPage, ShellContext, type ShellInfo } from './pages.tsx';
import { SessionStore, sessionCookieName, sameOrigin, tokensEqual, type Session } from './sessions.ts';
import { UserDirectory, type DemoUser } from './users.ts';
import { LandingPage } from './landing.tsx';
import { IMAGE_CACHE_CONTROL, publicImage } from './images.ts';
import { DesignSystemPage, designSystemQuery } from './design-system.tsx';
import { renderPdf } from './pdf.ts';
import { approvalLookup, closedReason, mayReveal, protectCorrections, revealValue } from './sensitive.ts';
import { approvalView } from './view.ts';

export interface ApprovalAppOptions {
  /**
   * Decisions are audited by the ApprovalStore; reveals of masked values are written to `book`, asked from Cedar
   * (`engine`, action revealSensitive) and looked up through the PII guard of the same state directory.
   */
  env: Pick<BridgeEnvironment, 'approvals' | 'paths' | 'book' | 'engine' | 'piiGuard' | 'killSwitch'>;
  /** Allow demo users without a password to sign in by name (local demos only). Default false. */
  devLogin?: boolean;
  /** Host names accepted in Host/Origin (DNS-rebinding protection). Default localhost, 127.0.0.1, [::1]. */
  allowedHosts?: string[];
  sessionTtlMs?: number;
  /** Resolves the source document of an approval for the auditor view (e.g. an app's stored request document). */
  sources?: SourceResolver;
  /** Enables the generator assistant at /assistant (drop folder and generated/ live under `root`). */
  assistant?: AssistantOptions;
  /**
   * Enables the console at /projects (upload, review, confirm, host) and the hosted MCP endpoints at /mcp/<project>.
   * Each project keeps its own state directory under `console.root`.
   */
  console?: ConsoleOptions;
  /** Reveals of masked values per person (default burst 10, 6 per minute). */
  revealRateLimit?: RateLimitOptions;
  /**
   * Enables demo mode at /demo: the reference examples, the real generator and a scripted guarded run, each visitor
   * in an own demo session with a temporary folder. Independent of the sign-in: a demo session cannot open the
   * approval screen, the auditor view or the console.
   */
  demo?: DemoSessions | DemoOptions;
  /**
   * Public demo deployment mode. When true:
   * - Only allowlisted paths are reachable (/, /demo/*, /healthz, /assets/*, /favicon.ico).
   * - Additional security headers are added (X-Content-Type-Options, Referrer-Policy, X-Frame-Options,
   *   upgrade-insecure-requests in CSP).
   * - A global cap of 50 concurrent demo sessions is enforced (cleanup of sessions older than 30 min on each check).
   * - GET /healthz returns { ok: true }.
   * - Unhandled errors return a generic 500 without stack traces.
   */
  publicDemo?: boolean;
}

export const DEFAULT_REVEAL_RATE_LIMIT: RateLimitOptions = { burst: 10, perMinute: 6 };

type PageStatus = 200 | 400 | 403 | 404 | 409 | 410 | 429 | 500 | 503;

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const CSP_PUBLIC_DEMO = CSP + '; upgrade-insecure-requests';

/** Max concurrent demo sessions in public-demo mode. */
const PUBLIC_DEMO_MAX_SESSIONS = 50;
/** Session TTL for the public-demo cap (30 min in ms). */
const PUBLIC_DEMO_SESSION_TTL_MS = 30 * 60_000;

/**
 * Module-level cap for public-demo mode: maps session id -> creation timestamp (ms).
 * Cleaned up on every cap check (entries older than PUBLIC_DEMO_SESSION_TTL_MS are removed).
 */
const publicDemoSessions = new Map<string, number>();

function checkPublicDemoCap(sessionId: string): boolean {
  const now = Date.now();
  for (const [id, ts] of publicDemoSessions) {
    if (now - ts > PUBLIC_DEMO_SESSION_TTL_MS) publicDemoSessions.delete(id);
  }
  if (publicDemoSessions.has(sessionId)) return true;
  if (publicDemoSessions.size >= PUBLIC_DEMO_MAX_SESSIONS) return false;
  publicDemoSessions.set(sessionId, now);
  return true;
}

/** Paths allowed in public-demo mode. */
const DEMO_ALLOWLIST_RE = /^\/$|^\/demo(\/.*)?$|^\/healthz$|^\/assets\/.*$|^\/favicon\.ico$/;

const NEXT_RE =
  /^\/(approvals|approve\/[0-9a-f-]{36}|audit|audit\/case\/[A-Za-z0-9._:-]{1,100}|audit\/line\/\d{1,9}|assistant|assistant\/[a-z][a-z0-9_-]{0,63}|projects|projects\/new|projects\/[a-z][a-z0-9_-]{0,63}(\/(data-map|host|audit|approve\/[0-9a-f-]{36}))?)$/;
const CORRELATION_RE = /^[A-Za-z0-9._:-]{1,100}$/;
const safeNext = (next: unknown) => (typeof next === 'string' && NEXT_RE.test(next) ? next : '/approvals');

interface Signed {
  token: string;
  session: Session;
  user: DemoUser;
}

/** Hono app for the approval screen and its JSON API. Mount `app.fetch` on 127.0.0.1 only. */
export function createApprovalApp(o: ApprovalAppOptions): Hono {
  const store = o.env.approvals;
  const users = UserDirectory.open(o.env.paths.users);
  const sessions = new SessionStore(o.sessionTtlMs);
  const devLogin = o.devLogin ?? false;
  const hosts = o.allowedHosts ?? ['localhost', '127.0.0.1', '[::1]'];
  const app = new Hono();

  const book = AuditLog.open(o.env.paths.book, { readOnly: true });
  const demo = o.demo ? (o.demo instanceof DemoSessions ? o.demo : new DemoSessions(o.demo)) : undefined;
  /** Renders a page inside the shell context (request path for the current sidebar item, mounted areas, badge). */
  const page = (c: Context, el: JSX.Element, status: PageStatus = 200) => {
    const info: ShellInfo = {
      path: c.req.path,
      console: !!o.console,
      assistant: !!o.assistant,
      pending: store.list((a) => a.status === 'pending' && !store.isExpired(a)).length,
    };
    return c.html(html`<!doctype html>${(<ShellContext.Provider value={info}>{el}</ShellContext.Provider>)}`, status);
  };

  const signedIn = (c: Context): Signed | undefined => {
    const token = getCookie(c, sessionCookieName(c.req.url));
    const session = sessions.get(token);
    const user = session ? users.get(session.userId) : undefined;
    return token && session && user ? { token, session, user } : undefined;
  };

  /** Same origin and the session's CSRF token are required for every state change. */
  const csrfOk = (c: Context, s: { session: { csrf: string } }, token: unknown) =>
    sameOrigin(c.req.raw) && tokensEqual(typeof token === 'string' ? token : undefined, s.session.csrf);

  const visible = (a: Approval) =>
    approvalView(a, store.isExpired(a), approvalLookup(o.env.piiGuard, a), o.env.piiGuard.fingerprint);
  const revealDeps = {
    book: o.env.book,
    engine: o.env.engine,
    piiGuard: o.env.piiGuard,
    killSwitch: o.env.killSwitch,
    approvals: store,
    limiter: new RateLimiter(o.revealRateLimit ?? DEFAULT_REVEAL_RATE_LIMIT),
  };
  const protect = (a: Approval, corrections: Record<string, unknown>) =>
    protectCorrections(o.env.piiGuard, a, corrections);
  const approvalPage = (
    c: Context,
    s: Signed,
    a: Approval,
    extra: { error?: string; revealed?: { ref: string; value: string; notice: string } } = {},
    status: PageStatus = 200,
  ) =>
    page(
      c,
      <ApprovalPage
        view={visible(a)}
        user={s.user}
        csrf={s.session.csrf}
        canReveal={!closedReason(revealDeps, a) && mayReveal(revealDeps, s.user, a).effect === 'allow'}
        {...extra}
      />,
      status,
    );

  // Hosted MCP endpoints: registered before the web middleware so MCP responses (including streams) pass unchanged.
  // HostRegistry.fetch does its own Host/Origin validation; bearer tokens only, no cookies, so CSRF does not apply.
  const hostRegistry = o.console ? (o.console.hosts ?? new HostRegistry({ allowedHosts: hosts })) : undefined;
  if (hostRegistry) app.all('/mcp/*', (c) => hostRegistry.fetch(c.req.raw));

  // Public-demo mode: allowlist paths before all other middleware.
  if (o.publicDemo) {
    app.use('*', async (c, next) => {
      if (!DEMO_ALLOWLIST_RE.test(c.req.path)) return c.text('Not found', 404);
      await next();
    });
  }

  app.use('*', async (c, next) => {
    const problem = hostProblem(c.req.raw, hosts);
    if (problem) return problem;
    await next();
    c.res.headers.set('content-security-policy', o.publicDemo ? CSP_PUBLIC_DEMO : CSP);
    c.res.headers.set('x-content-type-options', 'nosniff');
    c.res.headers.set('referrer-policy', 'same-origin');
    c.res.headers.set('x-frame-options', 'DENY');
    // Pages and API answers are never cached; only the versioned photos set their own long cache.
    if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store');
  });

  // Health check for load balancers and container orchestration.
  app.get('/healthz', (c) => c.json({ ok: true }));

  // Public-demo session cap: check after the allowlist and security headers but before demo routes.
  if (o.publicDemo && demo) {
    app.use('/demo/*', async (c, next) => {
      const raw = c.req.header('cookie') ?? '';
      const cookieMatch = /demo_session_[^=]+=([^;]+)/.exec(raw);
      const sessionId =
        cookieMatch?.[1] ?? `anon-${c.req.raw.headers.get('x-forwarded-for') ?? 'unknown'}-${Date.now()}`;
      if (!checkPublicDemoCap(sessionId)) {
        return c.text('Demo is at capacity, please try again in a few minutes.', 503);
      }
      await next();
    });
  }

  app.get('/assets/app.css', (c) => c.body(APP_CSS, 200, { 'content-type': 'text/css; charset=utf-8' }));
  app.get('/assets/approve.js', (c) => c.body(APPROVE_JS, 200, { 'content-type': 'text/javascript; charset=utf-8' }));
  app.get('/assets/flow.js', (c) => c.body(FLOW_JS, 200, { 'content-type': 'text/javascript; charset=utf-8' }));
  // Photos of the public pages: looked up by exact file name in a fixed table, never read from a path in the URL.
  app.get('/assets/images/:name', (c) => {
    const img = publicImage(c.req.param('name'));
    if (!img) return c.text('No such image. The public pages use only the photos listed in images.ts.', 404);
    return c.body(new Uint8Array(img.bytes), 200, {
      'content-type': 'image/jpeg',
      'cache-control': IMAGE_CACHE_CONTROL,
    });
  });
  // Browsers ask for a favicon on every page; answer "no icon" instead of a 404 in the console.
  app.get('/favicon.ico', (c) => c.body(null, 204));

  // Signed-in people go straight to their work; visitors see the public landing page.
  app.get('/', (c) =>
    signedIn(c)
      ? c.redirect(o.console ? '/projects' : '/approvals', 303)
      : page(c, <LandingPage console={!!o.console} demo={!!demo} />),
  );

  // Public, read-only design system showcase. Rendered without the shell context on purpose: it reads no session,
  // no approval store and no audit log, only the validated query string.
  app.get('/design-system', (c) =>
    c.html(html`<!doctype html>${(<DesignSystemPage query={designSystemQuery(c.req.query())} />)}`),
  );

  app.get('/login', (c) => {
    const next = safeNext(c.req.query('next'));
    if (signedIn(c)) return c.redirect(next, 303);
    return page(c, <LoginPage users={users.all()} devLogin={devLogin} next={next} />);
  });

  app.post('/login', async (c) => {
    if (!sameOrigin(c.req.raw)) return c.text('Sign-in must come from this page. Open /login and try again.', 403);
    const form = await c.req.parseBody();
    const next = safeNext(form.next);
    const id = typeof form.user === 'string' ? form.user : '';
    const password = typeof form.password === 'string' && form.password ? form.password : undefined;
    const r = users.login(id, password, devLogin);
    if (!r.ok) return page(c, <LoginPage users={users.all()} devLogin={devLogin} next={next} error={r.message} />, 403);
    const { token } = sessions.create(r.user.id);
    setCookie(c, sessionCookieName(c.req.url), token, {
      httpOnly: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: Math.floor((o.sessionTtlMs ?? 8 * 3600_000) / 1000),
    });
    return c.redirect(next, 303);
  });

  app.post('/logout', async (c) => {
    const s = signedIn(c);
    const form = await c.req.parseBody();
    if (s && !csrfOk(c, s, form.csrf)) return c.text('Sign-out refused: reload the page and try again.', 403);
    sessions.destroy(s?.token);
    deleteCookie(c, sessionCookieName(c.req.url), { path: '/' });
    return c.redirect('/login', 303);
  });

  const toLogin = (c: Context) => c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`, 303);

  if (demo) mountDemo(app, demo);
  if (o.assistant) mountAssistant(app, o.assistant, { signedIn, csrfOk, page, toLogin, bookDir: o.env.paths.book });
  if (o.console && hostRegistry) mountConsole(app, o.console, { signedIn, csrfOk, page, toLogin, hosts: hostRegistry });

  app.get('/approvals', (c) => {
    const s = signedIn(c);
    if (!s) return toLogin(c);
    const pending = store.list((a) => a.status === 'pending' && !store.isExpired(a)).map(visible);
    return page(c, <ListPage user={s.user} csrf={s.session.csrf} approvals={pending} />);
  });

  app.get('/approve/:id', (c) => {
    const s = signedIn(c);
    if (!s) return toLogin(c);
    const a = store.get(c.req.param('id'));
    if (!a)
      return page(
        c,
        <NotFoundPage user={s.user} csrf={s.session.csrf} message="Check the link the agent gave you." />,
        404,
      );
    return approvalPage(c, s, a);
  });

  app.post('/approve/:id/reveal', async (c) => {
    const s = signedIn(c);
    if (!s) return c.text('Sign in first, then reveal again.', 401);
    const form = await c.req.parseBody();
    if (!csrfOk(c, s, form.csrf)) return c.text('Reveal refused: reload the approval page and try again.', 403);
    const a = store.get(c.req.param('id'));
    if (!a)
      return page(
        c,
        <NotFoundPage user={s.user} csrf={s.session.csrf} message="Check the link the agent gave you." />,
        404,
      );
    const r = revealValue(revealDeps, s.user, a, form.ref);
    if (!r.ok) return approvalPage(c, s, a, { error: r.message }, r.status);
    return approvalPage(c, s, a, { revealed: { ref: r.ref, value: r.value, notice: r.notice } });
  });

  app.post('/approve/:id', async (c) => {
    const s = signedIn(c);
    if (!s) return c.text('Sign in first, then decide again.', 401);
    const form = await c.req.parseBody();
    if (!csrfOk(c, s, form.csrf)) return c.text('Decision refused: reload the approval page and try again.', 403);
    const id = c.req.param('id');
    const a = store.get(id);
    let result: DecisionResult;
    if (!a) {
      result = { ok: false, status: 404, message: `No approval ${id}. Check the link the agent gave you.` };
    } else {
      const parsed = correctionsFromForm(a, form);
      result = !parsed.ok
        ? { ok: false, status: 400, message: parsed.message }
        : decideApproval(
            store,
            s.user,
            id,
            { verdict: form.verdict, reason: form.reason, corrections: parsed.corrections },
            protect,
          );
    }
    if (result.ok) return c.redirect(`/approve/${id}`, 303);
    const current = store.get(id);
    if (!current) return page(c, <NotFoundPage user={s.user} csrf={s.session.csrf} message={result.message} />, 404);
    return approvalPage(c, s, current, { error: result.message }, result.status);
  });

  // Auditor view: read-only (GET only), users with the auditor role.
  const auditor = (c: Context): Signed | { denied: Response | Promise<Response> } => {
    const s = signedIn(c);
    if (!s)
      return {
        denied: c.req.path.startsWith('/api/')
          ? c.json({ error: 'Not signed in. POST /login first.' }, 401)
          : toLogin(c),
      };
    if (!s.user.roles.includes('auditor')) {
      const message = `${s.user.id} is not an auditor. Ask an administrator for the auditor role in users.json.`;
      return {
        denied: c.req.path.startsWith('/api/')
          ? c.json({ error: message }, 403)
          : page(c, <NotFoundPage user={s.user} csrf={s.session.csrf} title="Not allowed" message={message} />, 403),
      };
    }
    return s;
  };

  /** Fresh snapshot of the chain on every request (the MCP server appends from another process). */
  const snapshot = () => {
    const lines = readChain(book);
    const status = chainStatus(book, lines);
    const cases = buildCases(lines, status).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return { lines, status, cases };
  };

  const query = (c: Context) => parseFilter(c.req.query());
  const filterOptions = (cases: ReturnType<typeof snapshot>['cases']) => ({
    person: [...new Set(cases.flatMap((x) => x.people))].sort(),
    system: [...new Set(cases.flatMap((x) => x.systems))].sort(),
    tool: [...new Set(cases.flatMap((x) => x.tools))].sort(),
    policy: [...new Set(cases.flatMap((x) => x.policies))].sort(),
  });

  app.get('/audit', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const { lines, status, cases } = snapshot();
    const filter = query(c);
    const options = filterOptions(cases);
    return page(
      c,
      <AuditHomePage
        user={s.user}
        csrf={s.session.csrf}
        status={status}
        cases={cases.filter((x) => matches(x, filter))}
        all={cases}
        total={cases.length}
        lines={lines.length}
        anchor={lastAnchor(book)}
        filter={filter}
        options={options}
      />,
    );
  });

  app.get('/audit/search', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const doc = query(c).doc;
    const { lines, status, cases } = snapshot();
    const found = doc ? cases.filter((x) => x.documentNumbers.includes(doc)) : [];
    if (found.length === 1) return c.redirect(`/audit/case/${encodeURIComponent(found[0]!.correlationId)}#source`, 303);
    const message = !doc
      ? 'Enter a document number.'
      : found.length
        ? `${found.length} cases carry document number ${doc}. Pick one below.`
        : `No case has document number ${doc}. Check the number in the target system and try again.`;
    return page(
      c,
      <AuditHomePage
        user={s.user}
        csrf={s.session.csrf}
        status={status}
        cases={found}
        all={cases}
        total={cases.length}
        lines={lines.length}
        anchor={lastAnchor(book)}
        filter={doc ? { doc } : {}}
        options={filterOptions(cases)}
        message={message}
        missing={!!doc && !found.length}
      />,
      found.length || !doc ? 200 : 404,
    );
  });

  app.get('/audit/case/:id', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const id = c.req.param('id');
    const { status, cases } = snapshot();
    const found = CORRELATION_RE.test(id) ? cases.find((x) => x.correlationId === id) : undefined;
    if (!found)
      return page(
        c,
        <NotFoundPage
          user={s.user}
          csrf={s.session.csrf}
          title="Case not found"
          message={`No case ${id} in the audit log.`}
        />,
        404,
      );
    return page(
      c,
      <AuditCasePage
        user={s.user}
        csrf={s.session.csrf}
        status={status}
        c={found}
        sources={caseSources(found, store, o.sources)}
      />,
    );
  });

  app.get('/audit/line/:n', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const n = Number(c.req.param('n'));
    const { lines, status } = snapshot();
    const line = Number.isInteger(n) ? lines.find((l) => l.line === n) : undefined;
    if (!line)
      return page(
        c,
        <NotFoundPage
          user={s.user}
          csrf={s.session.csrf}
          title="Line not found"
          message={`The chain file has no line ${c.req.param('n')}.`}
        />,
        404,
      );
    return page(c, <AuditLinePage user={s.user} csrf={s.session.csrf} status={status} line={line} />);
  });

  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

  app.get('/audit/export.csv', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const filter = query(c);
    const { cases } = snapshot();
    return c.body(toCsv(cases.filter((x) => matches(x, filter))), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="bridge-audit-${stamp()}.csv"`,
    });
  });

  app.get('/audit/export.pdf', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const filter = query(c);
    const { cases, status } = snapshot();
    const lines = reportLines({
      cases: cases.filter((x) => matches(x, filter)),
      status,
      filter,
      generatedAt: new Date().toISOString(),
    });
    const pdf = renderPdf(lines, { title: `Legacy Bridge audit report (exported by ${s.user.id})` });
    return c.body(new Uint8Array(pdf), 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="bridge-audit-${stamp()}.pdf"`,
    });
  });

  app.get('/api/audit/chain', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const { status } = snapshot();
    return c.json({
      light: status.light,
      message: status.message,
      brokenLine: status.brokenLine ?? null,
      verify: status.verify,
    });
  });

  const caseJson = (x: ReturnType<typeof snapshot>['cases'][number]) => ({
    correlationId: x.correlationId,
    startedAt: x.startedAt,
    principal: x.principal,
    people: x.people,
    systems: x.systems,
    tools: x.tools,
    policies: x.policies,
    documentNumbers: x.documentNumbers,
    approvalIds: x.approvalIds,
    lastResult: x.lastResult,
    untrusted: x.untrusted,
  });

  app.get('/api/audit/cases', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const filter = query(c);
    return c.json({
      cases: snapshot()
        .cases.filter((x) => matches(x, filter))
        .map(caseJson),
    });
  });

  app.get('/api/audit/search', (c) => {
    const s = auditor(c);
    if ('denied' in s) return s.denied;
    const doc = query(c).doc;
    if (!doc) return c.json({ error: 'Add ?doc=<document number>.' }, 400);
    const found = snapshot().cases.filter((x) => x.documentNumbers.includes(doc));
    if (!found.length)
      return c.json({ error: `No case has document number ${doc}. Check the number in the target system.` }, 404);
    return c.json({
      cases: found.map((x) => ({
        ...caseJson(x),
        entries: x.entries.map(({ line, untrusted, ...e }) => ({ ...e, line, untrusted })),
        sources: caseSources(x, store, o.sources).map((cs) => ({
          approvalId: cs.approval.id,
          approvalStatus: cs.approval.status,
          ...(cs.source ? { source: cs.source } : {}),
        })),
      })),
    });
  });

  // JSON API (used by scripts and tests; the HTML form above works without JavaScript).
  app.get('/api/session', (c) => {
    const s = signedIn(c);
    if (!s) return c.json({ error: 'Not signed in. POST /login first.' }, 401);
    return c.json({ user: { id: s.user.id, roles: s.user.roles }, csrfToken: s.session.csrf });
  });

  app.get('/api/approvals', (c) => {
    if (!signedIn(c)) return c.json({ error: 'Not signed in. POST /login first.' }, 401);
    return c.json({ approvals: store.list((a) => a.status === 'pending' && !store.isExpired(a)).map(visible) });
  });

  app.get('/api/approvals/:id', (c) => {
    if (!signedIn(c)) return c.json({ error: 'Not signed in. POST /login first.' }, 401);
    const a = store.get(c.req.param('id'));
    if (!a) return c.json({ error: 'No such approval. Check the link the agent gave you.' }, 404);
    return c.json({ approval: visible(a) });
  });

  app.post('/api/approvals/:id/decision', async (c) => {
    const s = signedIn(c);
    if (!s) return c.json({ error: 'Not signed in. POST /login first.' }, 401);
    if (!csrfOk(c, s, c.req.header('x-csrf-token')))
      return c.json({ error: 'Same-origin request with the x-csrf-token header from /api/session required.' }, 403);
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Send a JSON body like {"verdict":"approve","corrections":{},"reason":""}.' }, 400);
    }
    if (!body || typeof body !== 'object') return c.json({ error: 'The body must be a JSON object.' }, 400);
    const r = decideApproval(
      store,
      s.user,
      c.req.param('id'),
      { verdict: body.verdict, corrections: body.corrections, reason: body.reason },
      protect,
    );
    if (!r.ok) return c.json({ error: r.message }, r.status);
    return c.json({ approval: visible(r.approval) });
  });

  /** Reveals one masked value (Cedar revealSensitive, recorded in the audit log before the value is sent). */
  app.post('/api/approvals/:id/reveal', async (c) => {
    const s = signedIn(c);
    if (!s) return c.json({ error: 'Not signed in. POST /login first.' }, 401);
    if (!csrfOk(c, s, c.req.header('x-csrf-token')))
      return c.json({ error: 'Same-origin request with the x-csrf-token header from /api/session required.' }, 403);
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Send a JSON body like {"ref":"[[IBAN_20c2]]"}.' }, 400);
    }
    const a = store.get(c.req.param('id'));
    if (!a) return c.json({ error: 'No such approval. Check the link the agent gave you.' }, 404);
    const r = revealValue(revealDeps, s.user, a, body && typeof body === 'object' ? body.ref : undefined);
    if (!r.ok) return c.json({ error: r.message }, r.status);
    return c.json({ ref: r.ref, label: r.label, field: r.field, value: r.value, notice: r.notice });
  });

  // In public-demo mode: catch unhandled errors and return a generic 500 without stack traces.
  if (o.publicDemo) {
    app.onError((_err, c) => {
      return c.text('An unexpected error occurred. Please try again.', 500);
    });
    app.notFound((c) => c.text('Not found', 404));
  }

  return app;
}
