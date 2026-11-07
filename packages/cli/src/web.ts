import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { HostRegistry, BridgeEnvironment } from '@legacy-bridge/runtime';
import '@legacy-bridge/adapters';
import { createApprovalApp } from '@legacy-bridge/web';
import { approvalBaseUrl } from './serve.ts';
import { register, type Io } from './registry.ts';

/** `--port` wins, then the port of BRIDGE_APPROVAL_URL, then 4747. */
export function webPort(args: string[], baseUrl: string): number {
  const i = args.indexOf('--port');
  const raw = i >= 0 ? args[i + 1] : new URL(baseUrl).port || '4747';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error(`"${raw}" is not a valid port. Use a number like 4747.`);
  return port;
}

export async function startWeb(args: string[], io: Io): Promise<{ port: number; close: () => Promise<void> }> {
  const base = approvalBaseUrl();
  const devLogin = !args.includes('--no-dev-login');
  // Decisions need no app policies; revealing masked values does (Cedar action revealSensitive, default deny).
  const policyFiles = args.flatMap((a, i) => (a === '--policies' && args[i + 1] ? [args[i + 1]!] : []));
  const policies = policyFiles.map((f) => {
    try {
      return readFileSync(f, 'utf8');
    } catch {
      throw new Error(`Cannot read the policy file ${f}. Check the path after --policies.`);
    }
  });
  const env = BridgeEnvironment.open({ policies, approvalBaseUrl: base });
  const ci = args.indexOf('--console');
  const consoleRoot = ci >= 0 ? args[ci + 1] : undefined;
  if (ci >= 0 && (!consoleRoot || consoleRoot.startsWith('--')))
    throw new Error('Name the console folder after --console, e.g. --console .bridge/console.');
  const hosts = new HostRegistry();
  const app = createApprovalApp({
    env,
    devLogin,
    assistant: { root: process.cwd() },
    ...(consoleRoot ? { console: { root: resolve(consoleRoot), hosts } } : {}),
  });
  const server = serve({ fetch: app.fetch, port: webPort(args, base), hostname: '127.0.0.1' });
  await new Promise<void>((ok, fail) => {
    if (server.listening) ok();
    server.once('listening', () => ok());
    server.once('error', fail);
  });
  const port = (server.address() as AddressInfo).port;
  io.err(`approval screen at http://localhost:${port}/approvals (state ${env.paths.home})`);
  io.err(`  generator assistant at http://localhost:${port}/assistant (drop folder ${process.cwd()}/legacy)`);
  if (consoleRoot)
    io.err(
      `  console at http://localhost:${port}/projects (projects in ${resolve(consoleRoot)}), hosted MCP at http://localhost:${port}/mcp/<project>`,
    );
  io.err(
    devLogin
      ? `  dev login is on: demo users from ${env.paths.users} sign in by name. Use --no-dev-login to require passwords.`
      : `  users sign in with the passwordHash stored in ${env.paths.users}.`,
  );
  io.err(
    policyFiles.length
      ? `  ${policyFiles.length} policy file(s) loaded for revealing masked values (revealSensitive).`
      : '  sensitive values stay masked for everyone: no --policies file permits revealSensitive.',
  );
  return {
    port,
    close: async () => {
      await hosts.closeAll();
      await new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

register(
  'web',
  'Serve the approval screen (default http://localhost:4747, --port, --no-dev-login, --policies reveal.cedar, --console <dir>)',
  async (args, io) => {
    try {
      await startWeb(args, io);
    } catch (e) {
      io.err(`Cannot start the approval screen: ${(e as Error).message}`);
      return 1;
    }
    return new Promise<number>(() => {}); // run until killed
  },
);
