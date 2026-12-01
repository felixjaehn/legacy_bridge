/**
 * History audit: iterate every commit reachable from a branch but not from HEAD and check each
 * changed file against the same rules used by scripts/submission-guard.ts and
 * scripts/security-scan.ts (secrets, SAP originals / RFC SDK, logo files, MCP SDK v1,
 * dynamic code, plain-http on real hosts, TLS disabled).
 *
 * Usage:
 *   tsx scripts/history-audit.ts [branch]
 *   tsx scripts/history-audit.ts backup/history-before-initial-commit
 *
 * Exit 0 if clean, exit 1 if any violation is found.
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scanSource } from './security-lib.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const branch = process.argv[2] ?? 'backup/history-before-initial-commit';

// ── Extra guard patterns (mirrors guard-lib.ts) ─────────────────────────────

const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN (RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['generic credential', /\b(api[_-]?key|secret|passwd|password)\b\s*[:=]\s*['"][A-Za-z0-9+/_-]{24,}['"]/i],
];

const SAP_PATTERNS: Array<[string, RegExp]> = [
  ['SAP logo', /logo/i],
  ['SAP original artefact', /^legacy\/sap-original\//],
  ['RFC SDK', /(^|\/)nwrfcsdk\//i],
  ['RFC SDK dylib', /sapnwrfc\.(dll|so|dylib)$/i],
];

// File extensions worth scanning for secrets / rules
const TEXT_EXT =
  /\.(ts|tsx|js|mjs|cjs|json|md|ya?ml|txt|cedar|edmx|xml|wsdl|xsd|cpy|cbl|cob|env|pem|key|html|css|sh|toml|ini|eml)$/i;

// ── Git helpers ──────────────────────────────────────────────────────────────

function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** All commits in `branch` that are not reachable from HEAD, oldest first. */
function listCommits(): string[] {
  // The backup branch may share no ancestor with HEAD (fully independent history
  // created by squash). In that case rev-list with ^HEAD returns nothing.
  // Fall back to listing all commits reachable from the branch, oldest first.
  const withExclusion = git('rev-list', '--ancestry-path', '--reverse', branch, '^HEAD')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (withExclusion.length > 0) return withExclusion;

  // No shared ancestor: list the entire branch history oldest-first.
  return git('rev-list', '--reverse', branch)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Files changed in a commit (paths only, no renames decoded). */
function changedFiles(sha: string): string[] {
  const out = git('diff-tree', '--no-commit-id', '-r', '--name-only', '-z', sha);
  return out
    .split('\0')
    .map((f) => f.trim())
    .filter(Boolean);
}

/** Blob content of a path at a commit, or null if deleted/binary. */
function blobContent(sha: string, path: string): string | null {
  try {
    return git('show', `${sha}:${path}`);
  } catch {
    return null; // deleted or binary
  }
}

/** One-line summary of a commit. */
function commitSummary(sha: string): string {
  return git('log', '-1', '--format=%ad %s', '--date=short', sha).trim();
}

// ── Violation type ───────────────────────────────────────────────────────────

interface Violation {
  sha: string;
  summary: string;
  file: string;
  line: number;
  rule: string;
  message: string;
}

// ── Scan one file blob ───────────────────────────────────────────────────────

function scanBlob(sha: string, summary: string, path: string): Violation[] {
  const violations: Violation[] = [];

  const push = (line: number, rule: string, message: string) =>
    violations.push({ sha: sha.slice(0, 8), summary, file: path, line, rule, message });

  // SAP / RFC SDK checks (path-level, before reading content)
  for (const [label, re] of SAP_PATTERNS) {
    if (re.test(path)) {
      // logo check: only flag if path contains both "logo" and "sap"
      if (label === 'SAP logo' && !(/sap/i.test(path) && /logo/i.test(path))) continue;
      push(0, label, `path matches ${re}`);
      return violations; // no need to read content
    }
  }

  if (!TEXT_EXT.test(path)) return violations; // binary / unknown → skip content scan

  const content = blobContent(sha, path);
  if (content === null) return violations; // deleted file

  // Secret patterns (guard-lib rules)
  const lines = content.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.includes('bridge-guard-ignore')) return;
    for (const [label, re] of SECRET_PATTERNS) {
      if (re.test(line)) push(i + 1, 'secret', `possible ${label}`);
    }
  });

  // Security scan rules (security-lib rules)
  const findings = scanSource(path, content);
  for (const f of findings) push(f.line, f.rule, f.message);

  return violations;
}

// ── Main ─────────────────────────────────────────────────────────────────────

console.log(`\nHistory audit: checking commits in ${branch} not in HEAD\n`);

const commits = listCommits();
if (commits.length === 0) {
  console.error(`No commits found between ${branch} and HEAD. Is the branch name correct?`);
  process.exit(1);
}

console.log(`Found ${commits.length} commits to audit.\n`);

const allViolations: Violation[] = [];
let filesChecked = 0;

// Print a progress header row
console.log('  SHA       Date        Files  Violations  Subject');
console.log('  ──────────────────────────────────────────────────────────────────');

for (const sha of commits) {
  const summary = commitSummary(sha);
  const files = changedFiles(sha);
  const commitViolations: Violation[] = [];

  for (const file of files) {
    filesChecked++;
    commitViolations.push(...scanBlob(sha, summary, file));
  }

  allViolations.push(...commitViolations);

  const mark = commitViolations.length > 0 ? '✖' : '✓';
  const vCount = commitViolations.length > 0 ? String(commitViolations.length).padStart(2) : ' 0';
  const fCount = String(files.length).padStart(5);
  console.log(
    `  ${mark} ${sha.slice(0, 8)}  ${summary.slice(0, 10)}  ${fCount}  ${vCount.padStart(10)}  ${summary.slice(11, 70)}`,
  );
}

console.log(`\n  ${commits.length} commits, ${filesChecked} file-blobs checked.\n`);

// ── Report ───────────────────────────────────────────────────────────────────

if (allViolations.length === 0) {
  console.log('✅  History is clean. No secrets, SAP originals, RFC SDK, or security violations found.\n');
  process.exit(0);
} else {
  console.error(`\n❌  ${allViolations.length} violation(s) found:\n`);
  for (const v of allViolations) {
    const loc = v.line > 0 ? `:${v.line}` : '';
    console.error(`  ${v.sha}  ${v.file}${loc}  [${v.rule}]  ${v.message}`);
    console.error(`            ${v.summary}`);
  }
  console.error('');
  process.exit(1);
}
