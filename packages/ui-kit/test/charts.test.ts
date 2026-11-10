import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Box,
  arcPath,
  areaPath,
  barGeometry,
  barListWidths,
  describeSeries,
  donutArcs,
  linePath,
  niceTicks,
  seriesPoints,
  stackedBarGeometry,
} from '../src/index.ts';

const BOX: Box = { x: 0, y: 0, width: 100, height: 40 };
const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
const series = fc.array(finite, { minLength: 1, maxLength: 60 });
const box = fc
  .record({
    x: fc.integer({ min: 0, max: 50 }),
    y: fc.integer({ min: 0, max: 50 }),
    width: fc.integer({ min: 1, max: 1000 }),
    height: fc.integer({ min: 1, max: 1000 }),
  })
  .map((b): Box => b);

/** Every number in SVG path data. */
const pathNumbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? []).map(Number);
const pathPairs = (d: string) => {
  const n = pathNumbers(d);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
  return out;
};
const inside = (b: Box, [x, y]: [number, number]) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;

describe('niceTicks', () => {
  it.each([
    [0, 340, 4, [0, 100, 200, 300, 400]],
    [0, 300000, 3, [0, 100000, 200000, 300000]],
    [0, 1, 5, [0, 0.2, 0.4, 0.6, 0.8, 1]],
    [-12, 37, 5, [-20, -10, 0, 10, 20, 30, 40]],
  ])('niceTicks(%d, %d, %d)', (min, max, count, ticks) => {
    expect(niceTicks(min, max, count)).toEqual(ticks);
  });

  it('handles a flat series and swapped bounds', () => {
    const flat = niceTicks(5, 5);
    expect(flat[0]!).toBeLessThanOrEqual(5);
    expect(flat.at(-1)!).toBeGreaterThanOrEqual(5);
    expect(flat.length).toBeGreaterThanOrEqual(2);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
    expect(niceTicks(10, 0)).toEqual(niceTicks(0, 10));
  });

  it('returns a safe default for values that are not finite', () => {
    expect(niceTicks(Number.NaN, 3)).toEqual([0, 1]);
  });

  it('PBT: ticks are strictly ascending, cover [min, max] and stay within count + 2', () => {
    const bounded = fc.double({ min: -1e12, max: 1e12, noNaN: true });
    fc.assert(
      fc.property(bounded, bounded, fc.integer({ min: 1, max: 12 }), (a, b, count) => {
        const ticks = niceTicks(a, b, count);
        const [min, max] = a <= b ? [a, b] : [b, a];
        expect(ticks.length).toBeGreaterThanOrEqual(2);
        expect(ticks.length).toBeLessThanOrEqual(count + 2);
        for (let i = 1; i < ticks.length; i++) expect(ticks[i]!).toBeGreaterThan(ticks[i - 1]!);
        expect(ticks[0]!).toBeLessThanOrEqual(min);
        expect(ticks.at(-1)!).toBeGreaterThanOrEqual(max);
      }),
    );
  });

  it('PBT: tick steps are 1, 2 or 5 times a power of ten', () => {
    const bounded = fc.double({ min: -1e9, max: 1e9, noNaN: true });
    fc.assert(
      fc.property(bounded, bounded, (a, b) => {
        const ticks = niceTicks(a, b, 5);
        const step = ticks[1]! - ticks[0]!;
        const mantissa = step / 10 ** Math.floor(Math.log10(step));
        expect([1, 2, 5, 10].some((m) => Math.abs(mantissa - m) < 1e-6)).toBe(true);
      }),
    );
  });
});

