import { tokensCss } from './tokens.ts';

/**
 * Display sizes of the landing hero and the sign-in promise. They are one-off headline sizes outside the font-size
 * scale, so they stay literal, but only on the selectors in `DISPLAY_SELECTORS`; every other font size in rem or px
 * must come from a `--font-size-*` or `--type-*` token.
 */
export const DISPLAY_FONT_SIZES: readonly string[] = ['2.25rem', '2.5rem', '3.5rem', '4.5rem'];

/** The only selectors that may use a size from `DISPLAY_FONT_SIZES`. */
export const DISPLAY_SELECTORS: readonly string[] = ['.ui-hero-title', '.ui-section-title', '.auth-promise'];

const NO_MOTION_PREFERENCE = '@media (prefers-reduced-motion: no-preference)';

/** Custom property names defined in a stylesheet (`--name:` declarations). */
export function definedVariables(css: string): Set<string> {
  return new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
}

const declarations = (css: string, property: RegExp): string[] =>
  [...css.matchAll(new RegExp(`(?<![-\\w])(${property.source})\\s*:\\s*([^;}]+)`, 'g'))].map(
    (m) => `${m[1]}:${m[2]!.trim()}`,
  );

const valueOf = (decl: string) => decl.slice(decl.indexOf(':') + 1);

/** Innermost rules as `[selector, body]`; the selector of a rule inside a media query is the rule's own. */
const rules = (css: string): Array<[string, string]> =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!]);

/** The stylesheet without its `prefers-reduced-motion: no-preference` blocks (braces are balanced). */
function withoutMotionBlocks(css: string): string {
  let out = '';
  let from = 0;
  for (let at = css.indexOf(NO_MOTION_PREFERENCE); at !== -1; at = css.indexOf(NO_MOTION_PREFERENCE, from)) {
    out += css.slice(from, at);
    let i = css.indexOf('{', at);
    for (let depth = 0; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) break;
    }
    from = i + 1;
  }
  return out + css.slice(from);
}

const LENGTH = /(?<![\w.-])(\d*\.?\d+)(rem|px)\b/g;
const SHORTHAND_WEIGHT = /(?<![\w.(-])([1-9]\d{2}|bold|bolder|lighter)(?![\w.%-])/;

/**
 * Token discipline of a stylesheet. Returns one plain-English finding per problem (empty = clean):
 * - every `var(--name)` must be defined by the tokens or by the stylesheet itself;
 * - font weights, z-index values, transition and animation durations and border radii must use tokens;
 * - font sizes in rem or px must use tokens, also inside the `font` shorthand; the display sizes in
 *   `DISPLAY_FONT_SIZES` are allowed only on `DISPLAY_SELECTORS`;
 * - transitions and animations appear only inside `@media (prefers-reduced-motion: no-preference)`.
 * Comments are ignored.
 */
export function cssTokenFindings(css: string, tokens: string = tokensCss()): string[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const defined = new Set([...definedVariables(tokens), ...definedVariables(src)]);
  const out: string[] = [];

  const undefinedVars = new Set(
    [...src.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!).filter((name) => !defined.has(name)),
  );
  for (const name of undefinedVars)
    out.push(`var(${name}) is used but never defined. Add it to the tokens or fix the name.`);

  for (const d of declarations(src, /font-weight/))
    if (!/^(var\(--(weight-[\w-]+|type-[\w-]+-weight)\)|inherit|normal)$/.test(valueOf(d)))
      out.push(`"${d}" uses a literal weight. Use var(--weight-regular|medium|semibold|bold).`);

  for (const d of declarations(src, /font/))
    if (SHORTHAND_WEIGHT.test(valueOf(d)))
      out.push(`"${d}" uses a literal weight. Use var(--weight-regular|medium|semibold|bold).`);

  for (const [selector, body] of rules(src)) {
    const display = selector.split(',').every((s) => DISPLAY_SELECTORS.includes(s.trim()));
    for (const d of declarations(body, /font-size|font/)) {
      const value = d.startsWith('font:') ? valueOf(d).split('/')[0]! : valueOf(d);
      for (const m of value.matchAll(LENGTH)) {
        const size = `${m[1]}${m[2]}`;
        if (!DISPLAY_FONT_SIZES.includes(size))
          out.push(`"${d}" uses a literal font size. Use a var(--font-size-*) token.`);
        else if (!display || d.startsWith('font:'))
          out.push(
            `"${selector}" uses the display size ${size}. Display sizes are only for ` +
              `${DISPLAY_SELECTORS.join(', ')}; use a var(--font-size-*) token.`,
          );
      }
    }
  }

  for (const d of declarations(src, /z-index/))
    if (!/^var\(--layer-[\w-]+\)$/.test(valueOf(d)))
      out.push(`"${d}" uses a literal z-index. Use var(--layer-sticky|overlay|skip).`);

  for (const d of declarations(src, /(?:transition|animation)(?:-[a-z-]+)?/))
    if (/(?<![\w.-])\d*\.?\d+m?s\b/.test(valueOf(d)))
      out.push(`"${d}" uses a literal duration. Use var(--motion-*) tokens.`);

  for (const d of declarations(withoutMotionBlocks(src), /(?:transition|animation)(?:-[a-z-]+)?/))
    if (valueOf(d) !== 'none')
      out.push(`"${d}" is outside ${NO_MOTION_PREFERENCE}. Move it into that block so reduced motion means none.`);

  for (const d of declarations(src, /border(?:-[a-z]+)*-radius/))
    for (const part of valueOf(d).split(/\s+(?![^(]*\))/))
      if (!/^(var\(--radius(-[\w-]+)?\)|0|50%)$/.test(part))
        out.push(`"${d}" uses a literal radius. Use var(--radius-xs|sm|lg|xl|full) or var(--radius).`);

  return out;
}
