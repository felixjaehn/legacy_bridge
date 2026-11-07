/**
 * Starts the Payee Check SOAP mock on http://localhost:4730
 *   SOAP: /payee-check/VerificationService   WSDL: /payee-check/VerificationService?wsdl
 * Env: PAYEE_CHECK_PORT, PAYEE_CHECK_USER + PAYEE_CHECK_PASSWORD (optional basic auth)
 */
import { serve } from '@hono/node-server';
import { createPayeeCheck, SERVICE_PATH } from './service.ts';

const port = Number(process.env.PAYEE_CHECK_PORT ?? 4730);
const user = process.env.PAYEE_CHECK_USER;
const password = process.env.PAYEE_CHECK_PASSWORD;
const { app } = createPayeeCheck(user && password ? { credentials: { user, password } } : {});

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
console.error(`Payee Check on http://localhost:${port}${SERVICE_PATH}  ·  WSDL ${SERVICE_PATH}?wsdl`);
console.error(
  `   ${user && password ? 'basic auth required' : 'no auth (set PAYEE_CHECK_USER / PAYEE_CHECK_PASSWORD to require it)'}`,
);
