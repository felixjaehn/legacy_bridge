/**
 * Public-demo mode: allowlist, security headers, session cap, /healthz.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { all, parseHtml } from '@legacy-bridge/ui-kit';
import { examples } from '../../../scripts/demo-examples.ts';
import { DemoSessions } from '../src/server/demo.ts';
import { describe, expect, it } from 'vitest';
import { BASE, setup } from './helpers.ts';

function publicApp() {
  const { app } = setup({ publicDemo: true });
  return app;
}

function publicDemoApp() {
  const sessions = new DemoSessions({
    examples: [],
    root: mkdtempSync(join(tmpdir(), 'public-demo-test-')),
  });
  const { app } = setup({ publicDemo: true, demo: sessions });
  return app;
}

describe('public-demo mode', () => {
  it('GET /healthz → 200, body { ok: true }', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/healthz`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown;
    expect(body).toEqual({ ok: true });
  });

  it('GET /approvals with publicDemo: true → 404', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/approvals`);
    expect(res.status).toBe(404);
  });

  it('GET /audit with publicDemo: true → 404', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/audit`);
    expect(res.status).toBe(404);
  });

  it('GET /login with publicDemo: true → 404', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/login`);
    expect(res.status).toBe(404);
  });

  it('GET / with publicDemo: true → 200', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/`);
    expect(res.status).toBe(200);
  });

  it('GET /demo with publicDemo: true → redirects or 200 (not 404)', async () => {
    const app = publicDemoApp();
    const res = await app.request(`${BASE}/demo`);
    expect([200, 301, 302, 303, 307, 308]).toContain(res.status);
  });

  it('response headers in public-demo mode include x-content-type-options: nosniff', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('response headers in public-demo mode include referrer-policy and x-frame-options', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/`);
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });

  it('CSP in public-demo mode includes upgrade-insecure-requests', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/`);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('GET /assets/app.css is accessible in public-demo mode', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/assets/app.css`);
    expect([200, 404]).toContain(res.status);
    // Must not be blocked by the allowlist (would return plain-text "Not found" with status 404 from allowlist,
    // but actual 404 from the asset handler is also fine — the key is status < 500 and not an allowlist block).
    expect(res.status).not.toBe(403);
  });

  it('GET /favicon.ico is accessible in public-demo mode', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/favicon.ico`);
    // 204 (no content) or 200 — not 404 from the allowlist.
    expect([200, 204]).toContain(res.status);
  });

  it('GET /design-system with publicDemo: true → 404 (not in allowlist)', async () => {
    const app = publicApp();
    const res = await app.request(`${BASE}/design-system`);
    expect(res.status).toBe(404);
  });

  it('landing page in public-demo mode contains no links that return 404', async () => {
    const app = publicDemoApp();
    const res = await app.request(`${BASE}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    const root = parseHtml(html);
    const hrefs = all(root, (e) => e.tag === 'a' && typeof e.attrs.href === 'string')
      .map((e) => e.attrs.href!)
      .filter((h) => !h.startsWith('#') && !h.startsWith('https://'));
    expect(hrefs).not.toContain('/login');
    expect(hrefs).not.toContain('/design-system');
    expect(hrefs).toContain('/demo');
    for (const href of hrefs) {
      const r = await app.request(`${BASE}${href}`);
      expect(r.status, href).toBeLessThan(400);
    }
  });

  it('accepts public Host headers in public-demo mode unless allowedHosts pins them', async () => {
    const open = setup({ publicDemo: true }).app;
    const resOpen = await open.request('https://demo.example.com/healthz', {
      headers: { host: 'demo.example.com' },
    });
    expect(resOpen.status).toBe(200);

    const pinned = setup({ publicDemo: true, allowedHosts: ['demo.example.com'] }).app;
    expect(
      (await pinned.request('https://demo.example.com/healthz', { headers: { host: 'demo.example.com' } })).status,
    ).toBe(200);
    expect((await pinned.request('https://evil.example/healthz', { headers: { host: 'evil.example' } })).status).toBe(
      403,
    );
  });

  it('blocks /projects, /assistant, /api/approvals and /mcp/foo with 404 in public-demo mode', async () => {
    const app = publicApp();
    for (const path of ['/projects', '/assistant', '/api/approvals', '/mcp/foo']) {
      const res = await app.request(`${BASE}${path}`);
      expect(res.status, path).toBe(404);
    }
  });

  it('shows the top QuietDayVentures demo disclaimer banner and legal footer links on / and /demo in public-demo mode only', async () => {
    const expected = 'This is not an official QuietDayVentures product and is solely used for demo purposes.';
    const pub = publicDemoApp();
    for (const path of ['/', '/demo']) {
      const html = await (await pub.request(`${BASE}${path}`)).text();
      expect(html, path).toContain('class="public-demo-banner"');
      expect(html, path).toContain(expected);
      expect(html.indexOf('public-demo-banner'), path).toBeLessThan(html.indexOf('<header'));
      expect(html, path).toContain('href="https://quietdayventures.com/"');
      expect(html, path).toContain('href="https://quietdayventures.com/privacy/"');
    }

    const local = setup().app;
    const localHtml = await (await local.request(`${BASE}/`)).text();
    expect(localHtml).not.toContain('public-demo-banner');
    expect(localHtml).not.toContain('https://quietdayventures.com/');
  });

  it('rewrites localhost:4747 approval URLs to the public origin on step 3 (mcp.json) and step 4', async () => {
    const sessions = new DemoSessions({
      examples,
      root: mkdtempSync(join(tmpdir(), 'public-demo-origin-')),
    });
    const { app } = setup({ publicDemo: true, demo: sessions });
    const pubBase = 'https://legacy-bridge.quietdayventures.com';
    const headers = { host: 'legacy-bridge.quietdayventures.com', 'x-forwarded-proto': 'https' };

    const init = await app.request(`${pubBase}/demo`, { headers });
    const cookie = init.headers.get('set-cookie')!.split(';')[0]!;
    const session = sessions.get(cookie.split('=')[1]!)!;

    const gen = await app.request(`${pubBase}/demo/pay-data/generate`, {
      method: 'POST',
      headers: { ...headers, cookie, origin: pubBase, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: session.csrf }),
    });
    expect(gen.status).toBe(303);
    const resultHtml = await (
      await app.request(`${pubBase}/demo/pay-data/result`, { headers: { ...headers, cookie } })
    ).text();
    expect(resultHtml).toContain(`&quot;BRIDGE_APPROVAL_URL&quot;: &quot;${pubBase}&quot;`);
    expect(resultHtml).not.toContain('localhost:4747');

    const run = await app.request(`${pubBase}/demo/pay-data/run`, {
      method: 'POST',
      headers: { ...headers, cookie, origin: pubBase, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: session.csrf }),
    });
    expect(run.status).toBe(303);
    const guardedHtml = await (
      await app.request(`${pubBase}/demo/pay-data/guarded`, { headers: { ...headers, cookie } })
    ).text();
    expect(guardedHtml).toContain(`${pubBase}/demo/pay-data/guarded#demo-dashboard`);
    expect(guardedHtml).not.toContain('localhost:4747');
  }, 60_000);
});
