import { formatCompact, formatPercent } from './format.ts';

/**
 * Pure chart geometry for server-rendered SVG charts. No DOM, no randomness: the same data always gives the same
 * path data, so pages are reproducible and testable. Every coordinate is clamped into the box it is drawn in.
 */

/** Plot area inside an SVG viewBox. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Domain {
  min: number;
  max: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const STEPS = [1, 2, 5, 10];
/** Two decimals are plenty for a viewBox and keep the markup short. */
const round = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};
const clamp = (n: number, lo: number, hi: number) => (Number.isNaN(n) ? lo : Math.min(hi, Math.max(lo, n)));
/** Removes floating point noise such as 0.30000000000000004 without merging distinct ticks. */
const tidy = (n: number) => {
  const r = Number(n.toPrecision(14));
  return Object.is(r, -0) ? 0 : r;
};

/**
 * "Nice" axis ticks (1, 2 or 5 times a power of ten) that cover [min, max], strictly ascending, at most count + 2
 * ticks. Meant for values up to about 1e15 in size; values that are not finite give [0, 1].
 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  const n = Math.min(100, Math.max(1, Math.trunc(Number.isFinite(count) ? count : 5)));
  const size = Math.max(Math.abs(lo), Math.abs(hi));
  // Subnormal values: a step this small cannot be represented, so use the unit interval around zero.
  if (size < 1e-200) return lo < 0 && hi > 0 ? [-1, 0, 1] : lo < 0 ? [-1, 0] : [0, 1];
  if (!Number.isFinite(hi - lo)) return [lo, hi];
  if (hi - lo <= size * 1e-9) {
    lo -= size / 2;
    hi += size / 2;
  }
  const rough = (hi - lo) / n;
  let exp = Math.floor(Math.log10(rough));
  let i = STEPS.findIndex((s) => s * 10 ** exp >= rough * (1 - 1e-12));
  if (i < 0) i = STEPS.length - 1;
  // Each round makes the step larger, so this ends after a few rounds; the cap only guards against surprises.
  for (let attempt = 0; attempt < 64; attempt++) {
    const step = STEPS[i]! * 10 ** exp;
    let first = Math.floor(lo / step);
    let last = Math.ceil(hi / step);
    while (tidy(first * step) > lo) first--;
    while (tidy(last * step) < hi) last++;
    if (last - first + 1 <= n + 2) {
      const ticks: number[] = [];
      for (let k = first; k <= last; k++) ticks.push(tidy(k * step));
      return ticks;
    }
    i++;
    if (i >= STEPS.length - 1) {
      i = 0;
      exp++;
    }
  }
  return [lo, hi];
}

/** Smallest and largest finite value, or [0, 1] when there is none. */
export function extent(values: readonly number[]): Domain {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values)
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  return min <= max ? { min, max } : { min: 0, max: 1 };
}

/** Position 0..1 of a value in the domain (0.5 when the domain is empty or the value is not comparable). */
function position(v: number, d: Domain): number {
  const span = d.max - d.min;
  if (!(span > 0) || !Number.isFinite(span)) return 0.5;
  const t = (v - d.min) / span;
  return Number.isNaN(t) ? 0.5 : clamp(t, 0, 1);
}

/**
 * Points of a series spread evenly over the box width; the highest value is at the top. `slots` is the number of x
 * positions shared by all series of a chart (default: this series' length), so a shorter series keeps point i on
 * label i instead of being stretched across the whole width.
 */
export function seriesPoints(
  values: readonly number[],
  box: Box,
  domain: Domain = extent(values),
  slots = values.length,
): Array<[number, number]> {
  const n = Math.max(values.length, Number.isFinite(slots) ? Math.floor(slots) : 0);
  return values.map((v, i) => {
    const x = n === 1 ? box.x + box.width / 2 : box.x + (i / (n - 1)) * box.width;
    const y = box.y + box.height - position(v, domain) * box.height;
    return [clamp(round(x), box.x, box.x + box.width), clamp(round(y), box.y, box.y + box.height)];
  });
}

