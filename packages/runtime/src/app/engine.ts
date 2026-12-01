/**
 * The workflow engine: turns the tools of an app spec into MCP tools on top of the generated tools of its targets.
 *
 * Every declared tool runs through the Gatekeeper: `query` and `propose` steps are recorded as a local `read` of the
 * app system, every IR call goes through the operation runner (policy check, approval, two audit entries, PII
 * Guard), and writes run only after an approval (or an explicit Cedar autoApprove permit) with the approved
 * parameters. What the agent is told comes from the Gatekeeper's pseudonymised results and passes the caller's PII
 * session once more before it leaves.
 */
import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import type { FieldSensitivity } from '@legacy-bridge/audit-log';
import type { GateFacts, GateResult } from '@legacy-bridge/gatekeeper';
import { effectiveClassification, type BridgeIR, type Operation } from '@legacy-bridge/ir';
import type { PseudonymSession } from '@legacy-bridge/pii-guard';
import * as z from 'zod/v4';
import type { Adapter } from '../adapter.ts';
import type { BridgeEnvironment } from '../env.ts';
import {
  PLACEHOLDER_NOTE,
  clientOf,
  createBridgeServerFactory,
  createOperationRunner,
  createOperationTools,
  type Identity,
  type OperationCall,
} from '../server.ts';
import { evaluate, interpolate, resolveExpr, toText, truthy, type Scope } from './conditions.ts';
import { fieldSensitivity, fieldsToZod } from './fields.ts';
import {
  ApprovalIdSchema,
  IntentSchema,
  ProposalRejected,
  checkLine,
  gateProblem,
  toolFail,
  toolOk,
} from './results.ts';
import type { Check } from './results.ts';
import { ResolvedValues, createRuleContext, type RuleContext, type Rules, type StepResults } from './rules.ts';
import {
  appSystem,
  type AppSpec,
  type ApplyToolSpec,
  type OperationToolSpec,
  type ProposeToolSpec,
  type QueryToolSpec,
  type Step,
  type ToolSpec,
} from './spec.ts';

/** One target system: its IR and the adapter the runtime wraps. */
export interface AppTarget {
  ir: BridgeIR;
  adapter: Adapter;
}

export interface AppServerOptions {
  spec: AppSpec;
  /** By target id of the spec. */
  targets: Readonly<Record<string, AppTarget>>;
  env: BridgeEnvironment;
  rules?: Rules;
  /** "Today" as YYYY-MM-DD (UTC). Injected for deterministic tests. */
  today?: () => string;
  /** Used in error messages (default "app.json"). */
  specFile?: string;
  /** Validates `settings` of the spec (thresholds and limits of the app). */
  settingsSchema?: z.ZodType;
}

/** Id of the template-owned Cedar forbid that makes a read-only app unable to write. */
export const readOnlyPolicyId = (spec: AppSpec): string => `app-read-only-${spec.app.id}`;

/**
 * The template-owned Cedar policy of the read-only profile: no write, no critical call and no auto approval in this
 * app's environment, whatever any permit or approval says.
 */
export function readOnlyPolicy(spec: AppSpec): string {
  return [
    `// Template-owned: ${spec.app.id} has the read-only profile, so nothing in its environment can write.`,
    `@id("${readOnlyPolicyId(spec)}")`,
    'forbid (',
    '  principal,',
    '  action in [Action::"write", Action::"critical", Action::"autoApprove"],',
    '  resource',
    ');',
    '',
  ].join('\n');
}

/** Rule names a spec refers to (steps, `after` steps and `respond.rule`). */
export function referencedRules(spec: AppSpec): string[] {
  const out = new Set<string>();
  const steps = (list: readonly Step[] | undefined) => {
    for (const s of list ?? []) if ('rule' in s) out.add(s.rule);
  };
  for (const t of spec.tools) {
    if (t.kind === 'query' || t.kind === 'propose') steps(t.steps);
    if (t.kind === 'operation') steps(t.after);
    if ((t.kind === 'query' || t.kind === 'operation') && t.respond?.rule) out.add(t.respond.rule);
  }
  return [...out];
}

