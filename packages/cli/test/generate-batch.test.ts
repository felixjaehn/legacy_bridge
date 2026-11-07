/**
 * `bridge generate` for a copybook with batch input on the first run: the flags become paths relative to the
 * generated directory in bridge.config.json, and wrong combinations are explained in plain English.
 */
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '../../..');

let root: string;
let prevHome: string | undefined;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bridge-generate-batch-'));
  cpSync(join(repo, 'legacy/customer.cpy'), join(root, 'customer.cpy'));
  cpSync(join(repo, 'packages/adapter-copybook/test/fixtures/customer-change.cpy'), join(root, 'customer-change.cpy'));
  prevHome = process.env.BRIDGE_HOME;
  process.env.BRIDGE_HOME = join(root, '.bridge');
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.BRIDGE_HOME;
  else process.env.BRIDGE_HOME = prevHome;
});

function capture(): Io & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

const base = () => [
  'generate',
  join(root, 'customer.cpy'),
  '--system',
  'customer-master',
  '--out',
  join(root, 'generated'),
];

describe('bridge generate --batch-input', () => {
  it('writes the batch-input settings relative to the generated directory and lists the append tool', async () => {
    const io = capture();
    const code = await main(
      [
        ...base(),
        '--data-file',
        join(root, 'data/CUSTMAST.DAT'),
        '--encoding',
        'ascii',
        '--batch-input',
        join(root, 'customer-change.cpy'),
        '--batch-file',
        join(root, 'data/CUSTCHG.DAT'),
        '--approval-field',
        'APPROVAL-REF',
        '--correlation-field',
        'CORRELATION-ID',
      ],
      io,
    );
    expect(code, io.lines.join('\n')).toBe(0);
    const cfg = JSON.parse(readFileSync(join(root, 'generated/customer-master/bridge.config.json'), 'utf8'));
    expect(cfg.adapter).toEqual({
      dataFile: '../../data/CUSTMAST.DAT',
      encoding: 'ascii',
      batchInput: {
        copybook: '../../customer-change.cpy',
        file: '../../data/CUSTCHG.DAT',
        stamp: { approvalId: 'APPROVAL-REF', correlationId: 'CORRELATION-ID' },
      },
    });
    // The stamp fields are not part of the tool input: the agent cannot fill in an approval reference.
    const ir = JSON.parse(readFileSync(join(root, 'generated/customer-master/ir.json'), 'utf8'));
    expect(Object.keys(ir.types)).toContain('CustomerChange');
    expect(ir.types.CustomerChange.fields.map((f: { name: string }) => f.name)).not.toContain('approvalRef');
    expect(io.lines.join('\n')).toMatch(/critical\s+customer_master_append_customer_changes \[unknown\]\s+\(dry run\)/);
    // The second run needs no flags: the human-owned config carries the settings.
    const again = capture();
    expect(await main(base(), again)).toBe(0);
    expect(again.lines.join('\n')).toMatch(/customer_master_append_customer_changes/);
  });

  it('needs --batch-input and --batch-file together', async () => {
    const io = capture();
    expect(await main([...base(), '--batch-input', join(root, 'customer-change.cpy')], io)).toBe(2);
    expect(io.lines.join('\n')).toMatch(/Pass --batch-input <change copybook> and --batch-file <batch-input file>/);
  });

  it('explains a missing change copybook before writing anything', async () => {
    const io = capture();
    const code = await main(
      [...base(), '--batch-input', join(root, 'nope.cpy'), '--batch-file', join(root, 'CHG.DAT')],
      io,
    );
    expect(code).toBe(1);
    expect(io.lines.join('\n')).toMatch(/nope\.cpy, which does not exist/);
  });

  it('needs --batch-input for the stamp fields', async () => {
    const io = capture();
    expect(await main([...base(), '--approval-field', 'APPROVAL-REF'], io)).toBe(2);
    expect(io.lines.join('\n')).toMatch(/pass --batch-input too/);
  });

  it('refuses copybook flags for other formats', async () => {
    const io = capture();
    const code = await main(['generate', join(repo, 'legacy/parcel-tracking.wsdl'), '--data-file', 'x.dat'], io);
    expect(code).toBe(2);
    expect(io.lines.join('\n')).toMatch(/only apply to COBOL copybooks, not soap/);
  });

  it('warns when an existing bridge.config.json overrides flags, and --dry previews the config generate uses', async () => {
    const batch = ['--batch-input', join(root, 'customer-change.cpy'), '--batch-file', join(root, 'data/CUSTCHG.DAT')];
    const first = capture();
    expect(await main([...base(), '--encoding', 'ascii', ...batch], first), first.lines.join('\n')).toBe(0);
    const cfgFile = join(root, 'generated/customer-master/bridge.config.json');
    const before = readFileSync(cfgFile, 'utf8');

    // Different flags on a later run: the human-owned config wins, and the CLI says so per setting.
    const later = capture();
    const flags = [
      '--data-file',
      join(root, 'data/OTHER.DAT'),
      '--encoding',
      'ebcdic',
      '--batch-input',
      join(root, 'customer-change.cpy'),
      '--batch-file',
      join(root, 'data/OTHER-CHG.DAT'),
    ];
    expect(await main([...base(), ...flags], later), later.lines.join('\n')).toBe(0);
    const out = later.lines.join('\n');
    expect(out).toMatch(/⚠ .*bridge\.config\.json.* human-owned/);
    for (const key of ['dataFile', 'encoding', 'batchInput']) expect(out).toMatch(new RegExp(`adapter\\.${key}`));
    expect(readFileSync(cfgFile, 'utf8')).toBe(before);

    // Same values as the config: no warning.
    const same = capture();
    expect(await main([...base(), '--encoding', 'ascii', ...batch], same)).toBe(0);
    expect(same.lines.join('\n')).not.toMatch(/human-owned, so these flags/);

    // --dry without batch flags still shows the append tool, because generate would use the config.
    const dry = capture();
    expect(await main([...base(), '--dry', '--encoding', 'ebcdic'], dry), dry.lines.join('\n')).toBe(0);
    expect(dry.lines.join('\n')).toMatch(/customer_master_append_customer_changes/);
    expect(dry.lines.join('\n')).toMatch(/⚠ .*adapter\.encoding/);
  });
});
