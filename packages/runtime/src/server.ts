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
import { scrubSecrets, scrubText, type FieldSensitivity } from '@legacy-bridge/audit-log';
import type { GateFacts, GateResult, GateTarget, Principal } from '@legacy-bridge/gatekeeper';
import {
  effectiveClassification,
  effectiveSensitivity,
  inferField,
  operationFields,
  stricterSensitivity,
  toZodInput,
  type Field,
  type BridgeIR,
  type Operation,
} from '@legacy-bridge/ir';
import type { KnownValueSet, PseudonymSession } from '@legacy-bridge/pii-guard';
import * as z from 'zod/v4';
import type { Adapter, InvokeContext } from './adapter.ts';
import type { BridgeEnvironment } from './env.ts';
import { log } from './secrets.ts';
import { recordFirstSuccess } from './stopwatch.ts';

export interface Identity {
  principal: Principal;
}

export interface ServerOptions {
  ir: BridgeIR;
  adapter: Adapter;
  env: BridgeEnvironment;
  /** Cap for list results (default 200). */
  maxResults?: number;
  /** App hook: does this write need a second approver (four-eyes threshold)? */
  requiresSecondApproval?: (op: Operation, params: Record<string, unknown>) => boolean;
  /** App hook: evidence shown on the approval screen (data only, never instructions). */
  evidence?: (op: Operation, params: Record<string, unknown>) => Record<string, unknown> | undefined;
  /**
   * App hook: business facts of a write for Cedar autoApprove rules (amount in minor units, currency, counterparty,
   * labels). Compute them from target-system data, never from the agent's free text.
   */
  facts?: (op: Operation, params: Record<string, unknown>) => GateFacts | undefined;
  /** Values known to be personal data, per data subject; pseudonymised wherever they appear (see also Adapter.knownValues). */
  knownValues?: KnownValueSet[];
  serverName?: string;
}

const AUDIT_PARAMS = ['bridge_intent', 'bridge_approval_id'] as const;

/** Told to the agent in every tool description, so it passes placeholders back instead of guessing values. */
export const PLACEHOLDER_NOTE =
  'Personal data in results is pseudonymised: values like [[IBAN_20c2]] or [[PERSON_7f3a]] are placeholders. ' +
  'Pass them back unchanged as arguments; the Gatekeeper resolves them only right before the call (after approval for writes).';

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
        ...(execution?.autoApproval ? { autoApproval: execution.autoApproval } : {}),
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
  /** Writes only: open no approval if the dry run fails (see GateCall.requireValidDryRun). */
  requireValidDryRun?: boolean;
  /** Writes only: business facts for Cedar autoApprove rules (see GateCall.facts). */
  facts?: GateFacts;
  /** Pseudonym session of the caller. Default: the environment's PII guard session of the principal. */
  pii?: PseudonymSession;
}

/**
 * Runs IR operations through the Gatekeeper. Apps that add their own tools (see docs/skeleton.md) use this instead of
 * the adapter, so every call keeps the policy check, the approval, the two audit entries and the PII guard.
 */
export function createOperationRunner(o: {
  ir: BridgeIR;
  adapter: Adapter;
  env: BridgeEnvironment;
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
        categories: categoriesOf(call.op.input),
        resultSensitivity: outputSensitivity(ir, call.op),
        resultCategories: outputCategories(ir, call.op),
        pii: call.pii ?? env.piiGuard.session(call.principal.id),
        ...(call.approvalId ? { approvalId: call.approvalId } : {}),
        ...(isWrite && call.requiresSecondApproval !== undefined
          ? { requiresSecondApproval: call.requiresSecondApproval }
          : {}),
        ...(isWrite && call.evidence ? { evidence: call.evidence } : {}),
        ...(isWrite && call.requireValidDryRun ? { requireValidDryRun: true } : {}),
        ...(isWrite && call.facts ? { facts: call.facts } : {}),
      },
      makeTarget(call.op, adapter, { principal: call.principal.id }),
    );
  };
}

const withFacts = (facts: GateFacts | undefined) => (facts ? { facts } : {});

