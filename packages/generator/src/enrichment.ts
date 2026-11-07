/**
 * Enrichment: the Interface Analyst agent *proposes* tool names, descriptions, classifications and field semantics in
 * `enrichment.proposed.json`; only a human confirms them into `enrichment.confirmed.json`.
 * A proposal never changes the IR. Until a human confirms, `classificationSource: "unknown"` stays critical and
 * low-confidence fields stay personal (see effectiveSensitivity).
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AuditLog } from '@legacy-bridge/audit-log';
import {
  CLASSIFICATIONS,
  CONFIDENCE_THRESHOLD,
  DATA_CATEGORIES,
  BridgeIRSchema,
  SENSITIVITIES,
  TOOL_NAME_RE,
  effectiveClassification,
  effectiveSensitivity,
  inferField,
  operationFields,
  sha256,
  validateIR,
  type Classification,
  type DataCategory,
  type Field,
  type BridgeIR,
  type Operation,
  type Sensitivity,
  type TypeRef,
} from '@legacy-bridge/ir';
import * as z from 'zod/v4';

export const PROPOSAL_FILE = 'enrichment.proposed.json';
export const CONFIRMED_FILE = 'enrichment.confirmed.json';

const HEX64 = /^[0-9a-f]{64}$/;

/** `input.<name>` or `output.<name>[.<child>…]`, as listed by operationFields. */
export const FIELD_PATH_RE = /^(input|output)(\.[A-Za-z_][\w-]*)+$/;

/** The Interface Analyst's suggestion for one field. Never carries a source or a confirmer. */
export const FieldProposalSchema = z
  .object({
    path: z.string().regex(FIELD_PATH_RE, 'path must look like input.<field> or output.<field>[.<child>]'),
    category: z.enum(DATA_CATEGORIES).optional(),
    sensitivity: z.enum(SENSITIVITIES).optional(),
    rationale: z.string().max(1000).optional(),
  })
  .strict();
export type FieldProposal = z.infer<typeof FieldProposalSchema>;

/** One suggestion of the Interface Analyst. `.strict()` refuses keys like `classificationSource` or `confirmedBy`. */
export const ProposalEntrySchema = z
  .object({
    id: z.string().min(1),
    toolName: z
      .string()
      .regex(TOOL_NAME_RE, 'tool names must be snake_case, start with a letter, max 64 chars')
      .optional(),
    title: z.string().min(1).max(120).optional(),
    description: z.string().min(1).max(1000).optional(),
    classification: z.enum(CLASSIFICATIONS).optional(),
    rationale: z.string().max(1000).optional(),
    fields: z.array(FieldProposalSchema).max(1000).optional(),
  })
  .strict();
export type ProposalEntry = z.infer<typeof ProposalEntrySchema>;

export const EnrichmentProposalSchema = z
  .object({
    system: z.string().min(1),
    sourceHash: z.string().regex(HEX64, 'sourceHash must be the SHA-256 of the description (copy it from ir.json)'),
    proposedBy: z.string().min(1).default('interface-analyst'),
    operations: z.array(ProposalEntrySchema),
  })
  .strict();
export type EnrichmentProposal = z.infer<typeof EnrichmentProposalSchema>;

export const ConfirmationSchema = z
  .object({
    id: z.string().min(1),
    /** Fingerprint of the operation's shape; a changed operation needs a new confirmation. */
    fingerprint: z.string().regex(HEX64),
    classification: z.enum(CLASSIFICATIONS),
    toolName: z.string().regex(TOOL_NAME_RE).optional(),
    title: z.string().min(1).max(120).optional(),
    description: z.string().min(1).max(1000).optional(),
    /** What the agent proposed (for "agent proposed X, human set Y"). */
    proposedClassification: z.enum(CLASSIFICATIONS).optional(),
    confirmedBy: z.string().min(1),
    confirmedAt: z.string().min(1),
  })
  .strict();
export type Confirmation = z.infer<typeof ConfirmationSchema>;

/** A person confirmed what one field means. Applied on top of the parsed IR on every generate run. */
export const FieldConfirmationSchema = z
  .object({
    operation: z.string().min(1),
    path: z.string().regex(FIELD_PATH_RE),
    /** SHA-256 of the field's name and type; a changed field needs a new confirmation. */
    fieldFingerprint: z.string().regex(HEX64),
    category: z.enum(DATA_CATEGORIES),
    sensitivity: z.enum(SENSITIVITIES),
    proposedCategory: z.enum(DATA_CATEGORIES).optional(),
    proposedSensitivity: z.enum(SENSITIVITIES).optional(),
    confirmedBy: z.string().min(1),
    confirmedAt: z.string().min(1),
  })
  .strict();
