import { AA_NORMAL, contrastRatio } from './contrast.ts';

/**
 * Design tokens. Two modes:
 * - `audit`: calm, light B2B palette (white cards on a very light grey canvas, slate ink, hairline borders, one deep
 *   indigo accent, emerald/amber/rose status colours with tinted backgrounds). Used by the console, the approval
 *   screen and the auditor view (auditors must trust it).
 * - `dark`: near-black canvas, neutral grey panels and hairlines (no blue tint, in the manner of Profound and Vercel),
 *   white ink and grey muted text, for demo surfaces such as the landing page. No effect on meaning.
 * Dashboard additions per mode: a 12-step `neutral` scale, an ordered `chart` palette and named `type` styles.
 */
export type Mode = 'audit' | 'dark';

export interface ColorTokens {
  /** Surface of cards, tables and inputs. */
  bg: string;
  /** Subtle surface: table header rows, code blocks, hover. */
  panel: string;
  /** App background behind the cards. */
  canvas: string;
  /** Left sidebar of the app shell. */
  sidebar: string;
  ink: string;
  muted: string;
  /** Hairline borders (decorative; every bordered control also has a `control` border or text). */
  line: string;
  /** Border of form controls (non-text contrast, WCAG 1.4.11 needs >= 3:1). */
  control: string;
  accent: string;
  /** Text on a solid accent background (primary buttons). */
  onAccent: string;
  /** Tinted accent background (active navigation item, accent badges). */
  accentBg: string;
  focus: string;
  ok: string;
  warn: string;
  bad: string;
  info: string;
  onOk: string;
  onBad: string;
  /** Tinted status backgrounds (about 10 percent of the status colour), always paired with the status word. */
  okBg: string;
  warnBg: string;
  badBg: string;
  infoBg: string;
  neutralBg: string;
  /** Gradient call-to-action button and its text. */
  gradientFrom: string;
  gradientTo: string;
  onGradient: string;
  /** Light/amber traffic-light dot (decorative, always paired with text). */
  amberDot: string;
  noticeBg: string;
  errorBg: string;
  changedBg: string;
  markBg: string;
  untrustedBg: string;
}

/**
 * Meaning of each of the 12 neutral steps (after Radix Colors, with the Geist rule of one fixed meaning per step).
 * Index 0 is step 1.
 */
export const NEUTRAL_STEPS = [
  'app background, card surface',
  'subtle background: table headers, code blocks, striped rows',
  'component background: chips, segmented control track',
  'hovered component background',
  'pressed or selected component background, hairline borders',
  'subtle borders and separators, chart grid lines',
  'interactive borders',
  'hovered borders, chart axis lines',
  'solid backgrounds, placeholder bars',
  'hovered solid backgrounds',
  'secondary text and icons (4.5:1 on steps 1 and 2)',
  'primary text and icons',
] as const;

/** Twelve greys, step 1 first. Step 1 equals `color.bg`, step 11 `color.muted`, step 12 `color.ink`. */
export type NeutralScale = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

export interface ChartTokens {
  /**
   * Eight series colours, applied strictly in this order (IBM Carbon data visualisation order, chosen so neighbours
   * differ clearly). Each reaches 3:1 against bg, panel and canvas (WCAG 1.4.11).
   */
  categorical: [string, string, string, string, string, string, string, string];
  /**
   * Five-step single-hue palette for ordered data, smallest value first. In light mode larger values are darker, in
   * dark mode lighter. Steps are not required to reach 3:1, so cells always print their value.
   */
  sequential: [string, string, string, string, string];
}

/** Named text styles after Vercel Geist: size, line height, weight and letter spacing travel together. */
export const TYPE_STYLE_NAMES = [
  'heading-32',
  'heading-24',
  'heading-20',
  'heading-16',
  'heading-14',
  'label-14',
  'label-13',
  'label-12',
  'copy-16',
  'copy-14',
  'copy-13',
  'mono-13',
  'mono-12',
] as const;
export type TypeStyleName = (typeof TYPE_STYLE_NAMES)[number];

export interface TypeStyle {
  size: string;
  lineHeight: string;
  weight: number;
  tracking: string;
  /** Use the monospace font stack. */
  mono?: boolean;
}

/** Steps of the font-size scale, smallest first. */
export const FONT_SIZE_NAMES = ['3xs', '2xs', 'xs', 'sm', 'md', 'base', 'lg', 'xl', '2xl', '3xl', '4xl'] as const;
export type FontSizeName = (typeof FONT_SIZE_NAMES)[number];

