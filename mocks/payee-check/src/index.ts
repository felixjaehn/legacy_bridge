export * from './data.ts';
export * from './service.ts';
import { createPayeeCheck } from './service.ts';

/** In-memory Payee Check for generated contract tests (see generated/payee-check/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createPayeeCheck();
  return { fetch: async (r) => app.fetch(r) };
}
