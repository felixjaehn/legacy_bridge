import { canonicalJson } from '@legacy-bridge/audit-log';
import { CATEGORY_LABELS } from './placeholder.ts';
import type { DataCategory } from '@legacy-bridge/ir';

/** How a masked value looks on a screen for humans (the approval screen). Never used for the audit log. */
export type DisplayKind = 'iban' | 'email' | 'phone' | 'card' | 'amount' | 'secret' | 'generic';

const STARS = '*****';

/** Placeholder label (IBAN, EMAIL, SALARY, …) or IR data category (bank-account, …) → display rule. */
export function displayKind(labelOrCategory: string | undefined, value: string): DisplayKind {
  const label = CATEGORY_LABELS[labelOrCategory as DataCategory] ?? labelOrCategory ?? '';
  switch (label) {
    case 'IBAN':
    case 'BANK':
      return IBAN_SHAPE.test(compact(value)) ? 'iban' : 'generic';
    case 'EMAIL':
      return EMAIL_SHAPE.test(value) ? 'email' : 'generic';
    case 'CONTACT':
      return EMAIL_SHAPE.test(value) ? 'email' : PHONE_SHAPE.test(value) ? 'phone' : 'generic';
    case 'PHONE':
      return 'phone';
    case 'CARD':
      return 'card';
    case 'SALARY':
      return 'amount';
    case 'SECRET':
      return 'secret';
    default:
      return 'generic';
  }
}

const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();
const IBAN_SHAPE = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/;
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+$/;
const PHONE_SHAPE = /^\+?[0-9][0-9 ()./-]{4,}$/;

const tail = (s: string, n: number) => s.slice(Math.max(0, s.length - n));

function maskByKind(kind: DisplayKind, s: string): string {
  switch (kind) {
    case 'iban': {
      // Country and check digits plus the last four, the middle as three fixed groups (hides the length too).
      const c = compact(s);
      return `${c.slice(0, 4)} **** **** **** ${tail(c, 4)}`;
    }
    case 'email': {
      const at = s.lastIndexOf('@');
      return `${s[0]}***@${s.slice(at + 1)}`;
    }
    case 'phone': {
      const digits = s.replace(/[^0-9]/g, '');
      return digits.length > 6 ? `*******${tail(digits, 3)}` : STARS;
    }
    case 'card': {
      const digits = s.replace(/[^0-9]/g, '');
      return digits.length > 8 ? `**** **** **** ${tail(digits, 4)}` : STARS;
    }
    case 'amount': {
      const currency = /\b([A-Z]{3})\b/.exec(s)?.[1];
      return currency ? `${STARS} ${currency}` : STARS;
    }
    case 'secret':
      return '********';
    case 'generic':
      return s.length > 4 ? `${STARS}${tail(s, 2)}` : STARS;
  }
}

/**
 * The masked form of a sensitive value for the approval screen, e.g. `DE89 **** **** **** 3000` for an IBAN,
 * `j***@example.test` for an e-mail address, `*******567` for a phone number, `***** EUR` for a salary and
 * `*****42` for anything else. The result never contains the whole value; if a rule would leak it (odd input),
 * only stars are shown.
 */
export function maskForDisplay(value: unknown, labelOrCategory?: string): string {
  if (value === null || value === undefined || value === '') return '(empty)';
  const s = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : canonicalJson(value);
  const masked = maskByKind(displayKind(labelOrCategory, s), s);
  return masked.includes(s) || compact(masked).includes(compact(s)) ? STARS : masked;
}
