import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DISPLAY_FONT_SIZES,
  DISPLAY_SELECTORS,
  TOKENS,
  UI_CSS,
  cssTokenFindings,
  definedVariables,
  tokenVariables,
  tokensCss,
  type ColorTokens,
  type Tokens,
} from '../src/index.ts';

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const findings = (pattern: RegExp) => cssTokenFindings(UI_CSS).filter((f) => pattern.test(f));

describe('UI_CSS is driven by tokens', () => {
  it('defines every var() it references (tokens or local custom properties such as --series)', () => {
    expect(findings(/never defined/)).toEqual([]);
    expect(definedVariables(UI_CSS).has('--series')).toBe(true);
  });

  it('has no font-weight 650 and only token weights', () => {
    expect(UI_CSS).not.toMatch(/font-weight:\s*650/);
    expect(findings(/literal weight/)).toEqual([]);
  });

  it('has no literal font size in rem outside the display sizes of the landing hero', () => {
    expect([...DISPLAY_FONT_SIZES].sort()).toEqual(['2.25rem', '2.5rem', '3.5rem', '4.5rem']);
    expect(findings(/literal font size/)).toEqual([]);
  });

  it('has no transition or animation duration literal', () => {
    expect(findings(/literal duration/)).toEqual([]);
  });

  it('has no z-index literal', () => {
    expect(findings(/literal z-index/)).toEqual([]);
  });

  it('uses radius tokens (0 and 50% allowed for circles)', () => {
    expect(findings(/literal radius/)).toEqual([]);
  });

  it('is clean overall', () => {
    expect(cssTokenFindings(UI_CSS)).toEqual([]);
  });
});

describe('cssTokenFindings', () => {
  it('reports each kind of literal and an undefined variable in plain English', () => {
    const css =
      '.a { color:var(--color-inkk); font-weight:650; font-size:.9375rem; z-index:30; ' +
      'transition:color .15s ease; border-radius:999px; }';
    const out = cssTokenFindings(css);
    expect(out).toHaveLength(7);
    expect(out.join('\n')).toMatch(/var\(--color-inkk\) is used but never defined/);
    expect(out.join('\n')).toMatch(/outside @media \(prefers-reduced-motion: no-preference\)/);
    for (const word of ['weight', 'font size', 'z-index', 'duration', 'radius'])
      expect(out.join('\n')).toContain(`literal ${word}`);
  });

  it('accepts tokens, display sizes, em sizes, 0 and 50%', () => {
    const css =
      '.ui-hero-title { --local:1px; width:var(--local); font-weight:var(--weight-bold); font-size:4.5rem; ' +
      'z-index:var(--layer-sticky); border-radius:50%; } .b { border-radius:0; font-size:.875em; } ' +
      '@media (prefers-reduced-motion: no-preference) { .a { transition:color var(--motion-fast) var(--motion-easing); } ' +
      '.b { animation-delay:calc(var(--motion-stagger) * 2); } }';
    expect(cssTokenFindings(css)).toEqual([]);
  });

  it('checks sizes and weights inside the font shorthand', () => {
    const out = cssTokenFindings('.a { font:600 .9rem/1.4 var(--font-body); } .b { font:bold 1rem sans-serif; }');
    expect(out.filter((f) => /literal weight/.test(f))).toHaveLength(2);
    expect(out.filter((f) => /literal font size/.test(f))).toHaveLength(2);
    expect(cssTokenFindings('.a { font:inherit; } .b { font:var(--font-size)/1.5 var(--font-body); }')).toEqual([]);
  });

  it('allows display sizes only on the display selectors', () => {
    expect(DISPLAY_SELECTORS).toEqual([
      '.ui-hero-title',
      '.ui-section-title',
      '.public-hero-title',
      '.public-statement',
      '.public-title',
    ]);
    expect(cssTokenFindings('@media (min-width: 64rem) { .ui-hero-title { font-size:4.5rem; } }')).toEqual([]);
    expect(cssTokenFindings('.public-statement { font-size:2.25rem; }')).toEqual([]);
    expect(cssTokenFindings('.ui-card-title { font-size:2.5rem; }')).toEqual([
      '".ui-card-title" uses the display size 2.5rem. Display sizes are only for .ui-hero-title, .ui-section-title, ' +
        '.public-hero-title, .public-statement, .public-title; use a var(--font-size-*) token.',
    ]);
    // A public class that is not a headline gets no display size either.
    expect(cssTokenFindings('.public-text { font-size:2.5rem; }')).toHaveLength(1);
  });

  it('allows motion only inside prefers-reduced-motion: no-preference', () => {
    const inside =
      '@media (prefers-reduced-motion: no-preference) { .a { transition:color var(--motion-fast) var(--motion-easing); } }';
    expect(cssTokenFindings(inside)).toEqual([]);
    expect(cssTokenFindings('.a { transition:none; animation:none; }')).toEqual([]);
    const outside = cssTokenFindings(
      '.a { transition:opacity var(--motion-slow) var(--motion-easing); } ' +
        '@media (prefers-reduced-motion: reduce) { .a { transition:none; } }',
    );
    expect(outside).toHaveLength(1);
    expect(outside[0]).toMatch(/outside @media \(prefers-reduced-motion: no-preference\)/);
  });

  it('ignores comments', () => {
    expect(cssTokenFindings('/* font-weight:650; z-index:9 */ .a { margin:0; }')).toEqual([]);
  });
});

