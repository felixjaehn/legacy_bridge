export * from './odata.ts';
export * from './db.ts';
// The RFC side (also served as @legacy-bridge/sap-mock/rfc for transport modules), so apps import the index only.
export {
  createRfcTransport,
  createSapMockRfc,
  type MockPurchaseOrder,
  type RfcParams,
  type SapMockRfc,
  type SapMockRfcCall,
  type SapMockRfcConnection,
  type SapMockRfcOptions,
  type SapMockRfcTransport,
} from './rfc.ts';
import { createSapMock } from './odata.ts';

/** In-memory SAP mock for generated contract tests (see generated/<system>/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createSapMock({ dbFile: ':memory:' });
  return { fetch: async (r) => app.fetch(r) };
}