/**
 * Font-size scale in rem (follows the user's font size setting). Emitted as `--font-size-<name>`. What each step is
 * for is in `FONT_SIZE_USE`. Hero display sizes (2.25rem to 4.5rem) stay literal on the selectors in
 * `DISPLAY_SELECTORS`, see css-lint.ts.
 */
export const FONT_SIZE: Readonly<Record<FontSizeName, string>> = {
  '3xs': '.6875rem',
  '2xs': '.75rem',
  xs: '.8125rem',
  sm: '.875rem',
  md: '.9375rem',
  base: '1rem',
  lg: '1.125rem',
  xl: '1.25rem',
  '2xl': '1.5rem',
  '3xl': '1.75rem',
  '4xl': '2rem',
};

/**
 * What each font-size step is for, as used by the stylesheets. The design system page and the table in
 * docs/design-system.md show these notes; a test ties them to the selectors that use each step.
 */
export const FONT_SIZE_USE: Readonly<Record<FontSizeName, string>> = {
  '3xs': 'labels in the miniature product preview only',
  '2xs': 'navigation headings, user roles, swatch values',
  xs: 'badges, table headers, hints, meta text',
  sm: 'secondary text, descriptions, small buttons',
  md: 'buttons, inputs, navigation, table cells',
  base: 'body text, card titles',
  lg: 'lead text, h2',
  xl: 'dashboard section titles, sign-in title',
  '2xl': 'h1 and page titles',
  '3xl': 'landing section titles, stat values',
  '4xl': 'metric values',
};

export type WeightName = 'regular' | 'medium' | 'semibold' | 'bold';
/** Four standard weights. System fonts render them consistently; in-between values such as 650 do not. */
export const WEIGHT: Readonly<Record<WeightName, number>> = { regular: 400, medium: 500, semibold: 600, bold: 700 };
/** What each weight is for, as used by the stylesheets (shown on the design system page and in the docs). */
export const WEIGHT_USE: Readonly<Record<WeightName, string>> = {
  regular: 'body text, table cells',
  medium: 'buttons, labels, navigation, badges',
  semibold: 'headings, card titles, metric values',
  bold: 'display titles, step numbers, avatars',
};

export interface MotionTokens {
  /** Hover and colour changes. */
  fast: string;
  /** Menus and panels opening. */
  base: string;
  /** Larger elements appearing (build flow stages). */
  slow: string;
  /** One-time entrance of the landing hero. */
  entrance: string;
  /** Delay between staggered entrance items. */
  stagger: string;
  /** Standard easing (decelerating). */
  easing: string;
}
/** Durations and easing. Only used inside `prefers-reduced-motion: no-preference` (enforced by `cssTokenFindings`). */
export const MOTION: Readonly<MotionTokens> = {
  fast: '120ms',
  base: '180ms',
  slow: '280ms',
  entrance: '600ms',
  stagger: '80ms',
  easing: 'cubic-bezier(.2,0,0,1)',
};

export interface LayerTokens {
  /** Sticky top bar of the app shell. */
  sticky: number;
  /** Fixed landing navigation and its menu panel. */
  overlay: number;
  /** Skip link, above everything. */
  skip: number;
}
/** Stacking order (z-index). Emitted as `--layer-<name>`. */
export const LAYER: Readonly<LayerTokens> = { sticky: 30, overlay: 50, skip: 100 };

export interface Tokens {
  mode: Mode;
  color: ColorTokens;
  neutral: NeutralScale;
  chart: ChartTokens;
  type: Record<TypeStyleName, TypeStyle>;
  font: { body: string; mono: string; size: string };
  fontSize: Record<FontSizeName, string>;
  weight: Record<WeightName, number>;
  space: { xs: string; sm: string; md: string; lg: string; xl: string };
  /** Controls, chips, swatches (`--radius`). */
  radius: string;
  /** Cards, tables, callouts (`--radius-lg`). */
  radiusLg: string;
  /** Highlights, legend dots, tiny samples (`--radius-xs`). */
  radiusXs: string;
  /** Inline code chips (`--radius-sm`). */
  radiusSm: string;
  /** Large framed previews (`--radius-xl`). */
  radiusXl: string;
  /** Pills, badges, meters (`--radius-full`). Circles use 50%. */
  radiusFull: string;
  shadow: { sm: string; md: string; lg: string };
  motion: MotionTokens;
  layer: LayerTokens;
}

/** System fonts only: no web font download, nothing for the CSP to allow. */
const FONT = {
  body: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  size: '16px',
};
const SPACE = { xs: '.25rem', sm: '.5rem', md: '1rem', lg: '1.75rem', xl: '2.5rem' };
const RADII = {
  radius: '8px',
  radiusLg: '12px',
  radiusXs: '2px',
  radiusSm: '4px',
  radiusXl: '16px',
  radiusFull: '999px',
};
const S = FONT_SIZE;
const W = WEIGHT;

