/** @jsxImportSource hono/jsx */
import type { Approval } from '@necro/gatekeeper';
import { hostProblem, type NecroEnvironment } from '@necro/runtime';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { html } from 'hono/html';
import type { JSX } from 'hono/jsx/jsx-runtime';
import { APP_CSS, APPROVE_JS } from './assets.ts';
import { decideApproval, type DecisionResult } from './decide.ts';
import { ApprovalPage, ListPage, LoginPage, NotFoundPage } from './pages.tsx';
import { SESSION_COOKIE, SessionStore, sameOrigin, tokensEqual, type Session } from './sessions.ts';
import { UserDirectory, type DemoUser } from './users.ts';
import { approvalView, parseFormValue } from './view.ts';

export interface ApprovalAppOptions {
  /** Only the approval store and the state paths are needed; decisions are audited by the ApprovalStore. */
  env: Pick<NecroEnvironment, 'approvals' | 'paths'>;
  /** Allow demo users without a password to sign in by name (local demos only). Default false. */
  devLogin?: boolean;
  /** Host names accepted in Host/Origin (DNS-rebinding protection). Default localhost, 127.0.0.1, [::1]. */
  allowedHosts?: string[];
  sessionTtlMs?: number;
}

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const NEXT_RE = /^\/(approvals|approve\/[0-9a-f-]{36})$/;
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

  const page = (c: Context, el: JSX.Element, status: 200 | 400 | 403 | 404 | 409 | 500 = 200) =>
    c.html(html`<!doctype html>${el}`, status);

  const signedIn = (c: Context): Signed | undefined => {
    const token = getCookie(c, SESSION_COOKIE);
    const session = sessions.get(token);
    const user = session ? users.get(session.userId) : undefined;
    return token && session && user ? { token, session, user } : undefined;
  };

  /** Same origin and the session's CSRF token are required for every state change. */
  const csrfOk = (c: Context, s: Signed, token: unknown) =>
    sameOrigin(c.req.raw) && tokensEqual(typeof token === 'string' ? token : undefined, s.session.csrf);

  const visible = (a: Approval) => approvalView(a, store.isExpired(a));

  app.use('*', async (c, next) => {
    const problem = hostProblem(c.req.raw, hosts);
    if (problem) return problem;
    await next();
    c.res.headers.set('content-security-policy', CSP);
    c.res.headers.set('x-content-type-options', 'nosniff');
    c.res.headers.set('referrer-policy', 'same-origin');
    c.res.headers.set('x-frame-options', 'DENY');
    c.res.headers.set('cache-control', 'no-store');
  });

  app.get('/assets/app.css', (c) => c.body(APP_CSS, 200, { 'content-type': 'text/css; charset=utf-8' }));
  app.get('/assets/approve.js', (c) => c.body(APPROVE_JS, 200, { 'content-type': 'text/javascript; charset=utf-8' }));

  app.get('/', (c) => c.redirect('/approvals', 303));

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
    setCookie(c, SESSION_COOKIE, token, {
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
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.redirect('/login', 303);
  });

  const toLogin = (c: Context) => c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`, 303);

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
    return page(c, <ApprovalPage view={visible(a)} user={s.user} csrf={s.session.csrf} />);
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
      const corrections: Record<string, unknown> = {};
      let parseError: string | undefined;
      for (const [key, raw] of Object.entries(form)) {
        if (!key.startsWith('approved.') || typeof raw !== 'string') continue;
        const field = key.slice('approved.'.length);
        const proposed = Object.hasOwn(a.params, field) ? a.params[field] : raw;
        const parsed = parseFormValue(field, proposed, raw);
        if (!parsed.ok) parseError ??= parsed.message;
        else corrections[field] = parsed.value;
      }
      result = parseError
        ? { ok: false, status: 400, message: parseError }
        : decideApproval(store, s.user, id, { verdict: form.verdict, reason: form.reason, corrections });
    }
    if (result.ok) return c.redirect(`/approve/${id}`, 303);
    const current = store.get(id);
    if (!current) return page(c, <NotFoundPage user={s.user} csrf={s.session.csrf} message={result.message} />, 404);
    return page(
      c,
      <ApprovalPage view={visible(current)} user={s.user} csrf={s.session.csrf} error={result.message} />,
      result.status,
    );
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
    const r = decideApproval(store, s.user, c.req.param('id'), {
      verdict: body.verdict,
      corrections: body.corrections,
      reason: body.reason,
    });
    if (!r.ok) return c.json({ error: r.message }, r.status);
    return c.json({ approval: visible(r.approval) });
  });

  return app;
}
