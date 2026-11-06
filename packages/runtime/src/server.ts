import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  McpServer,
  inputRequired,
  inputResponse,
  type CallToolResult,
  type InputRequiredResult,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { scrubSecrets, scrubText, type FieldSensitivity } from '@necro/book-of-the-dead';
import type { GateResult, GateTarget, Principal } from '@necro/gatekeeper';
import { effectiveClassification, toZodInput, type NecroIR, type Operation, type TypeRef } from '@necro/ir';
import * as z from 'zod/v4';
import type { Adapter, InvokeContext } from './adapter.ts';
import type { NecroEnvironment } from './env.ts';
import { log } from './secrets.ts';
import { recordFirstSuccess } from './stopwatch.ts';

export interface Identity {
  principal: Principal;
}

export interface ServerOptions {
  ir: NecroIR;
  adapter: Adapter;
  env: NecroEnvironment;
  /** Cap for list results (default 200). */
  maxResults?: number;
  /** App hook: does this write need a second approver (four-eyes threshold)? */
  requiresSecondApproval?: (op: Operation, params: Record<string, unknown>) => boolean;
  /** App hook: evidence shown on the approval screen (data only, never instructions). */
  evidence?: (op: Operation, params: Record<string, unknown>) => Record<string, unknown> | undefined;
  serverName?: string;
}

const AUDIT_PARAMS = ['necro_intent', 'necro_approval_id'] as const;

/**
 * The only place that touches the adapter's invoke/dry-run functions. The returned target is handed to
 * Gatekeeper.execute, so no call can reach the legacy system without policy check and audit entry.
 */
function makeTarget(op: Operation, adapter: Adapter, ctx: InvokeContext): GateTarget {
  return {
    invoke: async (params, execution) => {
      const r = await adapter.invoke(op, params, {
        ...ctx,
        ...(execution?.correlationId ? { correlationId: execution.correlationId } : {}),
        ...(execution?.approval ? { approval: execution.approval } : {}),
      });
      return {
        data: r.nextCursor ? { items: r.data, nextCursor: r.nextCursor } : r.data,
        ...(r.documentNumber ? { documentNumber: r.documentNumber } : {}),
      };
    },
    ...(op.supportsDryRun && adapter.dryRun ? { dryRun: (params) => adapter.dryRun!(op, params, ctx) } : {}),
  };
}
// end makeTarget

/** One call of an IR operation on behalf of a principal. */
export interface OperationCall {
  op: Operation;
  principal: Principal;
  /** MCP client name and version, recorded as the agent. */
  client: string;
  intent?: string;
  params: Record<string, unknown>;
  approvalId?: string;
  requiresSecondApproval?: boolean;
  /** Evidence shown on the approval screen (data only, never instructions). */
  evidence?: Record<string, unknown>;
}

/**
 * Runs IR operations through the Gatekeeper. Apps that add their own tools (e.g. Price Ghost) use this instead of
 * the adapter, so every call keeps the policy check, the approval and the two audit entries.
 */
export function createOperationRunner(o: {
  ir: NecroIR;
  adapter: Adapter;
  env: NecroEnvironment;
}): (call: OperationCall) => Promise<GateResult> {
  const { ir, adapter, env } = o;
  return (call) => {
    const classification = effectiveClassification(call.op);
    const isWrite = classification !== 'read';
    return env.gatekeeper.execute(
      {
        principal: call.principal,
        agent: { client: call.client },
        ...(call.intent ? { intent: call.intent } : {}),
        system: ir.system.id,
        tool: call.op.toolName,
        classification,
        descriptionHash: ir.system.sourceHash,
        params: call.params,
        sensitivity: sensitivityOf(call.op),
        resultSensitivity: outputSensitivity(ir, call.op),
        ...(call.approvalId ? { approvalId: call.approvalId } : {}),
        ...(isWrite && call.requiresSecondApproval !== undefined
          ? { requiresSecondApproval: call.requiresSecondApproval }
          : {}),
        ...(isWrite && call.evidence ? { evidence: call.evidence } : {}),
      },
      makeTarget(call.op, adapter, { principal: call.principal.id }),
    );
  };
}

function capResults(data: unknown, max: number): { data: unknown; truncated: boolean } {
  if (Array.isArray(data) && data.length > max) return { data: data.slice(0, max), truncated: true };
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
    const items = (data as { items: unknown[] }).items;
    if (items.length > max) return { data: { ...(data as object), items: items.slice(0, max) }, truncated: true };
  }
  return { data, truncated: false };
}

