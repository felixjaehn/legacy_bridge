export * from './data.ts';
export * from './service.ts';
import { createHauntedPost } from './service.ts';

/** In-memory Haunted Post for generated contract tests (see generated/haunted-post/tests). */
export function createContractMock(): { fetch: (r: Request) => Promise<Response> } {
  const { app } = createHauntedPost({ today: () => '2026-11-06' });
  return { fetch: async (r) => app.fetch(r) };
}
