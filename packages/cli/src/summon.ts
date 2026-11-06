import { BookOfTheDead } from '@necro/book-of-the-dead';
import { describeFile, summon } from '@necro/generator';
import { effectiveClassification } from '@necro/ir';
import { statePaths, timeToMcp } from '@necro/runtime';
import { register } from './registry.ts';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const ICON = { read: '👁 ', write: '✍ ', critical: '☠ ' } as const;
const VALUE_FLAGS = ['--system', '--base-url', '--service-path', '--api-key-env', '--mock', '--out'];

register(
  'summon',
  'Turn a legacy description into a guarded MCP server in generated/<system>/ (--dry: preview)',
  async (args, io) => {
    const file = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1] ?? ''));
    if (!file) {
      io.err(
        'Usage: necro summon <description> [--system id] [--base-url url] [--service-path path] [--api-key-env VAR] [--mock module] [--dry]',
      );
      return 2;
    }
    const t0 = performance.now();
    const systemId = flag(args, '--system');
    const preview = describeFile(file, systemId ? { systemId } : {});
    const { ir, format } = preview;
    io.out(`🕯 ${file} → ${format} · system "${ir.system.id}" (${ir.system.name}) · ${ir.operations.length} operations`);
    for (const op of ir.operations) {
      const c = effectiveClassification(op);
      const src = op.classificationSource === 'inferred' ? '' : ` [${op.classificationSource}]`;
      io.out(`  ${ICON[c]} ${c.padEnd(8)} ${op.toolName}${src}${op.supportsDryRun ? '  (dry run)' : ''}`);
    }
    if (args.includes('--dry')) {
      io.out('\n(dry: nothing written)');
      return 0;
    }

    const adapter: Record<string, unknown> = {};
    const baseUrl = flag(args, '--base-url');
    const servicePath = flag(args, '--service-path');
    const apiKeyEnv = flag(args, '--api-key-env');
    if (format === 'odata') {
      adapter.baseUrl = baseUrl ?? 'http://localhost:4710';
      adapter.servicePath = servicePath ?? `/sap/opu/odata/sap/${ir.system.name}`;
    } else if (baseUrl) adapter.baseUrl = baseUrl;
    if (apiKeyEnv) adapter.apiKeyEnv = apiKeyEnv;

    const mock = flag(args, '--mock');
    const outDir = flag(args, '--out');
    const r = summon(file, {
      ...(systemId ? { systemId } : {}),
      ...(outDir ? { outDir } : {}),
      ...(mock ? { mock } : {}),
      adapter,
      book: BookOfTheDead.open(statePaths().book),
    });
    const ms = Math.round(performance.now() - t0);
    io.out(`\n✔ summoned into ${r.dir} in ${ms} ms`);
    if (r.written.length) io.out(`  written: ${r.written.join(', ')}`);
    if (r.kept.length) io.out(`  kept (human-owned): ${r.kept.join(', ')}`);
    if (r.added.length) io.out(`  ➕ new tools: ${r.added.join(', ')}`);
    if (r.removed.length) io.out(`  ➖ removed tools: ${r.removed.join(', ')}`);
    io.out(
      `\nNext: NECRO_PRINCIPAL=alice NECRO_GROUPS=${ir.system.id}-writers pnpm necro haunt ${r.dir.replace(`${process.cwd()}/`, '')}`,
    );
    return 0;
  },
);

register(
  'stopwatch',
  'Show time-to-MCP: from dropped description to first audited tool call (--live)',
  async (args, io) => {
    const book = BookOfTheDead.open(statePaths().book, { readOnly: true });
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
      io.out('No time-to-MCP measured yet. Drop a description into legacy/, run `necro summon`, then call a tool.');
      return 0;
    }
    for (const t of rows)
      io.out(
        `⏱  ${t.system.padEnd(20)} ${t.seconds.toFixed(1).padStart(8)} s   first call ${t.firstCallAt}  (${t.tool ?? '?'})`,
      );
    return 0;
  },
);
