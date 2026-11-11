import { describe, expect, it } from 'vitest';
import {
  AA_NORMAL,
  NEUTRAL_STEPS,
  TOKENS,
  TYPE_STYLE_NAMES,
  UI_CSS,
  contrastRatio,
  dataVizFindings,
  parseHex,
  tokensCss,
} from '../src/index.ts';

const MODES = ['audit', 'dark'] as const;
const HEX = /^#[0-9a-f]{6}$/;

/** CIE76 colour difference in CIELAB (D65), enough to tell whether two series look alike. */
function lab(hex: string): [number, number, number] {
  const lin = parseHex(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const [r, g, b] = lin;
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t) / 116 + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const deltaE = (a: string, b: string) => {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};
/** Hue in degrees (HSL). */
function hue(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
/** A grey has no hue, so it is neither red nor green. */
const isGrey = (hex: string) => {
  const [r, g, b] = parseHex(hex);
  return r === g && g === b;
};
const isRedOrGreen = (hex: string) => {
  if (isGrey(hex)) return false;
  const h = hue(hex);
  return h < 20 || h > 340 || (h > 90 && h < 160);
};

describe('dashboard tokens', () => {
  it.each(MODES)('%s mode has a 12-step neutral scale, 8 chart colours and 5 sequential steps', (mode) => {
    const t = TOKENS[mode];
    expect(t.neutral).toHaveLength(12);
    expect(NEUTRAL_STEPS).toHaveLength(12);
    expect(t.chart.categorical).toHaveLength(8);
    expect(t.chart.sequential).toHaveLength(5);
    for (const c of [...t.neutral, ...t.chart.categorical, ...t.chart.sequential]) expect(c).toMatch(HEX);
  });

  it.each(MODES)('%s mode: the neutral scale runs from the page background to the primary text', (mode) => {
    const t = TOKENS[mode];
    expect(t.neutral[0]).toBe(t.color.bg);
    expect(t.neutral[11]).toBe(t.color.ink);
    expect(t.neutral[10]).toBe(t.color.muted);
    for (const fg of [10, 11])
      for (const bg of [0, 1])
        expect(
          contrastRatio(t.neutral[fg]!, t.neutral[bg]!),
          `${mode} step ${fg + 1} on ${bg + 1}`,
        ).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it.each(MODES)('%s mode: every chart colour reaches 3:1 against bg, panel and canvas', (mode) => {
    const t = TOKENS[mode];
    for (const c of t.chart.categorical)
      for (const bg of ['bg', 'panel', 'canvas'] as const)
        expect(contrastRatio(c, t.color[bg]), `${mode} ${c} on ${bg}`).toBeGreaterThanOrEqual(3);
  });

  it('dataVizFindings reports nothing for the shipped palettes', () => {
    expect(dataVizFindings()).toEqual([]);
  });

  it('dataVizFindings reports a broken chart palette and a weak neutral step', () => {
    const broken = structuredClone(TOKENS);
    broken.audit.chart.categorical[2] = '#d4d4d4';
    broken.dark.neutral[10] = '#333333';
    const findings = dataVizFindings(broken);
    expect(findings).toContainEqual(expect.objectContaining({ mode: 'audit', fg: 'chart-3', bg: 'bg', required: 3 }));
    expect(findings).toContainEqual(expect.objectContaining({ mode: 'audit', fg: 'chart-3', bg: 'canvas' }));
    expect(findings).toContainEqual(
      expect.objectContaining({ mode: 'dark', fg: 'neutral-11', bg: 'neutral-1', required: AA_NORMAL }),
    );
    for (const f of findings) expect(f.ratio).toBeLessThan(f.required);
  });

  it.each(MODES)('%s mode: neighbouring series look clearly different', (mode) => {
    const p = TOKENS[mode].chart.categorical;
    for (let i = 1; i < p.length; i++)
      expect(deltaE(p[i - 1]!, p[i]!), `${mode} series ${i} and ${i + 1}`).toBeGreaterThanOrEqual(20);
  });

  it.each(MODES)('%s mode: series 1 and 2 are neither red/green nor a status colour', (mode) => {
    const t = TOKENS[mode];
    const status = [t.color.ok, t.color.warn, t.color.bad, t.color.info];
    for (const c of t.chart.categorical.slice(0, 2)) {
      expect(isRedOrGreen(c), c).toBe(false);
      expect(status).not.toContain(c);
    }
  });

  it.each(MODES)('%s mode: the sequential palette is ordered by lightness for its mode', (mode) => {
    const l = TOKENS[mode].chart.sequential.map((c) => lab(c)[0]);
    for (let i = 1; i < l.length; i++) {
      if (mode === 'audit') expect(l[i]!).toBeLessThan(l[i - 1]!);
      else expect(l[i]!).toBeGreaterThan(l[i - 1]!);
    }
  });

  it('defines Geist-style text styles with size, line height, weight and letter spacing', () => {
    for (const name of [
      'heading-32',
      'heading-24',
      'heading-20',
      'heading-16',
      'label-14',
      'label-13',
      'label-12',
      'copy-14',
      'copy-13',
      'mono-13',
    ])
      expect(TYPE_STYLE_NAMES).toContain(name);
    for (const mode of MODES)
      for (const name of TYPE_STYLE_NAMES) {
        const s = TOKENS[mode].type[name];
        expect(s.size).toMatch(/rem$/);
        expect(s.lineHeight).toMatch(/rem$/);
        expect(s.weight).toBeGreaterThanOrEqual(400);
        expect(s.tracking).toMatch(/em$|^0$/);
      }
  });

  it('emits the new tokens as CSS custom properties without moving the existing ones', () => {
    const css = tokensCss();
    expect(css).toMatch(/:root, \[data-mode="audit"\] \{ color-scheme: light; --color-bg:#ffffff/);
    for (const v of ['--neutral-1:', '--neutral-12:', '--chart-1:', '--chart-8:', '--seq-1:', '--seq-5:'])
      expect(css).toContain(v);
    for (const v of ['size', 'line', 'weight', 'tracking']) expect(css).toContain(`--type-heading-32-${v}:`);
    expect(css).toContain('--type-mono-13-size:');
    expect(UI_CSS).toContain('.ui-text-heading-32');
  });

  it.each(MODES)('%s mode: surfaces and every neutral step are pure greys (equal R, G and B, no tint)', (mode) => {
    const t = TOKENS[mode];
    const keys = [
      'bg',
      'panel',
      'canvas',
      'sidebar',
      'line',
      'control',
      'neutralBg',
      'accentBg',
      'untrustedBg',
    ] as const;
    const surfaces = keys.map((k) => [k, t.color[k]] as const);
    const steps = t.neutral.map((v, i) => [`neutral-${i + 1}`, v] as const);
    for (const [name, hex] of [...surfaces, ...steps]) expect(isGrey(hex), `${mode} ${name} ${hex}`).toBe(true);
  });

  it.each(MODES)('%s mode: the sequential ramp is pure grey and series 1 is the ink colour', (mode) => {
    const t = TOKENS[mode];
    for (const hex of t.chart.sequential) expect(isGrey(hex), `${mode} ${hex}`).toBe(true);
    expect(t.chart.categorical[0]).toBe(t.color.ink);
    for (const hex of t.chart.categorical.slice(1, 7)) expect(isGrey(hex), `${mode} ${hex}`).toBe(false);
  });

  it('uses the flat monochrome audit palette (no slate tint, ink accent)', () => {
    expect(TOKENS.audit.color).toMatchObject({
      bg: '#ffffff',
      panel: '#fafafa',
      canvas: '#fafafa',
      ink: '#0a0a0a',
      muted: '#666666',
      line: '#ebebeb',
      accent: '#0a0a0a',
      onAccent: '#ffffff',
    });
  });
});
