/**
 * Pure checks for Payroll app proposals. A failed hard check rejects the proposal before a human is asked;
 * traffic-light checks are shown to the approver. No function here puts a clear salary, name or IBAN into a
 * reason text: callers pass placeholders where a value must be named.
 */

export type Light = 'green' | 'amber' | 'red';

/** One line on the approval screen. `reason` is written by the Payroll app from target-system data, never by the agent. */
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

/** 2026-12-01 -> 20261201 (PIC 9(8) in the copybooks). */
export const isoToYmd = (iso: string): number => Number(iso.replace(/-/g, ''));

/** 20261201 -> 2026-12-01; undefined for values that are not a date. */
export function ymdToIso(ymd: number): string | undefined {
  const s = String(ymd).padStart(8, '0');
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return isIsoDate(iso) ? iso : undefined;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function checkEffectiveDate(date: string, today: string): Check {
  if (!isIsoDate(date))
    throw new ProposalRejected(`effectiveDate ${date} is not a valid date. Use the format YYYY-MM-DD.`);
  if (date < today)
    throw new ProposalRejected(
      `effectiveDate ${date} is in the past (today is ${today}). Payroll changes take effect today or later; use today or a later date.`,
    );
  return { id: 'effective-date', label: 'Effective date', status: 'green', reason: `${date} is not in the past` };
}

/** IBAN without spaces, upper case. */
export const normaliseIban = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase();

/** ISO 13616 mod-97 check of an IBAN (already normalised). */
export function ibanChecksumValid(iban: string): boolean {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const v = /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const digit of v) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/** Plain-English problem with a new IBAN, or undefined. The message never repeats the IBAN. */
export function ibanProblem(iban: string): string | undefined {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))
    return 'The new IBAN is not an IBAN: it needs a two-letter country code, two check digits and 11 to 30 letters or digits. Ask the employee for the IBAN exactly as printed by the bank.';
  if (!ibanChecksumValid(iban))
    return 'The check digits of the new IBAN do not match (mod-97). It was probably mistyped. Ask the employee to send it again.';
  return undefined;
}

/** Plain-English problem with a BIC (8 or 11 characters), or undefined. */
export function bicProblem(bic: string): string | undefined {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)
    ? undefined
    : 'The new BIC is not a BIC: it has 8 or 11 letters and digits (bank, country, location, optional branch). Ask the employee for the BIC of the new account.';
}

export type PayeeResult = 'MATCH' | 'CLOSE_MATCH' | 'NO_MATCH' | 'NOT_POSSIBLE';

export interface PayeeVerdict {
  check: Check;
  requiresSecondApproval: boolean;
}

/**
 * Verification of payee: MATCH is green, CLOSE_MATCH and NOT_POSSIBLE need a second approver, NO_MATCH (and any
 * answer we do not know) is refused before anyone is asked. `holder` and `suggested` are placeholders.
 */
export function payeeVerdict(
  r: { result: string; checkId: string; suggestedName?: string },
  holder: string,
): PayeeVerdict {
  const ref = `check ${r.checkId}`;
  switch (r.result as PayeeResult) {
    case 'MATCH':
      return {
        check: {
          id: 'payee-check',
          label: 'Verification of payee',
          status: 'green',
          reason: `MATCH: the payee's bank confirms that the account belongs to ${holder} (${ref})`,
        },
        requiresSecondApproval: false,
      };
    case 'CLOSE_MATCH':
      return {
        check: {
          id: 'payee-check',
          label: 'Verification of payee',
          status: 'amber',
          reason: `CLOSE_MATCH: the payee's bank has the account holder as ${r.suggestedName ?? 'a similar name'}, not exactly ${holder} (${ref}); a second approver is required`,
        },
        requiresSecondApproval: true,
      };
    case 'NOT_POSSIBLE':
      return {
        check: {
          id: 'payee-check',
          label: 'Verification of payee',
          status: 'amber',
          reason: `NOT_POSSIBLE: the payee's bank does not take part in verification of payee, so the account holder could not be confirmed (${ref}); a second approver is required`,
        },
        requiresSecondApproval: true,
      };
    case 'NO_MATCH':
      throw new ProposalRejected(
        `Verification of payee refused the change: the payee's bank reports that the account holder name does not match the new IBAN (NO_MATCH, ${ref}). Nothing was proposed. Ask the employee to confirm the IBAN and the account holder in writing; a changed bank account is a common fraud pattern.`,
      );
    default:
      throw new ProposalRejected(
        `Verification of payee returned an unknown answer (${ref}). Nothing was proposed. Try again later or ask payroll to check the payee by phone.`,
      );
  }
}

