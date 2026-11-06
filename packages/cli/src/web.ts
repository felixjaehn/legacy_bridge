import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { NecroEnvironment } from '@necro/runtime';
import { createApprovalApp } from '@necro/web';
import { approvalBaseUrl } from './haunt.ts';
import { register, type Io } from './registry.ts';

/** `--port` wins, then the port of NECRO_APPROVAL_URL, then 4747. */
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
  // The screen only needs the approval store and the Book of the Dead; no app policies are evaluated here.
  const env = NecroEnvironment.open({ policies: [], approvalBaseUrl: base });
  const app = createApprovalApp({ env, devLogin, assistant: { root: process.cwd() } });
  const server = serve({ fetch: app.fetch, port: webPort(args, base), hostname: '127.0.0.1' });
  await new Promise<void>((ok, fail) => {
    if (server.listening) ok();
    server.once('listening', () => ok());
    server.once('error', fail);
  });
  const port = (server.address() as AddressInfo).port;
  io.err(`🕯 approval screen at http://localhost:${port}/approvals (state ${env.paths.home})`);
  io.err(`  generator assistant at http://localhost:${port}/assistant (drop folder ${process.cwd()}/legacy)`);
  io.err(
    devLogin
      ? `  dev login is on: demo users from ${env.paths.users} sign in by name. Use --no-dev-login to require passwords.`
      : `  users sign in with the passwordHash stored in ${env.paths.users}.`,
  );
  return {
    port,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

register(
  'web',
  'Serve the approval screen (default http://localhost:4747, --port, --no-dev-login)',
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
