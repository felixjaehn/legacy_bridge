import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BookOfTheDead } from '@necro/book-of-the-dead';
import { PolicyEngine } from '@necro/gatekeeper';
import { describe, expect, it } from 'vitest';
import { summon } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const edmx = join(here, '../../../legacy/inforecord.edmx');

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'summon-'));
  cpSync(edmx, join(root, 'inforecord.edmx'));
  const book = BookOfTheDead.open(join(root, '.necro', 'book-of-the-dead'));
  return { root, book, file: join(root, 'inforecord.edmx') };
}

const opts = (root: string, book: BookOfTheDead) => ({
  cwd: root,
  outDir: join(root, 'generated'),
  systemId: 'inforecord',
  book,
  adapter: { baseUrl: 'http://localhost:4710', servicePath: '/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV' },
  mock: '@necro/ghost-sap',
});

describe('necro summon', () => {
  it('writes the full generated folder (Req 1.1)', () => {
    const { root, book, file } = workspace();
    const r = summon(file, opts(root, book));
    for (const f of [
      'ir.json',
      'necro.config.json',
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
    expect(readme).toMatch(/necro data map generated\/inforecord/);
    const mcp = JSON.parse(readFileSync(join(r.dir, 'mcp.json'), 'utf8'));
    expect(mcp.mcpServers['necro-inforecord'].args).toEqual(expect.arrayContaining(['haunt', 'generated/inforecord']));
    const cfg = JSON.parse(readFileSync(join(r.dir, 'necro.config.json'), 'utf8'));
    expect(cfg).toMatchObject({
      adapter: { baseUrl: 'http://localhost:4710' },
      contract: { mock: '@necro/ghost-sap' },
    });
  });

  it('writes starter policies: readers read, writers request writes, critical denied (Req 1.4)', () => {
    const { root, book, file } = workspace();
    const r = summon(file, opts(root, book));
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
    const r1 = summon(file, opts(root, book));
    writeFileSync(join(r1.dir, 'policies/inforecord.cedar'), '// edited by a human\n');
    writeFileSync(join(r1.dir, 'necro.config.json'), '{"adapter":{"baseUrl":"http://edited"}}');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'EntityType="API_INFORECORD_PROCESS_SRV.A_PurchasingInfoRecordType" sap:creatable="false" sap:updatable="false" sap:deletable="false"',
        'EntityType="API_INFORECORD_PROCESS_SRV.A_PurchasingInfoRecordType" sap:updatable="false"',
      ),
    );
    const r2 = summon(file, opts(root, book));
    expect(readFileSync(join(r2.dir, 'policies/inforecord.cedar'), 'utf8')).toBe('// edited by a human\n');
    expect(readFileSync(join(r2.dir, 'necro.config.json'), 'utf8')).toMatch(/edited/);
    expect(r2.added).toEqual(
      expect.arrayContaining(['inforecord_create_purchasing_info_record', 'inforecord_delete_purchasing_info_record']),
    );
    expect(r2.removed).toEqual([]);
  });

  it('is deterministic (Req 1.5)', () => {
    const a = workspace();
    const b = workspace();
    const ra = summon(a.file, opts(a.root, a.book));
    const rb = summon(b.file, opts(b.root, b.book));
    for (const f of ['ir.json', 'README.md', 'tests/contract.test.ts', 'policies/inforecord.cedar']) {
      expect(readFileSync(join(ra.dir, f), 'utf8'), f).toBe(readFileSync(join(rb.dir, f), 'utf8'));
    }
  });

  it('records a summon event with drop time and description hash (Req 3.1)', () => {
    const { root, book, file } = workspace();
    const r = summon(file, opts(root, book));
    const ev = book.find((e) => e.data?.type === 'summon');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ system: 'inforecord', descriptionHash: r.ir.system.sourceHash });
    expect(Date.parse(String(ev[0]!.data!.droppedAt))).toBeLessThanOrEqual(Date.parse(String(ev[0]!.data!.summonedAt)));
  });
});

describe('necro summon – WSDL (wsdl-adapter Req 4)', () => {
  it('detects a .wsdl file, writes a soap IR and loadable starter policies', () => {
    const root = mkdtempSync(join(tmpdir(), 'summon-wsdl-'));
    const file = join(root, 'haunted-post.wsdl');
    cpSync(join(here, '../../../legacy/haunted-post.wsdl'), file);
    const book = BookOfTheDead.open(join(root, '.necro', 'book-of-the-dead'));
    const r = summon(file, {
      cwd: root,
      outDir: join(root, 'generated'),
      systemId: 'haunted-post',
      book,
      mock: '@necro/haunted-post',
    });
    expect(r.format).toBe('soap');
    expect(r.dir).toBe(join(root, 'generated', 'haunted-post'));
    expect(r.ir.system.kind).toBe('soap');
    expect(r.ir.operations.map((o) => o.toolName)).toEqual([
      'haunted_post_track_shipment',
      'haunted_post_list_shipments_by_customer',
      'haunted_post_request_redelivery',
    ]);
    const cedar = readFileSync(join(r.dir, 'policies/haunted-post.cedar'), 'utf8');
    expect(() => PolicyEngine.load({ appPolicies: [cedar] })).not.toThrow();
    expect(JSON.parse(readFileSync(join(r.dir, 'necro.config.json'), 'utf8'))).toMatchObject({
      contract: { mock: '@necro/haunted-post' },
    });
  });
});

describe('necro summon – COBOL copybook (copybook-adapter Req 4)', () => {
  it('detects a .cpy file, writes a copybook IR with read-only tools and starter policies', () => {
    const root = mkdtempSync(join(tmpdir(), 'summon-cpy-'));
    const file = join(root, 'customer.cpy');
    cpSync(join(here, '../../../legacy/customer.cpy'), file);
    const r = summon(file, {
      cwd: root,
      outDir: join(root, 'generated'),
      systemId: 'customer-master',
      mock: '@necro/cobol-batch',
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
