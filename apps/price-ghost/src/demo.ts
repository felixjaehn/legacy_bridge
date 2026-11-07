/**
 * Price Ghost demo: Ghost SAP (OData service and RFC purchasing BAPIs on one database), the approval screen and the
 * Price Ghost MCP server (HTTP, audience-bound token), all on 127.0.0.1 and one state directory (NECRO_HOME,
 * default ./.necro).
 *   pnpm demo:price-ghost        (or: pnpm --filter @necro/price-ghost demo)
 * Ports: PRICE_GHOST_SAP_PORT (4710), PRICE_GHOST_WEB_PORT (4747), PRICE_GHOST_MCP_PORT (4760); 0 = any free port.
 */
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { SERVICE_PATH, createGhostSap } from '@necro/ghost-sap';
import { createGhostRfc } from '@necro/ghost-sap/rfc';
import { NecroEnvironment, TokenRegistry, createHttpFetch, necroHome } from '@necro/runtime';
import { createApprovalApp } from '@necro/web';
import { APP_SYSTEM, createPriceGhost } from './server.ts';

export const MCP_AUDIENCE = `necro:${APP_SYSTEM}`;

export interface DemoOptions {
  home?: string;
  /** Use 0 for free ports (tests). Defaults: Ghost SAP 4710, approval screen 4747, Price Ghost 4760. */
  ports?: { sap?: number; web?: number; mcp?: number };
  /** Fixed "today" (YYYY-MM-DD) for Ghost SAP and Price Ghost. */
  today?: string;
}

export interface Demo {
  home: string;
  sapUrl: string;
  webUrl: string;
  mcpUrl: string;
  /** Bearer token for alice (price-ghost-buyers). Shown once; only its hash is stored. */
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
  const home = o.home ?? necroHome();
  mkdirSync(join(home, 'mocks'), { recursive: true });
  const ghost = createGhostSap({
    dbFile: join(home, 'mocks', 'ghost-sap.sqlite'),
    ...(o.today ? { today: o.today } : {}),
  });
  // The RFC side shares the database, so a price posted over OData is the price a purchase order gets.
  const rfc = createGhostRfc({
    db: ghost.db,
    ...(o.today ? { today: () => o.today!.replace(/-/g, '') } : {}),
  });
  const sap = await listen(ghost.app.fetch, o.ports?.sap ?? 4710);

  const webEnv = NecroEnvironment.open({ home, policies: [], approvalBaseUrl: 'http://localhost' });
  const web = await listen(createApprovalApp({ env: webEnv, devLogin: true }).fetch, o.ports?.web ?? 4747);
  const webUrl = `http://localhost:${web.port}`;

  const pg = createPriceGhost({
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
    groups: ['price-ghost-buyers'],
    label: 'price-ghost demo',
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
      ghost.db.close();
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
    ...(port('PRICE_GHOST_SAP_PORT') !== undefined ? { sap: port('PRICE_GHOST_SAP_PORT')! } : {}),
    ...(port('PRICE_GHOST_WEB_PORT') !== undefined ? { web: port('PRICE_GHOST_WEB_PORT')! } : {}),
    ...(port('PRICE_GHOST_MCP_PORT') !== undefined ? { mcp: port('PRICE_GHOST_MCP_PORT')! } : {}),
  };
  const d = await startDemo({ ports });
  console.error(`👻 Ghost SAP        ${d.sapUrl}${SERVICE_PATH}  ·  retro UI ${d.sapUrl}/ui  ·  RFC in process`);
  console.error(`🕯  Approval screen  ${d.webUrl}/approvals  (sign in as bob or carol; audit as erin at /audit)`);
  console.error(`💸 Price Ghost MCP  ${d.mcpUrl}  (audience ${MCP_AUDIENCE}, principal alice)`);
  console.error(`   Bearer token for alice (shown once): ${d.token}`);
  console.error(`   State in ${d.home}. Stop with Ctrl+C.`);
  console.error('Try this in your MCP client:');
  console.error('  · "Compare the prices of RM-1000 across all plants for 1000 pieces."');
  console.error(
    '  · "Propose 12.90 EUR per 100 PC for info record 5300000123 in org 1010 / plant 1010 from 2026-12-01."',
  );
  console.error('  · "Order 1000 PC RM-1000 from supplier 17300001 for plant 1010 (org 1010), delivery in two weeks."');
  console.error('  Then approve as bob on the approval screen and ask the agent to apply or commit it.');
}
