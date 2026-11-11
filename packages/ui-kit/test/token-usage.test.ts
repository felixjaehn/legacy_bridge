import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  FONT_SIZE,
  FONT_SIZE_NAMES,
  FONT_SIZE_USE,
  TOKENS,
  UI_CSS,
  WEIGHT,
  WEIGHT_USE,
  type FontSizeName,
  type TypeStyleName,
  type WeightName,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const docs = readFileSync(join(here, '../../../docs/design-system.md'), 'utf8');

/** Value of `prop` in the first rule whose selector is exactly `selector` (outside media queries or inside). */
function declaration(selector: string, prop: string): string {
  for (const m of UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1]!.trim() !== selector) continue;
    const d = new RegExp(`(?<![-\\w])${prop}\\s*:\\s*([^;}]+)`).exec(m[2]!);
    if (d) return d[1]!.trim();
  }
  throw new Error(`No "${prop}" in a rule "${selector}" in UI_CSS.`);
}

const typeStyle = (v: string) => /^var\(--type-([\w-]+)-(size|weight)\)$/.exec(v)?.[1] as TypeStyleName | undefined;

function sizeStep(selector: string): FontSizeName {
  const v = declaration(selector, 'font-size');
  const style = typeStyle(v);
  const size = style ? TOKENS.audit.type[style].size : undefined;
  const name = style
    ? FONT_SIZE_NAMES.find((n) => FONT_SIZE[n] === size)
    : (/^var\(--font-size-([\w-]+)\)$/.exec(v)?.[1] as FontSizeName | undefined);
  if (!name) throw new Error(`${selector} has no font-size token: ${v}`);
  return name;
}

function weightStep(selector: string): WeightName {
  const v = declaration(selector, 'font-weight');
  const style = typeStyle(v);
  const value = style ? TOKENS.audit.type[style].weight : undefined;
  const name = style
    ? (Object.keys(WEIGHT) as WeightName[]).find((n) => WEIGHT[n] === value)
    : (/^var\(--weight-([\w-]+)\)$/.exec(v)?.[1] as WeightName | undefined);
  if (!name) throw new Error(`${selector} has no weight token: ${v}`);
  return name;
}

describe('usage notes describe the stylesheet', () => {
  it.each([
    ['table.ui-table', 'table cells'],
    ['.ui-button', 'buttons'],
    ['.ui-badge', 'badges'],
    ['.ui-card-title', 'card titles'],
    ['.ui-section-title', 'section titles'],
    ['.ui-page-title', 'page titles'],
    ['.ui-metric-value', 'metric values'],
  ])('%s uses the font-size step described as "%s"', (selector, use) => {
    expect(FONT_SIZE_USE[sizeStep(selector)]).toContain(use);
  });

  it.each([
    ['.ui-button', 'buttons'],
    ['.ui-badge', 'badges'],
    ['.ui-card-title', 'card titles'],
    ['.ui-metric-value', 'metric values'],
    ['.ui-hero-title', 'display titles'],
    ['.ui-step-number', 'step numbers'],
    ['.ui-avatar', 'avatar initials'],
  ])('%s uses the weight described as "%s"', (selector, use) => {
    expect(WEIGHT_USE[weightStep(selector)]).toContain(use);
  });

  it('has a note for every step', () => {
    for (const n of FONT_SIZE_NAMES) expect(FONT_SIZE_USE[n].length, n).toBeGreaterThan(0);
    for (const n of Object.keys(WEIGHT) as WeightName[]) expect(WEIGHT_USE[n].length, n).toBeGreaterThan(0);
  });

  it('matches the table in docs/design-system.md', () => {
    const row = (token: string) => docs.split('\n').find((l) => new RegExp(`^\\|\\s*${token}\\s*\\|`).test(l)) ?? '';
    for (const n of FONT_SIZE_NAMES) expect(row(`font-size-${n}`), n).toContain(`| ${FONT_SIZE_USE[n]} `);
    for (const n of Object.keys(WEIGHT) as WeightName[]) expect(row(`weight-${n}`), n).toContain(`| ${WEIGHT_USE[n]} `);
  });
});
