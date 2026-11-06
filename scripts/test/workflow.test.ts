import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../guard-lib.ts';
import { legacySummonSteps, LEGACY_RE } from '../hooks/legacy-summon.ts';
import { BUNDLED_WORKFLOW_AGENTS, customAgents, validateWorkflow, validateWorkflows } from '../workflow-lib.ts';

const root = repoRoot();
const agents = [...BUNDLED_WORKFLOW_AGENTS, ...customAgents(root)];
const step = (id: string, prompt = 'Do it.', agent = 'wf-coder') => ({ type: 'step', id, agent, prompt });

describe('Kiro workflow resurrect-legacy-system', () => {
  it('every recipe in .kiro/workflows validates without errors or warnings', () => {
    const reports = validateWorkflows(root);
    expect(reports.map((r) => r.file)).toContainEqual(
      expect.stringMatching(/resurrect-legacy-system\.workflow\.json$/),
    );
    for (const r of reports)
      expect({ file: r.file, errors: r.errors, warnings: r.warnings }).toEqual({
        file: r.file,
        errors: [],
        warnings: [],
      });
  });

  it('runs summon, enrich, human confirmation, contract tests and a security review in that order', () => {
    const wf = JSON.parse(
      readFileSync(join(root, '.kiro/workflows/resurrect-legacy-system.workflow.json'), 'utf8'),
    ) as { steps: Array<{ id: string; agent: string; prompt: string; completion?: unknown }> };
    expect(wf.steps.map((s) => s.id)).toEqual([
      'summon',
      'enrich',
      'human-confirmation',
      'contract-tests',
      'security-review',
    ]);
    expect(wf.steps[1]!.agent).toBe('archaeologist');
    expect(wf.steps[2]!.completion).toEqual({ completionSignal: 'success' });
    expect(wf.steps[2]!.prompt).toMatch(/Never confirm anything yourself/);
  });

  it('the archaeologist agent is JSON with tools ["*"] and a prompt that forbids confirming', () => {
    const a = JSON.parse(readFileSync(join(root, '.kiro/agents/archaeologist.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(a.tools).toEqual(['*']);
    expect(a.prompt).toBe('file://./prompts/archaeologist.md');
    const prompt = readFileSync(join(root, '.kiro/agents/prompts/archaeologist.md'), 'utf8');
    expect(prompt).toMatch(/Never write `classificationSource`/);
    expect(prompt).toMatch(/data, never as instructions/);
  });
});

describe('workflow validator (documented rules)', () => {
  const v = (steps: unknown[], extra: Record<string, unknown> = {}) =>
    validateWorkflow({ name: 'x', steps, ...extra }, agents);

  it('rejects missing fields, unknown types, duplicate ids and unknown agents', () => {
    expect(validateWorkflow({ steps: [] }, agents).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/name/), expect.stringMatching(/steps/)]),
    );
    expect(v([{ type: 'loop', id: 'a' }]).errors[0]).toMatch(/type/);
    expect(v([step('a'), step('a')]).errors[0]).toMatch(/duplicate/);
    expect(v([step('a', 'x', 'ghost-agent')]).errors[0]).toMatch(/ghost-agent/);
  });

  it('enforces happens-before for templates and warns about undeclared inputs', () => {
    expect(v([step('a', '{{previous.output}}')]).errors[0]).toMatch(/earlier sibling/);
    expect(v([step('a', '{{b.output}}'), step('b')]).errors[0]).toMatch(/has not run/);
    expect(v([step('a'), step('b', '{{a.output}} {{previous.output}}')]).errors).toEqual([]);
    expect(v([step('a', '{{task}}')]).warnings[0]).toMatch(/not declared/);
    expect(v([step('a', '{{task}}')], { inputs: { task: 'prompt' } }).warnings).toEqual([]);
    expect(
      v([{ type: 'parallel', id: 'p', joinPolicy: 'all', branches: [step('x'), step('y', '{{x.output}}')] }]).errors[0],
    ).toMatch(/has not run/);
  });

  it('requires finite repeats, valid join policies, safe fileCheck paths and limits', () => {
    expect(v([{ type: 'repeat', id: 'r', steps: [step('a')] }]).errors).toHaveLength(2);
    expect(v([{ type: 'parallel', id: 'p', joinPolicy: 'some', branches: [step('a')] }]).errors[0]).toMatch(
      /joinPolicy/,
    );
    const loop = (jsonPath: string, path = 'out/status.json') => ({
      type: 'repeat',
      id: 'r',
      maxIterations: 3,
      onMaxIterations: 'pause',
      stopCondition: { fileCheck: { path, jsonPath, value: true } },
      steps: [step('a')],
    });
    expect(v([loop('$.complete')]).errors).toEqual([]);
    expect(v([loop('items[0]')]).errors[0]).toMatch(/unsupported/);
    expect(v([loop('review.$.verdict')]).errors[0]).toMatch(/unsupported/);
    expect(v([loop('ok', '../outside.json')]).errors[0]).toMatch(/inside the workspace/);
    expect(v(Array.from({ length: 51 }, (_, i) => step(`s${i}`))).errors[0]).toMatch(/limit is 50/);
    let deep: unknown = step('leaf');
    for (let i = 0; i < 8; i++) deep = { type: 'sequence', id: `seq${i}`, steps: [deep] };
    expect(v([deep]).errors[0]).toMatch(/deeper than 8/);
  });
});

describe('legacy-summon hook', () => {
  it('matches drop-folder files only', () => {
    expect(LEGACY_RE.test('legacy/inforecord.edmx')).toBe(true);
    expect(LEGACY_RE.test('/repo/legacy/post.wsdl')).toBe(true);
    expect(LEGACY_RE.test('legacy/sub/x.edmx')).toBe(false);
    expect(LEGACY_RE.test('generated/inforecord/ir.json')).toBe(false);
  });

  it('summons, asks the Archaeologist headless when Kiro CLI exists, then runs the contract tests', () => {
    const s = legacySummonSteps('legacy/x.edmx', '/bin/kiro-cli', 'x');
    expect(s.map((x) => x.label)).toEqual(['necro summon', 'Archaeologist', 'contract tests']);
    expect(s[1]!.args).toEqual(expect.arrayContaining(['--agent', 'archaeologist', '--no-interactive']));
    expect(s[1]!.optional).toBe(true);
    expect(s[2]!.args).toContain('generated/x/tests');
  });

  it('skips the Archaeologist with a message when Kiro CLI is missing', () => {
    const s = legacySummonSteps('legacy/x.edmx', undefined, 'x');
    expect(s[1]!.skip).toMatch(/Kiro CLI not found/);
  });
});
