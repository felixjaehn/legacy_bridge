import { serve } from '@hono/node-server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import {
  NecroEnvironment,
  TokenRegistry,
  createAdapter,
  createHttpFetch,
  createNecroServerFactory,
  loadTarget,
  statePaths,
} from '@necro/runtime';
import '@necro/adapters';
import { register } from './registry.ts';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function flags(args: string[], name: string): string[] {
  return args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
}

export function approvalBaseUrl(): string {
  return process.env.NECRO_APPROVAL_URL ?? 'http://localhost:4747';
}

/**
 * Everything `necro haunt` wires before it opens a transport: the generated target, the environment (Book of the
 * Dead, Gatekeeper, PII guard under NECRO_HOME) and the MCP server factory. `adapter` overrides adapter settings
 * from necro.config.json (tests pass an in-process `fetch` here).
 */
export async function prepareHaunt(
  targetPath: string,
  o: { policyFiles?: string[]; adapter?: Record<string, unknown> } = {},
) {
  const t = loadTarget(targetPath, o.policyFiles ?? []);
  const env = NecroEnvironment.open({ policies: t.policies, approvalBaseUrl: approvalBaseUrl() });
  const adapter = await createAdapter(
    o.adapter ? { ...t, config: { ...t.config, adapter: { ...t.config.adapter, ...o.adapter } } } : t,
  );
  const factory = createNecroServerFactory({
    ir: t.ir,
    adapter,
    env,
    ...(t.config.maxResults ? { maxResults: t.config.maxResults } : {}),
  });
  return { target: t, env, adapter, factory };
}

register('haunt', 'Start a generated MCP server (stdio by default, --http [--port 4800])', async (args, io) => {
  const target = args.find((a, i) => !a.startsWith('--') && !['--port', '--policies'].includes(args[i - 1] ?? ''));
  if (!target) {
    io.err('Usage: necro haunt <generated/<name>|ir.json> [--http] [--port 4800] [--policies extra.cedar]');
    return 2;
  }
  const { target: t, factory } = await prepareHaunt(target, { policyFiles: flags(args, '--policies') });
  if (!t.policies.length) io.err('⚠ no app policies loaded – every call will be denied (default deny).');
  if (args.includes('--http')) {
    const port = Number(flag(args, '--port') ?? 4800);
    const audience = `necro:${t.ir.system.id}`;
    const fetchImpl = createHttpFetch({ factory, tokens: new TokenRegistry(statePaths().tokens), audience });
    serve({ fetch: fetchImpl, port, hostname: '127.0.0.1' });
    io.err(`🕯 haunting ${t.ir.system.name} at http://localhost:${port}/mcp (audience ${audience})`);
    io.err(`  issue a token: necro token issue --audience ${audience} --principal <id> --groups <g1,g2>`);
    return new Promise<number>(() => {}); // run until killed
  }

  const principal = process.env.NECRO_PRINCIPAL;
  if (!principal) {
    io.err('Set NECRO_PRINCIPAL (and NECRO_GROUPS) – the person on whose behalf the agent works.');
    return 2;
  }
  const groups = (process.env.NECRO_GROUPS ?? '')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);
  // stdout is the MCP channel – everything human-readable goes to stderr.
  io.err(
    `🕯 haunting ${t.ir.system.name} over stdio for ${principal} [${groups.join(', ')}], ${t.ir.operations.length} tools, ${t.policyFiles.length} policy file(s)`,
  );
  serveStdio(() => factory({ principal: { id: principal, groups } }));
  return new Promise<number>(() => {});
});

register('token issue', 'Issue a bearer token for an HTTP Necro server', (args, io) => {
  const audience = flag(args, '--audience');
  const principal = flag(args, '--principal');
  if (!audience || !principal) {
    io.err('Usage: necro token issue --audience necro:<system> --principal <id> [--groups a,b] [--label text]');
    return 2;
  }
  const groups = (flag(args, '--groups') ?? '').split(',').filter(Boolean);
  const token = new TokenRegistry(statePaths().tokens).issue({
    audience,
    principal,
    groups,
    label: flag(args, '--label') ?? principal,
  });
  io.out(token);
  io.err(`issued for ${principal} [${groups.join(', ')}] on ${audience}. It is shown once; only its hash is stored.`);
  return 0;
});
