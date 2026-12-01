/**
 * How much code an app needs (requirement DOC-07): counts the lines of every app in apps/ by kind and compares them
 * with the template packages. A line is a newline character, exactly what `wc -l` counts.
 *
 *   node --import tsx scripts/app-size.ts          Markdown table (the one in README.md "How much code an app needs")
 *   node --import tsx scripts/app-size.ts --json   the same numbers as JSON
 *
 * Kinds per app:
 * - configuration: `app.json` and `policies/*.cedar` (hand-written, declarative)
 * - rules: `src/rules.ts` (hand-written domain logic)
 * - other hand-written src: every other `src/` file except the template-rendered ones, e.g. pure helpers and the
 *   demo wiring `src/demo.ts`
 * - template-rendered: `src/index.ts`, `src/main.ts`, `test/package.test.ts` (rendered by `bridge new app`)
 * - generated targets: the `generated/<id>/` folders named in `app.json` "targets", without the human-owned files
 *   (`bridge.config.json`, `policies/`, `enrichment.confirmed.json`, local RFC transports)
 * Tests (`test/`), `node_modules`, `package.json` and READMEs are not counted.
 *
 * Template packages: `packages/<name>/src/**` (.ts, .tsx) and `packages/<name>/policies/**` (.cedar, .cedarschema),
 * without tests, end-to-end specs, assets and node_modules.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Files `bridge new app` renders and `bridge new app --check` compares (packages/cli/src/app-template.ts). */
export const TEMPLATE_RENDERED = ['src/index.ts', 'src/main.ts', 'test/package.test.ts'] as const;

export interface FileLines {
  file: string;
  lines: number;
}

export interface AppSize {
  app: string;
  appJson: number;
  policies: FileLines[];
  rules: number;
  /** Hand-written `src/` files other than rules.ts and the rendered ones. */
  otherSrc: FileLines[];
  rendered: FileLines[];
  generated: Array<{ target: string; dir: string; lines: number }>;
  /** app.json + policies + rules + other src. */
  handWritten: number;
}

export interface SizeReport {
  apps: AppSize[];
  template: { files: number; lines: number; packages: Array<{ name: string; files: number; lines: number }> };
}

/** Lines as `wc -l` counts them: the number of newline characters. */
export function countLines(text: string): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

const linesOf = (file: string) => countLines(readFileSync(file, 'utf8'));
const sum = (xs: Array<{ lines: number }>) => xs.reduce((a, x) => a + x.lines, 0);

/** Every file below `dir` (sorted, relative to `dir`), skipping node_modules. */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const go = (d: string) => {
    for (const e of readdirSync(d).sort()) {
      if (e === 'node_modules' || e === '.DS_Store') continue;
      const full = join(d, e);
      if (statSync(full).isDirectory()) go(full);
      else out.push(relative(dir, full));
    }
  };
  go(dir);
  return out;
}

/** Human-owned files of a generated folder: `bridge generate` never overwrites them. */
export function isHumanOwned(relPath: string): boolean {
  const p = relPath.split('\\').join('/');
  return (
    p === 'bridge.config.json' ||
    p.startsWith('policies/') ||
    p === 'enrichment.confirmed.json' ||
    /^local-rfc\./.test(basename(p))
  );
}

