import { AA_NORMAL, contrastRatio } from './contrast.ts';

/**
 * Design tokens. Two modes:
 * - `audit`: serious, light, neutral. Used by the approval screen and the auditor view (auditors must trust it).
 * - `spooky`: subtle dark theme for demo surfaces (landing pages, the Séance dashboard). No effect on meaning.
 */
export type Mode = 'audit' | 'spooky';

export interface ColorTokens {
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  line: string;
  /** Border of form controls (non-text contrast, WCAG 1.4.11 needs >= 3:1). */
  control: string;
  accent: string;
  focus: string;
  ok: string;
  warn: string;
  bad: string;
  onOk: string;
  onBad: string;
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
  space: { xs: string; sm: string; md: string; lg: string };
  radius: string;
}

const FONT = {
  body: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  size: '16px',
};
const SPACE = { xs: '.25rem', sm: '.5rem', md: '1rem', lg: '1.75rem' };

export const TOKENS: Record<Mode, Tokens> = {
  audit: {
    mode: 'audit',
    color: {
      bg: '#ffffff',
      panel: '#f6f8fa',
      ink: '#1b1f24',
      muted: '#57606a',
      line: '#d0d7de',
      control: '#6e7781',
      accent: '#0b5cad',
      focus: '#0b5cad',
      ok: '#1a7f37',
      warn: '#8a5a00',
      bad: '#b42318',
      onOk: '#ffffff',
      onBad: '#ffffff',
      amberDot: '#d4a72c',
      noticeBg: '#fff8e6',
      errorBg: '#fdecea',
      changedBg: '#fff8c5',
      markBg: '#fff1a8',
      untrustedBg: '#fbfbfc',
    },
    font: FONT,
    space: SPACE,
    radius: '4px',
  },
  spooky: {
    mode: 'spooky',
    color: {
      bg: '#14121a',
      panel: '#1e1b27',
      ink: '#ece6f5',
      muted: '#b5abc8',
      line: '#3a3448',
      control: '#8a7fa0',
      accent: '#c9a7ff',
      focus: '#c9a7ff',
      ok: '#5fd38d',
      warn: '#f0b85a',
      bad: '#ff8a80',
      onOk: '#14121a',
      onBad: '#14121a',
      amberDot: '#f0b85a',
      noticeBg: '#2a2333',
      errorBg: '#3a1f24',
      changedBg: '#33301c',
      markBg: '#4a3f12',
      untrustedBg: '#191621',
    },
    font: FONT,
    space: SPACE,
    radius: '6px',
  },
};

/** Text-on-background pairs used by the components. Each must reach WCAG AA (4.5:1). */
export const TEXT_PAIRS: ReadonlyArray<readonly [fg: keyof ColorTokens, bg: keyof ColorTokens]> = [
  ['ink', 'bg'],
  ['ink', 'panel'],
  ['muted', 'bg'],
  ['muted', 'panel'],
  ['accent', 'bg'],
  ['accent', 'panel'],
  ['ok', 'bg'],
  ['warn', 'bg'],
  ['bad', 'bg'],
  ['bad', 'errorBg'],
  ['onOk', 'ok'],
  ['onBad', 'bad'],
  ['ink', 'noticeBg'],
  ['ink', 'errorBg'],
  ['ink', 'changedBg'],
  ['ink', 'markBg'],
  ['ink', 'untrustedBg'],
];

/** Non-text pairs (control borders, focus ring) need 3:1 (WCAG 1.4.11). */
export const NON_TEXT_PAIRS: ReadonlyArray<readonly [fg: keyof ColorTokens, bg: keyof ColorTokens]> = [
  ['control', 'bg'],
  ['focus', 'bg'],
  ['focus', 'panel'],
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
  ];
  return vars.join(';');
}

/** `:root` defaults to audit mode; `[data-mode="spooky"]` switches the theme. */
export function tokensCss(tokens: Record<Mode, Tokens> = TOKENS): string {
  return [
    `:root, [data-mode="audit"] { color-scheme: light; ${tokenVariables(tokens.audit)}; }`,
    `[data-mode="spooky"] { color-scheme: dark; ${tokenVariables(tokens.spooky)}; }`,
  ].join('\n');
}