/** Text styles (same in both modes), built from the font-size scale and the weights so they cannot drift. */
const TYPE: Record<TypeStyleName, TypeStyle> = {
  'heading-32': { size: S['4xl'], lineHeight: '2.5rem', weight: W.semibold, tracking: '-0.04em' },
  'heading-24': { size: S['2xl'], lineHeight: '2rem', weight: W.semibold, tracking: '-0.03em' },
  'heading-20': { size: S.xl, lineHeight: '1.625rem', weight: W.semibold, tracking: '-0.02em' },
  'heading-16': { size: S.base, lineHeight: '1.5rem', weight: W.semibold, tracking: '-0.01em' },
  'heading-14': { size: S.sm, lineHeight: '1.25rem', weight: W.semibold, tracking: '-0.005em' },
  'label-14': { size: S.sm, lineHeight: '1.25rem', weight: W.regular, tracking: '0' },
  'label-13': { size: S.xs, lineHeight: '1rem', weight: W.regular, tracking: '0' },
  'label-12': { size: S['2xs'], lineHeight: '1rem', weight: W.regular, tracking: '0' },
  'copy-16': { size: S.base, lineHeight: '1.5rem', weight: W.regular, tracking: '0' },
  'copy-14': { size: S.sm, lineHeight: '1.25rem', weight: W.regular, tracking: '0' },
  'copy-13': { size: S.xs, lineHeight: '1.125rem', weight: W.regular, tracking: '0' },
  'mono-13': { size: S.xs, lineHeight: '1.25rem', weight: W.regular, tracking: '0', mono: true },
  'mono-12': { size: S['2xs'], lineHeight: '1rem', weight: W.regular, tracking: '0', mono: true },
};

/** Tokens that are the same in both modes. */
const SHARED = {
  type: TYPE,
  font: FONT,
  fontSize: { ...FONT_SIZE },
  weight: { ...WEIGHT },
  space: SPACE,
  ...RADII,
  motion: { ...MOTION },
  layer: { ...LAYER },
};

export const TOKENS: Record<Mode, Tokens> = {
  audit: {
    mode: 'audit',
    color: {
      bg: '#ffffff',
      panel: '#f8fafc',
      canvas: '#f7f8fa',
      sidebar: '#ffffff',
      ink: '#0f172a',
      muted: '#475569',
      line: '#e2e8f0',
      control: '#64748b',
      accent: '#4338ca',
      onAccent: '#ffffff',
      accentBg: '#eef2ff',
      focus: '#4338ca',
      ok: '#047857',
      warn: '#a14a07',
      bad: '#be123c',
      info: '#1d4ed8',
      onOk: '#ffffff',
      onBad: '#ffffff',
      okBg: '#ecfdf5',
      warnBg: '#fffbeb',
      badBg: '#fff1f2',
      infoBg: '#eff6ff',
      neutralBg: '#f1f5f9',
      gradientFrom: '#1e293b',
      gradientTo: '#0f172a',
      onGradient: '#ffffff',
      amberDot: '#f59e0b',
      noticeBg: '#fffbeb',
      errorBg: '#fff1f2',
      changedBg: '#fef9c3',
      markBg: '#fef08a',
      untrustedBg: '#f8fafc',
    },
    neutral: [
      '#ffffff',
      '#f8fafc',
      '#f1f5f9',
      '#eaeff5',
      '#e2e8f0',
      '#d5dde7',
      '#cbd5e1',
      '#94a3b8',
      '#64748b',
      '#56657a',
      '#475569',
      '#0f172a',
    ],
    chart: {
      // Carbon light order: Purple 70, Cyan 50, Teal 70, Magenta 70, Red 50, Red 90, Green 60, Blue 80.
      categorical: ['#6929c4', '#1192e8', '#005d5d', '#9f1853', '#fa4d56', '#570408', '#198038', '#002d9c'],
      // Carbon Purple 20, 40, 60, 70, 90: darker means more.
      sequential: ['#e8daff', '#be95ff', '#8a3ffc', '#6929c4', '#31135e'],
    },
    ...SHARED,
    shadow: {
      sm: '0 1px 2px rgba(15, 23, 42, .06)',
      md: '0 1px 3px rgba(15, 23, 42, .08), 0 1px 2px rgba(15, 23, 42, .04)',
      lg: '0 12px 32px -12px rgba(15, 23, 42, .18)',
    },
  },
  dark: {
    mode: 'dark',
    color: {
      bg: '#0a0a0a',
      panel: '#171717',
      canvas: '#000000',
      sidebar: '#0a0a0a',
      ink: '#ffffff',
      muted: '#a3a3a3',
      line: '#262626',
      control: '#737373',
      accent: '#a5b4fc',
      onAccent: '#0a0a0a',
      accentBg: '#1e1b4b',
      focus: '#a5b4fc',
      ok: '#34d399',
      warn: '#fbbf24',
      bad: '#fb7185',
      info: '#93c5fd',
      onOk: '#0a0a0a',
      onBad: '#0a0a0a',
      okBg: '#052e24',
      warnBg: '#2b1d05',
      badBg: '#2d0a14',
      infoBg: '#0b1a33',
      neutralBg: '#262626',
      gradientFrom: '#ffffff',
      gradientTo: '#a3a3a3',
      onGradient: '#0a0a0a',
      amberDot: '#fbbf24',
      noticeBg: '#2b1d05',
      errorBg: '#2d0a14',
      changedBg: '#2a2610',
      markBg: '#4a3f12',
      untrustedBg: '#111111',
    },
    // Pure greys, no tint (Profound-style near-black). Surfaces above follow the same rule (tested).
    neutral: [
      '#0a0a0a',
      '#171717',
      '#1f1f1f',
      '#262626',
      '#2e2e2e',
      '#333333',
      '#404040',
      '#525252',
      '#737373',
      '#8a8a8a',
      '#a3a3a3',
      '#ffffff',
    ],
    chart: {
      // Carbon dark order: Purple 60, Cyan 40, Teal 60, Magenta 40, Red 50, Red 10, Green 30, Blue 50.
      categorical: ['#8a3ffc', '#33b1ff', '#007d79', '#ff7eb6', '#fa4d56', '#fff1f1', '#6fdc8c', '#4589ff'],
      // Carbon Purple 90, 70, 60, 40, 20: lighter means more.
      sequential: ['#31135e', '#6929c4', '#8a3ffc', '#be95ff', '#e8daff'],
    },
    ...SHARED,
    shadow: {
      sm: '0 1px 2px rgba(0, 0, 0, .5)',
      md: '0 1px 3px rgba(0, 0, 0, .6), 0 0 0 1px rgba(255, 255, 255, .04)',
      lg: '0 24px 64px -24px rgba(0, 0, 0, .9)',
    },
  },
};

