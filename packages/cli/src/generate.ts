import { isAbsolute, join, relative, resolve } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import { describeFile, effectiveAdapter, generate } from '@legacy-bridge/generator';
import { effectiveClassification, type BridgeIR } from '@legacy-bridge/ir';
import { statePaths, timeToMcp } from '@legacy-bridge/runtime';
import { register } from './registry.ts';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const ICON = { read: '👁 ', write: '✍ ', critical: '⚠ ' } as const;
const VALUE_FLAGS = [
  '--system',
  '--base-url',
  '--service-path',
  '--api-key-env',
  '--mock',
  '--out',
  '--data-file',
  '--encoding',
  '--batch-input',
  '--batch-file',
  '--approval-field',
  '--correlation-field',
];

const USAGE =
  'Usage: bridge generate <description> [--system id] [--base-url url] [--service-path path] [--api-key-env VAR] [--mock module] [--dry]\n' +
  '       copybooks: [--data-file <master file>] [--encoding ebcdic|ascii] [--batch-input <change.cpy> --batch-file <batch-input file> [--approval-field COBOL-NAME] [--correlation-field COBOL-NAME]]';

/** Paths in bridge.config.json are relative to the generated server directory; flags are relative to the shell. */
const fromDir = (dir: string, p: string) => {
  const r = relative(dir, resolve(p));
  return isAbsolute(r) ? r : r.split('\\').join('/');
};

function listOperations(ir: BridgeIR, out: (l: string) => void): void {
  for (const op of ir.operations) {
    const c = effectiveClassification(op);
    const src = op.classificationSource === 'inferred' ? '' : ` [${op.classificationSource}]`;
    out(`  ${ICON[c]} ${c.padEnd(8)} ${op.toolName}${src}${op.supportsDryRun ? '  (dry run)' : ''}`);
  }
}

