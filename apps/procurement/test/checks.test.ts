import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  cheapestPerCurrency,
  checkValidFrom,
  deviation,
  effectiveOn,
  hasAtMostTwoDecimals,
  loadConfig,
  perUnit,
  scalePrice,
  scaleProblems,
} from '../src/index.ts';

describe('config', () => {
  it('loads the two targets (OData info records, RFC purchasing) and the Procurement app policies', () => {
    const { config, inforecord, purchasing, policies } = loadConfig();
    expect(inforecord.ir.system.id).toBe('inforecord');
    expect(purchasing.ir.system.id).toBe('purchasing');
    expect(policies.join('\n')).toContain('procurement-buyers');
    expect(config.deviationThreshold).toBeGreaterThan(0);
  });
});

describe('dates and deviation', () => {
  it('rejects past and invalid validFrom dates', () => {
    expect(() => checkValidFrom('2026-11-05', '2026-11-06')).toThrow(/in the past \(today is 2026-11-06\)/);
    expect(() => checkValidFrom('2026-02-30', '2026-01-01')).toThrow(/not a valid date/);
    expect(() => checkValidFrom('2026-11-06', '2026-11-06')).not.toThrow();
  });

  it('compares per unit and flags deviations above the threshold', () => {
    const cur = { price: 12.4, priceUnit: 100, currency: 'EUR', quantityUnit: 'PC' };
    expect(deviation(cur, { price: 13.1, priceUnit: 100 }, 0.1)).toMatchObject({ aboveThreshold: false });
    const high = deviation(cur, { price: 14.5, priceUnit: 100 }, 0.1);
    expect(high.aboveThreshold).toBe(true);
    expect(high.check).toMatchObject({ status: 'amber' });
    expect(high.check.reason).toMatch(/\+16\.9 %.*second approver/);
    expect(deviation(cur, { price: 0.131, priceUnit: 1 }, 0.1).aboveThreshold).toBe(false);
  });

  it('PBT: the deviation does not depend on how the price unit is written (per-unit normalisation)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 1, max: 1000 }),
        (curCents, newCents, unit, k) => {
          const cur = { price: curCents / 100, priceUnit: unit, currency: 'EUR', quantityUnit: 'PC' };
          const a = deviation(cur, { price: newCents / 100, priceUnit: unit }, 0.1);
          const b = deviation(cur, { price: (newCents / 100) * k, priceUnit: unit * k }, 0.1);
          expect(Math.abs(a.ratio - b.ratio)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(a.ratio)));
          const p1 = perUnit(newCents / 100, unit);
          const p2 = perUnit((newCents / 100) * k, unit * k);
          expect(Math.abs(p1 - p2)).toBeLessThanOrEqual(1e-12 * Math.max(1, p1));
        },
      ),
    );
  });

  it('accepts at most two decimals', () => {
    expect(hasAtMostTwoDecimals(13.1)).toBe(true);
    expect(hasAtMostTwoDecimals(13.105)).toBe(false);
  });
});

describe('pricing', () => {
  const v = (from: string, to: string, id: string) => ({
    ConditionValidityStartDate: from,
    ConditionValidityEndDate: to,
    id,
  });

  it('picks the validity in force on a date; the latest start wins', () => {
    const vs = [v('2026-01-01', '2026-11-30', 'a'), v('2026-12-01', '9999-12-31', 'b')];
    expect(effectiveOn(vs, '2026-11-30')?.id).toBe('a');
    expect(effectiveOn(vs, '2026-12-01')?.id).toBe('b');
    expect(effectiveOn(vs, '2025-12-31')).toBeUndefined();
    expect(
      effectiveOn([v('2026-01-01', '9999-12-31', 'old'), v('2026-06-01', '9999-12-31', 'new')], '2026-07-01')?.id,
    ).toBe('new');
  });

  it('uses the largest scale line not above the quantity, and the base price below the first line', () => {
    const lines = [
      { quantity: 1, rate: 12.4 },
      { quantity: 500, rate: 12 },
      { quantity: 1000, rate: 11.5 },
    ];
    expect(scalePrice(12.4, lines, 499).rate).toBe(12.4);
    expect(scalePrice(12.4, lines, 500).rate).toBe(12);
    expect(scalePrice(12.4, lines, 5000)).toEqual({ rate: 11.5, line: { quantity: 1000, rate: 11.5 } });
    expect(scalePrice(9, [{ quantity: 100, rate: 8 }], 50)).toEqual({ rate: 9 });
  });

  const scale = fc
    .uniqueArray(fc.integer({ min: 1, max: 100_000 }), { minLength: 1, maxLength: 8 })
    .map((qs) => qs.sort((a, b) => a - b))
    .chain((qs) =>
      // Prices fall (or stay) with the quantity, like real quantity scales.
      fc.array(fc.integer({ min: 0, max: 500 }), { minLength: qs.length, maxLength: qs.length }).map((drops) => {
        let rate = 100_000;
        return qs.map((quantity, i) => ({ quantity, rate: (rate -= drops[i]!) / 100 }));
      }),
    );

  it('PBT: the scale price is always the base price or one of the scale lines', () => {
    fc.assert(
      fc.property(scale, fc.integer({ min: 1, max: 200_000 }), (lines, qty) => {
        const base = 1001;
        const p = scalePrice(base, lines, qty);
        if (p.line) {
          expect(lines).toContainEqual(p.line);
          expect(p.rate).toBe(p.line.rate);
          expect(p.line.quantity).toBeLessThanOrEqual(qty);
          expect(lines.some((l) => l.quantity <= qty && l.quantity > p.line!.quantity)).toBe(false);
        } else {
          expect(p.rate).toBe(base);
          expect(lines.every((l) => l.quantity > qty)).toBe(true);
        }
      }),
    );
  });

  it('PBT: the applied scale line is monotone in the quantity (more never selects an earlier line)', () => {
    fc.assert(
      fc.property(scale, fc.integer({ min: 1, max: 100_000 }), fc.integer({ min: 0, max: 100_000 }), (lines, q, d) => {
        const a = scalePrice(1001, lines, q);
        const b = scalePrice(1001, lines, q + d);
        expect(b.line?.quantity ?? 0).toBeGreaterThanOrEqual(a.line?.quantity ?? 0);
        // With falling scale prices (all below the base price), ordering more never makes a unit more expensive.
        expect(b.rate).toBeLessThanOrEqual(a.rate);
      }),
    );
  });

  it('validates proposed scale lines in plain English', () => {
    expect(scaleProblems([{ quantity: 1, rate: 2 }])).toEqual([]);
    expect(
      scaleProblems([
        { quantity: 10, rate: 2 },
        { quantity: 5, rate: 1 },
      ])[0],
    ).toMatch(/ascending/);
    expect(scaleProblems([{ quantity: 0, rate: 2 }])[0]).toMatch(/greater than zero/);
  });

  it('marks the cheapest per currency only', () => {
    const rows = [
      { currency: 'EUR', perUnit: 0.124 },
      { currency: 'USD', perUnit: 0.132 },
      { currency: 'EUR', perUnit: 0.12 },
      { currency: 'USD' },
    ];
    expect([...cheapestPerCurrency(rows)].sort()).toEqual([1, 2]);
  });
});
