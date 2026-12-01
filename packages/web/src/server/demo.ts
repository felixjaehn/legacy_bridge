/**
 * Demo mode engine: per-visitor demo sessions with their own temporary folder, the real generator run against a
 * reference description, and a scripted guarded run through the real Gatekeeper, PII Guard and Audit log of an
 * example app. The examples themselves (descriptions, mocks, tool calls) come from outside the template core
 * (see `scripts/demo-examples.ts`); this file only knows the generic shape `DemoExample`.
 *
 * Limits so the surface can be public: sessions expire after `ttlMs` idle time and their folder is deleted, at most
 * `maxSessions` exist at once, Generate and Run share a per-session rate limit, at most `maxRunning` actions run at
 * the same time, and one session runs one action at a time.
 */
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import { RateLimiter, type RateLimitOptions } from '@legacy-bridge/gatekeeper';
import { buildDataMap, generate } from '@legacy-bridge/generator';
import { effectiveClassification } from '@legacy-bridge/ir';
import { PLACEHOLDER_RE } from '@legacy-bridge/pii-guard';
import type { BridgeEnvironment, Identity } from '@legacy-bridge/runtime';
import { decideApproval } from './decide.ts';
import { approvalLookup } from './sensitive.ts';
import { approvalView, type ApprovalView } from './view.ts';

/** One interface description an example starts from. */
export interface DemoDescription {
  /** Absolute path of the description file. */
  file: string;
  /** Path shown to the visitor, e.g. "legacy/service.edmx". */
  shownAs: string;
  /** Format name, e.g. "SAP OData V2 $metadata (EDMX, XML)". */
  format: string;
  /** One sentence on the format. */
  about: string;
  /** Excerpt shown in step 2: first line (1-based) and number of lines. Default: lines 1 to 40. */
  excerpt?: { from?: number; lines?: number };
  /** System id of the generated server (folder name below generated/). */
  systemId: string;
  /** Adapter settings for the generator (absolute paths only; written to the temporary bridge.config.json). */
  adapter?: Record<string, unknown>;
  /** Human confirmations (enrichment.confirmed.json) that are copied next to the generated server first. */
  confirmations?: string;
}

/** What a tool call returned, as the agent sees it (after the PII Guard). */
export interface DemoToolResult {
  text: string;
  structured?: Record<string, unknown>;
  isError: boolean;
}

/** The scripted agent: one read, one write that waits for approval, then the commit with the approval id. */
export interface DemoScript {
  read: { tool: string; args: Record<string, unknown>; says: string };
  write: { tool: string; args: (read: DemoToolResult) => Record<string, unknown>; says: string };
  commit: { tool: string; says: string };
}

/** The example app, started against in-process mocks in a fresh state directory. */
export interface DemoTarget {
  factory: (identity: Identity) => McpServer;
  env: BridgeEnvironment;
  close?: () => void | Promise<void>;
}

export interface DemoScenario {
  /** Concrete business task the AI agent is asked to perform. */
  agentTask: string;
  /** Why calling the legacy interface directly is risky and what Legacy Bridge enforces. */
  whyGuard: string;
  /** Plain explanation that this is a self-contained mock demo and what steps 3 and 4 will show. */
  demoFlow: string;
}

export interface DemoExample {
  /** URL segment, lowercase letters, digits and "-". */
  id: string;
  title: string;
  /** One line: what it is. */
  summary: string;
  /** Short input format label for the card, e.g. "SAP OData $metadata". */
  inputLabel: string;
  /** Plain-English context shown on the demo pages so visitors immediately understand the story. */
  scenario?: DemoScenario;
  /** The descriptions the example starts from; the first is the main one. */
  descriptions: DemoDescription[];
  /** The scoped demo principal the scripted agent acts for. Never an approver of its own request. */
  requester: { id: string; groups: string[]; name: string };
  /** The second, scripted demo person who approves. */
  approver: { id: string; name: string };
  /** Starts the example app on in-process mocks with its state in `home`. */
  start(home: string): Promise<DemoTarget>;
  script: DemoScript;
}

export interface DemoOptions {
  examples: DemoExample[];
  /** Parent folder of the per-session folders. Default: a new folder under the OS temp directory. */
  root?: string;
  /** Idle time after which a demo session and its folder are deleted. Default 30 minutes. */
  ttlMs?: number;
  /** Demo sessions at the same time. Default 50. */
  maxSessions?: number;
  /** Generate and Run per session. Default burst 6, 6 per minute. */
  rateLimit?: RateLimitOptions;
  /** Actions running at the same time across all sessions. Default 4. */
  maxRunning?: number;
  now?: () => number;
}

