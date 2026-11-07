/**
 * Parcel Tracking – SOAP 1.1 shipment tracking mock (document/literal), invented data.
 * Deliberately independent of @legacy-bridge/adapter-soap (own XML handling) so contract tests are not circular.
 */
import { readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { Hono } from 'hono';
import { PARCEL_TRACKING_NUMBER, seedShipments, STATUSES, type Shipment } from './data.ts';

export const SERVICE_PATH = '/parcel-tracking/TrackingService';
export const NAMESPACE = 'urn:legacy-bridge:parcel-tracking:1';
export const WSDL_FILE = new URL('../../../legacy/parcel-tracking.wsdl', import.meta.url);
const SOAP_ENV = 'http://schemas.xmlsoap.org/soap/envelope/';

export interface ParcelTrackingOptions {
  /** Require basic auth with this technical user (optional, like the real carrier gateway). */
  credentials?: { user: string; password: string };
  /** Clock for the redelivery date check (YYYY-MM-DD). */
  today?: () => string;
}

export interface Redelivery {
  confirmationNumber: string;
  trackingNumber: string;
  preferredDate: string;
  note?: string;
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
const el = (name: string, value: string | number | boolean | undefined) =>
  value === undefined ? '' : `<pt:${name}>${esc(String(value))}</pt:${name}>`;
const str = (n: Node | Node[] | undefined): string | undefined => {
  const v = Array.isArray(n) ? n[0] : n;
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof v['#text'] === 'string') return v['#text'];
  return v === undefined ? undefined : '';
};

function envelope(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="${SOAP_ENV}" xmlns:pt="${NAMESPACE}">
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
    <detail><pt:TrackingFault>${el('code', f.code)}${el('message', f.message)}</pt:TrackingFault></detail>
  </soap:Fault>`);
}

function shipmentXml(s: Shipment): string {
  const a = s.deliveryAddress;
  return (
    el('trackingNumber', s.trackingNumber) +
    el('customerId', s.customerId) +
    el('orderReference', s.orderReference) +
    el('status', s.status) +
    el('pieces', s.pieces) +
    el('weightKg', s.weightKg) +
    el('insured', s.insured) +
    el('shippedOn', s.shippedOn) +
    el('estimatedDelivery', s.estimatedDelivery) +
    el('recipientName', s.recipientName) +
    `<pt:deliveryAddress>${el('street', a.street)}${el('postalCode', a.postalCode)}${el('city', a.city)}${el('country', a.country)}</pt:deliveryAddress>` +
    s.event
      .map(
        (e) =>
          `<pt:event>${el('timestamp', e.timestamp)}${el('location', e.location)}${el('status', e.status)}${el('description', e.description)}</pt:event>`,
      )
      .join('')
  );
}

const TRACKING = /^PT\d{10}$/;

export function createParcelTracking(opts: ParcelTrackingOptions = {}) {
  const shipments = seedShipments();
  const redeliveries: Redelivery[] = [];
  const today = opts.today ?? (() => new Date().toISOString().slice(0, 10));
  const wsdl = () => readFileSync(WSDL_FILE, 'utf8');

  const find = (trackingNumber: string | undefined): Shipment => {
    if (!trackingNumber || !TRACKING.test(trackingNumber))
      throw new Fault(
        'Client',
        `Tracking number "${trackingNumber ?? ''}" is not valid (expected PT + 10 digits)`,
        'INVALID_INPUT',
      );
    const s = shipments.find((x) => x.trackingNumber === trackingNumber);
    if (!s) throw new Fault('Client', `Shipment ${trackingNumber} is unknown`, 'NOT_FOUND');
    return s;
  };

  const handlers: Record<string, (req: Record<string, Node>) => string> = {
    TrackShipmentRequest(req) {
      const s = find(str(req.trackingNumber));
      if (s.trackingNumber === PARCEL_TRACKING_NUMBER)
        throw new Fault('Server', 'The sorting office is closed, tracking data is unavailable', 'SORTING_OFFICE_DOWN');
      return `<pt:TrackShipmentResponse><pt:shipment>${shipmentXml(s)}</pt:shipment></pt:TrackShipmentResponse>`;
    },
    ListShipmentsByCustomerRequest(req) {
      const customerId = str(req.customerId);
      if (!customerId) throw new Fault('Client', 'customerId is required', 'INVALID_INPUT');
      const status = str(req.status);
      if (status !== undefined && !(STATUSES as readonly string[]).includes(status))
        throw new Fault('Client', `Status "${status}" is unknown`, 'INVALID_INPUT');
      const maxRaw = str(req.maxResults);
      const max = maxRaw === undefined ? 100 : Number(maxRaw);
      if (!Number.isInteger(max) || max < 1 || max > 100)
        throw new Fault('Client', 'maxResults must be between 1 and 100', 'INVALID_INPUT');
      const rows = shipments
        .filter((s) => s.customerId === customerId && (status === undefined || s.status === status))
        .sort((a, b) => b.shippedOn.localeCompare(a.shippedOn))
        .slice(0, max);
      return `<pt:ListShipmentsByCustomerResponse>${rows.map((s) => `<pt:shipment>${shipmentXml(s)}</pt:shipment>`).join('')}</pt:ListShipmentsByCustomerResponse>`;
    },
    RequestRedeliveryRequest(req) {
      const s = find(str(req.trackingNumber));
      const preferredDate = str(req.preferredDate) ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate))
        throw new Fault('Client', 'preferredDate must be a date like 2026-12-01', 'INVALID_INPUT');
      if (preferredDate <= today()) throw new Fault('Client', 'preferredDate must be in the future', 'DATE_IN_PAST');
      if (s.status === 'DELIVERED' || s.status === 'RETURNED')
        throw new Fault(
          'Client',
          `Shipment ${s.trackingNumber} is already ${s.status.toLowerCase()}`,
          'NOT_REDELIVERABLE',
        );
      const confirmationNumber = `RD${String(redeliveries.length + 1).padStart(6, '0')}`;
      const note = str(req.note);
      redeliveries.push({
        confirmationNumber,
        trackingNumber: s.trackingNumber,
        preferredDate,
        ...(note ? { note } : {}),
      });
      return `<pt:RequestRedeliveryResponse>${el('confirmationNumber', confirmationNumber)}${el('accepted', true)}</pt:RequestRedeliveryResponse>`;
    },
  };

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

  app.get('/', (c) => c.text(`Parcel Tracking SOAP mock. WSDL: ${SERVICE_PATH}?wsdl`));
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
      const f = e instanceof Fault ? e : new Fault('Server', 'Internal error in the Parcel Tracking mock', 'INTERNAL');
      return c.body(faultXml(f), 500, xml);
    }
  });

  return { app, shipments, redeliveries };
}
