/**
 * `pnpm demo:stack` – every visual demo surface on 127.0.0.1 in one process and one temporary state directory:
 *   - Procurement demo: SAP mock (OData + RFC, retro UI /ui), its approval screen and auditor view, Procurement MCP
 *   - Payroll demo: Payee Check mock (SOAP), its approval screen and auditor view, Payroll MCP
 *   - Console (`bridge web --console`): upload, build flow, hosted MCP endpoints, generator assistant, and demo mode
 *     at /demo (the two reference examples on in-process mocks, see scripts/demo-examples.ts)
 * State lives in BRIDGE_HOME (default: a new folder under .bridge/tmp), one subfolder per surface, so the committed
 * payroll master and the repo's legacy/ drop folder are never touched.
 * Ports: DEMO_PORTS=0 picks free ports for everything; single ports via PROCUREMENT_SAP_PORT (4710),
 * PROCUREMENT_WEB_PORT (4747), PROCUREMENT_MCP_PORT (4760), PAYROLL_PAYEE_CHECK_PORT (4730), PAYROLL_WEB_PORT (4748),
 * PAYROLL_MCP_PORT (4761), CONSOLE_PORT (4749). Stop with Ctrl+C.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
// Registers the OData, SOAP, RFC and copybook adapters for the console's hosted endpoints (as `bridge web` does).
import '@legacy-bridge/adapters';
import * as payroll from '@legacy-bridge/payroll/demo';
import * as procurement from '@legacy-bridge/procurement/demo';
import { SERVICE_PATH as SAP_SERVICE_PATH } from '@legacy-bridge/sap-mock';
import { SERVICE_PATH as PAYEE_SERVICE_PATH } from '@legacy-bridge/payee-check';
import { BridgeEnvironment, HostRegistry } from '@legacy-bridge/runtime';
import { DemoSessions, createApprovalApp } from '@legacy-bridge/web';
import { examples as demoExamples } from './demo-examples.ts';
import { repoRoot } from './guard-lib.ts';

export interface StackPorts {
  sap?: number;
  procurementWeb?: number;
  procurementMcp?: number;
  payeeCheck?: number;
  payrollWeb?: number;
  payrollMcp?: number;
  console?: number;
}

export interface StackOptions {
  /** State directory; default a new folder under <repo>/.bridge/tmp. */
  home?: string;
  /** 0 = any free port. Defaults as in the two app demos, console 4749. */
  ports?: StackPorts;
  /** Fixed "today" (YYYY-MM-DD) for both apps. */
  today?: string;
}

