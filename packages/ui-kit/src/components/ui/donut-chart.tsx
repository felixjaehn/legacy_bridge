/** @jsxImportSource hono/jsx */
import { arcPath, describeParts, donutArcs, type Ring } from '../../charts.ts';
import { formatCompact, formatPercent } from '../../format.ts';
import { ChartDataTable, ChartEmpty, DotLegend, seriesClass, type ValueFormat } from './chart-parts.tsx';

const RING: Ring = { cx: 50, cy: 50, r: 48, inner: 34 };

/**
 * Share of a whole (for example calls per legacy system): ring segments clockwise from the top in legend order, a
 * centre figure, a legend with each share and the numbers in a data table. Keep it to a few parts.
 */
export function DonutChart(props: {
  title: string;
  items: Array<{ label: string; value: number }>;
  centerValue?: string;
  centerLabel?: string;
  /** Header of the label column in the data table (default "Part"). */
  xLabel?: string;
  format?: ValueFormat;
  emptyText?: string;
}) {
  const arcs = donutArcs(props.items.map((i) => i.value));
  if (!arcs.some((a) => a.share > 0))
    return <ChartEmpty title={props.title} {...(props.emptyText ? { text: props.emptyText } : {})} />;
  const format = props.format ?? formatCompact;
  return (
    <div class="ui-chart ui-donut-chart">
      <div class="ui-donut">
        <svg
          class="ui-donut-svg"
          viewBox="0 0 100 100"
          focusable="false"
          role="img"
          aria-label={describeParts(props.title, props.items, format)}
        >
          <circle class="ui-donut-track" cx={RING.cx} cy={RING.cy} r={(RING.r + RING.inner) / 2} aria-hidden="true" />
          {arcs.map((a, i) =>
            a.share > 0 ? (
              <path class={`ui-donut-segment ${seriesClass(i)}`} d={arcPath(a, RING)} aria-hidden="true" />
            ) : (
              ''
            ),
          )}
        </svg>
        {props.centerValue ? (
          <p class="ui-donut-center">
            <span class="ui-donut-value">{props.centerValue}</span>
            {props.centerLabel ? (
              <>
                {' '}
                <span class="ui-donut-label">{props.centerLabel}</span>
              </>
            ) : (
              ''
            )}
          </p>
        ) : (
          ''
        )}
      </div>
      <DotLegend items={props.items.map((p, i) => ({ label: p.label, value: formatPercent(arcs[i]!.share) }))} />
      <ChartDataTable
        caption={props.title}
        firstColumn={props.xLabel ?? 'Part'}
        columns={['Value', 'Share']}
        rows={props.items.map((p, i) => ({ label: p.label, values: [p.value, formatPercent(arcs[i]!.share)] }))}
      />
    </div>
  );
}
