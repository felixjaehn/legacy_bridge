/**
 * Payee Check: SOAP 1.1 verification-of-payee mock (document/literal), invented data.
 * Deliberately independent of @legacy-bridge/adapter-soap (own XML handling) so contract tests are not circular.
 */
import { readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { Hono } from 'hono';
import { PARTICIPATING_BANKS, seedAccounts, type Account } from './data.ts';

export const SERVICE_PATH = '/payee-check/VerificationService';
export const NAMESPACE = 'urn:legacy-bridge:payee-check:1';
export const WSDL_FILE = new URL('../../../legacy/payee-check.wsdl', import.meta.url);
const SOAP_ENV = 'http://schemas.xmlsoap.org/soap/envelope/';

export type VerificationResult = 'MATCH' | 'CLOSE_MATCH' | 'NO_MATCH' | 'NOT_POSSIBLE';

export interface PayeeCheckOptions {
  /** Require basic auth with this technical user (optional, like a real bank gateway). */
  credentials?: { user: string; password: string };
}

/** One answered check (kept in memory so tests and the demo can see what was asked). */
export interface Check {
  checkId: string;
  result: VerificationResult;
}

type Node = string | { [k: string]: Node | Node[] };

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
});

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const el = (name: string, value: string | undefined) =>
  value === undefined ? '' : `<pc:${name}>${esc(value)}</pc:${name}>`;
const str = (n: Node | Node[] | undefined): string | undefined => {
  const v = Array.isArray(n) ? n[0] : n;
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof v['#text'] === 'string') return v['#text'];
  return v === undefined ? undefined : '';
};

