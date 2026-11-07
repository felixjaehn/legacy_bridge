import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import { beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';

function capture(): Io & { text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

describe('bridge verify / bridge anchor', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'bridge-home-'));
    process.env.BRIDGE_HOME = home;
    const book = AuditLog.open(join(home, 'audit-log'));
    book.append({ kind: 'intent', correlationId: 'c1', tool: 'echo_read_message' });
    book.append({ kind: 'outcome', correlationId: 'c1', result: { status: 'ok' } });
    book.append({ kind: 'intent', correlationId: 'c2', tool: 'echo_read_message' });
    book.append({ kind: 'outcome', correlationId: 'c2', result: { status: 'ok' } });
  });

  it('reports an intact chain', async () => {
    const io = capture();
    expect(await main(['verify'], io)).toBe(0);
    expect(io.text()).toMatch(/intact.*4 entries/);
  });

  it('points to the first modified entry', async () => {
    const file = join(home, 'audit-log', 'chain.jsonl');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"c2"', '"c9"'));
    const io = capture();
    expect(await main(['verify'], io)).toBe(1);
    expect(io.text()).toMatch(/BROKEN at entry 3 \(line 3\)/);
  });

  it('anchors the head and detects a replaced file', async () => {
    expect(await main(['anchor'], capture())).toBe(0);
    const forged = mkdtempSync(join(tmpdir(), 'forged-'));
    const fb = AuditLog.open(forged);
    for (let i = 0; i < 4; i++) fb.append({ kind: 'event', correlationId: `f${i}` });
    writeFileSync(join(home, 'audit-log', 'chain.jsonl'), readFileSync(fb.file));
    const io = capture();
    expect(await main(['verify'], io)).toBe(1);
    expect(io.text()).toMatch(/anchor/);
  });
});