function capResults(data: unknown, max: number): { data: unknown; truncated: boolean } {
  if (Array.isArray(data) && data.length > max) return { data: data.slice(0, max), truncated: true };
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
    const items = (data as { items: unknown[] }).items;
    if (items.length > max) return { data: { ...(data as object), items: items.slice(0, max) }, truncated: true };
  }
  return { data, truncated: false };
}

function sensitivityOf(op: Operation): Record<string, FieldSensitivity> {
  return Object.fromEntries(op.input.map((f) => [f.name, effectiveSensitivity(f)]));
}

/**
 * Effective sensitivity of every field name in the operation's output type (refs and arrays followed). Strictest
 * wins; unconfirmed low-confidence fields count as personal (see effectiveSensitivity).
 */
export function outputSensitivity(ir: BridgeIR, op: Operation): Record<string, FieldSensitivity> {
  const out: Record<string, FieldSensitivity> = {};
  for (const { field } of operationFields(ir, { input: [], output: op.output })) {
    const s = effectiveSensitivity(field);
    const prev = out[field.name];
    out[field.name] = prev ? stricterSensitivity(prev, s) : s;
  }
  return out;
}

const categoryOf = (f: Field): string => f.category ?? inferField(f.name, f.title, f.type).category;

function categoriesOf(fields: readonly Field[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.name, categoryOf(f)]));
}

/** Data category of every field name in the output type (first specific category wins); drives placeholder labels. */
export function outputCategories(ir: BridgeIR, op: Operation): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { field } of operationFields(ir, { input: [], output: op.output })) {
    const c = categoryOf(field);
    if (!out[field.name] || out[field.name] === 'other') out[field.name] = c;
  }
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
export function createBridgeServerFactory(o: ServerOptions): (identity: Identity) => McpServer {
  const { ir, env } = o;
  const registerTools = createOperationTools(o);

  return (identity: Identity) => {
    const server = new McpServer(
      { name: o.serverName ?? `bridge-${ir.system.id}`, version: '0.1.0' },
      { requestState: { verify: env.stateCodec.verify } },
    );

    registerTools(server, identity);
    registerHelperTools(server, identity, o);
    return server;
  };
}

/**
 * Registers one MCP tool per IR operation of a target on an existing server (all wrapped by the Gatekeeper). Used by
 * createBridgeServerFactory and by apps that serve the generated tools of several targets on one server.
 */