export type FieldConfirmation = z.infer<typeof FieldConfirmationSchema>;

export const ConfirmationsFileSchema = z.object({
  system: z.string().min(1),
  confirmations: z.array(ConfirmationSchema),
  fields: z.array(FieldConfirmationSchema).optional(),
});
export type ConfirmationsFile = z.infer<typeof ConfirmationsFileSchema>;

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  return v;
}

/** Field properties that describe meaning, not shape. Confirming them must not invalidate an operation confirmation. */
const SEMANTIC_KEYS = new Set(['sensitivity', 'category', 'semantics', 'sensitivitySource', 'confidence']);

function withoutSemantics(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutSemantics);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => !SEMANTIC_KEYS.has(k))
        .map(([k, x]) => [k, withoutSemantics(x)]),
    );
  return v;
}

/**
 * SHA-256 over what the operation *does* (id, input, output, binding, paging, dry run), not over its naming or the
 * meaning of its fields.
 */
export function operationFingerprint(op: Operation): string {
  const { id, input, output, binding, paging, supportsDryRun } = op;
  return sha256(
    JSON.stringify(
      sortKeys({
        id,
        input: withoutSemantics(input),
        output: withoutSemantics(output),
        binding,
        paging: paging ?? null,
        supportsDryRun,
      }),
    ),
  );
}

/** SHA-256 over a field's name and type (without the semantics of nested fields). */
export function fieldFingerprint(f: Pick<Field, 'name' | 'type'>): string {
  return sha256(JSON.stringify(sortKeys({ name: f.name, type: withoutSemantics(f.type) })));
}

/**
 * The field object at `path` (e.g. `output.BankDetails.Iban`) inside `ir`, following refs and arrays.
 * Returns the object itself, so a confirmation on a shared type applies to every operation using it.
 */
export function findField(ir: BridgeIR, op: Pick<Operation, 'input' | 'output'>, path: string): Field | undefined {
  const [root, ...names] = path.split('.');
  if ((root !== 'input' && root !== 'output') || !names.length) return undefined;
  const fieldsOf = (t: TypeRef | undefined, depth = 0): Field[] => {
    if (!t || depth > 8) return [];
    if (t.kind === 'ref') return fieldsOf(ir.types[t.name], depth + 1);
    if (t.kind === 'array') return fieldsOf(t.items, depth + 1);
    return t.kind === 'object' ? t.fields : [];
  };
  let candidates = root === 'input' ? op.input : fieldsOf(op.output);
  let found: Field | undefined;
  for (const n of names) {
    found = candidates.find((f) => f.name === n);
    if (!found) return undefined;
    candidates = fieldsOf(found.type);
  }
  return found;
}

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');

/** Parses a proposal and explains in plain English what is wrong. */
export function parseProposal(json: unknown): EnrichmentProposal {
  const r = EnrichmentProposalSchema.safeParse(json);
  if (!r.success)
    throw new Error(
      `${PROPOSAL_FILE} is not a valid proposal (${issues(r.error)}). The Interface Analyst may only suggest toolName, title, description, classification, rationale and fields (path, category, sensitivity, rationale) per operation id.`,
    );
  return r.data;
}

export function readProposal(dir: string): EnrichmentProposal | undefined {
  const f = join(dir, PROPOSAL_FILE);
  return existsSync(f) ? parseProposal(JSON.parse(readFileSync(f, 'utf8'))) : undefined;
}

export function readConfirmations(dir: string): ConfirmationsFile | undefined {
  const f = join(dir, CONFIRMED_FILE);
  if (!existsSync(f)) return undefined;
  const r = ConfirmationsFileSchema.safeParse(JSON.parse(readFileSync(f, 'utf8')));
  if (!r.success) throw new Error(`${f} is not valid (${issues(r.error)}). Fix or delete it, then confirm again.`);
  return r.data;
}

/** Latest valid confirmation per operation id (stale ones, whose operation changed, are ignored). */
export function activeConfirmations(ir: BridgeIR, file: ConfirmationsFile | undefined): Map<string, Confirmation> {
  const out = new Map<string, Confirmation>();
  if (!file) return out;
  const fp = new Map(ir.operations.map((o) => [o.id, operationFingerprint(o)]));
  for (const c of file.confirmations) if (fp.get(c.id) === c.fingerprint) out.set(c.id, c);
  return out;
}

/**
 * Applies human confirmations to an IR (pure): operation confirmations first, then field confirmations whose field
 * fingerprint still matches. Unconfirmed operations and fields keep their parsed values.
 */
