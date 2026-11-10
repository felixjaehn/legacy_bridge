import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatCompact, formatDelta, formatNumber, formatPercent } from '../src/index.ts';

describe('formatCompact', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [7, '7'],
    [999, '999'],
    [1234, '1.2K'],
    [300000, '300K'],
    [1250000, '1.3M'],
    [-1234, '-1.2K'],
    [2.5e9, '2.5B'],
    [0.25, '0.3'],
  ])('%d -> %s', (n, text) => {
    expect(formatCompact(n)).toBe(text);
  });

  it('prints a plain placeholder for values that are not finite', () => {
    expect(formatCompact(Number.NaN)).toBe('n/a');
    expect(formatCompact(Number.POSITIVE_INFINITY)).toBe('n/a');
    expect(formatCompact(Number.NEGATIVE_INFINITY)).toBe('n/a');
  });

  it('switches to scientific notation for huge values so the label stays short', () => {
    expect(formatCompact(1e300)).toBe('1E300');
    expect(formatCompact(1e300).length).toBeLessThan(10);
  });

  it('PBT: never throws and never returns an empty string for any double', () => {
    fc.assert(
      fc.property(fc.double(), (n) => {
        const s = formatCompact(n);
        expect(typeof s).toBe('string');
        expect(s.length).toBeGreaterThan(0);
        expect(s.length).toBeLessThanOrEqual(12);
      }),
    );
  });
});

describe('formatNumber and formatPercent', () => {
  it('groups thousands in en-US and keeps a placeholder for non-finite values', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(12.345, 2)).toBe('12.35');
    expect(formatNumber(Number.NaN)).toBe('n/a');
  });

  it('formats ratios as percentages', () => {
    expect(formatPercent(0.125)).toBe('12.5%');
    expect(formatPercent(0.125, 0)).toBe('13%');
    expect(formatPercent(1)).toBe('100.0%');
    expect(formatPercent(-0.05)).toBe('-5.0%');
    expect(formatPercent(Number.NaN)).toBe('n/a');
  });

  it('PBT: formatPercent never throws and never returns an empty string', () => {
    fc.assert(
      fc.property(fc.double(), fc.integer({ min: 0, max: 4 }), (n, d) => {
        expect(formatPercent(n, d).length).toBeGreaterThan(0);
      }),
    );
  });
});

describe('formatDelta', () => {
  it('describes a rise in plain English', () => {
    expect(formatDelta(112.5, 100)).toEqual({
      direction: 'up',
      ratio: 0.125,
      text: 'up 12.5% vs previous period',
      short: '+12.5%',
    });
  });

  it('describes a fall and no change', () => {
    expect(formatDelta(80, 100)).toMatchObject({
      direction: 'down',
      ratio: -0.2,
      text: 'down 20.0% vs previous period',
    });
    expect(formatDelta(80, 100).short).toBe('-20.0%');
    expect(formatDelta(5, 5)).toEqual({
      direction: 'flat',
      ratio: 0,
      text: 'no change vs previous period',
      short: '0%',
    });
  });

  it('takes the comparison label as an option', () => {
    expect(formatDelta(110, 100, { comparison: 'vs last week' }).text).toBe('up 10.0% vs last week');
  });

  it('handles a previous value of 0 without dividing by zero', () => {
    expect(formatDelta(42, 0)).toEqual({
      direction: 'up',
      ratio: null,
      text: 'up from 0 to 42 vs previous period',
      short: 'new',
    });
    expect(formatDelta(0, 0).direction).toBe('flat');
    expect(formatDelta(-3, 0).direction).toBe('down');
  });

  it('uses the absolute previous value so a negative base does not flip the sign', () => {
    const d = formatDelta(-50, -100);
    expect(d.direction).toBe('up');
    expect(d.ratio).toBe(0.5);
  });

  it('says so when the change rounds to less than the shown precision', () => {
    expect(formatDelta(100.0001, 100).text).toBe('up less than 0.1% vs previous period');
  });

  it('gives up politely for values that are not finite', () => {
    expect(formatDelta(Number.NaN, 1)).toEqual({
      direction: 'flat',
      ratio: null,
      text: 'no comparison available',
      short: 'n/a',
    });
  });

  it('PBT: direction matches the sign of current - previous', () => {
    fc.assert(
      fc.property(
        fc.double({ noNaN: true, noDefaultInfinity: true }),
        fc.double({ noNaN: true, noDefaultInfinity: true }),
        (current, previous) => {
          const d = formatDelta(current, previous);
          const expected = current > previous ? 'up' : current < previous ? 'down' : 'flat';
          expect(d.direction).toBe(expected);
          expect(d.text.length).toBeGreaterThan(0);
          if (d.ratio !== null) expect(Number.isNaN(d.ratio)).toBe(false);
        },
      ),
    );
  });
});
