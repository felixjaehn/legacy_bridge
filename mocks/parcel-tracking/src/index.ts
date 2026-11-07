export * from './data.ts';
export * from './service.ts';
import { createParcelTracking } from './service.ts';

/** In-memory Parcel Tracking for generated contract tests (see generated/parcel-tracking/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createParcelTracking({ today: () => '2026-11-06' });
  return { fetch: async (r) => app.fetch(r) };
}
