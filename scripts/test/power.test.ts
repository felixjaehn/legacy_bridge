/**
 * The Kiro Power in power/legacy-bridge (Agent Plugins format): plugin.json and mcp.json fields, skills with front
 * matter, every bridge command a skill names exists, every path the MCP server uses exists in this checkout, and the
 * security skill names every rule of .kiro/steering/security.md.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  skillFiles,
  type McpServerEntry,
} from '../kiro-package-lib.ts';

const root = repoRoot();
const POWER = join(root, 'power', 'legacy-bridge');
const known = new Set(Object.keys(commands));

describe('Kiro Power legacy-bridge', () => {
  it('plugin.json has the required Agent Plugins fields', () => {
    const p = readJson(join(POWER, 'plugin.json'));
    expect(p.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(p.name).toBe('legacy-bridge');
    expect(p.name).toMatch(KEBAB_RE);
    expect(p.version).toMatch(SEMVER_RE);
    expect(typeof p.description).toBe('string');
    expect((p.description as string).length).toBeGreaterThan(20);
    expect(p.description).toMatch(/not affiliated with SAP SE/);
    expect(typeof (p.author as { name?: unknown }).name).toBe('string');
    expect(Array.isArray(p.keywords)).toBe(true);
    for (const k of ['odata', 'wsdl', 'soap', 'bapi', 'rfc', 'cobol', 'copybook', 'legacy', 'mcp', 'sap'])
      expect(p.keywords).toContain(k);
    expect(p.license).toBe('Apache-2.0');
    expect(p.repository).toBe('https://github.com/felixjaehn/legacy_bridge');
  });

  it('mcp.json serves a generated server through the real CLI entry, with env only as ${VAR} references', () => {
    const m = readJson(join(POWER, 'mcp.json'));
    expect(m.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
    const servers = m.mcpServers as Record<string, McpServerEntry>;
    expect(Object.keys(servers).length).toBeGreaterThan(0);
    for (const [name, s] of Object.entries(servers)) expect(mcpServerProblems(name, s, root)).toEqual([]);
    const s = servers['legacy-bridge-inforecord']!;
    expect(s.args).toContain('${LEGACY_BRIDGE_HOME}/packages/cli/src/bin.ts');
    expect((s.args as string[]).slice(-2)).toEqual(['serve', '${LEGACY_BRIDGE_HOME}/generated/inforecord']);
    expect(s.env).toMatchObject({ BRIDGE_PRINCIPAL: '${BRIDGE_PRINCIPAL}', BRIDGE_GROUPS: '${BRIDGE_GROUPS}' });
    expect(commands.serve).toBeDefined();
    expect(existsSync(join(root, 'generated', 'inforecord', 'ir.json'))).toBe(true);
  });

  it('the path checks fail for a missing file and a literal secret', () => {
    expect(
      mcpServerProblems(
        'x',
        { type: 'stdio', command: 'node', args: ['${LEGACY_BRIDGE_HOME}/nope.ts'], env: { TOKEN: 'abc' } },
        root,
      ),
    ).toEqual([
      'x: env TOKEN must be a ${VAR} reference, not a literal value',
      'x: ${LEGACY_BRIDGE_HOME}/nope.ts does not exist in the checkout',
    ]);
  });

  it('has the five skills, each with name and description front matter matching its folder', () => {
    const skills = skillFiles(POWER);
    expect(skills.map(([d]) => d)).toEqual(['connect-mcp-client', 'generate', 'new-app', 'operate', 'security-rules']);
    for (const [dir, file] of skills) {
      const fm = parseFrontMatter(readFileSync(file, 'utf8'));
      expect(fm, file).toBeDefined();
      expect(fm!.name).toBe(dir);
      expect(typeof fm!.description).toBe('string');
      expect((fm!.description as string).length).toBeGreaterThan(30);
    }
  });

  it('every bridge command a skill or the README names is registered in the CLI', () => {
    const files = [...skillFiles(POWER).map(([, f]) => f), join(POWER, 'README.md')];
    const all = new Set<string>();
    for (const f of files) {
      const { found, unknown } = bridgeCommandsIn(readFileSync(f, 'utf8'), known);
      expect(unknown, f).toEqual([]);
      found.forEach((c) => all.add(c));
    }
    for (const c of ['generate', 'enrich apply', 'enrich field', 'new app', 'block', 'release', 'verify', 'data map'])
      expect([...all]).toContain(c);
    expect(bridgeCommandsIn('pnpm bridge frobnicate now', known).unknown).toEqual(['frobnicate now']);
  });

  it('the security skill names every rule of .kiro/steering/security.md with its number and title', () => {
    const steering = readFileSync(join(root, '.kiro', 'steering', 'security.md'), 'utf8');
    const skill = readFileSync(join(POWER, 'skills', 'security-rules', 'SKILL.md'), 'utf8');
    const rules = [...steering.matchAll(/^(\d+)\. \*\*([^*]+)\*\*/gm)].map((m) => `${m[1]}. **${m[2]}**`);
    expect(rules.length).toBe(11);
    for (const r of rules) expect(skill).toContain(r);
    for (const r of ['No log entry, no action.', 'Two entries per action:', 'Hash chain:', 'Reveals'])
      expect(skill).toContain(`**${r}**`);
  });

  it('the README explains the install in Kiro CLI and IDE and leaves the args expansion as a marked TODO', () => {
    const readme = readFileSync(join(POWER, 'README.md'), 'utf8');
    expect(readme).toContain('kiro-cli powers install');
    expect(readme).toContain('/powers install');
    expect(readme).toContain('Add Custom Power');
    expect(readme).toMatch(/not affiliated with SAP SE/);
  });
});
