import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuditLog } from '@legacy-bridge/audit-log';
import { effectiveClassification, type BridgeIR } from '@legacy-bridge/ir';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CONFIRMED_FILE,
  PROPOSAL_FILE,
  applyConfirmations,
  confirmOperation,
  operationFingerprint,
  parseProposal,
  renderDerived,
  reviewRows,
  generate,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const complaints = join(here, '../../adapter-odata/test/fixtures/complaints-v4.edmx');
const CLOSE = 'close_complaint';

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'enrich-'));
  cpSync(complaints, join(root, 'complaints.edmx'));
  const book = AuditLog.open(join(root, '.bridge', 'audit-log'));
  const file = join(root, 'complaints.edmx');
  const r = generate(file, { cwd: root, outDir: join(root, 'generated'), systemId: 'complaints', book });
  const unknown = r.ir.operations.find((o) => o.classificationSource === 'unknown')!;
  return { root, book, file, dir: r.dir, ir: r.ir, unknown };
}

const readIr = (dir: string) => JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')) as BridgeIR;

function propose(dir: string, ir: BridgeIR, entries: Array<Record<string, unknown>>) {
  writeFileSync(
    join(dir, PROPOSAL_FILE),
    JSON.stringify({
      system: ir.system.id,
      sourceHash: ir.system.sourceHash,
      proposedBy: 'interface-analyst',
      operations: entries,
    }),
  );
}

