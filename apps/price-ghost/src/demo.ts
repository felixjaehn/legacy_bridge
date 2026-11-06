/**
 * Price Ghost demo: Ghost SAP (OData mock), the approval screen and the Price Ghost MCP server (HTTP), all on
 * 127.0.0.1 and one state directory (NECRO_HOME, default ./.necro).
 *   pnpm demo:price-ghost        (or: pnpm --filter @necro/price-ghost demo)
 */
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { SERVICE_PATH, createGhostSap } from '@necro/ghost-sap';
import { NecroEnvironment, TokenRegistry, createHttpFetch, necroHome } from '@necro/runtime';
import { createApprovalApp, type SourceResolver } from '@necro/web';
import { mailSource } from './audit.ts';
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
  /** Bearer token for alice (price-ghost-writers). Shown once; only its hash is stored. */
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
  const sap = await listen(ghost.app.fetch, o.ports?.sap ?? 4710);

  const webPort = o.ports?.web ?? 4747;
  const webEnv = NecroEnvironment.open({ home, policies: [], approvalBaseUrl: 'http://localhost' });
  // The approval URL needs the real port, so Price Ghost is created after the web server is listening.
  let resolveSource: SourceResolver = () => undefined;
  const web = await listen(
    createApprovalApp({ env: webEnv, devLogin: true, sources: (a) => resolveSource(a) }).fetch,
    webPort,
  );
  const webUrl = `http://localhost:${web.port}`;

  const pg = createPriceGhost({
    home,
    baseUrl: `http://localhost:${sap.port}`,
    approvalBaseUrl: webUrl,
    ...(o.today ? { today: () => o.today! } : {}),
  });
  resolveSource = mailSource(pg.mails);
  const tokens = new TokenRegistry(pg.env.paths.tokens);
  const token = tokens.issue({
    audience: MCP_AUDIENCE,
    principal: 'alice',
    groups: ['price-ghost-writers'],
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const d = await startDemo();
  console.error(`👻 Ghost SAP        ${d.sapUrl}${SERVICE_PATH}  ·  retro UI ${d.sapUrl}/ui`);
  console.error(`🕯  Approval screen  ${d.webUrl}/approvals  (sign in as bob or carol; audit as erin at /audit)`);
  console.error(`💸 Price Ghost MCP  ${d.mcpUrl}  (audience ${MCP_AUDIENCE}, principal alice)`);
  console.error(`   Bearer token for alice (shown once): ${d.token}`);
  console.error(`   State in ${d.home}. Sample mails: apps/price-ghost/samples/*.eml. Stop with Ctrl+C.`);
}
