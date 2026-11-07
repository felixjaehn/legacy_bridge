import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PolicyEngine, probePermits } from '@legacy-bridge/gatekeeper';
import { buildDataMap, renderDataMapJson, renderDataMapMarkdown, type DataMapProbe } from '@legacy-bridge/generator';
import type { BridgeIR } from '@legacy-bridge/ir';
import { loadTarget } from '@legacy-bridge/runtime';
import { register } from './registry.ts';

const USAGE = 'Usage: bridge data map [generated/<system> ...] [--json] [--out docs/data-map.md]';

/** generated/<name>/ folders that contain an ir.json. */
function defaultDirs(cwd: string): string[] {
  const root = join(cwd, 'generated');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'ir.json')))
    .map((d) => join(root, d.name))
    .sort();
}

register(
  'data map',
  'Record of processing: which tools read/write which data categories, and which policies permit it',
  (args, io) => {
    const out = args.flatMap((a, i) => (a === '--out' && args[i + 1] ? [args[i + 1]!] : []))[0];
    if (args.includes('--out') && !out) {
      io.err(USAGE);
      return 2;
    }
    const unknown = args.filter(
      (a, i) => a.startsWith('--') && !['--json', '--out'].includes(a) && args[i - 1] !== '--out',
    );
    if (unknown.length) {
      io.err(`Unknown option ${unknown[0]}. ${USAGE}`);
      return 2;
    }
    const given = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
    const dirs = given.length ? given.map((d) => resolve(d)) : defaultDirs(process.cwd());
    if (!dirs.length) {
      io.err(
        'No generated systems found (generated/*/ir.json). Run `bridge generate <description>` first, or name a folder.',
      );
      return 1;
    }
    const irs: BridgeIR[] = [];
    const engines = new Map<string, { engine: PolicyEngine; texts: string[] }>();
    for (const d of dirs) {
      try {
        const t = loadTarget(d);
        irs.push(t.ir);
        engines.set(t.ir.system.id, { engine: PolicyEngine.load({ appPolicies: t.policies }), texts: t.policies });
      } catch (e) {
        io.err(`✖ ${d}: ${(e as Error).message}`);
        return 1;
      }
    }
    const probe: DataMapProbe = (ir, op, action) => {
      const p = engines.get(ir.system.id);
      return p ? probePermits(p.engine, p.texts, { system: ir.system.id, tool: op.toolName, action }) : [];
    };
    const map = buildDataMap(irs, { probe });
    const text = args.includes('--json') ? renderDataMapJson(map) : renderDataMapMarkdown(map);
    if (out) {
      const file = resolve(out);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      io.out(`✔ data map with ${map.rows.length} tools of ${irs.length} system(s) written to ${out}`);
    } else {
      for (const line of text.replace(/\n$/, '').split('\n')) io.out(line);
    }
    return 0;
  },
);
