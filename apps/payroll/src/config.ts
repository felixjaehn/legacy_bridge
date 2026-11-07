import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTarget, type LoadedTarget } from '@legacy-bridge/runtime';

export const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface TargetConfig {
  /** Generated server directory (IR) of the target system, relative to the config file. */
  dir: string;
  /**
   * Adapter settings on top of the generated bridge.config.json. Paths are relative to this config file.
   * Copybook: { dataFile, encoding, batchInput: { file, maxRecords }, knownValueCategories }; SOAP: { baseUrl }.
   */
  adapter: Record<string, unknown>;
}

/** `apps/payroll/bridge.config.json`. Limits are configuration, not code. */
export interface PayrollConfig {
  targets: { payroll: TargetConfig; 'payee-check': TargetConfig };
  /** Payroll app Cedar policies (relative). The generated starter policies are not loaded; base policies always are. */
  policies: string[];
  /** Relative salary change of one employee above which a second approver is required, e.g. 0.1 = 10 %. */
  salaryPercentLimit: number;
  /** Sum of the absolute monthly salary changes of one request above which a second approver is required. */
  salaryTotalDeltaLimit: number;
  /** A master record changed within this many days makes a bank change need a second approver. */
  recentChangeDays: number;
}

export interface LoadedConfig {
  config: PayrollConfig;
  payroll: LoadedTarget;
  payeeCheck: LoadedTarget;
  policies: string[];
  /** Copybook adapter settings with absolute paths (generated config, then the app config on top). */
  payrollAdapter: Record<string, unknown>;
  /** SOAP adapter settings (generated config, then the app config on top). */
  payeeCheckAdapter: Record<string, unknown>;
}

const abs = (base: string, p: unknown): string | undefined =>
  typeof p === 'string' && p ? (isAbsolute(p) ? p : resolve(base, p)) : undefined;

/** Merges copybook adapter settings and makes dataFile and batchInput.file absolute against their own config. */
function copybookAdapter(generated: LoadedTarget, app: Record<string, unknown>, appDir: string) {
  const gen = generated.config.adapter ?? {};
  const genBatch = (gen.batchInput ?? {}) as Record<string, unknown>;
  const appBatch = (app.batchInput ?? {}) as Record<string, unknown>;
  const dataFile = abs(appDir, app.dataFile) ?? abs(generated.dir, gen.dataFile);
  const batchFile = abs(appDir, appBatch.file) ?? abs(generated.dir, genBatch.file);
  return {
    ...gen,
    ...app,
    ...(dataFile ? { dataFile } : {}),
    batchInput: { ...genBatch, ...appBatch, ...(batchFile ? { file: batchFile } : {}) },
  };
}

export function loadConfig(file = join(APP_DIR, 'bridge.config.json')): LoadedConfig {
  if (!existsSync(file)) throw new Error(`No Payroll app config at ${file}. Copy apps/payroll/bridge.config.json.`);
  const dir = dirname(file);
  const config = JSON.parse(readFileSync(file, 'utf8')) as PayrollConfig;
  if (!(config.salaryPercentLimit > 0 && config.salaryPercentLimit < 10))
    throw new Error('salaryPercentLimit in bridge.config.json must be a positive fraction such as 0.1 (10 %).');
  if (!(config.salaryTotalDeltaLimit > 0))
    throw new Error('salaryTotalDeltaLimit in bridge.config.json must be a positive amount such as 2000.');
  if (!(Number.isInteger(config.recentChangeDays) && config.recentChangeDays >= 0))
    throw new Error('recentChangeDays in bridge.config.json must be a whole number of days such as 30.');
  if (!config.targets?.payroll?.dir || !config.targets?.['payee-check']?.dir)
    throw new Error(
      'bridge.config.json needs targets.payroll and targets["payee-check"], each with the generated server directory in "dir".',
    );
  const payroll = loadTarget(resolve(dir, config.targets.payroll.dir));
  const payeeCheck = loadTarget(resolve(dir, config.targets['payee-check'].dir));
  if (payroll.ir.system.kind !== 'copybook' || payeeCheck.ir.system.kind !== 'soap')
    throw new Error(
      'targets.payroll must be a copybook server (generated/payroll) and targets["payee-check"] a SOAP server (generated/payee-check).',
    );
  const policies = config.policies.map((p) => readFileSync(resolve(dir, p), 'utf8'));
  return {
    config,
    payroll,
    payeeCheck,
    policies,
    payrollAdapter: copybookAdapter(payroll, config.targets.payroll.adapter ?? {}, dir),
    payeeCheckAdapter: { ...(payeeCheck.config.adapter ?? {}), ...(config.targets['payee-check'].adapter ?? {}) },
  };
}
