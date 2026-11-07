import { createHmac } from 'node:crypto';
import { canonicalJson, type FieldSensitivity } from '@legacy-bridge/audit-log';
import type { DataCategory } from '@legacy-bridge/ir';

/** Placeholder prefix per IR data category, e.g. person-name → [[PERSON_7f3a]]. */
export const CATEGORY_LABELS: Record<DataCategory, string> = {
  'person-identifier': 'PERSONID',
  'person-name': 'PERSON',
  contact: 'CONTACT',
  address: 'ADDRESS',
  'bank-account': 'BANK',
  'payment-card': 'CARD',
  compensation: 'SALARY',
  'tax-id': 'TAXID',
  'social-security-id': 'SSN',
  'birth-date': 'DOB',
  health: 'HEALTH',
  credential: 'SECRET',
  amount: 'AMOUNT',
  currency: 'CURRENCY',
  unit: 'UNIT',
  quantity: 'QUANTITY',
  date: 'DATE',
  identifier: 'ID',
  text: 'TEXT',
  other: 'PII',
};

export const MIN_HEX = 4;
export const MAX_HEX = 8;

/** `[[LABEL_hex]]`: an upper-case label and 4–8 lower-case hex digits. */
export const PLACEHOLDER_RE = /\[\[([A-Z][A-Z0-9]{1,15})_([0-9a-f]{4,8})\]\]/g;
const WHOLE_RE = new RegExp(`^${PLACEHOLDER_RE.source}$`);

export function labelFor(category: string | undefined, sensitivity?: FieldSensitivity): string {
  const known = category ? CATEGORY_LABELS[category as DataCategory] : undefined;
  if (known) return known;
  if (category && /^[A-Z][A-Z0-9]{1,15}$/.test(category)) return category;
  return sensitivity === 'secret' ? 'SECRET' : 'PII';
}

export function formatPlaceholder(label: string, hex: string): string {
  if (!/^[A-Z][A-Z0-9]{1,15}$/.test(label)) throw new Error(`Invalid placeholder label "${label}".`);
  if (!/^[0-9a-f]{4,8}$/.test(hex)) throw new Error(`Invalid placeholder hex "${hex}".`);
  return `[[${label}_${hex}]]`;
}

/** The label and hex of a string that is exactly one placeholder, otherwise undefined. */
export function parsePlaceholder(s: string): { label: string; hex: string } | undefined {
  const m = WHOLE_RE.exec(s);
  return m ? { label: m[1]!, hex: m[2]! } : undefined;
}

/** Every placeholder inside a text, in order. */
export function findPlaceholders(text: string): Array<{ placeholder: string; start: number; end: number }> {
  return [...text.matchAll(PLACEHOLDER_RE)].map((m) => ({
    placeholder: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Full HMAC-SHA-256 (hex) of label and value under the session key; callers take 4–8 hex digits of it. */
export function placeholderDigest(key: Uint8Array, label: string, value: unknown): string {
  return createHmac('sha256', key)
    .update(`${label}\u0000${canonicalJson(value ?? null)}`)
    .digest('hex');
}
