/**
 * Build flow of a console project: the eight stages from the uploaded interface description to the first audited
 * call, each with its real artifact read from the project folder and its Audit log. No fake progress: every status
 * is derived from state on disk. `flowStatusJson` is what the page polls; it carries statuses and counts only.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { AuditLog, type Entry } from '@legacy-bridge/audit-log';
import { buildDataMap, type DataMap, type DataMapProbe } from '@legacy-bridge/generator';
import { KillSwitch, PolicyEngine, probePermits, type PolicyAction } from '@legacy-bridge/gatekeeper';
import { effectiveClassification, operationFields, type BridgeIR, type Classification } from '@legacy-bridge/ir';
import { loadTarget, statePaths } from '@legacy-bridge/runtime';
import { stopwatchFor, type Stopwatch } from './assistant.tsx';
import { chainStatus, readChain, type ChainLight } from './audit.ts';
import type { ProjectRecord, ProjectStore } from './projects.ts';

export const STAGE_IDS = [
  'description',
  'ir',
  'classified',
  'data',
  'policy',
  'tools',
  'endpoint',
  'first-call',
] as const;
export type StageId = (typeof STAGE_IDS)[number];

export const FLOW_STATUSES = ['done', 'needs-human', 'waiting', 'not-started'] as const;
export type FlowStatus = (typeof FLOW_STATUSES)[number];

/** Status as words: colour never carries the meaning alone. */
export const STATUS_TEXT: Record<FlowStatus, string> = {
  done: 'done',
  'needs-human': 'needs a human',
  waiting: 'waiting',
  'not-started': 'not started',
};

export const KIND_LABEL: Record<BridgeIR['system']['kind'], string> = {
  odata: 'OData $metadata',
  soap: 'WSDL',
  rfc: 'RFC signature',
  copybook: 'COBOL copybook',
  echo: 'Echo description',
};

export interface FirstCall {
  tool: string;
  correlationId: string;
  intentAt?: string;
  outcomeAt: string;
  outcomeStatus: string;
  policies: string[];
}

/** Everything the build flow shows, read from the project folder and its Audit log. */
export interface FlowState {
  project: ProjectRecord;
  description: { file: string; kind: string; bytes: number; by: string; at: string; sha256: string };
  ir: { entities: number; operations: number; fields: number; irHash: string };
  classified: Record<Classification, number> & { unconfirmed: number; confirmed: number };
  data: { categories: string[]; sensitiveFields: number; unconfirmedFields: number; toolsWithSensitive: number };
  policy: { files: string[]; mayRead: string[]; mayWrite: string[]; mayReadClear: string[]; mayReveal: string[] };
  tools: Array<{ name: string; classification: Classification }>;
  endpoint: { path: string; running: boolean; startedAt?: string; tokens: number; writesKilled: boolean };
  firstCall: {
    sw: Stopwatch;
    call?: FirstCall;
    chain: { light: ChainLight; ok: boolean; entries: number; open: number };
  };
}

export interface FlowStage {
  id: StageId;
  status: FlowStatus;
}

const sha256Hex = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');
const unique = (xs: string[]) => [...new Set(xs)].sort();

/** Status per stage, derived only from the state (pure). */
export function flowStages(s: FlowState): FlowStage[] {
  const status: Record<StageId, FlowStatus> = {
    description: 'done',
    ir: s.ir.operations > 0 ? 'done' : 'needs-human',
    classified: s.classified.unconfirmed ? 'needs-human' : 'done',
    data: s.data.unconfirmedFields ? 'needs-human' : 'done',
    policy: s.policy.files.length ? 'done' : 'needs-human',
    tools: s.tools.length ? 'done' : 'needs-human',
    endpoint: s.endpoint.running ? (s.endpoint.tokens ? 'done' : 'needs-human') : 'not-started',
    'first-call': s.firstCall.sw.seconds !== undefined ? 'done' : s.endpoint.running ? 'waiting' : 'not-started',
  };
  return STAGE_IDS.map((id) => ({ id, status: status[id] }));
}

export const stagesDone = (stages: FlowStage[]) => stages.filter((x) => x.status === 'done').length;

/**
 * The polling answer: statuses and counts only. No names, no field paths, no values from the legacy system, no
 * principals, so nothing personal can leak through it.
 */
export function flowStatusJson(s: FlowState) {
  const stages = flowStages(s);
  return {
    project: s.project.id,
    done: stagesDone(stages),
    total: stages.length,
    stages: stages.map((x) => ({ id: x.id, status: x.status, text: STATUS_TEXT[x.status] })),
    counts: {
      operations: s.ir.operations,
      unconfirmedOperations: s.classified.unconfirmed,
      unconfirmedFields: s.data.unconfirmedFields,
      tokens: s.endpoint.tokens,
    },
    running: s.endpoint.running,
    writesKilled: s.endpoint.writesKilled,
    timeToMcpSeconds: s.firstCall.sw.seconds ?? null,
  };
}

