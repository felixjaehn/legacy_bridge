import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuditLog } from '@legacy-bridge/audit-log';
import { effectiveSensitivity, type Field, type BridgeIR } from '@legacy-bridge/ir';
import { describe, expect, it } from 'vitest';
import {
  CONFIRMED_FILE,
  PROPOSAL_FILE,
  applyConfirmations,
  confirmField,
  confirmOperation,
  findField,
  operationFingerprint,
  parseProposal,
  generate,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const contacts = join(here, '../../adapter-odata/test/fixtures/contacts-v2.edmx');
const GET = 'Contacts.get';

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'fields-'));
  const file = join(root, 'contacts.edmx');
  cpSync(contacts, file);
  const book = AuditLog.open(join(root, '.bridge', 'audit-log'));
  const r = generate(file, { cwd: root, outDir: join(root, 'generated'), systemId: 'contacts', book });
  return { root, file, book, dir: r.dir, ir: r.ir };
}

const readIr = (dir: string) => JSON.parse(readFileSync(join(dir, 'ir.json'), 'utf8')) as BridgeIR;
const field = (ir: BridgeIR, path: string): Field =>
  findField(
    ir,
    ir.operations.find((o) => o.id === GET)!,
    path,
  )!;

function propose(dir: string, ir: BridgeIR, fields: Array<Record<string, unknown>>) {
  writeFileSync(
    join(dir, PROPOSAL_FILE),
    JSON.stringify({
      system: ir.system.id,
      sourceHash: ir.system.sourceHash,
      proposedBy: 'interface-analyst',
      operations: [{ id: GET, fields }],
    }),
  );
}

