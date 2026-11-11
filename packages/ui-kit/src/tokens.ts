import { AA_NORMAL, contrastRatio } from './contrast.ts';

/**
 * Design tokens for a flat, monochrome look (visual reference: Profound, tryprofound.com). Surfaces are pure greys
 * separated by hairline borders. There are no gradients and no decorative shadows; the only shadow lifts floating
 * menus. Ink is the accent: primary buttons are black with white text in audit mode and white with black text in
 * dark mode. Colour appears only for status (always next to a printed word) and inside data. Keyboard focus uses one
 * blue per mode so the ring stands out against ink buttons and ink text. Two modes:
 * - `audit`: white cards on an off-white canvas, near-black ink. Used by the console, the approval screen and the
 *   auditor view (auditors must trust it).
 * - `dark`: near-black canvas and panels, light grey ink, for demo surfaces such as the landing page. No effect on
 *   meaning.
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
  /** Grey background of the current navigation item and selected controls (no tint). */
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
   * Eight series colours, applied strictly in this order. Series 1 is the ink colour of the mode, so a single-series
   * chart stays monochrome; series 2 to 8 are restrained hues (blue, teal, amber, rose, violet, green, grey) ordered
   * so neighbours differ clearly. Each reaches 3:1 against bg, panel and canvas (WCAG 1.4.11).
   */
  categorical: [string, string, string, string, string, string, string, string];
  /**
   * Five-step pure grey ramp for ordered data, smallest value first. In light mode larger values are darker, in dark
   * mode lighter. Steps are not required to reach 3:1, so cells always print their value.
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
  '2xs': 'navigation counts, user roles, swatch values',
  xs: 'badges, table headers, navigation headings, stat labels, hints, meta text',
  sm: 'buttons, navigation, tabs, secondary text, descriptions',
  md: 'inputs, table cells, large buttons',
  base: 'body text, card titles',
  lg: 'lead text, h2',
  xl: 'dashboard section titles, sign-in promise',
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
  medium: 'buttons, labels, navigation, badges, small headings, step numbers, metric values',
  semibold: 'headings, card titles, display titles',
  bold: 'avatar initials in the sidebar',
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
  /** The only shadow: floating menus and popovers. Cards, buttons and inputs use a hairline border instead. */
  shadow: { overlay: string };
  motion: MotionTokens;
  layer: LayerTokens;
}

/**
 * Locally installed fonts only: Inter when the reader has it installed, otherwise the system font. Nothing is
 * downloaded, so there is nothing for the CSP to allow.
 */
const FONT = {
  body: "'Inter', 'Inter Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  size: '16px',
};
const SPACE = { xs: '.25rem', sm: '.5rem', md: '1rem', lg: '1.75rem', xl: '2.5rem' };
const RADII = {
  radius: '6px',
  radiusLg: '10px',
  radiusXs: '2px',
  radiusSm: '4px',
  radiusXl: '12px',
  radiusFull: '999px',
};
const S = FONT_SIZE;
const W = WEIGHT;

