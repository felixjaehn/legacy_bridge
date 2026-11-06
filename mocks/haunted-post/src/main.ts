/**
 * Starts the Haunted Post SOAP mock on http://localhost:4720
 *   SOAP: /haunted-post/TrackingService   WSDL: /haunted-post/TrackingService?wsdl
 * Env: HAUNTED_POST_PORT, HAUNTED_POST_USER + HAUNTED_POST_PASSWORD (optional basic auth)
 */
import { serve } from '@hono/node-server';
import { createHauntedPost, SERVICE_PATH } from './service.ts';

const port = Number(process.env.HAUNTED_POST_PORT ?? 4720);
const user = process.env.HAUNTED_POST_USER;
const password = process.env.HAUNTED_POST_PASSWORD;
const { app } = createHauntedPost(user && password ? { credentials: { user, password } } : {});

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
console.error(`📮 Haunted Post on http://localhost:${port}${SERVICE_PATH}  ·  WSDL ${SERVICE_PATH}?wsdl`);
console.error(
  `   ${user && password ? 'basic auth required' : 'no auth (set HAUNTED_POST_USER / HAUNTED_POST_PASSWORD to require it)'}`,
);
