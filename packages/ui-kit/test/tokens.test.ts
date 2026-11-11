import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  AA_NORMAL,
  NON_TEXT_PAIRS,
  TEXT_PAIRS,
  TOKENS,
  UI_CSS,
  contrastFindings,
  contrastRatio,
  tokensCss,
} from '../src/index.ts';

const hex = fc
  .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
  .map(([r, g, b]) => `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`);

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('PBT: is symmetric and between 1 and 21', () => {
    fc.assert(
      fc.property(hex, hex, (a, b) => {
        const r = contrastRatio(a, b);
        expect(r).toBeCloseTo(contrastRatio(b, a), 10);
        expect(r).toBeGreaterThanOrEqual(1);
        expect(r).toBeLessThanOrEqual(21.0000001);
      }),
    );
  });

  it('rejects colours that are not #rrggbb with a plain English message', () => {
    expect(() => contrastRatio('red', '#fff')).toThrow(/six-digit hex/);
  });
});

describe('design tokens', () => {
  it.each(['audit', 'dark'] as const)('%s mode: every text pair reaches WCAG AA (4.5:1)', (mode) => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const r = contrastRatio(TOKENS[mode].color[fg], TOKENS[mode].color[bg]);
      expect(r, `${mode}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(AA_NORMAL);
    }
    for (const [fg, bg] of NON_TEXT_PAIRS) {
      expect(
        contrastRatio(TOKENS[mode].color[fg], TOKENS[mode].color[bg]),
        `${mode}: ${fg} on ${bg}`,
      ).toBeGreaterThanOrEqual(3);
    }
    expect(contrastFindings()).toEqual([]);
  });

  it('reports a pair that fails', () => {
    const weak = structuredClone(TOKENS);
    weak.audit.color.muted = '#aaaaaa';
    expect(contrastFindings(weak)).toContainEqual(
      expect.objectContaining({ mode: 'audit', fg: 'muted', bg: 'bg', required: AA_NORMAL }),
    );
  });

  it('exports CSS custom properties for both modes, audit as the default', () => {
    const css = tokensCss();
    expect(css).toMatch(/:root, \[data-mode="audit"\] \{ color-scheme: light; --color-bg:#ffffff/);
    expect(css).toContain('[data-mode="dark"]');
    expect(css).toContain('--color-on-ok:');
  });

  it('checks the surfaces and tinted status backgrounds of the design system', () => {
    for (const pair of [
      ['ink', 'canvas'],
      ['muted', 'canvas'],
      ['ink', 'sidebar'],
      ['muted', 'sidebar'],
      ['accent', 'accentBg'],
      ['onAccent', 'accent'],
      ['ok', 'okBg'],
      ['warn', 'warnBg'],
      ['bad', 'badBg'],
      ['info', 'infoBg'],
      ['muted', 'neutralBg'],
    ])
      expect(TEXT_PAIRS).toContainEqual(pair);
    for (const pair of [
      ['control', 'canvas'],
      ['focus', 'canvas'],
      ['focus', 'sidebar'],
      ['accent', 'canvas'],
      // The 2px ink edge of the current navigation item, on the item fill and on the sidebar or preview canvas.
      ['ink', 'neutralBg'],
      ['ink', 'sidebar'],
      ['ink', 'canvas'],
    ])
      expect(NON_TEXT_PAIRS).toContainEqual(pair);
  });

  it('has no gradient token anywhere (keys or values) in either mode', () => {
    const keys = (o: unknown): string[] =>
      o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : [];
    for (const mode of ['audit', 'dark'] as const) {
      for (const k of keys(TOKENS[mode])) expect(k, `${mode}.${k}`).not.toMatch(/gradient/i);
      expect(JSON.stringify(TOKENS[mode])).not.toMatch(/gradient/i);
    }
    for (const [fg, bg] of [...TEXT_PAIRS, ...NON_TEXT_PAIRS]) expect(`${fg} ${bg}`).not.toMatch(/gradient/i);
    expect(tokensCss()).not.toMatch(/gradient/i);
  });

  it('has exactly one shadow, for floating overlays, in both modes', () => {
    for (const mode of ['audit', 'dark'] as const) expect(Object.keys(TOKENS[mode].shadow)).toEqual(['overlay']);
    const css = tokensCss();
    expect(css).toContain('--shadow-overlay:');
    expect(css).not.toMatch(/--shadow-(sm|md|lg):/);
  });

  it('uses ink as the accent: black primary buttons in audit mode, white in dark mode', () => {
    expect(TOKENS.audit.color.accent).toBe(TOKENS.audit.color.ink);
    expect(TOKENS.audit.color.onAccent).toBe('#ffffff');
    expect(TOKENS.dark.color.accent).toBe('#ffffff');
    expect(TOKENS.dark.color.onAccent).toBe(TOKENS.dark.color.bg);
  });

  it('uses tight radii: 6px controls, 10px cards, 12px framed previews', () => {
    for (const mode of ['audit', 'dark'] as const) {
      const t = TOKENS[mode];
      expect([t.radiusXs, t.radiusSm, t.radius, t.radiusLg, t.radiusXl]).toEqual(['2px', '4px', '6px', '10px', '12px']);
    }
  });

  it('keeps headings at medium or semibold with negative tracking', () => {
    for (const [name, s] of Object.entries(TOKENS.audit.type).filter(([n]) => n.startsWith('heading-'))) {
      expect(s.weight, name).toBeLessThanOrEqual(600);
      expect(Number.parseFloat(s.tracking), name).toBeLessThanOrEqual(-0.01);
      expect(Number.parseFloat(s.tracking), name).toBeGreaterThanOrEqual(-0.035);
    }
    expect(TOKENS.audit.type['heading-16'].weight).toBe(500);
    expect(TOKENS.audit.type['heading-14'].weight).toBe(500);
  });

  it('uses locally installed fonts only (Inter if present, then the system stack) and exports radius tokens', () => {
    for (const mode of ['audit', 'dark'] as const) {
      expect(TOKENS[mode].font.body).toMatch(/^'Inter', 'Inter Variable', ui-sans-serif, system-ui/);
      expect(TOKENS[mode].font.body).not.toMatch(/Poppins|url\(/);
    }
    const css = tokensCss();
    expect(css).not.toMatch(/@font-face|url\(/);
    expect(css).toContain('--radius-lg:');
    expect(css).toContain('--color-canvas:#fafafa');
  });

  it('the base stylesheet has visible focus styles and no colour-only status', () => {
    expect(UI_CSS).toMatch(/:focus-visible \{ outline:3px solid var\(--color-focus\)/);
    expect(UI_CSS).toContain('.ui-light .word');
  });
});
