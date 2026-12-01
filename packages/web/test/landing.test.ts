import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { all, checkHtml, parseHtml, textContent, type HtmlNode } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { BASE, login, setup } from './helpers.ts';

const withConsole = () => setup({ console: { root: mkdtempSync(join(tmpdir(), 'landing-')) } });

async function landing(app: ReturnType<typeof setup>['app']) {
  const res = await app.request(`${BASE}/`);
  return { status: res.status, type: res.headers.get('content-type') ?? '', html: await res.text(), res };
}

const cls = (e: HtmlNode) => (e.attrs.class ?? '').split(/\s+/);
const byClass = (root: HtmlNode, c: string) => all(root, (e) => cls(e).includes(c));

describe('public landing page at /', () => {
  it('anonymous visitors get the dark landing page, signed-in people keep their redirect', async () => {
    const { app } = withConsole();
    const page = await landing(app);
    expect(page.status).toBe(200);
    expect(page.type).toContain('text/html');
    expect(page.res.headers.get('content-security-policy')).toContain("img-src 'self'");
    expect(page.res.headers.get('cache-control')).toBe('no-store');
    const root = parseHtml(page.html);
    expect(all(root, (e) => e.tag === 'html')[0]!.attrs['data-mode']).toBe('dark');
    const h1 = all(root, (e) => e.tag === 'h1');
    expect(h1.map(textContent)).toEqual(['Any legacy interface. One command. Every call on the record.']);
    expect(page.html).toContain('Works with SAP systems; not affiliated with SAP SE');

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
    expect(html).not.toMatch(/\s(href|src|action|poster)="(https?:)?\/\//i);
    expect(html).not.toMatch(/srcset="[^"]*(https?:)?\/\//i);
    const css = await (await app.request(`${BASE}/assets/app.css`)).text();
    expect(css).not.toMatch(/url\(/i);
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toMatch(/https?:\/\//i);
  });

  it('shows four same-origin photos with alt text, fixed size and lazy loading below the hero', async () => {
    const { app } = withConsole();
    const root = parseHtml((await landing(app)).html);
    const imgs = all(root, (e) => e.tag === 'img');
    expect(imgs.map((i) => i.attrs.src!.replace(/\?v=[0-9a-f]+$/, ''))).toEqual([
      '/assets/images/hero-1600.jpg',
      '/assets/images/vault-1200.jpg',
      '/assets/images/archive-1200.jpg',
      '/assets/images/review-1200.jpg',
    ]);
    for (const [i, img] of imgs.entries()) {
      expect(img.attrs.alt!.length, img.attrs.src).toBeGreaterThan(20);
      expect(Number(img.attrs.width)).toBeGreaterThan(0);
      expect(Number(img.attrs.height)).toBeGreaterThan(0);
      expect(img.attrs.sizes).toBeTruthy();
      const candidates = img.attrs.srcset!.split(',').map((c) => c.trim().split(' '));
      expect(candidates).toHaveLength(2);
      for (const [url, w] of candidates) {
        expect(url).toMatch(/^\/assets\/images\/[a-z]+-\d+\.jpg\?v=[0-9a-f]{10}$/);
        expect(w).toMatch(/^\d+w$/);
        expect((await app.request(`${BASE}${url}`)).status).toBe(200);
      }
      // The hero is the first thing on screen and loads at once; the rest waits until it is scrolled to.
      expect(img.attrs.loading).toBe(i === 0 ? undefined : 'lazy');
    }
  });

  it('is calm and flat: no cards, no product preview, no icons, no gradient, glow, blur or shadow', async () => {
    const { app } = withConsole();
    const { html } = await landing(app);
    const root = parseHtml(html);
    expect(byClass(root, 'ui-card')).toEqual([]);
    for (const c of ['landing-preview', 'ui-pill', 'ui-feature-icon', 'ui-sitenav', 'ui-hero'])
      expect(byClass(root, c), c).toEqual([]);
    expect(all(root, (e) => e.tag === 'svg')).toEqual([]);
    expect(html).not.toMatch(/gradient|glow|shadow|blur/i);
    // Three photo-led sections (Gatekeeper, Audit log, PII Guard) and three numbered steps.
    expect(byClass(root, 'public-feature').map((s) => s.attrs.id)).toEqual(['gatekeeper', 'audit', 'privacy']);
    const steps = byClass(root, 'public-step');
    expect(steps.map((s) => textContent(byClass(s, 'public-step-number')[0]!))).toEqual(['01', '02', '03']);
  });

  it('keeps each section to a few words', async () => {
    const root = parseHtml((await landing(withConsole().app)).html);
    for (const s of all(root, (e) => e.tag === 'section')) {
      const words = textContent(s).split(/\s+/).filter(Boolean).length;
      expect(words, s.attrs.id ?? s.attrs['aria-labelledby']).toBeLessThanOrEqual(90);
    }
  });

  it('every link resolves: page anchors exist, routes answer without an error', async () => {
    for (const { app } of [withConsole(), setup()]) {
      const { html } = await landing(app);
      const root = parseHtml(html);
      const ids = new Set(all(root, (e) => e.attrs.id !== undefined).map((e) => e.attrs.id));
      const hrefs = [
        ...new Set(all(root, (e) => e.tag === 'a' && e.attrs.href !== undefined).map((e) => e.attrs.href!)),
      ];
      expect(hrefs).toEqual(expect.arrayContaining(['#how', '#apps', '/login', '/design-system']));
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

  it('hero offers "Sign in" and "Build your own app"; "Start building" opens a new project after sign-in', async () => {
    const { html } = await landing(withConsole().app);
    const root = parseHtml(html);
    const hero = byClass(root, 'public-hero')[0]!;
    expect(all(hero, (e) => e.tag === 'a').map((a) => [textContent(a), a.attrs.href])).toEqual([
      ['Sign in', '/login'],
      ['Build your own app', '#apps'],
    ]);
    const ctas = all(root, (e) => e.tag === 'a' && textContent(e) === 'Start building');
    expect(ctas.length).toBe(1);
    expect(ctas[0]!.attrs.href).toBe('/login?next=%2Fprojects%2Fnew');
    const plain = await landing(setup().app);
    const plainCtas = all(parseHtml(plain.html), (e) => e.tag === 'a' && textContent(e) === 'Start building');
    for (const a of plainCtas) expect(a.attrs.href).toBe('/login');
  });
});
