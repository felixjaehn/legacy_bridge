/**
 * Submission guard: pass/fail checks that must never fail for the Kiroween submission.
 * Pure function over a directory so it can be unit-tested against scratch repos.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface GuardResult {
  failures: string[];
  checked: string[];
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.necro', 'playwright-report', 'test-results']);
const TEXT_EXT = /\.(ts|tsx|js|mjs|cjs|json|md|ya?ml|txt|cedar|edmx|xml|wsdl|xsd|cpy|cbl|cob|env|pem|key|html|css|sh|toml|ini|eml)$/i;

const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN (RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['generic credential assignment', /\b(api[_-]?key|secret|passwd|password)\b\s*[:=]\s*['"][A-Za-z0-9+/_-]{24,}['"]/i],
];

function listFiles(root: string): string[] {
  if (existsSync(join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      return out.split('\0').filter((f) => f && existsSync(join(root, f)));
    } catch {
      // fall through to a manual walk
    }
  }
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else files.push(relative(root, full));
    }
  };
  walk(root);
  return files;
}

/** Returns true when a .gitignore pattern would hide `.kiro` or anything inside it. */
export function ignoresKiro(pattern: string): boolean {
  const p = pattern.trim();
  if (!p || p.startsWith('#') || p.startsWith('!')) return false;
  const norm = p.replace(/^\//, '').replace(/^\*\*\//, '');
  if (norm === '.*' || norm === '*' || norm === '.*/') return true;
  return /^\.kiro(\/|$|\*)/.test(norm) || norm === '.kiro';
}

export function runGuard(root: string): GuardResult {
  const failures: string[] = [];
  const checked: string[] = [];
  const check = (name: string, fn: () => void) => {
    checked.push(name);
    fn();
  };

  check('.kiro at root', () => {
    if (!existsSync(join(root, '.kiro')) || !statSync(join(root, '.kiro')).isDirectory()) {
      failures.push('Missing .kiro directory at repository root.');
    }
  });

  check('.kiro not ignored', () => {
    const gi = join(root, '.gitignore');
    if (!existsSync(gi)) return;
    for (const line of readFileSync(gi, 'utf8').split(/\r?\n/)) {
      if (ignoresKiro(line)) failures.push(`.kiro is ignored by .gitignore pattern "${line.trim()}" (disqualifying).`);
    }
  });

  check('Apache-2.0 LICENSE', () => {
    const lic = join(root, 'LICENSE');
    if (!existsSync(lic)) {
      failures.push('Missing LICENSE file.');
      return;
    }
    const text = readFileSync(lic, 'utf8');
    if (!/Apache License/.test(text) || !/Version 2\.0/.test(text)) failures.push('LICENSE is not Apache-2.0.');
  });

  check('two app folders', () => {
    const apps = join(root, 'apps');
    const dirs = existsSync(apps)
      ? readdirSync(apps).filter((d) => existsSync(join(apps, d, 'package.json')))
      : [];
    if (dirs.length < 2) failures.push(`Skeleton Crew needs two app folders in apps/, found ${dirs.length}.`);
  });

  const files = listFiles(root);

  check('README with testing instructions and valid links', () => {
    const readme = join(root, 'README.md');
    if (!existsSync(readme)) {
      failures.push('Missing README.md.');
      return;
    }
    const text = readFileSync(readme, 'utf8');
    if (!/^#{1,3} .*(testing instructions|quickstart)/im.test(text)) {
      failures.push('README.md has no "Testing instructions" or "Quickstart" section.');
    }
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1]!;
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const path = target.split('#')[0]!;
      if (path && !existsSync(join(root, path))) failures.push(`README.md has a broken link to ${path}.`);
    }
  });

  check('no secrets', () => {
    for (const f of files) {
      if (!TEXT_EXT.test(f) && !/(^|\/)\.env/.test(f)) continue;
      if (f.startsWith('scripts/test/')) continue; // guard's own tests build fake secrets at runtime
      const full = join(root, f);
      if (statSync(full).size > 2_000_000) continue;
      const lines = readFileSync(full, 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        if (line.includes('necro-guard-ignore')) return;
        for (const [label, re] of SECRET_PATTERNS) {
          if (re.test(line)) failures.push(`Possible secret (${label}) in ${f}:${i + 1}.`);
        }
      });
    }
  });

  check('no SAP logos or original artefacts', () => {
    for (const f of files) {
      if (/logo/i.test(f) && /sap/i.test(f)) failures.push(`Third-party logo committed: ${f}.`);
      if (f.startsWith('legacy/sap-original/')) failures.push(`SAP original artefact must not be committed: ${f}.`);
      if (/(^|\/)nwrfcsdk\//i.test(f) || /sapnwrfc\.(dll|so|dylib)$/i.test(f)) {
        failures.push(`SAP NW RFC SDK must not be committed: ${f}.`);
      }
    }
  });

  return { failures, checked };
}

export function repoRoot(): string {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}
