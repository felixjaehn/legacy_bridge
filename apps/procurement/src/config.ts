import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTarget, type LoadedTarget } from '@legacy-bridge/runtime';

export const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface TargetConfig {
  /** Generated server directory (IR) of the target system, relative to the config file. */
  dir: string;
  /** Adapter settings; for OData { baseUrl, servicePath, apiKeyEnv? }, for RFC { transportModule, transportOptions }. */
  adapter: Record<string, unknown>;
}

/** `apps/procurement/bridge.config.json`. Thresholds and limits are configuration, not code. */
export interface ProcurementConfig {
  targets: { inforecord: TargetConfig; purchasing: TargetConfig };
  /** Procurement app Cedar policies (relative). The generated starter policies are not loaded; base policies always are. */
  policies: string[];
  /** Relative per-unit deviation above which a second approver is required, e.g. 0.1 = 10 %. */
  deviationThreshold: number;
  /** Validity end used for new price conditions. */
  validTo: string;
  /** Maximum number of items in one purchase order proposal. */
  maxOrderItems: number;
}

export interface LoadedConfig {
  config: ProcurementConfig;
  inforecord: LoadedTarget;
  purchasing: LoadedTarget;
  policies: string[];
}

export function loadConfig(file = join(APP_DIR, 'bridge.config.json')): LoadedConfig {
  if (!existsSync(file))
    throw new Error(`No Procurement app config at ${file}. Copy apps/procurement/bridge.config.json.`);
  const dir = dirname(file);
  const config = JSON.parse(readFileSync(file, 'utf8')) as ProcurementConfig;
  if (!(config.deviationThreshold > 0))
    throw new Error('deviationThreshold in bridge.config.json must be a positive number such as 0.1 (10 %).');
  if (!config.targets?.inforecord?.dir || !config.targets?.purchasing?.dir)
    throw new Error(
      'bridge.config.json needs targets.inforecord and targets.purchasing, each with the generated server directory in "dir".',
    );
  if (!(Number.isInteger(config.maxOrderItems) && config.maxOrderItems > 0))
    throw new Error('maxOrderItems in bridge.config.json must be a positive whole number such as 20.');
  const inforecord = loadTarget(resolve(dir, config.targets.inforecord.dir));
  const purchasing = loadTarget(resolve(dir, config.targets.purchasing.dir));
  if (inforecord.ir.system.kind !== 'odata' || purchasing.ir.system.kind !== 'rfc')
    throw new Error(
      'targets.inforecord must be an OData server (generated/inforecord) and targets.purchasing an RFC server (generated/purchasing).',
    );
  const policies = config.policies.map((p) => readFileSync(resolve(dir, p), 'utf8'));
  return { config, inforecord, purchasing, policies };
}
