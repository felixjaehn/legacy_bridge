import { AA_NORMAL, contrastRatio } from './contrast.ts';

/**
 * Design tokens. Two modes:
 * - `audit`: calm, light B2B palette (white cards on a very light grey canvas, slate ink, hairline borders, one deep
 *   indigo accent, emerald/amber/rose status colours with tinted backgrounds). Used by the console, the approval
 *   screen and the auditor view (auditors must trust it).
 * - `dark`: near-black canvas, gray-800 panels, white ink and white/60 muted text, for demo surfaces such as the
 *   landing page. No effect on meaning.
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

export interface Tokens {
  mode: Mode;
  color: ColorTokens;
  font: { body: string; mono: string; size: string };
  space: { xs: string; sm: string; md: string; lg: string; xl: string };
  radius: string;
  radiusLg: string;
  shadow: { sm: string; md: string; lg: string };
}

/** System fonts only: no web font download, nothing for the CSP to allow. */
const FONT = {
  body: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  size: '16px',
};
const SPACE = { xs: '.25rem', sm: '.5rem', md: '1rem', lg: '1.75rem', xl: '2.5rem' };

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
    font: FONT,
    space: SPACE,
    radius: '8px',
    radiusLg: '12px',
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
      panel: '#111827',
      canvas: '#000000',
      sidebar: '#0a0a0a',
      ink: '#ffffff',
      muted: '#a3a3a3',
      line: '#1f2937',
      control: '#6b7280',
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
      neutralBg: '#1f2937',
      gradientFrom: '#ffffff',
      gradientTo: '#a3a3a3',
      onGradient: '#0a0a0a',
      amberDot: '#fbbf24',
      noticeBg: '#2b1d05',
      errorBg: '#2d0a14',
      changedBg: '#2a2610',
      markBg: '#4a3f12',
      untrustedBg: '#0f0f12',
    },
    font: FONT,
    space: SPACE,
    radius: '8px',
    radiusLg: '12px',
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

/** CSS custom properties for one mode, e.g. `--color-ink`, `--space-md`. */
export function tokenVariables(t: Tokens): string {
  const vars = [
    ...Object.entries(t.color).map(([k, v]) => `--color-${kebab(k)}:${v}`),
    `--font-body:${t.font.body}`,
    `--font-mono:${t.font.mono}`,
    `--font-size:${t.font.size}`,
    ...Object.entries(t.space).map(([k, v]) => `--space-${k}:${v}`),
    `--radius:${t.radius}`,
    `--radius-lg:${t.radiusLg}`,
    ...Object.entries(t.shadow).map(([k, v]) => `--shadow-${k}:${v}`),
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
