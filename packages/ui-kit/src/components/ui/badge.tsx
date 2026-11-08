/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'accent';

/** Small rounded label on a tinted background. The text carries the meaning; the colour only repeats it. */
export function Badge(props: { tone?: Tone; icon?: IconName; class?: string; children?: Child }) {
  return (
    <span class={`ui-badge ui-badge-${props.tone ?? 'neutral'}${props.class ? ` ${props.class}` : ''}`}>
      {props.icon ? <Icon name={props.icon} size={12} /> : ''}
      {props.children}
    </span>
  );
}

const OK_WORDS = [
  'paid',
  'ok',
  'done',
  'approved',
  'allowed',
  'committed',
  'complete',
  'completed',
  'success',
  'succeeded',
  'active',
  'running',
  'intact',
  'green',
  'match',
  'verified',
  'confirmed',
];
const WARN_WORDS = [
  'pending',
  'waiting',
  'open',
  'needs-human',
  'needs human',
  'review',
  'in review',
  'draft',
  'amber',
  'close_match',
  'close match',
  'unconfirmed',
  'stopped',
];
const BAD_WORDS = [
  'failed',
  'failure',
  'rejected',
  'refused',
  'denied',
  'blocked',
  'error',
  'red',
  'broken',
  'expired',
  'revoked',
  'no_match',
  'no match',
];

const TONE_OF = new Map<string, Tone>([
  ...OK_WORDS.map((w) => [w, 'ok'] as const),
  ...WARN_WORDS.map((w) => [w, 'warn'] as const),
  ...BAD_WORDS.map((w) => [w, 'bad'] as const),
]);

/** Tone for a status word (case-insensitive). Unknown words are neutral. */
export function statusTone(status: string): Tone {
  return TONE_OF.get(status.trim().toLowerCase()) ?? 'neutral';
}

const STATUS_ICON: Partial<Record<Tone, IconName>> = {
  ok: 'check-circle',
  warn: 'clock',
  bad: 'x-circle',
  info: 'info',
};

/**
 * Status badge as in the Settings64 billing table (paid / pending / failed): a tone, an icon and the status word,
 * which is always printed (colour is never the only signal, WCAG 1.4.1).
 */
export function StatusBadge(props: { status: string; label?: string; tone?: Tone }) {
  const tone = props.tone ?? statusTone(props.status);
  const icon = STATUS_ICON[tone];
  return (
    <span class={`ui-badge ui-badge-${tone} ui-status`} data-status={props.status}>
      {icon ? <Icon name={icon} size={12} /> : ''}
      {props.label ?? props.status}
    </span>
  );
}