/** SVG path data of a line through the series, e.g. "M0 40L50 20L100 0". Empty series give "". */
export function linePath(values: readonly number[], box: Box, domain?: Domain, slots?: number): string {
  return seriesPoints(values, box, domain, slots)
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`)
    .join('');
}

/** Closed area under the line down to the bottom of the box. */
export function areaPath(values: readonly number[], box: Box, domain?: Domain, slots?: number): string {
  const pts = seriesPoints(values, box, domain, slots);
  if (!pts.length) return '';
  const bottom = clamp(round(box.y + box.height), box.y, box.y + box.height);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join('');
  return `${line}L${pts.at(-1)![0]} ${bottom}L${pts[0]![0]} ${bottom}Z`;
}

/** Domain for bars: always includes the zero line. */
const barDomain = (values: readonly number[]): Domain => {
  const e = extent(values);
  return { min: Math.min(0, e.min), max: Math.max(0, e.max) };
};

/** Clamped y coordinate of a value inside the box. */
const yOf = (v: number, box: Box, d: Domain) =>
  clamp(round(box.y + box.height - position(v, d) * box.height), box.y, box.y + box.height);

/**
 * Vertical bars in equal slots across the box; each bar starts at the zero line (downwards for negative values).
 * `gap` is the share of a slot left empty (0..0.9, default 0.3).
 */
export function barGeometry(values: readonly number[], box: Box, opts: { domain?: Domain; gap?: number } = {}): Rect[] {
  const d = opts.domain ?? barDomain(values);
  const gap = clamp(opts.gap ?? 0.3, 0, 0.9);
  const slot = values.length ? box.width / values.length : 0;
  const zero = yOf(0, box, d);
  return values.map((v, i) => {
    const x = clamp(round(box.x + i * slot + (slot * gap) / 2), box.x, box.x + box.width);
    const width = clamp(round(slot * (1 - gap)), 0, box.x + box.width - x);
    const y = yOf(Number.isFinite(v) ? v : 0, box, d);
    return { x, y: Math.min(y, zero), width, height: Math.abs(zero - y) };
  });
}

/** Total per index of several series (negative and non-finite values count as 0). */
export function stackTotals(series: ReadonlyArray<readonly number[]>): number[] {
  const n = Math.max(0, ...series.map((s) => s.length));
  return Array.from({ length: n }, (_, i) =>
    series.reduce((sum, s) => sum + (Number.isFinite(s[i]) && s[i]! > 0 ? s[i]! : 0), 0),
  );
}

/** Stacked bars: one layer of rectangles per series, bottom to top. Negative values count as 0. */
export function stackedBarGeometry(
  series: ReadonlyArray<readonly number[]>,
  box: Box,
  opts: { domain?: Domain; gap?: number } = {},
): Rect[][] {
  const totals = stackTotals(series);
  const d = opts.domain ?? barDomain(totals);
  const base = barGeometry(totals, box, { domain: d, ...(opts.gap === undefined ? {} : { gap: opts.gap }) });
  const running = totals.map(() => 0);
  return series.map((s) =>
    totals.map((_, i) => {
      const v = Number.isFinite(s[i]) && s[i]! > 0 ? s[i]! : 0;
      const bottom = yOf(running[i]!, box, d);
      running[i]! += v;
      const top = yOf(running[i]!, box, d);
      return { x: base[i]!.x, y: top, width: base[i]!.width, height: Math.max(0, bottom - top) };
    }),
  );
}

/**
 * Widths 0..100 for a bar list in a `viewBox="0 0 100 1"`. Scaled to `max`, or to the largest value when `max` is
 * missing or not positive. Negative and non-finite values give 0.
 */
export function barListWidths(values: readonly number[], max?: number): number[] {
  const top =
    max !== undefined && Number.isFinite(max) && max > 0 ? max : Math.max(0, ...values.filter(Number.isFinite));
  return values.map((v) => (top > 0 && Number.isFinite(v) && v > 0 ? clamp(round((v / top) * 100), 0, 100) : 0));
}

export interface Arc {
  /** Angles in radians, clockwise from 12 o'clock. */
  start: number;
  end: number;
  /** Share of the total, 0..1. */
  share: number;
  value: number;
}

/** Donut segments in order, clockwise from the top. Negative and non-finite values count as 0. */
export function donutArcs(values: readonly number[]): Arc[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((s, v) => s + v, 0);
  let angle = 0;
  return clean.map((value, i) => {
    const share = total > 0 && Number.isFinite(total) ? value / total : 0;
    const start = Math.min(angle, 2 * Math.PI);
    // The last positive segment closes the circle exactly, whatever the rounding on the way.
    const isLast = total > 0 && clean.slice(i + 1).every((v) => v === 0) && value > 0;
    angle = isLast ? 2 * Math.PI : Math.min(2 * Math.PI, start + share * 2 * Math.PI);
    return { start, end: angle, share, value };
  });
}

export interface Ring {
  cx: number;
  cy: number;
  /** Outer and inner radius. */
  r: number;
  inner: number;
}

const polar = (ring: Ring, radius: number, angle: number) =>
  `${round(ring.cx + radius * Math.sin(angle))} ${round(ring.cy - radius * Math.cos(angle))}`;

function segment(ring: Ring, start: number, end: number): string {
  const large = end - start > Math.PI ? 1 : 0;
  return (
    `M${polar(ring, ring.r, start)}` +
    `A${ring.r} ${ring.r} 0 ${large} 1 ${polar(ring, ring.r, end)}` +
    `L${polar(ring, ring.inner, end)}` +
    `A${ring.inner} ${ring.inner} 0 ${large} 0 ${polar(ring, ring.inner, start)}Z`
  );
}

/** SVG path of a donut segment. A full ring is drawn as two halves (one arc cannot start and end at one point). */
export function arcPath(arc: Arc, ring: Ring): string {
  const sweep = arc.end - arc.start;
  if (!(sweep > 0)) return '';
  if (sweep >= 2 * Math.PI - 1e-9) {
    const mid = arc.start + Math.PI;
    return segment(ring, arc.start, mid) + segment(ring, mid, arc.start + 2 * Math.PI);
  }
  return segment(ring, arc.start, arc.end);
}

/** Plain-English facts about a series without its name: "14 points, from 120 to 340, last value 310". */
export function describeValues(values: readonly number[], format: (n: number) => string = formatCompact): string {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return 'no data';
  if (values.length === 1) return `1 point, value ${format(values[0]!)}`;
  const e = extent(finite);
  return `${values.length} points, from ${format(e.min)} to ${format(e.max)}, last value ${format(values.at(-1)!)}`;
}

/** Plain-English summary of one series for an aria-label: "Calls, 14 points, from 120 to 340, last value 310". */
export function describeSeries(
  name: string,
  values: readonly number[],
  format: (n: number) => string = formatCompact,
): string {
  return `${name}, ${describeValues(values, format)}`;
}

/** Summary of several series: "Calls, 2 series. Allowed: 5 points, .... Blocked: 5 points, ....". */
export function describeMultiSeries(
  name: string,
  series: ReadonlyArray<{ name: string; values: readonly number[] }>,
  format: (n: number) => string = formatCompact,
): string {
  if (series.length === 1) return describeSeries(name, series[0]!.values, format);
  return [
    `${name}, ${series.length} series.`,
    ...series.map((s) => `${s.name}: ${describeValues(s.values, format)}.`),
  ].join(' ');
}

/** Plain-English summary of parts of a whole: "Calls by system, 3 parts: SAP 600 (50.0%), ...". */
export function describeParts(
  name: string,
  parts: ReadonlyArray<{ label: string; value: number }>,
  format: (n: number) => string = formatCompact,
): string {
  const arcs = donutArcs(parts.map((p) => p.value));
  const list = parts.map((p, i) => `${p.label} ${format(p.value)} (${formatPercent(arcs[i]!.share)})`).join(', ');
  return `${name}, ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}: ${list}`;
}
