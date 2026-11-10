import { describe, expect, it } from 'vitest';
import { TOKENS, UI_CSS, swatchClass, swatchClasses } from '../src/index.ts';

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe('swatch classes for the design system page', () => {
  it('every colour token has exactly one swatch rule in the stylesheet', () => {
    const t = TOKENS.audit;
    const expected = [
      ...t.neutral.map((_, i) => [`neutral-${i + 1}`, `--neutral-${i + 1}`]),
      ...t.chart.categorical.map((_, i) => [`chart-${i + 1}`, `--chart-${i + 1}`]),
      ...t.chart.sequential.map((_, i) => [`seq-${i + 1}`, `--seq-${i + 1}`]),
      ...Object.keys(t.color).map((k) => [`color-${kebab(k)}`, `--color-${kebab(k)}`]),
    ];
    for (const [name, variable] of expected) {
      const rule = `.ui-swatch-${name} { background:var(${variable}); }`;
      expect(UI_CSS.split(rule).length - 1, name).toBe(1);
    }
    expect(swatchClasses().split('\n')).toHaveLength(expected.length);
  });

  it('swatchClass names the shared chip class plus the token class', () => {
    expect(swatchClass('chart', 3)).toBe('ui-swatch-chip ui-swatch-chart-3');
    expect(swatchClass('color', 'neutralBg')).toBe('ui-swatch-chip ui-swatch-color-neutral-bg');
    expect(UI_CSS).toContain('.ui-swatch-chip {');
  });
});
