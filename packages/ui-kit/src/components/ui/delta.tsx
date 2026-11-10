/** @jsxImportSource hono/jsx */
import type { Delta } from '../../format.ts';
import { Icon } from '../../icons.tsx';

/** Which direction is good news: 'up' for calls served, 'down' for blocked calls or errors, 'none' when neither. */
export type PositiveDirection = 'up' | 'down' | 'none';

/** Tone of a change: good, bad or neutral, depending on which direction is good news. */
export function deltaTone(delta: Delta, positive: PositiveDirection = 'up'): 'good' | 'bad' | 'neutral' {
  if (delta.direction === 'flat' || positive === 'none') return 'neutral';
  return delta.direction === positive ? 'good' : 'bad';
}

const ICON = { up: 'arrow-up-right', down: 'arrow-down-right', flat: 'minus' } as const;

/**
 * Change against the previous period: an arrow, a short visible label (+12.5%) and the full sentence for screen
 * readers (up 12.5% vs previous period). The arrow and the sign carry the meaning; the colour only repeats it.
 */
export function DeltaBadge(props: { delta: Delta; positive?: PositiveDirection; class?: string }) {
  const tone = deltaTone(props.delta, props.positive);
  return (
    <span class={`ui-delta ui-delta-${tone}${props.class ? ` ${props.class}` : ''}`}>
      <Icon name={ICON[props.delta.direction]} size={12} />
      <span aria-hidden="true">{props.delta.short}</span>
      <span class="visually-hidden">{props.delta.text}</span>
    </span>
  );
}
