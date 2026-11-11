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

/** One check as a text line, e.g. `[AMBER] Change: 12 % above the reference value`. */
export function checkLine(c: Check): string {
  return `[${c.status.toUpperCase()}] ${c.label}: ${c.reason}`;
}

/** True for a calendar date written as YYYY-MM-DD (2026-02-28 yes, 2026-02-30 no). */
export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** A ratio as a signed percentage with one decimal, e.g. 0.123 -> "+12.3 %", -0.05 -> "-5.0 %". */
export const signedPercent = (ratio: number): string => `${ratio >= 0 ? '+' : ''}${(ratio * 100).toFixed(1)} %`;

export const IntentSchema = z.string().max(500).optional().describe('Why you make this call, in one sentence.');
/** The `date` field type: a real calendar date as YYYY-MM-DD. */
export const DateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date written as YYYY-MM-DD')
  .refine(isIsoDate, 'must be a calendar date (for example 2026-02-28, not 2026-02-30)');
export const ApprovalIdSchema = z.string().min(1).max(100).describe('Approval id returned by the proposal');
