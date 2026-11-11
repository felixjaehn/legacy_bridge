/**
 * Acceptance 10 / TEST-09: every mandatory check runs in CI on pushes to main and on pull requests. Plain text
 * checks over .github/workflows/ci.yml (no YAML dependency), so the list of checks cannot silently shrink.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ci = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');

/** Mandatory check -> the command CI must run for it. */
const MANDATORY: Record<string, string> = {
  typecheck: 'pnpm typecheck',
  lint: 'pnpm lint',
  'format check': 'pnpm format:check',
  tests: 'pnpm test',
  'MCP conformance': 'pnpm test:conformance',
  'submission guard': 'pnpm guard',
  'security scan': 'pnpm security',
  'online dependency audit': 'pnpm audit --prod --audit-level high',
  'reproducibility procurement': 'pnpm bridge new app --check procurement',
  'reproducibility payroll': 'pnpm bridge new app --check payroll',
};

/** The commands of every `run:` step (single-line form). */
function runCommands(yaml: string): string[] {
  return [...yaml.matchAll(/^\s*(?:-\s+)?run:\s*(.+)$/gm)].map((m) => m[1]!.trim());
}

/** Top-level job ids under `jobs:`. */
function jobIds(yaml: string): string[] {
  const jobs = yaml.slice(yaml.indexOf('\njobs:'));
  return [...jobs.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]!);
}

describe('CI workflow', () => {
  it('runs on pushes to main and on pull requests with read-only permissions', () => {
    expect(ci).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:/m);
    expect(ci).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(ci).not.toMatch(/contents:\s*write|permissions:\s*write-all/);
  });

  it.each(Object.entries(MANDATORY))('runs the %s (%s)', (_name, command) => {
    expect(runCommands(ci)).toContain(command);
  });

  it('has one job per check group', () => {
    expect(jobIds(ci)).toEqual(
      expect.arrayContaining(['check', 'format', 'security', 'conformance', 'reproducibility', 'submission-guard']),
    );
  });

  it('installs with the frozen lockfile in every job that runs pnpm', () => {
    const jobs = ci.slice(ci.indexOf('\njobs:')).split(/\n(?= {2}[a-z][\w-]*:\s*\n)/);
    for (const job of jobs.filter((j) => /run: pnpm (?!install)/.test(j)))
      expect(job, job.split('\n')[1]).toContain('run: pnpm install --frozen-lockfile');
  });

  it('marks the registry audit as the only online step', () => {
    const audit = ci.slice(ci.indexOf('pnpm audit') - 200, ci.indexOf('pnpm audit'));
    expect(audit).toMatch(/online/i);
  });
});
