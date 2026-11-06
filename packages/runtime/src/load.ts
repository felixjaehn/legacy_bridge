import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { NecroIRSchema, validateIR, type NecroIR } from '@necro/ir';
import { EchoAdapter, type Adapter } from './adapter.ts';

/** `necro.config.json` written by `necro summon` next to `ir.json`. Secrets are referenced by env var name only. */
export interface NecroConfig {
  /** Adapter-specific settings, e.g. { baseUrl, servicePath, apiKeyEnv }. */
  adapter?: Record<string, unknown>;
  /** Cedar policy files relative to the config. */
  policies?: string[];
  maxResults?: number;
  /** Contract test settings: module exporting createContractMock(), and sample inputs per read tool. */
  contract?: { mock?: string; samples?: Record<string, Record<string, unknown>> };
}

export interface LoadedTarget {
  dir: string;
  ir: NecroIR;
  config: NecroConfig;
  policies: string[];
  policyFiles: string[];
}

export type AdapterFactory = (
  ir: NecroIR,
  config: Record<string, unknown>,
  baseDir: string,
) => Adapter | Promise<Adapter>;

const factories = new Map<string, AdapterFactory>([['echo', (ir) => new EchoAdapter(ir)]]);

/** Adapters register themselves by system kind (odata, soap, rfc, copybook). */
export function registerAdapter(kind: string, f: AdapterFactory): void {
  factories.set(kind, f);
}

export async function createAdapter(t: LoadedTarget): Promise<Adapter> {
  const f = factories.get(t.ir.system.kind);
  if (!f)
    throw new Error(
      `No adapter registered for "${t.ir.system.kind}". Import @necro/adapter-${t.ir.system.kind} first.`,
    );
  return f(t.ir, t.config.adapter ?? {}, t.dir);
}

/** Loads a generated server directory (or an ir.json file) with its config and Cedar policies. */
export function loadTarget(pathArg: string, extraPolicyFiles: string[] = []): LoadedTarget {
  const p = resolve(pathArg);
  const irFile = existsSync(p) && statSync(p).isDirectory() ? join(p, 'ir.json') : p;
  if (!existsSync(irFile)) throw new Error(`No ir.json at ${irFile}. Run \`necro summon <description>\` first.`);
  const dir = dirname(irFile);
  const json = JSON.parse(readFileSync(irFile, 'utf8')) as unknown;
  const v = validateIR(json);
  if (!v.ok) throw new Error(`${irFile} is not valid Necro-IR:\n${v.problems.map((x) => `  - ${x}`).join('\n')}`);
  const ir = NecroIRSchema.parse(json);
  const cfgFile = join(dir, 'necro.config.json');
  const config: NecroConfig = existsSync(cfgFile) ? (JSON.parse(readFileSync(cfgFile, 'utf8')) as NecroConfig) : {};
  const policyFiles = [
    ...(config.policies ?? []).map((f) => resolve(dir, f)),
    ...(existsSync(join(dir, 'policies'))
      ? readdirSync(join(dir, 'policies'))
          .filter((f) => f.endsWith('.cedar'))
          .map((f) => join(dir, 'policies', f))
      : []),
    ...extraPolicyFiles.map((f) => resolve(f)),
  ];
  const unique = [...new Set(policyFiles)];
  for (const f of unique) if (!existsSync(f)) throw new Error(`Policy file not found: ${f}`);
  return { dir, ir, config, policyFiles: unique, policies: unique.map((f) => readFileSync(f, 'utf8')) };
}
