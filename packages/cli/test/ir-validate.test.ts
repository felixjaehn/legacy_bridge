import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';

function capture(): Io & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

const dir = mkdtempSync(join(tmpdir(), 'bridge-cli-'));

describe('bridge ir validate', () => {
  it('prints a summary for a valid file', async () => {
    const f = join(dir, 'ok.ir.json');
    writeFileSync(
      f,
      JSON.stringify({
        irVersion: '1',
        system: { id: 'echo', kind: 'echo', name: 'Echo', sourceHash: '0'.repeat(64) },
        operations: [
          {
            id: 'a',
            toolName: 'echo_read',
            title: 'a',
            description: 'a',
            classification: 'read',
            classificationSource: 'confirmed',
            input: [],
            output: { kind: 'boolean' },
          },
          {
            id: 'b',
            toolName: 'echo_write',
            title: 'b',
            description: 'b',
            classification: 'write',
            input: [],
            output: { kind: 'boolean' },
          },
        ],
      }),
    );
    const io = capture();
    expect(await main(['ir', 'validate', f], io)).toBe(0);
    expect(io.lines.join('\n')).toMatch(/2 operations/);
    expect(io.lines.join('\n')).toMatch(/read 1 · write 0 · critical 1/);
  });

  it('prints path-prefixed problems for an invalid file', async () => {
    const f = join(dir, 'bad.ir.json');
    writeFileSync(
      f,
      JSON.stringify({
        irVersion: '1',
        system: { id: 'X', kind: 'odata', name: '', sourceHash: 'nope' },
        operations: [],
      }),
    );
    const io = capture();
    expect(await main(['ir', 'validate', f], io)).toBe(1);
    const text = io.lines.join('\n');
    expect(text).toMatch(/system\.id:/);
    expect(text).toMatch(/system\.sourceHash: sourceHash must be a SHA-256 hex digest/);
  });
});