export function applyConfirmations(ir: BridgeIR, file: ConfirmationsFile | undefined): BridgeIR {
  const active = activeConfirmations(ir, file);
  const withOps: BridgeIR = active.size
    ? {
        ...ir,
        operations: ir.operations.map((op) => {
          const c = active.get(op.id);
          if (!c) return op;
          return {
            ...op,
            ...(c.toolName ? { toolName: c.toolName } : {}),
            ...(c.title ? { title: c.title } : {}),
            ...(c.description ? { description: c.description } : {}),
            classification: c.classification,
            classificationSource: 'confirmed' as const,
          };
        }),
      }
    : ir;
  const fieldConfirmations = file?.fields ?? [];
  if (!fieldConfirmations.length) return withOps;
  const next = structuredClone(withOps);
  for (const fc of fieldConfirmations) {
    const op = next.operations.find((o) => o.id === fc.operation);
    const f = op ? findField(next, op, fc.path) : undefined;
    if (!f || fieldFingerprint(f) !== fc.fieldFingerprint) continue;
    f.category = fc.category;
    f.sensitivity = fc.sensitivity;
    f.sensitivitySource = 'confirmed';
    f.confidence = 1;
  }
  return next;
}

export interface ReviewRow {
  op: Operation;
  effective: Classification;
  proposal?: ProposalEntry;
  confirmation?: Confirmation;
}

/** What the assistant and `bridge enrich show` display: current state plus the agent's suggestion. */
export function reviewRows(
  ir: BridgeIR,
  proposal: EnrichmentProposal | undefined,
  confirmations: ConfirmationsFile | undefined,
): { rows: ReviewRow[]; stale: boolean; unknownIds: string[] } {
  const active = activeConfirmations(ir, confirmations);
  const ids = new Set(ir.operations.map((o) => o.id));
  const rows = ir.operations.map((op) => {
    const p = proposal?.operations.find((x) => x.id === op.id);
    const c = active.get(op.id);
    return {
      op,
      effective: effectiveClassification(op),
      ...(p ? { proposal: p } : {}),
      ...(c ? { confirmation: c } : {}),
    };
  });
  return {
    rows,
    stale: Boolean(proposal && proposal.sourceHash !== ir.system.sourceHash),
    unknownIds: (proposal?.operations ?? []).map((x) => x.id).filter((id) => !ids.has(id)),
  };
}

export interface ConfirmInput {
  id: string;
  /** The classification the human sets. Omit to accept the agent's proposal (an error if there is none). */
  classification?: Classification;
  /** Accept the agent's suggested tool name, title and description too. */
  acceptNaming?: boolean;
  confirmedBy: string;
  at?: string;
}

export interface ConfirmResult {
  ir: BridgeIR;
  confirmation: Confirmation;
  /** "agent proposed X, human set Y" */
  message: string;
}

const NON_HUMAN = /^(interface-analyst|auditor|agent|kiro|bridge-operator)$/i;

function assertHuman(who: string, proposal: EnrichmentProposal | undefined, what: string): void {
  if (!who) throw new Error(`Say who confirms (a person, e.g. --by bob). Agents cannot confirm ${what}.`);
  if (NON_HUMAN.test(who) || (proposal && who === proposal.proposedBy))
    throw new Error(`"${who}" is an agent. A human must confirm ${what}; sign in as a person and try again.`);
}

/**
 * A human confirms one operation: writes enrichment.confirmed.json and re-applies all confirmations to ir.json.
 * The parsed IR is the base; confirmations are layered on top, so `bridge generate` can always rebuild the same result.
 */
