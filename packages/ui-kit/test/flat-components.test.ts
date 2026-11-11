import { describe, expect, it } from 'vitest';
import { UI_CSS } from '../src/index.ts';

/** All declarations of every rule (also inside @media) whose selector list contains `selector` exactly. */
function declarationsOf(css: string, selector: string): string[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]!.split(',').map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    out.push(
      ...m[2]!
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean),
    );
  }
  return out;
}

const value = (decls: string[], prop: string) =>
  decls.filter((d) => d.startsWith(`${prop}:`)).map((d) => d.slice(prop.length + 1).trim());

describe('flat, Profound-style components', () => {
  it('has no gradient class names left', () => {
    expect(UI_CSS).not.toMatch(/ui-button-gradient|ui-gradient-text|ui-hero-glow/);
  });

  it.each(['.ui-stat-icon', '.ui-feature-icon', '.ui-empty-icon'])(
    '%s is a plain icon without a tinted tile',
    (sel) => {
      const decls = declarationsOf(UI_CSS, sel);
      expect(decls.length, sel).toBeGreaterThan(0);
      expect(value(decls, 'background'), sel).toEqual([]);
      expect(value(decls, 'color'), sel).toEqual(['var(--color-muted)']);
      for (const tone of ['ok', 'warn', 'bad', 'info', 'accent', 'neutral'])
        expect(value(declarationsOf(UI_CSS, `.ui-stat-${tone} .ui-stat-icon`), 'background'), tone).toEqual([]);
    },
  );

  it('nav headings are sentence case and the current nav item has no accent bar and no tint', () => {
    const heading = declarationsOf(UI_CSS, '.ui-nav-heading');
    expect(value(heading, 'text-transform')).toEqual([]);
    expect(value(heading, 'letter-spacing')).toEqual([]);
    const current = declarationsOf(UI_CSS, '.ui-nav-link[aria-current="page"]');
    expect(value(current, 'box-shadow')).toEqual([]);
    expect(value(current, 'background')).toEqual(['var(--color-neutral-bg)']);
    expect(value(current, 'color')).toEqual(['var(--color-ink)']);
  });

  it('no uppercase labels anywhere', () => {
    expect(UI_CSS).not.toMatch(/text-transform:\s*uppercase/);
  });

  it('badges are neutral, hairline bordered, small-radius and show the tone by a dot', () => {
    const badge = declarationsOf(UI_CSS, '.ui-badge');
    expect(value(badge, 'border-radius')).toEqual(['var(--radius-sm)']);
    expect(value(badge, 'border')[0]).toBe('1px solid var(--color-line)');
    for (const tone of ['ok', 'warn', 'bad', 'info']) {
      const decls = declarationsOf(UI_CSS, `.ui-badge-${tone}`);
      expect(value(decls, 'background'), tone).toEqual([]);
      expect(value(decls, 'color'), tone).toEqual([]);
      const dot = tone === 'warn' ? 'amber-dot' : tone;
      expect(value(declarationsOf(UI_CSS, `.ui-badge-${tone} .ui-badge-dot`), 'background'), tone).toEqual([
        `var(--color-${dot})`,
      ]);
    }
    const dot = declarationsOf(UI_CSS, '.ui-badge-dot');
    expect(value(dot, 'width')).toEqual(['6px']);
    expect(value(dot, 'border-radius')).toEqual(['var(--radius-full)']);
  });

  it('the primary button has a visible flat hover in both modes (accent mixed toward the page colour)', () => {
    const hover = declarationsOf(UI_CSS, '.ui-button-primary:hover');
    expect(value(hover, 'background')).toEqual(['color-mix(in srgb, var(--color-accent) 84%, var(--color-bg))']);
  });

  it('buttons and inputs are 2rem high and flat', () => {
    expect(value(declarationsOf(UI_CSS, '.ui-button'), 'min-height')).toEqual(['2rem']);
    expect(value(declarationsOf(UI_CSS, '.ui-button-sm'), 'min-height')).toEqual(['1.75rem']);
    expect(value(declarationsOf(UI_CSS, '.ui-button-lg'), 'min-height')).toEqual(['2.5rem']);
    expect(value(declarationsOf(UI_CSS, 'select'), 'min-height')).toEqual(['2rem']);
  });

  it('selected states are neutral grey, never the accent tint', () => {
    for (const sel of ['.ui-chip:has(input:checked)', '.ui-facet-option[aria-current="true"]'])
      expect(value(declarationsOf(UI_CSS, sel), 'background'), sel).toEqual(['var(--color-neutral-bg)']);
    const withoutSwatches = UI_CSS.replace(/\.ui-swatch-color-[\w-]+ \{[^}]*\}/g, '');
    expect(withoutSwatches).not.toMatch(/var\(--color-accent-bg\)/);
  });

  it('table headers are sentence case and medium weight', () => {
    const th = declarationsOf(UI_CSS, '.ui-table thead th');
    expect(value(th, 'font-weight')).toEqual(['var(--weight-medium)']);
    expect(value(th, 'text-transform')).toEqual([]);
  });

  it('only the bad callout keeps a tinted background', () => {
    for (const tone of ['info', 'ok', 'warn'])
      expect(value(declarationsOf(UI_CSS, `.ui-callout-${tone}`), 'background'), tone).toEqual([]);
    expect(value(declarationsOf(UI_CSS, '.ui-callout-bad'), 'background')).toEqual(['var(--color-bad-bg)']);
  });

  it('deltas colour the signed number only, without a tinted chip', () => {
    for (const tone of ['good', 'bad', 'neutral'])
      expect(value(declarationsOf(UI_CSS, `.ui-delta-${tone}`), 'background'), tone).toEqual([]);
  });
});
