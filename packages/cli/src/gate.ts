import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BookOfTheDead } from '@necro/book-of-the-dead';
import { ApprovalStore, Gatekeeper, KillSwitch, PolicyEngine } from '@necro/gatekeeper';
import { register, type Io } from './registry.ts';
import { paths } from './state.ts';

register('exorcise', 'Block a tool immediately (kill switch). --writes blocks all writes', (args, io) => {
  const ks = new KillSwitch(paths.killSwitch());
  if (args[0] === '--writes') {
    ks.setWritesKilled(true);
    io.out('🔒 all write tools are blocked. Reads keep working. Undo with `necro release --writes`.');
    return 0;
  }
  if (!args[0]) {
    io.err('Usage: necro exorcise <tool> | necro exorcise --writes');
    return 2;
  }
  ks.exorcise(args[0]);
  io.out(`🔒 ${args[0]} is exorcised – every call is refused from now on. Undo with \`necro release ${args[0]}\`.`);
  return 0;
});

register('release', 'Lift a kill switch set by `necro exorcise`', (args, io) => {
  const ks = new KillSwitch(paths.killSwitch());
  if (args[0] === '--writes') ks.setWritesKilled(false);
  else if (args[0]) ks.release(args[0]);
  else {
    io.err('Usage: necro release <tool> | necro release --writes');
    return 2;
  }
  io.out(`🔓 released ${args[0]}`);
  return 0;
});

const DEMO_POLICIES = `
@id("procurement-read")
permit (principal in Group::"procurement", action == Action::"read", resource in System::"demo");
@id("procurement-write")
permit (principal in Group::"procurement", action == Action::"write", resource in System::"demo");
`;

/** Scripted walk-through of the Gatekeeper in a throw-away state directory. */
export async function simulate(io: Io): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'necro-gate-'));
  const book = BookOfTheDead.open(join(dir, 'book'));
  const approvals = new ApprovalStore(join(dir, 'approvals'), book);
  const gate = new Gatekeeper({
    engine: PolicyEngine.load({ appPolicies: [DEMO_POLICIES] }),
    book,
    approvals,
    killSwitch: new KillSwitch(join(dir, 'kill.json')),
    approvalUrl: (id) => `http://localhost:4747/approve/${id}`,
  });
  const store = new Map<string, unknown>();
  const target = {
    invoke: async (p: Record<string, unknown>) => {
      store.set('price', p.price);
      return { data: { stored: p }, documentNumber: '4711' };
    },
    dryRun: async (p: Record<string, unknown>) => ({ wouldSet: p }),
  };
  const alice = { id: 'alice', groups: ['procurement'] };
  const base = { principal: alice, system: 'demo', params: { price: '13.10' } };

  const r1 = await gate.execute({ ...base, tool: 'demo_read_price', classification: 'read' }, target);
  io.out(`1. alice reads           → ${r1.status}`);
  const r2 = await gate.execute(
    { ...base, principal: { id: 'eve', groups: [] }, tool: 'demo_read_price', classification: 'read' },
    target,
  );
  io.out(`2. eve (no group) reads  → ${r2.status}${r2.status === 'blocked' ? ` (${r2.reason})` : ''}`);
  const r3 = await gate.execute({ ...base, tool: 'demo_set_price', classification: 'write' }, target);
  if (r3.status !== 'pending') throw new Error('expected pending');
  io.out(
    `3. alice writes          → pending, approval ${r3.approvalId.slice(0, 8)}… dry run ${JSON.stringify(r3.dryRun)}`,
  );
  try {
    approvals.decide(r3.approvalId, { approver: 'alice', verdict: 'approve' });
  } catch (e) {
    io.out(`4. alice approves own    → refused: ${(e as Error).message}`);
  }
  approvals.decide(r3.approvalId, { approver: 'bob', verdict: 'approve', corrections: { price: '13.05' } });
  io.out('5. bob approves, corrects price 13.10 → 13.05');
  const r4 = await gate.execute(
    { ...base, tool: 'demo_set_price', classification: 'write', approvalId: r3.approvalId },
    target,
  );
  io.out(`6. alice retries         → ${r4.status}, stored price ${String(store.get('price'))}`);
  const r5 = await gate.execute(
    { ...base, tool: 'demo_set_price', classification: 'write', approvalId: r3.approvalId },
    target,
  );
  io.out(`7. replay same approval  → ${r5.status}${r5.status === 'blocked' ? ` (${r5.reason})` : ''}`);
  const v = book.verify();
  io.out(`\nBook of the Dead: ${v.count} entries, chain ${v.ok ? 'intact ✔' : 'BROKEN ✖'}  (${book.file})`);
  return 0;
}

register('gate simulate', 'Walk through read / blocked / pending / approved in a scratch directory', (_a, io) =>
  simulate(io),
);
