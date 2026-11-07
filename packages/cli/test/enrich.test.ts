import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuditLog } from '@legacy-bridge/audit-log';
import { generate } from '@legacy-bridge/generator';
import type { BridgeIR } from '@legacy-bridge/ir';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, '../../adapter-odata/test/fixtures/complaints-v4.edmx');

function capture(): Io & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

let prevHome: string | undefined;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bridge-enrich-'));
  prevHome = process.env.BRIDGE_HOME;
  process.env.BRIDGE_HOME = join(root, '.bridge');
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.BRIDGE_HOME;
  else process.env.BRIDGE_HOME = prevHome;
});

function generated() {
  cpSync(fixture, join(root, 'complaints.edmx'));
  const r = generate(join(root, 'complaints.edmx'), {
    cwd: root,
    outDir: join(root, 'generated'),
    systemId: 'complaints',
  });
  const unknown = r.ir.operations.find((o) => o.classificationSource === 'unknown')!;
  writeFileSync(
    join(r.dir, 'enrichment.proposed.json'),
    JSON.stringify({
      system: r.ir.system.id,
      sourceHash: r.ir.system.sourceHash,
      operations: [{ id: unknown.id, classification: 'write', rationale: 'changes the complaint status' }],
    }),
  );
  return { dir: r.dir, unknown };
}

describe('bridge enrich', () => {
  it('show lists the proposal next to the effective class without changing anything', async () => {
    const { dir, unknown } = generated();
    const before = readFileSync(join(dir, 'ir.json'), 'utf8');
    const io = capture();
    expect(await main(['enrich', 'show', dir], io)).toBe(0);
    const text = io.lines.join('\n');
    expect(text).toMatch(new RegExp(`critical\\s+${unknown.toolName} \\[unknown\\] · proposed write`));
    expect(readFileSync(join(dir, 'ir.json'), 'utf8')).toBe(before);
  });

  it('apply needs a person and explicit operations, and records the confirmation in the audit log', async () => {
    const { dir, unknown } = generated();
    const io = capture();
    expect(await main(['enrich', 'apply', dir, '--op', unknown.id], io)).toBe(2);
    expect(await main(['enrich', 'apply', dir, '--by', 'interface-analyst', '--op', unknown.id], io)).toBe(1);
    expect(io.lines.join('\n')).toMatch(/is an agent/);
    expect(await main(['enrich', 'apply', dir, '--by', 'bob', '--op', `${unknown.id}=critical`], io)).toBe(0);
    expect(io.lines.join('\n')).toMatch(/agent proposed write, bob set critical/);
    const ir = JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')) as BridgeIR;
    expect(ir.operations.find((o) => o.id === unknown.id)).toMatchObject({
      classification: 'critical',
      classificationSource: 'confirmed',
    });
    const book = AuditLog.open(join(root, '.bridge', 'audit-log'), { readOnly: true });
    expect(book.find((e) => e.data?.type === 'classification-confirmed')).toHaveLength(1);
  });

  it('field confirms a field as a human, refuses agents and bad values, and audits it', async () => {
    const { dir } = generated();
    const ir = JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')) as BridgeIR;
    const get = ir.operations.find((o) => o.binding.kind === 'get')!;
    const io = capture();
    expect(await main(['enrich', 'field', dir, '--by', 'bob', '--op', get.id], io)).toBe(2);
    expect(
      await main(
        ['enrich', 'field', dir, '--by', 'bob', '--op', get.id, '--path', 'output.X', '--category', 'gossip'],
        io,
      ),
    ).toBe(2);
    expect(io.lines.join('\n')).toMatch(/Unknown category "gossip"/);
    const path = `output.${(ir.types[(get.output as { name: string }).name] as { fields: Array<{ name: string }> }).fields[0]!.name}`;
    expect(
      await main(
        ['enrich', 'field', dir, '--by', 'kiro', '--op', get.id, '--path', path, '--sensitivity', 'personal'],
        io,
      ),
    ).toBe(1);
    expect(io.lines.join('\n')).toMatch(/is an agent/);
    expect(
      await main(
        [
          'enrich',
          'field',
          dir,
          '--by',
          'bob',
          '--op',
          get.id,
          '--path',
          path,
          '--category',
          'identifier',
          '--sensitivity',
          'internal',
        ],
        io,
      ),
    ).toBe(0);
    expect(io.lines.join('\n')).toMatch(/no agent proposal, bob set identifier\/internal/);
    const book = AuditLog.open(join(root, '.bridge', 'audit-log'), { readOnly: true });
    expect(book.find((e) => e.data?.type === 'field-semantics-confirmed')).toHaveLength(1);
    const show = capture();
    expect(await main(['enrich', 'show', dir], show)).toBe(0);
    expect(show.lines.join('\n')).toMatch(/bridge enrich field/);
  });
});
