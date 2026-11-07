import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import {
  confirmField,
  confirmOperation,
  fieldReviewRows,
  readConfirmations,
  readProposal,
  renderDerived,
  reviewRows,
} from '@legacy-bridge/generator';
import {
  CLASSIFICATIONS,
  DATA_CATEGORIES,
  BridgeIRSchema,
  SENSITIVITIES,
  type Classification,
  type DataCategory,
  type Sensitivity,
} from '@legacy-bridge/ir';
import { statePaths } from '@legacy-bridge/runtime';
import { register } from './registry.ts';

function flags(args: string[], name: string): string[] {
  return args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
}

const VALUE_FLAGS = ['--by', '--op', '--path', '--category', '--sensitivity'];
const positional = (args: string[]) =>
  args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1] ?? ''));

register('enrich show', "Compare the Interface Analyst's proposals with the IR (nothing is changed)", (args, io) => {
  const dirArg = positional(args);
  if (!dirArg) {
    io.err('Usage: bridge enrich show generated/<system>');
    return 2;
  }
  const dir = resolve(dirArg);
  const ir = BridgeIRSchema.parse(JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')));
  const proposal = readProposal(dir);
  const { rows, stale, unknownIds } = reviewRows(ir, proposal, readConfirmations(dir));
  if (!proposal) io.out('No enrichment.proposed.json yet. Ask the interface-analyst agent to write one.');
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
  const fields = fieldReviewRows(ir, proposal);
  if (fields.length) io.out('\nFields (personal, secret or uncertain, and every field the agent commented on):');
  for (const f of fields) {
    const p = f.proposal;
    const source = f.field.sensitivitySource ?? 'inferred';
    const now = `${f.field.category ?? '?'}/${f.effective} [${source}${source === 'inferred' && f.field.confidence !== undefined ? ` ${f.field.confidence}` : ''}]`;
    const suggestion = p
      ? ` · proposed ${p.category ?? '-'}/${p.sensitivity ?? '-'}${p.rationale ? ` – ${p.rationale}` : ''}`
      : '';
    io.out(`  ${f.operation.id} ${f.path}: ${now}${suggestion}`);
  }
  io.out('\nConfirm as a human: bridge enrich apply <dir> --by <you> --op <id>[=read|write|critical] [--naming]');
  if (fields.length)
    io.out(
      '                    bridge enrich field <dir> --by <you> --op <id> --path <path> [--category <c>] [--sensitivity <s>]',
    );
  return 0;
});

register(
  'enrich field',
  'A human confirms what a field means (category, sensitivity) into enrichment.confirmed.json',
  (args, io) => {
    const dirArg = positional(args);
    const by = flags(args, '--by')[0];
    const id = flags(args, '--op')[0];
    const path = flags(args, '--path')[0];
    const category = flags(args, '--category')[0];
    const sensitivity = flags(args, '--sensitivity')[0];
    if (!dirArg || !by || !id || !path) {
      io.err(
        'Usage: bridge enrich field generated/<system> --by <person> --op <id> --path output.<field> [--category <c>] [--sensitivity <s>]',
      );
      io.err("Without --category/--sensitivity the agent's proposal for that field is accepted (never a weaker one).");
      return 2;
    }
    if (category && !(DATA_CATEGORIES as readonly string[]).includes(category)) {
      io.err(`✖ Unknown category "${category}". Use one of: ${DATA_CATEGORIES.join(', ')}.`);
      return 2;
    }
    if (sensitivity && !(SENSITIVITIES as readonly string[]).includes(sensitivity)) {
      io.err(`✖ Unknown sensitivity "${sensitivity}". Use one of: ${SENSITIVITIES.join(', ')}.`);
      return 2;
    }
    const dir = resolve(dirArg);
    try {
      const r = confirmField(
        dir,
        {
          operation: id,
          path,
          ...(category ? { category: category as DataCategory } : {}),
          ...(sensitivity ? { sensitivity: sensitivity as Sensitivity } : {}),
          confirmedBy: by,
        },
        { book: AuditLog.open(statePaths().book), render: (ir) => renderDerived(dir, ir) },
      );
      io.out(`✔ ${id} ${path}: ${r.message}`);
      return 0;
    } catch (e) {
      io.err(`✖ ${id} ${path}: ${(e as Error).message}`);
      return 1;
    }
  },
);

register(
  'enrich apply',
  'A human confirms operations (classification, optional naming) into enrichment.confirmed.json',
  (args, io) => {
    const dirArg = positional(args);
    const by = flags(args, '--by')[0];
    const ops = flags(args, '--op');
    if (!dirArg || !by || !ops.length) {
      io.err(
        'Usage: bridge enrich apply generated/<system> --by <person> --op <id>[=read|write|critical] [--op ...] [--naming]',
      );
      io.err('Each operation is confirmed explicitly; there is no "confirm all".');
      return 2;
    }
    const dir = resolve(dirArg);
    const book = AuditLog.open(statePaths().book);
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
