export * from './customers.ts';
export * from './master.ts';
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
