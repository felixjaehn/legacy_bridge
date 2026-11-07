import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveClassification, toToolInputSchema, validateIR, type BridgeIR, type TypeRef } from '@legacy-bridge/ir';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classify, deriveSystemId, parseWsdl } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const wsdl = readFileSync(join(here, '../../../legacy/parcel-tracking.wsdl'), 'utf8');
const ir = parseWsdl(wsdl, { systemId: 'parcel-tracking', sourceFile: 'legacy/parcel-tracking.wsdl' });
const op = (ir: BridgeIR, id: string) => {
  const o = ir.operations.find((x) => x.id === id);
  if (!o) throw new Error(`no operation ${id}; have ${ir.operations.map((x) => x.id).join(', ')}`);
  return o;
};
const fieldsOf = (t: TypeRef | undefined) => (t?.kind === 'object' ? t.fields : []);

describe('WSDL 1.1 – Parcel Tracking (golden, Req 1)', () => {
  // Regenerate after an intentional change: BRIDGE_UPDATE_GOLDEN=1 pnpm vitest run packages/adapter-soap
  it('matches the golden IR (test/fixtures/parcel-tracking.ir.json)', () => {
    const golden = join(here, 'fixtures/parcel-tracking.ir.json');
    if (process.env.BRIDGE_UPDATE_GOLDEN) writeFileSync(golden, `${JSON.stringify(ir, null, 2)}\n`);
    expect(ir).toEqual(JSON.parse(readFileSync(golden, 'utf8')));
  });

  it('produces a valid IR with system info and a JSON schema per tool', () => {
    expect(validateIR(ir)).toMatchObject({ ok: true });
    expect(ir.system).toMatchObject({ id: 'parcel-tracking', kind: 'soap', name: 'ParcelTracking' });
    expect(ir.system.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    for (const o of ir.operations) expect(toToolInputSchema(ir, o)).toHaveProperty('type', 'object');
  });

  it('names tools <system>_<verb>_<object> and classifies by verb; unknown verbs stay critical (Req 1.4)', () => {
    expect(ir.operations.map((o) => `${o.toolName}:${effectiveClassification(o)}:${o.classificationSource}`)).toEqual([
      'parcel_tracking_track_shipment:read:inferred',
      'parcel_tracking_list_shipments_by_customer:read:inferred',
      'parcel_tracking_request_redelivery:write:inferred',
    ]);
    expect(classify('ScrapParcel')).toEqual({ classification: 'critical', source: 'unknown' });
    expect(classify('CancelShipment')).toEqual({ classification: 'critical', source: 'inferred' });
  });

  it('maps XSD types, occurrence and facets (Req 1.2, 1.3)', () => {
    const shipment = fieldsOf(ir.types.Shipment);
    const byName = Object.fromEntries(shipment.map((f) => [f.name, f]));
    expect(byName.trackingNumber).toMatchObject({ required: true, type: { kind: 'string', maxLength: 12 } });
    expect(byName.trackingNumber!.description).toContain('pattern PT[0-9]{10}');
    expect(byName.orderReference).toMatchObject({ required: false, type: { kind: 'string' } });
    expect(byName.status!.description).toContain('one of: CREATED, IN_TRANSIT, OUT_FOR_DELIVERY, DELIVERED, RETURNED');
    expect(byName.pieces!.type).toEqual({ kind: 'integer', min: -2147483648, max: 2147483647 });
    expect(byName.weightKg!.type).toEqual({ kind: 'string', format: 'decimal' });
    expect(byName.weightKg!.description).toContain('7 digits, 3 after the point');
    expect(byName.insured!.type).toEqual({ kind: 'boolean' });
    expect(byName.shippedOn!.type).toEqual({ kind: 'string', format: 'date' });
    expect(byName.deliveryAddress!.type).toEqual({ kind: 'ref', name: 'Address' });
    expect(byName.event).toMatchObject({
      required: false,
      type: { kind: 'array', items: { kind: 'ref', name: 'TrackingEvent' } },
    });
    expect(fieldsOf(ir.types.TrackingEvent).find((f) => f.name === 'timestamp')!.type).toEqual({
      kind: 'string',
      format: 'datetime',
    });
  });

  it('marks personal data from xs:appinfo and the name heuristic (Req 1.5)', () => {
    const byName = Object.fromEntries(fieldsOf(ir.types.Shipment).map((f) => [f.name, f.sensitivity]));
    expect(byName).toMatchObject({
      recipientName: 'personal',
      deliveryAddress: 'personal',
      trackingNumber: 'internal',
    });
  });

  it('keeps request inputs, restrictions and the SOAP binding (Req 1.6)', () => {
    const list = op(ir, 'ListShipmentsByCustomer');
    expect(list.input.map((f) => `${f.name}:${f.required}`)).toEqual([
      'customerId:true',
      'status:false',
      'maxResults:false',
    ]);
    expect(list.input[2]!.type).toEqual({ kind: 'integer', min: 1, max: 100 });
    expect(list.output).toEqual({
      kind: 'object',
      fields: [
        expect.objectContaining({
          name: 'shipment',
          type: { kind: 'array', items: { kind: 'ref', name: 'Shipment' } },
        }),
      ],
    });
    expect(list.binding).toMatchObject({
      protocol: 'soap',
      soapVersion: '1.1',
      soapAction: 'urn:legacy-bridge:parcel-tracking:1#ListShipmentsByCustomer',
      endpoint: 'http://localhost:4720/parcel-tracking/TrackingService',
      namespace: 'urn:legacy-bridge:parcel-tracking:1',
      requestElement: 'ListShipmentsByCustomerRequest',
      responseElement: 'ListShipmentsByCustomerResponse',
      qualified: true,
      constraints: { status: { enumeration: ['CREATED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'] } },
    });
    expect(op(ir, 'RequestRedelivery').binding).toMatchObject({ documentField: 'confirmationNumber' });
    expect(op(ir, 'TrackShipment').binding).not.toHaveProperty('documentField');
  });

  it('derives a system id from the WSDL name', () => {
    expect(parseWsdl(wsdl).system.id).toBe('parcel_tracking');
    expect(deriveSystemId('TrackingService')).toBe('tracking');
  });
});

const doc = (
  body: string,
  binding = '<soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>',
) => `<?xml version="1.0"?>
<definitions name="Mini" targetNamespace="urn:m" xmlns="http://schemas.xmlsoap.org/wsdl/"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:soap12="http://schemas.xmlsoap.org/wsdl/soap12/"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:m="urn:m">
  <types><xsd:schema targetNamespace="urn:m">
    <xsd:complexType name="Base"><xsd:sequence><xsd:element name="id" type="xsd:long"/></xsd:sequence></xsd:complexType>
    <xsd:complexType name="Node"><xsd:complexContent><xsd:extension base="m:Base"><xsd:sequence>
      <xsd:element name="child" type="m:Node" minOccurs="0" maxOccurs="3"/>
      <xsd:choice><xsd:element name="a" type="xsd:string"/><xsd:element name="b" type="xsd:double"/></xsd:choice>
    </xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType>
    <xsd:element name="GetNode"><xsd:complexType><xsd:sequence><xsd:element ref="m:root"/></xsd:sequence></xsd:complexType></xsd:element>
    <xsd:element name="root" type="m:Node"/>
    <xsd:element name="GetNodeResponse" type="m:Node"/>
  </xsd:schema></types>
  <message name="In"><part name="p" element="m:GetNode"/></message>
  <message name="Out"><part name="p" element="m:GetNodeResponse"/></message>
  <portType name="PT"><operation name="GetNode"><input message="m:In"/><output message="m:Out"/></operation></portType>
  <binding name="B" type="m:PT">${binding}
    <operation name="GetNode"><soap:operation soapAction=""/>${body}</operation>
  </binding>
  <service name="S"><port name="P" binding="m:B"><soap:address location="http://example.invalid/s"/></port></service>
</definitions>`;
const literal = '<input><soap:body use="literal"/></input><output><soap:body use="literal"/></output>';

describe('WSDL edge cases', () => {
  it('handles a default WSDL namespace, xsd: prefix, extension, choice, element refs and recursive types', () => {
    const mini = parseWsdl(doc(literal));
    expect(validateIR(mini)).toMatchObject({ ok: true });
    const node = fieldsOf(mini.types.Node);
    expect(node.map((f) => `${f.name}:${f.type.kind}:${f.required}`)).toEqual([
      'id:string:true',
      'child:array:false',
      'a:string:false',
      'b:number:false',
    ]);
    expect(node[1]!.type).toEqual({ kind: 'array', items: { kind: 'ref', name: 'Node' }, maxItems: 3 });
    expect(op(mini, 'GetNode').input[0]).toMatchObject({ name: 'root', type: { kind: 'ref', name: 'Node' } });
    expect(op(mini, 'GetNode').output).toEqual({ kind: 'ref', name: 'Node' });
  });

  it.each([
    ['RPC style', doc(literal, '<soap:binding style="rpc"/>'), 'supports document/literal only'],
    ['SOAP encoding', doc('<input><soap:body use="encoded"/></input>'), 'uses SOAP encoding'],
    [
      'SOAP 1.2 only',
      doc(literal, '<soap12:binding style="document"/>').replace(/<soap:operation[^>]*>/, ''),
      'only offers SOAP 1.2 bindings',
    ],
    ['not a WSDL', '<edmx:Edmx xmlns:edmx="x"/>', 'not a WSDL 1.1 document'],
    ['undeclared prefix', doc(literal).replace('type="m:Node"/>', 'type="q:Node"/>'), 'without declaring it'],
    ['forbidden element name', doc(literal).replace('name="a"', 'name="__proto__"'), 'is not allowed'],
  ])('explains unsupported input: %s', (_name, xml, msg) => {
    expect(() => parseWsdl(xml)).toThrow(msg);
  });

  it('produces a valid IR with unique tool names for any set of operation names (PBT)', () => {
    const opName = fc.stringMatching(/^[A-Z][a-zA-Z]{0,15}$/);
    fc.assert(
      fc.property(fc.uniqueArray(opName, { minLength: 1, maxLength: 6 }), (names) => {
        const xml = doc(literal)
          .replace(
            /<operation name="GetNode"><input[^]*?<\/portType>/,
            `${names.map((n) => `<operation name="${n}"><input message="m:In"/><output message="m:Out"/></operation>`).join('')}</portType>`,
          )
          .replace(
            /<operation name="GetNode"><soap:operation[^]*?<\/operation>/,
            names.map((n) => `<operation name="${n}"><soap:operation soapAction=""/>${literal}</operation>`).join(''),
          );
        const r = parseWsdl(xml, { systemId: 'mini' });
        expect(validateIR(r)).toMatchObject({ ok: true });
        expect(new Set(r.operations.map((o) => o.toolName)).size).toBe(names.length);
      }),
      { numRuns: 50 },
    );
  });
});

describe('WSDL – data understanding', () => {
  it('gives every field a category; xs:appinfo sensitivity is declared and wins', () => {
    const xml = doc(literal)
      .replace('<xsd:element name="a" type="xsd:string"/>', '<xsd:element name="payeeIban" type="xsd:string"/>')
      .replace(
        '<xsd:element name="b" type="xsd:double"/>',
        '<xsd:element name="b" type="xsd:double"><xsd:annotation><xsd:appinfo><sensitivity>secret</sensitivity></xsd:appinfo></xsd:annotation></xsd:element>',
      );
    const mini = parseWsdl(xml, { systemId: 'mini' });
    const node = Object.fromEntries(fieldsOf(mini.types.Node).map((f) => [f.name, f]));
    expect(node.payeeIban).toMatchObject({
      category: 'bank-account',
      sensitivity: 'personal',
      sensitivitySource: 'inferred',
    });
    expect(node.b).toMatchObject({ sensitivity: 'secret', sensitivitySource: 'declared' });
    for (const f of fieldsOf(ir.types.Shipment ?? mini.types.Node)) expect(f.category, f.name).toBeDefined();
  });
});
