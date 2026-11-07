import { serve } from '@hono/node-server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { TokenRegistry, createHttpFetch, prepareTarget, statePaths } from '@legacy-bridge/runtime';
import '@legacy-bridge/adapters';
import { register } from './registry.ts';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function flags(args: string[], name: string): string[] {
  return args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
}

export function approvalBaseUrl(): string {
  return process.env.BRIDGE_APPROVAL_URL ?? 'http://localhost:4747';
}

/**
 * Everything `bridge serve` wires before it opens a transport: the generated target, the environment (audit
 * log, Gatekeeper, PII guard under BRIDGE_HOME) and the MCP server factory. `adapter` overrides adapter settings
 * from bridge.config.json (tests pass an in-process `fetch` here).
 */
export async function prepareServe(
  targetPath: string,
  o: { policyFiles?: string[]; adapter?: Record<string, unknown> } = {},
) {
  return prepareTarget(targetPath, {
    approvalBaseUrl: approvalBaseUrl(),
    ...(o.policyFiles ? { policyFiles: o.policyFiles } : {}),
    ...(o.adapter ? { adapter: o.adapter } : {}),
  });
}

register('serve', 'Start a generated MCP server (stdio by default, --http [--port 4800])', async (args, io) => {
  const target = args.find((a, i) => !a.startsWith('--') && !['--port', '--policies'].includes(args[i - 1] ?? ''));
  if (!target) {
    io.err('Usage: bridge serve <generated/<name>|ir.json> [--http] [--port 4800] [--policies extra.cedar]');
    return 2;
  }
  const { target: t, factory } = await prepareServe(target, { policyFiles: flags(args, '--policies') });
  if (!t.policies.length) io.err('⚠ no app policies loaded – every call will be denied (default deny).');
  if (args.includes('--http')) {
    const port = Number(flag(args, '--port') ?? 4800);
    const audience = `bridge:${t.ir.system.id}`;
    const fetchImpl = createHttpFetch({ factory, tokens: new TokenRegistry(statePaths().tokens), audience });
    serve({ fetch: fetchImpl, port, hostname: '127.0.0.1' });
    io.err(`serving ${t.ir.system.name} at http://localhost:${port}/mcp (audience ${audience})`);
    io.err(`  issue a token: bridge token issue --audience ${audience} --principal <id> --groups <g1,g2>`);
    return new Promise<number>(() => {}); // run until killed
  }

  const principal = process.env.BRIDGE_PRINCIPAL;
  if (!principal) {
    io.err('Set BRIDGE_PRINCIPAL (and BRIDGE_GROUPS) – the person on whose behalf the agent works.');
    return 2;
  }
  const groups = (process.env.BRIDGE_GROUPS ?? '')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);
  // stdout is the MCP channel – everything human-readable goes to stderr.
  io.err(
    `serving ${t.ir.system.name} over stdio for ${principal} [${groups.join(', ')}], ${t.ir.operations.length} tools, ${t.policyFiles.length} policy file(s)`,
  );
  serveStdio(() => factory({ principal: { id: principal, groups } }));
  return new Promise<number>(() => {});
});

register('token issue', 'Issue a bearer token for an HTTP Bridge server', (args, io) => {
  const audience = flag(args, '--audience');
  const principal = flag(args, '--principal');
  if (!audience || !principal) {
    io.err('Usage: bridge token issue --audience bridge:<system> --principal <id> [--groups a,b] [--label text]');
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
