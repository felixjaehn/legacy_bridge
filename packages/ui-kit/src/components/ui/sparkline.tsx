/** @jsxImportSource hono/jsx */
import { areaPath, describeSeries, linePath, type Box } from '../../charts.ts';
import { seriesClass } from './chart-parts.tsx';

const BOX: Box = { x: 0, y: 2, width: 100, height: 20 };

/**
 * Tiny trend line without axes. Decorative (aria-hidden) unless a label is given; then it is an image whose name
 * summarises the data. Stretches to its container (CSS sets the size).
 */
export function Sparkline(props: { values: number[]; label?: string; series?: number; class?: string }) {
  if (!props.values.length) return <></>;
  const a11y = props.label
    ? { role: 'img', 'aria-label': describeSeries(props.label, props.values) }
    : { 'aria-hidden': 'true' };
  return (
    <svg
      class={`ui-sparkline ${seriesClass((props.series ?? 1) - 1)}${props.class ? ` ${props.class}` : ''}`}
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      focusable="false"
      {...a11y}
    >
      <path class="ui-sparkline-area" d={areaPath(props.values, BOX)} />
      <path class="ui-sparkline-line" d={linePath(props.values, BOX)} vector-effect="non-scaling-stroke" />
    </svg>
  );
}
