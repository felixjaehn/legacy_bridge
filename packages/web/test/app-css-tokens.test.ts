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
});
