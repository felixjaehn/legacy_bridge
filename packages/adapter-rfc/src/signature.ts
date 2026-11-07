/**
 * The `*.rfc.json` signature format: what SE37 shows for a function module (importing / exporting / changing /
 * tables with ABAP types), written down as JSON so no SAP system or SDK is needed to generate a server.
 */
import {
  inferredSemantics,
  BridgeIRSchema,
  SENSITIVITIES,
  sha256,
  TOOL_NAME_RE,
  type Classification,
  type Field,
  type BridgeIR,
  type Operation,
  type TypeRef,
} from '@legacy-bridge/ir';
import * as z from 'zod/v4';
import { ELEMENTARY, IMPLIED_LENGTH, toIrType, type AbapType, type Elementary } from './abap.ts';

const ABAP_NAME = /^[A-Z/][A-Z0-9_/]{0,29}$/;
const abapName = z.string().regex(ABAP_NAME, 'ABAP names are upper case letters, digits, _ or /, max 30 chars');

export const FieldDefSchema = z.object({
  name: abapName,
  /** Elementary ABAP type (CHAR, NUMC, DATS, DEC, ...) or the name of a structure from `structures`. */
  type: z.string().min(1),
  length: z.number().int().positive().optional(),
  decimals: z.number().int().nonnegative().optional(),
  description: z.string().optional(),
  optional: z.boolean().default(false),
  sensitivity: z.enum(SENSITIVITIES).optional(),
});
export type FieldDef = z.infer<typeof FieldDefSchema>;

export const TableDefSchema = z.object({
  name: abapName,
  structure: abapName,
  /** in = only sent, out = only returned, both = sent and returned (SE37 TABLES are both by default). */
  direction: z.enum(['in', 'out', 'both']).default('both'),
  description: z.string().optional(),
  optional: z.boolean().default(true),
});

export const FunctionModuleSchema = z.object({
  functionModule: abapName,
  /** Tool name without the system prefix, `<verb>_<object>`, e.g. "create_purchase_order". Derived if omitted. */
  tool: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, 'tool is snake_case, e.g. create_purchase_order')
    .optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  importing: z.array(FieldDefSchema).default([]),
  exporting: z.array(FieldDefSchema).default([]),
  changing: z.array(FieldDefSchema).default([]),
  tables: z.array(TableDefSchema).default([]),
  /** Importing FLAG parameter that turns the call into a check run without changes, e.g. "TESTRUN". */
  testRun: abapName.optional(),
  /** Exporting parameter that carries the document number of a write, e.g. "EXPPURCHASEORDER". */
  documentNumber: abapName.optional(),
  /** Whether the adapter must call the commit function after a successful write (default: true for writes). */
  commit: z.boolean().optional(),
});
export type FunctionModuleDef = z.infer<typeof FunctionModuleSchema>;

export const RfcSignatureSchema = z.object({
  $schema: z.string().optional(),
  system: z.object({
    id: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,39}$/)
      .optional(),
    name: z.string().min(1),
    description: z.string().optional(),
  }),
  commitFunction: abapName.default('BAPI_TRANSACTION_COMMIT'),
  rollbackFunction: abapName.default('BAPI_TRANSACTION_ROLLBACK'),
  structures: z.record(abapName, z.array(FieldDefSchema).min(1)).default({}),
  functionModules: z.array(FunctionModuleSchema).min(1),
});
export type RfcSignature = z.infer<typeof RfcSignatureSchema>;

export interface RfcParam {
  name: string;
  direction: 'importing' | 'exporting' | 'changing' | 'tables';
  /** For tables: whether the table is sent and/or returned. */
  tableDirection?: 'in' | 'out' | 'both';
  type: AbapType;
}

/** What the adapter needs at call time; stored in the operation binding so ir.json is self-contained. */
export interface RfcBinding {
  protocol: 'rfc';
  kind: 'call';
  functionModule: string;
  commit: boolean;
  commitFunction: string;
  rollbackFunction: string;
  testRun?: string;
  documentNumber?: string;
  params: RfcParam[];
}

export interface ParseOptions {
  systemId?: string;
  sourceFile?: string;
}

const READ_VERBS = new Set(
  'getlist getdetail get getstatus getitems list read display find search existencecheck check'.split(' '),
);
const WRITE_VERBS = new Set('create change save add update post set maintain'.split(' '));
const CRITICAL_VERBS = new Set('delete remove cancel reverse release reject lock unlock'.split(' '));
const VERB_NAMES: Record<string, string> = { getlist: 'list', getdetail: 'get' };

/** Last part of the name without a version suffix: BAPI_PO_CREATE1 → create, BAPI_PO_GETDETAIL1 → getdetail. */
const verbOf = (part: string) => part.replace(/\d+$/, '');

