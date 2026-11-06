import { describeFile } from '@necro/generator';
import { effectiveClassification } from '@necro/ir';
import { register } from './registry.ts';

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const ICON = { read: '👁 ', write: '✍ ', critical: '☠ ' } as const;

register(
  'summon',
  'Turn a legacy description into an MCP server (--dry: only show what would be generated)',
  async (args, io) => {
    const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--system');
    if (!file) {
      io.err('Usage: necro summon <description> [--system <id>] [--dry]');
      return 2;
    }
    const systemId = flag(args, '--system');
    const { format, ir } = describeFile(file, systemId ? { systemId } : {});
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
    io.err('\nGeneration is not available yet – use --dry.');
    return 1;
  },
);
