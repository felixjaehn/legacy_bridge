/**
 * The Payroll app demo: Payee Check mock (SOAP verification of payee), the approval screen with the auditor view and
 * the Payroll MCP server (HTTP, audience-bound token), all on 127.0.0.1 and one state directory (BRIDGE_HOME,
 * default ./.bridge). The payroll master is copied into that directory and the batch-input file lives there too,
 * so the demo never edits committed data.
 *   pnpm demo:payroll        (or: pnpm --filter @legacy-bridge/payroll demo)
 * Ports: PAYROLL_PAYEE_CHECK_PORT (4730), PAYROLL_WEB_PORT (4748), PAYROLL_MCP_PORT (4761); 0 = any free port.
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { PAYROLL_MASTER_FILE } from '@legacy-bridge/cobol-batch';
import { DEMO_IBANS, SERVICE_PATH, createPayeeCheck } from '@legacy-bridge/payee-check';
import { BridgeEnvironment, TokenRegistry, bridgeHome, createHttpFetch } from '@legacy-bridge/runtime';
import { createApprovalApp } from '@legacy-bridge/web';
import { loadConfig } from './config.ts';
import { createPayrollApp } from './server.ts';

export const MCP_AUDIENCE = 'bridge:payroll';

export interface DemoOptions {
  home?: string;
  /** Use 0 for free ports (tests). Defaults: Payee Check 4730, approval screen 4748, Payroll app 4761. */
  ports?: { payeeCheck?: number; web?: number; mcp?: number };
  /** Fixed "today" (YYYY-MM-DD) for the Payroll app. */
  today?: string;
}

export interface Demo {
  home: string;
  payeeCheckUrl: string;
  webUrl: string;
  mcpUrl: string;
  /** The demo's copy of the payroll master and its batch-input file (inside `home`). */
  files: { master: string; batch: string };
  /** Bearer token for alice (payroll-clerks). Shown once; only its hash is stored. */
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
  const dataDir = join(home, 'payroll');
  mkdirSync(dataDir, { recursive: true });
  const master = join(dataDir, 'PAYMAST.DAT');
  const batch = join(dataDir, 'PAYCHG.DAT');
  if (!existsSync(master)) copyFileSync(PAYROLL_MASTER_FILE, master);

  const payee = createPayeeCheck();
  const payeeServer = await listen(payee.app.fetch, o.ports?.payeeCheck ?? 4730);
  const payeeCheckUrl = `http://localhost:${payeeServer.port}`;

  // The approval screen asks Cedar for revealSensitive, so it loads the Payroll app policies too.
  const { policies } = loadConfig();
  const webEnv = BridgeEnvironment.open({ home, policies, approvalBaseUrl: 'http://localhost' });
  const web = await listen(createApprovalApp({ env: webEnv, devLogin: true }).fetch, o.ports?.web ?? 4748);
  const webUrl = `http://localhost:${web.port}`;

  const app = createPayrollApp({
    home,
    payeeCheckUrl,
    approvalBaseUrl: webUrl,
    masterFile: master,
    batchFile: batch,
    ...(o.today ? { today: () => o.today! } : {}),
  });
  const tokens = new TokenRegistry(app.env.paths.tokens);
  const token = tokens.issue({
    audience: MCP_AUDIENCE,
    principal: 'alice',
    groups: ['payroll-clerks'],
    label: 'payroll demo',
  });
  const mcpFetch = createHttpFetch({ factory: app.factory, tokens, audience: MCP_AUDIENCE });
  const mcp = await listen(mcpFetch, o.ports?.mcp ?? 4761);

  return {
    home,
    payeeCheckUrl,
    webUrl,
    mcpUrl: `http://localhost:${mcp.port}/mcp`,
    files: { master, batch },
    token,
    close: async () => {
      await mcp.close();
      await mcpFetch.close();
      await web.close();
      await payeeServer.close();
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
    ...(port('PAYROLL_PAYEE_CHECK_PORT') !== undefined ? { payeeCheck: port('PAYROLL_PAYEE_CHECK_PORT')! } : {}),
    ...(port('PAYROLL_WEB_PORT') !== undefined ? { web: port('PAYROLL_WEB_PORT')! } : {}),
    ...(port('PAYROLL_MCP_PORT') !== undefined ? { mcp: port('PAYROLL_MCP_PORT')! } : {}),
  };
  const d = await startDemo({ ports });
  console.error(`Payee Check     ${d.payeeCheckUrl}${SERVICE_PATH}  ·  WSDL ${SERVICE_PATH}?wsdl`);
  console.error(`Approval screen ${d.webUrl}/approvals  (sign in as bob or carol; audit as erin at /audit)`);
  console.error(`Payroll MCP     ${d.mcpUrl}  (audience ${MCP_AUDIENCE}, principal alice, group payroll-clerks)`);
  console.error(`   Bearer token for alice (shown once): ${d.token}`);
  console.error(`   Payroll master copy ${d.files.master}`);
  console.error(`   Batch-input file    ${d.files.batch}`);
  console.error(`   State in ${d.home}. Stop with Ctrl+C.`);
  console.error('Try this in your MCP client (all names, IBANs and salaries are invented):');
  console.error('  · "Find Jane Example in the payroll master."');
  console.error(
    `  · "Jane Example has a new account: IBAN ${DEMO_IBANS.match}, BIC TBNKXXP1XXX, from 2026-12-01. Propose the change."`,
  );
  console.error(
    `  · "John Sample sent the IBAN ${DEMO_IBANS.closeMatch} for 'John Sample', BIC TBNKXXP1XXX, from 2026-12-01." (close match: two approvers)`,
  );
  console.error(
    `  · "Change the account of Mira Testwood to ${DEMO_IBANS.noMatch}, BIC TBNKXXP1XXX." (no match: refused)`,
  );
  console.error(
    '  · "Annual review: raise the salaries of everyone in cost center CC2000 and of Jane Example by 3 % from 2027-01-01."',
  );
  console.error('  Then approve as bob on the approval screen and ask the agent to apply the change.');
}
