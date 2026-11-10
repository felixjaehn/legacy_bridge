/** @jsxImportSource hono/jsx */
import { barListWidths } from '../../charts.ts';
import { formatNumber } from '../../format.ts';
import type { ValueFormat } from './chart-parts.tsx';
import { EmptyState } from './empty-state.tsx';

export interface BarListItem {
  label: string;
  value: number;
  href?: string;
}

/**
 * Ranked horizontal bars (Profound "Agent usage by category"): the label sits on a tinted bar whose length is the
 * value, the number is printed on the right. Bars are SVG rects in a fixed `0 0 100 1` viewBox stretched by CSS, so
 * no inline width is needed. Items render in the given order; sort them before passing them in.
 */
export function BarList(props: {
  /** Names the list for screen readers. */
  label: string;
  items: BarListItem[];
  /** Value of a full bar (default: the largest value). */
  max?: number;
  format?: ValueFormat;
  series?: number;
  emptyText?: string;
}) {
  if (!props.items.length)
    return (
      <EmptyState
        icon="layout-dashboard"
        title={`${props.label}: no data`}
        text={props.emptyText ?? 'Nothing to rank yet.'}
      />
    );
  const widths = barListWidths(
    props.items.map((i) => i.value),
    props.max,
  );
  const format = props.format ?? ((n: number) => formatNumber(n));
  return (
    <ul class={`ui-bar-list ui-series-${props.series ?? 1}`} aria-label={props.label}>
      {props.items.map((item, i) => (
        <li class="ui-bar-list-item">
          <div class="ui-bar-list-track">
            <svg
              class="ui-bar-list-svg"
              viewBox="0 0 100 1"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <rect class="ui-bar-list-bar" x="0" y="0" width={widths[i]} height="1" />
            </svg>
            <span class="ui-bar-list-label">{item.href ? <a href={item.href}>{item.label}</a> : item.label}</span>
          </div>{' '}
          <span class="ui-bar-list-value">{format(item.value)}</span>
        </li>
      ))}
    </ul>
  );
}
