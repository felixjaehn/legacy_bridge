/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { formatNumber } from '../../format.ts';

/**
 * Labelled usage meter with thresholds (for example rate-limit usage or the result cap of a query). The value text
 * and, past a threshold, the words "near the limit" or "at the limit" are always printed; the colour repeats them.
 */
export function Meter(props: {
  label: string;
  value: number;
  max: number;
  min?: number;
  /** Share of the range from which the meter warns (default 0.8). */
  warnAt?: number;
  /** Share of the range from which the meter shows the limit as reached (default 1). */
  badAt?: number;
  /** Visible value, e.g. "92 of 100 calls" (default "92 of 100"). */
  valueText?: string;
  hint?: Child;
}) {
  const min = Number.isFinite(props.min) ? props.min! : 0;
  const max = Number.isFinite(props.max) && props.max > min ? props.max : min + 1;
  const value = Number.isFinite(props.value) ? props.value : min;
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const tone = ratio >= (props.badAt ?? 1) ? 'bad' : ratio >= (props.warnAt ?? 0.8) ? 'warn' : 'ok';
  const word = tone === 'bad' ? 'at the limit' : tone === 'warn' ? 'near the limit' : '';
  const text = props.valueText ?? `${formatNumber(value)} of ${formatNumber(max)}`;
  const full = word ? `${text}, ${word}` : text;
  return (
    <div
      class={`ui-meter ui-meter-${tone}`}
      role="meter"
      aria-label={props.label}
      aria-valuenow={String(Math.min(max, Math.max(min, value)))}
      aria-valuemin={String(min)}
      aria-valuemax={String(max)}
      aria-valuetext={full}
    >
      <div class="ui-meter-head">
        <span class="ui-meter-label">{props.label}</span> <span class="ui-meter-value">{full}</span>
      </div>
      <svg class="ui-meter-svg" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <rect class="ui-meter-track" x="0" y="0" width="100" height="1" />
        <rect class="ui-meter-fill" x="0" y="0" width={Math.round(ratio * 10000) / 100} height="1" />
      </svg>
      {props.hint ? <p class="ui-meter-hint">{props.hint}</p> : ''}
    </div>
  );
}
