/**
 * Starts Ghost SAP on http://localhost:4710
 *   OData:  /sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV
 *   UI:     /ui
 * Env: GHOST_SAP_PORT, GHOST_SAP_DB (default .necro/mocks/ghost-sap.sqlite), GHOST_SAP_API_KEY (optional)
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createGhostSap, SERVICE_PATH } from './odata.ts';

const port = Number(process.env.GHOST_SAP_PORT ?? 4710);
const dbFile = resolve(
  process.env.GHOST_SAP_DB ?? join(process.env.NECRO_HOME ?? '.necro', 'mocks', 'ghost-sap.sqlite'),
);
mkdirSync(dirname(dbFile), { recursive: true });
const apiKey = process.env.GHOST_SAP_API_KEY;
const { app } = createGhostSap({ dbFile, ...(apiKey ? { apiKey } : {}) });

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
console.error(`👻 Ghost SAP on http://localhost:${port}${SERVICE_PATH}  ·  UI http://localhost:${port}/ui`);
console.error(
  `   db ${dbFile}${apiKey ? ' · APIKey required' : ' · no APIKey (set GHOST_SAP_API_KEY to require one)'}`,
);
