import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuditLog } from '@legacy-bridge/audit-log';
import { PolicyEngine } from '@legacy-bridge/gatekeeper';
import { describe, expect, it } from 'vitest';
import { generate } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const edmx = join(here, '../../../legacy/inforecord.edmx');

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'generate-'));
  cpSync(edmx, join(root, 'inforecord.edmx'));
  const book = AuditLog.open(join(root, '.bridge', 'audit-log'));
  return { root, book, file: join(root, 'inforecord.edmx') };
}

const opts = (root: string, book: AuditLog) => ({
  cwd: root,
  outDir: join(root, 'generated'),
  systemId: 'inforecord',
  book,
  adapter: { baseUrl: 'http://localhost:4710', servicePath: '/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV' },
  mock: '@legacy-bridge/sap-mock',
});

describe('bridge generate', () => {
  it('writes the full generated folder (Req 1.1)', () => {
    const { root, book, file } = workspace();
    const r = generate(file, opts(root, book));
    for (const f of [
      'ir.json',
      'bridge.config.json',
      'policies/inforecord.cedar',
      'README.md',
      'tests/contract.test.ts',
      'mcp.json',
    ]) {
      expect(existsSync(join(r.dir, f)), f).toBe(true);
    }
    const readme = readFileSync(join(r.dir, 'README.md'), 'utf8');
    expect(readme).toMatch(/inforecord_create_pur_info_recd_prcg_cndn_validity.*write/);
    // Data categories (data-understanding Req 7.1): the user id of the creator is personal data
    expect(readme).toMatch(/## Data categories/);
    expect(readme).toMatch(/\| person-identifier \(personal\) \| `CreatedByUser` \|/);
    expect(readme).toMatch(/bridge data map generated\/inforecord/);
    const mcp = JSON.parse(readFileSync(join(r.dir, 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers['bridge-inforecord'].args).toEqual(expect.arrayContaining(['serve', 'generated/inforecord']));
    const cfg = JSON.parse(readFileSync(join(r.dir, 'bridge.config.json'), 'utf8'));
    expect(cfg).toMatchObject({
      adapter: { baseUrl: 'http://localhost:4710' },
      contract: { mock: '@legacy-bridge/sap-mock' },
    });
  });

  it('writes starter policies: readers read, writers request writes, critical denied (Req 1.4)', () => {
    const { root, book, file } = workspace();
    const r = generate(file, opts(root, book));
    const cedar = readFileSync(join(r.dir, 'policies/inforecord.cedar'), 'utf8');
    const flat = cedar.replace(/\s+/g, ' ');
    expect(flat).toMatch(
      /principal in Group::"inforecord-readers", action == Action::"read", resource in System::"inforecord"/,
    );
    expect(flat).toMatch(/principal in Group::"inforecord-writers", action == Action::"write"/);
    expect(flat).not.toMatch(/action == Action::"critical"/);
    // and it must load together with the base policies
    expect(() => PolicyEngine.load({ appPolicies: [cedar] })).not.toThrow();
  });

  it('never overwrites config or policies and reports tool changes (Req 1.2, 1.3)', () => {
    const { root, book, file } = workspace();
    const r1 = generate(file, opts(root, book));
    writeFileSync(join(r1.dir, 'policies/inforecord.cedar'), '// edited by a human\n');
    writeFileSync(join(r1.dir, 'bridge.config.json'), '{"adapter":{"baseUrl":"http://edited"}}');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'EntityType="API_INFORECORD_PROCESS_SRV.A_PurchasingInfoRecordType" sap:creatable="false" sap:updatable="false" sap:deletable="false"',
        'EntityType="API_INFORECORD_PROCESS_SRV.A_PurchasingInfoRecordType" sap:updatable="false"',
      ),
    );
    const r2 = generate(file, opts(root, book));
    expect(readFileSync(join(r2.dir, 'policies/inforecord.cedar'), 'utf8')).toBe('// edited by a human\n');
    expect(readFileSync(join(r2.dir, 'bridge.config.json'), 'utf8')).toMatch(/edited/);
    expect(r2.added).toEqual(
      expect.arrayContaining(['inforecord_create_purchasing_info_record', 'inforecord_delete_purchasing_info_record']),
    );
    expect(r2.removed).toEqual([]);
  });

  it('is deterministic (Req 1.5)', () => {
    const a = workspace();
    const b = workspace();
    const ra = generate(a.file, opts(a.root, a.book));
    const rb = generate(b.file, opts(b.root, b.book));
    for (const f of ['ir.json', 'README.md', 'tests/contract.test.ts', 'policies/inforecord.cedar']) {
      expect(readFileSync(join(ra.dir, f), 'utf8'), f).toBe(readFileSync(join(rb.dir, f), 'utf8'));
    }
  });

  it('records a generate event with drop time and description hash (Req 3.1)', () => {
    const { root, book, file } = workspace();
    const r = generate(file, opts(root, book));
    const ev = book.find((e) => e.data?.type === 'generate');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ system: 'inforecord', descriptionHash: r.ir.system.sourceHash });
    expect(Date.parse(String(ev[0]!.data!.droppedAt))).toBeLessThanOrEqual(
      Date.parse(String(ev[0]!.data!.generatedAt)),
    );
  });
});