register(
  'generate',
  'Turn a legacy description into a guarded MCP server in generated/<system>/ (--dry: preview)',
  async (args, io) => {
    const file = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1] ?? ''));
    if (!file) {
      io.err(USAGE);
      return 2;
    }
    const t0 = performance.now();
    const systemId = flag(args, '--system');
    const outDir = flag(args, '--out');
    const first = describeFile(file, systemId ? { systemId } : {});
    const { format } = first;
    const dir = join(outDir ? resolve(outDir) : join(process.cwd(), 'generated'), first.ir.system.id);

    const adapter: Record<string, unknown> = {};
    const baseUrl = flag(args, '--base-url');
    const servicePath = flag(args, '--service-path');
    const apiKeyEnv = flag(args, '--api-key-env');
    if (format === 'odata') {
      adapter.baseUrl = baseUrl ?? 'http://localhost:4710';
      adapter.servicePath = servicePath ?? `/sap/opu/odata/sap/${first.ir.system.name}`;
    } else if (baseUrl) adapter.baseUrl = baseUrl;
    if (apiKeyEnv) adapter.apiKeyEnv = apiKeyEnv;

    const dataFile = flag(args, '--data-file');
    const encoding = flag(args, '--encoding');
    const batchInput = flag(args, '--batch-input');
    const batchFile = flag(args, '--batch-file');
    const approvalField = flag(args, '--approval-field');
    const correlationField = flag(args, '--correlation-field');
    if ((dataFile || encoding || batchInput || batchFile) && format !== 'copybook') {
      io.err(`✖ --data-file, --encoding, --batch-input and --batch-file only apply to COBOL copybooks, not ${format}.`);
      return 2;
    }
    if ((approvalField || correlationField) && !batchInput) {
      io.err('✖ --approval-field and --correlation-field name fields of the change records: pass --batch-input too.');
      return 2;
    }
    if (Boolean(batchInput) !== Boolean(batchFile)) {
      io.err(
        '✖ Pass --batch-input <change copybook> and --batch-file <batch-input file> together: the change records need both a layout and a file to be appended to.',
      );
      return 2;
    }
    if (encoding && encoding !== 'ebcdic' && encoding !== 'ascii') {
      io.err(`✖ --encoding must be ebcdic or ascii, not "${encoding}".`);
      return 2;
    }
    if (dataFile) adapter.dataFile = fromDir(dir, dataFile);
    if (encoding) adapter.encoding = encoding;
    if (batchInput && batchFile)
      adapter.batchInput = {
        copybook: fromDir(dir, batchInput),
        file: fromDir(dir, batchFile),
        // Stamp fields are filled by the adapter after the approval, never by the agent.
        ...(approvalField || correlationField
          ? {
              stamp: {
                ...(approvalField ? { approvalId: approvalField } : {}),
                ...(correlationField ? { correlationId: correlationField } : {}),
              },
            }
          : {}),
      };

    let preview;
    try {
      // --dry previews what generate will really use: an existing, human-owned bridge.config.json wins over flags.
      const eff = effectiveAdapter(dir, adapter);
      const explicit = new Set([
        ...(baseUrl ? ['baseUrl'] : []),
        ...(servicePath ? ['servicePath'] : []),
        ...(apiKeyEnv ? ['apiKeyEnv'] : []),
        ...(dataFile ? ['dataFile'] : []),
        ...(encoding ? ['encoding'] : []),
        ...(batchInput ? ['batchInput'] : []),
      ]);
      const overridden = eff.ignored.filter((k) => explicit.has(k));
      if (overridden.length)
        io.err(
          `⚠ ${relative(process.cwd(), eff.configFile)} already exists and is human-owned, so these flags were not applied: ${overridden.map((k) => `adapter.${k}`).join(', ')}. Change them in that file if they should apply.`,
        );
      preview = Object.keys(eff.adapter).length
        ? describeFile(file, { ...(systemId ? { systemId } : {}), adapterConfig: eff.adapter, configDir: dir })
        : first;
    } catch (e) {
      io.err(`✖ ${(e as Error).message}`);
      return 1;
    }
    const { ir } = preview;
    io.out(`${file} → ${format} · system "${ir.system.id}" (${ir.system.name}) · ${ir.operations.length} operations`);
    if (args.includes('--dry')) {
      listOperations(ir, io.out);
      io.out('\n(dry: nothing written)');
      return 0;
    }

    const mock = flag(args, '--mock');
    let r;
    try {
      r = generate(file, {
        ...(systemId ? { systemId } : {}),
        ...(outDir ? { outDir } : {}),
        ...(mock ? { mock } : {}),
        adapter,
        book: AuditLog.open(statePaths().book),
      });
    } catch (e) {
      io.err(`✖ ${(e as Error).message}`);
      return 1;
    }
    // The generated IR also reflects an existing bridge.config.json (e.g. its batch-input settings).
    listOperations(r.ir, io.out);
    const ms = Math.round(performance.now() - t0);
    io.out(`\n✔ generated into ${r.dir} in ${ms} ms`);
    if (r.written.length) io.out(`  written: ${r.written.join(', ')}`);
    if (r.kept.length) io.out(`  kept (human-owned): ${r.kept.join(', ')}`);
    if (r.added.length) io.out(`  ➕ new tools: ${r.added.join(', ')}`);
    if (r.removed.length) io.out(`  ➖ removed tools: ${r.removed.join(', ')}`);
    io.out(
      `\nNext: BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=${ir.system.id}-writers pnpm bridge serve ${r.dir.replace(`${process.cwd()}/`, '')}`,
    );
    return 0;
  },
);

register(
  'stopwatch',
  'Show time-to-MCP: from dropped description to first audited tool call (--live)',
  async (args, io) => {
    const book = AuditLog.open(statePaths().book, { readOnly: true });
    if (args.includes('--live')) {
      const start = Date.now();
      const known = new Set(timeToMcp(book).map((t) => `${t.descriptionHash}`));
      for (;;) {
        const fresh = timeToMcp(book).find((t) => !known.has(t.descriptionHash));
        if (fresh) {
          process.stderr.write('\n');
          io.out(
            `⏱  time-to-MCP for ${fresh.system}: ${fresh.seconds.toFixed(1)} s (first call: ${fresh.tool ?? '?'})`,
          );
          return 0;
        }
        const s = ((Date.now() - start) / 1000).toFixed(1);
        process.stderr.write(`\r⏱  ${s.padStart(6)} s – waiting for the first audited call…`);
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    const rows = timeToMcp(book);
    if (!rows.length) {
      io.out('No time-to-MCP measured yet. Drop a description into legacy/, run `bridge generate`, then call a tool.');
      return 0;
    }
    for (const t of rows)
      io.out(
        `⏱  ${t.system.padEnd(20)} ${t.seconds.toFixed(1).padStart(8)} s   first call ${t.firstCallAt}  (${t.tool ?? '?'})`,
      );
    return 0;
  },
);
