/**
 * Number formatting for dashboards (KPI values, axis ticks, deltas). Pure functions, locale en-US, never throw.
 * Values that are not finite print as `n/a` so a broken data point never produces an empty label.
 */

export const NOT_AVAILABLE = 'n/a';

const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const SCIENTIFIC = new Intl.NumberFormat('en-US', { notation: 'scientific', maximumFractionDigits: 1 });

/** Normalises -0 to 0 so labels never read "-0". */
const clean = (n: number) => (Object.is(n, -0) ? 0 : n);

/** Short label for axes and KPI cards: 1234 -> "1.2K", 1250000 -> "1.3M". Huge values switch to "1E300". */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return NOT_AVAILABLE;
  const v = clean(n);
  const text = Math.abs(v) >= 1e15 ? SCIENTIFIC.format(v) : COMPACT.format(v);
  return text === '-0' ? '0' : text;
}

/** Full number with thousands separators, e.g. for table cells: 1234567 -> "1,234,567". */
export function formatNumber(n: number, digits = 0): string {
  if (!Number.isFinite(n)) return NOT_AVAILABLE;
  const d = Math.max(0, Math.min(20, Math.trunc(digits)));
  const text = new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(clean(n));
  return text === '-0' ? '0' : text;
}

/** Ratio as a percentage with a fixed number of digits: 0.125 -> "12.5%". */
export function formatPercent(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return NOT_AVAILABLE;
  const d = Math.max(0, Math.min(20, Math.trunc(digits)));
  const fmt = new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  const text = Math.abs(ratio) >= 1e13 ? `${SCIENTIFIC.format(clean(ratio) * 100)}%` : fmt.format(clean(ratio));
  return text.startsWith('-') && /^-0(\.0*)?%$/.test(text) ? text.slice(1) : text;
}

export type DeltaDirection = 'up' | 'down' | 'flat';

export interface Delta {
  direction: DeltaDirection;
  /** Change relative to the previous value, or null when there is no meaningful base (previous 0). */
  ratio: number | null;
  /** Plain-English sentence for screen readers, e.g. "up 12.5% vs previous period". */
  text: string;
  /** Short visible label, e.g. "+12.5%". */
  short: string;
}

/** Change between two periods in plain English. Previous 0 is handled without dividing by zero. */
export function formatDelta(current: number, previous: number, opts: { comparison?: string } = {}): Delta {
  const comparison = opts.comparison ?? 'vs previous period';
  if (!Number.isFinite(current) || !Number.isFinite(previous))
    return { direction: 'flat', ratio: null, text: 'no comparison available', short: NOT_AVAILABLE };
  const direction: DeltaDirection = current > previous ? 'up' : current < previous ? 'down' : 'flat';
  if (direction === 'flat') return { direction, ratio: 0, text: `no change ${comparison}`, short: '0%' };
  const ratio = previous === 0 ? null : (current - previous) / Math.abs(previous);
  if (ratio === null || !Number.isFinite(ratio))
    return {
      direction,
      ratio: null,
      text: `${direction} from ${formatCompact(previous)} to ${formatCompact(current)} ${comparison}`,
      short: 'new',
    };
  const pct = formatPercent(Math.abs(ratio));
  const sign = direction === 'up' ? '+' : '-';
  if (pct === formatPercent(0))
    return { direction, ratio, text: `${direction} less than 0.1% ${comparison}`, short: `${sign}<0.1%` };
  return { direction, ratio, text: `${direction} ${pct} ${comparison}`, short: `${sign}${pct}` };
}