describe('cssTokenFindings: flat surfaces, no gradients', () => {
  const GRADIENT = /Gradients are not part of the design system\. Use a flat colour token\./;
  const SHADOW = /is a decorative shadow/;

  it.each([
    '.a { background-image:linear-gradient(180deg, #fff, #000); }',
    '.a { background:radial-gradient(60% 45% at 50% 0%, var(--color-accent-bg), transparent 72%); }',
    '.a { background:conic-gradient(red, blue); }',
    '.a { background:repeating-linear-gradient(45deg, red 0 2px, blue 2px 4px); }',
    '.a { background-image:repeating-radial-gradient(circle, red, blue 10%); }',
    '.a { --glow:linear-gradient(red, blue); }',
    '.a { mask-image:LINEAR-GRADIENT(black, transparent); }',
  ])('reports a gradient in %s', (css) => {
    const out = cssTokenFindings(css);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(GRADIENT);
  });

  it('reports gradient text (background-clip:text and -webkit-text-fill-color)', () => {
    const out = cssTokenFindings(
      '.a { -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent; }',
    );
    expect(out).toHaveLength(3);
    for (const f of out) expect(f).toMatch(GRADIENT);
    expect(cssTokenFindings('.a { background-clip:padding-box; }')).toEqual([]);
  });

  it.each([
    '.a { box-shadow:0 1px 2px rgba(0,0,0,.1); }',
    '.a { box-shadow:0 12px 32px -12px var(--color-ink); }',
    '.a { box-shadow:0 0 0 1px var(--color-line); }',
    '.a { box-shadow:var(--shadow-overlay), 0 1px 2px rgba(0,0,0,.1); }',
    '.a { box-shadow:inset 0 1px 2px rgba(0,0,0,.2); }',
    '.a { box-shadow:0 0 24px var(--color-focus); }',
    '.a { text-shadow:0 0 8px var(--color-accent); }',
    '.a { filter:drop-shadow(0 4px 8px rgba(0,0,0,.2)); }',
    '.a { box-shadow:inset 0 0 0 40px var(--color-accent); }',
    '.a { box-shadow:inset 0 0 12px var(--color-accent); }',
    '.a { box-shadow:inset 0 0 0 .5rem var(--color-ok); }',
    '.a { filter:blur(24px); }',
    '.a { filter:saturate(1.2) blur(40px); }',
  ])('reports a decorative shadow in %s', (css) => {
    const out = cssTokenFindings(css);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(SHADOW);
  });

  it('allows none, the overlay shadow, inset hairlines and a focus ring from --color-focus', () => {
    const css =
      '.a { box-shadow:none; } .b { box-shadow:var(--shadow-overlay); } ' +
      '.c { box-shadow:inset 3px 0 0 var(--color-bad); } .d { box-shadow:inset 0 0 0 1px var(--color-line); } ' +
      '.e { box-shadow:0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus); } ' +
      '.f { box-shadow:0 0 0 3px var(--color-focus); } .g { text-shadow:none; } ' +
      '.i { background-image:none; } .j { -webkit-backdrop-filter:blur(12px); backdrop-filter:blur(12px); } ' +
      '.k { filter:grayscale(1); } @media (prefers-reduced-motion: no-preference) { ' +
      '.h { transition-property:background-color, box-shadow; } }';
    expect(cssTokenFindings(css)).toEqual([]);
  });

  it('UI_CSS has no gradient and no decorative shadow', () => {
    expect(findings(/Gradients|decorative shadow/)).toEqual([]);
    expect(UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/gradient\(|background-clip\s*:\s*text/i);
    expect(UI_CSS).not.toMatch(/--shadow-(sm|md|lg)\b/);
  });

  it('PBT: an inset shadow is allowed only as an unblurred edge of at most 3px', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 64 }),
        fc.integer({ min: 0, max: 64 }),
        fc.integer({ min: 0, max: 16 }),
        fc.constantFrom('line', 'bad', 'accent', 'ink'),
        (x, spread, blur, color) => {
          const css = `.a { box-shadow:inset ${x}px 0 ${blur}px ${spread}px var(--color-${color}); }`;
          const decorative = x > 3 || spread > 3 || blur > 0;
          expect(
            cssTokenFindings(css).some((f) => SHADOW.test(f)),
            css,
          ).toBe(decorative);
        },
      ),
    );
  });

  it('PBT: any gradient function in any property is reported', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('linear', 'radial', 'conic'),
        fc.boolean(),
        fc.constantFrom('background', 'background-image', 'border-image', 'mask-image', '--x'),
        (kind, repeating, prop) => {
          const css = `.a { ${prop}:${repeating ? 'repeating-' : ''}${kind}-gradient(red, blue); }`;
          expect(
            cssTokenFindings(css).some((f) => GRADIENT.test(f)),
            css,
          ).toBe(true);
        },
      ),
    );
  });
});