export function confirmOperation(
  dir: string,
  input: ConfirmInput,
  o: { book?: AuditLog; render?: (ir: BridgeIR) => void } = {},
): ConfirmResult {
  const who = input.confirmedBy.trim();
  const proposal = readProposal(dir);
  assertHuman(who, proposal, 'classifications');
  const irFile = join(dir, 'ir.json');
  if (!existsSync(irFile)) throw new Error(`No ir.json in ${dir}. Run \`bridge generate <description>\` first.`);
  const current = BridgeIRSchema.parse(JSON.parse(readFileSync(irFile, 'utf8')));
  const op = current.operations.find((x) => x.id === input.id);
  if (!op) throw new Error(`No operation "${input.id}" in ${irFile}. Use an id from \`bridge enrich show\`.`);
  const suggestion =
    proposal && proposal.sourceHash === current.system.sourceHash
      ? proposal.operations.find((x) => x.id === input.id)
      : undefined;
  const classification = input.classification ?? suggestion?.classification;
  if (!classification)
    throw new Error(`Operation "${input.id}" has no proposed classification. Choose one: read, write or critical.`);

  const file: ConfirmationsFile = readConfirmations(dir) ?? { system: current.system.id, confirmations: [] };
  // Naming accepted earlier stays unless the human accepts the agent's naming now.
  const naming = input.acceptNaming ? suggestion : activeConfirmations(current, file).get(op.id);
  const confirmation: Confirmation = {
    id: op.id,
    fingerprint: operationFingerprint(op),
    classification,
    ...(naming?.toolName ? { toolName: naming.toolName } : {}),
    ...(naming?.title ? { title: naming.title } : {}),
    ...(naming?.description ? { description: naming.description } : {}),
    ...(suggestion?.classification ? { proposedClassification: suggestion.classification } : {}),
    confirmedBy: who,
    confirmedAt: input.at ?? new Date().toISOString(),
  };
  const nextFile: ConfirmationsFile = { ...file, confirmations: [...file.confirmations, confirmation] };
  const next = applyConfirmations(current, nextFile);
  const v = validateIR(next);
  if (!v.ok)
    throw new Error(`The confirmation would make ir.json invalid: ${v.problems.join('; ')}. Nothing was changed.`);

  const before = effectiveClassification(op);
  const proposed = suggestion?.classification;
  const message = `${proposed ? `agent proposed ${proposed}` : 'no agent proposal'}, ${who} set ${classification} (was ${before}${op.classificationSource === 'unknown' ? ', unconfirmed' : ''})`;
  // Audit first (fail-closed): no entry, no change.
  o.book?.append({
    kind: 'event',
    correlationId: randomUUID(),
    system: current.system.id,
    descriptionHash: current.system.sourceHash,
    tool: next.operations.find((x) => x.id === op.id)!.toolName,
    principal: who,
    data: {
      type: 'classification-confirmed',
      operation: op.id,
      proposed: proposed ?? null,
      set: classification,
      previous: before,
      message,
    },
  });
  writeFileSync(join(dir, CONFIRMED_FILE), `${JSON.stringify(nextFile, null, 2)}\n`);
  writeFileSync(irFile, `${JSON.stringify(next, null, 2)}\n`);
  o.render?.(next);
  return { ir: next, confirmation, message };
}

export interface ConfirmFieldInput {
  /** Operation id the path is relative to. */
  operation: string;
  /** e.g. `output.Iban` or `input.Iban`. */
  path: string;
  /** What the human sets. Omit both to accept the agent's proposal for this field. */
  category?: DataCategory;
  sensitivity?: Sensitivity;
  confirmedBy: string;
  at?: string;
}

export interface ConfirmFieldResult {
  ir: BridgeIR;
  confirmation: FieldConfirmation;
  /** "agent proposed X, human set Y" */
  message: string;
}

const RANK = (s: Sensitivity) => SENSITIVITIES.indexOf(s);

/**
 * A human confirms what one field means: writes enrichment.confirmed.json and re-applies all confirmations to
 * ir.json. Relaxing a field below its effective sensitivity needs an explicit `sensitivity`; accepting the agent's
 * proposal alone never makes a field less strict. Audited before anything is written (fail-closed).
 */
