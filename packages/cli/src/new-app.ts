/**
 * `bridge new app`: creates apps/<name>/ from an app spec (app.json) and keeps the template-owned files of an app
 * reproducible. The render functions live in app-template.ts; this file reads the spec, writes files and runs the
 * command.
 *
 *   bridge new app <name> [--spec <app.json>] [--profile read-only|read-write] [--root <repo root>]
 *   bridge new app --check <name> [--root <repo root>]     template-owned files unchanged? (exit 0 / 1)
 *   bridge new app --update <name> [--root <repo root>]    re-render template-owned files, add missing starters
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME_RE, loadAppSpec, parseAppSpec, type AppSpec } from '@legacy-bridge/runtime';
import { TEMPLATE_FILES, renderStarterFiles, renderTemplateFiles } from './app-template.ts';
import { register, type Io } from './registry.ts';

/** The example spec of the spec template (KIRO-02); the starter of an app created without --spec. */
export const APP_TEMPLATE_SPEC = fileURLToPath(new URL('../../../.kiro/specs/app-template/app.json', import.meta.url));
/** Where the example spec sits relative to a repository root (its relative paths are meant from there). */
const TEMPLATE_SPEC_DIR = join('.kiro', 'specs', 'app-template');

export type AppProfile = 'read-only' | 'read-write';

export interface NewAppOptions {
  /** App spec to start from (default: the example of the spec template). */
  spec?: string;
  /** Overrides app.profile. read-only leaves out the spec's propose and apply tools. */
  profile?: AppProfile;
}

export interface NewAppResult {
  dir: string;
  /** Written files, relative to the app folder. */
  written: string[];
  /** Tools left out because of the read-only profile. */
  dropped: string[];
}

function assertName(name: string): void {
  if (!APP_NAME_RE.test(name))
    throw new Error(
      `"${name}" is not a valid app name. Use 3 to 40 lower-case letters, digits and dashes, starting with a letter (e.g. stock-desk).`,
    );
}

const toPosix = (p: string) => p.split(sep).join('/');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const snake = (s: string) => s.replace(/-/g, '_');
const titleOf = (name: string) => {
  const words = name.replace(/-/g, ' ');
  return `${words[0]!.toUpperCase()}${words.slice(1)}${/\bapp$/.test(words) ? '' : ' app'}`;
};

/** A path of the spec, rewritten so it means the same file from the app folder. */
function rebase(p: unknown, fromDir: string, appDir: string): unknown {
  if (typeof p !== 'string' || isAbsolute(p) || p.includes('://')) return p;
  return toPosix(relative(appDir, resolve(fromDir, p))) || '.';
}

export interface PreparedSpec {
  /** The JSON written to apps/<name>/app.json. */
  raw: Record<string, unknown>;
  spec: AppSpec;
  dropped: string[];
}

/**
 * Turns a source spec into the app.json of apps/<name>/: paths rebased from `fromDir` to `appDir`, the profile
 * applied, and for the starter (no --spec) the example's id, title and tool names replaced. Pure apart from no I/O.
 */
export function prepareSpec(
  source: unknown,
  o: { name: string; fromDir: string; appDir: string; profile?: AppProfile; starter?: boolean; file?: string },
): PreparedSpec {
  const file = o.file ?? 'the spec';
  if (!isRecord(source) || !isRecord(source.app))
    throw new Error(`${file} is not an app spec (no "app" object). Start from .kiro/specs/app-template/app.json.`);
  const raw = structuredClone(source);
  const app = raw.app as Record<string, unknown>;
  if (o.starter) {
    const from = typeof app.id === 'string' ? `${snake(app.id)}_` : undefined;
    const rename = (n: unknown) =>
      typeof n === 'string' && from && n.startsWith(from) ? `${snake(o.name)}_${n.slice(from.length)}` : n;
    const title = titleOf(o.name);
    raw.app = {
      ...app,
      id: o.name,
      version: '0.1.0',
      title,
      description: `${title}, started from the example spec of .kiro/specs/app-template/app.json. Describe what it does and replace the example targets and tools with your own.`,
    };
    raw.policies = [`policies/${o.name}.cedar`];
    if (Array.isArray(raw.tools))
      raw.tools = raw.tools.map((t) => {
        if (!isRecord(t)) return t;
        const out: Record<string, unknown> = { ...t, name: rename(t.name) };
        if (isRecord(t.action) && t.action.next !== undefined)
          out.action = { ...t.action, next: rename(t.action.next) };
        return out;
      });
  } else if (app.id !== o.name) {
    throw new Error(
      `${file} describes the app "${String(app.id)}", but you asked for "${o.name}". Run \`bridge new app ${String(app.id)} --spec ...\` or change app.id in the spec.`,
    );
  }
  const dropped: string[] = [];
  if (o.profile) {
    (raw.app as Record<string, unknown>).profile = o.profile;
    if (o.profile === 'read-only' && Array.isArray(raw.tools))
      raw.tools = raw.tools.filter((t) => {
        const write = isRecord(t) && (t.kind === 'propose' || t.kind === 'apply');
        if (write) dropped.push(String(t.name));
        return !write;
      });
  }
  if (raw.$schema !== undefined) raw.$schema = rebase(raw.$schema, o.fromDir, o.appDir);
  if (isRecord(raw.targets))
    for (const t of Object.values(raw.targets))
      if (isRecord(t))
        for (const key of ['dir', 'adapterBaseDir'])
          if (t[key] !== undefined) t[key] = rebase(t[key], o.fromDir, o.appDir);
  if (!Array.isArray(raw.policies) || !raw.policies.length) raw.policies = [`policies/${o.name}.cedar`];
  const spec = parseAppSpec(raw, file);
  for (const p of spec.policies) {
    const n = posix.normalize(p);
    if (isAbsolute(p) || n.startsWith('../') || n === '..')
      throw new Error(
        `${file} names the policy file "${p}" outside the app folder. Use a path such as policies/x.cedar.`,
      );
  }
  return { raw, spec, dropped };
}

