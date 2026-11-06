export * from './odata.ts';
export * from './db.ts';
import { createGhostSap } from './odata.ts';

/** In-memory Ghost SAP for generated contract tests (see generated/<system>/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createGhostSap({ dbFile: ':memory:' });
  return { fetch: async (r) => app.fetch(r) };
}