export interface Stack {
  home: string;
  procurement: procurement.Demo;
  payroll: payroll.Demo;
  console: { url: string; root: string; workspace: string; home: string; hosts: HostRegistry; demo: DemoSessions };
  /** Every URL a person opens in the demo, by label. */
  urls: Array<[label: string, url: string]>;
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

/** Starts the whole demo; `close()` stops every server (in reverse order). */
export async function startStack(o: StackOptions = {}): Promise<Stack> {
  const base = join(repoRoot(), '.bridge', 'tmp');
  mkdirSync(base, { recursive: true });
  const home = resolve(o.home ?? mkdtempSync(join(base, 'demo-stack-')));
  const p = o.ports ?? {};
  const today = o.today ? { today: o.today } : {};
  const closers: Array<() => Promise<void>> = [];
  try {
    const proc = await procurement.startDemo({
      home: join(home, 'procurement'),
      ports: { sap: p.sap ?? 4710, web: p.procurementWeb ?? 4747, mcp: p.procurementMcp ?? 4760 },
      ...today,
    });
    closers.push(proc.close);
    const pay = await payroll.startDemo({
      home: join(home, 'payroll'),
      ports: { payeeCheck: p.payeeCheck ?? 4730, web: p.payrollWeb ?? 4748, mcp: p.payrollMcp ?? 4761 },
      ...today,
    });
    closers.push(pay.close);

    // The console as `bridge web --console` starts it, with its own state and an own assistant workspace.
    const consoleHome = join(home, 'console');
    const root = join(consoleHome, 'projects-root');
    const workspace = join(consoleHome, 'workspace');
    for (const d of [root, join(workspace, 'legacy'), join(workspace, 'generated')]) mkdirSync(d, { recursive: true });
    const env = BridgeEnvironment.open({ home: consoleHome, policies: [], approvalBaseUrl: 'http://localhost' });
    const hosts = new HostRegistry();
    closers.push(() => hosts.closeAll());
    // Demo mode: per-visitor folders inside the stack's state directory, so they go with it.
    const demoRoot = join(consoleHome, 'demo');
    mkdirSync(demoRoot, { recursive: true });
    const demo = new DemoSessions({ examples: demoExamples, root: demoRoot });
    const app = createApprovalApp({
      env,
      devLogin: true,
      assistant: { root: workspace },
      console: { root, hosts },
      demo,
    });
    const web = await listen(app.fetch, p.console ?? 4749);
    closers.push(web.close);
    const consoleUrl = `http://localhost:${web.port}`;

    const urls: Array<[string, string]> = [
      ['Demo mode (start here)', `${consoleUrl}/demo`],
      ['Console: projects (upload, build flow, host)', `${consoleUrl}/projects`],
      ['Console: generator assistant', `${consoleUrl}/assistant`],
      ['SAP mock: retro UI', `${proc.sapUrl}/ui`],
      ['SAP mock: OData service', `${proc.sapUrl}${SAP_SERVICE_PATH}/$metadata`],
      ['Procurement: approval screen', `${proc.webUrl}/approvals`],
      ['Procurement: auditor view', `${proc.webUrl}/audit`],
      ['Procurement: MCP endpoint', proc.mcpUrl],
      ['Payee Check mock: WSDL', `${pay.payeeCheckUrl}${PAYEE_SERVICE_PATH}?wsdl`],
      ['Payroll: approval screen', `${pay.webUrl}/approvals`],
      ['Payroll: auditor view', `${pay.webUrl}/audit`],
      ['Payroll: MCP endpoint', pay.mcpUrl],
    ];
    return {
      home,
      procurement: proc,
      payroll: pay,
      console: { url: consoleUrl, root, workspace, home: consoleHome, hosts, demo },
      urls,
      close: async () => {
        while (closers.length) await closers.pop()!();
      },
    };
  } catch (e) {
    while (closers.length) await closers.pop()!();
    throw e;
  }
}

const port = (name: string): number | undefined => {
  const v = process.env[name] ?? (process.env.DEMO_PORTS === '0' ? '0' : undefined);
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`${name} must be a port number (0 = any free port).`);
  return n;
};

/** Ports from the environment (see the header comment). */
export function portsFromEnv(): StackPorts {
  const pick: Array<[keyof StackPorts, string]> = [
    ['sap', 'PROCUREMENT_SAP_PORT'],
    ['procurementWeb', 'PROCUREMENT_WEB_PORT'],
    ['procurementMcp', 'PROCUREMENT_MCP_PORT'],
    ['payeeCheck', 'PAYROLL_PAYEE_CHECK_PORT'],
    ['payrollWeb', 'PAYROLL_WEB_PORT'],
    ['payrollMcp', 'PAYROLL_MCP_PORT'],
    ['console', 'CONSOLE_PORT'],
  ];
  return Object.fromEntries(pick.flatMap(([k, env]) => (port(env) === undefined ? [] : [[k, port(env)!]])));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let stack: Stack;
  try {
    stack = await startStack({
      ports: portsFromEnv(),
      ...(process.env.BRIDGE_HOME ? { home: process.env.BRIDGE_HOME } : {}),
    });
  } catch (e) {
    console.error(`Cannot start the demo stack: ${(e as Error).message}`);
    console.error('A port may be in use. Stop the other demo or run with DEMO_PORTS=0 for free ports.');
    process.exit(1);
  }
  const width = Math.max(...stack.urls.map(([l]) => l.length));
  console.error('Legacy Bridge demo stack (all on 127.0.0.1, invented test data only)');
  for (const [label, url] of stack.urls) console.error(`  ${label.padEnd(width)}  ${url}`);
  console.error(`  Bearer token for alice, Procurement MCP (shown once): ${stack.procurement.token}`);
  console.error(`  Bearer token for alice, Payroll MCP (shown once):     ${stack.payroll.token}`);
  console.error(`  Sign in as alice (requester), bob or carol (approvers), erin (auditor).`);
  console.error(
    `  Console upload: legacy/inforecord.edmx with target base URL ${stack.procurement.sapUrl} and service path ${SAP_SERVICE_PATH}`,
  );
  console.error(`  State in ${stack.home}. Stop with Ctrl+C.`);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    console.error('Stopping the demo stack ...');
    void stack.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
