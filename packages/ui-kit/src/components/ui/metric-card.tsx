/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import type { Delta } from '../../format.ts';
import { Icon, type IconName } from '../../icons.tsx';
import { DeltaBadge, type PositiveDirection } from './delta.tsx';
import { Sparkline } from './sparkline.tsx';

/** Responsive grid of metric cards (one column on phones, up to four on desktops). */
export function MetricGrid(props: { label?: string; children?: Child }) {
  return (
    <div class="ui-metric-grid" {...(props.label ? { role: 'group', 'aria-label': props.label } : {})}>
      {props.children}
    </div>
  );
}

/**
 * KPI card in the Profound / Tremor manner: small muted label, large tabular number, a change against the previous
 * period and an optional trend line. Colour is only used for the change and the trend, never as the only signal.
 */
export function MetricCard(props: {
  label: string;
  value: Child;
  unit?: string;
  delta?: Delta;
  /** Which direction of the delta is good news (default 'up'). */
  positive?: PositiveDirection;
  hint?: Child;
  sparkline?: number[];
  href?: string;
  icon?: IconName;
}) {
  const label = props.href ? (
    <a class="ui-metric-label" href={props.href}>
      {props.label}
    </a>
  ) : (
    <span class="ui-metric-label">{props.label}</span>
  );
  return (
    <div class="ui-metric">
      <div class="ui-metric-head">
        {label}
        {props.icon ? (
          <span class="ui-metric-icon">
            <Icon name={props.icon} />
          </span>
        ) : (
          ''
        )}
      </div>
      <p class="ui-metric-value">
        {props.value}
        {props.unit ? <span class="ui-metric-unit"> {props.unit}</span> : ''}
      </p>
      {props.delta || props.hint ? (
        <p class="ui-metric-foot">
          {props.delta ? (
            <DeltaBadge delta={props.delta} {...(props.positive ? { positive: props.positive } : {})} />
          ) : (
            ''
          )}
          {props.delta && props.hint ? ' ' : ''}
          {props.hint ? <span class="ui-metric-hint">{props.hint}</span> : ''}
        </p>
      ) : (
        ''
      )}
      {props.sparkline?.length ? <Sparkline values={props.sparkline} class="ui-metric-spark" /> : ''}
    </div>
  );
}