describe('field semantics (Interface Analyst proposes, a human confirms)', () => {
  it('accepts field proposals but rejects unknown keys and bad paths', () => {
    const { ir } = workspace();
    const base = { system: ir.system.id, sourceHash: ir.system.sourceHash };
    const ok = parseProposal({
      ...base,
      operations: [{ id: GET, fields: [{ path: 'output.Remark', category: 'text', sensitivity: 'personal' }] }],
    });
    expect(ok.operations[0]!.fields).toHaveLength(1);
    expect(() =>
      parseProposal({
        ...base,
        operations: [{ id: GET, fields: [{ path: 'output.Remark', sensitivitySource: 'confirmed' }] }],
      }),
    ).toThrow(/not a valid proposal/);
    expect(() => parseProposal({ ...base, operations: [{ id: GET, fields: [{ path: 'Remark' }] }] })).toThrow(/path/);
    expect(() =>
      parseProposal({ ...base, operations: [{ id: GET, fields: [{ path: 'output.X', category: 'gossip' }] }] }),
    ).toThrow();
  });

  it('a proposal alone never changes the IR; the low-confidence field stays personal', () => {
    const { dir, ir } = workspace();
    propose(dir, ir, [{ path: 'output.Remark', category: 'text', sensitivity: 'internal' }]);
    const remark = field(readIr(dir), 'output.Remark');
    expect(remark.sensitivitySource).toBe('inferred');
    expect(effectiveSensitivity(remark)).toBe('personal');
  });

  it('a human confirmation sets sensitivitySource confirmed and is audited as "agent proposed X, human set Y"', () => {
    const { dir, ir, book } = workspace();
    propose(dir, ir, [{ path: 'output.Remark', category: 'text', sensitivity: 'personal', rationale: 'free text' }]);
    const r = confirmField(
      dir,
      { operation: GET, path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'bob' },
      { book },
    );
    expect(r.message).toBe('agent proposed text/personal, bob set text/internal (was text/personal, inferred 0.5)');
    const remark = field(readIr(dir), 'output.Remark');
    expect(remark).toMatchObject({
      category: 'text',
      sensitivity: 'internal',
      sensitivitySource: 'confirmed',
      confidence: 1,
    });
    expect(effectiveSensitivity(remark)).toBe('internal');
    const ev = book.find((e) => e.data?.type === 'field-semantics-confirmed');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({
      principal: 'bob',
      system: 'contacts',
      data: {
        operation: GET,
        path: 'output.Remark',
        proposed: { category: 'text', sensitivity: 'personal' },
        set: { category: 'text', sensitivity: 'internal' },
        previous: { category: 'text', sensitivity: 'personal', source: 'inferred', confidence: 0.5 },
      },
    });
    expect(book.verify().ok).toBe(true);
    // the type is shared: the list operation sees the confirmed field too
    expect(JSON.parse(readFileSync(join(dir, CONFIRMED_FILE), 'utf8')).fields).toHaveLength(1);
  });

  it('accepting a proposal that lowers the sensitivity is refused; it must be stated explicitly', () => {
    const { dir, ir, book } = workspace();
    propose(dir, ir, [{ path: 'output.Mail', sensitivity: 'public' }]);
    expect(() => confirmField(dir, { operation: GET, path: 'output.Mail', confirmedBy: 'bob' }, { book })).toThrow(
      /less strict than .*personal.*--sensitivity public/,
    );
    expect(existsSync(join(dir, CONFIRMED_FILE))).toBe(false);
    expect(book.find((e) => e.data?.type === 'field-semantics-confirmed')).toHaveLength(0);
    // a stricter proposal can be accepted as is
    propose(dir, ir, [{ path: 'output.Label', category: 'person-name', sensitivity: 'personal' }]);
    expect(confirmField(dir, { operation: GET, path: 'output.Label', confirmedBy: 'bob' }).message).toMatch(
      /agent proposed person-name\/personal, bob set person-name\/personal/,
    );
  });

  it('agents cannot confirm; unknown operations and paths get plain-English errors', () => {
    const { dir } = workspace();
    expect(() =>
      confirmField(dir, { operation: GET, path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'kiro' }),
    ).toThrow(/is an agent/);
    expect(() =>
      confirmField(dir, { operation: 'nope', path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'bob' }),
    ).toThrow(/No operation "nope"/);
    expect(() =>
      confirmField(dir, { operation: GET, path: 'output.Nope', sensitivity: 'internal', confirmedBy: 'bob' }),
    ).toThrow(/No field "output.Nope".*output.Mail/);
    expect(() => confirmField(dir, { operation: GET, path: 'output.Remark', confirmedBy: 'bob' })).toThrow(
      /no proposal for this field/,
    );
  });

  it('field confirmations survive a regenerate, keep operation confirmations valid, and go stale when the field changes', () => {
    const { dir, root, file, book } = workspace();
    confirmOperation(dir, { id: GET, classification: 'read', confirmedBy: 'carol' });
    confirmField(dir, { operation: GET, path: 'output.Remark', sensitivity: 'internal', confirmedBy: 'carol' });
    const again = generate(file, { cwd: root, outDir: join(root, 'generated'), systemId: 'contacts', book });
    expect(field(again.ir, 'output.Remark').sensitivitySource).toBe('confirmed');
    expect(again.ir.operations.find((o) => o.id === GET)!.classificationSource).toBe('confirmed');
    // the field semantics are not part of what an operation *does*
    const op = again.ir.operations.find((o) => o.id === GET)!;
    expect(operationFingerprint(op)).toBe(operationFingerprint(readIr(dir).operations.find((o) => o.id === GET)!));
    // same path, different type => stale => back to inferred
    const changed = structuredClone(again.ir);
    const t = changed.types.Contact!;
    if (t.kind === 'object')
      t.fields = t.fields.map((f) =>
        f.name === 'Remark'
          ? {
              ...f,
              type: { kind: 'integer' },
              sensitivitySource: 'inferred' as const,
              sensitivity: 'internal' as const,
              confidence: 0.5,
            }
          : f,
      );
    const applied = applyConfirmations(changed, JSON.parse(readFileSync(join(dir, CONFIRMED_FILE), 'utf8')));
    expect(field(applied, 'output.Remark').sensitivitySource).toBe('inferred');
    expect(effectiveSensitivity(field(applied, 'output.Remark'))).toBe('personal');
  });
});
