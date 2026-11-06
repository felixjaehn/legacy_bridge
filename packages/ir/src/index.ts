/**
 * Necro-IR – the single intermediate model every legacy format is translated into.
 * See .kiro/specs/necro-ir for requirements.
 */
import { createHash } from 'node:crypto';
import * as z from 'zod/v4';

export const CLASSIFICATIONS = ['read', 'write', 'critical'] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

export const SENSITIVITIES = ['public', 'internal', 'personal', 'secret'] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

export type TypeRef =
  | { kind: 'string'; maxLength?: number; format?: 'date' | 'datetime' | 'decimal' | 'guid' | 'time' }
  | { kind: 'integer'; min?: number; max?: number }
  | { kind: 'number'; precision?: number; scale?: number }
  | { kind: 'boolean' }
  | { kind: 'ref'; name: string }
  | { kind: 'array'; items: TypeRef; maxItems?: number }
  | { kind: 'object'; fields: Field[] };

export interface Field {
  name: string;
  title?: string;
  description?: string;
  type: TypeRef;
  required: boolean;
  key: boolean;
  sensitivity: Sensitivity;
}

export const TypeRefSchema: z.ZodType<TypeRef> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('string'),
      maxLength: z.number().int().positive().optional(),
      format: z.enum(['date', 'datetime', 'decimal', 'guid', 'time']).optional(),
    }),
    z.object({ kind: z.literal('integer'), min: z.number().optional(), max: z.number().optional() }),
    z.object({
      kind: z.literal('number'),
      precision: z.number().int().positive().optional(),
      scale: z.number().int().nonnegative().optional(),
    }),
    z.object({ kind: z.literal('boolean') }),
    z.object({ kind: z.literal('ref'), name: z.string().min(1) }),
    z.object({ kind: z.literal('array'), items: TypeRefSchema, maxItems: z.number().int().positive().optional() }),
    z.object({ kind: z.literal('object'), fields: z.array(FieldSchema) }),
  ]),
) as z.ZodType<TypeRef>;

export const FieldSchema: z.ZodType<Field> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    title: z.string().optional(),
    description: z.string().optional(),
    type: TypeRefSchema,
    required: z.boolean().default(false),
    key: z.boolean().default(false),
    sensitivity: z.enum(SENSITIVITIES).default('internal'),
  }),
) as z.ZodType<Field>;

/** Anything that is not a known classification becomes `critical` (Req 2.1). */
const ClassificationSchema = z.preprocess(
  (v) => ((CLASSIFICATIONS as readonly unknown[]).includes(v) ? v : 'critical'),
  z.enum(CLASSIFICATIONS),
);

export const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;

export const OperationSchema = z.object({
  id: z.string().min(1),
  toolName: z.string().regex(TOOL_NAME_RE, 'tool names must be snake_case, start with a letter, max 64 chars'),
  title: z.string(),
  description: z.string(),
  classification: ClassificationSchema,
  classificationSource: z.enum(['inferred', 'confirmed', 'unknown']).default('unknown'),
  input: z.array(FieldSchema),
  output: TypeRefSchema,
  paging: z
    .object({ style: z.enum(['skiptoken', 'offset', 'cursor']), defaultPageSize: z.number().int().positive() })
    .optional(),
  supportsDryRun: z.boolean().default(false),
  binding: z.record(z.string(), z.unknown()).default({}),
});
export type Operation = z.infer<typeof OperationSchema>;

export const SystemSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/, 'system ids are lowercase, max 40 chars'),
  kind: z.enum(['odata', 'soap', 'rfc', 'copybook', 'echo']),
  name: z.string().min(1),
  description: z.string().optional(),
  sourceHash: z.string().regex(/^[0-9a-f]{64}$/, 'sourceHash must be a SHA-256 hex digest'),
  sourceFile: z.string().optional(),
});
export type SystemInfo = z.infer<typeof SystemSchema>;

export const NecroIRSchema = z.object({
  irVersion: z.literal('1'),
  system: SystemSchema,
  types: z.record(z.string(), TypeRefSchema).default({}),
  operations: z.array(OperationSchema),
});
export type NecroIR = z.infer<typeof NecroIRSchema>;

/** Unknown classification source always means critical (Req 2.2). */
export function effectiveClassification(
  op: Pick<Operation, 'classification' | 'classificationSource'>,
): Classification {
  return op.classificationSource === 'unknown' ? 'critical' : op.classification;
}

const PERSONAL =
  /(iban|bank|account.?holder|email|e.?mail|phone|mobile|fax|tax.?(id|number)|vat|birth|salary|wage|passport|social.?security|ssn|personal|private)/i;
const SECRET = /(password|passwd|secret|pin\b|token|credential)/i;

