import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTarget, type LoadedTarget } from '@necro/runtime';
import type { Supplier } from './checks.ts';

export const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** `apps/price-ghost/necro.config.json`. Thresholds and trust settings are configuration, not code. */
export interface PriceGhostConfig {
  /** Generated server directory (IR) of the target system, relative to the config file. */
  target: string;
  adapter: { baseUrl: string; servicePath: string; apiKeyEnv?: string };
  /** Price Ghost Cedar policies (relative). The generated starter policies are not loaded; base policies always are. */
  policies: string[];
  /** Supplier master JSON (relative). */
  suppliers: string;
  /** Relative deviation above which a second approver is required, e.g. 0.1 = 10 %. */
  deviationThreshold: number;
  /** authserv-id of our own receiving mail server; only its Authentication-Results header is trusted. */
  trustedAuthServId: string;
  /** Validity end used for new price conditions. */
  validTo: string;
}

export interface LoadedConfig {
  config: PriceGhostConfig;
  target: LoadedTarget;
  policies: string[];
  suppliers: Supplier[];
}

export function loadConfig(file = join(APP_DIR, 'necro.config.json')): LoadedConfig {
  if (!existsSync(file)) throw new Error(`No Price Ghost config at ${file}. Copy apps/price-ghost/necro.config.json.`);
  const dir = dirname(file);
  const config = JSON.parse(readFileSync(file, 'utf8')) as PriceGhostConfig;
  if (!(config.deviationThreshold > 0))
    throw new Error('deviationThreshold in necro.config.json must be a positive number such as 0.1 (10 %).');
  const target = loadTarget(resolve(dir, config.target));
  const policies = config.policies.map((p) => readFileSync(resolve(dir, p), 'utf8'));
  const suppliers = (JSON.parse(readFileSync(resolve(dir, config.suppliers), 'utf8')) as { suppliers: Supplier[] })
    .suppliers;
  return { config, target, policies, suppliers };
}
