import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRecord, encodeRecord } from '@legacy-bridge/adapter-copybook';
import { detectIbans, ibanValid } from '@legacy-bridge/pii-guard';
import { describe, expect, it } from 'vitest';
import {
  buildPayrollMaster,
  EMPLOYEES,
  PAY_CHANGE_COPYBOOK_FILE,
  payChangeLayout,
  PAYROLL_COPYBOOK_FILE,
  PAYROLL_MASTER_FILE,
  PAYROLL_UPDATE_PROGRAM_FILE,
  payrollLayout,
  readPayChanges,
} from '../src/index.ts';
import { createContractMock } from '../src/payroll.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const fix = 'Run node --import tsx mocks/cobol-batch/src/write-sample.ts and commit the result.';

describe('Cobol Batch mock: payroll master', () => {
  it('uses the same copybooks as legacy/payroll.cpy and legacy/payroll-change.cpy', () => {
    expect(readFileSync(PAYROLL_COPYBOOK_FILE, 'utf8'), fix).toBe(
      readFileSync(join(root, 'legacy/payroll.cpy'), 'utf8'),
    );
    expect(readFileSync(PAY_CHANGE_COPYBOOK_FILE, 'utf8'), fix).toBe(
      readFileSync(join(root, 'legacy/payroll-change.cpy'), 'utf8'),
    );
  });

  it('has eight invented employees whose IBANs are checksum-valid but can never be real (country XX)', () => {
    expect(EMPLOYEES).toHaveLength(8);
    expect(new Set(EMPLOYEES.map((e) => e.employeeId)).size).toBe(8);
    for (const e of EMPLOYEES) {
      expect(e.bankDetails.iban).toMatch(/^XX\d{2}TBNK\d{12}$/);
      expect(ibanValid(e.bankDetails.iban)).toBe(true);
      // The PII Guard finds them in free text too.
      expect(detectIbans(`pay to ${e.bankDetails.iban} please`).map((s) => s.value)).toEqual([e.bankDetails.iban]);
    }
  });

  it('committed PAYMAST.DAT matches the employees (no drift)', () => {
    expect(Buffer.compare(readFileSync(PAYROLL_MASTER_FILE), Buffer.from(buildPayrollMaster('ascii'))), fix).toBe(0);
  });

  it('writes 200-byte records that decode back to the employees in both encodings', () => {
    const layout = payrollLayout();
    expect(layout.size).toBe(200);
    for (const enc of ['ascii', 'ebcdic'] as const) {
      const file = buildPayrollMaster(enc);
      expect(file.length).toBe(200 * EMPLOYEES.length);
      EMPLOYEES.forEach((e, i) => {
        expect(decodeRecord(layout, file.subarray(i * 200, (i + 1) * 200), enc)).toMatchObject({ ...e });
      });
    }
  });

  it('decodes a batch-input file of 200-byte change records and refuses a damaged one', () => {
    const layout = payChangeLayout();
    expect(layout.size).toBe(200);
    const change = {
      changeType: 'S',
      employeeId: 10000003,
      effectiveDate: 20261201,
      salaryChange: { newMonthlySalary: '4100.00', newSalaryCurrency: 'EUR' },
      reasonCode: 'PROM',
      approvalRef: 'approval-1',
      correlationId: 'corr-1',
    };
    const bytes = encodeRecord(layout, change, 'ascii');
    expect(readPayChanges(bytes)).toEqual([expect.objectContaining(change)]);
    expect(() => readPayChanges(bytes.subarray(0, 150))).toThrow(/not a whole number of 200-byte change records/);
  });

  it('hands the generated contract tests an in-memory master', () => {
    const { adapter } = createContractMock();
    expect(adapter.encoding).toBe('ascii');
    expect(Buffer.compare(Buffer.from(adapter.readFile('ignored')), Buffer.from(buildPayrollMaster()))).toBe(0);
  });

  it('has a fixed-format PAYUPD program that copies both copybooks and refuses unstamped changes', () => {
    const src = readFileSync(PAYROLL_UPDATE_PROGRAM_FILE, 'utf8');
    for (const l of src.split('\n')) expect(l.length).toBeLessThanOrEqual(72);
    expect(src).toContain('       COPY PAYROLL.');
    expect(src).toContain('       COPY PAYCHG.');
    expect(src).toContain("MOVE 'no approval reference' TO WS-REASON");
    expect(src).toMatch(/NOT compiled or run/);
  });
});
