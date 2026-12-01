import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { contrastRatio, AA_NORMAL } from '@legacy-bridge/ui-kit';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { APP_CSS } from '../src/server/assets.ts';
import { IMAGE_CACHE_CONTROL, imageUrl, publicImage } from '../src/server/images.ts';
import { ON_SCRIM, ON_SCRIM_SOFT, PUBLIC_CSS, SCRIM, underScrim } from '../src/server/public-style.ts';
import { BASE, setup } from './helpers.ts';

const ASSETS = new URL('../assets/homepage/', import.meta.url);
const CSS = APP_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
/** Joined bodies of every rule whose selector list contains exactly `sel` (also inside media queries). */
const rule = (sel: string) =>
  [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.split(',').some((s) => s.trim() === sel))
    .map((m) => m[2]!)
    .join(';');

describe('photo route /assets/images/:name', () => {
  it('serves every photo as a JPEG with a long cache, the CSP and nosniff', async () => {
    const { app } = setup();
    for (const name of readdirSync(ASSETS)) {
      const res = await app.request(`${BASE}/assets/images/${name}?v=${publicImage(name)!.version}`);
      expect(res.status, name).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/jpeg');
      expect(res.headers.get('cache-control')).toBe(IMAGE_CACHE_CONTROL);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-security-policy')).toContain("img-src 'self'");
      const body = Buffer.from(await res.arrayBuffer());
      expect(body.equals(readFileSync(new URL(name, ASSETS))), name).toBe(true);
      // JPEG start-of-image marker: the folder holds only optimised JPEGs, no PNG originals.
      expect(body.subarray(0, 2).toString('hex')).toBe('ffd8');
    }
  });

  it('versions each URL with the content hash of the file', () => {
    const bytes = readFileSync(new URL('hero-1600.jpg', ASSETS));
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    expect(imageUrl('hero-1600.jpg')).toBe(`/assets/images/hero-1600.jpg?v=${hash}`);
  });

  it('only the folder holds optimised JPEGs, each below 250 KB', () => {
    for (const name of readdirSync(ASSETS)) {
      expect(name).toMatch(/^[a-z]+-\d+\.jpg$/);
      expect(readFileSync(new URL(name, ASSETS)).length, name).toBeLessThan(250_000);
    }
  });

  it('answers 404 with no-store for unknown names and traversal attempts, never another file', async () => {
    const { app } = setup();
    for (const path of [
      'nope.jpg',
      'hero.png',
      '..%2F..%2Fpackage.json',
      '..%2Fsrc%2Fserver%2Fapp.tsx',
      '%2E%2E%2Fassets.ts',
      'hero-1600.jpg%00.txt',
      'constructor',
      '__proto__',
      'hasOwnProperty',
    ]) {
      const res = await app.request(`${BASE}/assets/images/${path}`);
      expect(res.status, path).toBe(404);
      expect(res.headers.get('cache-control'), path).toBe('no-store');
      expect(res.headers.get('content-type'), path).not.toBe('image/jpeg');
    }
    expect((await app.request(`${BASE}/assets/images/../../package.json`)).status).toBe(404);
    expect((await app.request(`${BASE}/assets/images/`)).status).toBe(404);
  });

  it('pages keep no-store; only the photos are cached', async () => {
    const { app } = setup();
    for (const path of ['/', '/login', '/assets/app.css'])
      expect((await app.request(`${BASE}${path}`)).headers.get('cache-control'), path).toBe('no-store');
  });

  it('publicImage accepts exact names only (property-based)', () => {
    fc.assert(
      fc.property(fc.string(), (name) => {
        const img = publicImage(name);
        if (img) expect(readdirSync(ASSETS)).toContain(name);
      }),
    );
  });
});

describe('text over photos', () => {
  const hexColour = fc
    .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
    .map((c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`);

  it('keeps at least 4.5:1 over any photo pixel under the scrim, also pure white (property-based)', () => {
    fc.assert(
      fc.property(hexColour, (pixel) => {
        for (const text of [ON_SCRIM, ON_SCRIM_SOFT])
          expect(contrastRatio(text, underScrim(pixel))).toBeGreaterThanOrEqual(AA_NORMAL);
      }),
      { numRuns: 2000 },
    );
    // The worst case is a white pixel; print it so a change of the scrim shows its margin.
    expect(underScrim('#ffffff')).toBe('#666666');
    expect(contrastRatio(ON_SCRIM_SOFT, underScrim('#ffffff'))).toBeGreaterThan(4.5);
  });

  it('a lighter scrim would fail: the test can detect a too thin scrim', () => {
    expect(contrastRatio(ON_SCRIM_SOFT, underScrim('#ffffff', { ...SCRIM, alpha: 0.4 }))).toBeLessThan(AA_NORMAL);
  });

  it('the scrim in the stylesheet is the tested flat colour, laid over every photo', () => {
    expect(CSS).toContain(`--public-scrim:rgba(0, 0, 0, ${SCRIM.alpha})`);
    expect(CSS).toContain(`--public-on-scrim:${ON_SCRIM}`);
    expect(CSS).toContain(`--public-on-scrim-soft:${ON_SCRIM_SOFT}`);
    expect(rule('.public-photo::after')).toMatch(/inset:0/);
    expect(rule('.public-photo::after')).toMatch(/background:var\(--public-scrim\)/);
    // The public styles and the sign-in rules have no gradient, blur or shadow (the console's own sticky bar is not here).
    expect(PUBLIC_CSS).not.toMatch(/gradient\(|blur\(|drop-shadow\(|shadow\s*:/i);
    for (const [, sel, body] of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (/\.auth/.test(sel!)) expect(body, sel).not.toMatch(/gradient\(|blur\(|shadow\s*:|filter\s*:/i);
  });

  it('every text on a photo uses a scrim colour, never the muted token', () => {
    for (const sel of [
      '.public-hero',
      '.public-hero-title',
      '.public-hero-text',
      '.public-brand',
      '.public-nav-links a',
      '.auth-side',
      '.auth-promise',
      '.auth-lead',
      '.auth-roles dt',
      '.auth-roles dd',
    ]) {
      const colours = [...rule(sel).matchAll(/(?:^|;|\s)color:([^;]+)/g)].map((m) => m[1]!.trim());
      expect(colours.length, sel).toBeGreaterThan(0);
      for (const c of colours) expect(c, sel).toMatch(/^var\(--public-on-scrim(-soft)?\)$/);
    }
    expect(rule('.public-hero .ui-button-outline')).toMatch(/color:var\(--public-on-scrim\)/);
  });
});
