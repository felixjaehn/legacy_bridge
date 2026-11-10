/** @jsxImportSource hono/jsx */
import { areaPath, describeMultiSeries, extent, linePath, niceTicks, type Box } from '../../charts.ts';
import { formatCompact } from '../../format.ts';
import {
  ChartDataTable,
  ChartEmpty,
  LineLegend,
  YAxis,
  labelAt,
  seriesClass,
  type ChartSeries,
  type ValueFormat,
} from './chart-parts.tsx';

const W = 600;
const H = 200;
const BOX: Box = { x: 0, y: 0, width: W, height: H };

/** First, middle (only when it sits exactly in the centre) and last x label. */
export function xLabelIndexes(n: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [0];
  return n % 2 === 1 && n >= 3 ? [0, (n - 1) / 2, n - 1] : [0, n - 1];
}

/**
 * Time-series chart (Profound "Active users" style): compact y ticks from niceTicks, first/middle/last date on the
 * x axis, horizontal grid lines only, one colour and dash pattern per series, a legend for several series and the
 * numbers as a table behind "Show data table". `variant: 'area'` fills under each line. All series share the x slots
 * of the longest one, so a shorter series starts at the first label and ends early instead of being stretched.
 */
export function LineChart(props: {
  /** Names the chart for screen readers and captions the data table. */
  title: string;
  labels: string[];
  series: ChartSeries[];
  variant?: 'line' | 'area';
  /** Header of the label column in the data table (default "Date"). */
  xLabel?: string;
  /** Tick and summary format (default formatCompact). */
  format?: ValueFormat;
  /** Table cell format (default: full number). */
  tableFormat?: ValueFormat;
  emptyText?: string;
}) {
  const series = props.series.filter((s) => s.values.length);
  if (!series.length) return <ChartEmpty title={props.title} {...(props.emptyText ? { text: props.emptyText } : {})} />;
  const format = props.format ?? formatCompact;
  const all = extent(series.flatMap((s) => s.values));
  const ticks = niceTicks(Math.min(0, all.min), all.max, 4);
  const domain = { min: ticks[0]!, max: ticks.at(-1)! };
  const n = Math.max(...series.map((s) => s.values.length));
  const yOf = (t: number) => Math.round((H - ((t - domain.min) / (domain.max - domain.min)) * H) * 100) / 100;
  return (
    <div class={`ui-chart ui-line-chart${props.variant === 'area' ? ' ui-area-chart' : ''}`}>
      {series.length > 1 ? <LineLegend series={series} /> : ''}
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
            {props.variant === 'area'
              ? series.map((s, i) => (
                  <path
                    class={`ui-chart-area ${seriesClass(i)}`}
                    d={areaPath(s.values, BOX, domain, n)}
                    aria-hidden="true"
                  />
                ))
              : ''}
            {series.map((s, i) => (
              <path
                class={`ui-chart-line ${seriesClass(i)}`}
                d={linePath(s.values, BOX, domain, n)}
                vector-effect="non-scaling-stroke"
                aria-hidden="true"
              />
            ))}
          </svg>
          <ul class="ui-chart-x" aria-hidden="true">
            {xLabelIndexes(n).map((i) => (
              <li>{labelAt(props.labels, i)}</li>
            ))}
          </ul>
        </div>
      </div>
      <ChartDataTable
        caption={props.title}
        firstColumn={props.xLabel ?? 'Date'}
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