function sensitivityOf(op: Operation): Record<string, FieldSensitivity> {
  return Object.fromEntries(op.input.map((f) => [f.name, f.sensitivity]));
}

/** Sensitivity of every field name in the operation's output type (refs and arrays followed). Strictest wins. */
export function outputSensitivity(ir: NecroIR, op: Operation): Record<string, FieldSensitivity> {
  const rank: FieldSensitivity[] = ['public', 'internal', 'personal', 'secret'];
  const out: Record<string, FieldSensitivity> = {};
  const seen = new Set<string>();
  const walk = (t: TypeRef | undefined): void => {
    if (!t) return;
    if (t.kind === 'ref') {
      if (seen.has(t.name)) return;
      seen.add(t.name);
      return walk(ir.types[t.name]);
    }
    if (t.kind === 'array') return walk(t.items);
    if (t.kind !== 'object') return;
    for (const f of t.fields) {
      const prev = out[f.name];
      if (!prev || rank.indexOf(f.sensitivity) > rank.indexOf(prev)) out[f.name] = f.sensitivity;
      walk(f.type);
    }
  };
  walk(op.output);
  return out;
}

// Last line of defence: no tool result carries a secret this process loaded.
const ok = (text: string, structured?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text: scrubText(text) }],
  ...(structured ? { structuredContent: scrubSecrets(structured) } : {}),
});
const fail = (text: string): CallToolResult => ({ content: [{ type: 'text', text: scrubText(text) }], isError: true });

/** MCP client name/version (recorded as the agent) and whether it supports URL elicitation. */
export function clientOf(server: McpServer, ctx: ServerContext): { info: string; supportsUrlElicitation: boolean } {
  const env = (ctx.mcpReq.envelope ?? {}) as Record<string, unknown>;
  const caps = (env[CLIENT_CAPABILITIES_META_KEY] ?? server.server.getClientCapabilities() ?? {}) as {
    elicitation?: { url?: unknown };
  };
  const info = (env[CLIENT_INFO_META_KEY] ?? server.server.getClientVersion()) as
    { name?: string; version?: string } | undefined;
  return {
    info: info?.name ? `${info.name}${info.version ? ` ${info.version}` : ''}` : 'unknown client',
    supportsUrlElicitation: Boolean(caps.elicitation?.url),
  };
}