export function measureApp(root: string, name: string): AppSize {
  const dir = join(root, 'apps', name);
  const specFile = join(dir, 'app.json');
  if (!existsSync(specFile)) throw new Error(`apps/${name} has no app.json. Run bridge new app ${name} first.`);
  const spec = JSON.parse(readFileSync(specFile, 'utf8')) as { targets?: Record<string, { dir?: string }> };
  const rel = (f: string) => relative(root, f).split('\\').join('/');

  const policies = walk(join(dir, 'policies'))
    .filter((f) => f.endsWith('.cedar'))
    .map((f) => ({ file: rel(join(dir, 'policies', f)), lines: linesOf(join(dir, 'policies', f)) }));
  const src = walk(join(dir, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
  const rendered = TEMPLATE_RENDERED.filter((f) => existsSync(join(dir, f))).map((f) => ({
    file: rel(join(dir, f)),
    lines: linesOf(join(dir, f)),
  }));
  const isRendered = (f: string) => (TEMPLATE_RENDERED as readonly string[]).includes(`src/${f}`);
  const rulesFile = join(dir, 'src', 'rules.ts');
  const rules = existsSync(rulesFile) ? linesOf(rulesFile) : 0;
  const otherSrc = src
    .filter((f) => f !== 'rules.ts' && !isRendered(f))
    .map((f) => ({ file: rel(join(dir, 'src', f)), lines: linesOf(join(dir, 'src', f)) }));
  const generated = Object.entries(spec.targets ?? {}).map(([target, t]) => {
    const gdir = resolve(dir, t.dir ?? join('..', '..', 'generated', target));
    const files = walk(gdir).filter((f) => !isHumanOwned(f));
    return { target, dir: rel(gdir), lines: files.reduce((a, f) => a + linesOf(join(gdir, f)), 0) };
  });
  const appJson = linesOf(specFile);
  return {
    app: name,
    appJson,
    policies,
    rules,
    otherSrc,
    rendered,
    generated,
    handWritten: appJson + sum(policies) + rules + sum(otherSrc),
  };
}

export function measureTemplate(root: string): SizeReport['template'] {
  const packages = readdirSync(join(root, 'packages'))
    .sort()
    .filter((p) => statSync(join(root, 'packages', p)).isDirectory())
    .map((name) => {
      const base = join(root, 'packages', name);
      const files = [
        ...walk(join(base, 'src'))
          .filter((f) => /\.(ts|tsx)$/.test(f))
          .map((f) => join(base, 'src', f)),
        ...walk(join(base, 'policies'))
          .filter((f) => /\.(cedar|cedarschema)$/.test(f))
          .map((f) => join(base, 'policies', f)),
      ];
      return { name, files: files.length, lines: files.reduce((a, f) => a + linesOf(f), 0) };
    })
    .filter((p) => p.files > 0);
  return { files: packages.reduce((a, p) => a + p.files, 0), lines: sum(packages), packages };
}

export function measure(root: string): SizeReport {
  const apps = readdirSync(join(root, 'apps'))
    .sort()
    .filter((a) => existsSync(join(root, 'apps', a, 'app.json')));
  return { apps: apps.map((a) => measureApp(root, a)), template: measureTemplate(root) };
}

const short = (file: string) => basename(file).replace(/\.(ts|tsx|cedar)$/, '');

/** The Markdown table of README.md "How much code an app needs". */
export function renderMarkdown(r: SizeReport): string {
  const rows = r.apps.map((a) => {
    const other = a.otherSrc.length
      ? `${sum(a.otherSrc)} (${a.otherSrc.map((f) => `${short(f.file)} ${f.lines}`).join(', ')})`
      : '0';
    const gen = a.generated.map((g) => `${g.lines} (${basename(g.dir)})`).join(' + ');
    return `| \`apps/${a.app}\` | ${a.appJson} | ${sum(a.policies)} | ${a.rules} | ${other} | **${a.handWritten}** | ${sum(a.rendered)} | ${gen} |`;
  });
  return [
    '| App | `app.json` | Policies | `src/rules.ts` | Other hand-written `src/` | Hand-written total | Template-rendered | Generated targets |',
    '| --- | --: | --: | --: | --- | --: | --: | --- |',
    ...rows,
    '',
    `Template packages (\`packages/*/src\` and \`packages/*/policies\`, without tests): **${r.template.lines}** lines in ${r.template.files} files across ${r.template.packages.length} packages.`,
  ].join('\n');
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const report = measure(root);
  console.log(process.argv.includes('--json') ? JSON.stringify(report, null, 2) : renderMarkdown(report));
}
