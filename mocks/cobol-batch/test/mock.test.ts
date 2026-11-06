import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRecord } from '@necro/adapter-copybook';
import { describe, expect, it } from 'vitest';
import {
  ASCII_FILE,
  buildCustomerMaster,
  cobolProgram,
  COPYBOOK_FILE,
  createContractMock,
  customerLayout,
  CUSTOMERS,
  EBCDIC_FILE,
  PROGRAM_FILE,
} from '../src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const fix = 'Run node --import tsx mocks/cobol-batch/src/write-sample.ts and commit the result.';

describe('Cobol Batch mock', () => {
  it('uses the same copybook as legacy/customer.cpy', () => {
    expect(readFileSync(COPYBOOK_FILE, 'utf8')).toBe(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'));
  });

  it('has invented customers including 1000 (Customer Oracle) with fake bank data only', () => {
    expect(CUSTOMERS.map((c) => c.customerId)).toEqual([1000, 1001, 1002, 1003, 1004]);
    for (const c of CUSTOMERS) {
      expect(c.bankDetails.bankIban).toMatch(/^XX\d{2}GHOST/); // XX is no ISO country: never a real IBAN
      expect(c.contactEmail).toMatch(/\.example$/);
      expect(c.contactPhone).toMatch(/^\+99 /);
    }
  });

  it('committed sample files and the COBOL program match the data (no drift)', () => {
    expect(Buffer.compare(readFileSync(ASCII_FILE), Buffer.from(buildCustomerMaster('ascii'))), fix).toBe(0);
    expect(Buffer.compare(readFileSync(EBCDIC_FILE), Buffer.from(buildCustomerMaster('ebcdic'))), fix).toBe(0);
    expect(readFileSync(PROGRAM_FILE, 'utf8'), fix).toBe(cobolProgram());
  });

  it('writes 340-byte records that decode back to the customers in both encodings', () => {
    const layout = customerLayout();
    expect(layout.size).toBe(340);
    for (const enc of ['ascii', 'ebcdic'] as const) {
      const file = buildCustomerMaster(enc);
      expect(file.length).toBe(340 * CUSTOMERS.length);
      CUSTOMERS.forEach((c, i) => {
        expect(decodeRecord(layout, file.subarray(i * 340, (i + 1) * 340), enc)).toMatchObject({ ...c });
      });
    }
  });

  it('renders a fixed-format COBOL program that writes every customer', () => {
    const src = cobolProgram();
    for (const l of src.split('\n')) expect(l.length).toBeLessThanOrEqual(72);
    expect(src).toContain('       COPY CUSTOMER.');
    expect(src).toContain('RECORD CONTAINS 340 CHARACTERS.');
    for (const c of CUSTOMERS) expect(src).toContain(`PERFORM CUSTOMER-${c.customerId}`);
    expect(src).toContain("MOVE 'Crypt & Keys Locksmiths'");
    expect(src).toContain('MOVE -45.20 TO OPEN-BALANCE');
  });

  it('offers an in-memory contract mock (file reader instead of fetch)', () => {
    const m = createContractMock();
    expect(m.adapter.encoding).toBe('ebcdic');
    expect(Buffer.from(m.adapter.readFile('any')).equals(Buffer.from(buildCustomerMaster('ebcdic')))).toBe(true);
  });
});
