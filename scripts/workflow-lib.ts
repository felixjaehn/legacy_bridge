/**
 * Offline check of Kiro workflow recipes (.kiro/workflows/*.workflow.json) against the documented shape
 * (https://kiro.dev/docs/workflows/authoring.md): root fields, node types and their required fields, unique ids,
 * at most 50 steps and 8 nesting levels, finite repeats, fileCheck jsonPath limits, happens-before of templates,
 * declared inputs and known agents. Kiro's own `validate_workflow` stays the authority; this keeps CI honest.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BUNDLED_WORKFLOW_AGENTS = [
  'wf-planner',
  'wf-coder',
  'wf-design',
  'wf-design-reviewer',
  'wf-review-aggregator',
  'wf-pr-submitter',
  'wf-pr-responder',
  'wf-auto-researcher',
  'semantic_reviewer',
] as const;

const NODE_TYPES = ['step', 'sequence', 'repeat', 'parallel', 'watch'] as const;
const JOIN_POLICIES = ['all', 'allSettled', 'any'];
const ON_MAX = ['abort', 'continue', 'pause'];
const SIGNALS = ['success', 'need_input', 'error'];
const MAX_STEPS = 50;
const MAX_DEPTH = 8;

export interface WorkflowReport {
  errors: string[];
  warnings: string[];
}

type Node = Record<string, unknown>;

const isObj = (v: unknown): v is Node => !!v && typeof v === 'object' && !Array.isArray(v);

/** Names of custom agents in `.kiro/agents/*.json` (their `name`, or the file stem). */
export function customAgents(root: string): string[] {
  const dir = join(root, '.kiro', 'agents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { name?: unknown };
      return typeof j.name === 'string' ? j.name : f.slice(0, -'.json'.length);
    });
}

function checkStop(where: string, s: unknown, errors: string[]): void {
  if (!isObj(s))
    return void errors.push(`${where} must be an object with containsText, completionSignal or fileCheck.`);
  const keys = Object.keys(s);
  if (!keys.length || keys.some((k) => !['containsText', 'completionSignal', 'fileCheck'].includes(k)))
    errors.push(`${where} may only use containsText, completionSignal or fileCheck.`);
  if (s.completionSignal !== undefined && !SIGNALS.includes(String(s.completionSignal)))
    errors.push(`${where}.completionSignal must be one of ${SIGNALS.join(', ')}.`);
  if (s.fileCheck !== undefined) {
    const f = s.fileCheck as Node;
    if (!isObj(f) || typeof f.path !== 'string' || typeof f.jsonPath !== 'string' || !('value' in f))
      errors.push(`${where}.fileCheck needs path, jsonPath and value.`);
    else {
      const jp = f.jsonPath as string;
      if (/[[\]*]|\.\./.test(jp) || jp.split('.').slice(1).includes('$'))
        errors.push(`${where}.fileCheck.jsonPath "${jp}" uses an unsupported token ([, ], *, .. or a second $).`);
      if (f.path.startsWith('/') || f.path.split('/').includes('..'))
        errors.push(`${where}.fileCheck.path "${f.path}" must stay inside the workspace.`);
    }
  }
}