describe('tokenVariables', () => {
  const hex = fc
    .tuple(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
    .map(([r, g, b]) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`);

  it('stays parseable as name:value pairs and emits every token key for random colours', () => {
    const colorKeys = Object.keys(TOKENS.audit.color) as Array<keyof ColorTokens>;
    fc.assert(
      fc.property(
        fc.array(hex, { minLength: colorKeys.length, maxLength: colorKeys.length }),
        fc.array(hex, { minLength: 12, maxLength: 12 }),
        fc.constantFrom('audit' as const, 'dark' as const),
        (colors, neutral, mode) => {
          const t: Tokens = structuredClone(TOKENS[mode]);
          colorKeys.forEach((k, i) => (t.color[k] = colors[i]!));
          t.neutral = neutral as Tokens['neutral'];
          const pairs = tokenVariables(t)
            .split(';')
            .map((p) => {
              const at = p.indexOf(':');
              expect(at, p).toBeGreaterThan(2);
              expect(p.slice(0, at), p).toMatch(/^--[a-z0-9-]+$/);
              expect(p.slice(at + 1).trim(), p).not.toBe('');
              return [p.slice(0, at), p.slice(at + 1)] as const;
            });
          const vars = new Map(pairs);
          expect(vars.size).toBe(pairs.length);
          for (const k of colorKeys) expect(vars.get(`--color-${kebab(k)}`)).toBe(t.color[k]);
          t.neutral.forEach((v, i) => expect(vars.get(`--neutral-${i + 1}`)).toBe(v));
          for (const [k, v] of Object.entries(t.fontSize)) expect(vars.get(`--font-size-${k}`)).toBe(v);
          for (const [k, v] of Object.entries(t.weight)) expect(vars.get(`--weight-${k}`)).toBe(String(v));
          for (const [k, v] of Object.entries(t.motion)) expect(vars.get(`--motion-${k}`)).toBe(v);
          for (const [k, v] of Object.entries(t.layer)) expect(vars.get(`--layer-${k}`)).toBe(String(v));
          for (const [k, v] of Object.entries(t.space)) expect(vars.get(`--space-${k}`)).toBe(v);
          for (const [k, v] of Object.entries(t.shadow)) expect(vars.get(`--shadow-${k}`)).toBe(v);
          expect(vars.get('--radius')).toBe(t.radius);
          for (const [name, v] of [
            ['lg', t.radiusLg],
            ['xs', t.radiusXs],
            ['sm', t.radiusSm],
            ['xl', t.radiusXl],
            ['full', t.radiusFull],
          ])
            expect(vars.get(`--radius-${name}`)).toBe(v);
        },
      ),
    );
  });

  it('keeps the type styles on the font-size scale and the weight tokens', () => {
    for (const mode of ['audit', 'dark'] as const) {
      const t = TOKENS[mode];
      const sizes = Object.values(t.fontSize);
      const weights = Object.values(t.weight);
      for (const s of Object.values(t.type)) {
        expect(sizes).toContain(s.size);
        expect(weights).toContain(s.weight);
      }
    }
    expect(tokensCss()).toContain('--weight-semibold:600');
  });
});