export const DEMO_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** A generated tool as step 3 shows it. */
export interface DemoTool {
  system: string;
  tool: string;
  title: string;
  classification: string;
  /** Who decided the classification: the description, a person or nobody yet (then it is treated as critical). */
  source: 'inferred' | 'confirmed' | 'unknown';
  dryRun: boolean;
  personalFields: string[];
  unconfirmedFields: string[];
}

export interface DemoGenerated {
  systems: Array<{ id: string; name: string; format: string; tools: number; files: string[] }>;
  tools: DemoTool[];
  /** mcp.json snippets of the generated servers, merged. */
  clientConfig: string;
  at: string;
}

export type DemoStepKind = 'read' | 'write' | 'early' | 'self' | 'approve' | 'commit' | 'audit';

export interface DemoStep {
  kind: DemoStepKind;
  title: string;
  /** One plain sentence on what happened. */
  explain: string;
  /** Printed outcome word: Allowed, Waiting, Refused, Approved, Committed, Intact, Failed. */
  outcome: string;
  ok: boolean;
  /** What the agent or the person saw (PII Guard output), shortened. */
  output?: string;
  placeholders?: string[];
}

export interface DemoAuditRow {
  seq: number;
  kind: string;
  tool: string;
  principal: string;
  decision: string;
  result: string;
  correlationId: string;
  hash: string;
}

export interface DemoRun {
  steps: DemoStep[];
  audit: DemoAuditRow[];
  chain: { ok: boolean; count: number; message: string };
  documentNumber?: string;
  /** Correlation id of the approved write: its intent, approval and outcome entries form one audit case. */
  caseId?: string;
  /** Structured, PII-masked approval view of the pending write for the demo approval dashboard. */
  approval?: ApprovalView;
  at: string;
}

export interface ExampleState {
  generated?: DemoGenerated;
  run?: DemoRun;
}

export interface DemoSession {
  id: string;
  csrf: string;
  dir: string;
  lastSeen: number;
  busy: boolean;
  examples: Map<string, ExampleState>;
}

export type DemoActionResult = { ok: true } | { ok: false; status: 409 | 429 | 500 | 503; message: string };

const OUTPUT_LIMIT = 1600;
const shorten = (s: string, n = OUTPUT_LIMIT) => (s.length > n ? `${s.slice(0, n)}\n… (shortened)` : s);

