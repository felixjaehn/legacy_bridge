/**
 * scripts/app-size.ts (DOC-07): line counts per app by kind, equal to `wc -l`, every src file in exactly one kind,
 * and the table in README.md "How much code an app needs" is the script's current output.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_FILES } from '../../packages/cli/src/app-template.ts';
import { TEMPLATE_RENDERED, countLines, isHumanOwned, measure, renderMarkdown } from '../app-size.ts';
import { repoRoot } from '../guard-lib.ts';

const root = repoRoot();
const report = measure(root);

/** `wc -l` of one file (the number before the name). */
const wc = (file: string) =>
  Number(execFileSync('wc', ['-l', file], { cwd: root, encoding: 'utf8' }).trim().split(/\s+/)[0]);

/** Table rows as trimmed cells, so prettier's column padding does not matter. */
const cells = (md: string) =>
  md
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
    .map((l) =>
      l
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim()),
    );

describe('scripts/app-size.ts', () => {
  it('counts lines like wc -l', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(0);
    expect(countLines('a\n')).toBe(1);
    expect(countLines('a\nb\n\n')).toBe(3);
    expect(report.apps.find((a) => a.app === 'procurement')!.appJson).toBe(wc('apps/procurement/app.json'));
    expect(report.apps.find((a) => a.app === 'payroll')!.rules).toBe(wc('apps/payroll/src/rules.ts'));
  });

  it('measures both example apps; every src file is rules, other hand-written or template-rendered', () => {
    expect(report.apps.map((a) => a.app)).toEqual(['payroll', 'procurement']);
    expect([...TEMPLATE_RENDERED]).toEqual([...TEMPLATE_FILES]);
    for (const a of report.apps) {
      const src = readdirSync(join(root, 'apps', a.app, 'src')).filter((f) => f.endsWith('.ts'));
      const kinds = [
        'rules.ts',
        ...a.otherSrc.map((f) => f.file.split('/').pop()!),
        ...a.rendered.filter((f) => f.file.includes('/src/')).map((f) => f.file.split('/').pop()!),
      ];
      expect(kinds.sort()).toEqual(src.sort());
      const policies = a.policies.reduce((s, p) => s + p.lines, 0);
      const other = a.otherSrc.reduce((s, p) => s + p.lines, 0);
      expect(a.handWritten).toBe(a.appJson + policies + a.rules + other);
      expect(a.generated.length).toBe(2);
      expect(a.handWritten).toBeLessThan(report.template.lines / 10);
    }
  });

  it('leaves the human-owned files of a generated folder out', () => {
    expect(isHumanOwned('bridge.config.json')).toBe(true);
    expect(isHumanOwned('policies/inforecord.cedar')).toBe(true);
    expect(isHumanOwned('enrichment.confirmed.json')).toBe(true);
    expect(isHumanOwned('local-rfc.ts')).toBe(true);
    expect(isHumanOwned('ir.json')).toBe(false);
    expect(isHumanOwned('tests/contract.test.ts')).toBe(false);
    const inforecord = report.apps
      .find((a) => a.app === 'procurement')!
      .generated.find((g) => g.target === 'inforecord')!;
    const all = ['README.md', 'ir.json', 'mcp.json', 'tests/contract.test.ts'].reduce(
      (s, f) => s + wc(`generated/inforecord/${f}`),
      0,
    );
    expect(inforecord.lines).toBe(all);
  });

  it('README.md shows the current output between the app-size markers', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const m = /<!-- app-size:start -->([\s\S]*?)<!-- app-size:end -->/.exec(readme);
    expect(m, 'README.md needs <!-- app-size:start --> and <!-- app-size:end -->').not.toBeNull();
    const shown = m![1]!;
    const fresh = renderMarkdown(report);
    expect(cells(shown)).toEqual(cells(fresh));
    const total = fresh.split('\n').pop()!;
    expect(shown.replace(/\s+/g, ' ')).toContain(total.replace(/\s+/g, ' '));
  });
});
