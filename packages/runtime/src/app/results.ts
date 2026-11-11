/**
 * Small helpers every app tool needs: tool results (secrets scrubbed), list items, Gatekeeper problems as text,
 * traffic-light checks and the input schemas shared by all apps.
 */
import type { CallToolResult } from '@modelcontextprotocol/server';
import { scrubSecrets, scrubText } from '@legacy-bridge/audit-log';
import type { GateResult } from '@legacy-bridge/gatekeeper';
import * as z from 'zod/v4';
import type { Light } from './conditions.ts';

/** One traffic-light line for the approver (and, where allowed, the agent). Written by the app, never by the agent. */
export interface Check {
  id: string;
  label: string;
  status: Light;
  reason: string;
}

/** Thrown for proposals that must not reach a human at all. The message tells the agent what to fix. */
export class ProposalRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProposalRejected';
  }
}

/** A successful tool result. Secrets this process loaded are scrubbed from text and structured content. */
export function toolOk(text: string, structured?: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: scrubText(text) }],
    ...(structured ? { structuredContent: scrubSecrets(structured) } : {}),
  };
}

/** A failed tool result (isError). Secrets this process loaded are scrubbed. */
export function toolFail(text: string, structured?: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: scrubText(text) }],
    isError: true,
    ...(structured ? { structuredContent: scrubSecrets(structured) } : {}),
  };
}

/** The items of a list result: the array itself, or its `items` (paged results), else none. */
export function listItems(data: unknown): Array<Record<string, unknown>> {
  return (Array.isArray(data) ? data : ((data as { items?: unknown[] } | undefined)?.items ?? [])) as Array<
    Record<string, unknown>
  >;
}

/** Why a Gatekeeper call did not return data, in plain English (empty for `ok`). */
export function gateProblem(r: GateResult): string {
  return r.status === 'blocked'
    ? `Blocked by the Gatekeeper: ${r.reason}${r.policies.length ? ` (policies: ${r.policies.join(', ')})` : ''}.`
    : r.status === 'error'
      ? r.message
      : r.status === 'pending'
        ? 'unexpected approval request'
        : '';
}

/** One check as a text line, e.g. `[AMBER] Price deviation: 12 % above the current price`. */
export function checkLine(c: Check): string {
  return `[${c.status.toUpperCase()}] ${c.label}: ${c.reason}`;
}

export const IntentSchema = z.string().max(500).optional().describe('Why you make this call, in one sentence.');
export const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ApprovalIdSchema = z.string().min(1).max(100).describe('Approval id returned by the proposal');