/** IR system id per target (read from the generated ir.json when it exists), for the policy examples. */
function targetSystems(spec: AppSpec, appDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, t] of Object.entries(spec.targets)) {
    try {
      const ir = JSON.parse(readFileSync(join(resolve(appDir, t.dir), 'ir.json'), 'utf8')) as {
        system?: { id?: unknown };
      };
      if (typeof ir.system?.id === 'string') out[id] = ir.system.id;
    } catch {
      // Not generated yet: the policy examples use the target id.
    }
  }
  return out;
}

function writeAll(dir: string, files: Record<string, string>, onlyMissing: boolean): string[] {
  const written: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const file = join(dir, rel);
    if (onlyMissing && existsSync(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, onlyMissing ? { flag: 'wx' } : {});
    written.push(rel);
  }
  return written;
}

const appDirOf = (root: string, name: string) => join(resolve(root), 'apps', name);

/** Creates apps/<name>/ under `root` from a spec. Throws a plain-English error and writes nothing on refusal. */
export function scaffoldApp(root: string, name: string, o: NewAppOptions = {}): NewAppResult {
  assertName(name);
  const dir = appDirOf(root, name);
  if (existsSync(dir)) throw new Error(`apps/${name} already exists. Pick another name or edit the existing app.`);
  let source: unknown;
  let fromDir: string;
  let file: string;
  if (o.spec) {
    file = resolve(o.spec);
    if (!existsSync(file)) throw new Error(`No app spec at ${file}. Check the path given to --spec.`);
    try {
      source = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`${file} is not valid JSON (${(e as Error).message}). Fix the syntax and try again.`, {
        cause: e,
      });
    }
    fromDir = dirname(file);
  } else {
    file = APP_TEMPLATE_SPEC;
    source = JSON.parse(readFileSync(file, 'utf8'));
    fromDir = join(resolve(root), TEMPLATE_SPEC_DIR);
  }
  const prepared = prepareSpec(source, {
    name,
    fromDir,
    appDir: dir,
    starter: !o.spec,
    file,
    ...(o.profile ? { profile: o.profile } : {}),
  });
  const files = {
    ...renderStarterFiles(prepared.raw, { targetSystems: targetSystems(prepared.spec, dir) }),
    ...renderTemplateFiles(prepared.spec),
  };
  const written = writeAll(dir, files, true);
  return { dir, written, dropped: prepared.dropped };
}

/** Writes apps/<name>/ under `root` and returns the written relative paths. Throws a plain-English error. */
export function newApp(root: string, name: string, o: NewAppOptions = {}): string[] {
  return scaffoldApp(root, name, o).written;
}

function loadExisting(root: string, name: string): { dir: string; raw: unknown; spec: AppSpec } {
  assertName(name);
  const dir = appDirOf(root, name);
  if (!existsSync(dir)) throw new Error(`apps/${name} does not exist. Create it with \`bridge new app ${name}\`.`);
  const { file, spec } = loadAppSpec(join(dir, 'app.json'));
  if (spec.app.id !== name)
    throw new Error(`${file} describes the app "${spec.app.id}", but its folder is apps/${name}. Make them match.`);
  return { dir, raw: JSON.parse(readFileSync(file, 'utf8')), spec };
}

export interface CheckResult {
  dir: string;
  /** Template-owned files that differ from what the template renders (or are missing). */
  differing: string[];
}

/** Re-renders the template-owned files of apps/<name>/ in memory and lists those that differ on disk. */
export function checkApp(root: string, name: string): CheckResult {
  const { dir, spec } = loadExisting(root, name);
  const differing = Object.entries(renderTemplateFiles(spec))
    .filter(([rel, content]) => {
      const file = join(dir, rel);
      return !existsSync(file) || readFileSync(file, 'utf8') !== content;
    })
    .map(([rel]) => rel);
  return { dir, differing };
}

