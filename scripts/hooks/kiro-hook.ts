/**
 * Runner for Kiro agent hooks (.kiro/hooks/*.json, action type "command").
 * Kiro passes the event context as JSON on stdin. Exit code 2 blocks the triggering event.
 *
 * Usage: tsx scripts/hooks/kiro-hook.ts <hook-name>
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describeFile } from '../../packages/generator/src/index.ts';
import { repoRoot, runGuard } from '../guard-lib.ts';
import { AUDIT_RE, LEGACY_RE, auditorReviewStep, kiroCli, legacySummonSteps } from './legacy-summon.ts';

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
    process.exit(run('pnpm', ['vitest', 'run', 'packages/gatekeeper', 'apps']));
    break;
  case 'legacy-summon': {
    const file = findString(payload, /path|file/i);
    if (!file || !LEGACY_RE.test(file)) process.exit(0);
    let systemId: string | undefined;
    try {
      systemId = describeFile(file, { cwd: root }).ir.system.id;
    } catch {
      systemId = undefined; // summon prints the plain-English reason
    }
    const steps = legacySummonSteps(file, kiroCli(), systemId);
    for (const s of steps) {
      if (s.skip) {
        console.error(s.skip);
        continue;
      }
      const code = run(s.cmd, s.args);
      if (code !== 0 && !s.optional) process.exit(code);
      if (code !== 0) console.error(`${s.label} failed (exit ${code}); continuing without it.`);
    }
    process.exit(0);
    break;
  }
  case 'auditor-review': {
    const file = findString(payload, /path|file/i);
    if (!file || !AUDIT_RE.test(file)) process.exit(0);
    const s = auditorReviewStep(file, kiroCli());
    if (s.skip) console.error(s.skip);
    else {
      const code = run(s.cmd, s.args);
      if (code !== 0) console.error(`Auditor review failed (exit ${code}); the change is not blocked.`);
    }
    process.exit(0);
    break;
  }
  default:
    console.error(`Unknown hook "${name}".`);
    process.exit(1);
}
