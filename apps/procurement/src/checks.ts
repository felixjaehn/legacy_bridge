/**
 * Pure checks for the Procurement app proposals. A failed hard check rejects the proposal before a human is asked;
 * traffic-light checks are shown to the approver.
 */

export type Light = 'green' | 'amber' | 'red';

/** One line on the approval screen. `reason` is written by the Procurement app from target-system data, never by the agent. */
export interface Check {
  id: string;
  label: string;
  status: Light;
  reason: string;
}

/** Thrown for proposals that must not reach a human at all. The message tells the agent what to fix. */
export class ProposalRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProposalRejected';
  }
}

export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function checkValidFrom(validFrom: string, today: string): void {
  if (!isIsoDate(validFrom))
    throw new ProposalRejected(`validFrom ${validFrom} is not a valid date. Use the format YYYY-MM-DD.`);
  if (validFrom < today)
    throw new ProposalRejected(
      `validFrom ${validFrom} is in the past (today is ${today}). Price conditions can only start today or later; use today or a later date.`,
    );
}

export interface Deviation {
  current: number;
  proposed: number;
  /** (proposed - current) / current, per one unit of quantity. */
  ratio: number;
  aboveThreshold: boolean;
  check: Check;
}

const pct = (r: number) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)} %`;

/** Deviation per unit: `price / priceUnit` is compared, so "13.10 per 100" and "0.131 per 1" are equal. */
export function deviation(
  current: { price: number; priceUnit: number; currency: string; quantityUnit: string },
  proposed: { price: number; priceUnit: number },
  threshold: number,
): Deviation {
  const cur = current.price / (current.priceUnit || 1);
  const next = proposed.price / (proposed.priceUnit || 1);
  const ratio = cur > 0 ? (next - cur) / cur : Number.POSITIVE_INFINITY;
  const above = !(Math.abs(ratio) <= threshold + 1e-9);
  const base = `${pct(ratio)} compared with the current price of ${current.price} ${current.currency} per ${current.priceUnit} ${current.quantityUnit}`;
  return {
    current: cur,
    proposed: next,
    ratio,
    aboveThreshold: above,
    check: {
      id: 'deviation',
      label: 'Price deviation',
      status: above ? 'amber' : 'green',
      reason: above
        ? `${base}; above the ${(threshold * 100).toFixed(0)} % threshold, so a second approver is required`
        : `${base}; within the ${(threshold * 100).toFixed(0)} % threshold`,
    },
  };
}

/** Prices are entered with at most two decimals (like CURR 11,2 on the purchase order). */
export function hasAtMostTwoDecimals(n: number): boolean {
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}
