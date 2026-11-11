/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'accent';

/**
 * Small neutral label with a hairline border. A toned badge without an icon shows a small dot in its tone colour
 * (drawn by CSS); with an icon, the icon takes the tone colour. The text carries the meaning; colour only repeats it.
 */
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

/**
 * Status badge (paid / pending / failed): a neutral label with a small decorative dot in the tone colour before the
 * status word. The word is always printed (colour is never the only signal, WCAG 1.4.1).
 */
export function StatusBadge(props: { status: string; label?: string; tone?: Tone }) {
  const tone = props.tone ?? statusTone(props.status);
  return (
    <span class={`ui-badge ui-badge-${tone} ui-status`} data-status={props.status}>
      <span class="ui-badge-dot" aria-hidden="true"></span>
      {props.label ?? props.status}
    </span>
  );
}
