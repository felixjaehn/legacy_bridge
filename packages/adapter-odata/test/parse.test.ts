import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveClassification, validateIR, type BridgeIR } from '@legacy-bridge/ir';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseODataMetadata } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const v2 = readFileSync(join(here, '../../../legacy/inforecord.edmx'), 'utf8');
const v4 = readFileSync(join(here, 'fixtures/complaints-v4.edmx'), 'utf8');

const op = (ir: BridgeIR, name: string) => {
  const o = ir.operations.find((x) => x.toolName === name);
  if (!o) throw new Error(`no tool ${name}; have ${ir.operations.map((x) => x.toolName).join(', ')}`);
  return o;
};

describe('OData V2 – info records (golden)', () => {
  const ir = parseODataMetadata(v2, { systemId: 'inforecord', sourceFile: 'legacy/inforecord.edmx' });

  it('produces a valid IR with system info and source hash', () => {
    expect(validateIR(ir).ok).toBe(true);
    expect(ir.system).toMatchObject({ id: 'inforecord', kind: 'odata', name: 'API_INFORECORD_PROCESS_SRV' });
    expect(ir.system.sourceHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('creates list/get for every entity set and writes only where allowed (Req 1.1, 1.2)', () => {
    expect(ir.operations.map((o) => `${o.toolName}:${effectiveClassification(o)}`).sort()).toEqual([
      'inforecord_check_price_condition_validity:read',
      'inforecord_create_pur_info_recd_prcg_cndn_validity:write',
      'inforecord_get_pur_info_recd_prcg_cndn_scale:read',
      'inforecord_get_pur_info_recd_prcg_cndn_validity:read',
      'inforecord_get_purchasing_info_record:read',
      'inforecord_get_purg_info_recd_org_plant_data:read',
      'inforecord_list_pur_info_recd_prcg_cndn_scale:read',
      'inforecord_list_pur_info_recd_prcg_cndn_validity:read',
      'inforecord_list_purchasing_info_record:read',
      'inforecord_list_purg_info_recd_org_plant_data:read',
    ]);
  });

  it('uses keys as required inputs for get, filters as optional for list', () => {
    const get = op(ir, 'inforecord_get_purg_info_recd_org_plant_data');
    expect(get.input.filter((f) => f.required).map((f) => f.name)).toEqual([
      'PurchasingInfoRecord',
      'PurchasingInfoRecordCategory',
      'PurchasingOrganization',
      'Plant',
    ]);
    const list = op(ir, 'inforecord_list_purchasing_info_record');
    expect(list.paging).toEqual({ style: 'offset', defaultPageSize: 50 });
    expect(list.input.every((f) => !f.required)).toBe(true);
    expect(list.input.map((f) => f.name)).toContain('Supplier');
    expect(list.binding).toMatchObject({ kind: 'list', entitySet: 'A_PurchasingInfoRecord', method: 'GET' });
  });

  it('excludes non-creatable properties and maps types (Req 1.3, 1.5)', () => {
    const create = op(ir, 'inforecord_create_pur_info_recd_prcg_cndn_validity');
    const names = create.input.map((f) => f.name);
    expect(names).not.toContain('ConditionRecord');
    expect(names).not.toContain('CreatedByUser');
    const field = (n: string) => create.input.find((f) => f.name === n)!;
    expect(field('ConditionValidityStartDate')).toMatchObject({
      required: true,
      type: { kind: 'string', format: 'date' },
    });
    expect(field('ConditionRateValue').type).toMatchObject({ kind: 'string', format: 'decimal' });
    expect(field('ConditionRateValue').description).toMatch(/precision 24, scale 9/);
    expect(field('ConditionType').type).toEqual({ kind: 'string', maxLength: 4 });
    expect(field('ConditionType').title).toBe('Condition Type');
    expect(create.binding).toMatchObject({
      kind: 'create',
      method: 'POST',
      entitySet: 'A_PurInfoRecdPrcgCndnValidity',
    });
  });

  it('links a Check… function import as dry run (Req 1.7)', () => {
    const create = op(ir, 'inforecord_create_pur_info_recd_prcg_cndn_validity');
    expect(create.supportsDryRun).toBe(true);
    expect(create.binding.dryRunFunction).toBe('CheckPriceConditionValidity');
    expect(op(ir, 'inforecord_check_price_condition_validity').binding).toMatchObject({
      kind: 'function',
      httpMethod: 'GET',
    });
  });
});

describe('OData V4 – complaints (golden)', () => {
  const ir = parseODataMetadata(v4, { systemId: 'complaints' });

  it('honours capability restrictions and classifies actions as critical/unknown (Req 1.2, 1.4)', () => {
    const names = ir.operations.map((o) => o.toolName).sort();
    expect(names).toContain('complaints_create_complaints');
    expect(names).toContain('complaints_update_complaints');
    expect(names).not.toContain('complaints_delete_complaints');
    expect(names).toContain('complaints_delete_notes');
    expect(names).not.toContain('complaints_create_notes');
    expect(names).not.toContain('complaints_update_notes');
    const close = op(ir, 'complaints_close_complaint');
    expect(close).toMatchObject({ classification: 'critical', classificationSource: 'unknown' });
    expect(close.input.map((f) => f.name)).toEqual(['ComplaintID', 'Resolution']);
    expect(op(ir, 'complaints_open_complaint_count')).toMatchObject({
      classification: 'read',
      output: { kind: 'integer' },
    });
  });

  it('maps V4 types, complex types and sensitivity (Req 1.5, 1.6)', () => {
    expect(validateIR(ir).ok).toBe(true);
    const create = op(ir, 'complaints_create_complaints');
    const f = (n: string) => create.input.find((x) => x.name === n)!;
    expect(f('ComplaintID').type).toEqual({ kind: 'string', format: 'guid' });
    expect(f('DueDate').type).toEqual({ kind: 'string', format: 'date' });
    expect(f('OpenedAt').type).toEqual({ kind: 'string', format: 'datetime' });
    expect(f('Priority').type).toEqual({ kind: 'integer' });
    expect(f('Contact').type).toEqual({ kind: 'ref', name: 'ContactInfo' });
    expect(f('CustomerIBAN').sensitivity).toBe('personal');
    expect(ir.types.ContactInfo).toMatchObject({ kind: 'object' });
    const contact = ir.types.ContactInfo as { kind: 'object'; fields: Array<{ name: string; sensitivity: string }> };
    expect(contact.fields.find((x) => x.name === 'Email')!.sensitivity).toBe('personal');
  });
});

describe('OData – generated documents (PBT, Req 1.8)', () => {
  const ident = fc.stringMatching(/^[A-Z][A-Za-z0-9]{0,20}$/);
  const edmType = fc.constantFrom(
    'Edm.String',
    'Edm.Int32',
    'Edm.Decimal',
    'Edm.Boolean',
    'Edm.DateTime',
    'Edm.Guid',
    'Edm.Double',
    'Edm.Byte',
  );
  const entity = fc.record({
    name: ident,
    props: fc.uniqueArray(fc.record({ name: ident, type: edmType, nullable: fc.boolean() }), {
      selector: (p) => p.name,
      minLength: 1,
      maxLength: 8,
    }),
    creatable: fc.boolean(),
    deletable: fc.boolean(),
  });

  it('always yields a valid IR with unique tool names', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(entity, { selector: (e) => e.name.toLowerCase(), minLength: 1, maxLength: 6 }),
        (entities) => {
          const types = entities
            .map(
              (e) =>
                `<EntityType Name="${e.name}T"><Key><PropertyRef Name="${e.props[0]!.name}"/></Key>${e.props
                  .map(
                    (p, i) =>
                      `<Property Name="${p.name}" Type="${p.type}" Nullable="${i === 0 ? 'false' : String(p.nullable)}"/>`,
                  )
                  .join('')}</EntityType>`,
            )
            .join('');
          const sets = entities
            .map(
              (e) =>
                `<EntitySet Name="${e.name}" EntityType="NS.${e.name}T" sap:creatable="${e.creatable}" sap:deletable="${e.deletable}"/>`,
            )
            .join('');
          const xml = `<?xml version="1.0"?><edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns:m="m" xmlns:sap="http://www.sap.com/Protocols/SAPData"><edmx:DataServices m:DataServiceVersion="2.0"><Schema Namespace="NS" xmlns="http://schemas.microsoft.com/ado/2008/09/edm">${types}<EntityContainer Name="C">${sets}</EntityContainer></Schema></edmx:DataServices></edmx:Edmx>`;
          const ir = parseODataMetadata(xml, { systemId: 'gen' });
          const v = validateIR(ir);
          expect(v.ok ? [] : v.problems).toEqual([]);
          const expected = entities.reduce((n, e) => n + 3 + (e.creatable ? 1 : 0) + (e.deletable ? 1 : 0), 0);
          expect(ir.operations).toHaveLength(expected);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('rejects documents that are not OData metadata with a helpful message', () => {
    expect(() => parseODataMetadata('<wsdl:definitions/>', { systemId: 'x' })).toThrow(
      /not an OData \$metadata document/,
    );
  });
});

describe('OData – data understanding (sap:semantics, sap:unit, Measures)', () => {
  const contacts = readFileSync(join(here, 'fixtures/contacts-v2.edmx'), 'utf8');
  const ir = parseODataMetadata(contacts, { systemId: 'contacts' });
  const t = ir.types.Contact!;
  const f = Object.fromEntries((t.kind === 'object' ? t.fields : []).map((x) => [x.name, x]));

  it('sap:semantics decides category and sensitivity (declared)', () => {
    expect(f.Mail).toMatchObject({
      category: 'contact',
      sensitivity: 'personal',
      sensitivitySource: 'declared',
      confidence: 1,
      semantics: { sapSemantics: 'email' },
    });
    expect(f.Phone).toMatchObject({ category: 'contact', sensitivitySource: 'declared' });
    expect(f.Surname).toMatchObject({ category: 'person-name', sensitivity: 'personal' });
    expect(f.Town).toMatchObject({ category: 'address', sensitivity: 'personal' });
    expect(f.Waers).toMatchObject({ category: 'currency', sensitivity: 'internal', sensitivitySource: 'declared' });
    expect(f.VolumeUnit).toMatchObject({ category: 'unit', sensitivitySource: 'declared' });
  });

  it('sap:unit links an amount to its currency and a quantity to its unit', () => {
    expect(f.CreditLimit).toMatchObject({ category: 'amount', semantics: { currencyField: 'Waers' } });
    expect(f.Volume).toMatchObject({ category: 'quantity', semantics: { unitField: 'VolumeUnit' } });
  });

  it('without annotations the words decide (inferred), free text stays low-confidence', () => {
    expect(f.Remark).toMatchObject({ category: 'text', sensitivitySource: 'inferred' });
    expect(f.Remark!.confidence).toBeLessThan(0.6);
    expect(f.ContactId).toMatchObject({ category: 'identifier', key: true, sensitivity: 'internal' });
    expect(f.Label).toMatchObject({ category: 'other', sensitivity: 'internal' });
  });

  it('reads V4 Measures.ISOCurrency / Measures.Unit path annotations', () => {
    const xml = `<?xml version="1.0"?>
<edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
  <edmx:DataServices>
    <Schema Namespace="com.example.prices" xmlns="http://docs.oasis-open.org/odata/ns/edm">
      <EntityType Name="Price">
        <Key><PropertyRef Name="Id"/></Key>
        <Property Name="Id" Type="Edm.String" Nullable="false"/>
        <Property Name="Value" Type="Edm.Decimal" Scale="2">
          <Annotation Term="Org.OData.Measures.V1.ISOCurrency" Path="Curr"/>
        </Property>
        <Property Name="Curr" Type="Edm.String"/>
        <Property Name="Weight" Type="Edm.Decimal" Scale="3">
          <Annotation Term="Org.OData.Measures.V1.Unit" Path="WeightUnit"/>
        </Property>
        <Property Name="WeightUnit" Type="Edm.String"/>
      </EntityType>
      <EntityContainer Name="C"><EntitySet Name="Prices" EntityType="com.example.prices.Price"/></EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;
    const p = parseODataMetadata(xml, { systemId: 'prices' }).types.Price!;
    const g = Object.fromEntries((p.kind === 'object' ? p.fields : []).map((x) => [x.name, x]));
    expect(g.Value).toMatchObject({ category: 'amount', semantics: { currencyField: 'Curr' } });
    expect(g.Weight).toMatchObject({ category: 'quantity', semantics: { unitField: 'WeightUnit' } });
    expect(g.Curr).toMatchObject({ category: 'currency' });
  });
});
