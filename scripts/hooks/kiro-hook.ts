/**
 * Runner for Kiro agent hooks (.kiro/hooks/*.json, action type "command").
 * Kiro passes the event context as JSON on stdin. Exit code 2 blocks the triggering event.
 *
 * Usage: tsx scripts/hooks/kiro-hook.ts <hook-name>
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { repoRoot, runGuard } from '../guard-lib.ts';

type HookPayload = Record<string, unknown>;

function readPayload(): HookPayload {
  try {
    const raw = readFileSync(0, 'utf8');
    return raw.trim() ? (JSON.parse(raw) as HookPayload) : {};
  } catch {
    return {};
  }
}

/** Finds the first string value in the payload whose key matches `keys` (searches nested objects). */
export function findString(payload: unknown, keys: RegExp): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
    if (typeof v === 'string' && keys.test(k)) return v;
    const nested = findString(v, keys);
    if (nested) return nested;
  }
  return undefined;
}

function run(cmd: string, args: string[]): number {
  const r = spawnSync(cmd, args, { cwd: repoRoot(), stdio: ['ignore', 'inherit', 'inherit'] });
  return r.status ?? 1;
}

const name = process.argv[2];
const payload = readPayload();
const root = repoRoot();

switch (name) {
  case 'pre-commit-guard': {
    const command = findString(payload, /^(command|cmd|input)$/i) ?? JSON.stringify(payload);
    if (!/\bgit\s+commit\b/.test(command)) process.exit(0);
    const { failures } = runGuard(root);
    const blocking = failures.filter((f) => /secret|\.kiro|SDK|SAP original|logo/i.test(f));
    if (blocking.length) {
      console.error('Commit blocked by necro pre-commit guard:\n' + blocking.map((f) => ` - ${f}`).join('\n'));
      process.exit(2);
    }
    process.exit(0);
    break;
  }
  case 'book-of-the-dead-tests':
    process.exit(run('pnpm', ['vitest', 'run', 'packages/book-of-the-dead']));
    break;
  case 'cedar-tests':
    process.exit(run('pnpm', ['vitest', 'run', 'packages/gatekeeper', 'apps']) || run('pnpm', ['necro', 'prove']));
    break;
  case 'legacy-summon': {
    const file = findString(payload, /path|file/i);
    if (!file || !/legacy\/[^/]+\.(edmx|xml|wsdl|cpy|cbl|rfc\.json)$/i.test(file)) process.exit(0);
    process.exit(run('pnpm', ['necro', 'summon', file]));
    break;
  }
  default:
    console.error(`Unknown hook "${name}".`);
    process.exit(1);
}