/** Text-on-background pairs used by the components. Each must reach WCAG AA (4.5:1). */
export const TEXT_PAIRS: ReadonlyArray<readonly [fg: keyof ColorTokens, bg: keyof ColorTokens]> = [
  ['ink', 'bg'],
  ['ink', 'panel'],
  ['ink', 'canvas'],
  ['ink', 'sidebar'],
  ['muted', 'bg'],
  ['muted', 'panel'],
  ['muted', 'canvas'],
  ['muted', 'sidebar'],
  ['muted', 'neutralBg'],
  ['ink', 'neutralBg'],
  ['accent', 'bg'],
  ['accent', 'panel'],
  ['accent', 'canvas'],
  ['accent', 'accentBg'],
  ['ink', 'accentBg'],
  ['onAccent', 'accent'],
  ['ok', 'bg'],
  ['warn', 'bg'],
  ['bad', 'bg'],
  ['info', 'bg'],
  ['ok', 'okBg'],
  ['warn', 'warnBg'],
  ['bad', 'badBg'],
  ['info', 'infoBg'],
  ['ink', 'okBg'],
  ['ink', 'warnBg'],
  ['ink', 'badBg'],
  ['ink', 'infoBg'],
  ['bad', 'errorBg'],
  ['onOk', 'ok'],
  ['onBad', 'bad'],
  ['onGradient', 'gradientFrom'],
  ['onGradient', 'gradientTo'],
  ['ink', 'noticeBg'],
  ['ink', 'errorBg'],
  ['ink', 'changedBg'],
  ['ink', 'markBg'],
  ['ink', 'untrustedBg'],
];

/** Non-text pairs (control borders, focus ring, solid buttons) need 3:1 (WCAG 1.4.11). */
export const NON_TEXT_PAIRS: ReadonlyArray<readonly [fg: keyof ColorTokens, bg: keyof ColorTokens]> = [
  ['control', 'bg'],
  ['control', 'canvas'],
  ['focus', 'bg'],
  ['focus', 'panel'],
  ['focus', 'canvas'],
  ['focus', 'sidebar'],
  ['focus', 'accentBg'],
  ['accent', 'bg'],
  ['gradientFrom', 'canvas'],
];

