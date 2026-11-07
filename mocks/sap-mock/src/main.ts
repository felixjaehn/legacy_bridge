/**
 * Starts SAP mock on http://localhost:4710
 *   OData:  /sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV
 *   UI:     /ui
 * Env: SAP_MOCK_PORT, SAP_MOCK_DB (default .bridge/mocks/sap-mock.sqlite), SAP_MOCK_API_KEY (optional)
 */
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createSapMock, SERVICE_PATH } from './odata.ts';

const port = Number(process.env.SAP_MOCK_PORT ?? 4710);
const dbFile = resolve(
  process.env.SAP_MOCK_DB ?? join(process.env.BRIDGE_HOME ?? '.bridge', 'mocks', 'sap-mock.sqlite'),
);
mkdirSync(dirname(dbFile), { recursive: true });
const apiKey = process.env.SAP_MOCK_API_KEY;
const { app } = createSapMock({ dbFile, ...(apiKey ? { apiKey } : {}) });

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' });
console.error(`SAP mock on http://localhost:${port}${SERVICE_PATH}  ·  UI http://localhost:${port}/ui`);
console.error(`   db ${dbFile}${apiKey ? ' · APIKey required' : ' · no APIKey (set SAP_MOCK_API_KEY to require one)'}`);
