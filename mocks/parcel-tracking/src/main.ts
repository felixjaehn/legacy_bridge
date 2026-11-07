/**
 * Starts the Parcel Tracking SOAP mock on http://localhost:4720
 *   SOAP: /parcel-tracking/TrackingService   WSDL: /parcel-tracking/TrackingService?wsdl
 * Env: PARCEL_TRACKING_PORT, PARCEL_TRACKING_USER + PARCEL_TRACKING_PASSWORD (optional basic auth)
 */
import { serve } from '@hono/node-server';
import { createParcelTracking, SERVICE_PATH } from './service.ts';

const port = Number(process.env.PARCEL_TRACKING_PORT ?? 4720);
const user = process.env.PARCEL_TRACKING_USER;
const password = process.env.PARCEL_TRACKING_PASSWORD;
const { app } = createParcelTracking(user && password ? { credentials: { user, password } } : {});

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
console.error(`📮 Parcel Tracking on http://localhost:${port}${SERVICE_PATH}  ·  WSDL ${SERVICE_PATH}?wsdl`);
console.error(
  `   ${user && password ? 'basic auth required' : 'no auth (set PARCEL_TRACKING_USER / PARCEL_TRACKING_PASSWORD to require it)'}`,
);