/** Name/label heuristic shared by all parsers: personal or secret data must be marked so the Gatekeeper masks it. */
export function guessSensitivity(name: string, label?: string): Sensitivity {
  const s = `${name} ${label ?? ''}`;
  if (SECRET.test(s)) return 'secret';
  if (PERSONAL.test(s)) return 'personal';
  return 'internal';
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

const MAX_REF_DEPTH = 4;

function typeToZod(ir: NecroIR, t: TypeRef, depth = 0): z.ZodType {
  switch (t.kind) {
    case 'string': {
      let s = z.string();
      if (t.maxLength) s = s.max(t.maxLength);
      if (t.format === 'date') s = s.regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
      if (t.format === 'decimal') s = s.regex(/^-?\d+(\.\d+)?$/, 'expected a decimal number as string');
      return s;
    }
    case 'integer': {
      let n = z.number().int();
      if (t.min !== undefined) n = n.min(t.min);
      if (t.max !== undefined) n = n.max(t.max);
      return n;
    }
    case 'number':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'array': {
      const a = z.array(typeToZod(ir, t.items, depth));
      return t.maxItems ? a.max(t.maxItems) : a;
    }
    case 'object':
      return fieldsToZod(ir, t.fields, depth);
    case 'ref': {
      const target = ir.types[t.name];
      if (!target || depth >= MAX_REF_DEPTH) return z.unknown();
      return typeToZod(ir, target, depth + 1);
    }
  }
}

function fieldsToZod(ir: NecroIR, fields: Field[], depth: number): z.ZodObject {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    let s = typeToZod(ir, f.type, depth);
    const desc = [f.title, f.description].filter(Boolean).join(' – ');
    if (desc) s = s.describe(desc);
    shape[f.name] = f.required ? s : s.optional();
  }
  return z.object(shape);
}

/** Zod input schema for an operation, including paging parameters (Req 3.1, 3.3). */
export function toZodInput(ir: NecroIR, op: Operation): z.ZodObject {
  let schema = fieldsToZod(ir, op.input, 0);
  if (op.paging) {
    schema = schema.extend({
      cursor: z.string().optional().describe('Opaque cursor from the previous page'),
      pageSize: z.number().int().min(1).max(500).optional().describe(`Default ${op.paging.defaultPageSize}`),
    });
  }
  return schema;
}

/** JSON Schema for an operation's tool input (Req 3.1, 3.2). */
export function toToolInputSchema(ir: NecroIR, op: Operation): Record<string, unknown> {
  return z.toJSONSchema(toZodInput(ir, op)) as Record<string, unknown>;
}

/** JSON Schema of the IR document itself. */
export function irJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(NecroIRSchema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
}

export type ValidationResult = { ok: true; ir: NecroIR } | { ok: false; problems: string[] };

function collectRefs(t: TypeRef, out: string[]): void {
  if (t.kind === 'ref') out.push(t.name);
  else if (t.kind === 'array') collectRefs(t.items, out);
  else if (t.kind === 'object') for (const f of t.fields) collectRefs(f.type, out);
}

function duplicateToolNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  const problems: string[] = [];
  names.forEach((n, i) => {
    const prev = seen.get(n);
    if (prev !== undefined)
      problems.push(`operations.${i}.toolName: duplicate tool name "${n}" (also operations.${prev})`);
    else seen.set(n, i);
  });
  return problems;
}

/** Validates an IR document and returns path-prefixed problems in plain English (Req 4.2, 4.3). */
export function validateIR(input: unknown): ValidationResult {
  const parsed = NecroIRSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    const ops = (input as { operations?: Array<{ toolName?: unknown }> } | null)?.operations;
    if (Array.isArray(ops)) problems.push(...duplicateToolNames(ops.map((o) => String(o?.toolName ?? ''))));
    return { ok: false, problems };
  }
  const ir = parsed.data;
  const problems: string[] = duplicateToolNames(ir.operations.map((o) => o.toolName));
  ir.operations.forEach((op, i) => {
    const refs: string[] = [];
    collectRefs(op.output, refs);
    for (const f of op.input) collectRefs(f.type, refs);
    for (const r of refs) if (!ir.types[r]) problems.push(`operations.${i}: unknown type "${r}"`);
  });
  for (const [name, t] of Object.entries(ir.types)) {
    const refs: string[] = [];
    collectRefs(t, refs);
    for (const r of refs) if (!ir.types[r]) problems.push(`types.${name}: unknown type "${r}"`);
  }
  return problems.length ? { ok: false, problems } : { ok: true, ir };
}

/** Counts operations per effective classification – used for CLI summaries. */
export function summarize(ir: NecroIR): Record<Classification, number> {
  const out: Record<Classification, number> = { read: 0, write: 0, critical: 0 };
  for (const op of ir.operations) out[effectiveClassification(op)]++;
  return out;
}