/** Re-writes the template-owned files of apps/<name>/ and adds starter files that are missing. */
export function updateApp(root: string, name: string): { dir: string; written: string[]; added: string[] } {
  const { dir, raw, spec } = loadExisting(root, name);
  const added = writeAll(dir, renderStarterFiles(raw, { targetSystems: targetSystems(spec, dir) }), true);
  const written = writeAll(dir, renderTemplateFiles(spec), false);
  return { dir, written, added };
}

const USAGE = [
  'Usage: bridge new app <name> [--spec <app.json>] [--profile read-only|read-write] [--root <repo root>]',
  '       bridge new app --check <name> [--root <repo root>]',
  '       bridge new app --update <name> [--root <repo root>]',
  '',
  'Creates apps/<name>/ from an app spec. Without --spec the example of .kiro/specs/app-template/app.json is the',
  "starter; with --spec the spec's app.id must equal <name>. --profile read-only writes that profile into app.json",
  'and leaves out propose and apply tools. Starter files (app.json, policies, src/rules.ts, package.json, README.md,',
  `test/app.test.ts) are yours; template-owned files (${TEMPLATE_FILES.join(', ')}) are re-rendered from app.json:`,
  '--check compares them, --update re-writes them and adds missing starter files.',
  '',
  'Exit codes: 0 done (--check: template-owned files match), 1 refused or files differ, 2 usage error.',
];

const VALUE_FLAGS = new Set(['--spec', '--profile', '--root']);
const SWITCHES = new Set(['--check', '--update', '--help']);

function parseArgs(args: string[]): { name?: string; flags: Record<string, string | true> } | string {
  const flags: Record<string, string | true> = {};
  let name: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (VALUE_FLAGS.has(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) return `${a} needs a value.`;
      flags[a] = v;
      i++;
    } else if (SWITCHES.has(a)) flags[a] = true;
    else if (a.startsWith('--')) return `Unknown option ${a}.`;
    else if (name === undefined) name = a;
    else return `Only one app name is allowed (got "${name}" and "${a}").`;
  }
  return { ...(name !== undefined ? { name } : {}), flags };
}

export function runNewApp(args: string[], io: Io): number {
  const parsed = parseArgs(args);
  const usage = (problem?: string) => {
    if (problem) io.err(`✖ ${problem}`);
    for (const l of USAGE) io.err(l);
    return 2;
  };
  if (typeof parsed === 'string') return usage(parsed);
  const { name, flags } = parsed;
  if (flags['--help']) {
    for (const l of USAGE) io.out(l);
    return 0;
  }
  if (!name) return usage();
  const profile = flags['--profile'];
  if (profile !== undefined && profile !== 'read-only' && profile !== 'read-write')
    return usage(`--profile must be read-only or read-write (got "${String(profile)}").`);
  const mode = flags['--check'] ? 'check' : flags['--update'] ? 'update' : 'new';
  if (flags['--check'] && flags['--update']) return usage('Use either --check or --update, not both.');
  if (mode !== 'new' && (flags['--spec'] || profile))
    return usage(`--spec and --profile only apply when an app is created; --${mode} reads apps/${name}/app.json.`);
  const root = typeof flags['--root'] === 'string' ? flags['--root'] : process.cwd();
  try {
    if (mode === 'check') {
      const r = checkApp(root, name);
      if (!r.differing.length) {
        io.out(`✔ apps/${name}: template-owned files match app.json (${TEMPLATE_FILES.join(', ')})`);
        return 0;
      }
      io.err(`✖ apps/${name}: ${r.differing.length} template-owned file(s) differ from what the template renders:`);
      for (const f of r.differing)
        io.err(
          `  - ${f}: move your change into app.json or src/rules.ts, then run \`bridge new app --update ${name}\` to re-render it`,
        );
      return 1;
    }
    if (mode === 'update') {
      const r = updateApp(root, name);
      io.out(`✔ apps/${name}: re-rendered ${r.written.join(', ')}`);
      if (r.added.length) io.out(`  added missing starter files: ${r.added.join(', ')}`);
      return 0;
    }
    const r = scaffoldApp(root, name, {
      ...(typeof flags['--spec'] === 'string' ? { spec: flags['--spec'] } : {}),
      ...(profile ? { profile } : {}),
    });
    io.out(`✔ apps/${name}: ${r.written.join(', ')}`);
    if (r.dropped.length) io.out(`  read-only profile: left out the write tools ${r.dropped.join(', ')}`);
    io.out(
      'Next: run `pnpm install` to link the workspace packages, add permits to the policy file and implement src/rules.ts.',
    );
    return 0;
  } catch (e) {
    io.err(`✖ ${(e as Error).message}`);
    return 1;
  }
}

register(
  'new app',
  'Create apps/<name>/ from an app spec; --check / --update keep template-owned files reproducible',
  runNewApp,
);
