import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FONT_SIZE_NAMES,
  FONT_SIZE_USE,
  TOKENS,
  UI_CSS,
  WEIGHT,
  WEIGHT_USE,
  all,
  checkHtml,
  contrastRatio,
  parseHtml,
  textContent,
} from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { designSystemQuery } from '../src/server/design-system.tsx';
import { BASE, login, recordingTarget, requestApproval, setup } from './helpers.ts';

const withConsole = () => setup({ console: { root: mkdtempSync(join(tmpdir(), 'design-system-')) } });

async function get(app: ReturnType<typeof setup>['app'], query = '', cookie?: string) {
  const res = await app.request(`${BASE}/design-system${query}`, cookie ? { headers: { cookie } } : {});
  return { status: res.status, html: await res.text(), res };
}

const htmlMode = (html: string) => all(parseHtml(html), (e) => e.tag === 'html')[0]!.attrs['data-mode'];
const currentSegments = (html: string) =>
  all(parseHtml(html), (e) => e.tag === 'a' && e.attrs['aria-current'] === 'page').map(textContent);

describe('public design system page at /design-system', () => {
  it('answers 200 without sign-in in the plain approval server and the console variant', async () => {
    for (const { app } of [setup(), withConsole()]) {
      const page = await get(app);
      expect(page.status).toBe(200);
      expect(page.res.headers.get('content-type')).toContain('text/html');
      expect(page.res.headers.get('content-security-policy')).toContain("style-src 'self'");
      const h1 = all(parseHtml(page.html), (e) => e.tag === 'h1').map(textContent);
      expect(h1).toEqual(['Design system']);
    }
  });

  it('passes the a11y checker and has no inline style, no inline script and no remote resource', async () => {
    const { app } = setup();
    for (const q of ['', '?mode=dark', '?range=24h', '?range=7d&mode=dark', '?range=all', '?category=write']) {
      const { html, status } = await get(app, q);
      expect(status, q).toBe(200);
      expect(checkHtml(html), q).toEqual([]);
      expect(html, q).not.toMatch(/<[a-z][^>]*\sstyle=/i);
      expect(html, q).not.toMatch(/<style[\s>]/i);
      expect(html, q).not.toMatch(/<script[\s>]/i);
      expect(html, q).not.toMatch(/\s(href|src|action|srcset|poster)="(https?:)?\/\//i);
    }
  });

  it('validates mode, range and category against their allowed lists', async () => {
    const { app } = setup();
    expect(htmlMode((await get(app)).html)).toBe('audit');
    expect(htmlMode((await get(app, '?mode=dark')).html)).toBe('dark');
    const bad = await get(app, `?mode=${encodeURIComponent('dark"><x')}&range=forever&category=secret`);
    expect(bad.status).toBe(200);
    expect(htmlMode(bad.html)).toBe('audit');
    expect(bad.html).not.toContain('"><x');
    expect(bad.html).not.toContain('forever');
    expect(bad.html).not.toContain('secret');
    expect(currentSegments(bad.html)).toEqual(expect.arrayContaining(['30d', 'Light']));

    expect(designSystemQuery({})).toEqual({ mode: 'audit', range: '30d', category: 'all' });
    expect(designSystemQuery({ mode: 'dark', range: '24h', category: 'critical' })).toEqual({
      mode: 'dark',
      range: '24h',
      category: 'critical',
    });
    expect(designSystemQuery({ mode: 'DARK', range: '1y', category: 'toString' })).toEqual({
      mode: 'audit',
      range: '30d',
      category: 'all',
    });
  });

  it('the range and mode switches keep each other and change the example data', async () => {
    const { app } = setup();
    const week = await get(app, '?range=7d&mode=dark');
    expect(currentSegments(week.html)).toEqual(expect.arrayContaining(['7d', 'Dark']));
    const hrefs = all(parseHtml(week.html), (e) => e.tag === 'a').map((e) => e.attrs.href ?? '');
    expect(hrefs).toContain('/design-system?range=24h&mode=dark#dashboard');
    expect(hrefs).toContain('/design-system?range=7d');
    const day = await get(app, '?range=24h');
    expect(day.html).not.toEqual((await get(app, '?range=all')).html);
  });

  it('shows invented data only, with placeholders instead of personal values', async () => {
    const { app } = setup();
    const { html } = await get(app);
    expect(html).toContain('[[IBAN_20c2]]');
    expect(html).toMatch(/invented example data/i);
    expect(html).not.toMatch(/\bDE\d{20}\b/);
    for (const label of ['Tool calls', 'Approvals waiting', 'Blocked calls', 'Audit chain status'])
      expect(html).toContain(label);
  });

  it('shows no IP address and no app vocabulary in the example data (core package, ARCH-01)', async () => {
    const { app } = setup();
    for (const q of ['', '?range=24h', '?category=read']) {
      const { html } = await get(app, q);
      expect(html, q).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
      expect(html, q).not.toMatch(/procurement|payroll|inforecord|parcel|payee|SAP mock|employee/i);
    }
  });

  it('each facet count is the number of activity events the facet shows', async () => {
    const { app } = setup();
    const counts = (html: string) => {
      const facet = all(
        parseHtml(html),
        (e) => e.tag === 'nav' && e.attrs['aria-label'] === 'Filter by Classification',
      );
      return all(facet[0]!, (e) => e.tag === 'a').map((a) => ({
        href: a.attrs.href ?? '',
        count: Number(textContent(all(a, (e) => (e.attrs.class ?? '').includes('ui-facet-count'))[0]!).split(' ')[0]),
      }));
    };
    const events = (html: string) =>
      all(parseHtml(html), (e) => e.tag === 'li' && (e.attrs.class ?? '').split(' ').includes('ui-activity-item'))
        .length;
    const options = counts((await get(app)).html);
    expect(options).toHaveLength(4);
    for (const o of options) {
      const shown = events((await get(app, o.href.replace('/design-system', '').replace('#activity', ''))).html);
      expect(shown, o.href).toBe(o.count);
    }
  });

  it('reads no session: a signed-in person sees the same page as a visitor', async () => {
    const { app, env } = setup();
    // A pending approval exists, yet the page shows no approval count, no user and no CSRF token.
    await requestApproval(env, recordingTarget().target, { message: 'hello' });
    const bob = await login(app, 'bob');
    const visitor = await get(app);
    const signed = await get(app, '', bob.cookie);
    expect(signed.status).toBe(200);
    expect(signed.html).toEqual(visitor.html);
    expect(signed.html).not.toContain(bob.csrf);
    expect(signed.html).not.toContain('ui-nav-badge');
  });

  it('prints the measured contrast of every chart colour in the current mode', async () => {
    const { app } = setup();
    for (const mode of ['audit', 'dark'] as const) {
      const { html } = await get(app, mode === 'dark' ? '?mode=dark' : '');
      const t = TOKENS[mode];
      for (let i = 0; i < 8; i++) {
        expect(html).toContain(`ui-swatch-chart-${i + 1}`);
        const lowest = Math.min(
          ...(['bg', 'panel', 'canvas'] as const).map((s) => contrastRatio(t.chart.categorical[i]!, t.color[s])),
        );
        expect(html, `${mode} chart-${i + 1}`).toContain(`${lowest.toFixed(2)}:1`);
      }
      for (let i = 1; i <= 12; i++) expect(html).toContain(`ui-swatch-neutral-${i}`);
    }
  });

  it('shows the font-size, weight, radius, motion and layer tokens in both modes, with generated classes', async () => {
    const { app } = setup();
    for (const mode of ['audit', 'dark'] as const) {
      const { html } = await get(app, mode === 'dark' ? '?mode=dark' : '');
      const t = TOKENS[mode];
      const text = textContent(parseHtml(html));
      for (const n of FONT_SIZE_NAMES) {
        expect(html, `${mode} font-size ${n}`).toContain(`ui-font-size-sample-${n}`);
        expect(text).toContain(`font-size-${n} · ${t.fontSize[n]}`);
        expect(text, `${mode} font-size ${n} note`).toContain(FONT_SIZE_USE[n]);
      }
      expect(text).toContain('pixel values assume the default 16px root size');
      for (const [n, v] of Object.entries(t.weight)) {
        expect(html, `${mode} weight ${n}`).toContain(`ui-weight-sample-${n}`);
        expect(text).toContain(`weight-${n} · ${v}`);
        expect(text, `${mode} weight ${n} note`).toContain(WEIGHT_USE[n as keyof typeof WEIGHT_USE]);
      }
      for (const [cls, label, value] of [
        ['ui-radius-sample-xs', 'radius-xs', t.radiusXs],
        ['ui-radius-sample-sm', 'radius-sm', t.radiusSm],
        ['ui-radius-sample', 'radius', t.radius],
        ['ui-radius-sample-lg', 'radius-lg', t.radiusLg],
        ['ui-radius-sample-xl', 'radius-xl', t.radiusXl],
        ['ui-radius-sample-full', 'radius-full', t.radiusFull],
      ] as const) {
        expect(html, `${mode} ${cls}`).toMatch(new RegExp(`class="ui-shape-sample ${cls}"`));
        expect(text).toContain(`${label} ${value}`);
      }
      for (const [n, v] of Object.entries(t.motion))
        expect(text, `${mode} motion ${n}`).toContain(`motion-${n} · ${v}`);
      for (const [n, v] of Object.entries(t.layer)) expect(text, `${mode} layer ${n}`).toContain(`layer-${n} · ${v}`);
    }
    for (const n of FONT_SIZE_NAMES)
      expect(UI_CSS).toContain(`.ui-font-size-sample-${n} { font-size:var(--font-size-${n}); }`);
    for (const n of Object.keys(WEIGHT))
      expect(UI_CSS).toContain(`.ui-weight-sample-${n} { font-weight:var(--weight-${n}); }`);
    for (const n of ['xs', 'sm', 'xl', 'full']) expect(UI_CSS).toContain(`.ui-radius-sample-${n} {`);
  });

  it('explains itself with a principles card near the top', async () => {
    const { app } = setup();
    for (const q of ['', '?mode=dark']) {
      const root = parseHtml((await get(app, q)).html);
      const card = all(root, (e) => e.attrs.id === 'principles')[0];
      expect(card, q).toBeDefined();
      const items = all(card!, (e) => e.tag === 'li').map(textContent);
      expect(items.length).toBeGreaterThanOrEqual(4);
      expect(items.length).toBeLessThanOrEqual(5);
      const joined = items.join(' ').toLowerCase();
      for (const phrase of ['data and status', 'word', 'monochrome', 'one accent', 'tabular'])
        expect(joined, phrase).toContain(phrase);
      // The principles come before the example dashboard.
      const ids = all(root, (e) => e.attrs.id !== undefined).map((e) => e.attrs.id);
      expect(ids.indexOf('principles')).toBeLessThan(ids.indexOf('dashboard'));
    }
  });

  it('lists every foundations block and component specimen in an "On this page" nav that resolves', async () => {
    const { app } = setup();
    for (const q of ['', '?mode=dark', '?range=24h&mode=dark']) {
      const root = parseHtml((await get(app, q)).html);
      const ids = new Set(all(root, (e) => e.attrs.id !== undefined).map((e) => e.attrs.id!));
      const toc = (label: string) => {
        const nav = all(root, (e) => e.tag === 'nav' && e.attrs['aria-label'] === label)[0];
        expect(nav, `${q} ${label}`).toBeDefined();
        return all(nav!, (e) => e.tag === 'a').map((a) => a.attrs.href ?? '');
      };
      const foundations = toc('Foundations on this page');
      const components = toc('Components on this page');
      for (const href of [...foundations, ...components]) {
        expect(href, q).toMatch(/^#[a-z0-9-]+$/);
        expect(ids.has(href.slice(1)), `${q} ${href}`).toBe(true);
      }
      for (const id of ['foundation-font-sizes', 'foundation-weights', 'foundation-radius', 'foundation-motion'])
        expect(foundations).toContain(`#${id}`);
      expect(foundations).toContain('#foundation-layers');
      // Every component specimen has an id and is listed.
      const specimens = [...ids].filter((id) => id.startsWith('component-'));
      expect(specimens.length).toBeGreaterThanOrEqual(10);
      expect(components.map((h) => h.slice(1)).sort()).toEqual(specimens.sort());
      expect(components).toContain('#component-button');
      expect(components).toContain('#component-badge-and-statusbadge');
    }
  });

  it('the landing page links to it with the label "Design system"', async () => {
    const res = await setup().app.request(`${BASE}/`);
    const links = all(parseHtml(await res.text()), (e) => e.tag === 'a' && e.attrs.href === '/design-system');
    expect(links.map(textContent)).toContain('Design system');
  });
});