export function confirmField(
  dir: string,
  input: ConfirmFieldInput,
  o: { book?: AuditLog; render?: (ir: BridgeIR) => void } = {},
): ConfirmFieldResult {
  const who = input.confirmedBy.trim();
  const proposal = readProposal(dir);
  assertHuman(who, proposal, 'field semantics');
  const irFile = join(dir, 'ir.json');
  if (!existsSync(irFile)) throw new Error(`No ir.json in ${dir}. Run \`bridge generate <description>\` first.`);
  const current = BridgeIRSchema.parse(JSON.parse(readFileSync(irFile, 'utf8')));
  const op = current.operations.find((x) => x.id === input.operation);
  if (!op) throw new Error(`No operation "${input.operation}" in ${irFile}. Use an id from \`bridge enrich show\`.`);
  const field = findField(current, op, input.path);
  if (!field) {
    const paths = operationFields(current, op).map((x) => x.path);
    throw new Error(
      `No field "${input.path}" in operation "${op.id}". Use one of: ${paths.slice(0, 12).join(', ')}${paths.length > 12 ? ', …' : ''}.`,
    );
  }
  const suggestion =
    proposal && proposal.sourceHash === current.system.sourceHash
      ? proposal.operations.find((x) => x.id === op.id)?.fields?.find((x) => x.path === input.path)
      : undefined;
  if (!input.category && !input.sensitivity && !suggestion?.category && !suggestion?.sensitivity)
    throw new Error(
      `There is no proposal for this field (${op.id} ${input.path}). Set --category and/or --sensitivity yourself.`,
    );
  const before = effectiveSensitivity(field);
  const previousCategory = field.category ?? inferField(field.name, field.title, field.type).category;
  const category = input.category ?? suggestion?.category ?? previousCategory;
  const sensitivity = input.sensitivity ?? suggestion?.sensitivity ?? before;
  if (input.sensitivity === undefined && RANK(sensitivity) < RANK(before))
    throw new Error(
      `The agent proposes ${sensitivity} for ${input.path}, which is less strict than the current ${before}. ` +
        `If you really want to relax it, say so explicitly: --sensitivity ${sensitivity}. Nothing was changed.`,
    );

  const confirmation: FieldConfirmation = {
    operation: op.id,
    path: input.path,
    fieldFingerprint: fieldFingerprint(field),
    category,
    sensitivity,
    ...(suggestion?.category ? { proposedCategory: suggestion.category } : {}),
    ...(suggestion?.sensitivity ? { proposedSensitivity: suggestion.sensitivity } : {}),
    confirmedBy: who,
    confirmedAt: input.at ?? new Date().toISOString(),
  };
  const file: ConfirmationsFile = readConfirmations(dir) ?? { system: current.system.id, confirmations: [] };
  const nextFile: ConfirmationsFile = { ...file, fields: [...(file.fields ?? []), confirmation] };
  const next = applyConfirmations(current, nextFile);
  const v = validateIR(next);
  if (!v.ok)
    throw new Error(`The confirmation would make ir.json invalid: ${v.problems.join('; ')}. Nothing was changed.`);

  const source = field.sensitivitySource ?? 'inferred';
  const proposed = suggestion
    ? `agent proposed ${suggestion.category ?? previousCategory}/${suggestion.sensitivity ?? before}`
    : 'no agent proposal';
  const was = `${previousCategory}/${before}, ${source}${field.confidence !== undefined && source === 'inferred' ? ` ${field.confidence}` : ''}`;
  const message = `${proposed}, ${who} set ${category}/${sensitivity} (was ${was})`;
  // Audit first (fail-closed): no entry, no change. Only metadata, never field values.
  o.book?.append({
    kind: 'event',
    correlationId: randomUUID(),
    system: current.system.id,
    descriptionHash: current.system.sourceHash,
    tool: op.toolName,
    principal: who,
    data: {
      type: 'field-semantics-confirmed',
      operation: op.id,
      path: input.path,
      proposed: suggestion
        ? { category: suggestion.category ?? null, sensitivity: suggestion.sensitivity ?? null }
        : null,
      set: { category, sensitivity },
      previous: {
        category: previousCategory,
        sensitivity: before,
        source,
        confidence: field.confidence ?? null,
      },
      message,
    },
  });
  writeFileSync(join(dir, CONFIRMED_FILE), `${JSON.stringify(nextFile, null, 2)}\n`);
  writeFileSync(irFile, `${JSON.stringify(next, null, 2)}\n`);
  o.render?.(next);
  return { ir: next, confirmation, message };
}

export interface FieldReviewRow {
  operation: Operation;
  path: string;
  field: Field;
  effective: Sensitivity;
  proposal?: FieldProposal;
  /** Inferred (not declared, not confirmed) and either sensitive or below the confidence threshold. */
  needsReview: boolean;
}

/** Fields a human should look at, plus every field the agent made a proposal for. */
export function fieldReviewRows(ir: BridgeIR, proposal: EnrichmentProposal | undefined): FieldReviewRow[] {
  const rows: FieldReviewRow[] = [];
  const fresh = proposal && proposal.sourceHash === ir.system.sourceHash ? proposal : undefined;
  for (const op of ir.operations) {
    const proposed = fresh?.operations.find((x) => x.id === op.id)?.fields ?? [];
    for (const { path, field } of operationFields(ir, op)) {
      const p = proposed.find((x) => x.path === path);
      const effective = effectiveSensitivity(field);
      const needsReview = needsHumanReview(field);
      if (p || needsReview)
        rows.push({ operation: op, path, field, effective, ...(p ? { proposal: p } : {}), needsReview });
    }
  }
  return rows;
}

/** Inferred fields that are sensitive or uncertain: these are the ones a human should confirm. */
export function needsHumanReview(field: Field): boolean {
  if ((field.sensitivitySource ?? 'inferred') !== 'inferred') return false;
  const e = effectiveSensitivity(field);
  return e === 'personal' || e === 'secret' || (field.confidence ?? 1) < CONFIDENCE_THRESHOLD;
}