export interface ContrastFinding {
  mode: Mode;
  fg: keyof ColorTokens;
  bg: keyof ColorTokens;
  ratio: number;
  required: number;
}

/** All token pairs below the required ratio (empty = AA passes). */
export function contrastFindings(tokens: Record<Mode, Tokens> = TOKENS): ContrastFinding[] {
  const out: ContrastFinding[] = [];
  for (const t of Object.values(tokens)) {
    for (const [pairs, required] of [
      [TEXT_PAIRS, AA_NORMAL],
      [NON_TEXT_PAIRS, 3],
    ] as const) {
      for (const [fg, bg] of pairs) {
        const ratio = contrastRatio(t.color[fg], t.color[bg]);
        if (ratio < required) out.push({ mode: t.mode, fg, bg, ratio, required });
      }
    }
  }
  return out;
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export interface DataVizFinding {
  mode: Mode;
  /** `chart-<n>` or `neutral-<step>`. */
  fg: string;
  /** A `ColorTokens` key or `neutral-<step>`. */
  bg: string;
  ratio: number;
  required: number;
}

const CHART_SURFACES = ['bg', 'panel', 'canvas'] as const;

/**
 * Contrast problems of the dashboard tokens (empty = all pass): every chart colour needs 3:1 against bg, panel and
 * canvas (WCAG 1.4.11 non-text), neutral steps 11 and 12 need 4.5:1 on steps 1 and 2 (text).
 */
export function dataVizFindings(tokens: Record<Mode, Tokens> = TOKENS): DataVizFinding[] {
  const out: DataVizFinding[] = [];
  for (const t of Object.values(tokens)) {
    t.chart.categorical.forEach((c, i) => {
      for (const bg of CHART_SURFACES) {
        const ratio = contrastRatio(c, t.color[bg]);
        if (ratio < 3) out.push({ mode: t.mode, fg: `chart-${i + 1}`, bg, ratio, required: 3 });
      }
    });
    for (const fg of [11, 12])
      for (const bg of [1, 2]) {
        const ratio = contrastRatio(t.neutral[fg - 1]!, t.neutral[bg - 1]!);
        if (ratio < AA_NORMAL)
          out.push({ mode: t.mode, fg: `neutral-${fg}`, bg: `neutral-${bg}`, ratio, required: AA_NORMAL });
      }
  }
  return out;
}

/** CSS custom properties for one mode, e.g. `--color-ink`, `--space-md`, `--neutral-6`, `--chart-1`. */
export function tokenVariables(t: Tokens): string {
  const vars = [
    ...Object.entries(t.color).map(([k, v]) => `--color-${kebab(k)}:${v}`),
    `--font-body:${t.font.body}`,
    `--font-mono:${t.font.mono}`,
    `--font-size:${t.font.size}`,
    ...Object.entries(t.fontSize).map(([k, v]) => `--font-size-${k}:${v}`),
    ...Object.entries(t.weight).map(([k, v]) => `--weight-${k}:${v}`),
    ...Object.entries(t.space).map(([k, v]) => `--space-${k}:${v}`),
    `--radius:${t.radius}`,
    `--radius-lg:${t.radiusLg}`,
    `--radius-xs:${t.radiusXs}`,
    `--radius-sm:${t.radiusSm}`,
    `--radius-xl:${t.radiusXl}`,
    `--radius-full:${t.radiusFull}`,
    ...Object.entries(t.shadow).map(([k, v]) => `--shadow-${k}:${v}`),
    ...Object.entries(t.motion).map(([k, v]) => `--motion-${k}:${v}`),
    ...Object.entries(t.layer).map(([k, v]) => `--layer-${k}:${v}`),
    ...t.neutral.map((v, i) => `--neutral-${i + 1}:${v}`),
    ...t.chart.categorical.map((v, i) => `--chart-${i + 1}:${v}`),
    ...t.chart.sequential.map((v, i) => `--seq-${i + 1}:${v}`),
    ...Object.entries(t.type).flatMap(([name, s]) => [
      `--type-${name}-size:${s.size}`,
      `--type-${name}-line:${s.lineHeight}`,
      `--type-${name}-weight:${s.weight}`,
      `--type-${name}-tracking:${s.tracking}`,
    ]),
  ];
  return vars.join(';');
}

/** `:root` defaults to audit mode; `[data-mode="dark"]` switches the theme. */
export function tokensCss(tokens: Record<Mode, Tokens> = TOKENS): string {
  return [
    `:root, [data-mode="audit"] { color-scheme: light; ${tokenVariables(tokens.audit)}; }`,
    `[data-mode="dark"] { color-scheme: dark; ${tokenVariables(tokens.dark)}; }`,
  ].join('\n');
}