export function createOperationTools(o: ServerOptions): (server: McpServer, identity: Identity) => void {
  const { ir, adapter, env } = o;
  const maxResults = o.maxResults ?? 200;
  const run = createOperationRunner({ ir, adapter, env });
  // Known values are registered once per factory; every tool call waits for it (fail-closed if it failed).
  const knownValuesReady = (async () => {
    for (const set of o.knownValues ?? []) env.piiGuard.registerKnownValues(set.subject, set.values);
    for (const set of (await adapter.knownValues?.()) ?? []) env.piiGuard.registerKnownValues(set.subject, set.values);
  })();
  knownValuesReady.catch((e: unknown) => log(`bridge: known values could not be registered: ${(e as Error).message}`));

  return (server: McpServer, identity: Identity) => {
    for (const op of ir.operations) {
      const classification = effectiveClassification(op);
      const isWrite = classification !== 'read';
      let schema = toZodInput(ir, op).extend({
        bridge_intent: z
          .string()
          .max(500)
          .optional()
          .describe('Why you are calling this tool, in one sentence (recorded in the audit log).'),
      });
      if (isWrite) {
        schema = schema.extend({
          bridge_approval_id: z
            .string()
            .optional()
            .describe('Approval id returned by an earlier call of this tool, once a second person approved it.'),
        });
      }
      const description = [
        op.description,
        isWrite
          ? classification === 'write'
            ? '\n\n⚠ WRITE operation: it runs directly only when a Cedar autoApprove policy permits it. Otherwise the first call returns an approval link for a second person; after approval call again with bridge_approval_id.'
            : '\n\n⚠ CRITICAL operation: it is never executed directly. The first call returns an approval link for a second person; after approval call again with bridge_approval_id.'
          : '',
        `\n\nSystem: ${ir.system.name}. Every call is recorded in the audit log.`,
        `\n\n${PLACEHOLDER_NOTE}`,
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
          try {
            await knownValuesReady;
          } catch (e) {
            return fail(
              `Not executed: the known personal values for ${ir.system.name} could not be registered (${(e as Error).message}). ` +
                'Ask an administrator to fix the knownValues configuration and restart the server.',
            );
          }
          const client = clientOf(server, ctx);
          const params = Object.fromEntries(
            Object.entries(args).filter(([k]) => !(AUDIT_PARAMS as readonly string[]).includes(k)),
          );
          const state = ctx.mcpReq.requestState<{ approvalId: string }>();
          const approvalId = state?.approvalId ?? (args.bridge_approval_id as string | undefined);
          const result: GateResult = await run({
            op,
            principal: identity.principal,
            client: client.info,
            ...(args.bridge_intent ? { intent: String(args.bridge_intent) } : {}),
            params,
            ...(approvalId ? { approvalId } : {}),
            ...(isWrite && o.requiresSecondApproval
              ? { requiresSecondApproval: o.requiresSecondApproval(op, params) }
              : {}),
            ...(isWrite && o.evidence ? { evidence: o.evidence(op, params) ?? {} } : {}),
            ...(isWrite && o.facts ? withFacts(o.facts(op, params)) : {}),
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
              const auto = result.autoApprovedBy?.length
                ? `Executed without a human approval under policy ${result.autoApprovedBy.join(', ')}.\n`
                : '';
              const more = truncated
                ? `\n(Result capped at ${maxResults} items. Narrow your filter or use the cursor.)`
                : '';
              return ok(`${auto}${doc}${JSON.stringify(data, null, 2)}${more}\n\n[audit ${result.correlationId}]`);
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
                  `When it is approved, call ${op.toolName} again with bridge_approval_id="${result.approvalId}". Do not approve it yourself.`,
                  `[audit ${result.correlationId}]`,
                ]
                  .filter(Boolean)
                  .join('\n'),
                { status: 'pending', approvalId: result.approvalId, approvalUrl: result.approvalUrl },
              );
            }
            case 'blocked':
              return fail(
                `Blocked by the Gatekeeper: ${result.reason}${result.policies.length ? ` (policies: ${result.policies.join(', ')})` : ''}. ` +
                  'Do not retry with different wording; ask a human to review the policy or the approval.' +
                  `\n[audit ${result.correlationId}]`,
              );
            case 'error':
              log(`bridge: ${op.toolName} failed (audit ${result.correlationId}): ${result.message}`);
              return fail(`${result.message}\n[audit ${result.correlationId}]`);
          }
        },
      );
    }
  };
}

/** bridge_whoami and bridge_approval_status. */
function registerHelperTools(server: McpServer, identity: Identity, o: ServerOptions): void {
  const { ir, env } = o;
  server.registerTool(
    'bridge_whoami',
    {
      title: 'Who am I',
      description: 'Shows the principal and groups this Bridge server acts for.',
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
    'bridge_approval_status',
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
      // Corrections a human typed are clear values: the agent only ever sees them as placeholders.
      const pii = env.piiGuard.session(identity.principal.id);
      const corrections = a.corrections.map((c) => {
        const info = {
          sensitivity: { proposed: a.sensitivity[c.field], approved: a.sensitivity[c.field] },
        };
        return { field: c.field, ...pii.pseudonymise({ proposed: c.proposed, approved: c.approved }, info).data };
      });
      return ok(
        JSON.stringify(
          {
            status: env.approvals.isExpired(a) && a.status === 'pending' ? 'expired' : a.status,
            tool: a.tool,
            approver: a.approver,
            secondApprover: a.secondApprover,
            corrections,
            reason: a.reason === undefined ? undefined : pii.pseudonymiseText(a.reason).text,
            expiresAt: a.expiresAt,
          },
          null,
          2,
        ),
      );
    },
  );
}
