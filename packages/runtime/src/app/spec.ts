/**
 * The app spec (`app.json`): one declarative file per app with its targets, policies, settings, profile and tools.
 * Validated by AppSpecSchema; the JSON Schema of it is committed as packages/runtime/app.schema.json.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as z from 'zod/v4';
import { CONDITION_KEYS, type Condition } from './conditions.ts';

/** Same rule as `bridge new app <name>`: lower case, digits and dashes, 3 to 40 characters. */
export const APP_NAME_RE = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;
/** MCP tool names of app tools: snake case, e.g. `records_propose_change`. */
export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{2,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SETTINGS_REF_RE = /^\$settings(\.[A-Za-z0-9_-]+)+$/;

const LightSchema = z.enum(['green', 'amber', 'red']);
const SensitivitySchema = z.enum(['public', 'internal', 'personal', 'secret']);

/** Any JSON value: a literal, a `$` reference or an expression function (see conditions.ts). */
const ExprSchema = z.unknown().describe('A literal, a $ reference such as "$steps.prepared.params" or an expression');

const operands = z.tuple([ExprSchema, ExprSchema]);

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.boolean(),
    z.strictObject({ eq: operands }),
    z.strictObject({ ne: operands }),
    z.strictObject({ lt: operands }),
    z.strictObject({ lte: operands }),
    z.strictObject({ gt: operands }),
    z.strictObject({ gte: operands }),
    z.strictObject({ in: operands }),
    z.strictObject({ exists: ExprSchema }),
    z.strictObject({ all: z.array(ConditionSchema) }),
    z.strictObject({ any: z.array(ConditionSchema) }),
    z.strictObject({ not: ConditionSchema }),
    z.strictObject({ anyCheck: LightSchema }),
  ]),
) as z.ZodType<Condition>;

const BoundSchema = z.union([
  z.number(),
  z.string().regex(SETTINGS_REF_RE, 'must be a number or a reference such as "$settings.maxItems"'),
]);

export const FIELD_TYPES = ['string', 'number', 'integer', 'boolean', 'date', 'enum', 'array', 'object'] as const;

export interface TypeSpec {
  type: (typeof FIELD_TYPES)[number];
  description?: string | undefined;
  /** Regular expression a string must match (whole value: anchor it with ^ and $). */
  pattern?: string | undefined;
  /** Strings: length; numbers: value; arrays: item count. A number or "$settings.<name>". */
  min?: number | string | undefined;
  max?: number | string | undefined;
  /** Allowed values of an enum. */
  enum?: string[] | undefined;
  /** Item type of an array. */
  items?: TypeSpec | undefined;
  /** Fields of an object. */
  fields?: FieldSpec[] | undefined;
  /** Sensitivity of the value in the audit log and the PII Guard (local app steps). */
  sensitivity?: z.infer<typeof SensitivitySchema> | undefined;
}

export interface FieldSpec extends TypeSpec {
  name: string;
  optional?: boolean | undefined;
  default?: unknown;
}

const typeShape = () => ({
  type: z.enum(FIELD_TYPES),
  description: z.string().max(500).optional(),
  pattern: z.string().optional(),
  min: BoundSchema.optional(),
  max: BoundSchema.optional(),
  enum: z.array(z.string()).min(1).optional(),
  items: TypeSpecSchema.optional(),
  fields: z.array(FieldSpecSchema).optional(),
  sensitivity: SensitivitySchema.optional(),
});

export const TypeSpecSchema: z.ZodType<TypeSpec> = z.lazy(() => z.strictObject(typeShape())) as z.ZodType<TypeSpec>;

export const FieldSpecSchema: z.ZodType<FieldSpec> = z.lazy(() =>
  z.strictObject({
    name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/, 'must be a field name such as "orderNumber"'),
    ...typeShape(),
    optional: z.boolean().optional(),
    default: z.unknown().optional(),
  }),
) as z.ZodType<FieldSpec>;

const ReadStepSchema = z.strictObject({
  read: z.strictObject({
    target: z.string().min(1).describe('Target id from "targets"'),
    operation: z.string().min(1).describe('Tool name of a read operation in the target IR'),
    params: z.record(z.string(), ExprSchema).optional(),
    as: z.string().min(1),
  }),
});
const RuleStepSchema = z.strictObject({
  rule: z.string().min(1).describe('Name of a function in the rules module'),
  as: z.string().min(1).optional(),
});
const RequireStepSchema = z.strictObject({
  require: z.strictObject({
    that: ConditionSchema,
    otherwise: z.string().min(1).describe('Plain-English rejection; {$input.x} references are filled in'),
  }),
});
const CheckStepSchema = z.strictObject({
  check: z.strictObject({
    id: z.string().min(1),
    label: z.string().min(1),
    when: ConditionSchema.optional(),
    status: LightSchema,
    reason: z.string().min(1),
    otherwise: z.strictObject({ status: LightSchema, reason: z.string().min(1) }).optional(),
  }),
});

