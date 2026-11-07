/**
 * `bridge new app <name>`: scaffolds apps/<name>/ – the minimal app template of docs/skeleton.md. The app plugs into
 * the skeleton through public package APIs only and starts with default deny (its policy file has no permit).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { register } from './registry.ts';

const NAME_RE = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;

function files(name: string): Record<string, string> {
  const pkg = {
    name: `@legacy-bridge/${name}`,
    version: '0.1.0',
    private: true,
    type: 'module',
    license: 'Apache-2.0',
    exports: { '.': './src/index.ts' },
    dependencies: { '@legacy-bridge/adapters': 'workspace:*', '@legacy-bridge/runtime': 'workspace:*' },
  };
  const policy = [
    `// Policies of ${name}. Default deny: nothing is allowed until a permit below says so.`,
    '// Base policies (packages/gatekeeper/policies/base.cedar) always apply on top: every write waits for a second',
    '// person, personal data reaches the agent only as placeholders unless readSensitive permits it.',
    '//',
    '// @id("<system>-clerks-read")',
    '// permit (principal in Group::"<system>-clerks", action == Action::"read", resource in System::"<system>");',
    '// @id("<system>-clerks-write")',
    '// permit (principal in Group::"<system>-clerks", action == Action::"write", resource in System::"<system>");',
    '',
  ].join('\n');
  const src = `/**
 * ${name} – a Legacy Bridge app. It uses public package APIs only (see docs/skeleton.md): the Gatekeeper, the
 * Audit log and the PII guard wrap every call; the app adds policies and, if needed, hooks.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '@legacy-bridge/adapters';
import {
  BridgeEnvironment,
  createAdapter,
  createBridgeServerFactory,
  loadTarget,
  type ServerOptions,
} from '@legacy-bridge/runtime';

export const APP_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
export const APP_POLICY_FILES = [join(APP_DIR, 'policies', '${name}.cedar')];

export type AppHooks = Pick<ServerOptions, 'requiresSecondApproval' | 'evidence' | 'knownValues'>;

/** Serves a generated system (\`bridge generate\` output) with this app's policies and hooks. */
export async function createApp(generatedDir: string, o: { home?: string; hooks?: AppHooks } = {}) {
  const target = loadTarget(generatedDir, APP_POLICY_FILES);
  const env = BridgeEnvironment.open({
    policies: target.policies,
    approvalBaseUrl: process.env.BRIDGE_APPROVAL_URL ?? 'http://localhost:4747',
    ...(o.home ? { home: o.home } : {}),
  });
  const adapter = await createAdapter(target);
  const factory = createBridgeServerFactory({ ir: target.ir, adapter, env, ...o.hooks });
  return { target, env, adapter, factory };
}
`;
  const test = `import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_POLICY_FILES } from '../src/index.ts';

describe('${name}', () => {
  it('starts with default deny: no permit in its policies yet', () => {
    const text = readFileSync(APP_POLICY_FILES[0]!, 'utf8');
    expect(text.replace(/\\/\\/.*$/gm, '')).not.toMatch(/\\bpermit\\s*\\(/);
  });
});
`;
  const readme = `# ${name}

A Legacy Bridge app, scaffolded by \`bridge new app ${name}\`. Extension points: [docs/skeleton.md](../../docs/skeleton.md).

1. \`bridge generate legacy/<description> --system <id>\` writes \`generated/<id>/\`.
2. Add permits to \`policies/${name}.cedar\` (default deny until you do).
3. \`createApp('generated/<id>')\` in \`src/index.ts\` serves it; add hooks (\`requiresSecondApproval\`, \`evidence\`,
   \`knownValues\`) or own tools via \`createOperationRunner\`.
`;
  return {
    'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
    'README.md': readme,
    [`policies/${name}.cedar`]: policy,
    'src/index.ts': src,
    'test/app.test.ts': test,
  };
}

/** Writes apps/<name>/ under `root` and returns the written relative paths. Throws a plain-English error. */
export function newApp(root: string, name: string): string[] {
  if (!NAME_RE.test(name))
    throw new Error(
      `"${name}" is not a valid app name. Use 3 to 40 lower-case letters, digits and dashes, starting with a letter (e.g. payroll).`,
    );
  const dir = join(resolve(root), 'apps', name);
  if (existsSync(dir)) throw new Error(`apps/${name} already exists. Pick another name or edit the existing app.`);
  const out = files(name);
  for (const [rel, content] of Object.entries(out)) {
    const file = join(dir, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, { flag: 'wx' });
  }
  return Object.keys(out);
}

register('new app', 'Scaffold apps/<name>/ from the minimal app template (default deny)', (args, io) => {
  const name = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--root');
  if (!name) {
    io.err('Usage: bridge new app <name> [--root <repo root>]');
    return 2;
  }
  const i = args.indexOf('--root');
  const root = i >= 0 && args[i + 1] ? args[i + 1]! : process.cwd();
  try {
    const written = newApp(root, name);
    io.out(`✔ apps/${name}: ${written.join(', ')}`);
    io.out('Next: run `pnpm install` to link the workspace packages, then add permits to the policy file.');
    return 0;
  } catch (e) {
    io.err(`✖ ${(e as Error).message}`);
    return 1;
  }
});
