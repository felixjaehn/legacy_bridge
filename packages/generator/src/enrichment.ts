/**
 * Enrichment: the Archaeologist agent *proposes* tool names, descriptions and classifications in
 * `enrichment.proposed.json`; only a human confirms them into `enrichment.confirmed.json`.
 * A proposal never changes the IR. Until a human confirms, `classificationSource: "unknown"` stays critical.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BookOfTheDead } from '@necro/book-of-the-dead';
import {
  CLASSIFICATIONS,
  NecroIRSchema,
  TOOL_NAME_RE,
  effectiveClassification,
  sha256,
  validateIR,
  type Classification,
  type NecroIR,
  type Operation,
} from '@necro/ir';
import * as z from 'zod/v4';

export const PROPOSAL_FILE = 'enrichment.proposed.json';
export const CONFIRMED_FILE = 'enrichment.confirmed.json';

const HEX64 = /^[0-9a-f]{64}$/;

/** One suggestion of the Archaeologist. `.strict()` refuses keys like `classificationSource` or `confirmedBy`. */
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
  })
  .strict();
export type ProposalEntry = z.infer<typeof ProposalEntrySchema>;

export const EnrichmentProposalSchema = z
  .object({
    system: z.string().min(1),
    sourceHash: z.string().regex(HEX64, 'sourceHash must be the SHA-256 of the description (copy it from ir.json)'),
    proposedBy: z.string().min(1).default('archaeologist'),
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

export const ConfirmationsFileSchema = z.object({
  system: z.string().min(1),
  confirmations: z.array(ConfirmationSchema),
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

/** SHA-256 over what the operation *does* (id, input, output, binding, paging, dry run), not over its naming. */
export function operationFingerprint(op: Operation): string {
  const { id, input, output, binding, paging, supportsDryRun } = op;
  return sha256(JSON.stringify(sortKeys({ id, input, output, binding, paging: paging ?? null, supportsDryRun })));
}

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');

/** Parses a proposal and explains in plain English what is wrong. */
export function parseProposal(json: unknown): EnrichmentProposal {
  const r = EnrichmentProposalSchema.safeParse(json);
  if (!r.success)
    throw new Error(
      `${PROPOSAL_FILE} is not a valid proposal (${issues(r.error)}). The Archaeologist may only suggest toolName, title, description, classification and rationale per operation id.`,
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
export function activeConfirmations(ir: NecroIR, file: ConfirmationsFile | undefined): Map<string, Confirmation> {
  const out = new Map<string, Confirmation>();
  if (!file) return out;
  const fp = new Map(ir.operations.map((o) => [o.id, operationFingerprint(o)]));
  for (const c of file.confirmations) if (fp.get(c.id) === c.fingerprint) out.set(c.id, c);
  return out;
}

/** Applies human confirmations to an IR (pure). Unconfirmed operations keep their parsed classification source. */
export function applyConfirmations(ir: NecroIR, file: ConfirmationsFile | undefined): NecroIR {
  const active = activeConfirmations(ir, file);
  if (!active.size) return ir;
  return {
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
  };
}

export interface ReviewRow {
  op: Operation;
  effective: Classification;
  proposal?: ProposalEntry;
  confirmation?: Confirmation;
}

/** What the assistant and `necro enrich show` display: current state plus the agent's suggestion. */
export function reviewRows(
  ir: NecroIR,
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
  ir: NecroIR;
  confirmation: Confirmation;
  /** "agent proposed X, human set Y" */
  message: string;
}

const NON_HUMAN = /^(archaeologist|auditor|agent|kiro|necro-operator)$/i;

/**
 * A human confirms one operation: writes enrichment.confirmed.json and re-applies all confirmations to ir.json.
 * The parsed IR is the base; confirmations are layered on top, so `necro summon` can always rebuild the same result.
 */
export function confirmOperation(
  dir: string,
  input: ConfirmInput,
  o: { book?: BookOfTheDead; render?: (ir: NecroIR) => void } = {},
): ConfirmResult {
  const who = input.confirmedBy.trim();
  if (!who) throw new Error('Say who confirms (a person, e.g. --by bob). Agents cannot confirm classifications.');
  const proposal = readProposal(dir);
  if (NON_HUMAN.test(who) || (proposal && who === proposal.proposedBy))
    throw new Error(`"${who}" is an agent. A human must confirm classifications; sign in as a person and try again.`);
  const irFile = join(dir, 'ir.json');
  if (!existsSync(irFile)) throw new Error(`No ir.json in ${dir}. Run \`necro summon <description>\` first.`);
  const current = NecroIRSchema.parse(JSON.parse(readFileSync(irFile, 'utf8')));
  const op = current.operations.find((x) => x.id === input.id);
  if (!op) throw new Error(`No operation "${input.id}" in ${irFile}. Use an id from \`necro enrich show\`.`);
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
