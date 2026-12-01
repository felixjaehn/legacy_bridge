/**
 * Checks shared by the Kiro Power (power/legacy-bridge) and the Kiro Crew app (crew/legacy-bridge-crew) tests:
 * names, versions, SKILL.md front matter, bridge commands named in Markdown and MCP server entries.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** X.Y.Z with an optional pre-release or build suffix (semver 2.0.0). */
export const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export type FrontMatter = Record<string, string | string[] | boolean>;

/**
 * The YAML front matter of a Markdown file: `key: value`, `key: true|false` and `key:` followed by `  - item` lines.
 * Returns undefined when the file does not start with a `---` block.
 */
export function parseFrontMatter(text: string): FrontMatter | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return undefined;
  const out: FrontMatter = {};
  let list: string[] | undefined;
  for (const line of m[1]!.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && list) {
      list.push(unquote(item[1]!));
      continue;
    }
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) return undefined;
    const [, key, raw] = kv as unknown as [string, string, string];
    if (raw === '') {
      list = [];
      out[key] = list;
    } else {
      list = undefined;
      out[key] = raw === 'true' ? true : raw === 'false' ? false : unquote(raw);
    }
  }
  return out;
}

const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Every `skills/<dir>/SKILL.md` below `root`, as [dir name, file path]. */
export function skillFiles(root: string): Array<[string, string]> {
  const dir = join(root, 'skills');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .filter((d) => statSync(join(dir, d)).isDirectory())
    .map((d) => [d, join(dir, d, 'SKILL.md')] as [string, string]);
}

/**
 * Every `bridge <command>` a Markdown text names (`pnpm bridge …`, `bridge …` in code or prose), resolved like
 * `bridge` itself does: the two-word name first ("enrich apply"), then the one-word name. `known` are the registered
 * command names; unknown ones are returned as written (first two words).
 */
export function bridgeCommandsIn(text: string, known: ReadonlySet<string>): { found: string[]; unknown: string[] } {
  const found = new Set<string>();
  const unknown = new Set<string>();
  for (const m of text.matchAll(/(?<![\w@/.-])bridge ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?/g)) {
    const one = m[1]!;
    const two = m[2] ? `${one} ${m[2]}` : undefined;
    if (two && known.has(two)) found.add(two);
    else if (known.has(one)) found.add(one);
    else unknown.add(two ?? one);
  }
  return { found: [...found].sort(), unknown: [...unknown].sort() };
}

export interface McpServerEntry {
  type?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
}

/**
 * Problems of one MCP server entry: stdio type, a command, string args, env values only as `${VAR}` references
 * (optionally followed by a path), and every arg or TSX_TSCONFIG_PATH that names `${LEGACY_BRIDGE_HOME}` must exist
 * in the checkout `repoRoot`.
 */
export function mcpServerProblems(name: string, s: McpServerEntry, repoRoot: string): string[] {
  const problems: string[] = [];
  if (!KEBAB_RE.test(name)) problems.push(`${name}: server name is not kebab-case`);
  if (s.type !== 'stdio') problems.push(`${name}: type must be "stdio"`);
  if (typeof s.command !== 'string' || !s.command) problems.push(`${name}: command missing`);
  if (!Array.isArray(s.args) || !s.args.every((a) => typeof a === 'string'))
    problems.push(`${name}: args must be a list of strings`);
  const env = (s.env ?? {}) as Record<string, unknown>;
  if (typeof env !== 'object' || Array.isArray(env)) problems.push(`${name}: env must be an object`);
  for (const [k, v] of Object.entries(env))
    if (typeof v !== 'string' || !/^\$\{[A-Z][A-Z0-9_]*\}(\/[\w./-]*)?$/.test(v))
      problems.push(`${name}: env ${k} must be a \${VAR} reference, not a literal value`);
  const expand = (v: string) => v.split('${LEGACY_BRIDGE_HOME}').join(repoRoot);
  const pathValues = [
    ...((Array.isArray(s.args) ? s.args : []) as string[]),
    ...(typeof env.TSX_TSCONFIG_PATH === 'string' ? [env.TSX_TSCONFIG_PATH] : []),
  ].filter((v) => v.includes('${LEGACY_BRIDGE_HOME}'));
  for (const v of pathValues) if (!existsSync(expand(v))) problems.push(`${name}: ${v} does not exist in the checkout`);
  return problems;
}

export const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