/** Distinct PII Guard placeholders in a text, in order of appearance. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(new RegExp(PLACEHOLDER_RE.source, 'g'))].map((m) => m[0]))];
}

/** The excerpt of a description shown in step 2. */
export function excerptOf(d: DemoDescription): { text: string; from: number; to: number; total: number } {
  const lines = readFileSync(d.file, 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const from = Math.max(1, Math.min(d.excerpt?.from ?? 1, lines.length));
  const to = Math.min(lines.length, from + (d.excerpt?.lines ?? 40) - 1);
  return { text: lines.slice(from - 1, to).join('\n'), from, to, total: lines.length };
}

/** Step 3: runs the real generator on every description of the example into `<dir>/generated`. */
export function generateExample(ex: DemoExample, dir: string): DemoGenerated {
  const out = join(dir, 'generated');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const systems: DemoGenerated['systems'] = [];
  const tools: DemoTool[] = [];
  const servers: Record<string, unknown> = {};
  for (const d of ex.descriptions) {
    if (d.confirmations) {
      mkdirSync(join(out, d.systemId), { recursive: true });
      cpSync(d.confirmations, join(out, d.systemId, 'enrichment.confirmed.json'));
    }
    const r = generate(d.file, {
      cwd: dir,
      outDir: out,
      systemId: d.systemId,
      principal: ex.requester.id,
      ...(d.adapter ? { adapter: d.adapter } : {}),
    });
    systems.push({
      id: r.ir.system.id,
      name: r.ir.system.name,
      format: r.format,
      tools: r.ir.operations.length,
      files: [...r.written, ...r.kept].sort(),
    });
    const rows = new Map(buildDataMap([r.ir]).rows.map((row) => [row.tool, row]));
    for (const op of r.ir.operations) {
      const row = rows.get(op.toolName);
      tools.push({
        system: r.ir.system.id,
        tool: op.toolName,
        title: op.title,
        classification: effectiveClassification(op),
        source: op.classificationSource,
        dryRun: !!op.supportsDryRun,
        personalFields: row?.sensitiveFields ?? [],
        unconfirmedFields: row?.unconfirmedFields ?? [],
      });
    }
    const mcp = JSON.parse(readFileSync(join(r.dir, 'mcp.json'), 'utf8')) as { mcpServers?: Record<string, unknown> };
    Object.assign(servers, mcp.mcpServers ?? {});
  }
  return {
    systems,
    tools,
    clientConfig: JSON.stringify({ mcpServers: servers }, null, 2),
    at: new Date().toISOString(),
  };
}

const resultOf = (r: unknown): DemoToolResult => {
  const x = r as { content?: Array<{ type?: string; text?: string }>; structuredContent?: unknown; isError?: boolean };
  return {
    text: (x.content ?? []).map((c) => c.text ?? '').join('\n'),
    ...(x.structuredContent && typeof x.structuredContent === 'object'
      ? { structured: x.structuredContent as Record<string, unknown> }
      : {}),
    isError: x.isError === true,
  };
};

const visibleText = (r: DemoToolResult) => r.text;

/** One line per audit entry: the decision and result columns of the auditor view, no parameters. */
function auditRows(env: BridgeEnvironment): DemoAuditRow[] {
  return env.book.entries().map((e) => ({
    seq: e.seq,
    kind: e.kind,
    tool: e.tool ?? (typeof e.data?.type === 'string' ? e.data.type : '–'),
    principal: e.principal ?? '–',
    decision: e.decision
      ? `${e.decision.effect}${e.decision.policies.length ? ` (${e.decision.policies.join(', ')})` : ''}`
      : e.approval
        ? `${e.approval.status}${e.approval.approver ? ` by ${e.approval.approver}` : ''}`
        : '–',
    result: e.result
      ? `${e.result.status}${e.result.documentNumber ? ` · document ${e.result.documentNumber}` : ''}`
      : '–',
    correlationId: e.correlationId,
    hash: e.hash.slice(0, 12),
  }));
}

/**
 * Step 4: starts the example app on its mocks in `<dir>/run` (fresh every time) and plays the script through an
 * in-process MCP client: read, write (pending), early commit (still waiting), self-approval (refused by the
 * approval store), approval by the second demo person, commit, then the audit log and its chain check.
 */
export async function runExample(ex: DemoExample, dir: string): Promise<DemoRun> {
  const home = join(dir, 'run');
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  const target = await ex.start(home);
  const identity: Identity = { principal: { id: ex.requester.id, groups: ex.requester.groups } };
  const handler = createMcpHandler(() => target.factory(identity));
  const client = new Client({ name: 'legacy-bridge-demo', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  const steps: DemoStep[] = [];
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (u, i) => handler.fetch(new Request(u, i)),
      }),
    );
    const call = async (tool: string, args: Record<string, unknown>) =>
      resultOf(await client.callTool({ name: tool, arguments: args }));
    const { read, write, commit } = ex.script;

    const r = await call(read.tool, read.args);
    steps.push({
      kind: 'read',
      title: `Read: ${read.tool}`,
      explain: read.says,
      outcome: r.isError ? 'Failed' : 'Allowed',
      ok: !r.isError,
      output: shorten(visibleText(r)),
      placeholders: placeholdersIn(visibleText(r)),
    });
    if (r.isError) throw new DemoStop(`The read call failed: ${r.text}`);

    const w = await call(write.tool, write.args(r));
    const approvalId = typeof w.structured?.approvalId === 'string' ? w.structured.approvalId : undefined;
    const pending = approvalId ? target.env.approvals.get(approvalId) : undefined;
    steps.push({
      kind: 'write',
      title: `Write: ${write.tool}`,
      explain: write.says,
      outcome: pending?.status === 'pending' ? 'Waiting for approval' : 'Failed',
      ok: pending?.status === 'pending',
      output: shorten(visibleText(w)),
      placeholders: placeholdersIn(visibleText(w)),
    });
    if (!approvalId || pending?.status !== 'pending')
      throw new DemoStop(`The write did not wait for an approval: ${w.text}`);
    const approval = approvalView(
      pending,
      false,
      approvalLookup(target.env.piiGuard, pending),
      target.env.piiGuard.fingerprint,
    );

    const early = await call(commit.tool, { approvalId });
    steps.push({
      kind: 'early',
      title: `Commit too early: ${commit.tool}`,
      explain: 'The agent tries to commit before anyone approved. The Gatekeeper sends nothing to the legacy system.',
      outcome: 'Refused',
      ok: target.env.approvals.get(approvalId)?.status === 'pending',
      output: shorten(visibleText(early), 400),
    });

    let refusal = '';
    try {
      target.env.approvals.decide(approvalId, { approver: ex.requester.id, verdict: 'approve' });
    } catch (e) {
      refusal = (e as Error).message;
    }
    steps.push({
      kind: 'self',
      title: `${ex.requester.name} tries to approve the request`,
      explain: 'Four eyes: the person the agent acts for can never approve the request.',
      outcome: refusal ? 'Refused' : 'Failed',
      ok: !!refusal,
      output: refusal || 'The self-approval was not refused.',
    });
    if (!refusal) throw new DemoStop('The self-approval was not refused. Stop and check the approval store.');

    const decision = decideApproval(
      target.env.approvals,
      { id: ex.approver.id, displayName: ex.approver.name, roles: ['approver'] },
      approvalId,
      { verdict: 'approve' },
    );
    steps.push({
      kind: 'approve',
      title: `Approved by ${ex.approver.name}`,
      explain: `A different person checked the concrete parameters and the dry-run result and approved. The decision is written to the audit log.`,
      outcome: decision.ok ? 'Approved' : 'Failed',
      ok: decision.ok,
      output: decision.ok ? `Approval ${approvalId}: ${decision.approval.status}` : decision.message,
    });
    if (!decision.ok) throw new DemoStop(decision.message);

    const done = await call(commit.tool, { approvalId });
    const documentNumber =
      typeof done.structured?.documentNumber === 'string' ? done.structured.documentNumber : undefined;
    steps.push({
      kind: 'commit',
      title: `Commit: ${commit.tool}`,
      explain: commit.says,
      outcome: !done.isError && documentNumber ? `Committed · document ${documentNumber}` : 'Failed',
      ok: !done.isError && !!documentNumber,
      output: shorten(visibleText(done)),
      placeholders: placeholdersIn(visibleText(done)),
    });

    const v = target.env.book.verify();
    const audit = auditRows(target.env);
    const message = v.ok
      ? `Chain intact: ${v.count} entries verified, as bridge verify does.`
      : `Chain broken at entry ${v.firstBreak?.seq} (line ${v.firstBreak?.line}): ${v.firstBreak?.reason}.`;
    steps.push({
      kind: 'audit',
      title: 'Audit log checked',
      explain:
        'Every call wrote an intent entry before and an outcome entry after it, SHA-256 chained. The check recomputes every hash.',
      outcome: v.ok ? 'Intact' : 'Broken',
      ok: v.ok,
      output: message,
    });
    return {
      steps,
      audit,
      chain: { ok: v.ok, count: v.count, message },
      ...(documentNumber ? { documentNumber } : {}),
      caseId: pending.correlationId,
      approval,
      at: new Date().toISOString(),
    };
  } catch (e) {
    if (e instanceof DemoStop) {
      return {
        steps,
        audit: auditRows(target.env),
        chain: { ok: false, count: 0, message: e.message },
        at: new Date().toISOString(),
      };
    }
    throw e;
  } finally {
    await client.close().catch(() => undefined);
    await handler.close();
    await target.close?.();
  }
}