describe('linePath and areaPath', () => {
  it('maps the series onto the box, highest value at the top', () => {
    expect(seriesPoints([0, 10], BOX, { min: 0, max: 10 })).toEqual([
      [0, 40],
      [100, 0],
    ]);
    expect(linePath([0, 5, 10], BOX, { min: 0, max: 10 })).toBe('M0 40L50 20L100 0');
    expect(areaPath([0, 10], BOX, { min: 0, max: 10 })).toBe('M0 40L100 0L100 40L0 40Z');
  });

  it('puts a single point in the middle and returns nothing for an empty series', () => {
    expect(seriesPoints([3], BOX)).toEqual([[50, 20]]);
    expect(linePath([], BOX)).toBe('');
    expect(areaPath([], BOX)).toBe('');
  });

  it('spreads a shorter series over a shared number of slots so it lines up with the labels', () => {
    expect(seriesPoints([0, 10], BOX, { min: 0, max: 10 }, 3)).toEqual([
      [0, 40],
      [50, 0],
    ]);
    expect(linePath([0, 10], BOX, { min: 0, max: 10 }, 5)).toBe('M0 40L25 0');
    expect(areaPath([0, 10], BOX, { min: 0, max: 10 }, 3)).toBe('M0 40L50 0L50 40L0 40Z');
    // Fewer slots than values never squeezes points outside the box.
    expect(seriesPoints([0, 5, 10], BOX, { min: 0, max: 10 }, 1)).toEqual(
      seriesPoints([0, 5, 10], BOX, { min: 0, max: 10 }),
    );
  });

  it('PBT: with shared slots, point i of any series sits at the same x', () => {
    fc.assert(
      fc.property(series, series, box, (a, b, bx) => {
        const slots = Math.max(a.length, b.length);
        const pa = seriesPoints(a, bx, undefined, slots);
        const pb = seriesPoints(b, bx, undefined, slots);
        for (let i = 0; i < Math.min(pa.length, pb.length); i++) expect(pa[i]![0]).toBe(pb[i]![0]);
      }),
    );
  });

  it('PBT: every coordinate lies inside the box for any non-empty finite series', () => {
    fc.assert(
      fc.property(series, box, (values, b) => {
        for (const d of [linePath(values, b), areaPath(values, b)])
          for (const p of pathPairs(d)) expect(inside(b, p), `${p} in ${JSON.stringify(b)}`).toBe(true);
        expect(seriesPoints(values, b)).toHaveLength(values.length);
      }),
    );
  });

  it('PBT: coordinates stay inside the box with an explicit domain the values exceed', () => {
    fc.assert(
      fc.property(series, box, finite, finite, (values, b, lo, hi) => {
        for (const p of pathPairs(linePath(values, b, { min: lo, max: hi }))) expect(inside(b, p)).toBe(true);
      }),
    );
  });
});

describe('bar geometry', () => {
  it('draws bars from the zero line in equal slots', () => {
    const bars = barGeometry([10, 5], BOX, { domain: { min: 0, max: 10 }, gap: 0.5 });
    expect(bars).toEqual([
      { x: 12.5, y: 0, width: 25, height: 40 },
      { x: 62.5, y: 20, width: 25, height: 20 },
    ]);
  });

  it('draws negative values below the zero line', () => {
    const [bar] = barGeometry([-5], BOX, { domain: { min: -10, max: 10 } });
    expect(bar!.y).toBe(20);
    expect(bar!.height).toBe(10);
  });

  it('PBT: bars never leave the box and never have a negative size', () => {
    fc.assert(
      fc.property(series, box, (values, b) => {
        for (const r of barGeometry(values, b)) {
          expect(r.width).toBeGreaterThanOrEqual(0);
          expect(r.height).toBeGreaterThanOrEqual(0);
          expect(inside(b, [r.x, r.y])).toBe(true);
          expect(inside(b, [r.x + r.width, r.y + r.height])).toBe(true);
        }
      }),
    );
  });

  it('PBT: stacked bars stay inside the box', () => {
    const counts = fc.array(fc.array(fc.double({ min: 0, max: 1e9, noNaN: true }), { minLength: 1, maxLength: 12 }), {
      minLength: 1,
      maxLength: 5,
    });
    fc.assert(
      fc.property(counts, box, (s, b) => {
        for (const layer of stackedBarGeometry(s, b))
          for (const r of layer) {
            expect(inside(b, [r.x, r.y])).toBe(true);
            expect(inside(b, [r.x + r.width, r.y + r.height])).toBe(true);
          }
      }),
    );
  });

  it('PBT: bar list widths stay within the 0..100 viewBox for any input', () => {
    fc.assert(
      fc.property(fc.array(fc.double()), fc.option(fc.double(), { nil: undefined }), (values, max) => {
        const w = barListWidths(values, max);
        expect(w).toHaveLength(values.length);
        for (const x of w) {
          expect(Number.isFinite(x)).toBe(true);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(100);
        }
      }),
    );
  });

  it('scales bar list widths to the largest value or to a given maximum', () => {
    expect(barListWidths([50, 100, 25])).toEqual([50, 100, 25]);
    expect(barListWidths([30], 60)).toEqual([50]);
    expect(barListWidths([0, 0])).toEqual([0, 0]);
  });
});