/** Classification from the function module's verb (SAP BAPI naming: BAPI_<OBJECT>_<VERB>). Unknown → critical. */
export function classify(fm: string): { classification: Classification; source: 'inferred' | 'unknown' } {
  const verb = verbOf(fm.toLowerCase().split('_').at(-1) ?? '');
  if (READ_VERBS.has(verb)) return { classification: 'read', source: 'inferred' };
  if (WRITE_VERBS.has(verb)) return { classification: 'write', source: 'inferred' };
  if (CRITICAL_VERBS.has(verb)) return { classification: 'critical', source: 'inferred' };
  return { classification: 'critical', source: 'unknown' };
}

/** BAPI_PO_CREATE1 → create_po, BAPI_INFORECORD_GETLIST → list_inforecord. */
export function deriveTool(fm: string): string {
  const parts = fm
    .toLowerCase()
    .replace(/^\/\w+\//, '')
    .replace(/^(bapi|rfc|z|y)_/, '')
    .split(/[_/]+/)
    .filter(Boolean);
  const last = verbOf(parts.at(-1) ?? 'call');
  const isVerb = READ_VERBS.has(last) || WRITE_VERBS.has(last) || CRITICAL_VERBS.has(last);
  const words = isVerb ? [VERB_NAMES[last] ?? last, ...parts.slice(0, -1)] : ['call', ...parts];
  return words.join('_');
}

const title = (fm: string) =>
  fm
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

class Resolver {
  readonly irTypes: Record<string, TypeRef> = {};
  private readonly structs = new Map<string, AbapType & { kind: 'STRUCT' }>();
  private readonly building = new Set<string>();

  constructor(private readonly sig: RfcSignature) {}

  structure(name: string, where: string): AbapType & { kind: 'STRUCT' } {
    const done = this.structs.get(name);
    if (done) return done;
    const defs = this.sig.structures[name];
    if (!defs)
      throw new Error(`${where} refers to structure ${name}, which is not defined. Add it to "structures" (see SE11).`);
    if (this.building.has(name))
      throw new Error(`Structure ${name} contains itself. RFC structures cannot be recursive.`);
    this.building.add(name);
    const fields = defs.map((f) => ({ name: f.name, type: this.type(f, `${name}-${f.name}`) }));
    this.building.delete(name);
    const s = { kind: 'STRUCT' as const, name, fields };
    this.structs.set(name, s);
    this.irTypes[name] = { kind: 'object', fields: defs.map((f, i) => this.irField(f, fields[i]!.type, false)) };
    return s;
  }

  type(f: FieldDef, where: string): AbapType {
    const t = f.type.toUpperCase();
    if (!(ELEMENTARY as readonly string[]).includes(t)) return this.structure(f.type, where);
    const kind = t as Elementary;
    switch (kind) {
      case 'CHAR':
      case 'NUMC':
      case 'CUKY':
      case 'UNIT':
      case 'LANG': {
        const length = f.length ?? IMPLIED_LENGTH[kind];
        if (!length) throw new Error(`${where} is ${kind} but has no length. Add "length" (SE11 shows it).`);
        return { kind, length };
      }
      case 'DEC':
      case 'CURR':
      case 'QUAN': {
        if (!f.length) throw new Error(`${where} is ${kind} but has no length. Add "length" and "decimals".`);
        const decimals = f.decimals ?? 0;
        if (decimals > f.length) throw new Error(`${where} has more decimals (${decimals}) than digits (${f.length}).`);
        return { kind, length: f.length, decimals };
      }
      default:
        return { kind };
    }
  }

  irField(
    f: { name: string; description?: string; sensitivity?: Field['sensitivity'] },
    t: AbapType,
    required: boolean,
  ): Field {
    const type = toIrType(t);
    const inferred = inferredSemantics(f.name, f.description, type);
    return {
      name: f.name,
      ...(f.description ? { description: f.description } : {}),
      type,
      required,
      key: false,
      // A sensitivity in the signature file is declared by its author and wins over the inference.
      ...(f.sensitivity
        ? { ...inferred, sensitivity: f.sensitivity, sensitivitySource: 'declared' as const }
        : inferred),
    };
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`The RFC signature is not valid JSON (${(e as Error).message}). Fix the file and try again.`, {
      cause: e,
    });
  }
}

/** Validates a `*.rfc.json` document and explains every problem with its path. */
export function readSignature(text: string): RfcSignature {
  const parsed = RfcSignatureSchema.safeParse(parseJson(text));
  if (!parsed.success)
    throw new Error(
      `The RFC signature has problems:\n${parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n')}\nFix them and run bridge generate again.`,
    );
  return parsed.data;
}

export function deriveSystemId(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (/^[a-z]/.test(id) ? id : `rfc-${id}`).slice(0, 40).replace(/-+$/, '') || 'rfc';
}

