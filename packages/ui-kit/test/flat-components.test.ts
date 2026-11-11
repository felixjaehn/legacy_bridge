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

  it('nav headings are sentence case and the current nav item has a neutral fill plus a 2px ink edge', () => {
    const heading = declarationsOf(UI_CSS, '.ui-nav-heading');
    expect(value(heading, 'text-transform')).toEqual([]);
    expect(value(heading, 'letter-spacing')).toEqual([]);
    const current = declarationsOf(UI_CSS, '.ui-nav-link[aria-current="page"]');
    expect(value(current, 'box-shadow')).toEqual([]);
    expect(value(current, 'background')).toEqual(['var(--color-neutral-bg)']);
    expect(value(current, 'color')).toEqual(['var(--color-ink)']);
    expect(value(declarationsOf(UI_CSS, '.ui-nav-link'), 'position')).toEqual(['relative']);
    const edge = declarationsOf(UI_CSS, '.ui-nav-link[aria-current="page"]::before');
    expect(value(edge, 'content')).toEqual(['""']);
    expect(value(edge, 'width')).toEqual(['2px']);
    expect(value(edge, 'background')).toEqual(['var(--color-ink)']);
  });

  it('the plain badge dot has its own rule, so a browser without :has() still draws it', () => {
    const src = UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const lists = [...src.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1]!.split(',').map((s) => s.trim()));
    expect(lists.some((l) => l.length === 1 && l[0] === '.ui-badge-dot')).toBe(true);
    for (const l of lists)
      if (l.includes('.ui-badge-dot')) expect(l.join(','), 'mixed with :has()').not.toMatch(/:has\(/);
  });

  it('an accent badge without an icon shows an ink dot, so it differs from a neutral badge', () => {
    const src = UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(src).toMatch(/\.ui-badge-accent:not\(:has\(svg, \.ui-badge-dot\)\)::before/);
    expect(value(declarationsOf(UI_CSS, '.ui-badge-accent::before'), 'background')).toEqual(['var(--color-ink)']);
    expect(value(declarationsOf(UI_CSS, '.ui-badge-neutral::before'), 'background')).toEqual([]);
  });

  it('outline buttons have a control border (3:1 on bg), default buttons keep the hairline', () => {
    expect(value(declarationsOf(UI_CSS, '.ui-button'), 'border')[0]).toBe('1px solid var(--color-line)');
    expect(value(declarationsOf(UI_CSS, '.ui-button-outline'), 'border-color')).toEqual(['var(--color-control)']);
    expect(value(declarationsOf(UI_CSS, '.ui-button-default'), 'border-color')).toEqual([]);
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

  it('landing hero is left-aligned with a tight-tracked title and a 72rem column', () => {
    expect(value(declarationsOf(UI_CSS, '.ui-hero'), 'text-align')).toEqual(['left']);
    expect(value(declarationsOf(UI_CSS, '.ui-hero-inner'), 'max-width')).toEqual(['72rem']);
    expect(value(declarationsOf(UI_CSS, '.ui-hero-actions'), 'justify-content')).toEqual(['flex-start']);
    expect(value(declarationsOf(UI_CSS, '.ui-hero-title'), 'letter-spacing')[0]).toMatch(/^-\.0[3-5]em$/);
    expect(value(declarationsOf(UI_CSS, '.ui-section'), 'max-width')).toEqual(['72rem']);
  });

  it('steps are hairline-divided columns with small mono numbers, not boxed cards', () => {
    const step = declarationsOf(UI_CSS, '.ui-step');
    for (const prop of ['background', 'border', 'border-radius']) expect(value(step, prop), prop).toEqual([]);
    expect(value(declarationsOf(UI_CSS, '.ui-steps'), 'border-top')).toEqual(['1px solid var(--color-line)']);
    expect(value(declarationsOf(UI_CSS, '.ui-step:not(:nth-child(3n+1))'), 'border-left')).toEqual([
      '1px solid var(--color-line)',
    ]);
    const n = declarationsOf(UI_CSS, '.ui-step-number');
    expect(value(n, 'font-family')).toEqual(['var(--font-mono)']);
    expect(value(n, 'color')).toEqual(['var(--color-muted)']);
    for (const prop of ['background', 'border', 'border-radius']) expect(value(n, prop), prop).toEqual([]);
  });

  it('four or more steps wrap cleanly on wide screens: dividers and padding are keyed to the row, not the list', () => {
    const src = UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const wide = src.slice(src.indexOf('@media (min-width: 64rem) {\n  .ui-section'));
    const block = wide.slice(0, wide.indexOf('\n}\n'));
    expect(block).toContain('.ui-steps');
    const at = (sel: string, prop: string) => value(declarationsOf(block, sel), prop);
    // Step 4 starts row 2 at column 1: no left hairline, no left indent, and a hairline above it.
    expect(at('.ui-step:nth-child(3n+1)', 'padding-left')).toEqual(['0']);
    expect(at('.ui-step:not(:nth-child(3n+1))', 'border-left')).toEqual(['1px solid var(--color-line)']);
    expect(at('.ui-step:nth-child(n+4)', 'border-top')).toEqual(['1px solid var(--color-line)']);
    expect(at('.ui-step + .ui-step', 'border-top')).toEqual(['0']);
    expect(at('.ui-step + .ui-step', 'border-left')).toEqual([]);
    expect(at('.ui-step:first-child', 'padding-left')).toEqual([]);
    // Rows need bottom padding, or a second row's hairline touches the first row's text.
    expect(at('.ui-step', 'padding')).toEqual(['1.75rem 1.5rem']);
  });

  it('features are hairline-divided without filling empty cells: lines sit on the items, the grid has no fill', () => {
    const grid = declarationsOf(UI_CSS, '.ui-features');
    // A grey grid background behind a 1px gap shows through every cell a partial last row leaves empty.
    expect(value(grid, 'background')).not.toContain('var(--color-line)');
    expect(value(grid, 'gap')).not.toContain('1px');
    expect(value(grid, 'border-top')).toEqual(['1px solid var(--color-line)']);
    expect(value(grid, 'border-left')).toEqual(['1px solid var(--color-line)']);
    const cell = declarationsOf(UI_CSS, '.ui-feature');
    expect(value(cell, 'border-right')).toEqual(['1px solid var(--color-line)']);
    expect(value(cell, 'border-bottom')).toEqual(['1px solid var(--color-line)']);
    expect(value(cell, 'border-radius')).toEqual([]);
    expect(value(cell, 'background')).toEqual([]);
  });

  it('features read as a heading and one line: no space reserved above the title for an icon', () => {
    expect(value(declarationsOf(UI_CSS, '.ui-feature-title'), 'margin')[0]).toMatch(/^0 /);
  });

  it('the hero preview has no fake window chrome', () => {
    expect(UI_CSS).not.toMatch(/\.ui-hero-preview-bar/);
  });
});