describe('enrichment (Interface Analyst proposes, a human confirms)', () => {
  it('an unconfirmed operation stays critical even when the agent proposes read', () => {
    const { dir, ir, unknown } = workspace();
    expect(unknown.toolName).toContain(CLOSE);
    propose(dir, ir, [{ id: unknown.id, classification: 'read', rationale: 'looks harmless' }]);
    const { rows } = reviewRows(
      readIr(dir),
      parseProposal(JSON.parse(readFileSync(join(dir, PROPOSAL_FILE), 'utf8'))),
      undefined,
    );
    const row = rows.find((r) => r.op.id === unknown.id)!;
    expect(row.proposal?.classification).toBe('read');
    expect(row.effective).toBe('critical');
    expect(effectiveClassification(readIr(dir).operations.find((o) => o.id === unknown.id)!)).toBe('critical');
  });

  it('refuses proposals that try to confirm or carry unknown keys', () => {
    const { ir, unknown } = workspace();
    const base = { system: ir.system.id, sourceHash: ir.system.sourceHash };
    expect(() =>
      parseProposal({
        ...base,
        operations: [{ id: unknown.id, classification: 'read', classificationSource: 'confirmed' }],
      }),
    ).toThrow(/may only suggest/);
    expect(() => parseProposal({ ...base, confirmedBy: 'bob', operations: [] })).toThrow(/not a valid proposal/);
    expect(() => parseProposal({ ...base, operations: [{ id: 'x', toolName: 'Bad Name' }] })).toThrow(/snake_case/);
  });

  it('a human confirmation flips classificationSource to confirmed and is audited as "agent proposed X, human set Y"', () => {
    const { dir, ir, unknown, book } = workspace();
    propose(dir, ir, [
      { id: unknown.id, classification: 'read', toolName: 'complaints_close', description: 'Closes a complaint.' },
    ]);
    const r = confirmOperation(
      dir,
      { id: unknown.id, classification: 'write', confirmedBy: 'bob', acceptNaming: true },
      {
        book,
        render: (next) => renderDerived(dir, next),
      },
    );
    expect(r.message).toBe('agent proposed read, bob set write (was critical, unconfirmed)');
    const op = readIr(dir).operations.find((o) => o.id === unknown.id)!;
    expect(op).toMatchObject({
      classification: 'write',
      classificationSource: 'confirmed',
      toolName: 'complaints_close',
    });
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toMatch(/`complaints_close` \| write \|/);
    const ev = book.find((e) => e.data?.type === 'classification-confirmed');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ principal: 'bob', data: { proposed: 'read', set: 'write', previous: 'critical' } });
    expect(book.verify().ok).toBe(true);
  });

  it('agents cannot confirm, and accepting needs a proposal or an explicit class', () => {
    const { dir, ir, unknown } = workspace();
    propose(dir, ir, [{ id: unknown.id, classification: 'write' }]);
    expect(() => confirmOperation(dir, { id: unknown.id, confirmedBy: 'interface-analyst' })).toThrow(/is an agent/);
    expect(() => confirmOperation(dir, { id: unknown.id, confirmedBy: '  ' })).toThrow(/Say who confirms/);
    const other = ir.operations.find((o) => o.id !== unknown.id)!;
    expect(() => confirmOperation(dir, { id: other.id, confirmedBy: 'bob' })).toThrow(/no proposed classification/);
    expect(() => confirmOperation(dir, { id: 'nope', confirmedBy: 'bob', classification: 'read' })).toThrow(
      /No operation/,
    );
    expect(existsSync(join(dir, CONFIRMED_FILE))).toBe(false);
    expect(confirmOperation(dir, { id: unknown.id, confirmedBy: 'bob' }).confirmation.classification).toBe('write');
  });

  it('confirmations survive a regenerate, but not a change of the operation itself', () => {
    const { dir, ir, unknown, root, file, book } = workspace();
    confirmOperation(dir, { id: unknown.id, classification: 'write', confirmedBy: 'carol' });
    const again = generate(file, { cwd: root, outDir: join(root, 'generated'), systemId: 'complaints', book });
    expect(again.ir.operations.find((o) => o.id === unknown.id)?.classificationSource).toBe('confirmed');
    // same id, different shape (one more input field) => the old confirmation is stale => critical again
    const changed: BridgeIR = {
      ...ir,
      operations: ir.operations.map((o) =>
        o.id === unknown.id
          ? {
              ...o,
              input: [
                ...o.input,
                { name: 'Extra', type: { kind: 'string' }, required: false, key: false, sensitivity: 'internal' },
              ],
            }
          : o,
      ),
    };
    const confirmed = JSON.parse(readFileSync(join(dir, CONFIRMED_FILE), 'utf8'));
    const applied = applyConfirmations(changed, confirmed);
    expect(effectiveClassification(applied.operations.find((o) => o.id === unknown.id)!)).toBe('critical');
  });

  it('a duplicate tool name from accepted naming is refused and nothing changes', () => {
    const { dir, ir, unknown } = workspace();
    const taken = ir.operations.find((o) => o.id !== unknown.id)!.toolName;
    propose(dir, ir, [{ id: unknown.id, classification: 'write', toolName: taken }]);
    const before = readFileSync(join(dir, 'ir.json'), 'utf8');
    expect(() => confirmOperation(dir, { id: unknown.id, confirmedBy: 'bob', acceptNaming: true })).toThrow(
      /duplicate tool name/,
    );
    expect(readFileSync(join(dir, 'ir.json'), 'utf8')).toBe(before);
  });

  it('PBT: without a confirmation no proposal changes the effective classification', () => {
    const { ir } = workspace();
    fc.assert(
      fc.property(
        fc.array(fc.record({ i: fc.nat(ir.operations.length - 1), c: fc.constantFrom('read', 'write', 'critical') }), {
          maxLength: 10,
        }),
        (picks) => {
          const proposal = parseProposal({
            system: ir.system.id,
            sourceHash: ir.system.sourceHash,
            operations: picks.map((p) => ({ id: ir.operations[p.i]!.id, classification: p.c })),
          });
          const { rows } = reviewRows(ir, proposal, undefined);
          for (const row of rows) expect(row.effective).toBe(effectiveClassification(row.op));
          expect(
            rows.filter((r) => r.op.classificationSource === 'unknown').every((r) => r.effective === 'critical'),
          ).toBe(true);
        },
      ),
    );
    expect(operationFingerprint(ir.operations[0]!)).toMatch(/^[0-9a-f]{64}$/);
  });
});
