/**
 * The Procurement app demo: SAP mock (OData service and RFC purchasing BAPIs on one database), the approval screen and the
 * Procurement MCP server (HTTP, audience-bound token), all on 127.0.0.1 and one state directory (BRIDGE_HOME,
 * default ./.bridge).
 *   pnpm demo:procurement        (or: pnpm --filter @legacy-bridge/procurement demo)
 * Ports: PROCUREMENT_SAP_PORT (4710), PROCUREMENT_WEB_PORT (4747), PROCUREMENT_MCP_PORT (4760); 0 = any free port.
 */
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { SERVICE_PATH, createSapMock } from '@legacy-bridge/sap-mock';
import { createSapMockRfc } from '@legacy-bridge/sap-mock/rfc';
import { BridgeEnvironment, TokenRegistry, createHttpFetch, bridgeHome } from '@legacy-bridge/runtime';
import { createApprovalApp } from '@legacy-bridge/web';
import { APP_SYSTEM, createProcurementApp } from './server.ts';

export const MCP_AUDIENCE = `bridge:${APP_SYSTEM}`;

export interface DemoOptions {
  home?: string;
  /** Use 0 for free ports (tests). Defaults: SAP mock 4710, approval screen 4747, Procurement app 4760. */
  ports?: { sap?: number; web?: number; mcp?: number };
  /** Fixed "today" (YYYY-MM-DD) for the SAP mock and the Procurement app. */
  today?: string;
}

export interface Demo {
  home: string;
  sapUrl: string;
  webUrl: string;
  mcpUrl: string;
  /** Bearer token for alice (procurement-buyers). Shown once; only its hash is stored. */
  token: string;
  close(): Promise<void>;
}

async function listen(fetchImpl: (r: Request) => Response | Promise<Response>, port: number) {
  const server = serve({ fetch: fetchImpl, port, hostname: '127.0.0.1' });
  await new Promise<void>((ok, fail) => {
    if (server.listening) ok();
    server.once('listening', () => ok());
    server.once('error', fail);
  });
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

export async function startDemo(o: DemoOptions = {}): Promise<Demo> {
  const home = o.home ?? bridgeHome();
  mkdirSync(join(home, 'mocks'), { recursive: true });
  const sapMock = createSapMock({
    dbFile: join(home, 'mocks', 'sap-mock.sqlite'),
    ...(o.today ? { today: o.today } : {}),
  });
  // The RFC side shares the database, so a price posted over OData is the price a purchase order gets.
  const rfc = createSapMockRfc({
    db: sapMock.db,
    ...(o.today ? { today: () => o.today!.replace(/-/g, '') } : {}),
  });
  const sap = await listen(sapMock.app.fetch, o.ports?.sap ?? 4710);

  const webEnv = BridgeEnvironment.open({ home, policies: [], approvalBaseUrl: 'http://localhost' });
  const web = await listen(createApprovalApp({ env: webEnv, devLogin: true }).fetch, o.ports?.web ?? 4747);
  const webUrl = `http://localhost:${web.port}`;

  const pg = createProcurementApp({
    home,
    baseUrl: `http://localhost:${sap.port}`,
    approvalBaseUrl: webUrl,
    rfcTransport: rfc.transport,
    ...(o.today ? { today: () => o.today! } : {}),
  });
  const tokens = new TokenRegistry(pg.env.paths.tokens);
  const token = tokens.issue({
    audience: MCP_AUDIENCE,
    principal: 'alice',
    groups: ['procurement-buyers'],
    label: 'procurement demo',
  });
  const mcpFetch = createHttpFetch({ factory: pg.factory, tokens, audience: MCP_AUDIENCE });
  const mcp = await listen(mcpFetch, o.ports?.mcp ?? 4760);

  return {
    home,
    sapUrl: `http://localhost:${sap.port}`,
    webUrl,
    mcpUrl: `http://localhost:${mcp.port}/mcp`,
    token,
    close: async () => {
      await mcp.close();
      await mcpFetch.close();
      await web.close();
      await sap.close();
      sapMock.db.close();
    },
  };
}

const port = (name: string): number | undefined => {
  const v = process.env[name];
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`${name} must be a port number (0 = any free port).`);
  return n;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ports = {
    ...(port('PROCUREMENT_SAP_PORT') !== undefined ? { sap: port('PROCUREMENT_SAP_PORT')! } : {}),
    ...(port('PROCUREMENT_WEB_PORT') !== undefined ? { web: port('PROCUREMENT_WEB_PORT')! } : {}),
    ...(port('PROCUREMENT_MCP_PORT') !== undefined ? { mcp: port('PROCUREMENT_MCP_PORT')! } : {}),
  };
  const d = await startDemo({ ports });
  console.error(`SAP mock        ${d.sapUrl}${SERVICE_PATH}  ·  retro UI ${d.sapUrl}/ui  ·  RFC in process`);
  console.error(`Approval screen  ${d.webUrl}/approvals  (sign in as bob or carol; audit as erin at /audit)`);
  console.error(`💸 Procurement MCP  ${d.mcpUrl}  (audience ${MCP_AUDIENCE}, principal alice)`);
  console.error(`   Bearer token for alice (shown once): ${d.token}`);
  console.error(`   State in ${d.home}. Stop with Ctrl+C.`);
  console.error('Try this in your MCP client:');
  console.error('  · "Compare the prices of RM-1000 across all plants for 1000 pieces."');
  console.error(
    '  · "Propose 12.90 EUR per 100 PC for info record 5300000123 in org 1010 / plant 1010 from 2026-12-01."',
  );
  console.error(
    '  · Automatic (115.00 EUR, policy procurement-auto-approve-small-orders): "Order 1000 PC RM-1000 from supplier 17300001 for plant 1010 (org 1010), delivery in two weeks."',
  );
  console.error(
    '  · Four eyes (575.00 EUR): "Order 5000 PC RM-1000 from supplier 17300001 for plant 1010 (org 1010), delivery in two weeks."',
  );
  console.error('  For the price validity and the larger order, approve as bob on the approval screen and ask the');
  console.error('  agent to apply or commit it.');
}
