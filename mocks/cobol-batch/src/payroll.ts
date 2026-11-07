/**
 * The payroll master file PAYMAST.DAT (legacy/payroll.cpy) built with the TypeScript codec from invented employees,
 * plus the change-record layout of the batch-input file PAYCHG.DAT (legacy/payroll-change.cpy). The nightly batch
 * cobol/PAYUPD.cbl would apply the change records to the master; it is written but not run here (no GnuCOBOL).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeRecord,
  encodeRecord,
  parseCopybookLayout,
  type Encoding,
  type RecordLayout,
} from '@legacy-bridge/adapter-copybook';
import { EMPLOYEES, type Employee } from './employees.ts';
import { MOCK_DIR } from './master.ts';

export const PAYROLL_COPYBOOK_FILE = join(MOCK_DIR, 'cobol/PAYROLL.cpy');
export const PAY_CHANGE_COPYBOOK_FILE = join(MOCK_DIR, 'cobol/PAYCHG.cpy');
export const PAYROLL_UPDATE_PROGRAM_FILE = join(MOCK_DIR, 'cobol/PAYUPD.cbl');
/** ASCII payroll master as GnuCOBOL on Linux writes it (RECORD SEQUENTIAL, 200-byte records, no separators). */
export const PAYROLL_MASTER_FILE = join(MOCK_DIR, 'data/PAYMAST.DAT');
/** Batch-input file the change records are appended to; created on the first approved change, never committed. */
export const PAY_CHANGE_FILE = join(MOCK_DIR, 'data/PAYCHG.DAT');

export function payrollLayout(): RecordLayout {
  return parseCopybookLayout(readFileSync(PAYROLL_COPYBOOK_FILE, 'utf8'))[0]!;
}

export function payChangeLayout(): RecordLayout {
  return parseCopybookLayout(readFileSync(PAY_CHANGE_COPYBOOK_FILE, 'utf8'))[0]!;
}

/** All employees as one fixed-length file (200 bytes per record, no separators). */
export function buildPayrollMaster(
  encoding: Encoding = 'ascii',
  employees: readonly Employee[] = EMPLOYEES,
): Uint8Array {
  const layout = payrollLayout();
  const out = new Uint8Array(layout.size * employees.length);
  employees.forEach((e, i) => out.set(encodeRecord(layout, { ...e }, encoding), i * layout.size));
  return out;
}

/** Decodes a batch-input file into change records (to show what the nightly batch will apply). */
export function readPayChanges(bytes: Uint8Array, encoding: Encoding = 'ascii'): Array<Record<string, unknown>> {
  const layout = payChangeLayout();
  if (bytes.length % layout.size !== 0)
    throw new Error(
      `The batch-input file has ${bytes.length} bytes, which is not a whole number of ${layout.size}-byte change records. Ask the batch operator to check it.`,
    );
  return Array.from({ length: bytes.length / layout.size }, (_, i) =>
    decodeRecord(layout, bytes.subarray(i * layout.size, (i + 1) * layout.size), encoding),
  );
}

/** In-memory payroll master for generated contract tests (generated/payroll/tests). */
export function createContractMock(): {
  adapter: { encoding: Encoding; recordSeparator: 'none'; readFile: (path: string) => Uint8Array };
} {
  const bytes = buildPayrollMaster('ascii');
  return { adapter: { encoding: 'ascii', recordSeparator: 'none', readFile: () => bytes } };
}
