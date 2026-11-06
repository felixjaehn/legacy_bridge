/**
 * Rules-based detectors for personal data in free text. Each detector is a pure function that returns spans; no ML,
 * no network. Checksums (ISO 13616 mod-97 for IBANs, Luhn for cards) keep false positives low.
 */

/** A detected value inside a string. `label` becomes the placeholder prefix (e.g. IBAN, EMAIL). */
export interface Span {
  start: number;
  end: number;
  label: string;
  value: string;
}

/** A configurable identifier pattern (tax or social-security style numbers). */
export interface IdPattern {
  label: string;
  pattern: RegExp;
}

export interface DetectorOptions {
  /** Replaces the default identifier patterns (DEFAULT_ID_PATTERNS). */
  idPatterns?: readonly IdPattern[];
}

/** Invented-data friendly defaults: US social-security style, UK national-insurance style, German tax-number style. */
export const DEFAULT_ID_PATTERNS: readonly IdPattern[] = [
  { label: 'SSN', pattern: /\b\d{3}-\d{2}-\d{4}\b/ },
  { label: 'SSN', pattern: /\b[A-CEGHJ-PR-TW-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/ },
  { label: 'TAXID', pattern: /\b\d{2,3}\/\d{3,4}\/\d{4,5}\b/ },
];

/** ISO 13616: move the first four characters to the end, letters to numbers (A=10), remainder mod 97 must be 1. */
export function ibanValid(candidate: string): boolean {
  const s = candidate.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 ? String(code - 55) : ch;
    for (const d of digits) rest = (rest * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rest === 1;
}

/** Luhn checksum over 13 to 19 digits (spaces and dashes ignored). */
export function luhnValid(candidate: string): boolean {
  const s = candidate.replace(/[ -]/g, '');
  if (!/^\d{13,19}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    let d = s.charCodeAt(s.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const all = (re: RegExp, text: string): RegExpExecArray[] => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  return [...text.matchAll(g)];
};

/** Longest valid prefix made of whole space-separated groups (so a trailing word never hides a valid IBAN). */
function longestValid(match: string, valid: (s: string) => boolean, sep: RegExp): string | undefined {
  const parts = match.split(sep);
  for (let k = parts.length; k >= 1; k--) {
    const cut = parts.slice(0, k).join(' ');
    const original = match.slice(0, cutLength(match, sep, k));
    if (valid(cut)) return original;
  }
  return undefined;
}

function cutLength(match: string, sep: RegExp, groups: number): number {
  let seen = 0;
  for (let i = 0; i < match.length; i++) {
    if (sep.test(match[i]!)) {
      seen++;
      if (seen === groups) return i;
    }
  }
  return match.length;
}

export function detectIbans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of all(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/, text)) {
    const value = longestValid(m[0], ibanValid, / /);
    if (value) out.push({ start: m.index, end: m.index + value.length, label: 'IBAN', value });
  }
  return out;
}

export function detectEmails(text: string): Span[] {
  return all(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/, text).map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    label: 'EMAIL',
    value: m[0],
  }));
}

export function detectCards(text: string): Span[] {
  const out: Span[] = [];
  for (const m of all(/(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/, text)) {
    const value = longestValid(m[0], luhnValid, /[ -]/);
    if (value && value.replace(/[ -]/g, '').length >= 13)
      out.push({ start: m.index, end: m.index + value.length, label: 'CARD', value });
  }
  return out;
}

const digitCount = (s: string) => s.replace(/\D/g, '').length;
const DATE_LIKE = /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/;

/** `+` international form (8–15 digits) or national form with a leading 0 and at least one separator (7–13 digits). */
export function detectPhones(text: string): Span[] {
  const out: Span[] = [];
  for (const m of all(/(?<![\w+])\+\d{1,3}(?:[ .\-/]?\(?\d{1,5}\)?){2,6}(?![\w])/, text)) {
    const n = digitCount(m[0]);
    if (n >= 8 && n <= 15) out.push({ start: m.index, end: m.index + m[0].length, label: 'PHONE', value: m[0] });
  }
  for (const m of all(/(?<![\w.,/-])0\d{1,5}(?:[ \-/]\d{2,8}){1,4}(?![\w/-]|[.,]\d)/, text)) {
    const n = digitCount(m[0]);
    if (n >= 7 && n <= 13 && !DATE_LIKE.test(m[0]))
      out.push({ start: m.index, end: m.index + m[0].length, label: 'PHONE', value: m[0] });
  }
  return out;
}

export function detectIds(text: string, patterns: readonly IdPattern[] = DEFAULT_ID_PATTERNS): Span[] {
  return patterns.flatMap((p) =>
    all(p.pattern, text).map((m) => ({ start: m.index, end: m.index + m[0].length, label: p.label, value: m[0] })),
  );
}

const DATE = /(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{2,4})/;
const BIRTH_CUE = new RegExp(
  `\\b(?:born(?: on)?|DOB|d\\.o\\.b\\.|date of birth|birth ?date|birthday)\\b[\\s:=-]*(?:is |on )?${DATE.source}`,
  'i',
);

/** A date counts as a birth date only right after a cue (born, DOB, date of birth, birthday). */
export function detectBirthDates(text: string): Span[] {
  return all(BIRTH_CUE, text).map((m) => {
    const date = m[1]!;
    const end = m.index + m[0].length;
    return { start: end - date.length, end, label: 'DOB', value: date };
  });
}

/** True if the whole string is a date in a common format (used for fields categorised birth-date). */
export const isDate = (s: string): boolean => new RegExp(`^${DATE.source}$`).test(s.trim());

const PLACEHOLDER_SPAN = /\[\[[A-Z][A-Z0-9]{1,15}_[0-9a-f]{4,8}\]\]/g;

/**
 * All detector spans in `text`, without overlaps. Earlier detectors win (e-mail before IBAN before card before
 * identifiers before birth dates before phones). Existing placeholders are never touched.
 */
export function detect(text: string, o: DetectorOptions = {}): Span[] {
  const taken: Array<[number, number]> = [...text.matchAll(PLACEHOLDER_SPAN)].map((m) => [
    m.index,
    m.index + m[0].length,
  ]);
  const accepted: Span[] = [];
  const groups = [
    detectEmails(text),
    detectIbans(text),
    detectCards(text),
    detectIds(text, o.idPatterns ?? DEFAULT_ID_PATTERNS),
    detectBirthDates(text),
    detectPhones(text),
  ];
  for (const group of groups) {
    for (const s of group.sort((a, b) => a.start - b.start)) {
      if (taken.some(([a, b]) => s.start < b && a < s.end)) continue;
      taken.push([s.start, s.end]);
      accepted.push(s);
    }
  }
  return accepted.sort((a, b) => a.start - b.start);
}

/** The detector label if the whole (trimmed) string is one detected value, e.g. a bank-account field holding an IBAN. */
export function wholeValueLabel(value: string, o: DetectorOptions = {}): string | undefined {
  const t = value.trim();
  const spans = detect(t, o);
  return spans.length === 1 && spans[0]!.start === 0 && spans[0]!.end === t.length ? spans[0]!.label : undefined;
}
