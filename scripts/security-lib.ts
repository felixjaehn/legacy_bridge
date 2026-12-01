/**
 * Offline security scan: static checks over the tracked source and the pnpm lockfile. Pure functions over text so
 * every rule is unit-tested with fixture strings (scripts/test/security.test.ts). Runs without network access; the
 * online registry audit (`pnpm audit`) runs in CI only.
 *
 * Limits: the checks are textual (regular expressions per line), so they find the common forms of each problem,
 * not every possible spelling. They complement code review, lint and the architecture tests; they do not replace
 * them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Rule =
  | 'dynamic-code'
  | 'shell-exec'
  | 'mcp-sdk-v1'
  | 'plain-http'
  | 'tls-disabled'
  | 'weak-random'
  | 'lock-integrity'
  | 'lock-source'
  | 'lock-link'
  | 'advisory';

export interface Finding {
  file: string;
  line: number;
  rule: Rule;
  message: string;
}

/** One entry of scripts/security-advisories.json: installed versions of a package that must not be used. */
export interface Advisory {
  id: string;
  package: string;
  versions: string[];
  summary: string;
}

export interface ScanResult {
  findings: Finding[];
  scannedFiles: number;
}

/**
 * Files that may contain a finding on purpose, with the reason. Everything else is reported. Keep it short: an
 * entry here is a documented exception, reviewed like code.
 */
export const ALLOWED: ReadonlyArray<{ file: string; rule: Rule; why: string }> = [];

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const CONFIG = /\.(json|ya?ml)$/;
const SKIP = /(^|\/)(node_modules|dist|coverage|\.bridge|playwright-report|test-results)\//;
const TEST_PATH = /(^|\/)(test|tests|e2e|fixtures|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

/** Hosts that never reach a real system over plain HTTP: loopback, reserved test names and XML namespace URIs. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);
const RESERVED = /(^|\.)(example\.(com|net|org)|[^.]+\.(test|example|invalid|localhost))$/i;
const NAMESPACE_HOSTS = new Set([
  'schemas.xmlsoap.org',
  'www.w3.org',
  'schemas.microsoft.com',
  'docs.oasis-open.org',
  'schemas.openxmlformats.org',
]);

const HINT: Record<Rule, string> = {
  'dynamic-code': 'Do not evaluate strings as code. Parse data with JSON.parse or a schema instead.',
  'shell-exec':
    'Do not run commands through a shell. Use execFile/execFileSync or spawn with an argument array and without the shell option.',
  'mcp-sdk-v1': 'Use the MCP SDK v2 packages @modelcontextprotocol/server or @modelcontextprotocol/client.',
  'plain-http':
    'Use https:// for real systems. Plain http:// is only allowed for localhost, 127.0.0.1, [::1] and reserved test hosts.',
  'tls-disabled': 'Never switch off TLS certificate checks. Add the CA certificate to the trust store instead.',
  'weak-random': 'Use node:crypto (randomBytes, randomUUID) for ids, tokens and keys.',
  'lock-integrity': 'Every package in pnpm-lock.yaml needs an integrity hash. Reinstall it from the registry.',
  'lock-source': 'Install dependencies from the registry only, not from git, a tarball URL or a local file.',
  'lock-link': 'Workspace links must point to a folder inside this repository.',
  advisory: 'Upgrade or remove the package, then rerun `pnpm security`.',
};

interface LineRule {
  rule: Rule;
  test: RegExp;
  message: string;
  /** Which files the rule applies to (path relative to the repository root, with forward slashes). */
  applies: (path: string) => boolean;
}

const isCode = (p: string) => CODE.test(p);
const isTest = (p: string) => TEST_PATH.test(p);

