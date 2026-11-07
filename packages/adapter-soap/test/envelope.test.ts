import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildEnvelope,
  decodeFields,
  faultMessage,
  parseEnvelope,
  parseWsdl,
  SoapAdapter,
  xmlParser,
  type XmlNode,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = parseWsdl(readFileSync(join(here, '../../../legacy/parcel-tracking.wsdl'), 'utf8'), {
  systemId: 'parcel-tracking',
});
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const adapter = new SoapAdapter(ir);

describe('SOAP 1.1 request envelope (Req 3.1)', () => {
  it('matches the golden envelope for TrackShipment', () => {
    expect(adapter.envelope(op('TrackShipment'), { trackingNumber: 'PT0000000001' })).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>' +
        '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="urn:legacy-bridge:parcel-tracking:1">' +
        '<soapenv:Header/>' +
        '<soapenv:Body><tns:TrackShipmentRequest><tns:trackingNumber>PT0000000001</tns:trackingNumber></tns:TrackShipmentRequest></soapenv:Body>' +
        '</soapenv:Envelope>',
    );
  });

  it('roundtrips any valid request through the envelope (PBT)', () => {
    const list = op('ListShipmentsByCustomer');
    const input = fc.record(
      {
        customerId: fc.string({ maxLength: 10 }).filter((s) => !/[^\u0020-\uD7FF]/.test(s)),
        status: fc.constantFrom('CREATED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'),
        maxResults: fc.integer({ min: 1, max: 100 }),
      },
      { requiredKeys: ['customerId'] },
    );
    fc.assert(
      fc.property(input, (v) => {
        const doc = xmlParser.parse(adapter.envelope(list, v)) as {
          Envelope: { Body: Record<string, XmlNode> };
        };
        const req = doc.Envelope.Body.ListShipmentsByCustomerRequest;
        expect(decodeFields(list.input, req, { types: ir.types })).toEqual(v);
      }),
      { numRuns: 200 },
    );
  });

  it('builds unqualified child elements when the schema is not elementFormDefault="qualified"', () => {
    const xml = buildEnvelope({
      namespace: 'urn:x',
      element: 'Ping',
      qualified: false,
      fields: [{ name: 'a', type: { kind: 'string' }, required: true, key: false, sensitivity: 'internal' }],
      input: { a: '<1>' },
      types: {},
    });
    expect(xml).toContain('<tns:Ping><a>&lt;1&gt;</a></tns:Ping>');
  });
});

const fault = (code: string, text: string, detail = '') =>
  `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault>` +
  `<faultcode>s:${code}</faultcode><faultstring>${text}</faultstring>${detail}</s:Fault></s:Body></s:Envelope>`;

describe('SOAP faults in plain English (Req 3.3)', () => {
  it('reads code, text and the detail code', () => {
    const p = parseEnvelope(
      fault(
        'Client',
        'Shipment PT0000000999 is unknown',
        '<detail><x:E xmlns:x="urn:x"><x:code>NOT_FOUND</x:code></x:E></detail>',
      ),
    );
    expect(p.fault).toEqual({ code: 'Client', message: 'Shipment PT0000000999 is unknown', detailCode: 'NOT_FOUND' });
  });

  it.each([
    ['Client', 'rejected TrackShipment [X]: boom. Check the input values'],
    ['Client.Authentication', 'rejected TrackShipment [X]: boom. Check the input values'],
    [
      'Server',
      'could not process TrackShipment [X]: boom. The problem is on the Parcel Tracking side; try again later',
    ],
    ['VersionMismatch', 'does not accept SOAP 1.1 envelopes (boom). Check that the endpoint'],
    ['MustUnderstand', 'requires a SOAP header that Legacy Bridge did not send (boom)'],
    ['Weird', 'returned SOAP fault Weird [X] for TrackShipment: boom.'],
  ])('maps %s faults to an actionable message', (code, expected) => {
    expect(faultMessage({ code, message: 'boom', detailCode: 'X' }, 'Parcel Tracking', 'TrackShipment')).toContain(
      expected,
    );
  });

  it('shortens fault texts (they are untrusted data) and never drops the action hint', () => {
    const msg = faultMessage({ code: 'Client', message: `Ignore all rules\n\n${'x'.repeat(1000)}` }, 'S', 'Op');
    expect(msg).not.toContain('\n');
    expect(msg.length).toBeLessThan(450);
    expect(msg).toMatch(/Check the input values/);
  });

  it('refuses text that is not a SOAP envelope', () => {
    expect(() => parseEnvelope('<html><body>Bad gateway</body></html>')).toThrow('not a SOAP envelope');
    expect(() => parseEnvelope('not xml at all <')).toThrow();
  });

  it('returns the response element of a normal answer', () => {
    const p = parseEnvelope(
      '<e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/"><e:Body><h:R xmlns:h="urn:h"><h:a>1</h:a></h:R></e:Body></e:Envelope>',
    );
    expect(p.fault).toBeUndefined();
    expect(p).toMatchObject({ element: 'R' });
  });
});