/** Rules a module exports that no tool of the spec uses. */
export function unusedRules(spec: AppSpec, rules: Rules): string[] {
  const used = new Set(referencedRules(spec));
  return Object.keys(rules).filter((r) => !used.has(r));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const asChecks = (v: unknown): Check[] =>
  Array.isArray(v)
    ? v.filter(
        (c): c is Check =>
          isRecord(c) && typeof c.id === 'string' && typeof c.label === 'string' && typeof c.status === 'string',
      )
    : [];

const asLines = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(toText).filter(Boolean) : v === undefined ? [] : [toText(v)].filter(Boolean);

/**
 * Default verdict of a dry run, the same as the Gatekeeper's: it passed only with a recognised success shape
 * (`wouldSucceed: true`, `valid: true` or `ok: true`) and no failure marker (`error`, or `false` in one of those).
 */
const dryRunPassed = (v: unknown): boolean =>
  isRecord(v) &&
  v.error === undefined &&
  v.valid !== false &&
  v.ok !== false &&
  v.wouldSucceed !== false &&
  (v.wouldSucceed === true || v.valid === true || v.ok === true);

/** The same error (same class, so ProposalRejected stays a rejection) with every resolved value masked. */
function maskError(e: unknown, resolved: ResolvedValues): Error {
  if (!(e instanceof Error)) return new Error(resolved.mask(String(e)));
  e.message = resolved.mask(e.message);
  if (e.stack) e.stack = resolved.mask(e.stack);
  return e;
}

interface Prepared {
  params: Record<string, unknown>;
  evidence: Record<string, unknown>;
  facts?: GateFacts;
  requiresSecondApproval: boolean;
  checks: Check[];
  agent: { checks: Check[]; lines: string[]; view: Record<string, unknown>; withhold: boolean };
}

/** Checks a spec against the targets and rules it is served with; throws a plain-English error. */
function validateWiring(o: AppServerOptions): void {
  const { spec } = o;
  const file = o.specFile ?? 'app.json';
  const problems: string[] = [];
  const rules = o.rules ?? {};
  const readOnly = spec.app.profile === 'read-only';
  for (const [id, t] of Object.entries(spec.targets)) {
    const target = o.targets[id];
    if (!target) {
      problems.push(`target "${id}" has no IR and adapter; load it (createAppFromSpec does this for you)`);
      continue;
    }
    if (t.kind && target.ir.system.kind !== t.kind)
      problems.push(`target "${id}" is a ${target.ir.system.kind} system, but the spec says kind "${t.kind}"`);
    if (Array.isArray(t.expose))
      for (const name of t.expose) {
        const op = target.ir.operations.find((x) => x.toolName === name);
        if (!op) problems.push(`target "${id}" exposes "${name}", which is not an operation of ${target.ir.system.id}`);
        else if (readOnly && effectiveClassification(op) !== 'read')
          problems.push(`target "${id}" exposes the write "${name}", but the app has the read-only profile`);
      }
  }
  const op = (where: string, target: string, name: string, want: 'read' | 'write' | 'operation') => {
    const t = o.targets[target];
    if (!t) return;
    const found = t.ir.operations.find((x) => x.toolName === name);
    if (!found) {
      problems.push(`${where} names "${name}", which is not an operation of target "${target}"`);
      return;
    }
    const isRead = effectiveClassification(found) === 'read';
    if (want === 'read' && !isRead) problems.push(`${where} reads with "${name}", which is a write operation`);
    if (want === 'write' && isRead) problems.push(`${where} writes with "${name}", which is a read operation`);
    if (want === 'operation' && !isRead)
      problems.push(
        readOnly
          ? `${where} serves the write "${name}", but the app has the read-only profile`
          : `${where} serves the write "${name}", but an operation tool can only read (it has no way to finish an approved write); declare a propose tool and an apply tool for "${name}" instead`,
      );
  };
  const steps = (where: string, list: readonly Step[] | undefined) =>
    (list ?? []).forEach((s, i) => {
      if ('read' in s) op(`${where} step ${i + 1}`, s.read.target, s.read.operation, 'read');
    });
  for (const t of spec.tools) {
    const where = `tool "${t.name}"`;
    if (t.kind === 'operation') {
      op(where, t.target, t.operation, 'operation');
      steps(where, t.after);
    }
    if (t.kind === 'query') steps(where, t.steps);
    if (t.kind === 'propose') {
      steps(where, t.steps);
      op(`${where} action`, t.action.target, t.action.operation, 'write');
    }
    if (t.kind === 'apply') op(where, t.target, t.operation, 'write');
  }
  for (const r of referencedRules(spec))
    if (typeof rules[r] !== 'function')
      problems.push(`the rule "${r}" is used by a tool but missing from the rules module; add it to src/rules.ts`);
  if (o.settingsSchema) {
    const r = o.settingsSchema.safeParse(spec.settings);
    if (!r.success)
      problems.push(...r.error.issues.map((i) => `settings.${i.path.map(String).join('.') || '(all)'}: ${i.message}`));
  }
  if (readOnly && !o.env.engine.policyIds().includes(readOnlyPolicyId(spec)))
    problems.push(
      `the app has the read-only profile, but its environment lacks the policy ${readOnlyPolicyId(spec)}; open it with readOnlyPolicy(spec) (createAppFromSpec does this for you)`,
    );
  if (problems.length)
    throw new Error(`${file} cannot be served:\n${problems.map((p) => `  - ${p}`).join('\n')}\nFix them and restart.`);
}

/** The operations of a target served as they are (raw writes only when listed and the profile allows them). */
function exposedOperations(spec: AppSpec, id: string, ir: BridgeIR): Operation[] {
  const expose = spec.targets[id]!.expose;
  const readOnly = spec.app.profile === 'read-only';
  const ops =
    expose === 'reads'
      ? ir.operations.filter((op) => effectiveClassification(op) === 'read')
      : expose === 'none'
        ? []
        : ir.operations.filter((op) => expose.includes(op.toolName));
  return readOnly ? ops.filter((op) => effectiveClassification(op) === 'read') : ops;
}

/** Builds one MCP server per identity: the exposed generated tools plus every tool the spec declares. */
export function createAppServerFactory(o: AppServerOptions): (identity: Identity) => McpServer {
  validateWiring(o);
  const { spec, env } = o;
  const rules = o.rules ?? {};
  const settings = spec.settings;
  const system = appSystem(spec);
  const today = o.today ?? (() => new Date().toISOString().slice(0, 10));
  const ids = Object.keys(spec.targets);
  const target = (id: string): AppTarget => {
    const t = o.targets[id];
    if (!t) throw new Error(`Unknown target "${id}". Use a target id from "targets" in app.json.`);
    return t;
  };
  const opOf = (id: string, name: string): Operation => {
    const op = target(id).ir.operations.find((x) => x.toolName === name);
    if (!op) throw new Error(`Target "${id}" has no operation ${name}. Regenerate it with bridge generate.`);
    return op;
  };

  const exposed = ids.map((id) => ({ id, ops: exposedOperations(spec, id, target(id).ir) }));
  const names = new Set<string>(['bridge_whoami', 'bridge_approval_status']);
  for (const e of exposed)
    for (const op of e.ops) {
      if (names.has(op.toolName))
        throw new Error(`Two targets expose the tool ${op.toolName}. Expose it from one target only.`);
      names.add(op.toolName);
    }
  for (const t of spec.tools)
    if (names.has(t.name))
      throw new Error(`The tool name ${t.name} is already used by a generated tool. Rename it in app.json.`);

  const first = exposed[0]!;
  const base = createBridgeServerFactory({
    ir: { ...target(first.id).ir, operations: first.ops },
    adapter: target(first.id).adapter,
    env,
    serverName: spec.app.id,
  });
  const extra = exposed
    .slice(1)
    .filter((e) => e.ops.length)
    .map((e) =>
      createOperationTools({ ir: { ...target(e.id).ir, operations: e.ops }, adapter: target(e.id).adapter, env }),
    );
  const runners = Object.fromEntries(
    ids.map((id) => [id, createOperationRunner({ ir: target(id).ir, adapter: target(id).adapter, env })]),
  );

  // Known personal values of the listed targets are registered once; every app tool waits for it (fail-closed).
  const knownValuesReady = (async () => {
    for (const id of spec.knownValues)
      for (const set of (await target(id).adapter.knownValues?.()) ?? [])
        env.piiGuard.registerKnownValues(set.subject, set.values);
  })();
  knownValuesReady.catch(() => undefined);

  const maxItems = (id: string, name: string): number | undefined => {
    for (const f of opOf(id, name).input) {
      const m = (f.type as { maxItems?: unknown }).maxItems;
      if (typeof m === 'number') return m;
    }
    return undefined;
  };
  const describe = (t: ToolSpec) =>
    interpolate(t.description, { settings }) + (t.placeholderNote ? `\n\n${PLACEHOLDER_NOTE}` : '');

  return (identity: Identity) => {
    const server = base(identity);
    for (const register of extra) register(server, identity);
    const principal = identity.principal;
    const pii: PseudonymSession = env.piiGuard.session(principal.id);

    /** What the agent gets: once more through the caller's PII session, then secrets scrubbed. */
    const say = (text: string, structured?: Record<string, unknown>, isError = false): CallToolResult => {
      const t = pii.pseudonymise(text).data;
      const s = structured ? pii.pseudonymise(structured).data : undefined;
      return isError ? toolFail(t, s) : toolOk(t, s);
    };
    const fail = (text: string, structured?: Record<string, unknown>) => say(text, structured, true);

    const ready = async (): Promise<string | undefined> => {
      try {
        await knownValuesReady;
        return undefined;
      } catch (e) {
        return `Not executed: the known personal values of ${spec.knownValues.join(', ')} could not be registered (${(e as Error).message}). Ask an administrator to check the data of these targets and restart the server.`;
      }
    };

    const run = (id: string, call: Omit<OperationCall, 'principal' | 'pii'>): Promise<GateResult> =>
      runners[id]!({ ...call, principal, pii });

    const ruleContext = (client: string, resolved: ResolvedValues): RuleContext =>
      createRuleContext({
        run: async (id, name, params) => {
          const op = opOf(id, name);
          // Rules only read: a write goes through a propose tool (approval) and an apply tool, never through a rule.
          if (effectiveClassification(op) !== 'read')
            return {
              status: 'error',
              correlationId: '',
              message: `${name} is a write operation, and rules can only read. Not executed. Declare a propose tool with "action.operation": "${name}" and an apply tool in app.json instead.`,
            };
          return run(id, { op, client, params });
        },
        today,
        settings,
        client,
        system: (id) => target(id).ir.system.id,
        maxItems,
        pii,
        resolved,
      });

    /** Runs an app step through the Gatekeeper as a local read of the app system, so Cedar permits and records it. */
    async function local<T>(
      ctx: ServerContext,
      tool: string,
      params: Record<string, unknown>,
      sensitivity: Record<string, FieldSensitivity>,
      intent: string | undefined,
      resolved: ResolvedValues,
      fn: () => Promise<T>,
    ): Promise<{ result: GateResult; value?: T }> {
      const problem = await ready();
      if (problem) return { result: { status: 'error', correlationId: '', message: problem } };
      let value: T | undefined;
      const result = await env.gatekeeper.execute(
        {
          principal,
          agent: { client: clientOf(server, ctx).info },
          ...(intent ? { intent } : {}),
          system,
          tool,
          classification: 'read',
          params,
          sensitivity,
          pii,
        },
        {
          invoke: async () => {
            try {
              value = await fn();
            } catch (e) {
              // The Gatekeeper records the error message in the outcome entry. A rule may have put a resolved
              // value into it (a number, which the PII session does not track), so it is masked before it leaves.
              throw maskError(e, resolved);
            }
            return { data: value };
          },
        },
      );
      return { result, ...(value !== undefined ? { value } : {}) };
    }

    interface State {
      input: Record<string, unknown>;
      steps: StepResults;
      checks: Check[];
      today: string;
    }
    const scopeOf = (s: State, extra: Record<string, unknown> = {}): Scope => ({
      input: s.input,
      steps: s.steps,
      checks: s.checks,
      settings,
      today: s.today,
      ...extra,
    });

    async function runSteps(list: readonly Step[], s: State, rctx: RuleContext): Promise<void> {
      for (const step of list) {
        const scope = scopeOf(s);
        if ('read' in step) {
          const params = resolveExpr(step.read.params ?? {}, scope);
          s.steps[step.read.as] = await rctx.read(
            step.read.target,
            step.read.operation,
            isRecord(params) ? params : {},
          );
        } else if ('rule' in step) {
          const value = await rules[step.rule]!(rctx, s.input, s.steps);
          if (step.as) s.steps[step.as] = value;
        } else if ('require' in step) {
          if (!evaluate(step.require.that, scope))
            throw new ProposalRejected(interpolate(step.require.otherwise, scope));
        } else {
          const c = step.check;
          const hit = c.when === undefined || evaluate(c.when, scope);
          const pick = hit ? { status: c.status, reason: c.reason } : c.otherwise;
          if (pick)
            s.checks.push({
              id: interpolate(c.id, scope),
              label: interpolate(c.label, scope),
              status: pick.status,
              reason: interpolate(pick.reason, scope),
            });
        }
      }
    }

    const split = (args: Record<string, unknown>) => {
      const { bridge_intent, ...input } = args;
      return { intent: typeof bridge_intent === 'string' && bridge_intent ? bridge_intent : undefined, input };
    };
    const state = (input: Record<string, unknown>): State => ({ input, steps: {}, checks: [], today: today() });

    async function respond(
      r: QueryToolSpec['respond'],
      scope: Scope,
      rctx: RuleContext,
      input: Record<string, unknown>,
      fallback: () => string,
    ): Promise<CallToolResult> {
      let text: string;
      let structured: unknown;
      if (r?.rule) {
        const out = (await rules[r.rule]!(rctx, input, { result: scope.result })) as
          { text?: unknown; structured?: unknown } | undefined;
        text = toText(out?.text);
        structured = out?.structured ?? scope.result;
      } else {
        const parts: string[] = [];
        if (r?.text) parts.push(interpolate(r.text, scope));
        if (r?.lines) {
          const list = resolveExpr(r.lines.each, scope);
          if (Array.isArray(list) && list.length)
            parts.push(...list.map((item) => interpolate(r.lines!.line, { ...scope, item })));
          else if (r.lines.empty) parts.push(interpolate(r.lines.empty, scope));
        }
        if (!r?.text && !r?.lines) parts.push(fallback());
        text = parts.join('\n');
        structured = r?.structured !== undefined ? resolveExpr(r.structured, scope) : scope.result;
      }
      return say(
        text,
        isRecord(structured) ? structured : Array.isArray(structured) ? { items: structured } : undefined,
      );
    }

    const annotations = (t: ToolSpec) => {
      if (t.kind === 'query') return { readOnlyHint: true, openWorldHint: true };
      if (t.kind === 'propose') return { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
      if (t.kind === 'apply') return { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
      // validateWiring allows reads only in operation tools.
      return { readOnlyHint: true, openWorldHint: true };
    };

    const register = (
      t: ToolSpec,
      inputSchema: z.ZodObject,
      handler: (args: Record<string, unknown>, ctx: ServerContext, resolved: ResolvedValues) => Promise<CallToolResult>,
    ) =>
      server.registerTool(
        t.name,
        { title: t.title, description: describe(t), inputSchema, annotations: annotations(t) },
        async (args: Record<string, unknown>, ctx: ServerContext) => {
          const problem = await ready();
          if (problem) return fail(problem);
          // Clear values the rules resolved from placeholders are masked again in the whole answer.
          // The approval screen's base URL is engine text and stays intact; nothing else is shielded.
          const resolved = new ResolvedValues([env.approvalBaseUrl]);
          const r = await handler(args, ctx, resolved);
          return resolved.size
            ? {
                ...r,
                content: resolved.mask(r.content),
                ...(r.structuredContent ? { structuredContent: resolved.mask(r.structuredContent) } : {}),
              }
            : r;
        },
      );

    // -------------------------------------------------------------------------------------------------------------
    // operation: one IR operation under a new name and input
    // -------------------------------------------------------------------------------------------------------------
    const operationTool = (t: OperationToolSpec) =>
      register(t, fieldsToZod(t.input, settings), async (args, ctx, resolved) => {
        const client = clientOf(server, ctx).info;
        const { intent, input } = split(args);
        const s = state(input);
        const params = t.params ? resolveExpr(t.params, scopeOf(s)) : input;
        const r = await run(t.target, {
          op: opOf(t.target, t.operation),
          client,
          ...(intent ? { intent } : {}),
          params: isRecord(params) ? params : {},
        });
        if (r.status !== 'ok') return fail(gateProblem(r));
        const rctx = ruleContext(client, resolved);
        s.steps.result = r.data;
        try {
          await runSteps(t.after ?? [], s, rctx);
          return await respond(
            t.respond,
            scopeOf(s, { result: r.data }),
            rctx,
            input,
            () => `${JSON.stringify(r.data, null, 2)}\n\n[audit ${r.correlationId}]`,
          );
        } catch (e) {
          return fail((e as Error).message);
        }
      });

    // -------------------------------------------------------------------------------------------------------------
    // query: read-only steps recorded as a local read, answer from the Gatekeeper's result
    // -------------------------------------------------------------------------------------------------------------
    const queryTool = (t: QueryToolSpec) =>
      register(t, fieldsToZod(t.input, settings), async (args, ctx, resolved) => {
        const client = clientOf(server, ctx).info;
        const { intent, input } = split(args);
        const rctx = ruleContext(client, resolved);
        const s = state(input);
        const { result } = await local(ctx, t.name, input, fieldSensitivity(t.input), intent, resolved, async () => {
          await runSteps(t.steps, s, rctx);
          return t.output === undefined ? s.steps : resolveExpr(t.output, scopeOf(s));
        });
        if (result.status !== 'ok') return fail(gateProblem(result));
        try {
          return await respond(t.respond, { input, settings, today: s.today, result: result.data }, rctx, input, () =>
            JSON.stringify(result.data, null, 2),
          );
        } catch (e) {
          return fail((e as Error).message);
        }
      });

    // -------------------------------------------------------------------------------------------------------------
    // propose: steps, then the approval request (or an auto-approved write) for the action
    // -------------------------------------------------------------------------------------------------------------
    const proposeTool = (t: ProposeToolSpec) =>
      register(t, fieldsToZod(t.input, settings), async (args, ctx, resolved) => {
        const client = clientOf(server, ctx).info;
        const { intent, input } = split(args);
        const rctx = ruleContext(client, resolved);
        const a = t.action;
        const texts = a.texts ?? {};
        const s = state(input);
        const { result, value } = await local(
          ctx,
          t.name,
          input,
          fieldSensitivity(t.input),
          intent,
          resolved,
          async () => {
            await runSteps(t.steps, s, rctx);
            const scope = scopeOf(s);
            const checks = a.checks !== undefined ? asChecks(resolveExpr(a.checks, scope)) : s.checks;
            const params = resolveExpr(a.params, scope);
            if (!isRecord(params))
              throw new Error(
                `The action params of ${t.name} do not resolve to an object. Fix "action.params" in app.json.`,
              );
            const evidence = a.evidence !== undefined ? resolveExpr(a.evidence, scope) : { checks };
            const facts = a.facts !== undefined ? resolveExpr(a.facts, scope) : undefined;
            const prepared: Prepared = {
              params,
              evidence: {
                ...(isRecord(evidence) ? evidence : {}),
                ...(a.kind ? { kind: a.kind } : {}),
                app: { id: spec.app.id, version: spec.app.version },
              },
              ...(isRecord(facts) ? { facts: facts as unknown as GateFacts } : {}),
              requiresSecondApproval:
                a.requiresSecondApproval === undefined ? false : truthy(a.requiresSecondApproval, scope),
              checks,
              agent: {
                checks: a.agent?.checks !== undefined ? asChecks(resolveExpr(a.agent.checks, scope)) : checks,
                lines: a.agent?.lines !== undefined ? asLines(resolveExpr(a.agent.lines, scope)) : [],
                view: (() => {
                  const v = a.agent?.view !== undefined ? resolveExpr(a.agent.view, scope) : {};
                  return isRecord(v) ? v : {};
                })(),
                withhold:
                  a.agent?.withholdApproverCount !== undefined ? truthy(a.agent.withholdApproverCount, scope) : false,
              },
            };
            return prepared;
          },
        );
        if (result.status !== 'ok' || !value)
          return fail(`${texts.rejected ?? 'Proposal rejected'}: ${gateProblem(result)}`);
        // The agent's view comes from the Gatekeeper's (pseudonymised) result, never from the raw rule values.
        const agent = (result.data as Prepared).agent;
        const hidden = new Set(a.agent?.hideChecks ?? []);
        const checkLines = agent.checks.filter((c) => !hidden.has(c.id)).map(checkLine);
        const structuredChecks =
          a.agent?.checksDetail === 'summary'
            ? agent.checks.map((c) => ({ id: c.id, label: c.label, status: c.status }))
            : agent.checks;

        const gate = await run(a.target, {
          op: opOf(a.target, a.operation),
          client,
          ...(intent ? { intent } : {}),
          params: value.params,
          requiresSecondApproval: value.requiresSecondApproval,
          evidence: value.evidence,
          ...(value.facts ? { facts: value.facts } : {}),
          ...(a.requireValidDryRun ? { requireValidDryRun: true } : {}),
        });
        const notOpened = texts.notOpened ?? 'Proposal not opened';
        if (gate.status === 'error') return fail(`${notOpened}: ${gate.message}`);
        if (gate.status === 'blocked') return fail(`${notOpened}: ${gateProblem(gate)}`);
        const view = agent.view;
        if (gate.status === 'ok') {
          // An explicit Cedar autoApprove permit matched and the dry run passed: the write ran without a human.
          const policies = gate.autoApprovedBy ?? [];
          const scope: Scope = {
            input,
            settings,
            today: s.today,
            view,
            gate: { policies, documentNumber: gate.documentNumber ?? 'none', correlationId: gate.correlationId },
          };
          return say(
            [
              interpolate(
                texts.autoApproved ?? 'Executed without a human approval under policy {$gate.policies}.',
                scope,
              ),
              `Document number: ${gate.documentNumber ?? 'none'}`,
              ...(checkLines.length ? [texts.checksHeading ?? 'Checks:', ...checkLines] : []),
              `[audit ${gate.correlationId}]`,
            ].join('\n'),
            {
              status: 'ok',
              autoApprovedBy: policies,
              documentNumber: gate.documentNumber ?? '',
              correlationId: gate.correlationId,
              checks: structuredChecks,
              ...view,
            },
          );
        }
        const dry = a.dryRun;
        const dryScope: Scope = { input, settings, today: s.today, view, dryRun: gate.dryRun };
        const passed = !dry ? true : dry.passedWhen ? evaluate(dry.passedWhen, dryScope) : dryRunPassed(gate.dryRun);
        const messages = dry?.messages !== undefined ? resolveExpr(dry.messages, dryScope) : undefined;
        const messageLines =
          dry && Array.isArray(messages)
            ? messages.map((item) => interpolate(dry.messageLine ?? '  {$item}', { ...dryScope, item }))
            : [];
        const scope: Scope = {
          ...dryScope,
          gate: { approvalId: gate.approvalId, approvalUrl: gate.approvalUrl, correlationId: gate.correlationId },
        };
        const approverLine = agent.withhold
          ? (texts.withheldApprover ?? 'Whether one or two approvers are needed is shown on the approval screen only.')
          : value.requiresSecondApproval
            ? (texts.secondApprover ?? 'Two different approvers are required.')
            : '';
        const lines = [
          passed
            ? interpolate(texts.pending ?? 'Not executed yet: a different person must approve this change.', scope)
            : '',
          interpolate(approverLine, scope),
          ...agent.lines,
          ...(dry
            ? [
                interpolate(
                  passed ? (dry.passed ?? 'Dry run: passed (nothing written)') : (dry.failed ?? 'Dry run: FAILED'),
                  scope,
                ),
                ...messageLines,
              ]
            : []),
          ...(checkLines.length ? [texts.checksHeading ?? 'Checks:', ...checkLines] : []),
          `Approval screen: ${gate.approvalUrl}`,
          `approval id: ${gate.approvalId}`,
          passed
            ? a.next
              ? `When it is approved, call ${a.next} with approvalId="${gate.approvalId}". Do not approve it yourself.`
              : 'Do not approve it yourself.'
            : interpolate(
                dry?.failedHint ??
                  'The change cannot be written as it is. The approver sees the failed dry run; ask them to reject this request, then propose a corrected change.',
                scope,
              ),
        ].filter(Boolean);
        const structured: Record<string, unknown> = {
          status: 'pending',
          approvalId: gate.approvalId,
          approvalUrl: gate.approvalUrl,
          ...(agent.withhold ? {} : { requiresSecondApproval: value.requiresSecondApproval }),
          ...(dry
            ? {
                [dry.field ?? 'dryRun']: passed ? 'ok' : 'failed',
                ...(dry.messagesField ? { [dry.messagesField]: Array.isArray(messages) ? messages : [] } : {}),
              }
            : {}),
          checks: structuredChecks,
          ...view,
        };
        return passed ? say(lines.join('\n'), structured) : fail(lines.join('\n'), structured);
      });

    // -------------------------------------------------------------------------------------------------------------
    // apply: an approved write, by approval id, with the approved parameters only
    // -------------------------------------------------------------------------------------------------------------
    const proposersOf = (t: ApplyToolSpec) =>
      spec.tools
        .filter(
          (p): p is ProposeToolSpec =>
            p.kind === 'propose' &&
            p.action.target === t.target &&
            p.action.operation === t.operation &&
            (!t.accepts || (p.action.kind !== undefined && t.accepts.includes(p.action.kind))),
        )
        .map((p) => p.name);

    const applyTool = (t: ApplyToolSpec) =>
      register(t, z.object({ approvalId: ApprovalIdSchema, bridge_intent: IntentSchema }), async (args, ctx) => {
        const approvalId = String(args.approvalId);
        const intent = typeof args.bridge_intent === 'string' && args.bridge_intent ? args.bridge_intent : undefined;
        const op = opOf(t.target, t.operation);
        if (t.accepts) {
          const found = env.approvals.get(approvalId);
          // Only approvals opened by the proposal tools that set an accepted kind (with their checks) run here.
          if (
            found &&
            found.principal === principal.id &&
            found.tool === op.toolName &&
            !t.accepts.includes(String(found.evidence?.kind))
          ) {
            const by = proposersOf(t);
            return fail(
              `Approval ${approvalId} was not opened by ${by.length ? by.join(' or ') : 'a proposal tool of this app'}, so it is not executed. Propose the change with ${by.length > 1 ? 'one of these tools' : 'that tool'}.`,
            );
          }
        }
        const r = await run(t.target, {
          op,
          client: clientOf(server, ctx).info,
          ...(intent ? { intent } : {}),
          params: {},
          approvalId,
        });
        switch (r.status) {
          case 'ok': {
            const scope: Scope = {
              settings,
              data: r.data,
              gate: { documentNumber: r.documentNumber ?? 'none', correlationId: r.correlationId },
            };
            const extra = t.structured ? resolveExpr(t.structured, scope) : {};
            return say(
              [
                interpolate(t.done ?? 'Executed. Document number: {$gate.documentNumber}', scope),
                ...(t.showData ? [JSON.stringify(r.data, null, 2)] : []),
                '',
                `[audit ${r.correlationId}]`,
              ].join('\n'),
              {
                status: 'ok',
                documentNumber: r.documentNumber ?? '',
                ...(isRecord(extra) ? extra : {}),
                correlationId: r.correlationId,
              },
            );
          }
          case 'pending':
            return say(`Still waiting for approval. Approval screen: ${r.approvalUrl}`, {
              status: 'pending',
              approvalId: r.approvalId,
              approvalUrl: r.approvalUrl,
            });
          default:
            return fail(`${gateProblem(r)} Do not retry with different wording; ask a human to review the approval.`);
        }
      });

    for (const t of spec.tools) {
      if (t.kind === 'operation') operationTool(t);
      else if (t.kind === 'query') queryTool(t);
      else if (t.kind === 'propose') proposeTool(t);
      else applyTool(t);
    }
    return server;
  };
}