const LINE_RULES: LineRule[] = [
  {
    rule: 'dynamic-code',
    test: /(^|[^\w$.])eval\s*\(|\bnew\s+Function\s*\(/,
    message: 'evaluates a string as code',
    applies: isCode,
  },
  {
    rule: 'mcp-sdk-v1',
    test: /(\bfrom\s+|^\s*import\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]@modelcontextprotocol\/sdk(\/|['"])/,
    message: 'imports the MCP SDK v1 (@modelcontextprotocol/sdk)',
    applies: isCode,
  },
  {
    rule: 'tls-disabled',
    test: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORI[Z]ED/,
    message: 'switches off TLS certificate verification',
    applies: (p) => isCode(p) || CONFIG.test(p) || /(^|\/)\.env\.example$/.test(p),
  },
  {
    rule: 'weak-random',
    test: /\bMath\.random\s*\(/,
    message: 'uses Math.random in package source (not suitable for ids or tokens)',
    applies: (p) => /^packages\/[^/]+\/src\//.test(p) && isCode(p),
  },
];

/** Names that run a command line through a shell when imported from child_process. */
const SHELL_IMPORT = /import\s*\{([^}]*)\}\s*from\s*['"](node:)?child_process['"]/;
const CHILD_PROCESS = /['"](node:)?child_process['"]/;

function shellFindings(path: string, lines: string[]): Array<Omit<Finding, 'file'>> {
  const text = lines.join('\n');
  if (!isCode(path) || !CHILD_PROCESS.test(text)) return [];
  const out: Array<Omit<Finding, 'file'>> = [];
  lines.forEach((l, i) => {
    const named = SHELL_IMPORT.exec(l);
    const names = named ? named[1]!.split(',').map((n) => n.trim().split(/\s+as\s+/)[0]!) : [];
    if (names.some((n) => n === 'exec' || n === 'execSync'))
      out.push({ line: i + 1, rule: 'shell-exec', message: 'imports exec/execSync, which run a shell command line' });
    else if (/\.(exec|execSync)\s*\(\s*['"`]/.test(l) && !/\/\.exec\s*\(/.test(l))
      out.push({ line: i + 1, rule: 'shell-exec', message: 'runs a shell command line through child_process' });
    else if (/\bshell\s*:\s*(true|['"])/.test(l))
      out.push({ line: i + 1, rule: 'shell-exec', message: 'starts a process with the shell option switched on' });
  });
  return out;
}

function httpFindings(path: string, lines: string[]): Array<Omit<Finding, 'file'>> {
  if (!(isCode(path) || /\.json$/.test(path)) || isTest(path)) return [];
  const out: Array<Omit<Finding, 'file'>> = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/http:\/\/(\[[^\]\s]*\]|[A-Za-z0-9.-]+)/g)) {
      const host = m[1]!.toLowerCase();
      if (LOCAL_HOSTS.has(host) || RESERVED.test(host) || NAMESPACE_HOSTS.has(host)) continue;
      out.push({ line: i + 1, rule: 'plain-http', message: `uses plain http:// for ${host}` });
    }
  });
  return out;
}

/** All source findings of one file. `path` is relative to the repository root. */
export function scanSource(path: string, text: string): Finding[] {
  const p = path.split(sep).join('/');
  const lines = text.split(/\r?\n/);
  const found: Array<Omit<Finding, 'file'>> = [];
  for (const r of LINE_RULES) {
    if (!r.applies(p)) continue;
    lines.forEach((l, i) => {
      if (r.test.test(l)) found.push({ line: i + 1, rule: r.rule, message: r.message });
    });
  }
  found.push(...shellFindings(p, lines), ...httpFindings(p, lines));
  return found
    .filter((f) => !ALLOWED.some((a) => a.file === p && a.rule === f.rule))
    .map((f) => ({ file: p, ...f }))
    .sort((a, b) => a.line - b.line);
}

/** Splits "name@version(peer...)" (quotes allowed) into name and version. */
function packageKey(key: string): { name: string; version: string } | undefined {
  const k = key.replace(/^['"]|['"]$/g, '').replace(/\(.*$/, '');
  const at = k.lastIndexOf('@');
  if (at <= 0) return undefined;
  return { name: k.slice(0, at), version: k.slice(at + 1) };
}

/** Findings in a pnpm lockfile (v9 layout): integrity, registry-only sources, links and the advisory deny-list. */
export function scanLockfile(text: string, advisories: readonly Advisory[], file = 'pnpm-lock.yaml'): Finding[] {
  const lines = text.split(/\r?\n/);
  const out: Finding[] = [];
  const add = (line: number, rule: Rule, message: string) => out.push({ file, line, rule, message });
  let section = '';
  let importer = '';
  let entry: { line: number; key: string; resolved: boolean } | undefined;
  const closeEntry = () => {
    if (entry && !entry.resolved) add(entry.line, 'lock-integrity', `${entry.key} has no resolution`);
    entry = undefined;
  };

  lines.forEach((l, i) => {
    const n = i + 1;
    const top = /^([A-Za-z]\w*):/.exec(l);
    if (top) {
      closeEntry();
      section = top[1]!;
      return;
    }
    const second = /^ {2}(\S.*):\s*$/.exec(l);
    if (second) {
      closeEntry();
      if (section === 'importers') importer = second[1]!.replace(/^['"]|['"]$/g, '');
      if (section === 'packages') {
        entry = { line: n, key: second[1]!, resolved: false };
        const pkg = packageKey(second[1]!);
        for (const a of advisories)
          if (pkg && pkg.name === a.package && a.versions.includes(pkg.version))
            add(n, 'advisory', `${pkg.name}@${pkg.version} is on the advisory deny-list: ${a.id} ${a.summary}`);
      }
      return;
    }
    const source = /^\s+(version|specifier):\s*['"]?(file:|git\+|git:|github:|https?:)/.exec(l);
    if (source) add(n, 'lock-source', `dependency from ${source[2]} instead of the registry`);
    const link = /^\s+version:\s*['"]?link:([^'"\s]+)/.exec(l);
    if (link && section === 'importers') {
      const target = normalize(join(importer === '.' ? '' : importer, link[1]!));
      if (target.startsWith('..') || target.split(sep).includes('node_modules'))
        add(n, 'lock-link', `workspace link ${link[1]} of ${importer} points outside the repository`);
    }
    if (section === 'packages' && entry && /^ {4}resolution:/.test(l)) {
      entry.resolved = true;
      if (!/\bintegrity:\s*sha\d+-/.test(l)) add(n, 'lock-integrity', `${entry.key} has no integrity hash`);
      if (/\b(tarball|repo|commit|directory):|type:\s*(git|directory)/.test(l))
        add(n, 'lock-source', `${entry.key} is not resolved from the registry`);
    }
  });
  closeEntry();
  return out;
}

/**
 * Directory names that are always skipped in the non-git walk. These mirror the top-level entries in .gitignore
 * that hold generated runtime state, caches or vendored binaries. The git-path is unaffected because git ls-files
 * already honours .gitignore.
 */
const WALK_SKIP_DIRS = new Set(['.git', 'node_modules', '.pnpm-store', '.agents', '.bridge', 'dist', 'coverage']);

/** Tracked files (git ls-files) or, outside a git repository, every file below root. */
function listFiles(root: string): string[] {
  if (existsSync(join(root, '.git'))) {
    const out = execFileSync('git', ['ls-files', '--cached', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter((f) => f && existsSync(join(root, f)));
  }
  const files: string[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return; // unreadable directory – skip silently
    }
    for (const e of entries) {
      const full = join(dir, e);
      let stat;
      try {
        stat = statSync(full); // follows symlinks; throws on dangling symlinks
      } catch {
        continue; // dangling symlink or disappeared entry – skip silently
      }
      if (stat.isDirectory()) {
        if (!WALK_SKIP_DIRS.has(e)) walk(full);
      } else {
        files.push(relative(root, full));
      }
    }
  };
  walk(root);
  return files;
}

export const ADVISORIES_FILE = 'scripts/security-advisories.json';

function loadAdvisories(root: string): { advisories: Advisory[]; problem?: Finding } {
  const file = join(root, ADVISORIES_FILE);
  if (!existsSync(file)) return { advisories: [] };
  try {
    const json = JSON.parse(readFileSync(file, 'utf8')) as { advisories?: unknown };
    const list: unknown[] = Array.isArray(json.advisories) ? json.advisories : [];
    const ok = list.every(
      (a): a is Advisory =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as Advisory).id === 'string' &&
        typeof (a as Advisory).package === 'string' &&
        Array.isArray((a as Advisory).versions),
    );
    if (!ok || !Array.isArray(json.advisories)) throw new Error('bad shape');
    return { advisories: list };
  } catch {
    return {
      advisories: [],
      problem: {
        file: ADVISORIES_FILE,
        line: 1,
        rule: 'advisory',
        message:
          'cannot be read. It must be JSON like {"advisories": [{"id", "package", "versions": [...], "summary"}]}',
      },
    };
  }
}

/** Runs every rule over the repository at root. */
export function runSecurityScan(root: string): ScanResult {
  const files = listFiles(root)
    .map((f) => f.split(sep).join('/'))
    .filter((f) => !SKIP.test(f));
  const findings: Finding[] = [];
  let scannedFiles = 0;
  for (const f of files) {
    if (!(CODE.test(f) || CONFIG.test(f) || f.endsWith('.env.example'))) continue;
    scannedFiles++;
    findings.push(...scanSource(f, readFileSync(join(root, f), 'utf8')));
  }
  const { advisories, problem } = loadAdvisories(root);
  if (problem) findings.push(problem);
  const lock = join(root, 'pnpm-lock.yaml');
  if (existsSync(lock)) findings.push(...scanLockfile(readFileSync(lock, 'utf8'), advisories));
  findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
  return { findings, scannedFiles };
}

/** Plain-English report: one line per finding (file:line, rule, problem) and what to do per rule. */
export function formatReport(r: ScanResult): string {
  if (!r.findings.length) return `Security scan passed: ${r.scannedFiles} files and pnpm-lock.yaml checked.`;
  const lines = [`Security scan found ${r.findings.length} problem(s):`];
  for (const f of r.findings) lines.push(`  ${f.file}:${f.line}  ${f.rule}: ${f.message}`);
  lines.push('', 'What to do:');
  for (const rule of [...new Set(r.findings.map((f) => f.rule))]) lines.push(`  ${rule}: ${HINT[rule]}`);
  return lines.join('\n');
}

export function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
}