/** Validates a parsed recipe. `agents` lists every agent name a step may use. */
export function validateWorkflow(recipe: unknown, agents: readonly string[]): WorkflowReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(recipe)) return { errors: ['The recipe must be a JSON object.'], warnings };
  if (typeof recipe.name !== 'string' || !recipe.name) errors.push('Root field "name" is required.');
  if (!Array.isArray(recipe.steps) || !recipe.steps.length)
    errors.push('Root field "steps" must be a non-empty array.');
  for (const k of Object.keys(recipe))
    if (!['name', 'description', 'inputs', 'modelId', 'effortLevel', 'steps'].includes(k))
      errors.push(`Unknown root field "${k}".`);
  const inputs = isObj(recipe.inputs) ? Object.keys(recipe.inputs) : [];
  if (recipe.inputs !== undefined && !isObj(recipe.inputs)) errors.push('"inputs" must map input names to type hints.');

  const ids = new Set<string>();
  /** Producers that completed before the node being visited (in order of a sequential run). */
  let stepCount = 0;
  const artifacts = new Set<string>();

  const checkTemplates = (
    where: string,
    text: string,
    done: Set<string>,
    prevSibling: string | undefined,
    inParallel: boolean,
  ) => {
    for (const m of text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) {
      const ref = m[1]!;
      if (ref === 'previous.output') {
        if (inParallel) errors.push(`${where}: {{previous.output}} cannot be used inside a parallel branch.`);
        else if (!prevSibling)
          errors.push(`${where}: {{previous.output}} needs an earlier sibling in the same container.`);
        continue;
      }
      const out = /^([A-Za-z0-9_-]+)\.output$/.exec(ref) ?? /^steps\.([A-Za-z0-9_-]+)\.output$/.exec(ref);
      if (out) {
        if (!done.has(out[1]!))
          errors.push(`${where}: {{${ref}}} refers to "${out[1]}", which has not run before this node.`);
        continue;
      }
      const art = /^artifacts\.([A-Za-z0-9_-]+)$/.exec(ref);
      if (art) {
        if (!artifacts.has(art[1]!))
          errors.push(`${where}: {{${ref}}} refers to an artifact no earlier step registers.`);
        continue;
      }
      if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(ref)) {
        if (!inputs.includes(ref))
          warnings.push(`${where}: {{${ref}}} is not declared in "inputs" and stays literal text.`);
        continue;
      }
      warnings.push(`${where}: unrecognised template {{${ref}}}.`);
    }
  };

  const visit = (
    node: unknown,
    path: string,
    depth: number,
    done: Set<string>,
    prev: string | undefined,
    inParallel: boolean,
  ): void => {
    if (!isObj(node)) return void errors.push(`${path} must be an object.`);
    const type = node.type;
    const id = typeof node.id === 'string' && node.id ? node.id : undefined;
    const where = `${path}${id ? ` (${id})` : ''}`;
    if (!NODE_TYPES.includes(type as (typeof NODE_TYPES)[number]))
      errors.push(`${where}: "type" must be one of ${NODE_TYPES.join(', ')}.`);
    if (!id) errors.push(`${where}: "id" is required.`);
    else if (ids.has(id)) errors.push(`${where}: duplicate node id "${id}".`);
    else ids.add(id);
    if (depth > MAX_DEPTH) errors.push(`${where}: nesting deeper than ${MAX_DEPTH} levels.`);

    const children = (key: 'steps' | 'branches', parallel: boolean) => {
      const list = node[key];
      if (!Array.isArray(list) || !list.length)
        return void errors.push(`${where}: "${key}" must be a non-empty array.`);
      let sibling: string | undefined;
      const local = new Set(done);
      const produced: string[] = [];
      list.forEach((child, i) => {
        const ctx = parallel ? new Set(done) : local;
        visit(child, `${where}.${key}[${i}]`, depth + 1, ctx, parallel ? undefined : sibling, inParallel || parallel);
        const cid = isObj(child) && typeof child.id === 'string' ? child.id : undefined;
        if (cid) {
          produced.push(cid);
          if (!parallel) local.add(cid);
        }
        sibling = cid;
      });
      for (const p of [...local, ...produced]) done.add(p);
    };

    switch (type) {
      case 'step': {
        stepCount++;
        if (typeof node.agent !== 'string' || !node.agent) errors.push(`${where}: "agent" is required.`);
        else if (!agents.includes(node.agent))
          errors.push(
            `${where}: agent "${node.agent}" is neither a bundled workflow agent nor defined in .kiro/agents/.`,
          );
        if (typeof node.prompt !== 'string' || !node.prompt) errors.push(`${where}: "prompt" is required.`);
        else checkTemplates(where, node.prompt, done, prev, inParallel);
        if (node.completion !== undefined) {
          checkStop(`${where}.completion`, node.completion, errors);
          if (inParallel)
            errors.push(`${where}: interactive steps with "completion" cannot be inside a parallel node.`);
        }
        if (node.artifacts !== undefined) {
          if (!isObj(node.artifacts)) errors.push(`${where}: "artifacts" must map names to file paths.`);
          else
            for (const [k, v] of Object.entries(node.artifacts)) {
              if (typeof v !== 'string' || v.startsWith('/') || v.split('/').includes('..'))
                errors.push(`${where}: artifact "${k}" must be a relative path inside the workspace.`);
              artifacts.add(k);
            }
        }
        if (node.captureOutput !== undefined && typeof node.captureOutput !== 'boolean')
          errors.push(`${where}: "captureOutput" must be true or false.`);
        break;
      }
      case 'sequence':
        children('steps', false);
        break;
      case 'repeat':
        if (!Number.isInteger(node.maxIterations) || (node.maxIterations as number) < 1)
          errors.push(`${where}: "maxIterations" must be a positive integer.`);
        if (!ON_MAX.includes(String(node.onMaxIterations)))
          errors.push(`${where}: "onMaxIterations" must be one of ${ON_MAX.join(', ')}.`);
        if (node.stopCondition !== undefined && node.stopWhen !== undefined)
          errors.push(`${where}: use either stopCondition or stopWhen, not both.`);
        if (node.stopCondition !== undefined) checkStop(`${where}.stopCondition`, node.stopCondition, errors);
        children('steps', false);
        break;
      case 'parallel':
        if (!JOIN_POLICIES.includes(String(node.joinPolicy)))
          errors.push(`${where}: "joinPolicy" must be one of ${JOIN_POLICIES.join(', ')}.`);
        children('branches', true);
        break;
      case 'watch':
        if (typeof node.handler !== 'string' || !node.handler) errors.push(`${where}: "handler" is required.`);
        if (!isObj(node.config)) errors.push(`${where}: "config" object is required.`);
        break;
    }
  };

  if (Array.isArray(recipe.steps)) {
    const done = new Set<string>();
    let prev: string | undefined;
    recipe.steps.forEach((n, i) => {
      visit(n, `steps[${i}]`, 1, done, prev, false);
      prev = isObj(n) && typeof n.id === 'string' ? n.id : undefined;
      if (prev) done.add(prev);
    });
  }
  if (stepCount > MAX_STEPS) errors.push(`The recipe has ${stepCount} steps; the limit is ${MAX_STEPS}.`);
  for (const i of inputs)
    if (!JSON.stringify(recipe.steps ?? []).includes(`{{${i}}}`))
      warnings.push(`Input "${i}" is declared but never used.`);
  return { errors, warnings };
}

/** Validates every recipe in `.kiro/workflows/`. */
export function validateWorkflows(root: string): Array<{ file: string } & WorkflowReport> {
  const dir = join(root, '.kiro', 'workflows');
  if (!existsSync(dir)) return [];
  const agents = [...BUNDLED_WORKFLOW_AGENTS, ...customAgents(root)];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.workflow.json'))
    .map((f) => {
      const file = join(dir, f);
      let recipe: unknown;
      try {
        recipe = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        return { file, errors: [`${f} is not valid JSON: ${(e as Error).message}`], warnings: [] };
      }
      return { file, ...validateWorkflow(recipe, agents) };
    });
}