/** Text styles (same in both modes), built from the font-size scale and the weights so they cannot drift. */
const TYPE: Record<TypeStyleName, TypeStyle> = {
  'heading-32': { size: S['4xl'], lineHeight: '2.5rem', weight: W.semibold, tracking: '-0.035em' },
  'heading-24': { size: S['2xl'], lineHeight: '2rem', weight: W.semibold, tracking: '-0.03em' },
  'heading-20': { size: S.xl, lineHeight: '1.625rem', weight: W.semibold, tracking: '-0.02em' },
  'heading-16': { size: S.base, lineHeight: '1.5rem', weight: W.medium, tracking: '-0.01em' },
  'heading-14': { size: S.sm, lineHeight: '1.25rem', weight: W.medium, tracking: '-0.01em' },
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
      panel: '#fafafa',
      canvas: '#fafafa',
      sidebar: '#fafafa',
      ink: '#0a0a0a',
      muted: '#666666',
      line: '#ebebeb',
      control: '#8a8a8a',
      accent: '#0a0a0a',
      onAccent: '#ffffff',
      accentBg: '#f2f2f2',
      focus: '#0060df',
      ok: '#0f7b4b',
      warn: '#9a4a00',
      bad: '#c0283f',
      info: '#2459c9',
      onOk: '#ffffff',
      onBad: '#ffffff',
      okBg: '#effaf4',
      warnBg: '#fdf6ec',
      badBg: '#fdf1f3',
      infoBg: '#f0f5fd',
      neutralBg: '#f2f2f2',
      amberDot: '#e5a000',
      noticeBg: '#fdf6ec',
      errorBg: '#fdf1f3',
      changedBg: '#fbf3d0',
      markBg: '#f7e594',
      untrustedBg: '#fafafa',
    },
    // Pure greys, no tint. Surfaces above follow the same rule (tested).
    neutral: [
      '#ffffff',
      '#fafafa',
      '#f2f2f2',
      '#efefef',
      '#ebebeb',
      '#e0e0e0',
      '#c7c7c7',
      '#a3a3a3',
      '#8a8a8a',
      '#7a7a7a',
      '#666666',
      '#0a0a0a',
    ],
    chart: {
      // Ink, blue, teal, amber, rose, violet, green, grey.
      categorical: ['#0a0a0a', '#2b6de0', '#0e8a7e', '#b26b00', '#d1365d', '#7347d6', '#2f8a3b', '#8a8a8a'],
      // Pure greys: darker means more.
      sequential: ['#ebebeb', '#c2c2c2', '#8f8f8f', '#5c5c5c', '#1f1f1f'],
    },
    ...SHARED,
    shadow: { overlay: '0 8px 24px -8px rgba(0, 0, 0, .12), 0 0 0 1px rgba(0, 0, 0, .04)' },
  },
  dark: {
    mode: 'dark',
    color: {
      bg: '#0a0a0a',
      panel: '#141414',
      canvas: '#000000',
      sidebar: '#0a0a0a',
      ink: '#ededed',
      muted: '#a1a1a1',
      line: '#242424',
      control: '#737373',
      accent: '#ffffff',
      onAccent: '#0a0a0a',
      accentBg: '#1a1a1a',
      focus: '#52a8ff',
      ok: '#3fc98a',
      warn: '#f0b452',
      bad: '#ff6b7f',
      info: '#6ea8ff',
      onOk: '#0a0a0a',
      onBad: '#0a0a0a',
      okBg: '#0b1f16',
      warnBg: '#221a0b',
      badBg: '#261014',
      infoBg: '#0e1a2e',
      neutralBg: '#1f1f1f',
      amberDot: '#f0b452',
      noticeBg: '#221a0b',
      errorBg: '#261014',
      changedBg: '#262110',
      markBg: '#4a3f12',
      untrustedBg: '#111111',
    },
    // Pure greys, no tint (near-black like Profound). Surfaces above follow the same rule (tested).
    neutral: [
      '#0a0a0a',
      '#141414',
      '#1a1a1a',
      '#1f1f1f',
      '#242424',
      '#2e2e2e',
      '#3d3d3d',
      '#525252',
      '#737373',
      '#878787',
      '#a1a1a1',
      '#ededed',
    ],
    chart: {
      // Ink, blue, teal, amber, rose, violet, green, grey.
      categorical: ['#ededed', '#5b9bff', '#2fc2b0', '#e8a33d', '#f2668b', '#a68cf5', '#5fc46a', '#8f8f8f'],
      // Pure greys: lighter means more.
      sequential: ['#262626', '#4d4d4d', '#7a7a7a', '#ababab', '#e0e0e0'],
    },
    ...SHARED,
    shadow: { overlay: '0 8px 24px -8px rgba(0, 0, 0, .8), 0 0 0 1px rgba(255, 255, 255, .06)' },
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
  ['accent', 'canvas'],
  // 2px ink edge of the current navigation item (sidebar and landing preview), on its fill and next to it.
  ['ink', 'neutralBg'],
  ['ink', 'sidebar'],
  ['ink', 'canvas'],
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