export const StepSchema = z.union([ReadStepSchema, RuleStepSchema, RequireStepSchema, CheckStepSchema]);
export type Step = z.infer<typeof StepSchema>;

const LinesSchema = z.strictObject({
  each: ExprSchema.describe('A list, e.g. "$result.rows"'),
  line: z.string().describe('Text per item; {$item.x} references the item'),
  empty: z.string().optional().describe('Text when the list is empty'),
});

const RespondSchema = z.strictObject({
  text: z.string().optional(),
  lines: LinesSchema.optional(),
  rule: z.string().min(1).optional().describe('Rule that returns { text, structured? } from the result'),
  structured: ExprSchema.optional(),
});

const toolBase = {
  name: z.string().regex(TOOL_NAME_RE, 'must be a snake_case tool name such as "records_find_record"'),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  /** Appends the runtime's placeholder note to the description. */
  placeholderNote: z.boolean().optional(),
};

const OperationToolSchema = z.strictObject({
  ...toolBase,
  kind: z.literal('operation'),
  input: z.array(FieldSpecSchema).default([]),
  target: z.string().min(1),
  operation: z.string().min(1),
  params: z.record(z.string(), ExprSchema).optional(),
  after: z.array(StepSchema).optional(),
  respond: RespondSchema.optional(),
});

const QueryToolSchema = z.strictObject({
  ...toolBase,
  kind: z.literal('query'),
  input: z.array(FieldSpecSchema).default([]),
  steps: z.array(StepSchema).min(1),
  output: ExprSchema.optional(),
  respond: RespondSchema.optional(),
});

const DryRunSchema = z.strictObject({
  field: z.string().min(1).optional(),
  passedWhen: ConditionSchema.optional(),
  passed: z.string().optional(),
  failed: z.string().optional(),
  messages: ExprSchema.optional(),
  messagesField: z.string().min(1).optional(),
  messageLine: z.string().optional(),
  failedHint: z.string().optional(),
});

const ActionSchema = z.strictObject({
  target: z.string().min(1),
  operation: z.string().min(1).describe('Tool name of the write operation in the target IR'),
  kind: z.string().min(1).optional().describe('Evidence kind recorded on the approval; apply tools accept by kind'),
  params: ExprSchema,
  evidence: ExprSchema.optional(),
  facts: ExprSchema.optional(),
  requiresSecondApproval: ExprSchema.optional(),
  requireValidDryRun: z.boolean().optional(),
  checks: ExprSchema.optional(),
  next: z.string().regex(TOOL_NAME_RE).optional(),
  agent: z
    .strictObject({
      checks: ExprSchema.optional(),
      lines: ExprSchema.optional(),
      view: ExprSchema.optional(),
      withholdApproverCount: ExprSchema.optional(),
      checksDetail: z.enum(['full', 'summary']).optional(),
      hideChecks: z.array(z.string()).optional(),
    })
    .optional(),
  dryRun: DryRunSchema.optional(),
  texts: z
    .strictObject({
      pending: z.string().optional(),
      secondApprover: z.string().optional(),
      withheldApprover: z.string().optional(),
      checksHeading: z.string().optional(),
      autoApproved: z.string().optional(),
      rejected: z.string().optional(),
      notOpened: z.string().optional(),
    })
    .optional(),
});

const ProposeToolSchema = z.strictObject({
  ...toolBase,
  kind: z.literal('propose'),
  input: z.array(FieldSpecSchema).default([]),
  steps: z.array(StepSchema).default([]),
  action: ActionSchema,
});

const ApplyToolSchema = z.strictObject({
  ...toolBase,
  kind: z.literal('apply'),
  target: z.string().min(1),
  operation: z.string().min(1),
  accepts: z.array(z.string().min(1)).min(1).optional(),
  done: z.string().optional(),
  showData: z.boolean().optional(),
  structured: z.record(z.string(), ExprSchema).optional(),
});