function envelope(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="${SOAP_ENV}" xmlns:pc="${NAMESPACE}">
  <soap:Body>${body}</soap:Body>
</soap:Envelope>`;
}

class Fault extends Error {
  constructor(
    readonly faultcode: 'Client' | 'Server' | 'VersionMismatch',
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function faultXml(f: Fault): string {
  return envelope(`<soap:Fault>
    <faultcode>soap:${f.faultcode}</faultcode>
    <faultstring>${esc(f.message)}</faultstring>
    <detail><pc:PayeeCheckFault>${el('code', f.code)}${el('message', f.message)}</pc:PayeeCheckFault></detail>
  </soap:Fault>`);
}

/** ISO 13616 mod-97 over the rearranged IBAN. */
export function ibanChecksumValid(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 ? String(code - 55) : ch;
    for (const d of digits) rest = (rest * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rest === 1;
}

/** Plain-English reason why an IBAN is malformed, or undefined if it is well-formed. Never quotes the value. */
export function ibanProblem(raw: string): string | undefined {
  const iban = raw.replace(/ /g, '').toUpperCase();
  if (!iban) return 'The IBAN is empty. Pass the IBAN of the account to check.';
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))
    return 'The IBAN is not valid: it must start with a two-letter country code and two check digits, followed by 11 to 30 letters or digits. Check it for typing errors; nothing was verified.';
  if (!ibanChecksumValid(iban))
    return 'The IBAN is not valid: its check digits do not match (mod-97). Check it for typing errors; nothing was verified.';
  return undefined;
}

/** Lowercase, without accents, punctuation and repeated spaces. */
export function normaliseName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length]!;
}

/** MATCH for the same normalised name; CLOSE_MATCH for swapped words or up to two typing differences. */
export function compareNames(given: string, onRecord: string): 'MATCH' | 'CLOSE_MATCH' | 'NO_MATCH' {
  const a = normaliseName(given);
  const b = normaliseName(onRecord);
  if (a === b) return 'MATCH';
  const sorted = (s: string) => s.split(' ').sort().join(' ');
  if (sorted(a) === sorted(b)) return 'CLOSE_MATCH';
  if (Math.min(a.length, b.length) >= 4 && distance(a, b) <= 2) return 'CLOSE_MATCH';
  return 'NO_MATCH';
}

export function createPayeeCheck(opts: PayeeCheckOptions = {}) {
  const accounts: Account[] = seedAccounts();
  const checks: Check[] = [];
  const wsdl = () => readFileSync(WSDL_FILE, 'utf8');

  const verify = (req: Record<string, Node>): string => {
    const iban = (str(req.iban) ?? '').replace(/ /g, '').toUpperCase();
    const problem = ibanProblem(iban);
    if (problem) throw new Fault('Client', problem, 'INVALID_IBAN');
    const name = str(req.accountHolderName) ?? '';
    if (!normaliseName(name))
      throw new Fault(
        'Client',
        'accountHolderName is empty. Pass the name of the account holder as you know it.',
        'INVALID_INPUT',
      );
    const checkId = `VOP${String(checks.length + 1).padStart(6, '0')}`;
    let result: VerificationResult;
    let suggestedName: string | undefined;
    if (!PARTICIPATING_BANKS.includes(iban.slice(4, 8))) result = 'NOT_POSSIBLE';
    else {
      const account = accounts.find((a) => a.iban === iban);
      result = account ? compareNames(name, account.holder) : 'NO_MATCH';
      if (result === 'CLOSE_MATCH') suggestedName = account!.holder;
    }
    checks.push({ checkId, result });
    return `<pc:VerifyPayeeResponse>${el('checkId', checkId)}${el('result', result)}${el('suggestedName', suggestedName)}</pc:VerifyPayeeResponse>`;
  };

  const handlers: Record<string, (req: Record<string, Node>) => string> = { VerifyPayeeRequest: verify };

  const authorised = (header: string | undefined): boolean => {
    if (!opts.credentials) return true;
    const expected = Buffer.from(
      `Basic ${Buffer.from(`${opts.credentials.user}:${opts.credentials.password}`).toString('base64')}`,
    );
    const got = Buffer.from(header ?? '');
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const app = new Hono();
  const xml = { 'content-type': 'text/xml; charset=utf-8' };

  app.get('/', (c) => c.text(`Payee Check SOAP mock. WSDL: ${SERVICE_PATH}?wsdl`));
  app.get(SERVICE_PATH, (c) => {
    if (c.req.query('wsdl') === undefined)
      return c.text(`Send SOAP 1.1 POST requests here. WSDL: ${SERVICE_PATH}?wsdl`);
    return c.body(wsdl(), 200, xml);
  });
  app.post(SERVICE_PATH, async (c) => {
    if (!authorised(c.req.header('authorization'))) return c.text('Unauthorized', 401, { 'www-authenticate': 'Basic' });
    try {
      if (!/text\/xml/i.test(c.req.header('content-type') ?? ''))
        throw new Fault('VersionMismatch', 'SOAP 1.1 requests must use Content-Type text/xml', 'WRONG_CONTENT_TYPE');
      let doc: Record<string, Node>;
      try {
        doc = parser.parse(await c.req.text(), true) as Record<string, Node>;
      } catch {
        throw new Fault('Client', 'The request is not well-formed XML', 'MALFORMED');
      }
      const env = doc.Envelope;
      const body = env && typeof env === 'object' ? (env as Record<string, Node>).Body : undefined;
      if (!body || typeof body !== 'object')
        throw new Fault('Client', 'The request is not a SOAP envelope', 'MALFORMED');
      const name = Object.keys(body).find((k) => !k.startsWith('@_') && k !== '#text');
      const handler = name ? handlers[name] : undefined;
      if (!name || !handler)
        throw new Fault('Client', `Unknown operation ${name ?? '(empty body)'}`, 'UNKNOWN_OPERATION');
      const action = (c.req.header('soapaction') ?? '').replace(/^"|"$/g, '');
      const expected = `${NAMESPACE}#${name.replace(/Request$/, '')}`;
      if (action && action !== expected)
        throw new Fault('Client', `SOAPAction ${action} does not match ${expected}`, 'WRONG_ACTION');
      const req = (body as Record<string, Node>)[name];
      return c.body(envelope(handler(req && typeof req === 'object' ? (req as Record<string, Node>) : {})), 200, xml);
    } catch (e) {
      const f = e instanceof Fault ? e : new Fault('Server', 'Internal error in the Payee Check mock', 'INTERNAL');
      return c.body(faultXml(f), 500, xml);
    }
  });

  return { app, accounts, checks };
}