describe('bridge generate – WSDL (wsdl-adapter Req 4)', () => {
  it('detects a .wsdl file, writes a soap IR and loadable starter policies', () => {
    const root = mkdtempSync(join(tmpdir(), 'generate-wsdl-'));
    const file = join(root, 'parcel-tracking.wsdl');
    cpSync(join(here, '../../../legacy/parcel-tracking.wsdl'), file);
    const book = AuditLog.open(join(root, '.bridge', 'audit-log'));
    const r = generate(file, {
      cwd: root,
      outDir: join(root, 'generated'),
      systemId: 'parcel-tracking',
      book,
      mock: '@legacy-bridge/parcel-tracking',
    });
    expect(r.format).toBe('soap');
    expect(r.dir).toBe(join(root, 'generated', 'parcel-tracking'));
    expect(r.ir.system.kind).toBe('soap');
    expect(r.ir.operations.map((o) => o.toolName)).toEqual([
      'parcel_tracking_track_shipment',
      'parcel_tracking_list_shipments_by_customer',
      'parcel_tracking_request_redelivery',
    ]);
    const cedar = readFileSync(join(r.dir, 'policies/parcel-tracking.cedar'), 'utf8');
    expect(() => PolicyEngine.load({ appPolicies: [cedar] })).not.toThrow();
    expect(JSON.parse(readFileSync(join(r.dir, 'bridge.config.json'), 'utf8'))).toMatchObject({
      contract: { mock: '@legacy-bridge/parcel-tracking' },
    });
  });
});

describe('bridge generate – COBOL copybook (copybook-adapter Req 4)', () => {
  it('detects a .cpy file, writes a copybook IR with read-only tools and starter policies', () => {
    const root = mkdtempSync(join(tmpdir(), 'generate-cpy-'));
    const file = join(root, 'customer.cpy');
    cpSync(join(here, '../../../legacy/customer.cpy'), file);
    const r = generate(file, {
      cwd: root,
      outDir: join(root, 'generated'),
      systemId: 'customer-master',
      mock: '@legacy-bridge/cobol-batch',
    });
    expect(r.format).toBe('copybook');
    expect(r.ir.system).toMatchObject({ kind: 'copybook', sourceFile: 'customer.cpy' });
    expect(r.ir.operations.map((o) => o.toolName)).toEqual([
      'customer_master_list_customers',
      'customer_master_get_customer',
    ]);
    const cedar = readFileSync(join(r.dir, 'policies/customer-master.cedar'), 'utf8');
    expect(() => PolicyEngine.load({ appPolicies: [cedar] })).not.toThrow();
    expect(readFileSync(join(r.dir, 'tests/contract.test.ts'), 'utf8')).toContain('...(m.adapter ?? {})');
  });
});

describe('bridge generate – copybook batch input (copybook-adapter Req 5)', () => {
  const changeCpy = join(here, '../../adapter-copybook/test/fixtures/customer-change.cpy');
  function cpyWorkspace() {
    const root = mkdtempSync(join(tmpdir(), 'generate-batch-'));
    const file = join(root, 'customer.cpy');
    cpSync(join(here, '../../../legacy/customer.cpy'), file);
    cpSync(changeCpy, join(root, 'customer-change.cpy'));
    return { root, file, outDir: join(root, 'generated') };
  }

  it('adds the append tool on the first generate, critical until a person confirms it, and keeps the config', () => {
    const { root, file, outDir } = cpyWorkspace();
    const batchInput = { copybook: '../../customer-change.cpy', file: '../../CUSTCHG.DAT', maxRecords: 5 };
    const r = generate(file, { cwd: root, outDir, systemId: 'customer-master', adapter: { batchInput } });
    expect(r.ir.operations.map((o) => [o.toolName, o.classificationSource])).toEqual([
      ['customer_master_list_customers', 'inferred'],
      ['customer_master_get_customer', 'inferred'],
      ['customer_master_append_customer_changes', 'unknown'],
    ]);
    expect(r.ir.system.description).toMatch(/customer-change\.cpy/);
    expect(JSON.parse(readFileSync(join(r.dir, 'bridge.config.json'), 'utf8')).adapter).toEqual({ batchInput });
    expect(readFileSync(join(r.dir, 'README.md'), 'utf8')).toMatch(
      /`customer_master_append_customer_changes` \| critical \(unclassified\)/,
    );
    const cedar = readFileSync(join(r.dir, 'policies/customer-master.cedar'), 'utf8');
    expect(cedar).toMatch(/Critical operations stay denied[\s\S]*customer_master_append_customer_changes/);
    // A regeneration without options reads the batch input from the human-owned config.
    const again = generate(file, { cwd: root, outDir, systemId: 'customer-master' });
    expect(again.ir).toEqual(r.ir);
    expect(again.kept).toContain('bridge.config.json');
  });

  it('explains a missing change copybook in plain English', () => {
    const { root, file, outDir } = cpyWorkspace();
    expect(() =>
      generate(file, {
        cwd: root,
        outDir,
        systemId: 'customer-master',
        adapter: { batchInput: { copybook: '../../missing-change.cpy', file: 'CHG.DAT' } },
      }),
    ).toThrow(/adapter\.batchInput\.copybook points to .*missing-change\.cpy, which does not exist\. Fix the path/);
  });

  it('does not silently ignore batch-input settings when a human-owned config already exists', () => {
    const { root, file, outDir } = cpyWorkspace();
    generate(file, { cwd: root, outDir, systemId: 'customer-master' });
    expect(() =>
      generate(file, {
        cwd: root,
        outDir,
        systemId: 'customer-master',
        adapter: { batchInput: { copybook: '../../customer-change.cpy', file: 'CHG.DAT' } },
      }),
    ).toThrow(/already exists and is human-owned, so the batch-input settings were not applied/);
  });
});
