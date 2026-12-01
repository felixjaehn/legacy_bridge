import { tokensCss } from './tokens.ts';

/**
 * Display sizes of the landing hero, section titles and public-page headlines. They are one-off headline sizes outside the font-size
 * scale, so they stay literal, but only on the selectors in `DISPLAY_SELECTORS`; every other font size in rem or px
 * must come from a `--font-size-*` or `--type-*` token.
 */
export const DISPLAY_FONT_SIZES: readonly string[] = ['2.25rem', '2.5rem', '3.5rem', '4.5rem'];

/** The only selectors that may use a size from `DISPLAY_FONT_SIZES`. */
export const DISPLAY_SELECTORS: readonly string[] = [
  '.ui-hero-title',
  '.ui-section-title',
  // Headlines of the public pages in packages/web (landing page).
  '.public-hero-title',
  '.public-statement',
  '.public-title',
];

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
 * - transitions and animations appear only inside `@media (prefers-reduced-motion: no-preference)`;
 * - no gradients (linear, radial, conic, repeating, gradient text) and no decorative shadows: `box-shadow` is `none`,
 *   `var(--shadow-overlay)`, an unblurred inset edge of at most 3px in a colour token or a focus ring from
 *   `var(--color-focus)`; `filter` has no `blur()` or `drop-shadow()` (`backdrop-filter` is fine).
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

  out.push(...flatSurfaceFindings(src));
  return out;
}

const GRADIENT_MESSAGE = 'Gradients are not part of the design system. Use a flat colour token.';
const SHADOW_MESSAGE =
  'is a decorative shadow. Separate surfaces with a hairline border; only var(--shadow-overlay) on floating menus, ' +
  'an inset hairline in a colour token or a focus ring from var(--color-focus) are allowed.';

/** Comma-separated parts of a value, ignoring commas inside parentheses. */
const layers = (value: string) => value.split(/,(?![^(]*\))/).map((p) => p.trim());

/** `inset <2-4 lengths> var(--color-*)`: a hairline or a status edge drawn inside the box. */
const INSET_HAIRLINE = /^inset((?:\s+-?\d*\.?\d+(?:px|rem)?){2,4})\s+var\(--color-[\w-]+\)$/;
/** Widest inset edge in px: wider insets, or any blur, fill or glow the box instead of drawing an edge. */
const MAX_INSET_PX = 3;
/** `0 0 0 <spread> var(--color-*)`: one ring of a focus indicator (no blur, no offset). */
const RING = /^0 0 0 \d*\.?\d+(px|rem) var\(--color-[\w-]+\)$/;

const px = (length: string) => Math.abs(parseFloat(length)) * (length.endsWith('rem') ? 16 : 1);

/** An inset hairline or status edge: no blur, and no offset or spread wider than `MAX_INSET_PX`. */
function insetEdge(layer: string): boolean {
  const m = INSET_HAIRLINE.exec(layer);
  if (!m) return false;
  const lengths = m[1]!.trim().split(/\s+/);
  if (lengths.length >= 3 && px(lengths[2]!) !== 0) return false;
  return lengths.every((l) => px(l) <= MAX_INSET_PX);
}

function allowedBoxShadow(value: string): boolean {
  if (value === 'none' || value === 'var(--shadow-overlay)') return true;
  const parts = layers(value);
  if (parts.every(insetEdge)) return true;
  return parts.every((p) => RING.test(p)) && parts.some((p) => p.endsWith('var(--color-focus)'));
}

/**
 * Flat look: no gradient of any kind (also not as gradient text), no decorative shadow (box, text or drop shadow),
 * no inset shadow wider than an edge and no blurred glow (`filter: blur()`; `backdrop-filter` stays allowed).
 * Comments must already be stripped.
 */
function flatSurfaceFindings(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/(?<![\w-])((?:repeating-)?(?:linear|radial|conic)-gradient)\s*\(/gi))
    out.push(`"${m[1]!.toLowerCase()}(...)" is a gradient. ${GRADIENT_MESSAGE}`);
  // The property name is split in the pattern so a repository-wide search for gradient CSS finds no false positive here.
  for (const d of declarations(src, /(?:-webkit-)?background-(?:clip)/))
    if (/\btext\b/.test(valueOf(d))) out.push(`"${d}" draws gradient text. ${GRADIENT_MESSAGE}`);
  for (const d of declarations(src, /-webkit-text-fill-color/))
    out.push(`"${d}" is only needed for gradient text. ${GRADIENT_MESSAGE}`);

  for (const d of declarations(src, /box-shadow/))
    if (!allowedBoxShadow(valueOf(d))) out.push(`"${d}" ${SHADOW_MESSAGE}`);
  for (const d of declarations(src, /text-shadow/)) if (valueOf(d) !== 'none') out.push(`"${d}" ${SHADOW_MESSAGE}`);
  for (const d of declarations(src, /filter/))
    if (/drop-shadow\(|blur\(/.test(valueOf(d))) out.push(`"${d}" ${SHADOW_MESSAGE}`);
  return out;
}
