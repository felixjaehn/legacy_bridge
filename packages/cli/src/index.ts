/**
 * The `bridge` command. Each command is a function returning an exit code so it can be tested in-process.
 */
import { readFileSync } from 'node:fs';
import { summarize, validateIR } from '@legacy-bridge/ir';
import { AuditLog, loadOrCreateAnchorKey } from '@legacy-bridge/audit-log';
import { paths } from './state.ts';

import { commands, register, stdIo, type Io } from './registry.ts';
import './data-map.ts';
import './enrich.ts';
import './gate.ts';
import './serve.ts';
import './new-app.ts';
import './generate.ts';
import './web.ts';

export { commands, register, stdIo, type Io };
export { prepareServe } from './serve.ts';
export * from './app-template.ts';
export {
  APP_TEMPLATE_SPEC,
  checkApp,
  newApp,
  prepareSpec,
  runNewApp,
  scaffoldApp,
  updateApp,
  type AppProfile,
  type CheckResult,
  type NewAppOptions,
  type NewAppResult,
  type PreparedSpec,
} from './new-app.ts';

register('ir validate', 'Validate a Bridge IR JSON file', (args, io) => {
  const file = args[0];
  if (!file) {
    io.err('Usage: bridge ir validate <file.ir.json>');
    return 2;
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    io.err(`Cannot read ${file}: ${(e as Error).message}`);
    return 1;
  }
  const r = validateIR(json);
  if (!r.ok) {
    io.err(`✖ ${file} is not valid Bridge IR (${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}):`);
    for (const p of r.problems) io.err(`  - ${p}`);
    return 1;
  }
  const s = summarize(r.ir);
  io.out(`✔ ${file}: system "${r.ir.system.id}" (${r.ir.system.kind}), ${r.ir.operations.length} operations`);
  io.out(`  read ${s.read} · write ${s.write} · critical ${s.critical}`);
  return 0;
});

register('verify', 'Recompute the audit log hash chain and check signed anchors', (_args, io) => {
  const book = AuditLog.open(paths.book(), { readOnly: true });
  const { publicKey } = loadOrCreateAnchorKey(paths.anchorKey());
  const r = book.verify({ publicKey });
  if (!r.ok) {
    const b = r.firstBreak!;
    io.err(`✖ Audit log BROKEN at entry ${b.seq}${b.line ? ` (line ${b.line})` : ''}: ${b.reason}`);
    io.err(`  ${r.count} entries before the break are intact. File: ${book.file}`);
    return 1;
  }
  io.out(
    `✔ Audit log intact: ${r.count} entries, head ${r.head.hash.slice(0, 12)}…, ${r.anchorsChecked} anchor(s) valid`,
  );
  if (r.openCorrelations.length) {
    io.out(
      `  ${r.openCorrelations.length} call(s) without outcome (crashed or pending): ${r.openCorrelations.join(', ')}`,
    );
  }
  return 0;
});

register('anchor', 'Sign the current chain head (daily anchor)', (_args, io) => {
  const book = AuditLog.open(paths.book());
  const { privateKey } = loadOrCreateAnchorKey(paths.anchorKey());
  const a = book.anchor(privateKey);
  io.out(`⚓ anchored entry ${a.seq} (${a.hash.slice(0, 12)}…) for ${a.date}, key ${a.keyId}`);
  return 0;
});

/** Resolves the longest matching command name ("ir validate" before "ir"). */
export async function main(argv: string[], io: Io = stdIo): Promise<number> {
  for (let n = Math.min(2, argv.length); n >= 1; n--) {
    const name = argv.slice(0, n).join(' ');
    const cmd = commands[name];
    if (cmd) return cmd.run(argv.slice(n), io);
  }
  io.err('bridge – any legacy interface, one command, every call on the record\n');
  io.err('Commands:');
  for (const [name, c] of Object.entries(commands)) io.err(`  bridge ${name.padEnd(16)} ${c.summary}`);
  return argv.length ? 2 : 0;
}
