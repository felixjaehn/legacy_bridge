import { cssTokenFindings } from '@legacy-bridge/ui-kit';
import { describe, expect, it } from 'vitest';
import { APP_CSS } from '../src/server/assets.ts';

describe('APP_CSS is driven by tokens', () => {
  it('defines every var() it references and uses no literal weights, font sizes, durations, layers or radii', () => {
    expect(cssTokenFindings(APP_CSS)).toEqual([]);
  });

  it('animates the build flow only when the reader has no reduced-motion preference', () => {
    expect(APP_CSS).toMatch(
      /@media \(prefers-reduced-motion: no-preference\) \{\s*ol\.flow\.flow-animate \.flow-stage \{/,
    );
    expect(APP_CSS).not.toMatch(/prefers-reduced-motion: reduce/);
  });

  it('has no gradient, no gradient text and no decorative shadow', () => {
    expect(cssTokenFindings(APP_CSS).filter((f) => /Gradients|decorative shadow/.test(f))).toEqual([]);
    expect(APP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/gradient\(|background-clip\s*:\s*text/i);
    expect(APP_CSS).not.toMatch(/--shadow-(sm|md|lg)\b/);
  });

  it('has no font-weight 650', () => {
    expect(APP_CSS).not.toMatch(/font-weight:\s*650/);
  });

  it('is flat and quiet: no uppercase labels, no tinted icon tiles, no accent-tinted selected states', () => {
    const css = APP_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\.ui-swatch-color-[\w-]+ \{[^}]*\}/g, '');
    expect(css).not.toMatch(/text-transform:\s*uppercase/);
    expect(css).not.toMatch(/var\(--color-accent-bg\)/);
    expect(css).not.toMatch(/ui-button-gradient|ui-gradient-text|ui-hero-glow/);
    const rule = (sel: string) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter((m) => m[1]!.split(',').some((s) => s.trim() === sel))
        .map((m) => m[2]!)
        .join(';');
    expect(rule('.auth-point-icon')).not.toMatch(/background/);
    expect(rule('.auth-point-icon')).toMatch(/color:var\(--color-muted\)/);
    expect(rule('.auth-person:has(input:checked)')).not.toMatch(/box-shadow/);
    expect(rule('.auth-person:has(input:checked)')).toMatch(/background:var\(--color-neutral-bg\)/);
    expect(rule('.lp-nav-current')).toMatch(/background:var\(--color-neutral-bg\)/);
    // Same "you are here" marker as the real sidebar: a 2px ink edge, not a fill alone.
    expect(rule('.lp-nav')).toMatch(/position:relative/);
    expect(rule('.lp-nav-current::before')).toMatch(/width:2px/);
    expect(rule('.lp-nav-current::before')).toMatch(/background:var\(--color-ink\)/);
  });
});