export const ToolSpecSchema = z.discriminatedUnion('kind', [
  OperationToolSchema,
  QueryToolSchema,
  ProposeToolSchema,
  ApplyToolSchema,
]);
export type ToolSpec = z.infer<typeof ToolSpecSchema>;
export type OperationToolSpec = z.infer<typeof OperationToolSchema>;
export type QueryToolSpec = z.infer<typeof QueryToolSchema>;
export type ProposeToolSpec = z.infer<typeof ProposeToolSchema>;
export type ApplyToolSpec = z.infer<typeof ApplyToolSchema>;

const TargetSchema = z.strictObject({
  dir: z.string().min(1).describe('Generated server directory (bridge generate), relative to app.json'),
  kind: z.string().min(1).optional().describe('Expected system kind (odata, soap, rfc, copybook)'),
  adapter: z.record(z.string(), z.unknown()).default({}),
  adapterBaseDir: z
    .string()
    .min(1)
    .optional()
    .describe('Directory the adapter resolves relative paths and modules from, relative to app.json'),
  expose: z
    .union([z.enum(['reads', 'none']), z.array(z.string().min(1))])
    .default('none')
    .describe('Generated tools served as they are'),
});

const AppSpecObject = z.strictObject({
  $schema: z.string().optional(),
  specVersion: z.literal(1),
  app: z.strictObject({
    id: z.string().regex(APP_NAME_RE, 'must be lower case letters, digits and dashes (3 to 40 characters)'),
    version: z.string().regex(SEMVER_RE, 'must be a version such as 1.0.0'),
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(2000),
    profile: z.enum(['read-write', 'read-only']).default('read-write'),
    approvalUrl: z
      .url()
      .optional()
      .describe(
        'Base URL of the approval screen of this app (BRIDGE_APPROVAL_URL overrides it; default http://localhost:4747)',
      ),
    system: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,62}$/)
      .optional()
      .describe("Cedar and audit system of the app's own tools (default: the app id)"),
  }),
  targets: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,62}$/), TargetSchema),
  policies: z.array(z.string().min(1)).default([]),
  settings: z.record(z.string(), z.unknown()).default({}),
  knownValues: z.array(z.string()).default([]),
  tools: z.array(ToolSpecSchema).default([]),
});