/** Builds a fresh McpServer for one identity. Use with `serveStdio` or `createMcpHandler`. */
export function createNecroServerFactory(o: ServerOptions): (identity: Identity) => McpServer {
  const { ir, adapter, env } = o;
  const maxResults = o.maxResults ?? 200;
  const run = createOperationRunner({ ir, adapter, env });

  return (identity: Identity) => {
    const server = new McpServer(
      { name: o.serverName ?? `necro-${ir.system.id}`, version: '0.1.0' },
      { requestState: { verify: env.stateCodec.verify } },
    );

    for (const op of ir.operations) {
      const classification = effectiveClassification(op);
      const isWrite = classification !== 'read';
      let schema = toZodInput(ir, op).extend({
        necro_intent: z
          .string()
          .max(500)
          .optional()
          .describe('Why you are calling this tool, in one sentence (recorded in the audit log).'),
      });
      if (isWrite) {
        schema = schema.extend({
          necro_approval_id: z
            .string()
            .optional()
            .describe('Approval id returned by an earlier call of this tool, once a second person approved it.'),
        });
      }
      const description = [
        op.description,
        isWrite
          ? `\n\n⚠ ${classification.toUpperCase()} operation: it is never executed directly. The first call returns an approval link for a second person; after approval call again with necro_approval_id.`
          : '',
        `\n\nSystem: ${ir.system.name}. Every call is recorded in the Book of the Dead.`,
      ].join('');

      server.registerTool(
        op.toolName,
        {
          title: op.title,
          description,
          inputSchema: schema,
          annotations: {
            title: op.title,
            readOnlyHint: !isWrite,
            destructiveHint: isWrite,
            idempotentHint: !isWrite,
            openWorldHint: true,
          },
        },
        async (args: Record<string, unknown>, ctx: ServerContext): Promise<CallToolResult | InputRequiredResult> => {
          const client = clientOf(server, ctx);
          const params = Object.fromEntries(
            Object.entries(args).filter(([k]) => !(AUDIT_PARAMS as readonly string[]).includes(k)),
          );
          const state = ctx.mcpReq.requestState<{ approvalId: string }>();
          const approvalId = state?.approvalId ?? (args.necro_approval_id as string | undefined);
          const result: GateResult = await run({
            op,
            principal: identity.principal,
            client: client.info,
            ...(args.necro_intent ? { intent: String(args.necro_intent) } : {}),
            params,
            ...(approvalId ? { approvalId } : {}),
            ...(isWrite && o.requiresSecondApproval
              ? { requiresSecondApproval: o.requiresSecondApproval(op, params) }
              : {}),
            ...(isWrite && o.evidence ? { evidence: o.evidence(op, params) ?? {} } : {}),
          });

          switch (result.status) {
            case 'ok': {
              try {
                recordFirstSuccess(env.book, ir.system.id, ir.system.sourceHash, op.toolName);
              } catch {
                /* the metric must never break a call that was already executed and audited */
              }
              const { data, truncated } = capResults(result.data, maxResults);
              const doc = result.documentNumber ? `Document number: ${result.documentNumber}\n` : '';
              const more = truncated
                ? `\n(Result capped at ${maxResults} items. Narrow your filter or use the cursor.)`
                : '';
              return ok(`${doc}${JSON.stringify(data, null, 2)}${more}\n\n[audit ${result.correlationId}]`);
            }
            case 'pending': {
              if (client.supportsUrlElicitation && !state) {
                return inputRequired({
                  inputRequests: {
                    approval: inputRequired.elicitUrl({
                      message: `Approval needed: a second person must review "${op.title}" for ${ir.system.name}. Open the approval screen, then continue.`,
                      url: result.approvalUrl,
                    }),
                  },
                  requestState: await env.stateCodec.mint({ approvalId: result.approvalId }),
                });
              }
              const view = inputResponse(ctx.mcpReq.inputResponses, 'approval');
              const dismissed = view.kind === 'elicit' && view.action !== 'accept';
              return ok(
                [
                  state ? 'Still waiting for approval.' : 'Not executed yet: a second person must approve this change.',
                  dismissed ? 'The approval screen was dismissed.' : '',
                  `Approval screen: ${result.approvalUrl}`,
                  `approval id: ${result.approvalId}`,
                  result.dryRun !== undefined ? `Dry run: ${JSON.stringify(result.dryRun)}` : '',
                  `When it is approved, call ${op.toolName} again with necro_approval_id="${result.approvalId}". Do not approve it yourself.`,
                ]
                  .filter(Boolean)
                  .join('\n'),
                { status: 'pending', approvalId: result.approvalId, approvalUrl: result.approvalUrl },
              );
            }
            case 'blocked':
              return fail(
                `Blocked by the Gatekeeper: ${result.reason}${result.policies.length ? ` (policies: ${result.policies.join(', ')})` : ''}. ` +
                  'Do not retry with different wording; ask a human to review the policy or the approval.',
              );
            case 'error':
              log(`necro: ${op.toolName} failed (audit ${result.correlationId}): ${result.message}`);
              return fail(`${result.message}\n[audit ${result.correlationId}]`);
          }
        },
      );
    }

    server.registerTool(
      'necro_whoami',
      {
        title: 'Who am I',
        description: 'Shows the principal and groups this Necro server acts for.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true },
      },
      async (_args, ctx) => {
        const client = clientOf(server, ctx);
        return ok(
          JSON.stringify(
            {
              principal: identity.principal.id,
              groups: identity.principal.groups,
              client: client.info,
              system: ir.system.id,
            },
            null,
            2,
          ),
        );
      },
    );

    server.registerTool(
      'necro_approval_status',
      {
        title: 'Approval status',
        description: 'Shows whether a pending write was approved, rejected or is still waiting.',
        inputSchema: z.object({ approval_id: z.string().describe('The approval id returned by a write tool') }),
        annotations: { readOnlyHint: true },
      },
      async ({ approval_id }) => {
        const a = env.approvals.get(approval_id);
        if (!a || a.principal !== identity.principal.id)
          return fail(`No approval ${approval_id} for ${identity.principal.id}.`);
        return ok(
          JSON.stringify(
            {
              status: env.approvals.isExpired(a) && a.status === 'pending' ? 'expired' : a.status,
              tool: a.tool,
              approver: a.approver,
              secondApprover: a.secondApprover,
              corrections: a.corrections,
              reason: a.reason,
              expiresAt: a.expiresAt,
            },
            null,
            2,
          ),
        );
      },
    );

    return server;
  };
}