/** A name as banks compare it loosely: Unicode-normalised, lower case, single spaces. */
export const normaliseName = (v: string): string => v.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The new account must belong to the employee: the verified holder is compared with the employee's name and the
 * holder on record. Anyone else (a partner, a joint account, or a fraudster's account with a genuine MATCH) is
 * amber and needs a second approver. `holderPh` and `employeePh` are placeholders.
 */
export function accountHolderCheck(
  holder: string,
  ownNames: readonly string[],
  holderPh: string,
  employeePh: string,
): PayeeVerdict {
  const own = ownNames.map(normaliseName).filter(Boolean);
  if (own.includes(normaliseName(holder)))
    return {
      check: {
        id: 'account-holder',
        label: 'Account holder',
        status: 'green',
        reason: `the new account holder ${holderPh} is the employee`,
      },
      requiresSecondApproval: false,
    };
  return {
    check: {
      id: 'account-holder',
      label: 'Account holder',
      status: 'amber',
      reason: `the new account holder ${holderPh} is not the employee ${employeePh} and not the holder on record, so the salary would go to someone else's account; a second approver is required and should confirm it with the employee in writing`,
    },
    requiresSecondApproval: true,
  };
}

/** A master record changed within `days` days: a fresh change of bank details then needs a second approver. */
export function recentChange(lastChangeYmd: number, today: string, days: number): PayeeVerdict {
  const last = ymdToIso(lastChangeYmd);
  if (!last)
    return {
      check: {
        id: 'recent-change',
        label: 'Last master change',
        status: 'amber',
        reason: 'the date of the last master change cannot be read; a second approver is required',
      },
      requiresSecondApproval: true,
    };
  const ago = daysBetween(last, today);
  const recent = ago >= 0 && ago < days;
  return {
    check: {
      id: 'recent-change',
      label: 'Last master change',
      status: recent ? 'amber' : 'green',
      reason: recent
        ? `the master record was changed ${ago} day(s) ago (${last}), within ${days} days; a second approver is required`
        : `the master record was last changed on ${last}, more than ${days} days ago`,
    },
    requiresSecondApproval: recent,
  };
}

/** "4850.00" -> 485000. Throws for anything that is not a decimal with at most two places. */
export function toCents(s: string): number {
  const m = /^(-?)(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s.trim());
  if (!m) throw new ProposalRejected('A salary must be a decimal number with at most two decimals, such as 4850.00.');
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || '0');
  return m[1] ? -cents : cents;
}

/** 485000 -> "4850.00" */
export const formatCents = (c: number): string =>
  `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;

/** New monthly salary in cents from a percent change (rounded half up to the cent). */
export const applyPercent = (oldCents: number, percent: number): number =>
  Math.round((oldCents * (100 + percent)) / 100 + 1e-9);

export const pct = (r: number): string => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)} %`;

/** Largest monthly salary PIC S9(7)V99 can hold. */
export const MAX_SALARY_CENTS = 999_999_999;

export interface SalaryLine {
  oldCents: number;
  newCents: number;
}

export interface SalaryAssessment {
  /** (new - old) / old per line. */
  ratios: number[];
  /** Per line: above the percent limit. */
  above: boolean[];
  totalDeltaCents: number;
  totalAbove: boolean;
  requiresSecondApproval: boolean;
}

/** Percent limit per employee and total monthly delta limit (in cents) for one request. */
export function assessSalaries(
  lines: readonly SalaryLine[],
  percentLimit: number,
  totalLimit: number,
): SalaryAssessment {
  const ratios = lines.map((l) => (l.oldCents > 0 ? (l.newCents - l.oldCents) / l.oldCents : Number.POSITIVE_INFINITY));
  const above = ratios.map((r) => !(Math.abs(r) <= percentLimit + 1e-9));
  const totalDeltaCents = lines.reduce((s, l) => s + Math.abs(l.newCents - l.oldCents), 0);
  const totalAbove = totalDeltaCents > Math.round(totalLimit * 100);
  return {
    ratios,
    above,
    totalDeltaCents,
    totalAbove,
    requiresSecondApproval: totalAbove || above.some(Boolean),
  };
}