/** Rules that need the whole spec (references between tools and targets, the read-only profile). */
function crossCheck(spec: z.infer<typeof AppSpecObject>, ctx: z.RefinementCtx): void {
  const issue = (path: Array<string | number>, message: string) => ctx.addIssue({ code: 'custom', path, message });
  const targets = Object.keys(spec.targets);
  const hasTarget = (t: string) => targets.includes(t);
  if (!targets.length) issue(['targets'], 'an app needs at least one target');
  spec.knownValues.forEach((t, i) => {
    if (!hasTarget(t)) issue(['knownValues', i], `names the unknown target "${t}"`);
  });
  const names = new Set<string>();
  const kinds = new Set<string>();
  for (const t of spec.tools) if (t.kind === 'propose' && t.action.kind) kinds.add(t.action.kind);
  const applyTools = new Set(spec.tools.filter((t) => t.kind === 'apply').map((t) => t.name));
  const steps = (where: Array<string | number>, list: Step[] | undefined) =>
    (list ?? []).forEach((s, i) => {
      if ('read' in s && !hasTarget(s.read.target))
        issue([...where, i, 'read', 'target'], `names the unknown target "${s.read.target}"`);
    });
  const fields = (where: Array<string | number>, list: TypeSpec[] | undefined) =>
    (list ?? []).forEach((f, i) => typeCheck([...where, i], f));
  const typeCheck = (where: Array<string | number>, f: TypeSpec) => {
    if (f.pattern !== undefined) {
      try {
        new RegExp(f.pattern);
      } catch {
        issue([...where, 'pattern'], `"${f.pattern}" is not a valid regular expression`);
      }
    }
    if (f.type === 'enum' && !f.enum?.length) issue([...where, 'enum'], 'an enum field needs a list of values');
    if (f.type === 'array' && !f.items) issue([...where, 'items'], 'an array field needs an item type');
    if (f.type === 'object' && !f.fields) issue([...where, 'fields'], 'an object field needs its fields');
    if (f.items) typeCheck([...where, 'items'], f.items);
    if (f.fields) fields([...where, 'fields'], f.fields);
    const bad = (b: number | string | undefined) =>
      typeof b === 'string' && !Object.hasOwn(spec.settings, b.split('.')[1]!);
    if (bad(f.min)) issue([...where, 'min'], `references the unknown setting ${String(f.min)}`);
    if (bad(f.max)) issue([...where, 'max'], `references the unknown setting ${String(f.max)}`);
  };
  spec.tools.forEach((t, i) => {
    const at = ['tools', i];
    if (names.has(t.name)) issue([...at, 'name'], `the tool name "${t.name}" is used twice`);
    names.add(t.name);
    if (t.kind !== 'apply') fields([...at, 'input'], t.input);
    if (t.kind !== 'apply' && t.input.some((f) => f.name === 'bridge_intent'))
      issue([...at, 'input'], 'bridge_intent is added by the template; do not declare it');
    if ((t.kind === 'operation' || t.kind === 'apply') && !hasTarget(t.target))
      issue([...at, 'target'], `names the unknown target "${t.target}"`);
    if (t.kind === 'operation') steps([...at, 'after'], t.after);
    if (t.kind === 'query') steps([...at, 'steps'], t.steps);
    if (t.kind === 'propose') {
      steps([...at, 'steps'], t.steps);
      if (!hasTarget(t.action.target))
        issue([...at, 'action', 'target'], `names the unknown target "${t.action.target}"`);
      if (t.action.next && !applyTools.has(t.action.next))
        issue([...at, 'action', 'next'], `names "${t.action.next}", which is not an apply tool of this spec`);
    }
    if (t.kind === 'apply') {
      (t.accepts ?? []).forEach((k, j) => {
        if (!kinds.has(k))
          issue([...at, 'accepts', j], `accepts the evidence kind "${k}", which no propose tool of this spec sets`);
      });
      // Without accepts, apply runs any approval of its operation; that is only safe when one tool can open one.
      const openers = [
        ...spec.tools
          .filter((p) => p.kind === 'propose' && p.action.target === t.target && p.action.operation === t.operation)
          .map((p) => p.name),
        ...(Array.isArray(spec.targets[t.target]?.expose) &&
        (spec.targets[t.target]!.expose as string[]).includes(t.operation)
          ? [t.operation]
          : []),
      ];
      if (!t.accepts && openers.length > 1)
        issue(
          [...at, 'accepts'],
          `${openers.join(', ')} can all open an approval for ${t.operation}; set "accepts" to the evidence kinds (action.kind) this tool may run`,
        );
    }
    if (spec.app.profile === 'read-only' && (t.kind === 'propose' || t.kind === 'apply'))
      issue(
        [...at, 'kind'],
        `a read-only app cannot have ${t.kind} tools; remove "${t.name}" or set app.profile to "read-write"`,
      );
  });
}

export const AppSpecSchema = AppSpecObject.superRefine(crossCheck);
export type AppSpec = z.infer<typeof AppSpecSchema>;
export type AppSpecInput = z.input<typeof AppSpecSchema>;

/** The Cedar and audit system of the app's own tools. */
export const appSystem = (spec: AppSpec): string => spec.app.system ?? spec.app.id;

const pathText = (path: ReadonlyArray<PropertyKey>): string =>
  path.reduce<string>((s, p) => (typeof p === 'number' ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)), '') ||
  '(top level)';

/** Validates a parsed app spec; errors name the file and the JSON path of every problem. */
export function parseAppSpec(json: unknown, file = 'app.json'): AppSpec {
  const r = AppSpecSchema.safeParse(json);
  if (r.success) return r.data;
  const lines = r.error.issues.map((i) => `  - ${pathText(i.path)}: ${i.message}`);
  throw new Error(`${file} is not a valid app spec. Fix these entries and try again:\n${lines.join('\n')}`);
}

export interface LoadedAppSpec {
  file: string;
  /** Directory of the spec file; relative paths in the spec resolve against it. */
  dir: string;
  spec: AppSpec;
}

/** Reads and validates an app spec file. */
export function loadAppSpec(file: string): LoadedAppSpec {
  const abs = resolve(file);
  if (!existsSync(abs)) throw new Error(`No app spec at ${abs}. Create it with \`bridge new app <name>\`.`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(abs, 'utf8'));
  } catch (e) {
    throw new Error(`${abs} is not valid JSON (${(e as Error).message}). Fix the syntax and try again.`, {
      cause: e,
    });
  }
  return { file: abs, dir: dirname(abs), spec: parseAppSpec(json, abs) };
}

/** The JSON Schema of AppSpecSchema, as committed in packages/runtime/app.schema.json. */
export function appSpecJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(AppSpecObject, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
}

/** Condition operator names, for documentation and editors. */
export const CONDITION_OPERATORS: readonly string[] = CONDITION_KEYS;
