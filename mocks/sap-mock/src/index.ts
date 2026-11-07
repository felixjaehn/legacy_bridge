export * from './odata.ts';
export * from './db.ts';
import { createSapMock } from './odata.ts';

/** In-memory SAP mock for generated contract tests (see generated/<system>/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createSapMock({ dbFile: ':memory:' });
  return { fetch: async (r) => app.fetch(r) };
}
