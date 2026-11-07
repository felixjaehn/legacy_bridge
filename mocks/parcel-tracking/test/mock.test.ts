import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createContractMock, createParcelTracking, NAMESPACE, SERVICE_PATH, WSDL_FILE } from '../src/index.ts';

const BASE = 'http://localhost:4720';
const soap = (body: string) =>
  `<?xml version="1.0"?><e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:h="${NAMESPACE}"><e:Body>${body}</e:Body></e:Envelope>`;
const post = (
  app: { fetch: (r: Request) => Response | Promise<Response> },
  body: string,
  headers: Record<string, string> = {},
) =>
  app.fetch(
    new Request(`${BASE}${SERVICE_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'text/xml; charset=utf-8', ...headers },
      body,
    }),
  );

describe('Parcel Tracking SOAP mock', () => {
  it('serves its WSDL (the same file as legacy/parcel-tracking.wsdl)', async () => {
    const { app } = createParcelTracking();
    const res = await app.fetch(new Request(`${BASE}${SERVICE_PATH}?wsdl`));
    expect(res.headers.get('content-type')).toMatch(/text\/xml/);
    expect(await res.text()).toBe(readFileSync(WSDL_FILE, 'utf8'));
  });

  it('answers TrackShipment with a document/literal response', async () => {
    const { app } = createParcelTracking();
    const res = await post(
      app,
      soap('<h:TrackShipmentRequest><h:trackingNumber>PT0000000002</h:trackingNumber></h:TrackShipmentRequest>'),
    );
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('<pt:TrackShipmentResponse><pt:shipment><pt:trackingNumber>PT0000000002</pt:trackingNumber>');
    expect(xml).toContain('<pt:status>DELIVERED</pt:status>');
  });

  it('has invented shipments for customer 1000 (cross-system demo data)', () => {
    const { shipments } = createParcelTracking();
    expect(shipments.filter((s) => s.customerId === '1000').length).toBeGreaterThanOrEqual(3);
  });

  it.each([
    [
      'unknown shipment',
      '<h:TrackShipmentRequest><h:trackingNumber>PT0000000999</h:trackingNumber></h:TrackShipmentRequest>',
      'soap:Client',
      'NOT_FOUND',
    ],
    [
      'closed sorting office',
      '<h:TrackShipmentRequest><h:trackingNumber>PT0000000666</h:trackingNumber></h:TrackShipmentRequest>',
      'soap:Server',
      'SORTING_OFFICE_DOWN',
    ],
    ['unknown operation', '<h:UnknownCall/>', 'soap:Client', 'UNKNOWN_OPERATION'],
    [
      'bad status filter',
      '<h:ListShipmentsByCustomerRequest><h:customerId>1000</h:customerId><h:status>LOST</h:status></h:ListShipmentsByCustomerRequest>',
      'soap:Client',
      'INVALID_INPUT',
    ],
    [
      'past redelivery date',
      '<h:RequestRedeliveryRequest><h:trackingNumber>PT0000000001</h:trackingNumber><h:preferredDate>2026-01-01</h:preferredDate></h:RequestRedeliveryRequest>',
      'soap:Client',
      'DATE_IN_PAST',
    ],
  ])('answers %s with a SOAP fault (HTTP 500)', async (_name, body, faultcode, code) => {
    const { app } = createParcelTracking({ today: () => '2026-11-06' });
    const res = await post(app, soap(body));
    expect(res.status).toBe(500);
    const xml = await res.text();
    expect(xml).toContain(`<faultcode>${faultcode}</faultcode>`);
    expect(xml).toContain(`<pt:code>${code}</pt:code>`);
  });

  it('checks SOAPAction, content type and the envelope', async () => {
    const { app } = createParcelTracking();
    const track = soap(
      '<h:TrackShipmentRequest><h:trackingNumber>PT0000000001</h:trackingNumber></h:TrackShipmentRequest>',
    );
    expect(await (await post(app, track, { soapaction: `"${NAMESPACE}#ListShipmentsByCustomer"` })).text()).toContain(
      'WRONG_ACTION',
    );
    expect(await (await post(app, track, { 'content-type': 'application/json' })).text()).toContain(
      'soap:VersionMismatch',
    );
    expect(await (await post(app, '<notsoap/>')).text()).toContain('MALFORMED');
  });

  it('requires basic auth when credentials are configured', async () => {
    const { app } = createParcelTracking({ credentials: { user: 'u', password: 'p' } }); // bridge-guard-ignore
    const body = soap(
      '<h:TrackShipmentRequest><h:trackingNumber>PT0000000001</h:trackingNumber></h:TrackShipmentRequest>',
    );
    expect((await post(app, body)).status).toBe(401);
    const auth = `Basic ${Buffer.from('u:p').toString('base64')}`;
    expect((await post(app, body, { authorization: auth })).status).toBe(200);
  });

  it('keeps redeliveries per mock instance and numbers them', async () => {
    const m = createParcelTracking({ today: () => '2026-11-06' });
    const body = soap(
      '<h:RequestRedeliveryRequest><h:trackingNumber>PT0000000003</h:trackingNumber><h:preferredDate>2026-11-12</h:preferredDate></h:RequestRedeliveryRequest>',
    );
    expect(await (await post(m.app, body)).text()).toContain('<pt:confirmationNumber>RD000001</pt:confirmationNumber>');
    expect(m.redeliveries).toHaveLength(1);
    expect(createParcelTracking().redeliveries).toHaveLength(0);
  });

  it('exposes an in-memory contract mock', async () => {
    const m = createContractMock();
    const res = await m.fetch(new Request(`${BASE}${SERVICE_PATH}?wsdl`));
    expect(res.status).toBe(200);
  });
});