class DemoStop extends Error {}

/** Demo sessions: one temporary folder per visitor, deleted on reset or after the idle time. */
export class DemoSessions {
  private readonly byToken = new Map<string, DemoSession>();
  private readonly limiter: RateLimiter;
  private running = 0;
  readonly root: string;
  readonly ttlMs: number;
  readonly maxSessions: number;
  readonly maxRunning: number;
  readonly now: () => number;

  constructor(readonly o: DemoOptions) {
    for (const ex of o.examples)
      if (!DEMO_ID_RE.test(ex.id))
        throw new Error(`Demo example id "${ex.id}" must be lowercase letters, digits and "-". Fix the demo config.`);
    if (new Set(o.examples.map((e) => e.id)).size !== o.examples.length)
      throw new Error('Two demo examples share an id. Give every example its own id.');
    this.now = o.now ?? Date.now;
    this.root = o.root ?? mkdtempSync(join(tmpdir(), 'legacy-bridge-demo-'));
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    this.ttlMs = o.ttlMs ?? 30 * 60_000;
    this.maxSessions = o.maxSessions ?? 50;
    this.maxRunning = o.maxRunning ?? 4;
    this.limiter = new RateLimiter({ ...(o.rateLimit ?? { burst: 6, perMinute: 6 }), now: this.now });
  }

