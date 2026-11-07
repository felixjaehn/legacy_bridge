/**
 * Bridge IR – the single intermediate model every legacy format is translated into.
 * See .kiro/specs/bridge-ir for requirements.
 */
import { createHash } from 'node:crypto';
import * as z from 'zod/v4';

export const CLASSIFICATIONS = ['read', 'write', 'critical'] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

export const SENSITIVITIES = ['public', 'internal', 'personal', 'secret'] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

/** What a field's value *is*. Drives masking, pseudonym prefixes and the data map (see .kiro/specs/data-understanding). */
export const DATA_CATEGORIES = [
  'person-identifier',
  'person-name',
  'contact',
  'address',
  'bank-account',
  'payment-card',
  'compensation',
  'tax-id',
  'social-security-id',
  'birth-date',
  'health',
  'credential',
  'amount',
  'currency',
  'unit',
  'quantity',
  'date',
  'identifier',
  'text',
  'other',
] as const;
export type DataCategory = (typeof DATA_CATEGORIES)[number];

/** Who decided a field's sensitivity. Absent means `inferred`. */
export const SENSITIVITY_SOURCES = ['inferred', 'declared', 'confirmed'] as const;
export type SensitivitySource = (typeof SENSITIVITY_SOURCES)[number];

export interface FieldSemantics {
  /** Name of the sibling field holding the unit of measure for this value. */
  unitField?: string;
  /** Name of the sibling field holding the currency for this amount. */
  currencyField?: string;
  /** Raw `sap:semantics` value from the description. */
  sapSemantics?: string;
}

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
  category?: DataCategory;
  semantics?: FieldSemantics;
  sensitivitySource?: SensitivitySource;
  /** 0..1 – how sure the inference is. Below CONFIDENCE_THRESHOLD an unconfirmed field counts as personal. */
  confidence?: number;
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
    // Optional without defaults: old ir.json files parse and roundtrip unchanged.
    category: z.enum(DATA_CATEGORIES).optional(),
    semantics: z
      .object({
        unitField: z.string().min(1).optional(),
        currencyField: z.string().min(1).optional(),
        sapSemantics: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    sensitivitySource: z.enum(SENSITIVITY_SOURCES).optional(),
    confidence: z.number().min(0).max(1).optional(),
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

export const BridgeIRSchema = z.object({
  irVersion: z.literal('1'),
  system: SystemSchema,
  types: z.record(z.string(), TypeRefSchema).default({}),
  operations: z.array(OperationSchema),
});
export type BridgeIR = z.infer<typeof BridgeIRSchema>;

/** Unknown classification source always means critical (Req 2.2). */
export function effectiveClassification(
  op: Pick<Operation, 'classification' | 'classificationSource'>,
): Classification {
  return op.classificationSource === 'unknown' ? 'critical' : op.classification;
}

const PERSONAL =
  /(iban|bank|account.?holder|email|e.?mail|phone|mobile|fax|tax.?(id|number)|vat|birth|salary|wage|passport|social.?security|ssn|personal|private)/i;
const SECRET = /(password|passwd|secret|pin\b|token|credential)/i;

/** The stricter of two sensitivities (public < internal < personal < secret). */
export function stricterSensitivity(a: Sensitivity, b: Sensitivity): Sensitivity {
  return SENSITIVITIES.indexOf(a) >= SENSITIVITIES.indexOf(b) ? a : b;
}

/** Below this confidence an unconfirmed field is treated as at least `personal` (unknown means strict). */
export const CONFIDENCE_THRESHOLD = 0.6;

export interface FieldInference {
  category: DataCategory;
  sensitivity: Sensitivity;
  confidence: number;
  source: 'inferred' | 'declared';
}

export interface FieldHints {
  /** Raw `sap:semantics` value (e.g. `email;type=work`). */
  sapSemantics?: string;
  /** The field is (part of) the record key. */
  key?: boolean;
}

/** `sap:semantics` values (vCard / iCalendar based) → category and sensitivity. Declared by the description. */
export const SAP_SEMANTICS: Readonly<Record<string, [DataCategory, Sensitivity]>> = {
  email: ['contact', 'personal'],
  tel: ['contact', 'personal'],
  url: ['contact', 'personal'],
  name: ['person-name', 'personal'],
  givenname: ['person-name', 'personal'],
  middlename: ['person-name', 'personal'],
  familyname: ['person-name', 'personal'],
  nickname: ['person-name', 'personal'],
  honorific: ['person-name', 'personal'],
  suffix: ['person-name', 'personal'],
  photo: ['person-identifier', 'personal'],
  bday: ['birth-date', 'personal'],
  street: ['address', 'personal'],
  city: ['address', 'personal'],
  region: ['address', 'personal'],
  zip: ['address', 'personal'],
  country: ['address', 'personal'],
  pobox: ['address', 'personal'],
  note: ['text', 'personal'],
  org: ['other', 'internal'],
  'org-unit': ['other', 'internal'],
  'org-role': ['other', 'internal'],
  title: ['other', 'internal'],
  'currency-code': ['currency', 'internal'],
  'unit-of-measure': ['unit', 'internal'],
  fiscalyear: ['date', 'internal'],
  fiscalperiod: ['date', 'internal'],
  yearmonthday: ['date', 'internal'],
};

type Rule = [RegExp, DataCategory, Sensitivity, number];

/** Matched against the words of name + label. First match wins; personal and secret rules come first. */
const WORD_RULES: Rule[] = [
  [
    /\b(password|passwd|passphrase|secret|pin|token|credentials?|api ?key|private ?key|cvv|cvc)\b/,
    'credential',
    'secret',
    0.95,
  ],
  [/\b(iban|bic|swift|bank\w*|account ?holder|account ?number|acct)\b/, 'bank-account', 'personal', 0.95],
  [/\b(card ?number|credit ?card|pan)\b/, 'payment-card', 'personal', 0.9],
  [/\b(ssn|social ?security\w*|national ?(id|insurance)|insurance ?number)\b/, 'social-security-id', 'personal', 0.95],
  [/\b(tax ?(id|number|no|code)|vat ?(id|number|no|reg\w*))\b/, 'tax-id', 'personal', 0.9],
  [/\b(birth\w*|dob|bday)\b/, 'birth-date', 'personal', 0.9],
  [
    /\b(salary|salaries|wages?|payroll|bonus|compensation|remuneration|pay ?grade|gross ?pay|net ?pay|pay ?rate|hourly ?rate)\b/,
    'compensation',
    'personal',
    0.9,
  ],
  [/\b(health|medical|diagnosis|sick ?leave|sickness|disability|illness)\b/, 'health', 'personal', 0.85],
  [/\b(e ?mail|phone|telephone|tel|mobile|fax)\b/, 'contact', 'personal', 0.9],
  [
    /\b(passport\w*|id ?card|personnel ?(no|number)|employee ?(id|no|number)|pernr|user ?name|login)\b/,
    'person-identifier',
    'personal',
    0.85,
  ],
  // A user id (who created or changed a record) identifies a person.
  [
    /\b((created|changed|modified|approved|released) ?by( ?user)?|user ?id|user)\b/,
    'person-identifier',
    'personal',
    0.75,
  ],
  [
    /\b(first ?name|last ?name|given ?name|family ?name|surname|full ?name|middle ?name|maiden ?name|nickname|contact ?person|employee ?name|customer ?name|person ?name|holder ?name)\b/,
    'person-name',
    'personal',
    0.85,
  ],
  [
    /\b(street|house ?(no|number)|postal ?code|post ?code|zip( ?code)?|city|address|addr|po ?box)\b/,
    'address',
    'personal',
    0.8,
  ],
  [
    /\b(file|host|server|service|material|product|article|plant|company|organi[sz]ation|org|country|domain|system|table|field|type|class|object|program|report|tool|operation|attribute|parameter|entity|display|short|long|group|category|brand|item|project) ?name\d*\b/,
    'text',
    'internal',
    0.7,
  ],
  // A bare "name" may be a person or a company: personal, but a human should confirm.
  [/\bname\d*\b/, 'person-name', 'personal', 0.5],
  // Free text can carry anything, including personal data.
  [/\b(notes?|comments?|remarks?|memo|free ?text)\b/, 'text', 'internal', 0.5],
];

/** Matched against the last words of the name only (the head noun decides: "UnitPrice" is an amount). */
const HEAD_RULES: Rule[] = [
  [/(currency|curr|waers|cuky)( (code|key))?$/, 'currency', 'internal', 0.9],
  [/(quantity|qty|count|menge|pieces|weight|kg)$/, 'quantity', 'internal', 0.85],
  [
    /(amount|amt|price|cost|costs|value|total|net|gross|balance|fee|charge|sum|limit|revenue|sales)$/,
    'amount',
    'internal',
    0.8,
  ],
  [/(unit|uom|meins|unit of measure)$/, 'unit', 'internal', 0.85],
  [/(date|time|timestamp|datetime)$/, 'date', 'internal', 0.8],
  [/(id|key|number|no|nr|num|ref|code|guid|uuid)$/, 'identifier', 'internal', 0.75],
];

/** "BANK-IBAN" → "bank iban", "EMailAddress" → "e mail address". */
function words(s: string | undefined): string {
  return (s ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase();
}

function legacyGuess(name: string, label?: string): Sensitivity {
  const s = `${name} ${label ?? ''}`;
  if (SECRET.test(s)) return 'secret';
  if (PERSONAL.test(s)) return 'personal';
  return 'internal';
}

function byWords(
  name: string,
  label: string | undefined,
  type: TypeRef | undefined,
  hints: FieldHints,
): FieldInference {
  const all = `${words(name)} | ${words(label)}`;
  for (const [re, category, sensitivity, confidence] of WORD_RULES)
    if (re.test(all)) return { category, sensitivity, confidence, source: 'inferred' };
  const head = words(name);
  for (const [re, category, sensitivity, confidence] of HEAD_RULES)
    if (re.test(head)) return { category, sensitivity, confidence, source: 'inferred' };
  const format = type?.kind === 'string' ? type.format : undefined;
  if (format === 'date' || format === 'datetime' || format === 'time')
    return { category: 'date', sensitivity: 'internal', confidence: 0.9, source: 'inferred' };
  if (hints.key) return { category: 'identifier', sensitivity: 'internal', confidence: 0.75, source: 'inferred' };
  if (type?.kind === 'boolean')
    return { category: 'other', sensitivity: 'internal', confidence: 0.8, source: 'inferred' };
  return { category: 'other', sensitivity: 'internal', confidence: 0.7, source: 'inferred' };
}

/**
 * What a field means, from its name, label, type and description annotations (pure).
 * Annotations win (`declared`, confidence 1). The legacy regex heuristic stays as a safety net, so the result is
 * never weaker than `guessSensitivity` used to be.
 */
export function inferField(name: string, label?: string, type?: TypeRef, hints: FieldHints = {}): FieldInference {
  const sem = hints.sapSemantics?.split(';')[0]?.trim().toLowerCase();
  const declared = sem ? SAP_SEMANTICS[sem] : undefined;
  if (declared) return { category: declared[0], sensitivity: declared[1], confidence: 1, source: 'declared' };
  const r = byWords(name, label, type, hints);
  const legacy = legacyGuess(name, label);
  if (SENSITIVITIES.indexOf(legacy) <= SENSITIVITIES.indexOf(r.sensitivity)) return r;
  return {
    category: legacy === 'secret' && r.category === 'other' ? 'credential' : r.category,
    sensitivity: legacy,
    confidence: CONFIDENCE_THRESHOLD,
    source: 'inferred',
  };
}

/** Name/label heuristic shared by all parsers: personal or secret data must be marked so the Gatekeeper masks it. */
export function guessSensitivity(name: string, label?: string): Sensitivity {
  return inferField(name, label).sensitivity;
}

/** Field properties a parser sets from `inferField` (spread into a Field). */
export function inferredSemantics(
  name: string,
  label?: string,
  type?: TypeRef,
  hints: FieldHints = {},
): Pick<Field, 'category' | 'sensitivity' | 'sensitivitySource' | 'confidence'> {
  const r = inferField(name, label, type, hints);
  return { category: r.category, sensitivity: r.sensitivity, sensitivitySource: r.source, confidence: r.confidence };
}

/**
 * The sensitivity the runtime enforces. Declared or human-confirmed fields keep their value. Everything else is
 * never weaker than a fresh inference, and below CONFIDENCE_THRESHOLD it is at least `personal`.
 */
export function effectiveSensitivity(
  f: Pick<Field, 'name' | 'type' | 'sensitivity'> &
    Partial<Pick<Field, 'title' | 'key' | 'semantics' | 'sensitivitySource' | 'confidence'>>,
): Sensitivity {
  const source = f.sensitivitySource ?? 'inferred';
  if (source !== 'inferred') return f.sensitivity;
  const inf = inferField(f.name, f.title, f.type, {
    ...(f.semantics?.sapSemantics ? { sapSemantics: f.semantics.sapSemantics } : {}),
    ...(f.key ? { key: true } : {}),
  });
  const base = stricterSensitivity(f.sensitivity, inf.sensitivity);
  const confidence = f.confidence ?? inf.confidence;
  return confidence < CONFIDENCE_THRESHOLD ? stricterSensitivity(base, 'personal') : base;
}

export interface OperationField {
  /** `input.<name>` or `output.<name>[.<child>…]` (arrays and refs are transparent). */
  path: string;
  direction: 'input' | 'output';
  field: Field;
}

/** Every field an operation reads or returns, with its path. Refs are followed once per operation (cycle-safe). */
export function operationFields(
  ir: Pick<BridgeIR, 'types'>,
  op: Pick<Operation, 'input' | 'output'>,
): OperationField[] {
  const out: OperationField[] = [];
  const seen = new Set<string>();
  const walkType = (t: TypeRef | undefined, prefix: string, direction: 'input' | 'output'): void => {
    if (!t) return;
    if (t.kind === 'ref') {
      if (seen.has(t.name)) return;
      seen.add(t.name);
      return walkType(ir.types[t.name], prefix, direction);
    }
    if (t.kind === 'array') return walkType(t.items, prefix, direction);
    if (t.kind === 'object') for (const f of t.fields) walkField(f, prefix, direction);
  };
  const walkField = (f: Field, prefix: string, direction: 'input' | 'output'): void => {
    const path = `${prefix}.${f.name}`;
    out.push({ path, direction, field: f });
    walkType(f.type, path, direction);
  };
  for (const f of op.input) walkField(f, 'input', 'input');
  walkType(op.output, 'output', 'output');
  return out;
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

const MAX_REF_DEPTH = 4;

function typeToZod(ir: BridgeIR, t: TypeRef, depth = 0): z.ZodType {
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

function fieldsToZod(ir: BridgeIR, fields: Field[], depth: number): z.ZodObject {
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
export function toZodInput(ir: BridgeIR, op: Operation): z.ZodObject {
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
export function toToolInputSchema(ir: BridgeIR, op: Operation): Record<string, unknown> {
  return z.toJSONSchema(toZodInput(ir, op)) as Record<string, unknown>;
}

/** JSON Schema of the IR document itself. */
export function irJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(BridgeIRSchema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
}

export type ValidationResult = { ok: true; ir: BridgeIR } | { ok: false; problems: string[] };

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
  const parsed = BridgeIRSchema.safeParse(input);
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
export function summarize(ir: BridgeIR): Record<Classification, number> {
  const out: Record<Classification, number> = { read: 0, write: 0, critical: 0 };
  for (const op of ir.operations) out[effectiveClassification(op)]++;
  return out;
}
