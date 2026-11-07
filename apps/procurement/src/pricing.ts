/**
 * Pure pricing functions: which validity is in force on a date, which quantity scale line applies, and per-unit
 * normalisation. SAP mock applies the same rules when it prices a purchase order; Procurement app uses them to show the
 * approver the expected price before the TESTRUN and to compare organizations and plants.
 */

export interface ValidityWindow {
  ConditionValidityStartDate: string;
  ConditionValidityEndDate: string;
}

/**
 * The validity in force on `date` (YYYY-MM-DD, inclusive bounds). SAP mock delimits the old validity when a new one
 * starts, so there are no overlaps; if there were, the latest start wins.
 */
export function effectiveOn<T extends ValidityWindow>(validities: readonly T[], date: string): T | undefined {
  let best: T | undefined;
  for (const v of validities) {
    if (v.ConditionValidityStartDate > date || v.ConditionValidityEndDate < date) continue;
    if (!best || v.ConditionValidityStartDate > best.ConditionValidityStartDate) best = v;
  }
  return best;
}

/** One quantity scale line: from `quantity` on, `rate` applies (per price unit of the condition). */
export interface ScaleLine {
  quantity: number;
  rate: number;
}

export interface ScalePrice {
  /** Rate per price unit of the condition. */
  rate: number;
  /** The applied scale line; undefined when the base rate applies. */
  line?: ScaleLine;
}

/**
 * Rate for an order quantity: the scale line with the largest quantity <= the order quantity. Below the first scale
 * line (or without lines) the base rate of the validity applies – that is how SAP mock prices it, and the seeded
 * scales start at 1 PC with the base rate anyway.
 */
export function scalePrice(baseRate: number, lines: readonly ScaleLine[], orderQuantity: number): ScalePrice {
  let line: ScaleLine | undefined;
  for (const l of lines) if (l.quantity <= orderQuantity && (!line || l.quantity > line.quantity)) line = l;
  return line ? { rate: line.rate, line } : { rate: baseRate };
}

/** Price per one unit of quantity, e.g. 13.10 per 100 PC -> 0.131. */
export function perUnit(price: number, priceUnit: number): number {
  return price / (priceUnit > 0 ? priceUnit : 1);
}

/** Problems with proposed scale lines, in plain English (empty = fine). Quantities must be positive and ascending. */
export function scaleProblems(lines: readonly ScaleLine[], max = 10): string[] {
  const out: string[] = [];
  if (lines.length > max) out.push(`At most ${max} scale lines are allowed; you sent ${lines.length}.`);
  lines.forEach((l, i) => {
    if (!(l.quantity > 0) || !(l.rate > 0))
      out.push(`Scale line ${i + 1}: quantity and price must be greater than zero.`);
    if (i > 0 && !(l.quantity > lines[i - 1]!.quantity))
      out.push(`Scale line ${i + 1}: quantities must be ascending (${lines[i - 1]!.quantity} then ${l.quantity}).`);
  });
  return out;
}

/** Indexes of the cheapest entries per currency (no exchange rates: prices are only compared within a currency). */
export function cheapestPerCurrency(rows: ReadonlyArray<{ currency: string; perUnit?: number }>): Set<number> {
  const best = new Map<string, { i: number; p: number }>();
  rows.forEach((r, i) => {
    if (r.perUnit === undefined || !Number.isFinite(r.perUnit)) return;
    const b = best.get(r.currency);
    if (!b || r.perUnit < b.p - 1e-12) best.set(r.currency, { i, p: r.perUnit });
  });
  const out = new Set<number>();
  rows.forEach((r, i) => {
    const b = best.get(r.currency);
    if (b && r.perUnit !== undefined && Math.abs(r.perUnit - b.p) <= 1e-12) out.add(i);
  });
  return out;
}
