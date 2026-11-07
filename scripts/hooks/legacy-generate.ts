/**
 * Steps of the `legacy-generate` hook: generate -> Interface Analyst (headless Kiro CLI, optional) -> contract tests.
 * Pure so it can be tested without spawning anything.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Files in the drop folder that `bridge generate` understands. */
export const LEGACY_RE = /(^|\/)legacy\/[^/]+\.(edmx|xml|wsdl|cpy|cbl|cob|json)$/i;

export interface HookStep {
  label: string;
  cmd: string;
  args: string[];
  /** A failing optional step is reported but does not fail the hook. */
  optional?: boolean;
  /** Set when the step cannot run here; the message says why. */
  skip?: string;
}

/** Path of the Kiro CLI if installed (PATH lookup is left to spawn; ~/.local/bin is the default install path). */
export function kiroCli(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.BRIDGE_KIRO_CLI === '') return undefined;
  if (env.BRIDGE_KIRO_CLI) return env.BRIDGE_KIRO_CLI;
  const local = join(homedir(), '.local', 'bin', 'kiro-cli');
  return existsSync(local) ? local : undefined;
}

export function interfaceAnalystPrompt(systemDir: string): string {
  return (
    `Read ${systemDir}/ir.json and write ${systemDir}/enrichment.proposed.json with proposed tool names, ` +
    'descriptions and classifications. Never confirm a classification; a human does that.'
  );
}

export function legacyGenerateSteps(file: string, kiro: string | undefined, systemId?: string): HookStep[] {
  const systemDir = systemId ? `generated/${systemId}` : undefined;
  const steps: HookStep[] = [{ label: 'bridge generate', cmd: 'pnpm', args: ['-s', 'bridge', 'generate', file] }];
  if (!systemDir) return steps;
  steps.push(
    kiro
      ? {
          label: 'Interface Analyst',
          cmd: kiro,
          args: [
            'chat',
            '--agent',
            'interface-analyst',
            '--no-interactive',
            '--trust-tools=fs_read,fs_write',
            interfaceAnalystPrompt(systemDir),
          ],
          optional: true,
        }
      : {
          label: 'Interface Analyst',
          cmd: '',
          args: [],
          skip: 'Kiro CLI not found: skipping the Interface Analyst. Run it later with `kiro-cli chat --agent interface-analyst`.',
        },
    { label: 'contract tests', cmd: 'pnpm', args: ['-s', 'vitest', 'run', `${systemDir}/tests`] },
  );
  return steps;
}

/** Files the Auditor reviews: generated IR and Cedar policies. */
export const AUDIT_RE = /(^|\/)generated\/[^/]+\/ir\.json$|\.cedar$/;

/** One optional, read-only Auditor run; skipped with a message without Kiro CLI. */
export function auditorReviewStep(file: string, kiro: string | undefined): HookStep {
  if (!kiro)
    return {
      label: 'Auditor',
      cmd: '',
      args: [],
      skip: 'Kiro CLI not found: skipping the Auditor review. Run it later with `kiro-cli chat --agent auditor`.',
    };
  return {
    label: 'Auditor',
    cmd: kiro,
    args: [
      'chat',
      '--agent',
      'auditor',
      '--no-interactive',
      '--trust-tools=fs_read',
      `Review ${file} for security and audit gaps against .kiro/steering/security.md and audit.md. Report only; do not edit files.`,
    ],
    optional: true,
  };
}
