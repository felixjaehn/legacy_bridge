import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { all, checkHtml, parseHtml, textContent } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { BASE, login, setup } from './helpers.ts';

const withConsole = () => setup({ console: { root: mkdtempSync(join(tmpdir(), 'landing-')) } });

async function landing(app: ReturnType<typeof setup>['app']) {
  const res = await app.request(`${BASE}/`);
  return { status: res.status, type: res.headers.get('content-type') ?? '', html: await res.text(), res };
}

describe('public landing page at /', () => {
  it('anonymous visitors get the dark landing page, signed-in people keep their redirect', async () => {
    const { app } = withConsole();
    const page = await landing(app);
    expect(page.status).toBe(200);
    expect(page.type).toContain('text/html');
    expect(page.res.headers.get('content-security-policy')).toContain("img-src 'self'");
    const root = parseHtml(page.html);
    expect(all(root, (e) => e.tag === 'html')[0]!.attrs['data-mode']).toBe('dark');
    const h1 = all(root, (e) => e.tag === 'h1');
    expect(h1.map(textContent)).toEqual(['Any legacy interface. One command. Every call on the record.']);
    expect(page.html).toContain('Works with SAP systems; not affiliated with SAP SE');
    // The product preview is server-rendered markup with a pseudonymised IBAN, not a remote screenshot.
    expect(page.html).toContain('[[IBAN_20c2]]');
    expect(page.html).not.toMatch(/<img[\s>]/i);

    const bob = await login(app, 'bob');
    const signed = await app.request(`${BASE}/`, { headers: { cookie: bob.cookie } });
    expect(signed.status).toBe(303);
    expect(signed.headers.get('location')).toBe('/projects');
    const plain = setup().app;
    const erin = await login(plain, 'erin');
    const r = await plain.request(`${BASE}/`, { headers: { cookie: erin.cookie } });
    expect(r.headers.get('location')).toBe('/approvals');
  });

  it('passes the a11y checker, has no inline style and loads nothing from other origins', async () => {
    const { app } = withConsole();
    const { html } = await landing(app);
    expect(checkHtml(html)).toEqual([]);
    expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/<script[\s>]/i);
    expect(html).not.toMatch(/\s(href|src|action|srcset|poster)="(https?:)?\/\//i);
    const css = await (await app.request(`${BASE}/assets/app.css`)).text();
    expect(css).not.toMatch(/url\(/i);
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toMatch(/https?:\/\//i);
  });

  it('steps and features are hairline-divided sections, not per-item cards; no gradient, glow or shadow', async () => {
    const { app } = withConsole();
    const { html } = await landing(app);
    const root = parseHtml(html);
    const cls = (e: { attrs: Record<string, string | undefined> }) => (e.attrs.class ?? '').split(/\s+/);
    expect(all(root, (e) => cls(e).includes('ui-step'))).toHaveLength(3);
    expect(all(root, (e) => cls(e).includes('ui-feature'))).toHaveLength(6);
    expect(all(root, (e) => cls(e).includes('ui-card'))).toEqual([]);
    // No template leftovers: no announcement pill, no icon tiles in the feature grid, no fake window dots.
    for (const c of ['ui-pill', 'ui-hero-announce', 'ui-feature-icon', 'ui-hero-preview-bar'])
      expect(
        all(root, (e) => cls(e).includes(c)),
        c,
      ).toEqual([]);
    expect(html).not.toMatch(/gradient|glow|shadow/i);
    const css = await (await app.request(`${BASE}/assets/app.css`)).text();
    const rule = (sel: string) =>
      [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter((m) => m[1]!.split(',').some((s) => s.trim() === sel))
        .map((m) => m[2]!)
        .join(';');
    // The closing call to action is an open section with a hairline on top, not a boxed card.
    expect(rule('.landing-cta')).not.toMatch(/border-radius|background|(^|;)\s*border:/);
    expect(rule('.landing-open')).toMatch(/border-top:1px solid var\(--color-line\)/);
  });

  it('every link resolves: page anchors exist, routes answer without an error', async () => {
    for (const { app } of [withConsole(), setup()]) {
      const { html } = await landing(app);
      const root = parseHtml(html);
      const ids = new Set(all(root, (e) => e.attrs.id !== undefined).map((e) => e.attrs.id));
      const hrefs = [
        ...new Set(all(root, (e) => e.tag === 'a' && e.attrs.href !== undefined).map((e) => e.attrs.href!)),
      ];
      expect(hrefs).toEqual(expect.arrayContaining(['#how', '#security', '#audit', '#open-source', '/login']));
      for (const href of hrefs) {
        if (href.startsWith('#')) {
          expect(ids.has(href.slice(1)), href).toBe(true);
          continue;
        }
        expect(href, href).toMatch(/^\/(?!\/)/);
        const res = await app.request(`${BASE}${href.replace(/&amp;/g, '&')}`);
        expect(res.status, href).toBeLessThan(400);
      }
    }
  });

  it('"Start building" leads to a new project after sign-in when the console is mounted', async () => {
    const { html } = await landing(withConsole().app);
    const ctas = all(parseHtml(html), (e) => e.tag === 'a' && textContent(e) === 'Start building');
    expect(ctas.length).toBeGreaterThan(0);
    for (const a of ctas) expect(a.attrs.href).toBe('/login?next=%2Fprojects%2Fnew');
    const plain = await landing(setup().app);
    const plainCtas = all(parseHtml(plain.html), (e) => e.tag === 'a' && textContent(e) === 'Start building');
    for (const a of plainCtas) expect(a.attrs.href).toBe('/login');
  });
});
