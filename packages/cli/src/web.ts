import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { HostRegistry, BridgeEnvironment } from '@legacy-bridge/runtime';
import '@legacy-bridge/adapters';
import { DemoSessions, createApprovalApp, type DemoExample } from '@legacy-bridge/web';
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

/** Demo examples module used by default when dev login is on (relative to the working directory). */
export const DEFAULT_DEMO_MODULE = join('scripts', 'demo-examples.ts');

/**
 * Which demo examples module to load: `--no-demo` none, `--demo <module>` that one, `--demo` alone or dev login with
 * the default module present the default. Without dev login the demo stays off unless `--demo` asks for it.
 */
export function demoModule(args: string[], devLogin: boolean, cwd = process.cwd()): string | undefined {
  if (args.includes('--no-demo')) return undefined;
  const i = args.indexOf('--demo');
  const given = i >= 0 && args[i + 1] && !args[i + 1]!.startsWith('--') ? args[i + 1]! : undefined;
  if (given) return resolve(cwd, given);
  const fallback = resolve(cwd, DEFAULT_DEMO_MODULE);
  if (i >= 0) {
    if (!existsSync(fallback))
      throw new Error(`--demo needs a module with demo examples. Name it after --demo or add ${DEFAULT_DEMO_MODULE}.`);
    return fallback;
  }
  return devLogin && existsSync(fallback) ? fallback : undefined;
}

/** Loads the `examples` (or default) export of a demo examples module. */
export async function loadDemoExamples(file: string): Promise<DemoExample[]> {
  if (!existsSync(file)) throw new Error(`Cannot find the demo examples module ${file}. Check the path after --demo.`);
  const mod = (await import(pathToFileURL(file).href)) as { examples?: unknown; default?: unknown };
  const examples = mod.examples ?? mod.default;
  if (!Array.isArray(examples) || !examples.length)
    throw new Error(`${file} must export \`examples\`, an array of demo examples. See scripts/demo-examples.ts.`);
  return examples as DemoExample[];
}

export async function startWeb(args: string[], io: Io): Promise<{ port: number; close: () => Promise<void> }> {
  const base = approvalBaseUrl();
  const publicDemo = args.includes('--public-demo') || process.env.BRIDGE_PUBLIC_DEMO === '1';
  const devLogin = publicDemo ? false : !args.includes('--no-dev-login');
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
  // In public-demo mode always load the default demo module; never accept arbitrary module paths or mount console/assistant.
  const demoFile = publicDemo ? resolve(process.cwd(), DEFAULT_DEMO_MODULE) : demoModule(args, devLogin);
  const demo = demoFile ? new DemoSessions({ examples: await loadDemoExamples(demoFile) }) : undefined;
  const envAllowedHosts = process.env.BRIDGE_ALLOWED_HOSTS?.split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const demoNotice = process.env.BRIDGE_DEMO_NOTICE?.trim() || undefined;
  const app = createApprovalApp({
    env,
    devLogin,
    ...(!publicDemo ? { assistant: { root: process.cwd() } } : {}),
    ...(!publicDemo && consoleRoot ? { console: { root: resolve(consoleRoot), hosts } } : {}),
    ...(demo ? { demo } : {}),
    ...(publicDemo ? { publicDemo: true } : {}),
    ...(demoNotice ? { demoNotice } : {}),
    ...(envAllowedHosts && envAllowedHosts.length ? { allowedHosts: envAllowedHosts } : {}),
  });
  const hostname = publicDemo ? '0.0.0.0' : '127.0.0.1';
  const hasPortFlag = args.includes('--port');
  const rawPort = !hasPortFlag && process.env.PORT ? Number(process.env.PORT) : undefined;
  const port =
    rawPort !== undefined && Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535
      ? rawPort
      : hasPortFlag
        ? webPort(args, base)
        : publicDemo
          ? 4710
          : webPort(args, base);
  const server = serve({ fetch: app.fetch, port, hostname });
  await new Promise<void>((ok, fail) => {
    if (server.listening) ok();
    server.once('listening', () => ok());
    server.once('error', fail);
  });
  const actualPort = (server.address() as AddressInfo).port;
  if (publicDemo) {
    io.err(`public demo at http://0.0.0.0:${actualPort}/ (state ${env.paths.home})`);
  } else {
    io.err(`approval screen at http://localhost:${actualPort}/approvals (state ${env.paths.home})`);
  }
  if (demo && demoFile)
    io.err(
      `  demo mode at http://${publicDemo ? '0.0.0.0' : 'localhost'}:${actualPort}/demo (${demo.examples.length} examples from ${relative(process.cwd(), demoFile) || demoFile}; per-visitor state in ${demo.root}).${publicDemo ? '' : ' Use --no-demo to turn it off.'}`,
    );
  if (!publicDemo) {
    io.err(`  generator assistant at http://localhost:${actualPort}/assistant (drop folder ${process.cwd()}/legacy)`);
    if (consoleRoot)
      io.err(
        `  console at http://localhost:${actualPort}/projects (projects in ${resolve(consoleRoot)}), hosted MCP at http://localhost:${actualPort}/mcp/<project>`,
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
  }
  return {
    port: actualPort,
    close: async () => {
      await hosts.closeAll();
      await new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

register(
  'web',
  'Serve the approval screen (default http://localhost:4747, --port, --no-dev-login, --policies reveal.cedar, --console <dir>, --demo [module], --no-demo, --public-demo / BRIDGE_PUBLIC_DEMO=1)',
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
