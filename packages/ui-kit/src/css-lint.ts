import { tokensCss } from './tokens.ts';

/**
 * Display sizes of the landing hero and the sign-in promise. They are one-off headline sizes outside the font-size
 * scale, so they stay literal; every other font size in rem must come from a `--font-size-*` or `--type-*` token.
 */
export const DISPLAY_FONT_SIZES: readonly string[] = ['2.25rem', '2.5rem', '3.5rem', '4.5rem'];

/** Custom property names defined in a stylesheet (`--name:` declarations). */
export function definedVariables(css: string): Set<string> {
  return new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
}

const declarations = (css: string, property: RegExp): string[] =>
  [...css.matchAll(new RegExp(`(?<![-\\w])(${property.source})\\s*:\\s*([^;}]+)`, 'g'))].map(
    (m) => `${m[1]}:${m[2]!.trim()}`,
  );

const valueOf = (decl: string) => decl.slice(decl.indexOf(':') + 1);

/**
 * Token discipline of a stylesheet. Returns one plain-English finding per problem (empty = clean):
 * - every `var(--name)` must be defined by the tokens or by the stylesheet itself;
 * - font weights, z-index values, transition and animation durations and border radii must use tokens;
 * - font sizes in rem or px must use tokens, except the display sizes in `DISPLAY_FONT_SIZES`.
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

  for (const d of declarations(src, /font-size/))
    for (const m of valueOf(d).matchAll(/(?<![\w.-])(\d*\.?\d+)(rem|px)\b/g))
      if (!DISPLAY_FONT_SIZES.includes(`${m[1]}${m[2]}`))
        out.push(`"${d}" uses a literal font size. Use a var(--font-size-*) token.`);

  for (const d of declarations(src, /z-index/))
    if (!/^var\(--layer-[\w-]+\)$/.test(valueOf(d)))
      out.push(`"${d}" uses a literal z-index. Use var(--layer-sticky|overlay|skip).`);

  for (const d of declarations(src, /(?:transition|animation)(?:-[a-z-]+)?/))
    if (/(?<![\w.-])\d*\.?\d+m?s\b/.test(valueOf(d)))
      out.push(`"${d}" uses a literal duration. Use var(--motion-*) tokens.`);

  for (const d of declarations(src, /border(?:-[a-z]+)*-radius/))
    for (const part of valueOf(d).split(/\s+(?![^(]*\))/))
      if (!/^(var\(--radius(-[\w-]+)?\)|0|50%)$/.test(part))
        out.push(`"${d}" uses a literal radius. Use var(--radius-xs|sm|lg|xl|full) or var(--radius).`);

  return out;
}
