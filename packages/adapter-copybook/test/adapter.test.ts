import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASCII_FILE, buildCustomerMaster, CUSTOMERS, EBCDIC_FILE } from '@legacy-bridge/cobol-batch';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CopybookFileAdapter, encodeText, parseCopybook, type CopybookAdapterConfig } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const ir = parseCopybook(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'), { systemId: 'customer-master' });
const list = ir.operations.find((o) => o.binding.kind === 'list')!;
const get = ir.operations.find((o) => o.binding.kind === 'get')!;
const ctx = { principal: 'test' };
const adapter = (cfg: CopybookAdapterConfig) => new CopybookFileAdapter(ir, cfg);
const committed = (encoding: 'ascii' | 'ebcdic') =>
  adapter({ baseDir: root, dataFile: encoding === 'ascii' ? ASCII_FILE : EBCDIC_FILE, encoding });
const inMemory = (bytes: Uint8Array, cfg: CopybookAdapterConfig = {}) =>
  adapter({ dataFile: 'CUSTMAST.DAT', encoding: 'ebcdic', readFile: () => bytes, ...cfg });

describe('fixed-length file adapter – committed customer master (Req 3)', () => {
  it('lists every customer from the EBCDIC and the ASCII file with identical results', async () => {
    const e = await committed('ebcdic').invoke(list, { pageSize: 500 }, ctx);
    const a = await committed('ascii').invoke(list, { pageSize: 500 }, ctx);
    expect(e.data).toEqual(a.data);
    const rows = e.data as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.customerId)).toEqual(CUSTOMERS.map((c) => c.customerId));
    expect(rows[0]).toMatchObject({
      ...CUSTOMERS[0],
      customerSinceParts: { sinceYear: 2019, sinceMonth: 3, sinceDay: 15 },
    });
    expect(e.nextCursor).toBeUndefined();
  });

  it('reads customer 1000 by key (number or string) and explains unknown keys', async () => {
    const r = await committed('ebcdic').invoke(get, { customerId: 1000 }, ctx);
    expect(r.data).toMatchObject({
      customerId: 1000,
      customerName: 'Riverside Lamp Works Ltd',
      openBalance: '1312.50',
    });
    expect((await committed('ascii').invoke(get, { customerId: '1002' }, ctx)).data).toMatchObject({
      customerStatus: 'B',
      openBalance: '-45.20',
    });
    await expect(committed('ebcdic').invoke(get, { customerId: 4711 }, ctx)).rejects.toThrow(
      'Customer Master has no CUSTOMER-RECORD with customerId 4711. Check the value, or page through the records with the list tool.',
    );
    await expect(committed('ebcdic').invoke(get, {}, ctx)).rejects.toThrow(/needs customerId/);
  });

  it('pages in file order for any page size (PBT)', async () => {
    const a = inMemory(buildCustomerMaster('ebcdic'));
    const all = (await a.invoke(list, { pageSize: 500 }, ctx)).data as unknown[];
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), async (size) => {
        const walked: unknown[] = [];
        let cursor: string | undefined;
        do {
          const page = await a.invoke(list, { pageSize: size, ...(cursor ? { cursor } : {}) }, ctx);
          expect((page.data as unknown[]).length).toBeLessThanOrEqual(size);
          walked.push(...(page.data as unknown[]));
          cursor = page.nextCursor;
        } while (cursor);
        expect(walked).toEqual(all);
      }),
      { numRuns: 20 },
    );
    await expect(a.invoke(list, { cursor: 'not-a-cursor' }, ctx)).rejects.toThrow(/Invalid cursor/);
  });
});

describe('fixed-length file adapter – configuration mistakes fail loudly in plain English', () => {
  it('names the missing setting or file', async () => {
    await expect(adapter({}).invoke(list, {}, ctx)).rejects.toThrow(/Set adapter.dataFile in bridge.config.json/);
    await expect(adapter({ baseDir: root, dataFile: 'nope/CUSTMAST.DAT' }).invoke(list, {}, ctx)).rejects.toThrow(
      /Could not read the Customer Master data file nope\/CUSTMAST.DAT .* Run the batch job or fix adapter.dataFile/,
    );
    expect(() => adapter({ encoding: 'utf8' as never })).toThrow(/Use "ebcdic" or "ascii"/);
  });

  it('detects a wrong record length, a wrong encoding and wrong separators', async () => {
    const bytes = buildCustomerMaster('ebcdic');
    await expect(inMemory(bytes.subarray(0, 500)).invoke(list, {}, ctx)).rejects.toThrow(
      /has 500 bytes, which is not a whole number of CUSTOMER-RECORD records \(340 bytes\)/,
    );
    await expect(inMemory(bytes, { encoding: 'ascii' }).invoke(list, {}, ctx)).rejects.toThrow(
      /Record 1 of CUSTMAST.DAT cannot be read: .*set adapter.encoding to "ebcdic"/,
    );
    await expect(
      inMemory(buildCustomerMaster('ascii'), { recordSeparator: 'lf' }).invoke(list, {}, ctx),
    ).rejects.toThrow(/not a whole number|separator/);
  });

  it('reads LINE SEQUENTIAL files with lf separators', async () => {
    const recs = buildCustomerMaster('ascii');
    const parts: Uint8Array[] = [];
    for (let i = 0; i < CUSTOMERS.length; i++)
      parts.push(recs.subarray(i * 340, (i + 1) * 340), encodeText('\n', 'ascii'));
    const r = await inMemory(Buffer.concat(parts), { encoding: 'ascii', recordSeparator: 'lf' }).invoke(
      get,
      { customerId: 1004 },
      ctx,
    );
    expect(r.data).toMatchObject({ customerName: 'Bright Acoustics Ltd', customerStatus: 'X' });
  });
});
