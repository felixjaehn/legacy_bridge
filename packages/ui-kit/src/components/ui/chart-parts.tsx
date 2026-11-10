/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { formatNumber } from '../../format.ts';
import { EmptyState } from './empty-state.tsx';

/** One named data series. Values line up with the chart's `labels`. */
export interface ChartSeries {
  name: string;
  values: number[];
}

export type ValueFormat = (n: number) => string;

/** CSS class of the n-th series (0-based), cycling through the eight chart colours. */
export const seriesClass = (i: number) => `ui-series-${(i % 8) + 1}`;

/** Legend for line charts: a short line in the series colour and dash pattern, then the name. */
export function LineLegend(props: { series: ReadonlyArray<{ name: string }> }) {
  return (
    <ul class="ui-chart-legend">
      {props.series.map((s, i) => (
        <li class="ui-legend-item">
          <svg class="ui-legend-swatch" viewBox="0 0 20 4" width="20" height="4" aria-hidden="true" focusable="false">
            <line class={`ui-legend-line ${seriesClass(i)}`} x1="0" y1="2" x2="20" y2="2" />
          </svg>
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/** Legend for bars and donuts: a colour dot, the name and an optional value. */
export function DotLegend(props: { items: ReadonlyArray<{ label: string; value?: string }> }) {
  return (
    <ul class="ui-chart-legend">
      {props.items.map((s, i) => (
        <li class="ui-legend-item">
          <span class={`ui-legend-dot ${seriesClass(i)}`} aria-hidden="true"></span>
          <span class="ui-legend-label">{s.label}</span>
          {s.value !== undefined ? (
            <>
              {' '}
              <span class="ui-legend-value">{s.value}</span>
            </>
          ) : (
            ''
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The chart's numbers as a real table behind a native disclosure, so the data is available without colour, without
 * a pointer and without JavaScript.
 */
export function ChartDataTable(props: {
  caption: string;
  firstColumn: string;
  columns: readonly string[];
  rows: ReadonlyArray<{ label: string; values: ReadonlyArray<number | string> }>;
  format?: ValueFormat;
}) {
  const format = props.format ?? ((n: number) => formatNumber(n, 2));
  return (
    <details class="ui-chart-data">
      <summary>Show data table</summary>
      <div class="ui-table-scroll">
        <table class="ui-table">
          <caption>{props.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{props.firstColumn}</th>
              {props.columns.map((c) => (
                <th scope="col" class="ui-align-end">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((r) => (
              <tr>
                <th scope="row">{r.label}</th>
                {r.values.map((v) => (
                  <td class="ui-align-end">{typeof v === 'number' ? format(v) : v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Y axis labels as HTML (they do not stretch with the SVG), top tick first. */
export function YAxis(props: { ticks: readonly number[]; format: ValueFormat }) {
  return (
    <ul class="ui-chart-y" aria-hidden="true">
      {[...props.ticks].reverse().map((t) => (
        <li>{props.format(t)}</li>
      ))}
    </ul>
  );
}

/** Shown instead of a chart without data. */
export function ChartEmpty(props: { title: string; text?: Child }) {
  return (
    <div class="ui-chart ui-chart-empty">
      <EmptyState
        icon="layout-dashboard"
        title={`${props.title}: no data`}
        text={props.text ?? 'No data for this period yet.'}
      />
    </div>
  );
}

/** Label of the i-th data point (falls back to its position). */
export const labelAt = (labels: readonly string[], i: number) => labels[i] ?? String(i + 1);
