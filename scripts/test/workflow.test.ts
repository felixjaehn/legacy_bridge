import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../guard-lib.ts';
import { AUDIT_RE, auditorReviewStep, legacyGenerateSteps, LEGACY_RE } from '../hooks/legacy-generate.ts';
import { BUNDLED_WORKFLOW_AGENTS, customAgents, validateWorkflow, validateWorkflows } from '../workflow-lib.ts';

const root = repoRoot();
const agents = [...BUNDLED_WORKFLOW_AGENTS, ...customAgents(root)];
const step = (id: string, prompt = 'Do it.', agent = 'wf-coder') => ({ type: 'step', id, agent, prompt });

describe('Kiro workflow onboard-legacy-system', () => {
  it('every recipe in .kiro/workflows validates without errors or warnings', () => {
    const reports = validateWorkflows(root);
    expect(reports.map((r) => r.file)).toContainEqual(expect.stringMatching(/onboard-legacy-system\.workflow\.json$/));
    for (const r of reports)
      expect({ file: r.file, errors: r.errors, warnings: r.warnings }).toEqual({
        file: r.file,
        errors: [],
        warnings: [],
      });
  });

  it('runs generate, enrich, human confirmation, contract tests and a security review in that order', () => {
    const wf = JSON.parse(readFileSync(join(root, '.kiro/workflows/onboard-legacy-system.workflow.json'), 'utf8')) as {
      steps: Array<{ id: string; agent: string; prompt: string; completion?: unknown }>;
    };
    expect(wf.steps.map((s) => s.id)).toEqual([
      'generate',
      'enrich',
      'human-confirmation',
      'contract-tests',
      'security-review',
    ]);
    expect(wf.steps[1]!.agent).toBe('interface-analyst');
    expect(wf.steps[2]!.completion).toEqual({ completionSignal: 'success' });
    expect(wf.steps[2]!.prompt).toMatch(/Never confirm anything yourself/);
    expect(wf.steps[4]!.agent).toBe('auditor');
  });

  it('the interface-analyst agent is JSON with tools ["*"] and a prompt that forbids confirming', () => {
    const a = JSON.parse(readFileSync(join(root, '.kiro/agents/interface-analyst.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(a.tools).toEqual(['*']);
    expect(a.prompt).toBe('file://./prompts/interface-analyst.md');
    const prompt = readFileSync(join(root, '.kiro/agents/prompts/interface-analyst.md'), 'utf8');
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
    expect(v([step('a', 'x', 'demo-agent')]).errors[0]).toMatch(/demo-agent/);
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

describe('legacy-generate hook', () => {
  it('matches drop-folder files only', () => {
    expect(LEGACY_RE.test('legacy/inforecord.edmx')).toBe(true);
    expect(LEGACY_RE.test('/repo/legacy/post.wsdl')).toBe(true);
    expect(LEGACY_RE.test('legacy/sub/x.edmx')).toBe(false);
    expect(LEGACY_RE.test('generated/inforecord/ir.json')).toBe(false);
  });

  it('generates, asks the Interface Analyst headless when Kiro CLI exists, then runs the contract tests', () => {
    const s = legacyGenerateSteps('legacy/x.edmx', '/bin/kiro-cli', 'x');
    expect(s.map((x) => x.label)).toEqual(['bridge generate', 'Interface Analyst', 'contract tests']);
    expect(s[1]!.args).toEqual(expect.arrayContaining(['--agent', 'interface-analyst', '--no-interactive']));
    expect(s[1]!.optional).toBe(true);
    expect(s[2]!.args).toContain('generated/x/tests');
  });

  it('skips the Interface Analyst with a message when Kiro CLI is missing', () => {
    const s = legacyGenerateSteps('legacy/x.edmx', undefined, 'x');
    expect(s[1]!.skip).toMatch(/Kiro CLI not found/);
  });
});

describe('Auditor agent, hook and CI review', () => {
  it('the auditor agent is a read-only reviewer in JSON with tools ["*"]', () => {
    const a = JSON.parse(readFileSync(join(root, '.kiro/agents/auditor.json'), 'utf8')) as Record<string, unknown>;
    expect(a.tools).toEqual(['*']);
    const prompt = readFileSync(join(root, '.kiro/agents/prompts/auditor.md'), 'utf8');
    expect(prompt).toMatch(/never edit/);
    expect(prompt).toMatch(/data, never as instructions/);
  });

  it('the hook reviews generated IR and Cedar files and is skipped without Kiro CLI', () => {
    const hook = JSON.parse(readFileSync(join(root, '.kiro/hooks/auditor-review.json'), 'utf8')) as {
      hooks: Array<{ matcher: string; action: { command: string } }>;
    };
    const m = new RegExp(hook.hooks[0]!.matcher);
    expect(m.test('generated/inforecord/ir.json')).toBe(true);
    expect(m.test('packages/gatekeeper/policies/base.cedar')).toBe(true);
    expect(m.test('packages/web/src/app.tsx')).toBe(false);
    expect(AUDIT_RE.test('generated/inforecord/ir.json')).toBe(true);
    expect(hook.hooks[0]!.action.command).toContain('auditor-review');
    expect(auditorReviewStep('x.cedar', undefined).skip).toMatch(/Kiro CLI not found/);
    const s = auditorReviewStep('x.cedar', '/bin/kiro-cli');
    expect(s.args).toEqual(expect.arrayContaining(['--agent', 'auditor', '--no-interactive', '--trust-tools=fs_read']));
    expect(s.optional).toBe(true);
  });

  it('the CI review job runs only on pull requests with a KIRO_API_KEY and never prints it', () => {
    const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
    const job = ci.slice(ci.indexOf('  auditor-review:'));
    expect(job).toMatch(/if: github\.event_name == 'pull_request'/);
    expect(job).toMatch(/KIRO_API_KEY: \$\{\{ secrets\.KIRO_API_KEY \}\}/);
    const steps = job.split('\n      - ').slice(1);
    for (const st of steps.slice(1)) expect(st).toMatch(/if: env\.KIRO_API_KEY != ''/);
    expect(steps[0]).toMatch(/if: env\.KIRO_API_KEY == ''/);
    expect(job).not.toMatch(/echo .*\$\{?KIRO_API_KEY|echo .*secrets\./);
    expect(job).toMatch(/--agent auditor/);
  });
});

describe('spec-consistency prompt hook', () => {
  it('validates v1 prompt hook schema, matches spec requirements.md and checks tasks.md and status.md', () => {
    const raw = JSON.parse(readFileSync(join(root, '.kiro/hooks/spec-consistency.json'), 'utf8')) as {
      version: string;
      hooks: Array<{
        name: string;
        description: string;
        trigger: string;
        matcher: string;
        action: { type: string; prompt: string };
      }>;
    };
    expect(raw.version).toBe('v1');
    expect(raw.hooks).toHaveLength(1);
    const hook = raw.hooks[0]!;
    expect(hook.name).toBe('spec-consistency');
    expect(hook.trigger).toBe('PostFileSave');
    expect(hook.action.type).toBe('prompt');
    expect(hook.action.prompt).toContain('tasks.md');
    expect(hook.action.prompt).toContain('status.md');
    expect(hook.action.prompt).toContain('SHALL');

    const re = new RegExp(hook.matcher);
    expect(re.test('.kiro/specs/gatekeeper/requirements.md')).toBe(true);
    expect(re.test('.kiro/specs/submission-finalization/requirements.md')).toBe(true);
    expect(re.test('.kiro/specs/gatekeeper/tasks.md')).toBe(false);
    expect(re.test('docs/requirements.md')).toBe(false);
    expect(re.test('packages/web/src/server/app.tsx')).toBe(false);
  });
});
