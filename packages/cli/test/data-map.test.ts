import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '@legacy-bridge/generator';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, '../../adapter-odata/test/fixtures/contacts-v2.edmx');
const repo = join(here, '../../..');

function capture(): Io & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

function generated() {
  const root = mkdtempSync(join(tmpdir(), 'bridge-datamap-'));
  cpSync(fixture, join(root, 'contacts.edmx'));
  const r = generate(join(root, 'contacts.edmx'), { cwd: root, outDir: join(root, 'generated'), systemId: 'contacts' });
  return { root, dir: r.dir };
}

describe('bridge data map', () => {
  it('prints a markdown table with one row per tool, categories and the permitting policy ids', async () => {
    const { dir } = generated();
    const io = capture();
    expect(await main(['data', 'map', dir], io)).toBe(0);
    const text = io.lines.join('\n');
    expect(text).toMatch(/\| System \| Tool \|/);
    const rows = io.lines.filter((l) => l.startsWith('| contacts |'));
    expect(rows).toHaveLength(2);
    const get = rows.find((l) => l.includes('`contacts_get_contacts`'))!;
    expect(get).toContain('contact');
    expect(get).toContain('`contacts-readers-read` (Group::"contacts-readers")');
    expect(get).toContain('`contacts-writers-read` (Group::"contacts-writers")');
    // the starter policies do not permit readSensitive: nobody receives personal data in clear text
    expect(get.trim().endsWith('| – |')).toBe(true);
    expect(text).toContain('| Clear values for |');
  });

  it('--json prints parseable JSON and --out writes a file', async () => {
    const { dir, root } = generated();
    const io = capture();
    expect(await main(['data', 'map', dir, '--json'], io)).toBe(0);
    const map = JSON.parse(io.lines.join('\n')) as { rows: Array<{ tool: string; policies: unknown[] }> };
    expect(map.rows.map((r) => r.tool)).toEqual(['contacts_list_contacts', 'contacts_get_contacts']);
    const out = join(root, 'docs', 'data-map.md');
    expect(await main(['data', 'map', dir, '--out', out], capture())).toBe(0);
    expect(readFileSync(out, 'utf8')).toMatch(/^# Data map/);
  });

  it('explains missing folders and unknown options', async () => {
    const io = capture();
    expect(await main(['data', 'map', '/nonexistent/x'], io)).toBe(1);
    expect(io.lines.join('\n')).toMatch(/No ir.json/);
    expect(await main(['data', 'map', '--csv'], io)).toBe(2);
  });

  it('defaults to every committed generated/*/ir.json of the repository', async () => {
    const prev = process.cwd();
    process.chdir(repo);
    try {
      const io = capture();
      expect(await main(['data', 'map', '--json'], io)).toBe(0);
      const map = JSON.parse(io.lines.join('\n')) as { rows: Array<{ system: string }> };
      expect(new Set(map.rows.map((r) => r.system)).size).toBeGreaterThanOrEqual(4);
    } finally {
      process.chdir(prev);
    }
  });
});
