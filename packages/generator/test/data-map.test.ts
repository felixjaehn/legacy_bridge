import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseODataMetadata } from '@legacy-bridge/adapter-odata';
import { describe, expect, it } from 'vitest';
import { buildDataMap, renderDataMapJson, renderDataMapMarkdown, type DataMapProbe } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const contacts = parseODataMetadata(
  readFileSync(join(here, '../../adapter-odata/test/fixtures/contacts-v2.edmx'), 'utf8'),
  {
    systemId: 'contacts',
  },
);

const probe: DataMapProbe = (ir, op, action) =>
  action === 'readSensitive'
    ? [{ policy: `${ir.system.id}-dpo`, principal: 'Group::"dpo"' }]
    : [{ policy: `${ir.system.id}-readers-read`, principal: `Group::"${ir.system.id}-readers"` }];

describe('buildDataMap (record of processing)', () => {
  const map = buildDataMap([contacts], { probe });

  it('has one row per tool with direction, categories and sensitive/unconfirmed fields', () => {
    expect(map.rows.map((r) => r.tool)).toEqual(contacts.operations.map((o) => o.toolName));
    const get = map.rows.find((r) => r.operation === 'Contacts.get')!;
    expect(get).toMatchObject({ system: 'contacts', classification: 'read', direction: 'read' });
    expect(get.categories).toEqual(expect.arrayContaining(['contact', 'person-name', 'address', 'amount', 'currency']));
    expect(get.categories).not.toContain('other');
    expect(get.sensitiveFields).toEqual(expect.arrayContaining(['output.Mail', 'output.Surname', 'output.Remark']));
    expect(get.sensitiveFields).not.toContain('output.CreditLimit');
    // declared by sap:semantics => no human needed; free text => needs a human
    expect(get.unconfirmedFields).toContain('output.Remark');
    expect(get.unconfirmedFields).not.toContain('output.Mail');
    expect(get.policies).toEqual([{ policy: 'contacts-readers-read', principal: 'Group::"contacts-readers"' }]);
    expect(get.unmaskedBy).toEqual([{ policy: 'contacts-dpo', principal: 'Group::"dpo"' }]);
  });

  it('works without a probe (policies unknown, listed as empty) and is pure', () => {
    const a = buildDataMap([contacts]);
    expect(a.rows.every((r) => r.policies.length === 0)).toBe(true);
    expect(buildDataMap([contacts])).toEqual(a);
  });

  it('renders a markdown table and parseable JSON', () => {
    const md = renderDataMapMarkdown(map);
    expect(md).toMatch(/^# Data map/m);
    expect(md).toMatch(/\| System \| Tool \| Class \| Direction \| Data categories \|/);
    const row = md.split('\n').find((l) => l.includes('`contacts_get_contacts`'))!;
    expect(row).toContain('contact');
    expect(row).toContain('`contacts-readers-read`');
    expect(md).toMatch(/## By data category/);
    expect(JSON.parse(renderDataMapJson(map))).toEqual(JSON.parse(JSON.stringify(map)));
  });
});
