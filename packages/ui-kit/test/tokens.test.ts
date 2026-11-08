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
      ['onGradient', 'gradientFrom'],
      ['onGradient', 'gradientTo'],
    ])
      expect(TEXT_PAIRS).toContainEqual(pair);
    for (const pair of [
      ['control', 'canvas'],
      ['focus', 'canvas'],
      ['focus', 'sidebar'],
    ])
      expect(NON_TEXT_PAIRS).toContainEqual(pair);
  });

  it('uses a system font stack and exports radius and shadow tokens', () => {
    for (const mode of ['audit', 'dark'] as const) {
      expect(TOKENS[mode].font.body).toMatch(/^ui-sans-serif, system-ui/);
      expect(TOKENS[mode].font.body).not.toMatch(/Poppins|Inter"/);
    }
    const css = tokensCss();
    expect(css).toContain('--radius-lg:');
    expect(css).toContain('--shadow-sm:');
    expect(css).toContain('--shadow-md:');
    expect(css).toContain('--color-canvas:#f7f8fa');
  });

  it('the base stylesheet has visible focus styles and no colour-only status', () => {
    expect(UI_CSS).toMatch(/:focus-visible \{ outline:3px solid var\(--color-focus\)/);
    expect(UI_CSS).toContain('.ui-light .word');
  });
});
