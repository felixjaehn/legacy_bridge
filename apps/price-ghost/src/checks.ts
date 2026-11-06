/**
 * Pure checks for Price Ghost: sender authenticity (SPF/DKIM/domain), quotes from the mail, dates, deviation.
 * A failed hard check rejects the proposal; traffic-light checks are shown to the approver.
 */
import type { Header, ParsedMail } from './mime.ts';

export type Light = 'green' | 'amber' | 'red';

/** One line on the approval screen. `reason` is written by Price Ghost, never copied from the mail as text. */
export interface Check {
  id: string;
  label: string;
  status: Light;
  reason: string;
}

export interface Supplier {
  id: string;
  name: string;
  /** Mail domains this supplier sends price mails from. */
  domains: string[];
}

/** Thrown for proposals that must not reach a human at all. The message tells the agent what to fix. */
export class ProposalRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProposalRejected';
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Sender checks

export interface AuthResult {
  method: string;
  result: string;
  props: Record<string, string>;
}

/**
 * Parses the topmost `Authentication-Results` header added by our own receiving server (authserv-id).
 * Headers with another authserv-id, or further down, can be written by the sender and are ignored.
 */
export function trustedAuthResults(headers: Header[], authServId: string): AuthResult[] | undefined {
  const h = headers.find((x) => x.name.toLowerCase() === 'authentication-results');
  if (!h) return undefined;
  const value = h.value.replace(/\([^)]*\)/g, ' ');
  const [id = '', ...parts] = value.split(';');
  if (id.trim().split(/\s+/)[0]?.toLowerCase() !== authServId.toLowerCase()) return undefined;
  const out: AuthResult[] = [];
  for (const part of parts) {
    const m = /^\s*([a-z0-9-]+)\s*=\s*([a-z]+)(.*)$/i.exec(part);
    if (!m) continue;
    const props: Record<string, string> = {};
    for (const p of m[3]!.matchAll(/([a-z0-9-]+\.[a-z0-9-]+)\s*=\s*("[^"]*"|\S+)/gi))
      props[p[1]!.toLowerCase()] = p[2]!.replace(/^"|"$/g, '').toLowerCase();
    out.push({ method: m[1]!.toLowerCase(), result: m[2]!.toLowerCase(), props });
  }
  return out;
}

const domainOf = (v: string | undefined) => (v ? (v.includes('@') ? v.slice(v.lastIndexOf('@') + 1) : v) : undefined);
const aligned = (d: string | undefined, from: string) => Boolean(d) && (d === from || from.endsWith(`.${d}`));

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** A known supplier domain that `domain` imitates (small edit distance or the same name with extra parts). */
export function lookalikeOf(domain: string, suppliers: Supplier[]): { supplier: Supplier; domain: string } | undefined {
  for (const s of suppliers)
    for (const d of s.domains) {
      const label = d.split('.')[0]!;
      if (domain !== d && (levenshtein(domain, d) <= 2 || (label.length >= 4 && domain.includes(label))))
        return { supplier: s, domain: d };
    }
  return undefined;
}

export interface SenderAssessment {
  fromAddress?: string;
  fromDomain?: string;
  supplier?: Supplier;
  checks: Check[];
}

export function assessSender(mail: ParsedMail, o: { suppliers: Supplier[]; authServId: string }): SenderAssessment {
  const from = mail.from?.domain;
  const checks: Check[] = [];
  const results = trustedAuthResults(mail.headers, o.authServId);
  const pick = (method: string) => (results ?? []).filter((r) => r.method === method);
  const noTrusted = `no Authentication-Results from the receiving server ${o.authServId}; the sender cannot be verified`;

  if (!from) {
    checks.push({ id: 'sender-domain', label: 'Sender domain', status: 'red', reason: 'the mail has no From address' });
    return { checks };
  }

  const spf = pick('spf')[0];
  const spfDomain = domainOf(spf?.props['smtp.mailfrom']);
  checks.push(
    !results || !spf
      ? { id: 'spf', label: 'SPF', status: 'amber', reason: results ? 'no SPF result recorded' : noTrusted }
      : spf.result === 'pass' && aligned(spfDomain, from)
        ? { id: 'spf', label: 'SPF', status: 'green', reason: `spf=pass for ${spfDomain}` }
        : spf.result === 'pass'
          ? {
              id: 'spf',
              label: 'SPF',
              status: 'amber',
              reason: `spf=pass for ${spfDomain ?? 'an unknown domain'}, which does not match the From domain ${from}`,
            }
          : ['fail', 'softfail', 'permerror'].includes(spf.result)
            ? {
                id: 'spf',
                label: 'SPF',
                status: 'red',
                reason: `spf=${spf.result}: the sending server is not allowed for ${spfDomain ?? from}`,
              }
            : { id: 'spf', label: 'SPF', status: 'amber', reason: `spf=${spf.result}` },
  );

  const dkims = pick('dkim');
  const dkimPass = dkims.find((r) => r.result === 'pass' && aligned(r.props['header.d'], from));
  checks.push(
    !results || !dkims.length
      ? { id: 'dkim', label: 'DKIM', status: 'amber', reason: results ? 'no DKIM signature' : noTrusted }
      : dkimPass
        ? { id: 'dkim', label: 'DKIM', status: 'green', reason: `dkim=pass, signed by ${dkimPass.props['header.d']}` }
        : dkims.some((r) => r.result === 'pass')
          ? {
              id: 'dkim',
              label: 'DKIM',
              status: 'red',
              reason: `dkim=pass only for ${dkims.find((r) => r.result === 'pass')?.props['header.d'] ?? 'another domain'}, not for ${from}`,
            }
          : {
              id: 'dkim',
              label: 'DKIM',
              status: dkims.some((r) => ['fail', 'permerror'].includes(r.result)) ? 'red' : 'amber',
              reason: `dkim=${dkims.map((r) => r.result).join(',')}`,
            },
  );

  const supplier = o.suppliers.find((s) => s.domains.includes(from));
  const look = supplier ? undefined : lookalikeOf(from, o.suppliers);
  checks.push(
    supplier
      ? {
          id: 'sender-domain',
          label: 'Sender domain',
          status: 'green',
          reason: `${from} belongs to supplier ${supplier.id} (${supplier.name})`,
        }
      : {
          id: 'sender-domain',
          label: 'Sender domain',
          status: 'red',
          reason: look
            ? `${from} looks like ${look.domain} (${look.supplier.name}) but is a different domain`
            : `${from} is not a mail domain of any supplier in the supplier master`,
        },
  );
  return { fromAddress: mail.from!.address, fromDomain: from, ...(supplier ? { supplier } : {}), checks };
}

// ---------------------------------------------------------------------------------------------------------------
// Quotes

/** Whitespace-normalised text for verbatim comparison. */
export const normalizeText = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim();

/** All numbers a sentence can mean, with the text they were read from: `13.10`, `13,10`, `1,000.50`, `1.000,50`. */
export function numberTokens(s: string): Array<{ text: string; values: number[] }> {
  const out: Array<{ text: string; values: number[] }> = [];
  for (const [tok] of s.matchAll(/\d[\d.,]*\d|\d/g)) {
    const values = new Set<number>();
    const seps = [...tok.matchAll(/[.,]/g)].map((m) => m[0]);
    if (!seps.length) values.add(Number(tok));
    else if (new Set(seps).size === 2) {
      const dec = tok[Math.max(tok.lastIndexOf('.'), tok.lastIndexOf(','))]!;
      const other = dec === '.' ? ',' : '.';
      values.add(Number(tok.split(other).join('').replace(dec, '.')));
    } else {
      const sep = seps[0]!;
      const groups = tok.split(sep);
      if (groups.length === 2) values.add(Number(groups.join('.'))); // decimal separator
      if (groups.slice(1).every((g) => g.length === 3)) values.add(Number(groups.join(''))); // thousands
    }
    out.push({ text: tok, values: [...values].filter(Number.isFinite) });
  }
  return out;
}

export const numbersIn = (s: string): number[] => [...new Set(numberTokens(s).flatMap((t) => t.values))];

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

function iso(y: number, m: number, d: number): string | undefined {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return dt.toISOString().slice(0, 10);
}

/** Dates in a sentence with their text: 2026-12-01, 1 December 2026, December 1, 2026, 01.12.2026. */
export function dateTokens(s: string): Array<{ text: string; iso: string }> {
  const out: Array<{ text: string; iso: string }> = [];
  const add = (text: string, v: string | undefined) => {
    if (v) out.push({ text, iso: v });
  };
  const monthNo = (name: string) => MONTHS.findIndex((x) => x.startsWith(name.toLowerCase().slice(0, 3))) + 1;
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m[0], iso(+m[1]!, +m[2]!, +m[3]!));
  for (const m of s.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g)) add(m[0], iso(+m[3]!, +m[2]!, +m[1]!));
  const month = `(${MONTHS.join('|')}|${MONTHS.map((x) => x.slice(0, 3)).join('|')})\\.?`;
  for (const m of s.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${month}\\s+(\\d{4})\\b`, 'gi')))
    add(m[0], iso(+m[3]!, monthNo(m[2]!), +m[1]!));
  for (const m of s.matchAll(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi')))
    add(m[0], iso(+m[3]!, monthNo(m[1]!), +m[2]!));
  return out;
}

export const datesIn = (s: string): string[] => [...new Set(dateTokens(s).map((t) => t.iso))];

const SYMBOLS: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY' };

export function currencyTokens(s: string): Array<{ text: string; code: string }> {
  const out = [...s.matchAll(/\b[A-Z]{3}\b/g)].map((m) => ({ text: m[0], code: m[0] }));
  for (const [sym, code] of Object.entries(SYMBOLS)) if (s.includes(sym)) out.push({ text: sym, code });
  return out;
}

export const currenciesIn = (s: string): string[] => [...new Set(currencyTokens(s).map((t) => t.code))];

const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a));

export interface ProposalValues {
  newPrice: number;
  currency: string;
  priceUnit: number;
  validFrom: string;
}

export type QuoteField = keyof ProposalValues;

const MIN_QUOTE = 8;

/**
 * Checks that every quote is in the mail (whitespace-normalised) and contains its value. Throws ProposalRejected.
 * `match` is the text in the quote that states the value (highlighted on the approval screen).
 */
export function checkQuotes(
  mailText: string,
  values: ProposalValues,
  quotes: Record<QuoteField, string>,
): Array<{ field: QuoteField; value: string; quote: string }> {
  const text = normalizeText(mailText);
  const fields: QuoteField[] = ['newPrice', 'currency', 'priceUnit', 'validFrom'];
  return fields.map((field) => {
    const quote = normalizeText(quotes[field] ?? '');
    if (quote.length < MIN_QUOTE)
      throw new ProposalRejected(
        `The quote for ${field} is too short. Copy the full sentence from the mail that states the ${field}.`,
      );
    if (!text.includes(quote))
      throw new ProposalRejected(
        `The quote for ${field} does not appear in mail text. Copy the sentence exactly as it is written in the mail (read it with read_price_mail).`,
      );
    const unitWord = /\b(per (piece|unit|item)|each)\b/i.exec(quote)?.[0];
    const match =
      field === 'newPrice'
        ? numberTokens(quote).find((t) => t.values.some((n) => sameNumber(n, values.newPrice)))?.text
        : field === 'priceUnit'
          ? (numberTokens(quote).find((t) => t.values.some((n) => sameNumber(n, values.priceUnit)))?.text ??
            (values.priceUnit === 1 ? unitWord : undefined))
          : field === 'currency'
            ? currencyTokens(quote).find((t) => t.code === values.currency)?.text
            : dateTokens(quote).find((t) => t.iso === values.validFrom)?.text;
    if (!match)
      throw new ProposalRejected(
        `The quote for ${field} does not contain the value ${String(values[field])}. Use the sentence that states this value, or correct the value.`,
      );
    return { field, value: match, quote };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Dates and deviation

export function checkValidFrom(validFrom: string, today: string): void {
  const [y, m, d] = validFrom.split('-').map(Number);
  if (!iso(y!, m!, d!))
    throw new ProposalRejected(`validFrom ${validFrom} is not a valid date. Use the format YYYY-MM-DD.`);
  if (validFrom < today)
    throw new ProposalRejected(
      `validFrom ${validFrom} is in the past (today is ${today}). Price conditions can only start today or later; ask the supplier for a new date.`,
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

export function deviation(
  current: { price: number; priceUnit: number; currency: string; quantityUnit: string },
  proposed: { price: number; priceUnit: number },
  threshold: number,
): Deviation {
  const cur = current.price / (current.priceUnit || 1);
  const next = proposed.price / (proposed.priceUnit || 1);
  const ratio = cur > 0 ? (next - cur) / cur : Number.POSITIVE_INFINITY;
  const above = !(Math.abs(ratio) <= threshold);
  const pct = (r: number) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)} %`;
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
