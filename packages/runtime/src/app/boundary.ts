/**
 * The architecture check of an app folder (acceptance 7, ARCH-05): an app built on the template uses public package
 * contracts only. `bridge new app` renders test/package.test.ts into every app, and that test calls this check.
 *
 * Checked: the package is a private ESM workspace package named after app.json; every @legacy-bridge dependency is
 * `workspace:*`; source and test files import only @legacy-bridge/<package> indexes and never leave the app folder
 * with relative paths; nothing imports the MCP SDK v1; no file under src/ registers tools by hand, builds an MCP
 * server, calls the Gatekeeper or an adapter directly or constructs an adapter class; src/index.ts is the file the
 * template rendered (compared by SHA-256).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface AppBoundaryOptions {
  /** SHA-256 (hex) of the template-rendered src/index.ts; the check reports a changed file. */
  indexSha256?: string;
}

const SOURCE_RE = /\.(?:[cm]?[jt]s|tsx)$/;
const IMPORT_RES = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s+['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** Code an app never contains under src/: the template does these things. */
const FORBIDDEN_IN_SRC: ReadonlyArray<{ re: RegExp; what: string }> = [
  { re: /\.registerTool\s*\(/, what: 'registers an MCP tool by hand (declare the tool in app.json instead)' },
  { re: /\bnew\s+McpServer\b/, what: 'builds its own MCP server (createApp in src/index.ts does that)' },
  { re: /\bgatekeeper\s*\.\s*execute\b/i, what: 'calls the Gatekeeper directly (use a step in app.json or ctx.read)' },
  { re: /\.(?:invoke|dryRun)\s*\(/, what: 'calls an adapter directly (reads go through ctx.read in a rule)' },
  { re: /\bnew\s+[A-Z]\w*Adapter\s*\(/, what: 'constructs an adapter (targets in app.json name the adapter)' },
  { re: /@modelcontextprotocol\/sdk\b/, what: 'uses the MCP SDK v1 (the template uses SDK v2)' },
];

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules') continue;
    const file = join(dir, name);
    if (statSync(file).isDirectory()) out.push(...sourceFiles(file));
    else if (SOURCE_RE.test(name)) out.push(file);
  }
  return out;
}

const posix = (p: string) => p.split(sep).join('/');

/** Problems of one import specifier in a file of the app (empty when it is fine). */
function importProblem(appDir: string, file: string, spec: string): string | undefined {
  if (/^@legacy-bridge\/[^/]+\/.+/.test(spec))
    return `imports the deep path ${spec}; import the package index ${spec.split('/').slice(0, 2).join('/')} instead`;
  if (/^@modelcontextprotocol\/sdk(?:\/|$)/.test(spec))
    return `imports ${spec} (MCP SDK v1); use @legacy-bridge/runtime, which builds on SDK v2`;
  if (spec.startsWith('.') || isAbsolute(spec)) {
    const rel = relative(appDir, resolve(dirname(file), spec));
    if (isAbsolute(spec) || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
      return `imports ${spec}, which is outside the app folder; import other packages by their @legacy-bridge/<package> name`;
  }
  return undefined;
}

/** Returns every boundary problem of the app in `appDir` as plain-English lines (empty: the app is fine). */
export function checkAppBoundary(appDir: string, o: AppBoundaryOptions = {}): string[] {
  const dir = resolve(appDir);
  const problems: string[] = [];

  let id: string | undefined;
  try {
    const spec = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')) as { app?: { id?: unknown } };
    if (typeof spec.app?.id === 'string') id = spec.app.id;
  } catch {
    problems.push('app.json is missing or not valid JSON; every app is described by app.json next to package.json');
  }

  let pkg: Record<string, unknown> = {};
  try {
    pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
  } catch {
    problems.push('package.json is missing or not valid JSON');
  }
  if (Object.keys(pkg).length) {
    if (id && pkg.name !== `@legacy-bridge/${id}`)
      problems.push(`package.json: name must be "@legacy-bridge/${id}" (the app id in app.json)`);
    if (pkg.private !== true) problems.push('package.json: an app is a private workspace package ("private": true)');
    if (pkg.type !== 'module') problems.push('package.json: an app is an ES module package ("type": "module")');
    const exp = pkg.exports as Record<string, unknown> | undefined;
    if (exp?.['.'] !== './src/index.ts') problems.push('package.json: "exports" must map "." to "./src/index.ts"');
    const deps = (pkg.dependencies ?? {}) as Record<string, unknown>;
    for (const [name, list] of [
      ['dependencies', deps],
      ['devDependencies', (pkg.devDependencies ?? {}) as Record<string, unknown>],
    ] as const)
      for (const [dep, version] of Object.entries(list))
        if (dep.startsWith('@legacy-bridge/') && version !== 'workspace:*')
          problems.push(`package.json: ${name}.${dep} must be "workspace:*" (the template's own packages)`);
    for (const need of ['@legacy-bridge/runtime', '@legacy-bridge/adapters'])
      if (!Object.hasOwn(deps, need)) problems.push(`package.json: dependencies must include ${need}`);
  }

  const src = sourceFiles(join(dir, 'src'));
  for (const file of [...src, ...sourceFiles(join(dir, 'test'))]) {
    const rel = posix(relative(dir, file));
    const text = readFileSync(file, 'utf8');
    const seen = new Set<string>();
    for (const re of IMPORT_RES)
      for (const m of text.matchAll(re)) {
        const p = importProblem(dir, file, m[1]!);
        if (p && !seen.has(p)) {
          seen.add(p);
          problems.push(`${rel} ${p}`);
        }
      }
    if (src.includes(file))
      for (const { re, what } of FORBIDDEN_IN_SRC) if (re.test(text)) problems.push(`${rel} ${what}`);
  }

  if (o.indexSha256 !== undefined) {
    const index = join(dir, 'src', 'index.ts');
    if (!existsSync(index)) problems.push('src/index.ts is missing; run `bridge new app --update <name>`');
    else if (createHash('sha256').update(readFileSync(index)).digest('hex') !== o.indexSha256)
      problems.push(
        'src/index.ts differs from the template; move the change into app.json or src/rules.ts and run `bridge new app --update <name>`',
      );
  }
  return problems;
}