describe('donutArcs', () => {
  it('splits the circle by share, starting at the top', () => {
    const arcs = donutArcs([1, 1, 2]);
    expect(arcs.map((a) => a.share)).toEqual([0.25, 0.25, 0.5]);
    expect(arcs[0]!.start).toBe(0);
    expect(arcs[2]!.end).toBeCloseTo(2 * Math.PI, 10);
  });

  it('handles a zero total and ignores negative values', () => {
    expect(donutArcs([0, 0]).every((a) => a.start === 0 && a.end === 0 && a.share === 0)).toBe(true);
    expect(donutArcs([-5, 5]).map((a) => a.share)).toEqual([0, 1]);
  });

  it('draws a full ring as two half arcs so the SVG path is valid', () => {
    const [arc] = donutArcs([3]);
    const d = arcPath(arc!, { cx: 50, cy: 50, r: 40, inner: 28 });
    expect(d.match(/A/g)).toHaveLength(4);
    expect(arcPath({ start: 0, end: 0, share: 0, value: 0 }, { cx: 50, cy: 50, r: 40, inner: 28 })).toBe('');
  });

  it('PBT: angles are non-negative and sum to 2*pi when the total is positive', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1e12, noNaN: true }), { minLength: 1, maxLength: 20 }),
        (values) => {
          const arcs = donutArcs(values);
          const sum = arcs.reduce((s, a) => s + (a.end - a.start), 0);
          for (const a of arcs) expect(a.end - a.start).toBeGreaterThanOrEqual(0);
          if (values.reduce((s, v) => s + v, 0) > 0) expect(Math.abs(sum - 2 * Math.PI)).toBeLessThan(1e-9);
          else expect(sum).toBe(0);
        },
      ),
    );
  });

  it('PBT: arc paths stay inside the 100 by 100 viewBox', () => {
    fc.assert(
      fc.property(fc.array(fc.double(), { minLength: 1, maxLength: 20 }), (values) => {
        for (const a of donutArcs(values)) {
          const d = arcPath(a, { cx: 50, cy: 50, r: 40, inner: 28 });
          for (const x of pathNumbers(d)) expect(Number.isFinite(x)).toBe(true);
          // End points of every command: the pair for M and L, the last two numbers for A.
          for (const cmd of d.match(/[MLA][^MLAZ]*/g) ?? []) {
            const n = pathNumbers(cmd.slice(1));
            const p: [number, number] = [n.at(-2)!, n.at(-1)!];
            expect(inside({ x: 0, y: 0, width: 100, height: 100 }, p), `${cmd} in ${d}`).toBe(true);
          }
        }
      }),
    );
  });
});

describe('describeSeries', () => {
  it('summarises a series in plain English', () => {
    const values = [120, 180, 340, 310];
    expect(describeSeries('Tool calls per day', values)).toBe(
      'Tool calls per day, 4 points, from 120 to 340, last value 310',
    );
    expect(describeSeries('Empty', [])).toBe('Empty, no data');
    expect(describeSeries('One', [5])).toBe('One, 1 point, value 5');
  });
});
