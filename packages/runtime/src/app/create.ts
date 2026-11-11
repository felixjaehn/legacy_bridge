/**
 * The template entry point: app.json + rules module -> environment, targets and a ready MCP server factory.
 *
 * Adapters are created through the runtime's adapter registry. The runtime must not import
 * `@legacy-bridge/adapters` (that package depends on the runtime), so the app imports it once for its side effect
 * (`import '@legacy-bridge/adapters'`) before it calls createAppFromSpec. Tests and demos pass ready adapters or
 * config overrides (injected fetch, RFC transport, base URL) per target id.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import type * as z from 'zod/v4';
import type { Adapter } from '../adapter.ts';
import { BridgeEnvironment } from '../env.ts';
import { createAdapter, loadTarget } from '../load.ts';
import type { Identity } from '../server.ts';
import { createAppServerFactory, readOnlyPolicy, type AppTarget } from './engine.ts';
import type { Rules } from './rules.ts';
import { loadAppSpec, type AppSpec } from './spec.ts';

export interface CreateAppOptions {
  /** Path of app.json. */
  specFile: string;
  rules?: Rules;
  /** State directory (default BRIDGE_HOME or ./.bridge). */
  home?: string;
  /** Base URL of the approval screen (default BRIDGE_APPROVAL_URL, then app.approvalUrl, then http://localhost:4747). */
  approvalBaseUrl?: string;
  today?: () => string;
  /**
   * Per target id: a ready Adapter (tests), or settings merged deeply over the target's adapter config (for example an
   * injected `fetch`, an RFC `transport` or another `baseUrl`).
   */
  adapters?: Readonly<Record<string, Adapter | Record<string, unknown>>>;
  /** Validates `settings` of the spec. */
  settingsSchema?: z.ZodType;
}

export interface App {
  factory: (identity: Identity) => McpServer;
  env: BridgeEnvironment;
  spec: AppSpec;
  /** Absolute path of app.json. */
  specFile: string;
  targets: Record<string, AppTarget & { dir: string }>;
}

const isAdapter = (v: unknown): v is Adapter =>
  typeof v === 'object' && v !== null && typeof (v as { invoke?: unknown }).invoke === 'function';

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * Adapter settings in layers (generated bridge.config.json, then app.json, then overrides): nested plain objects are
 * merged key by key (an override of `batchInput.file` keeps `batchInput.copybook`), anything else replaces the
 * value below it, and `undefined` changes nothing. Own keys only; `__proto__` is ignored. Inputs are not modified.
 */
export function mergeAdapterConfig(
  ...layers: ReadonlyArray<Readonly<Record<string, unknown>> | undefined>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const key of Object.keys(layer)) {
      if (key === '__proto__') continue;
      const value = layer[key];
      if (value === undefined) continue;
      const below = out[key];
      out[key] = isPlainObject(value) && isPlainObject(below) ? mergeAdapterConfig(below, value) : value;
    }
  }
  return out;
}

/** Loads app.json, its targets, adapters and policies, opens the environment and builds the server factory. */
export async function createAppFromSpec(o: CreateAppOptions): Promise<App> {
  const { file, dir, spec } = loadAppSpec(o.specFile);
  const targets: App['targets'] = {};
  for (const [id, t] of Object.entries(spec.targets)) {
    let loaded;
    try {
      loaded = loadTarget(resolve(dir, t.dir));
    } catch (e) {
      throw new Error(`Target "${id}" in ${file}: ${(e as Error).message}`, { cause: e });
    }
    if (t.kind && loaded.ir.system.kind !== t.kind)
      throw new Error(
        `Target "${id}" in ${file} is a ${loaded.ir.system.kind} system, but the spec says kind "${t.kind}". Point "dir" at the right generated server.`,
      );
    const override = o.adapters?.[id];
    const adapter = isAdapter(override)
      ? override
      : await createAdapter({
          ...loaded,
          dir: t.adapterBaseDir ? resolve(dir, t.adapterBaseDir) : loaded.dir,
          config: {
            ...loaded.config,
            adapter: mergeAdapterConfig(loaded.config.adapter, t.adapter, override),
          },
        });
    targets[id] = { ir: loaded.ir, adapter, dir: loaded.dir };
  }
  for (const id of Object.keys(o.adapters ?? {}))
    if (!spec.targets[id])
      throw new Error(`An adapter override names the unknown target "${id}". Use a target id from ${file}.`);

  // Only the app's own policies are loaded (the generated starter policies are not); base policies always are.
  const policies = spec.policies.map((p) => {
    const f = resolve(dir, p);
    if (!existsSync(f)) throw new Error(`Policy file ${f} named in ${file} does not exist. Fix "policies".`);
    return readFileSync(f, 'utf8');
  });
  if (spec.app.profile === 'read-only') policies.push(readOnlyPolicy(spec));
  const env = BridgeEnvironment.open({
    ...(o.home ? { home: o.home } : {}),
    policies,
    approvalBaseUrl:
      o.approvalBaseUrl ?? process.env.BRIDGE_APPROVAL_URL ?? spec.app.approvalUrl ?? 'http://localhost:4747',
  });
  const factory = createAppServerFactory({
    spec,
    targets,
    env,
    specFile: file,
    ...(o.rules ? { rules: o.rules } : {}),
    ...(o.today ? { today: o.today } : {}),
    ...(o.settingsSchema ? { settingsSchema: o.settingsSchema } : {}),
  });
  return { factory, env, spec, specFile: file, targets };
}