  example(id: string): DemoExample | undefined {
    return this.o.examples.find((e) => e.id === id);
  }

  get examples(): DemoExample[] {
    return [...this.o.examples];
  }

  /** Deletes idle sessions and their folders (busy sessions stay until their action ends). */
  sweep(): void {
    const t = this.now();
    for (const [token, s] of this.byToken)
      if (!s.busy && t - s.lastSeen > this.ttlMs) {
        this.byToken.delete(token);
        rmSync(s.dir, { recursive: true, force: true });
      }
  }

  get size(): number {
    return this.byToken.size;
  }

  get(token: string | undefined): DemoSession | undefined {
    this.sweep();
    const s = token ? this.byToken.get(token) : undefined;
    if (s) s.lastSeen = this.now();
    return s;
  }

  /** A new session, or undefined when the demo is full. */
  create(): { token: string; session: DemoSession } | undefined {
    this.sweep();
    if (this.byToken.size >= this.maxSessions) return undefined;
    const token = randomBytes(32).toString('base64url');
    const id = randomBytes(8).toString('hex');
    const dir = join(this.root, id);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const session: DemoSession = {
      id,
      csrf: randomBytes(32).toString('base64url'),
      dir,
      lastSeen: this.now(),
      busy: false,
      examples: new Map(),
    };
    this.byToken.set(token, session);
    return { token, session };
  }

  state(s: DemoSession, exampleId: string): ExampleState {
    return s.examples.get(exampleId) ?? {};
  }

  /** Wipes the session's folder and results; the session itself (cookie, CSRF token) stays. */
  reset(s: DemoSession): DemoActionResult {
    if (s.busy) return { ok: false, status: 409, message: 'A step is still running. Wait a moment, then reset.' };
    rmSync(s.dir, { recursive: true, force: true });
    mkdirSync(s.dir, { recursive: true, mode: 0o700 });
    s.examples.clear();
    return { ok: true };
  }

  /** Ends the session and deletes its folder. */
  destroy(token: string | undefined): void {
    const s = token ? this.byToken.get(token) : undefined;
    if (!s) return;
    this.byToken.delete(token!);
    rmSync(s.dir, { recursive: true, force: true });
  }

  private async act(
    s: DemoSession,
    ex: DemoExample,
    what: 'generate' | 'run',
    fn: (dir: string) => Promise<Partial<ExampleState>>,
  ): Promise<DemoActionResult> {
    if (s.busy) return { ok: false, status: 409, message: 'A step is still running. Wait a moment and reload.' };
    if (this.running >= this.maxRunning)
      return { ok: false, status: 503, message: 'The demo is busy right now. Try again in a few seconds.' };
    const rate = this.limiter.take(s.id, 'demo-action');
    if (!rate.ok)
      return {
        ok: false,
        status: 429,
        message: `Too many demo runs in a short time. Wait ${rate.retryAfterSeconds} s and try again.`,
      };
    s.busy = true;
    this.running++;
    try {
      const dir = join(s.dir, ex.id);
      mkdirSync(dir, { recursive: true });
      const next = await fn(dir);
      s.examples.set(ex.id, { ...this.state(s, ex.id), ...next });
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        status: 500,
        message: `The ${what === 'generate' ? 'generator' : 'guarded run'} stopped: ${(e as Error).message}. Reset the demo and try again.`,
      };
    } finally {
      s.busy = false;
      this.running--;
      s.lastSeen = this.now();
    }
  }

  generate(s: DemoSession, ex: DemoExample): Promise<DemoActionResult> {
    return this.act(s, ex, 'generate', async (dir) => ({ generated: generateExample(ex, dir) }));
  }

  run(s: DemoSession, ex: DemoExample): Promise<DemoActionResult> {
    return this.act(s, ex, 'run', async (dir) => ({ run: await runExample(ex, dir) }));
  }
}

/** True when the session folder holds files from Generate or Run (used to show "Reset demo" as meaningful). */
export function hasDemoFiles(s: DemoSession): boolean {
  return existsSync(s.dir) && readdirSync(s.dir).length > 0;
}
