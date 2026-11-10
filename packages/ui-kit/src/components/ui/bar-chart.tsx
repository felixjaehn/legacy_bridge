/** @jsxImportSource hono/jsx */
import {
  barGeometry,
  describeMultiSeries,
  extent,
  niceTicks,
  stackTotals,
  stackedBarGeometry,
  type Box,
} from '../../charts.ts';
import { formatCompact } from '../../format.ts';
import {
  ChartDataTable,
  ChartEmpty,
  DotLegend,
  YAxis,
  labelAt,
  seriesClass,
  type ChartSeries,
  type ValueFormat,
} from './chart-parts.tsx';
import { xLabelIndexes } from './line-chart.tsx';

const W = 600;
const H = 200;
const BOX: Box = { x: 0, y: 0, width: W, height: H };
/** Up to this many bars every bar gets its label; above it only first, middle and last. */
const ALL_LABELS = 12;

/**
 * Vertical bar chart, one bar per label. With several series the bars are stacked (`stacked`) or the first series
 * is drawn; segments are separated by a hairline and named in the legend and the data table.
 */
export function BarChart(props: {
  title: string;
  labels: string[];
  series: ChartSeries[];
  stacked?: boolean;
  xLabel?: string;
  format?: ValueFormat;
  tableFormat?: ValueFormat;
  emptyText?: string;
}) {
  const series = (props.stacked ? props.series : props.series.slice(0, 1)).filter((s) => s.values.length);
  if (!series.length) return <ChartEmpty title={props.title} {...(props.emptyText ? { text: props.emptyText } : {})} />;
  const format = props.format ?? formatCompact;
  const totals = props.stacked ? stackTotals(series.map((s) => s.values)) : series[0]!.values;
  const e = extent(totals);
  const ticks = niceTicks(Math.min(0, e.min), Math.max(0, e.max), 4);
  const domain = { min: ticks[0]!, max: ticks.at(-1)! };
  const layers = props.stacked
    ? stackedBarGeometry(
        series.map((s) => s.values),
        BOX,
        { domain },
      )
    : [barGeometry(series[0]!.values, BOX, { domain })];
  const n = totals.length;
  const shown = new Set(n <= ALL_LABELS ? Array.from({ length: n }, (_, i) => i) : xLabelIndexes(n));
  const yOf = (t: number) => Math.round((H - ((t - domain.min) / (domain.max - domain.min)) * H) * 100) / 100;
  return (
    <div class={`ui-chart ui-bar-chart${props.stacked ? ' ui-bar-chart-stacked' : ''}`}>
      {series.length > 1 ? <DotLegend items={series.map((s) => ({ label: s.name }))} /> : ''}
      <div class="ui-chart-frame">
        <YAxis ticks={ticks} format={format} />
        <div class="ui-chart-plot">
          <svg
            class="ui-chart-svg"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            focusable="false"
            role="img"
            aria-label={describeMultiSeries(props.title, series, format)}
          >
            <g class="ui-chart-grid" aria-hidden="true">
              {ticks.map((t) => (
                <line
                  class="ui-chart-gridline"
                  x1="0"
                  x2={W}
                  y1={yOf(t)}
                  y2={yOf(t)}
                  vector-effect="non-scaling-stroke"
                />
              ))}
            </g>
            {layers.map((layer, i) =>
              layer.map((r) => (
                <rect
                  class={`ui-chart-bar ${seriesClass(i)}`}
                  x={r.x}
                  y={r.y}
                  width={r.width}
                  height={r.height}
                  vector-effect="non-scaling-stroke"
                  aria-hidden="true"
                />
              )),
            )}
          </svg>
          <ul class="ui-chart-x ui-chart-x-slots" aria-hidden="true">
            {Array.from({ length: n }, (_, i) => (
              <li>{shown.has(i) ? labelAt(props.labels, i) : ''}</li>
            ))}
          </ul>
        </div>
      </div>
      <ChartDataTable
        caption={props.title}
        firstColumn={props.xLabel ?? 'Label'}
        columns={series.map((s) => s.name)}
        rows={Array.from({ length: n }, (_, i) => ({
          label: labelAt(props.labels, i),
          values: series.map((s) => s.values[i] ?? 'n/a'),
        }))}
        {...(props.tableFormat ? { format: props.tableFormat } : {})}
      />
    </div>
  );
}