/** Parses an RFC signature file into Bridge IR. */
export function parseRfcSignature(text: string, opts: ParseOptions = {}): BridgeIR {
  const sig = readSignature(text);
  const systemId = opts.systemId ?? sig.system.id ?? deriveSystemId(sig.system.name);
  const prefix = systemId.replace(/-/g, '_');
  const r = new Resolver(sig);
  const reserved = new Set([sig.commitFunction, sig.rollbackFunction]);
  const used = new Set<string>();
  const operations: Operation[] = [];

  for (const fm of sig.functionModules) {
    const name = fm.functionModule;
    if (reserved.has(name))
      throw new Error(
        `${name} must not be a tool: the adapter calls it itself, and only after a human approved the change. Remove it from "functionModules".`,
      );
    const seen = new Set<string>();
    for (const p of [...fm.importing, ...fm.exporting, ...fm.changing, ...fm.tables]) {
      if (seen.has(p.name)) throw new Error(`${name} has the parameter ${p.name} twice. Parameter names are unique.`);
      seen.add(p.name);
    }
    const params: RfcParam[] = [
      ...fm.importing.map((p) => ({
        name: p.name,
        direction: 'importing' as const,
        type: r.type(p, `${name}.${p.name}`),
      })),
      ...fm.exporting.map((p) => ({
        name: p.name,
        direction: 'exporting' as const,
        type: r.type(p, `${name}.${p.name}`),
      })),
      ...fm.changing.map((p) => ({
        name: p.name,
        direction: 'changing' as const,
        type: r.type(p, `${name}.${p.name}`),
      })),
      ...fm.tables.map((t) => ({
        name: t.name,
        direction: 'tables' as const,
        tableDirection: t.direction,
        type: { kind: 'TABLE' as const, row: r.structure(t.structure, `${name}.${t.name}`) },
      })),
    ];
    if (fm.testRun) {
      const p = fm.importing.find((i) => i.name === fm.testRun);
      if (!p || p.type.toUpperCase() !== 'FLAG')
        throw new Error(`${name}: testRun "${fm.testRun}" must be an importing parameter of type FLAG.`);
    }
    if (fm.documentNumber && !fm.exporting.some((e) => e.name === fm.documentNumber))
      throw new Error(`${name}: documentNumber "${fm.documentNumber}" must be an exporting parameter.`);

    const { classification, source } = classify(name);
    const commit = classification === 'read' ? false : (fm.commit ?? true);
    if (classification === 'read' && fm.commit)
      throw new Error(`${name} reads data but is marked commit: true. Reads are never committed; remove "commit".`);

    const byName = new Map(params.map((p) => [p.name, p]));
    const input: Field[] = [
      ...fm.importing
        .filter((p) => p.name !== fm.testRun)
        .map((p) => r.irField(p, byName.get(p.name)!.type, !p.optional)),
      ...fm.changing.map((p) => r.irField(p, byName.get(p.name)!.type, !p.optional)),
      ...fm.tables.filter((t) => t.direction !== 'out').map((t) => r.irField(t, byName.get(t.name)!.type, !t.optional)),
    ];
    const output: TypeRef = {
      kind: 'object',
      fields: [
        ...fm.exporting.map((p) => r.irField(p, byName.get(p.name)!.type, false)),
        ...fm.changing.map((p) => r.irField(p, byName.get(p.name)!.type, false)),
        ...fm.tables.filter((t) => t.direction !== 'in').map((t) => r.irField(t, byName.get(t.name)!.type, false)),
      ],
    };

    let toolName = `${prefix}_${fm.tool ?? deriveTool(name)}`.slice(0, 64).replace(/_+$/, '');
    if (!TOOL_NAME_RE.test(toolName)) throw new Error(`${name}: tool name ${toolName} is not valid snake_case.`);
    for (let i = 2; used.has(toolName); i++) toolName = `${toolName.slice(0, 60)}_${i}`;
    used.add(toolName);

    const note =
      source === 'unknown'
        ? ' Its effect is unknown until a human classifies it.'
        : classification === 'read'
          ? ''
          : ' Changes data in SAP; committed only after a second person approved it.';
    const binding: RfcBinding = {
      protocol: 'rfc',
      kind: 'call',
      functionModule: name,
      commit,
      commitFunction: sig.commitFunction,
      rollbackFunction: sig.rollbackFunction,
      ...(fm.testRun ? { testRun: fm.testRun } : {}),
      ...(fm.documentNumber ? { documentNumber: fm.documentNumber } : {}),
      params,
    };
    operations.push({
      id: name,
      toolName,
      title: fm.title ?? title(name),
      description: `${fm.description ?? `RFC function module ${name}.`}${note}`,
      classification,
      classificationSource: source,
      input,
      output,
      supportsDryRun: Boolean(fm.testRun),
      binding: binding as unknown as Record<string, unknown>,
    });
  }

  return BridgeIRSchema.parse({
    irVersion: '1',
    system: {
      id: systemId,
      kind: 'rfc',
      name: sig.system.name,
      description: sig.system.description ?? `RFC function modules of ${sig.system.name}`,
      sourceHash: sha256(text),
      ...(opts.sourceFile ? { sourceFile: opts.sourceFile } : {}),
    },
    types: r.irTypes,
    operations,
  });
}
