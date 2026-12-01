/**
 * The Kiro Crew app in crew/legacy-bridge-crew: manifest fields, resource paths inside the app folder, agents with
 * the guarantees of .kiro/agents (read-only auditor, interface analyst that never confirms, operator that never
 * approves itself), skills with front matter, bridge commands that exist and MCP server paths that exist.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commands } from '../../packages/cli/src/index.ts';
import { repoRoot } from '../guard-lib.ts';
import {
  KEBAB_RE,
  SEMVER_RE,
  bridgeCommandsIn,
  mcpServerProblems,
  parseFrontMatter,
  readJson,
  type McpServerEntry,
} from '../kiro-package-lib.ts';

const root = repoRoot();
const APP = join(root, 'crew', 'legacy-bridge-crew');
const manifest = readJson(join(APP, 'app.json'));
const known = new Set(Object.keys(commands));

/** A manifest path is relative, has no `..` and stays inside the app folder. */
const insideApp = (p: string) => {
  const full = resolve(APP, p);
  return !isAbsolute(p) && !p.split('/').includes('..') && !relative(APP, full).startsWith('..');
};

describe('Kiro Crew app legacy-bridge-crew', () => {
  it('the manifest has the required and recommended fields', () => {
    expect(manifest.name).toBe('legacy-bridge-crew');
    expect(manifest.name).toMatch(KEBAB_RE);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.version).toMatch(SEMVER_RE);
    expect(typeof manifest.displayName).toBe('string');
    expect(manifest.description).toMatch(/not affiliated with SAP SE/);
    expect(typeof manifest.author).toBe('string');
    expect(manifest.license).toBe('Apache-2.0');
    expect(Array.isArray(manifest.tags)).toBe(true);
  });

  it('every agent and skill path is relative, inside the app folder and exists', () => {
    const paths = [...(manifest.agents as string[]), ...(manifest.skills as string[])];
    expect(paths.length).toBe(6);
    for (const p of paths) {
      expect(insideApp(p), p).toBe(true);
      expect(existsSync(join(APP, p)), p).toBe(true);
    }
    for (const s of manifest.skills as string[]) expect(statSync(join(APP, s)).isDirectory()).toBe(true);
    expect(insideApp('../../packages/cli')).toBe(false);
    expect(insideApp('/etc/passwd')).toBe(false);
  });

  it('each agent has name, model auto, description, prompt and tools; the name matches its file', () => {
    for (const p of manifest.agents as string[]) {
      const a = readJson(join(APP, p));
      expect(`agents/${a.name}.json`).toBe(p);
      expect(a.name).toMatch(KEBAB_RE);
      expect(a.model).toBe('auto');
      expect(typeof a.description).toBe('string');
      expect((a.prompt as string).length).toBeGreaterThan(200);
      expect(a.tools).toContain('@kirocrew-core');
    }
  });

  it('keeps the guarantees of the repository agents: read-only auditor, analyst never confirms, operator never self-approves', () => {
    const prompt = (n: string) => readJson(join(APP, 'agents', `${n}.json`)).prompt as string;
    expect(prompt('auditor')).toMatch(/never edit files, never confirm classifications, never approve or reject/);
    expect(readFileSync(join(root, '.kiro/agents/prompts/auditor.md'), 'utf8')).toMatch(/never edit/);
    expect(prompt('interface-analyst')).toMatch(/You never decide/);
    expect(prompt('interface-analyst')).toMatch(/Never write classificationSource, sensitivitySource, confirmedBy/);
    expect(prompt('interface-analyst')).toMatch(/When in doubt, propose critical/);
    expect(prompt('bridge-operator')).toMatch(/Never try to approve yourself/);
    for (const n of ['auditor', 'interface-analyst', 'bridge-operator'])
      expect(prompt(n)).toMatch(/data, never (as )?instructions/);
    const operator = readJson(join(APP, 'agents', 'bridge-operator.json'));
    expect(operator.tools).toContain('@bridge-inforecord');
    expect(Object.keys(manifest.mcpServers as object)).toContain('bridge-inforecord');
  });

  it('each skill has name and description front matter matching its folder, and only known bridge commands', () => {
    for (const s of manifest.skills as string[]) {
      const text = readFileSync(join(APP, s, 'SKILL.md'), 'utf8');
      const fm = parseFrontMatter(text);
      expect(fm, s).toBeDefined();
      expect(`skills/${fm!.name}`).toBe(s);
      expect((fm!.description as string).length).toBeGreaterThan(30);
      if (fm!.triggers !== undefined) expect(Array.isArray(fm!.triggers)).toBe(true);
      if (fm!.always !== undefined) expect(typeof fm!.always).toBe('boolean');
      expect(bridgeCommandsIn(text, known).unknown, s).toEqual([]);
    }
    expect(bridgeCommandsIn(readFileSync(join(APP, 'README.md'), 'utf8'), known).unknown).toEqual([]);
  });

  it('the MCP server entries use the real CLI entry and only ${VAR} env references', () => {
    for (const [name, s] of Object.entries(manifest.mcpServers as Record<string, McpServerEntry>))
      expect(mcpServerProblems(name, s, root)).toEqual([]);
  });

  it('the README documents the install call, the missing UI bundle and the registry subdirectory', () => {
    const readme = readFileSync(join(APP, 'README.md'), 'utf8');
    expect(readme).toContain('http://localhost:5476/api/apps/install');
    expect(readme).toContain('"source": "./crew/legacy-bridge-crew"');
    expect(readme).toContain('"subdirectory": "crew/legacy-bridge-crew"');
    expect(readme).toMatch(/no UI bundle/i);
  });
});