/** The successful call that stopped the stopwatch, with its intent entry (same correlation id). */
export function firstCallOf(entries: Entry[], descriptionHash: string): FirstCall | undefined {
  const stop = entries.findIndex(
    (e) => e.kind === 'event' && e.data?.type === 'time-to-mcp' && e.descriptionHash === descriptionHash,
  );
  if (stop < 0) return undefined;
  const tool = entries[stop]!.tool;
  const outcome = entries
    .slice(0, stop)
    .findLast((e) => e.kind === 'outcome' && e.result?.status === 'ok' && (!tool || e.tool === tool));
  if (!outcome) return undefined;
  const intent = entries.find((e) => e.kind === 'intent' && e.correlationId === outcome.correlationId);
  return {
    tool: outcome.tool ?? tool ?? '?',
    correlationId: outcome.correlationId,
    ...(intent ? { intentAt: intent.ts } : {}),
    outcomeAt: outcome.ts,
    outcomeStatus: outcome.result?.status ?? '?',
    policies: intent?.decision?.policies ?? [],
  };
}

/** Principals (Cedar labels) that some permit policy allows `action` for, on any of the given tools. */
function whoMay(engine: PolicyEngine, policies: string[], ir: BridgeIR, tools: string[], action: PolicyAction) {
  return unique(
    tools.flatMap((tool) =>
      probePermits(engine, policies, { system: ir.system.id, tool, action }).map((p) => p.principal),
    ),
  );
}

/** Reads the build flow of one project. Read-only: opens the Audit log read-only and never creates state. */
export function readFlow(
  store: ProjectStore,
  project: ProjectRecord,
  o: { running: boolean; startedAt?: string | undefined; path: string },
): FlowState {
  const id = project.id;
  const dir = store.generatedDir(id);
  const t = loadTarget(dir);
  const ir = t.ir;
  const engine = PolicyEngine.load({ appPolicies: t.policies });
  const probe: DataMapProbe = (x, op, action) =>
    probePermits(engine, t.policies, { system: x.system.id, tool: op.toolName, action });
  const map: DataMap = buildDataMap([ir], { probe });

  const book = AuditLog.open(store.bookDir(id), { readOnly: true });
  const lines = readChain(book);
  const entries = lines.flatMap((l) => (l.entry ? [l.entry] : []));
  const chain = chainStatus(book, lines);

  const source = join(store.dir(id), project.sourceFile);
  const bytes = existsSync(source) ? readFileSync(source) : new Uint8Array();
  const irFile = join(dir, 'ir.json');

  const effective = ir.operations.map((op) => ({ op, cls: effectiveClassification(op) }));
  const count = (c: Classification) => effective.filter((x) => x.cls === c).length;
  const readTools = effective.filter((x) => x.cls === 'read').map((x) => x.op.toolName);
  const writeOps = effective.filter((x) => x.cls !== 'read');

  return {
    project,
    description: {
      file: basename(project.sourceFile),
      kind: KIND_LABEL[ir.system.kind],
      bytes: bytes.byteLength,
      by: project.updatedBy,
      at: project.updatedAt,
      sha256: ir.system.sourceHash,
    },
    ir: {
      entities: Object.keys(ir.types).length,
      operations: ir.operations.length,
      fields: ir.operations.reduce((n, op) => n + operationFields(ir, op).length, 0),
      irHash: existsSync(irFile) ? sha256Hex(readFileSync(irFile)) : '',
    },
    classified: {
      read: count('read'),
      write: count('write'),
      critical: count('critical'),
      unconfirmed: ir.operations.filter((op) => op.classificationSource === 'unknown').length,
      confirmed: ir.operations.filter((op) => op.classificationSource === 'confirmed').length,
    },
    data: {
      categories: unique(map.rows.flatMap((r) => r.categories)),
      sensitiveFields: map.rows.reduce((n, r) => n + r.sensitiveFields.length, 0),
      unconfirmedFields: map.rows.reduce((n, r) => n + r.unconfirmedFields.length, 0),
      toolsWithSensitive: map.rows.filter((r) => r.sensitiveFields.length).length,
    },
    policy: {
      files: t.policyFiles.map((f) => basename(f)),
      mayRead: whoMay(engine, t.policies, ir, readTools, 'read'),
      mayWrite: unique(
        writeOps.flatMap(({ op, cls }) => whoMay(engine, t.policies, ir, [op.toolName], cls as PolicyAction)),
      ),
      mayReadClear: unique(map.rows.flatMap((r) => r.unmaskedBy.map((p) => p.principal))),
      mayReveal: whoMay(
        engine,
        t.policies,
        ir,
        ir.operations.map((op) => op.toolName),
        'revealSensitive',
      ),
    },
    tools: effective.map((x) => ({ name: x.op.toolName, classification: x.cls })),
    endpoint: {
      path: o.path,
      running: o.running,
      ...(o.startedAt ? { startedAt: o.startedAt } : {}),
      tokens: entries.filter((e) => e.kind === 'event' && e.data?.type === 'token-issued').length,
      writesKilled: new KillSwitch(statePaths(store.home(id)).killSwitch).state().writesKilled,
    },
    firstCall: {
      sw: stopwatchFor(book, ir),
      ...(() => {
        const call = firstCallOf(entries, ir.system.sourceHash);
        return call ? { call } : {};
      })(),
      chain: {
        light: chain.light,
        ok: chain.verify.ok,
        entries: chain.verify.count,
        open: chain.verify.openCorrelations.length,
      },
    },
  };
}
