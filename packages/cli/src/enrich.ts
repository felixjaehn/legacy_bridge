import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BookOfTheDead } from '@necro/book-of-the-dead';
import { confirmOperation, readConfirmations, readProposal, renderDerived, reviewRows } from '@necro/generator';
import { CLASSIFICATIONS, NecroIRSchema, type Classification } from '@necro/ir';
import { statePaths } from '@necro/runtime';
import { register } from './registry.ts';

function flags(args: string[], name: string): string[] {
  return args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
}

const VALUE_FLAGS = ['--by', '--op'];
const positional = (args: string[]) =>
  args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1] ?? ''));

register('enrich show', "Compare the Archaeologist's proposals with the IR (nothing is changed)", (args, io) => {
  const dirArg = positional(args);
  if (!dirArg) {
    io.err('Usage: necro enrich show generated/<system>');
    return 2;
  }
  const dir = resolve(dirArg);
  const ir = NecroIRSchema.parse(JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')));
  const proposal = readProposal(dir);
  const { rows, stale, unknownIds } = reviewRows(ir, proposal, readConfirmations(dir));
  if (!proposal) io.out('No enrichment.proposed.json yet. Ask the archaeologist agent to write one.');
  if (stale) io.out('⚠ The proposal was made for an older description (sourceHash differs). Ask for a new one.');
  for (const id of unknownIds) io.out(`⚠ The proposal names an operation that does not exist: ${id}`);
  for (const r of rows) {
    const p = r.proposal;
    const suggestion = p
      ? ` · proposed ${p.classification ?? '-'}${p.toolName && p.toolName !== r.op.toolName ? ` as ${p.toolName}` : ''}`
      : '';
    io.out(
      `  ${r.effective.padEnd(8)} ${r.op.toolName} [${r.op.classificationSource}]${suggestion}${r.confirmation ? ` · confirmed by ${r.confirmation.confirmedBy}` : ''}`,
    );
    io.out(`           id ${r.op.id}${p?.rationale ? ` – ${p.rationale}` : ''}`);
  }
  io.out('\nConfirm as a human: necro enrich apply <dir> --by <you> --op <id>[=read|write|critical] [--naming]');
  return 0;
});

register(
  'enrich apply',
  'A human confirms operations (classification, optional naming) into enrichment.confirmed.json',
  (args, io) => {
    const dirArg = positional(args);
    const by = flags(args, '--by')[0];
    const ops = flags(args, '--op');
    if (!dirArg || !by || !ops.length) {
      io.err(
        'Usage: necro enrich apply generated/<system> --by <person> --op <id>[=read|write|critical] [--op ...] [--naming]',
      );
      io.err('Each operation is confirmed explicitly; there is no "confirm all".');
      return 2;
    }
    const dir = resolve(dirArg);
    const book = BookOfTheDead.open(statePaths().book);
    let failed = 0;
    for (const spec of ops) {
      const eq = spec.lastIndexOf('=');
      const maybe = eq > 0 ? spec.slice(eq + 1) : '';
      const isClass = (CLASSIFICATIONS as readonly string[]).includes(maybe);
      const id = isClass ? spec.slice(0, eq) : spec;
      try {
        const r = confirmOperation(
          dir,
          {
            id,
            ...(isClass ? { classification: maybe as Classification } : {}),
            confirmedBy: by,
            acceptNaming: args.includes('--naming'),
          },
          { book, render: (ir) => renderDerived(dir, ir) },
        );
        io.out(`✔ ${id}: ${r.message}`);
      } catch (e) {
        failed++;
        io.err(`✖ ${id}: ${(e as Error).message}`);
      }
    }
    return failed ? 1 : 0;
  },
);
