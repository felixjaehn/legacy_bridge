export * from './customers.ts';
export * from './master.ts';
export * from './employees.ts';
// The payroll contract mock is the subpath export @legacy-bridge/cobol-batch/payroll.
export {
  buildPayrollMaster,
  PAY_CHANGE_COPYBOOK_FILE,
  PAY_CHANGE_FILE,
  payChangeLayout,
  PAYROLL_COPYBOOK_FILE,
  PAYROLL_MASTER_FILE,
  PAYROLL_UPDATE_PROGRAM_FILE,
  payrollLayout,
  readPayChanges,
} from './payroll.ts';
import type { Encoding } from '@legacy-bridge/adapter-copybook';
import { buildCustomerMaster } from './master.ts';

/**
 * In-memory customer master for generated contract tests (see generated/customer-master/tests).
 * A file-based system has no HTTP endpoint, so the mock hands the adapter a file reader instead of `fetch`.
 */
export function createContractMock(encoding: Encoding = 'ebcdic'): {
  adapter: { encoding: Encoding; recordSeparator: 'none'; readFile: (path: string) => Uint8Array };
} {
  const bytes = buildCustomerMaster(encoding);
  return { adapter: { encoding, recordSeparator: 'none', readFile: () => bytes } };
}
